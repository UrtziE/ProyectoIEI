import mongoose from 'mongoose';
import connectDB from '../config/database';
import Entidad, { Ambito } from '../models/Entidad';
import Localidad from '../models/Localidad';
import Provincia from '../models/Provincia';
import { conseguirCodigoPostalPorCoordenadas, conseguirCoordenadasGPS } from '../robot/seleniumScraper';
import config from '../config/config';
import { clasificarAmbitosConIA } from '../utils/clasificarAmbito';
import { green, orange, red } from '../utils/terminalOutput';
import { normalizarUrl } from '../utils/normalizarUrl';
import { normalizarDireccion, separarPalabrasPegadas } from '../utils/normalizarDireccion';
import type { IncidenciaExtractor, ResultadoExtractor } from './resultadoExtractor';


const PROVINCIA_POR_PREFIJO_POSTAL: Record<string, string> = {
    '08': 'Barcelona',
    '17': 'Girona',
    '25': 'Lleida',
    '43': 'Tarragona'
};

const PREFIJO_POSTAL_POR_PROVINCIA: Record<string, string> = Object.fromEntries(
    Object.entries(PROVINCIA_POR_PREFIJO_POSTAL).map(([prefijo, provincia]) => [provincia, prefijo])
);

interface CampoConvertido {
    content?: string;
}

type CampoEntidadConvertido = Record<string, CampoConvertido>;

interface DocumentoCatConvertido {
    registre_ongd?: {
        children?: Array<{ entitat?: { children?: CampoEntidadConvertido[] } }>;
    };
}

interface RegistroCat {
    numeroRegistro?: string;
    nombre?: string;
    naturaleza?: string;
    cif?: string;
    direccion?: string;
    codigoPostal?: string;
    municipio?: string;
    telefono?: string;
    movil?: string;
    email?: string;
    web?: string;
}

interface RegistroCatPreparado {
    idOrigen?: string;
    nombre: string;
    provincia: string;
    municipio: string;
    codigoPostal: string;
    codigoPostalOriginal: string;
    /** Provincia de la que el municipio es capital (Barcelona, Girona, Lleida o Tarragona), si lo es. */
    provinciaMunicipio?: string;
    /** Por qué se descartó el CP de origen, si se descartó. */
    motivoCPDescartado?: string;
    /** Reparaciones hechas al preparar el registro; se informan solo si la entidad llega a insertarse. */
    reparaciones: string[];
    /** Claves (nº de registro y nombre+municipio) con las que se detectan duplicados dentro del fichero. */
    clavesDuplicado: string[];
    direccion: string;
    url?: string;
    contacto?: string;
    descripcion?: string;
    ambito?: Ambito;
}

export type ResumenImportacionCat = ResultadoExtractor;

const crearResumen = (): ResumenImportacionCat => ({
    extractor: 'CAT',
    provinciasInsertadas: 0,
    localidadesInsertadas: 0,
    entidadesInsertadas: 0,
    modificaciones: [],
    rechazados: [],
    duplicados: []
});

const obtenerValorOpcional = (value: string | undefined): string | undefined => {
    const normalized = value?.replace(/\s+/g, ' ').trim();
    return normalized || undefined;
};

const normalizarTextoCatalan = (value: string | undefined): string | undefined => {
    const normalized = obtenerValorOpcional(value);
    return normalized ? separarPalabrasPegadas(normalized) : undefined;
};

const normalizarClave = (value: string): string => value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');

/** Clave para comparar municipios sin artículo: "Hospitalet de Llobregat(L')" y "L'Hospitalet de Llobregat" dan la misma. */
const claveMunicipio = (municipio: string): string => normalizarClave(
    municipio
        .replace(/\s*\((?:l['’]|la|el|les|els)\)\s*$/i, '')
        .replace(/^\s*(?:l['’]\s*|(?:la|el|les|els)\s+)/i, '')
);

const municipioUsadoEnBusqueda = (municipio: string): string => {
    const tieneArticuloFinal = /\s*\(l'\)\s*$/i.test(municipio);
    const municipioBase = municipio.replace(/\s*\(l'\)\s*$/i, '');
    return normalizarDireccion(tieneArticuloFinal ? `l'${municipioBase}` : municipio);
};

/** Obtiene los registros CAT desde el wrapper (JSON del XML convertido). */
export const leerRegistrosCat = async (): Promise<RegistroCat[]> => {
    const baseUrl = config.api.baseUrl.replace(/\/+$/, '');
    const url = `${baseUrl}/api/wrappers/cat`;
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
        throw new Error(`Wrapper CAT respondió ${response.status} ${response.statusText}`);
    }
    const documentoConvertido = await response.json() as DocumentoCatConvertido;
    const entidades = documentoConvertido.registre_ongd?.children;

    if (!Array.isArray(entidades) || entidades.length === 0) {
        throw new Error('El documento CAT no contiene entidades en registre_ongd.');
    }

    return entidades.map((entry) => {
        const values: Record<string, string | undefined> = {};
        for (const field of entry.entitat?.children ?? []) {
            for (const [name, data] of Object.entries(field)) {
                values[name] = obtenerValorOpcional(data?.content);
            }
        }

        return {
            numeroRegistro: values.n_mero_registre,
            nombre: normalizarTextoCatalan(values.nom_de_l_entitat),
            naturaleza: normalizarTextoCatalan(values.naturalesa),
            cif: values.cif_entitat,
            direccion: normalizarTextoCatalan(values.adre_a),
            codigoPostal: values.codi_postal,
            municipio: normalizarTextoCatalan(values.municipi),
            telefono: values.tel_fon,
            movil: values.tel_fon_m_bil,
            email: values.correu_electr_nic,
            web: values.web
        };
    });
};

const normalizarCodigoPostal = (raw: string | undefined): { cp?: string; error?: string } => {
    const digits = (raw ?? '').replace(/\D/g, '');
    if (!digits) return { error: 'Código postal vacío' };

    // Cataluña usa CP que empiezan por 08, 17, 25 o 43; solo Barcelona admite
    // la reparación segura de un cero inicial ausente.
    const cp = digits.length === 4 ? `0${digits}` : digits;
    if (!/^\d{5}$/.test(cp)) return { error: `Código postal inválido: "${raw}"` };
    if (!PROVINCIA_POR_PREFIJO_POSTAL[cp.slice(0, 2)]) {
        return { error: `El código postal ${cp} no corresponde a una provincia catalana` };
    }
    return { cp };
};

const separarTelefonos = (value?: string): string[] =>
    (value ?? '').split(/[\/,;]/).map((phone) => phone.trim()).filter(Boolean);

const construirContacto = (registro: RegistroCat): string | undefined => {
    const telefonos = [...new Set(separarTelefonos(registro.telefono))];
    const moviles = [...new Set(separarTelefonos(registro.movil))].filter((movil) => !telefonos.includes(movil));
    const parts = [
        telefonos.length ? `Teléfono: ${telefonos.join(' / ')}` : undefined,
        moviles.length ? `Móvil: ${moviles.join(' / ')}` : undefined,
        obtenerValorOpcional(registro.email) ? `Email: ${obtenerValorOpcional(registro.email)}` : undefined
    ].filter((part): part is string => Boolean(part));
    return parts.length ? parts.join(' · ') : undefined;
};

const construirDescripcion = (registro: RegistroCat): string | undefined => {
    const parts = [
        obtenerValorOpcional(registro.numeroRegistro) ? `Número de registro: ${obtenerValorOpcional(registro.numeroRegistro)}` : undefined,
        obtenerValorOpcional(registro.naturaleza) ? `Naturaleza: ${obtenerValorOpcional(registro.naturaleza)}` : undefined,
        obtenerValorOpcional(registro.cif) ? `CIF: ${obtenerValorOpcional(registro.cif)}` : undefined
    ].filter((part): part is string => Boolean(part));
    return parts.length ? parts.join(' · ') : undefined;
};

const PALABRAS_CLAVE_AMBITO: Array<[Ambito, string[]]> = [
    ['MAYORES', ['gentgran', 'mayores', 'ancians', 'terceraedad']],
    ['DISCAPACIDAD', ['discapacitat', 'discapacidad', 'minusval', 'sindromededown', 'autis']],
    ['SALUD_MENTAL', ['salutmental', 'saludmental', 'psiquiat']],
    ['INFANCIA_Y_JUVENTUD', ['infan', 'jove', 'juvent', 'nens', 'menors', 'esplai']],
    ['MUJER', ['dones', 'mujer', 'muller', 'feminis']],
    ['MIGRACION', ['migra', 'refugi', 'immigra', 'inmigra']],
    ['EDUCACION_Y_FORMACION', ['educaci', 'formaci', 'escola', 'escuela']],
    ['EMPLEO_E_INSERCION_LABORAL', ['ocupaci', 'empleo', 'inserci', 'laboral']],
    ['SALUD_Y_ATENCION_SOCIOSANITARIA', ['sanit', 'salut', 'salud', 'cruzroja', 'creuroja']],
    ['VOLUNTARIADO_Y_PARTICIPACION_COMUNITARIA', ['voluntari', 'comunitari']],
    ['CULTURA_Y_DESARROLLO_COMUNITARIO', ['cultur', 'desenvolupament', 'desarrollo']]
];

const obtenerAmbito = (nombre: string): Ambito | undefined => {
    const text = normalizarClave(nombre);
    for (const [ambito, keywords] of PALABRAS_CLAVE_AMBITO) {
        if (keywords.some((keyword) => text.includes(keyword))) return ambito;
    }
    return undefined;
};

/** Prepara y valida registros sin consultar MongoDB ni iniciar el navegador. */
const prepararRegistros = (records: RegistroCat[], summary: ResumenImportacionCat): RegistroCatPreparado[] => {
    const prepared: RegistroCatPreparado[] = [];

    records.forEach((record, index) => {
        const nombre = obtenerValorOpcional(record.nombre);
        const municipio = obtenerValorOpcional(record.municipio);
        const label = nombre ?? obtenerValorOpcional(record.numeroRegistro) ?? `registro ${index + 1}`;
        const reject = (motivo: string): void => {
            summary.rechazados.push({ registro: label, motivo });
            console.warn(red(`[CAT] Rechazado - ${label}: ${motivo}`));
        };

        if (!nombre) return reject('Sin nombre de entidad');
        if (!municipio) return reject('Sin municipio');
        const direccion = obtenerValorOpcional(record.direccion);
        if (!direccion) return reject('Sin dirección (obligatoria en el esquema global)');

        const postal = normalizarCodigoPostal(record.codigoPostal);
        const originalCP = obtenerValorOpcional(record.codigoPostal) ?? '';
        let codigoPostal = postal.cp ?? '';
        let motivoCPDescartado: string | undefined;
        const reparaciones: string[] = [];
        const provinciaMunicipio = Object.values(PROVINCIA_POR_PREFIJO_POSTAL)
            .find((provincia) => normalizarClave(provincia) === normalizarClave(municipio));
        const provinciaCodigoPostal = codigoPostal
            ? PROVINCIA_POR_PREFIJO_POSTAL[codigoPostal.slice(0, 2)]
            : undefined;

        if (codigoPostal && provinciaMunicipio && provinciaCodigoPostal !== provinciaMunicipio) {
            motivoCPDescartado = `El CP "${originalCP}" es de ${provinciaCodigoPostal} y no corresponde al municipio ${municipio}`;
            codigoPostal = '';
        } else if (originalCP && !postal.cp) {
            motivoCPDescartado = `El CP "${originalCP}" no es válido para Cataluña`;
        } else if (postal.cp && postal.cp !== originalCP.replace(/\D/g, '')) {
            reparaciones.push(`Código postal "${originalCP}" normalizado a "${postal.cp}"`);
        }
        if (motivoCPDescartado) {
            console.warn(orange(`[CAT] ${label}: ${motivoCPDescartado}; se buscará el CP con las coordenadas GPS.`));
        }

        // El duplicado no se decide aquí: solo lo es si una aparición anterior llegó a insertarse.
        const registration = obtenerValorOpcional(record.numeroRegistro);
        const clavesDuplicado = [`entidad:${normalizarClave(nombre)}|${claveMunicipio(municipio)}`];
        if (registration) clavesDuplicado.push(`registro:${normalizarClave(registration)}`);

        prepared.push({
            idOrigen: obtenerValorOpcional(record.numeroRegistro),
            clavesDuplicado,
            nombre,
            municipio,
            provincia: codigoPostal ? PROVINCIA_POR_PREFIJO_POSTAL[codigoPostal.slice(0, 2)] : '',
            codigoPostal,
            codigoPostalOriginal: originalCP,
            provinciaMunicipio,
            motivoCPDescartado,
            reparaciones,
            direccion,
            url: normalizarUrl(record.web),
            contacto: construirContacto(record),
            descripcion: construirDescripcion(record),
            ambito: obtenerAmbito(nombre)
        });
    });
    return prepared;
};

interface Coordenadas {
    latitud: number;
    longitud: number;
    codigoPostal?: string;
}

const obtenerCoordenadas = async (
    direccionBusqueda: string,
    municipio: string,
    codigoPostal?: string
): Promise<Coordenadas | undefined> => {
    const postal = codigoPostal ? `${codigoPostal} ` : '';
    const address = `${direccionBusqueda}, ${postal}${municipioUsadoEnBusqueda(municipio)}, España`;
    try {
        const result = await conseguirCoordenadasGPS(address);
        const latitud = Number(result.latitud);
        const longitud = Number(result.longitud);
        if (!result.latitud || !result.longitud || !Number.isFinite(latitud) || !Number.isFinite(longitud)) {
            return undefined;
        }
        if (latitud < -90 || latitud > 90 || longitud < -180 || longitud > 180) return undefined;
        const codigoPostalGPS = /^\d{5}$/.test(result.codigo_postal) ? result.codigo_postal : undefined;
        return {
            latitud,
            longitud,
            ...(codigoPostalGPS ? { codigoPostal: codigoPostalGPS } : {})
        };
    } catch {
        return undefined;
    }
};

/**
 * Comprueba el CP obtenido con GPS (solo se usa cuando la entidad no trae un CP válido)
 * contra los datos de la entidad: debe ser catalán y, si el municipio es capital de
 * provincia, de esa capital. No se mira la dirección que devuelve la web.
 * Devuelve el motivo de la incoherencia, o undefined si el CP es válido.
 */
export const comprobarCodigoPostalGPS = (
    cp: string | undefined,
    municipio: string,
    provinciaMunicipio?: string
): string | undefined => {
    if (!cp) return 'El GPS no devolvió un código postal válido';

    const provinciaGPS = PROVINCIA_POR_PREFIJO_POSTAL[cp.slice(0, 2)];
    if (!provinciaGPS) return `El CP devuelto por GPS ("${cp}") no es de una provincia catalana`;

    if (provinciaMunicipio) {
        if (provinciaGPS !== provinciaMunicipio) {
            return `El CP devuelto por GPS ("${cp}") es de ${provinciaGPS}, pero ${municipio} es de ${provinciaMunicipio}`;
        }
        // En España, los CP de la capital de provincia tienen un 0 como tercera cifra
        // (08001-08042 Barcelona); el resto de municipios, no (08226 Terrassa).
        if (cp[2] !== '0') return `El CP devuelto por GPS (${cp}) no es de la ciudad de ${municipio}`;
    }
    return undefined;
};

/**
 * Si el CP de origen se descartó y el municipio es capital de provincia, propone el CP con
 * el prefijo de su provincia y las tres últimas cifras originales (17012 -> 08012 para
 * Barcelona). Solo se usa para orientar la búsqueda: el resultado se valida igualmente.
 */
const codigoPostalCandidato = (record: RegistroCatPreparado): string | undefined => {
    if (record.codigoPostal || !record.provinciaMunicipio) return undefined;
    const digitos = record.codigoPostalOriginal.replace(/\D/g, '');
    const prefijo = PREFIJO_POSTAL_POR_PROVINCIA[record.provinciaMunicipio];
    if (digitos.length !== 5 || !prefijo) return undefined;
    const candidato = `${prefijo}${digitos.slice(2)}`;
    return candidato[2] === '0' ? candidato : undefined;
};

/** La web de GPS a veces da coordenadas sin CP (p. ej. en plazas): se busca por coordenadas. */
const completarCodigoPostal = async (
    coordenadas: Coordenadas,
    record: RegistroCatPreparado
): Promise<string | undefined> => {
    console.warn(orange(
        `[CAT] El GPS no devolvió CP para "${record.nombre}"; se busca por coordenadas.`
    ));
    const codigoPostalInverso = await conseguirCodigoPostalPorCoordenadas(coordenadas.latitud, coordenadas.longitud);
    return /^\d{5}$/.test(codigoPostalInverso) ? codigoPostalInverso : undefined;
};

interface UbicacionCat {
    latitud: number;
    longitud: number;
    codigoPostal: string;
    provincia: string;
    reparacion?: string;
}

/**
 * Geocodifica el registro con su dirección, CP y municipio. Si el CP de origen es válido,
 * se busca con él y se guarda tal cual: del GPS solo se toman las coordenadas. Si no lo es,
 * se prueba el CP candidato y luego ningún CP, y se acepta el primer CP del GPS coherente
 * con el municipio; si ninguno lo es, devuelve el motivo del rechazo (R5).
 */
const geolocalizarRegistro = async (
    record: RegistroCatPreparado
): Promise<UbicacionCat | { motivoRechazo: string }> => {
    const direccionBusqueda = normalizarDireccion(record.direccion);
    if (direccionBusqueda !== record.direccion) {
        console.log(orange(
            `[CAT] Dirección adaptada para la búsqueda: "${record.direccion}" -> "${direccionBusqueda}"`
        ));
    }

    const candidato = codigoPostalCandidato(record);
    const codigosPostalesBusqueda: Array<string | undefined> = [];
    if (record.codigoPostal) codigosPostalesBusqueda.push(record.codigoPostal);
    if (candidato) codigosPostalesBusqueda.push(candidato);
    codigosPostalesBusqueda.push(undefined);

    let ultimaIncoherencia: string | undefined;
    for (const codigoPostalBusqueda of codigosPostalesBusqueda) {
        if (codigoPostalBusqueda && codigoPostalBusqueda === candidato) {
            console.log(orange(
                `[CAT] Se prueba el CP ${candidato} (prefijo de ${record.provinciaMunicipio} con las cifras del CP "${record.codigoPostalOriginal}").`
            ));
        }
        const coordenadas = await obtenerCoordenadas(direccionBusqueda, record.municipio, codigoPostalBusqueda);
        if (!coordenadas) continue;

        // CP de origen válido: se conserva y no se compara con lo que devuelva la web.
        if (record.codigoPostal && codigoPostalBusqueda === record.codigoPostal) {
            return {
                latitud: coordenadas.latitud,
                longitud: coordenadas.longitud,
                codigoPostal: record.codigoPostal,
                provincia: record.provincia
            };
        }

        const codigoPostal = coordenadas.codigoPostal ?? await completarCodigoPostal(coordenadas, record);
        const incoherencia = comprobarCodigoPostalGPS(
            codigoPostal,
            record.municipio,
            record.provinciaMunicipio
        );
        if (incoherencia || !codigoPostal) {
            ultimaIncoherencia = incoherencia;
            console.warn(orange(`[CAT] Resultado GPS descartado para "${record.nombre}": ${incoherencia}`));
            continue;
        }

        const provincia = PROVINCIA_POR_PREFIJO_POSTAL[codigoPostal.slice(0, 2)];
        const causa = record.motivoCPDescartado ?? 'Código postal vacío en origen';
        const reparacion = `${causa}; se usa el CP "${codigoPostal}" obtenido con GPS`;
        console.log(orange(`[CAT] Código postal obtenido desde GPS para "${record.nombre}": ${codigoPostal}`));
        return { latitud: coordenadas.latitud, longitud: coordenadas.longitud, codigoPostal, provincia, reparacion };
    }

    return { motivoRechazo: ultimaIncoherencia ?? 'No se pudieron obtener coordenadas válidas' };
};

interface ResultadoGuardadoCat {
    provinciaNueva: boolean;
    localidadNueva: boolean;
}

const guardarEntidadCat = async (
    record: RegistroCatPreparado & { ambito: Ambito; codigoPostal: string; provincia: string },
    coordenadas: Coordenadas
): Promise<ResultadoGuardadoCat> => {
    let idProvinciaNueva: mongoose.Types.ObjectId | undefined;
    let idLocalidadNueva: mongoose.Types.ObjectId | undefined;

    try {
        const provinciaExistente = await Provincia.findOne({ nombre: record.provincia }).exec();
        const localidadExistente = provinciaExistente
            ? await Localidad.findOne({
                nombre: record.municipio,
                provincia: provinciaExistente._id
            }).exec()
            : null;

        const provincia = provinciaExistente ?? await Provincia.create({ nombre: record.provincia });
        if (!provinciaExistente) idProvinciaNueva = provincia._id;

        const localidad = localidadExistente ?? await Localidad.create({
            nombre: record.municipio,
            provincia: provincia._id
        });
        if (!localidadExistente) idLocalidadNueva = localidad._id;

        if (await Entidad.exists({ nombre: record.nombre, localidad: localidad._id })) {
            throw new Error('Entidad duplicada: ya existe en la base de datos.');
        }

        await Entidad.create({
            nombre: record.nombre,
            fuente: 'CAT',
            id_origen: record.idOrigen,
            ambito: record.ambito,
            direccion: record.direccion,
            codigo_postal: record.codigoPostal,
            latitud: coordenadas.latitud,
            longitud: coordenadas.longitud,
            localidad: localidad._id,
            ...(record.url ? { URL: record.url } : {}),
            ...(record.contacto ? { contacto: record.contacto } : {}),
            ...(record.descripcion ? { descripcion: record.descripcion } : {})
        });

        return {
            provinciaNueva: !provinciaExistente,
            localidadNueva: !localidadExistente
        };
    } catch (error: unknown) {
        if (idLocalidadNueva) await Localidad.deleteOne({ _id: idLocalidadNueva }).exec();
        if (idProvinciaNueva) await Provincia.deleteOne({ _id: idProvinciaNueva }).exec();
        throw error;
    }
};

const clasificarRegistros = async (
    registros: RegistroCatPreparado[],
    resumen: ResumenImportacionCat
): Promise<Array<RegistroCatPreparado & { ambito: Ambito }>> => {
    const ambitosIA = await clasificarAmbitosConIA(
        registros.map(({ nombre, descripcion }) => ({ nombre, descripcion }))
    );

    registros.forEach((registro, indice) => {
        registro.ambito = ambitosIA[indice] ?? registro.ambito;
    });

    return registros.filter((registro): registro is RegistroCatPreparado & { ambito: Ambito } => {
        if (registro.ambito) return true;
        resumen.rechazados.push({
            registro: registro.nombre,
            motivo: 'No se pudo determinar un ámbito válido'
        });
        console.warn(red(`[CAT] Rechazado - ${registro.nombre}: No se pudo determinar un ámbito válido`));
        return false;
    });
};

/** Importa entidades válidas; cada registro falla de forma aislada. */
export const extractCAT = async (): Promise<ResumenImportacionCat> => {
    const summary = crearResumen();
    // Fases 1 y 2: leer el XML y convertirlo a registros internos.
    const registrosConvertidos = await leerRegistrosCat();
    // Fase 3: validar datos y descartar duplicados.
    const records = prepararRegistros(registrosConvertidos, summary);

    // Fase 4: obtener el ámbito de cada entidad con IA o clasificación local.
    console.log(`[CAT] ${records.length} registros válidos preparados. Clasificando ámbitos...`);
    const recordsConAmbito = await clasificarRegistros(records, summary);
    console.log('[CAT] Clasificación terminada. Geocodificando e importando entidades...');

    // Claves de las entidades ya insertadas en esta ejecución.
    const clavesInsertadas = new Set<string>();

    for (const [index, record] of recordsConAmbito.entries()) {
        try {
            if (record.clavesDuplicado.some((clave) => clavesInsertadas.has(clave))) {
                summary.duplicados.push({ registro: record.nombre, motivo: 'Registro duplicado dentro del fichero' });
                console.warn(red(`[CAT] Duplicado - ${record.nombre}: Registro duplicado dentro del fichero`));
                continue;
            }

            console.log(`[CAT] Consultando ubicación ${index + 1}/${recordsConAmbito.length}: ${record.nombre}`);

            // Fase 5: buscar las coordenadas y comprobar que caen en el municipio del registro.
            const ubicacion = await geolocalizarRegistro(record);
            if ('motivoRechazo' in ubicacion) {
                summary.rechazados.push({ registro: record.nombre, motivo: ubicacion.motivoRechazo });
                console.warn(red(`[CAT] Rechazado - ${record.nombre}: ${ubicacion.motivoRechazo}`));
                continue;
            }
            const { codigoPostal, provincia, reparacion } = ubicacion;

            // Fase 6: crear relaciones e insertar la entidad en MongoDB.
            const resultadoGuardado = await guardarEntidadCat(
                { ...record, codigoPostal, provincia },
                { latitud: ubicacion.latitud, longitud: ubicacion.longitud }
            );
            if (resultadoGuardado.provinciaNueva) summary.provinciasInsertadas += 1;
            if (resultadoGuardado.localidadNueva) summary.localidadesInsertadas += 1;
            summary.entidadesInsertadas += 1;
            record.clavesDuplicado.forEach((clave) => clavesInsertadas.add(clave));
            console.log(green(`[CAT] Entidad insertada: "${record.nombre}"`));

            // Una sola entrada por registro reparado, para que el recuento cuadre con el volcado.
            const reparaciones = reparacion ? [...record.reparaciones, reparacion] : record.reparaciones;
            if (reparaciones.length) {
                summary.modificaciones.push({ registro: record.nombre, motivo: reparaciones.join('; ') });
            }
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            summary.rechazados.push({ registro: record.nombre, motivo: `Error al guardar: ${message}` });
            console.warn(red(`[CAT] Rechazado - ${record.nombre}: Error al guardar: ${message}`));
        }
    }

    console.log(
        `[CAT] Resumen: ${summary.entidadesInsertadas} entidades, ` +
        `${summary.localidadesInsertadas} localidades y ${summary.provinciasInsertadas} provincias insertadas; ` +
        `${summary.modificaciones.length} modificaciones, ${summary.rechazados.length} rechazados y ` +
        `${summary.duplicados.length} duplicados.`
    );
    imprimirIncidencias('Modificación', summary.modificaciones);
    imprimirIncidencias('Rechazado', summary.rechazados);
    imprimirIncidencias('Duplicado', summary.duplicados);
    return summary;
};

const imprimirIncidencias = (label: string, incidencias: IncidenciaExtractor[]): void => {
    const color = label === 'Modificación' ? orange : red;
    incidencias.slice(0, 20).forEach(({ registro, motivo }) => {
        console.log(color(`[CAT] ${label} - ${registro}: ${motivo}`));
    });
    if (incidencias.length > 20) console.log(`[CAT] ${label}: ... y ${incidencias.length - 20} más`);
};

const run = async (): Promise<void> => {
    console.log('[CAT] Conectando a MongoDB y obteniendo datos desde wrappers...');
    await connectDB();
    const summary = await extractCAT();
    console.log(
        `[CAT] Importación completada: ${summary.entidadesInsertadas} entidades, ` +
        `${summary.provinciasInsertadas} provincias y ${summary.localidadesInsertadas} localidades insertadas.`
    );
    console.log(
        `[CAT] Modificaciones: ${summary.modificaciones.length}, rechazados: ${summary.rechazados.length}, ` +
        `duplicados: ${summary.duplicados.length}.`
    );
};

if (require.main === module) {
    run()
        .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[CAT] Error durante la importación: ${message}`);
            process.exitCode = 1;
        })
        .finally(async () => {
            if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
        });
}

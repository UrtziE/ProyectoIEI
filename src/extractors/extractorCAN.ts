import mongoose from 'mongoose';
import connectDB from '../config/database';
import Entidad, { Ambito } from '../models/Entidad';
import Localidad from '../models/Localidad';
import Provincia from '../models/Provincia';
import vaciarBaseDatos from '../utils/vaciarBaseDatos';
import { green, orange, red } from '../utils/terminalOutput';
import { normalizarUrl } from '../utils/normalizarUrl';
import { normalizarDireccion } from '../utils/normalizarDireccion';
import type { IncidenciaExtractor, ResultadoExtractor } from './resultadoExtractor';
import config from '../config/config';
import {conseguirCoordenadasGPS} from '../robot/seleniumScraper'
const VALOR_DESCONOCIDO = '_U';
const PROVINCIAS_CANARIAS: Record<string, string> = {
    '35': 'Las Palmas',
    '38': 'Santa Cruz de Tenerife'
};
const PROVINCIA_POR_ISLA: Record<string, string> = {
    TF: '38',
    LP: '38',
    LG: '38',
    EH: '38',
    GC: '35',
    LZ: '35',
    FV: '35'
};

interface RegistroCan {
    denominacion?: string;
    numero_registro?: string;
    direccion_tipo_via?: string;
    direccion_nombre_via?: string;
    direccion_numero?: string;
    direccion_complemento?: string;
    direccion_provincia_id?: string;
    direccion_isla_nombre?: string;
    direccion_isla_id?: string;
    telefono_1?: string;
    telefono_2?: string;
    pagina_web?: string;
    area_nombre?: string;
    subarea_nombre?: string;
    direccion_provincia_nombre?: string;
    direccion_municipio_id?: string;
    direccion_municipio_nombre?: string;
}

interface OpcionesExtraccion {
    clearDatabase?: boolean;
}

const imprimirRechazos = (rechazados: IncidenciaExtractor[]): void => {
    rechazados.slice(0, 20).forEach(({ registro, motivo }) => {
        console.log(red(`[CAN] Rechazado - ${registro}: ${motivo}`));
    });
    if (rechazados.length > 20) {
        console.log(`[CAN] Rechazado: ... y ${rechazados.length - 20} más`);
    }
};

const imprimirReparaciones = (reparaciones: IncidenciaExtractor[]): void => {
    console.log(`[CAN] Reparaciones (${reparaciones.length}):`);
    if (reparaciones.length === 0) {
        console.log('[CAN] Sin reparaciones.');
        return;
    }
    reparaciones.slice(0, 20).forEach(({ registro, motivo }) => {
        console.log(orange(`[CAN] Reparado - ${registro}: ${motivo}`));
    });
    if (reparaciones.length > 20) {
        console.log(`[CAN] Reparado: ... y ${reparaciones.length - 20} más`);
    }
};

const imprimirDuplicados = (duplicados: IncidenciaExtractor[]): void => {
    duplicados.slice(0, 20).forEach(({ registro, motivo }) => {
        console.log(red(`[CAN] Rechazado por duplicado - ${registro}: ${motivo}`));
    });
    if (duplicados.length > 20) {
        console.log(red(`[CAN] Rechazados por duplicado: ... y ${duplicados.length - 20} más`));
    }
};

const obtenerTextoObligatorio = (
    value: string | undefined,
    field: string,
    index: number,
    permitirDescripcionDesconocida = false
): string => {
    const trimmedValue = value?.trim();
    const isUnknownDescription = trimmedValue ? /^desconocid/i.test(trimmedValue) : false;
    if (!trimmedValue || trimmedValue === VALOR_DESCONOCIDO ||
        (isUnknownDescription && !permitirDescripcionDesconocida)) {
        throw new Error(`Falta un valor válido para el campo "${field}" en el registro ${index + 1}.`);
    }

    return trimmedValue;
};

const copiarTextoOpcional = (value: string | undefined): string | undefined => {
    if (!value || value === VALOR_DESCONOCIDO || value.trim() === '') {
        return undefined;
    }

    return value.trim();
};

const normalizarCategoria = (valor: string | undefined): string => (valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

interface ReglaAmbito {
    area?: string;
    subarea?: string;
    ambito: Ambito;
}

// Cada objeto combina sus campos con AND. Las reglas de un mismo ámbito son OR.
const REGLAS_AMBITO: ReglaAmbito[] = [
    { area: 'Tercera Edad', ambito: 'MAYORES' },
    { area: 'Discapacidad', ambito: 'DISCAPACIDAD' },
    { area: 'Menores Y Juventud', ambito: 'INFANCIA_Y_JUVENTUD' },
    { area: 'Mujer', ambito: 'MUJER' },
    { area: 'Exclusión Social', ambito: 'INCLUSION_SOCIAL' },
    { area: 'Drogodependencia', ambito: 'SALUD_Y_ATENCION_SOCIOSANITARIA' },
    { area: 'Voluntariado', ambito: 'VOLUNTARIADO_Y_PARTICIPACION_COMUNITARIA' },
    { subarea: 'Otros', ambito: 'VOLUNTARIADO_Y_PARTICIPACION_COMUNITARIA' },
    {
        area: 'Varios',
        subarea: 'Comedores Sociales Casas Hogar Comunidades Religiosas Talleres Sociales Desarrollo Social E Inserción Social Y Fomento Y Empleo',
        ambito: 'INCLUSION_SOCIAL'
    },
    { area: 'Varios', subarea: 'Migración', ambito: 'MIGRACION' },
    { area: 'Varios', subarea: 'Discapacidad', ambito: 'DISCAPACIDAD' },
    { area: 'Varios', subarea: 'Centros Ocupacionales', ambito: 'DISCAPACIDAD' },
    { area: 'Varios', subarea: 'Asociaciones de Enfermos', ambito: 'SALUD_MENTAL' },
    { area: 'Varios', subarea: 'Enfermos Relacionadas Con El Asilo Socio Sanitario Organizaciones Relacionadas Con Autoayuda Terapias Y Salud', ambito: 'SALUD_MENTAL' },
    { area: 'Varios', subarea: 'Mujer', ambito: 'MUJER' },
    { area: 'Varios', subarea: 'Exclusión Social II', ambito: 'INCLUSION_SOCIAL' },
    { area: 'Varios', subarea: 'Asociaciones De Igualdad Lgtbi', ambito: 'INCLUSION_SOCIAL' },
    { area: 'Varios', subarea: 'Asociaciones Sociales Casas Hogar Comunidades Religiosas Talleres Sociales Desarrollo Social E Inserción Social Y Fomento Y Empleo', ambito: 'INCLUSION_SOCIAL' },
    { area: 'Varios', subarea: 'Ciencia Tecnología Investigación E Innovación Medio Ambiente Ecología Patrimonio Histórico Cultural', ambito: 'EDUCACION_Y_FORMACION' },
    { area: 'Varios', subarea: 'Asociaciones De Trabajadores Empresarios Sindicatos Colegios Profesionales Universidades', ambito: 'EMPLEO_E_INSERCION_LABORAL' },
    { area: 'Varios', subarea: 'Drogodependencia', ambito: 'SALUD_Y_ATENCION_SOCIOSANITARIA' },
    { area: 'Varios', subarea: 'Asuntos Sanitarios', ambito: 'SALUD_Y_ATENCION_SOCIOSANITARIA' },
    { area: 'Varios', subarea: 'Asociaciones Culturales', ambito: 'CULTURA_Y_DESARROLLO_COMUNITARIO' },
    { area: 'Varios', subarea: 'Deportivas Socio Educativas Socio Culturales', ambito: 'CULTURA_Y_DESARROLLO_COMUNITARIO' },
    { area: 'Varios', subarea: 'Asociaciones De Vecinos Y Juveniles', ambito: 'CULTURA_Y_DESARROLLO_COMUNITARIO' },
    { area: 'Varios', ambito: 'VOLUNTARIADO_Y_PARTICIPACION_COMUNITARIA' }
];

const obtenerAmbito = (area: string, subarea: string | undefined): Ambito => {
    const areaNormalizada = normalizarCategoria(area);
    const subareaNormalizada = normalizarCategoria(subarea);
    const regla = REGLAS_AMBITO.find(({ area: areaEsperada, subarea: subareaEsperada }) =>
        (areaEsperada === undefined || areaNormalizada === normalizarCategoria(areaEsperada)) &&
        (subareaEsperada === undefined || subareaNormalizada.includes(normalizarCategoria(subareaEsperada)))
    );

    if (regla) return regla.ambito;

    throw new Error(`No existe un mapping de ambito para area "${area}" y subarea "${subarea ?? VALOR_DESCONOCIDO}".`);
};

const construirDireccion = (
    registro: RegistroCan,
    provincia: string | undefined,
    municipio: string
): string => {
    const via = [
        registro.direccion_tipo_via,
        registro.direccion_nombre_via,
        registro.direccion_numero
    ].map(copiarTextoOpcional)
        .filter((value): value is string => value !== undefined)
        .join(' ');
    const viaNormalizada = normalizarDireccion(via);
    if (viaNormalizada !== via) {
        console.log(orange(`[CAN] Dirección adaptada para la búsqueda: "${via}" -> "${viaNormalizada}"`));
    }
    const ubicacion = [
        municipio,
        copiarTextoOpcional(registro.direccion_isla_nombre),
        ...(provincia && normalizarCategoria(municipio) !== normalizarCategoria(provincia) ? [provincia] : [])
    ]
        .filter((value): value is string => value !== undefined)
        .join(', ');

    return [viaNormalizada, ubicacion].filter((value) => value !== '').join(', ');
};

const construirTextoCompuesto = (
    parte1: string | undefined,
    parte2: string | undefined
): string | undefined => {
    const primerValor = copiarTextoOpcional(parte1);
    const segundoValor = copiarTextoOpcional(parte2);
    if (primerValor && segundoValor) {
        return primerValor + ' / ' + segundoValor;
    }  
    if (primerValor) {
        return primerValor;
    }
    if (segundoValor) {
        return segundoValor;
    }
    return undefined;
};


interface DatosCanPreparados {
    idOrigen?: string;
    nombre: string;
    ambito: Ambito;
    direccion: string;
    codigoPostal: string;
    latitud: number;
    longitud: number;
    descripcion?: string;
    contacto?: string;
    provincia: string;
    municipio: string;
    url?: string;
    modificaciones: IncidenciaExtractor[];
}

const obtenerCodigoProvinciaCanaria = (registro: RegistroCan): string | undefined => {
    const codigoIsla = registro.direccion_isla_id?.trim().toLocaleUpperCase('es');
    if (codigoIsla && PROVINCIA_POR_ISLA[codigoIsla]) {
        return PROVINCIA_POR_ISLA[codigoIsla];
    }

    const nombreIsla = normalizarCategoria(registro.direccion_isla_nombre);
    if (['tenerife', 'la palma', 'la gomera', 'el hierro'].includes(nombreIsla)) return '38';
    if (['gran canaria', 'lanzarote', 'fuerteventura'].includes(nombreIsla)) return '35';

    const codigoFuente = registro.direccion_provincia_id?.trim();
    if (codigoFuente && PROVINCIAS_CANARIAS[codigoFuente]) return codigoFuente;

    const nombreFuente = normalizarCategoria(registro.direccion_provincia_nombre);
    if (nombreFuente === 'las palmas') return '35';
    if (nombreFuente === 'santa cruz de tenerife') return '38';

    const codigoMunicipio = registro.direccion_municipio_id?.trim().slice(0, 2);
    if (codigoMunicipio && PROVINCIAS_CANARIAS[codigoMunicipio]) return codigoMunicipio;
    return undefined;
};

const prepararRegistroCan = async (
    registro: RegistroCan,
    indice: number
): Promise<DatosCanPreparados> => {
    const nombre = obtenerTextoObligatorio(registro.denominacion, 'denominacion', indice);
    const provinciaCodigoIndicada = obtenerCodigoProvinciaCanaria(registro);
    const provinciaIndicada = provinciaCodigoIndicada
        ? PROVINCIAS_CANARIAS[provinciaCodigoIndicada]
        : undefined;
    const provinciaIdFuente = registro.direccion_provincia_id?.trim();
    const provinciaNombreFuente = normalizarCategoria(registro.direccion_provincia_nombre);
    const codigoProvinciaNombreFuente = provinciaNombreFuente === 'las palmas' ? '35' :
        provinciaNombreFuente === 'santa cruz de tenerife' ? '38' : undefined;
    const municipio = obtenerTextoObligatorio(
        registro.direccion_municipio_nombre,
        'direccion_municipio_nombre',
        indice
    );
    const area = obtenerTextoObligatorio(registro.area_nombre, 'area_nombre', indice);
    const ambito = obtenerAmbito(area, copiarTextoOpcional(registro.subarea_nombre));
    const direccionBusqueda = construirDireccion(registro, provinciaIndicada, municipio);
    const coordenadas = await conseguirCoordenadasGPS(direccionBusqueda);
    const codigoPostal = coordenadas.codigo_postal?.trim() ?? '';

    if (!/^\d{5}$/.test(codigoPostal)) {
        throw new Error(`Código postal inválido o fuera de Canarias: "${codigoPostal}"`);
    }
    const codigoPostalProvincia = codigoPostal.slice(0, 2);
    if (!PROVINCIAS_CANARIAS[codigoPostalProvincia]) {
        throw new Error(`El código postal "${codigoPostal}" no pertenece a una provincia canaria.`);
    }
    if (provinciaCodigoIndicada && codigoPostalProvincia !== provinciaCodigoIndicada) {
        throw new Error(
            `El CP "${codigoPostal}" corresponde a ${PROVINCIAS_CANARIAS[codigoPostalProvincia]}, ` +
            `pero la isla/provincia/códigos del registro indican ${provinciaIndicada}; ` +
            `registro rechazado por incoherencia.`
        );
    }
    const provinciaCodigo = provinciaCodigoIndicada ?? codigoPostalProvincia;
    const provincia = PROVINCIAS_CANARIAS[provinciaCodigo];
    const provinciaIdMapeada = PROVINCIAS_CANARIAS[provinciaIdFuente ?? ''];
    const provinciaNombreMapeada = codigoProvinciaNombreFuente
        ? PROVINCIAS_CANARIAS[codigoProvinciaNombreFuente]
        : undefined;
    const provinciasFuente = [provinciaIdMapeada, provinciaNombreMapeada]
        .filter((nombre): nombre is string => nombre !== undefined);
    const provinciaFuenteCorrecta = provinciasFuente.length > 0 &&
        provinciasFuente.every((nombre) => nombre === provincia);
    const modificaciones: IncidenciaExtractor[] = [];
    if (!provinciaFuenteCorrecta) {
        const provinciaOriginal = registro.direccion_provincia_nombre?.trim() || VALOR_DESCONOCIDO;
        const metodoInferencia = provinciaCodigoIndicada
            ? 'la información local de isla, provincia y municipio'
            : 'el diccionario local de códigos postales';
        modificaciones.push({
            registro: nombre,
            motivo: `Provincia ausente, desconocida o incoherente ("${provinciaOriginal}") → ${provincia}, corregida mediante ${metodoInferencia}.`
        });
    }
    const codigoMunicipio = registro.direccion_municipio_id?.trim();
    if (codigoMunicipio && /^(35|38)\d{3}$/.test(codigoMunicipio) &&
        codigoMunicipio.slice(0, 2) !== provinciaCodigo) {
        modificaciones.push({
            registro: nombre,
            motivo: `El código municipal ${codigoMunicipio} contradice la provincia ${provincia}; se conserva la provincia y localidad nominales y se ignora ese código.`
        });
    }

    const longitud = coordenadas.longitud ? Number(coordenadas.longitud) : undefined;
    const latitud = coordenadas.latitud ? Number(coordenadas.latitud) : undefined;
    if (longitud === undefined || latitud === undefined ||
        !Number.isFinite(longitud) || !Number.isFinite(latitud)) {
        throw new Error('No se obtuvieron coordenadas válidas');
    }

    const direccion = construirDireccion(registro, provincia, municipio);
    return {
        idOrigen: copiarTextoOpcional(registro.numero_registro),
        nombre,
        ambito,
        direccion,
        codigoPostal,
        longitud,
        latitud,
        descripcion: construirTextoCompuesto(registro.subarea_nombre, registro.area_nombre),
        contacto: construirTextoCompuesto(registro.telefono_1, registro.telefono_2),
        provincia,
        municipio,
        url: normalizarUrl(registro.pagina_web),
        modificaciones
    };
};

const guardarRegistroCan = async (
    datos: DatosCanPreparados
): Promise<{ provinciaNueva: boolean; localidadNueva: boolean }> => {
    let idProvinciaNueva: mongoose.Types.ObjectId | undefined;
    let idLocalidadNueva: mongoose.Types.ObjectId | undefined;

    try {
        const provinciaExistente = await Provincia.findOne({ nombre: datos.provincia }).exec();
        const provincia = provinciaExistente ??
            await Provincia.create({ nombre: datos.provincia });
        if (!provinciaExistente) idProvinciaNueva = provincia._id;

        const localidadExistente = await Localidad.findOne({
            nombre: datos.municipio,
            provincia: provincia._id
        }).exec();
        const localidad = localidadExistente ?? await Localidad.create({
            nombre: datos.municipio,
            provincia: provincia._id
        });
        if (!localidadExistente) idLocalidadNueva = localidad._id;

        if (await Entidad.exists({ nombre: datos.nombre, localidad: localidad._id })) {
            throw new Error('Entidad duplicada: ya existe en la base de datos.');
        }

        await Entidad.create({
            nombre: datos.nombre,
            fuente: 'CAN',
            id_origen: datos.idOrigen,
            ambito: datos.ambito,
            direccion: datos.direccion,
            codigo_postal: datos.codigoPostal,
            longitud: datos.longitud,
            latitud: datos.latitud,
            ...(datos.descripcion ? { descripcion: datos.descripcion } : {}),
            ...(datos.contacto ? { contacto: datos.contacto } : {}),
            localidad: localidad._id,
            ...(datos.url ? { URL: datos.url } : {})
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

const obtenerClaveDuplicado = (registro: RegistroCan): string | undefined => {
    const numeroRegistro = copiarTextoOpcional(registro.numero_registro);
    if (numeroRegistro) return `registro:${numeroRegistro.toLocaleUpperCase('es')}`;

    const nombre = copiarTextoOpcional(registro.denominacion);
    const municipio = copiarTextoOpcional(registro.direccion_municipio_nombre);
    if (nombre && municipio) {
        return `nombre-localidad:${normalizarCategoria(nombre)}|${normalizarCategoria(municipio)}`;
    }
    return undefined;
};

export const extractCAN = async (
    options: OpcionesExtraccion = {}
): Promise<ResultadoExtractor> => {
    const baseUrl = config.api.baseUrl.replace(/\/+$/, '');
    const url = `${baseUrl}/api/wrappers/can`;
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
        throw new Error(`Wrapper CAN respondió ${response.status} ${response.statusText}`);
    }
    const parsed = await response.json();
    if (!Array.isArray(parsed)) {
        throw new Error('El wrapper CAN debe devolver un array JSON.');
    }
    const records = parsed as RegistroCan[];
    if (options.clearDatabase === true) await vaciarBaseDatos();
    const registrosVistos = new Set<string>();

    const summary: ResultadoExtractor = {
        extractor: 'CAN',
        provinciasInsertadas: 0,
        localidadesInsertadas: 0,
        entidadesInsertadas: 0,
        modificaciones: [],
        rechazados: [],
        duplicados: []
    };

    for (const [index, record] of records.entries()) {
        const registro = record.denominacion?.trim() || `registro ${index + 1} (sin denominación)`;
        const claveDuplicado = obtenerClaveDuplicado(record);
        if (claveDuplicado && registrosVistos.has(claveDuplicado)) {
            summary.duplicados.push({
                registro,
                motivo: 'Registro repetido en el fichero de origen.'
            });
            continue;
        }

        try {
        const datos = await prepararRegistroCan(record, index);
        const resultado = await guardarRegistroCan(datos);
        if (claveDuplicado) registrosVistos.add(claveDuplicado);
        summary.modificaciones.push(...datos.modificaciones);
        if (resultado.provinciaNueva) summary.provinciasInsertadas += 1;
        if (resultado.localidadNueva) summary.localidadesInsertadas += 1;
        summary.entidadesInsertadas += 1;
        console.log(green(`[CAN] Entidad insertada: "${datos.nombre}"`));
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : String(error);
            if (message.startsWith('Entidad duplicada:')) {
                if (claveDuplicado) registrosVistos.add(claveDuplicado);
                summary.duplicados.push({ registro, motivo: message });
            } else {
                summary.rechazados.push({ registro, motivo: message });
                console.warn(red(`[CAN] Rechazado - ${registro}: ${message}`));
            }
        }
    }

    console.log(
        `[CAN] Resumen: ${summary.entidadesInsertadas} entidades, ` +
        `${summary.localidadesInsertadas} localidades y ${summary.provinciasInsertadas} provincias insertadas; ` +
        `${summary.modificaciones.length} reparaciones, ${summary.rechazados.length} rechazados ` +
        `y ${summary.duplicados.length} duplicados.`
    );
    imprimirReparaciones(summary.modificaciones);
    imprimirRechazos(summary.rechazados);
    imprimirDuplicados(summary.duplicados);
    return summary;
};

const run = async (): Promise<void> => {
    await connectDB();
    const summary = await extractCAN();
    console.log(
        `[CAN] Importación completada: ${summary.provinciasInsertadas} provincias, ` +
        `${summary.localidadesInsertadas} localidades y ${summary.entidadesInsertadas} entidades; ` +
        `${summary.rechazados.length} rechazados.`
    );
};

if (require.main === module) {
    run()
        .catch((error: unknown) => {
            const message = error instanceof Error ? error.message : String(error);
            console.error(`[CAN] Error durante la importación: ${message}`);
            process.exitCode = 1;
        })
        .finally(async () => {
            if (mongoose.connection.readyState !== 0) {
                await mongoose.disconnect();
            }
        });
}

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
const PROVINCIA_POR_CODIGO_FUENTE: Record<string, string> = {
    '35': 'Las Palmas',
    '38': 'Santa Cruz de Tenerife'
};
const PROVINCIAS_CANARIAS = PROVINCIA_POR_CODIGO_FUENTE;
const ISLAS_POR_PROVINCIA: Record<string, string[]> = {
    'Las Palmas': ['Gran Canaria', 'Lanzarote', 'Fuerteventura'],
    'Santa Cruz de Tenerife': ['Tenerife', 'La Palma', 'La Gomera', 'El Hierro']
};
const ISLA_POR_CODIGO_FUENTE: Record<string, string> = {
    TF: 'Tenerife', LP: 'La Palma', LG: 'La Gomera', GO: 'La Gomera',
    EH: 'El Hierro', GC: 'Gran Canaria', LZ: 'Lanzarote', LA: 'Lanzarote',
    FV: 'Fuerteventura', FU: 'Fuerteventura'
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

const normalizarNombreMunicipio = (valor: string | undefined): string | undefined => {
    const texto = valor?.replace(/\s+/g, ' ').trim();
    if (!texto) return undefined;

    const sinParentesis = texto.replace(/\s*\((las|los|la|el)\)$/i, ' $1').trim();
    const articuloFinal = sinParentesis.match(/^(.*?)\s+(las|los|la|el)$/i);
    if (!articuloFinal) return sinParentesis;

    const articulo = articuloFinal[2].toLocaleLowerCase('es');
    const articuloCapitalizado = articulo.charAt(0).toLocaleUpperCase('es') + articulo.slice(1);
    return `${articuloCapitalizado} ${articuloFinal[1]}`;
};

const ISLA_POR_NOMBRE: Record<string, string> = {
    tenerife: 'Tenerife', 'la palma': 'La Palma', 'la gomera': 'La Gomera', 'el hierro': 'El Hierro',
    'gran canaria': 'Gran Canaria', lanzarote: 'Lanzarote', fuerteventura: 'Fuerteventura'
};

const obtenerIslaDeRegistro = (registro: RegistroCan): string | undefined => {
    const nombre = ISLA_POR_NOMBRE[normalizarCategoria(registro.direccion_isla_nombre)];
    if (nombre) return nombre;
    const codigo = registro.direccion_isla_id?.trim().toLocaleUpperCase('es');
    return codigo ? ISLA_POR_CODIGO_FUENTE[codigo] : undefined;
};

const obtenerProvinciaCodigoPorIsla = (isla: string): string | undefined => {
    const entrada = Object.entries(ISLAS_POR_PROVINCIA).find(([, islas]) =>
        islas.some((islaPermitida) => normalizarCategoria(islaPermitida) === normalizarCategoria(isla))
    );
    if (!entrada) return undefined;
    return Object.entries(PROVINCIA_POR_CODIGO_FUENTE).find(([, provincia]) =>
        normalizarCategoria(provincia) === normalizarCategoria(entrada[0])
    )?.[0];
};

const obtenerIslaCoherenteConProvincia = (
    registro: RegistroCan,
    provinciaCodigo: string | undefined
): { isla: string | undefined; islaOrigen: string | undefined; reparada: boolean } => {
    const islaOrigen = obtenerIslaDeRegistro(registro);
    if (!provinciaCodigo) return { isla: islaOrigen, islaOrigen, reparada: false };
    if (!islaOrigen) return { isla: undefined, islaOrigen, reparada: false };
    const provincia = PROVINCIA_POR_CODIGO_FUENTE[provinciaCodigo];
    const islasPermitidas = provincia ? ISLAS_POR_PROVINCIA[provincia] : undefined;
    const islaValida = islasPermitidas?.find((isla) =>
        normalizarCategoria(isla) === normalizarCategoria(islaOrigen)
    );
    if (islaValida) {
        return { isla: islaValida, islaOrigen, reparada: false };
    }
    return { isla: undefined, islaOrigen, reparada: true };
};

const obtenerIslaDeDireccionEncontrada = (
    direccionEncontrada: string | undefined,
    provinciaCodigo: string
): string | undefined => {
    if (!direccionEncontrada) return undefined;
    const provincia = PROVINCIA_POR_CODIGO_FUENTE[provinciaCodigo];
    const provinciaNormalizada = normalizarCategoria(provincia);
    const partes = direccionEncontrada.split(',').map((parte) => parte.trim());
    let indiceProvincia = -1;
    for (let indice = partes.length - 1; indice >= 0; indice -= 1) {
        if (normalizarCategoria(partes[indice].replace(/^\d{5}\s*/, '')) === provinciaNormalizada) {
            indiceProvincia = indice;
            break;
        }
    }
    if (indiceProvincia >= 0) partes.splice(indiceProvincia, 1);
    const direccionNormalizada = normalizarCategoria(partes.join(' '));
    const islasProvincia = Object.entries(ISLAS_POR_PROVINCIA)
        .find(([nombre]) => normalizarCategoria(nombre) === provinciaNormalizada)?.[1] ?? [];
    return [...islasProvincia]
        .sort((a, b) => normalizarCategoria(b).length - normalizarCategoria(a).length)
        .find((isla) => direccionNormalizada.includes(normalizarCategoria(isla)));
};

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
    municipio: string | undefined,
    isla: string | undefined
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
    const ubicacion = (municipio
        ? [municipio, isla, provincia, 'España']
        : [isla, provincia, 'España'])
        .filter((value): value is string => value !== undefined)
        .join(', ');

    return [viaNormalizada, ubicacion].filter((value) => value !== '').join(', ');
};

/** Consulta geográfica sin el prefijo del tipo de vía (Calle, Avenida, etc.). */
const construirDireccionBusqueda = (
    registro: RegistroCan,
    provincia: string | undefined,
    municipio: string | undefined,
    isla: string | undefined
): string => {
    const nombreVia = copiarTextoOpcional(registro.direccion_nombre_via);
    const numero = copiarTextoOpcional(registro.direccion_numero);
    const via = [nombreVia, numero].filter((value): value is string => value !== undefined).join(', ');
    const viaNormalizada = normalizarDireccion(via);
    if (viaNormalizada !== via) {
        console.log(orange(`[CAN] Dirección adaptada para la búsqueda: "${via}" -> "${viaNormalizada}"`));
    }
    const ubicacion = municipio
        ? [municipio, 'España']
        : [isla, provincia, 'España'];
    return [viaNormalizada, ...ubicacion.filter((value): value is string => Boolean(value))]
        .filter(Boolean)
        .join(', ');
};

/** El geocodificador suele incluir "CP Municipio" en la dirección encontrada. */
const obtenerMunicipioDeDireccionEncontrada = (direccion: string | undefined): string | undefined => {
    if (!direccion) return undefined;
    const coincidencia = direccion.match(/\b\d{5}\s+([^,]+?)(?=,|$)/);
    const municipio = coincidencia?.[1]?.trim();
    return municipio && !/^españa$/i.test(municipio) ? municipio : undefined;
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

interface ResolucionProvinciaCan {
    codigo?: string;
    origen?: 'nombre' | 'direccion_provincia_id' | 'codigo_municipio' | 'isla';
}

const resolverProvinciaCanaria = (registro: RegistroCan): ResolucionProvinciaCan => {
    const nombreFuente = normalizarCategoria(registro.direccion_provincia_nombre);
    if (nombreFuente === 'las palmas') return { codigo: '35', origen: 'nombre' };
    if (nombreFuente === 'santa cruz de tenerife') return { codigo: '38', origen: 'nombre' };

    const codigoProvinciaFuente = registro.direccion_provincia_id?.trim();
    if (codigoProvinciaFuente && PROVINCIA_POR_CODIGO_FUENTE[codigoProvinciaFuente]) {
        return { codigo: codigoProvinciaFuente, origen: 'direccion_provincia_id' };
    }

    const codigoMunicipio = registro.direccion_municipio_id?.trim().slice(0, 2);
    if (codigoMunicipio && PROVINCIAS_CANARIAS[codigoMunicipio]) {
        return { codigo: codigoMunicipio, origen: 'codigo_municipio' };
    }

    const isla = obtenerIslaDeRegistro(registro);
    const codigoPorIsla = isla ? obtenerProvinciaCodigoPorIsla(isla) : undefined;
    if (codigoPorIsla) {
        return { codigo: codigoPorIsla, origen: 'isla' };
    }
    return {};
};

const prepararRegistroCan = async (
    registro: RegistroCan,
    indice: number
): Promise<DatosCanPreparados> => {
    const nombre = obtenerTextoObligatorio(registro.denominacion, 'denominacion', indice);
    const resolucionProvincia = resolverProvinciaCanaria(registro);
    const provinciaCodigoIndicada = resolucionProvincia.codigo;
    const provinciaIndicada = provinciaCodigoIndicada
        ? PROVINCIAS_CANARIAS[provinciaCodigoIndicada]
        : undefined;
    const provinciaIdFuente = registro.direccion_provincia_id?.trim();
    const provinciaNombreFuente = normalizarCategoria(registro.direccion_provincia_nombre);
    const codigoProvinciaNombreFuente = provinciaNombreFuente === 'las palmas' ? '35' :
        provinciaNombreFuente === 'santa cruz de tenerife' ? '38' : undefined;
    const municipioOriginal = copiarTextoOpcional(registro.direccion_municipio_nombre);
    const municipioFuente = normalizarNombreMunicipio(municipioOriginal);
    const municipioEsDesconocido = !municipioFuente || /^desconocid/i.test(municipioFuente);
    const municipioInicial = municipioEsDesconocido ? undefined : municipioFuente;
    const islaCoherenteAntesDeBuscar = obtenerIslaCoherenteConProvincia(registro, provinciaCodigoIndicada);
    const modificaciones: IncidenciaExtractor[] = [];
    if (municipioOriginal && municipioFuente && municipioOriginal !== municipioFuente) {
        modificaciones.push({
            registro: nombre,
            motivo: `Municipio normalizado: "${municipioOriginal}" → "${municipioFuente}" (artículo trasladado al inicio).`
        });
    }
    if (resolucionProvincia.origen === 'direccion_provincia_id' && !codigoProvinciaNombreFuente) {
        const codigoFuente = registro.direccion_provincia_id?.trim() ?? VALOR_DESCONOCIDO;
        modificaciones.push({
            registro: nombre,
            motivo: `Provincia ausente o desconocida ("${registro.direccion_provincia_nombre ?? VALOR_DESCONOCIDO}"); se obtiene de direccion_provincia_id="${codigoFuente}" → ${provinciaIndicada}, según el diccionario local de provincias.`
        });
    }
    const area = obtenerTextoObligatorio(registro.area_nombre, 'area_nombre', indice);
    const ambito = obtenerAmbito(area, copiarTextoOpcional(registro.subarea_nombre));
    // Provincia e isla se resuelven y contrastan antes de consultar el geocodificador.
    const direccionBusqueda = construirDireccionBusqueda(
        registro,
        provinciaIndicada,
        municipioInicial,
        islaCoherenteAntesDeBuscar.isla
    );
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
            `pero la provincia prioritaria del registro indica ${provinciaIndicada}; ` +
            `registro rechazado por incoherencia.`
        );
    }
    const provinciaCodigo = provinciaCodigoIndicada ?? codigoPostalProvincia;
    const provincia = PROVINCIAS_CANARIAS[provinciaCodigo];
    const islaCoherenteTrasGeocodificar = obtenerIslaCoherenteConProvincia(registro, provinciaCodigo);
    let islaParaGuardar = islaCoherenteTrasGeocodificar.isla;
    if (islaCoherenteTrasGeocodificar.reparada) {
        const islaGeocodificada = obtenerIslaDeDireccionEncontrada(
            coordenadas.direccion_encontrada,
            provinciaCodigo
        );
        const islaOriginal = islaCoherenteTrasGeocodificar.islaOrigen ??
            registro.direccion_isla_nombre ?? registro.direccion_isla_id ?? VALOR_DESCONOCIDO;
        if (islaGeocodificada) {
            islaParaGuardar = islaGeocodificada;
            modificaciones.push({
                registro: nombre,
                motivo: `La isla de origen "${islaOriginal}" no corresponde con la provincia ${provincia}; la dirección encontrada contiene "${islaGeocodificada}", se actualiza la isla guardada.`
            });
        } else {
            islaParaGuardar = undefined;
            modificaciones.push({
                registro: nombre,
                motivo: `La isla de origen "${islaOriginal}" no corresponde con la provincia ${provincia}; la dirección encontrada no identifica una isla compatible, se conserva la provincia y se omite la isla.`
            });
        }
    }
    const municipioGeocodificado = normalizarNombreMunicipio(
        obtenerMunicipioDeDireccionEncontrada(coordenadas.direccion_encontrada)
    );
    const municipio = municipioInicial ?? municipioGeocodificado;
    if (!municipio) {
        throw new Error(`Falta un valor válido para el campo "direccion_municipio_nombre" en el registro ${indice + 1}; no se pudo inferir de la dirección geocodificada.`);
    }
    const provinciaIdMapeada = PROVINCIAS_CANARIAS[provinciaIdFuente ?? ''];
    const provinciaNombreMapeada = codigoProvinciaNombreFuente
        ? PROVINCIAS_CANARIAS[codigoProvinciaNombreFuente]
        : undefined;
    const provinciasFuente = [provinciaIdMapeada, provinciaNombreMapeada]
        .filter((nombre): nombre is string => nombre !== undefined);
    const provinciaFuenteCorrecta = provinciasFuente.length > 0 &&
        provinciasFuente.every((nombre) => nombre === provincia);
    if (municipioEsDesconocido && municipioGeocodificado) {
        modificaciones.push({
            registro: nombre,
            motivo: `Municipio de origen "${registro.direccion_municipio_nombre ?? VALOR_DESCONOCIDO}" → ${municipioGeocodificado}, recuperado de la dirección devuelta por el geocodificador.`
        });
    }
    if (!provinciaFuenteCorrecta) {
        const provinciaOriginal = registro.direccion_provincia_nombre?.trim() || VALOR_DESCONOCIDO;
        const metodoInferencia = resolucionProvincia.origen === 'codigo_municipio'
            ? `los dos primeros dígitos de direccion_municipio_id=${registro.direccion_municipio_id} (${provinciaCodigo} → ${provincia}), según el diccionario de provincias`
            : resolucionProvincia.origen === 'isla'
                ? 'el diccionario de islas canarias'
                : 'el código postal devuelto por el geocodificador';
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
    const direccion = construirDireccion(registro, provincia, municipio, islaParaGuardar);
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
): Promise<{ provinciaNueva: boolean; localidadNueva: boolean; localidadesUnificadas: number }> => {
    let idProvinciaNueva: mongoose.Types.ObjectId | undefined;
    let idLocalidadNueva: mongoose.Types.ObjectId | undefined;

    try {
        const provinciaExistente = await Provincia.findOne({ nombre: datos.provincia }).exec();
        const provincia = provinciaExistente ??
            await Provincia.create({ nombre: datos.provincia });
        if (!provinciaExistente) idProvinciaNueva = provincia._id;

        const municipio = normalizarNombreMunicipio(datos.municipio) ?? datos.municipio;
        const localidadesProvincia = await Localidad.find({ provincia: provincia._id }).exec();
        const localidadesCoincidentes = localidadesProvincia.filter((localidad) =>
            normalizarCategoria(normalizarNombreMunicipio(localidad.nombre)) === normalizarCategoria(municipio)
        );
        let localidad = localidadesCoincidentes.find((candidata) => candidata.nombre === municipio) ??
            localidadesCoincidentes[0];
        let localidadNueva = false;
        let localidadesUnificadas = 0;

        if (localidad) {
            if (localidad.nombre !== municipio) {
                localidad.nombre = municipio;
                await localidad.save();
            }
            for (const duplicada of localidadesCoincidentes) {
                if (duplicada._id.equals(localidad._id)) continue;
                await Entidad.updateMany({ localidad: duplicada._id }, { localidad: localidad._id }).exec();
                await Localidad.deleteOne({ _id: duplicada._id }).exec();
                localidadesUnificadas += 1;
            }
        } else {
            localidad = await Localidad.create({ nombre: municipio, provincia: provincia._id });
            idLocalidadNueva = localidad._id;
            localidadNueva = true;
        }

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
            localidadNueva,
            localidadesUnificadas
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
    const municipio = normalizarNombreMunicipio(registro.direccion_municipio_nombre);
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
        if (resultado.localidadesUnificadas > 0) {
            summary.modificaciones.push({
                registro: datos.nombre,
                motivo: `Se normalizó la localidad a "${datos.municipio}" y se unificaron ${resultado.localidadesUnificadas} variante(s) duplicada(s) dentro de ${datos.provincia}.`
            });
        }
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
    const registrosNoInsertados = summary.rechazados.length + summary.duplicados.length;
    const registrosReparados = new Set(summary.modificaciones.map(({ registro }) => registro)).size;
    console.log(
        `[CAN] Importación completada: ${summary.provinciasInsertadas} provincias, ` +
        `${summary.localidadesInsertadas} localidades y ${summary.entidadesInsertadas} entidades insertadas; ` +
        `${registrosReparados} registros reparados; ` +
        `${summary.rechazados.length} rechazados, ${summary.duplicados.length} duplicados ` +
        `(${registrosNoInsertados} registros no insertados).`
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

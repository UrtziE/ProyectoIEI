import { Ambito } from '../models/Entidad';
import Provincia from '../models/Provincia';
import Localidad from '../models/Localidad';
import Entidad from '../models/Entidad';

import mongoose from 'mongoose';
import proj4 from 'proj4';
import connectDB from '../config/database';
import config from '../config/config';
import { conseguirCodigoPostalPorCoordenadas } from '../robot/seleniumScraper';
import { green, orange, red } from '../utils/terminalOutput';
import { normalizarUrl } from '../utils/normalizarUrl';
import type { IncidenciaExtractor, ResultadoExtractor } from './resultadoExtractor';


// Nombre canónico de cada provincia valenciana según el prefijo de su código postal.
const PROVINCIA_POR_PREFIJO_CP: Record<string, string> = {
    '03': 'Alacant/Alicante',
    '12': 'Castelló/Castellón',
    '46': 'València/Valencia'
};
const PREFIJOS_CP_CV = Object.keys(PROVINCIA_POR_PREFIJO_CP);
const UTM_CV = 'EPSG:25830';
const WGS84 = 'EPSG:4326';
proj4.defs(UTM_CV, '+proj=utm +zone=30 +ellps=GRS80 +units=m +no_defs +type=crs');

const MAPEO_AMBITO: Record<string, Ambito>= {
  'PERSONAS MAYORES': 'MAYORES',
  'PERSONAS CON DISCAPACIDAD': 'DISCAPACIDAD',
  'PERSONAS CON ENFERMEDAD MENTAL': 'SALUD_MENTAL',
  'INFANCIA': 'INFANCIA_Y_JUVENTUD',
  'MUJERES': 'MUJER',
  'PERSONAS MIGRANTES': 'MIGRACION',
  'POBLACION EN GENERAL Y COLECTIVOS SOCIALMENTE DESFAVORECIDOS': 'INCLUSION_SOCIAL',
}

function normalizarTexto(texto: string): string {
    return texto
        .trim()                          // por si el CSV arrastra espacios
        .toLocaleUpperCase('es-ES')      // mayúsculas (collate español)
        .normalize('NFD')                // separa la Ó en "O" + marca de tilde (combining char)
        .replace(/[\u0300-\u036f]/g, ''); // elimina esas marcas → "Ó" queda como "O"
}

// La fuente puede traer la provincia con nombre valenciano y castellano ("València/Valencia"),
// con solo uno de ellos, o con el nombre equivocado (caso Dénia). Se comparan todas las variantes.
function provinciaCoincide(valor: string, esperada: string): boolean {
    const partes = (texto: string): string[] => normalizarTexto(texto).split('/').map((parte) => parte.trim());
    const partesEsperadas = partes(esperada);
    return partes(valor).some((parte) => partesEsperadas.includes(parte));
}

function construirDescripcion(registro: Record<string, string>): string {
    return registro.tipo_centro + "\n" + registro.clasificacion + "\n" + registro.leyenda;
}

function extraerTelefonos(fuente: string): string[] {
    if (!fuente) return [];
    return fuente
        .split(/[-;]/)                 // separa por guión o punto y coma
        .map(t => t.replace(/\D/g, '')) // deja solo dígitos
        .filter(t => t.length >= 9);    // descarta los cortos
}

function construirContacto(registro: Record<string, string>): string {
    const telefonos = extraerTelefonos(registro.telefono);
    const tel = telefonos.length ? telefonos.join(' - ') : 'N/A';
    const email = registro.email?.trim() || 'N/A';
    return `Tel: ${tel} - Email: ${email}`;
}


interface Coordenadas {
    latitud: number;
    longitud: number;
    reparaciones: string[];
}

const imprimirRechazos = (rechazados: IncidenciaExtractor[]): void => {
    rechazados.slice(0, 20).forEach(({ registro, motivo }) => {
        console.log(red(`[extractorCV] Rechazado - ${registro}: ${motivo}`));
    });
    if (rechazados.length > 20) {
        console.log(`[extractorCV] Rechazado: ... y ${rechazados.length - 20} más`);
    }
};

const imprimirDuplicados = (duplicados: IncidenciaExtractor[]): void => {
    duplicados.slice(0, 20).forEach(({ registro, motivo }) => {
        console.log(red(`[extractorCV] Duplicado - ${registro}: ${motivo}`));
    });
    if (duplicados.length > 20) {
        console.log(`[extractorCV] Duplicado: ... y ${duplicados.length - 20} más`);
    }
};

// Apartado de reparados del informe: usamos modificaciones (mismo contrato que CAT).
const imprimirReparados = (reparados: IncidenciaExtractor[]): void => {
    reparados.slice(0, 20).forEach(({ registro, motivo }) => {
        console.log(orange(`[extractorCV] Reparado - ${registro}: ${motivo}`));
    });
    if (reparados.length > 20) {
        console.log(`[extractorCV] Reparado: ... y ${reparados.length - 20} más`);
    }
};


export function convertirCoordenadasCSV(registro: Record<string, string>): Coordenadas | null {
    const reparaciones: string[] = [];
    const parsear = (valor: string | undefined, campo: string): number => {
        if (!valor?.trim()) return NaN;
        const original = valor.trim();
        // El CSV contiene algún valor numérico con coma decimal (por ejemplo "4333847,00").
        const normalizado = original.replace(',', '.');
        if (original.includes(',') && /^[-+]?\d+(\.\d+)?$/.test(normalizado)) {
            reparaciones.push(`Coordenada UTM ${campo} "${original}" normalizada a "${normalizado}"`);
        }
        return /^[-+]?\d+(\.\d+)?$/.test(normalizado) ? Number(normalizado) : NaN;
    };
    let x = parsear(registro.x_25830, 'x_25830');
    let y = parsear(registro.y_25830, 'y_25830');
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
        const puntoWkt = registro.WKT?.match(
            /^\s*POINT\s*\(\s*([-+]?\d+(?:\.\d+)?)\s+([-+]?\d+(?:\.\d+)?)\s*\)\s*$/i
        );
        if (puntoWkt) {
            if (!Number.isFinite(x)) {
                x = Number(puntoWkt[1]);
                reparaciones.push(`Coordenada UTM x_25830 ausente o inválida; tomada del WKT (${puntoWkt[1]})`);
            }
            if (!Number.isFinite(y)) {
                y = Number(puntoWkt[2]);
                reparaciones.push(`Coordenada UTM y_25830 ausente o inválida; tomada del WKT (${puntoWkt[2]})`);
            }
        }
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

    const [longitud, latitud] = proj4(UTM_CV, WGS84, [x, y]);
    if (!Number.isFinite(latitud) || !Number.isFinite(longitud) ||
        latitud < -90 || latitud > 90 || longitud < -180 || longitud > 180) return null;
    return { latitud, longitud, reparaciones };
}

export async function extraer(
    fuente: Record<string, string>[],
    obtenerCodigoPostal = conseguirCodigoPostalPorCoordenadas
): Promise<ResultadoExtractor> {
    const resumen: ResultadoExtractor = {
        extractor: 'CV',
        entidadesInsertadas: 0,
        localidadesInsertadas: 0,
        provinciasInsertadas: 0,
        modificaciones: [],
        rechazados: [],
        duplicados: []
    };
    const registrarRechazo = (registro: string, motivo: string): void => {
        resumen.rechazados.push({ registro, motivo });
    };

    for (const registro of fuente) {
      let provinciaNueva: mongoose.Types.ObjectId | undefined;
      let localidadNueva: mongoose.Types.ObjectId | undefined;
      try {
        const ambito = MAPEO_AMBITO[normalizarTexto(registro.sector)];
        if (!ambito) {
            registrarRechazo(
                registro.nombre || 'sin nombre',
                `Sector desconocido: ${registro.sector}`
            );
            continue; // sector desconocido: se descarta
        }

        const coordenadas = convertirCoordenadasCSV(registro);
        if (!coordenadas) {
            registrarRechazo(
                registro.nombre || 'sin nombre',
                'Falta una coordenada UTM (x_25830 o y_25830) o no es válida'
            );
            continue;
        }
        for (const motivo of coordenadas.reparaciones) {
            resumen.modificaciones.push({ registro: registro.nombre || 'sin nombre', motivo });
        }
        const codigoPostalRegistro = await obtenerCodigoPostal(
            coordenadas.latitud,
            coordenadas.longitud
        );
        if (!/^\d{5}$/.test(codigoPostalRegistro) ||
            !PREFIJOS_CP_CV.some((prefijo) => codigoPostalRegistro.startsWith(prefijo))) {
            registrarRechazo(
                registro.nombre || 'sin nombre',
                `Código postal inválido o fuera de la Comunitat Valenciana: "${codigoPostalRegistro}"`
            );
            continue;
        }
        const provinciaDesdeCP = PROVINCIA_POR_PREFIJO_CP[codigoPostalRegistro.slice(0, 2)];
        const provinciaFuente = registro.provincia?.trim() || 'sin provincia';
        const reparaciones: string[] = [];
        const corregirProvincia = provinciaDesdeCP !== undefined && !provinciaCoincide(provinciaFuente, provinciaDesdeCP);
        if (corregirProvincia) {
            reparaciones.push(
                `Provincia "${provinciaFuente}" corregida a "${provinciaDesdeCP}" según el código postal ${codigoPostalRegistro}`
            );
        }
        const nombreProvincia = corregirProvincia ? provinciaDesdeCP : provinciaFuente;

        const url = normalizarUrl(registro.web);

        const provinciaExistente = await Provincia.findOne({ nombre: nombreProvincia }).exec();
        const provincia = provinciaExistente ?? await Provincia.create({ nombre: nombreProvincia });
        if (!provinciaExistente) provinciaNueva = provincia._id;

        const localidadExistente = await Localidad.findOne({
            nombre: registro.municipio,
            provincia: provincia._id
        }).exec();
        const localidad = localidadExistente ?? await Localidad.create({
            nombre: registro.municipio,
            provincia: provincia._id
        });
        if (!localidadExistente) localidadNueva = localidad._id;

        if (await Entidad.exists({ nombre: registro.nombre, localidad: localidad!._id })) {
            resumen.duplicados.push({
                registro: registro.nombre || 'sin nombre',
                motivo: 'Entidad duplicada: ya existe en la base de datos.'
            });
            console.warn(red(
                `[extractorCV] Duplicado - ${registro.nombre || 'sin nombre'}: ya existe en la base de datos.`
            ));
            continue;
        }
        await Entidad.create({
            nombre: registro.nombre,
            fuente: 'CV',
            id_origen: registro.id,
            ambito,
            direccion: registro.domici,
            codigo_postal: codigoPostalRegistro,
            latitud: coordenadas.latitud,
            longitud: coordenadas.longitud,
            descripcion: construirDescripcion(registro),
            contacto: construirContacto(registro),
            ...(url ? { URL: url } : {}),
            localidad: localidad!._id
        });
        for (const motivo of reparaciones) {
            resumen.modificaciones.push({ registro: registro.nombre || 'sin nombre', motivo });
        }
        if (provinciaNueva) resumen.provinciasInsertadas += 1;
        if (localidadNueva) resumen.localidadesInsertadas += 1;
        resumen.entidadesInsertadas += 1;
        console.log(green(`[extractorCV] Entidad insertada: "${registro.nombre}"`));
      } catch (error: unknown) {
        if (localidadNueva) await Localidad.deleteOne({ _id: localidadNueva }).exec();
        if (provinciaNueva) await Provincia.deleteOne({ _id: provinciaNueva }).exec();
        const message = error instanceof Error ? error.message : String(error);
        registrarRechazo(registro.nombre || 'sin nombre', message);
      }
    }

    console.log(
        `[extractorCV] Resumen: ${resumen.entidadesInsertadas} entidades, ` +
        `${resumen.localidadesInsertadas} localidades y ${resumen.provinciasInsertadas} provincias insertadas; ` +
        `${resumen.modificaciones.length} reparados, ${resumen.rechazados.length} rechazados y ` +
        `${resumen.duplicados.length} duplicados.`
    );
    imprimirReparados(resumen.modificaciones);
    imprimirRechazos(resumen.rechazados);
    imprimirDuplicados(resumen.duplicados);
    return resumen;
}

export const extractCV = async (): Promise<ResultadoExtractor> => {
    const baseUrl = config.api.baseUrl.replace(/\/+$/, '');
    const url = `${baseUrl}/api/wrappers/cv`;
    const response = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!response.ok) {
        throw new Error(`Wrapper CV respondió ${response.status} ${response.statusText}`);
    }

    const registros: unknown = await response.json();
    if (!Array.isArray(registros)) {
        throw new Error('El wrapper CV debe devolver un array JSON.');
    }

    return extraer(registros as Record<string, string>[]);
};

if(require.main === module){
    (async () => {
        try {
            await connectDB();
            const entidades = await extractCV();
            console.log(`[extractorCV] ${entidades.entidadesInsertadas} entidades insertadas`);
            console.log(
                `[extractorCV] Reparados: ${entidades.modificaciones.length}, ` +
                `rechazados: ${entidades.rechazados.length}, duplicados: ${entidades.duplicados.length}`
            );
        } catch(error) {
            console.error('[extractorCV] Error:', error);
            process.exitCode = 1;
        } finally {
            await mongoose.disconnect();
        }
    })();
}



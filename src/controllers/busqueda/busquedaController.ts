import { RequestHandler } from 'express';
import Entidad, { Ambito, ambitos } from '../../models/Entidad';
import Localidad from '../../models/Localidad';
import Provincia from '../../models/Provincia';

const escaparRegex = (texto: string): string => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const letrasConTilde: Record<string, string> = {
    a: '[aáàäâ]', e: '[eéèëê]', i: '[iíìïî]', o: '[oóòöô]', u: '[uúùüû]', n: '[nñ]', c: '[cç]'
};

// Regex que ignora mayúsculas y tildes: "alacant" encuentra "Alacànt". 
const regexFlexible = (texto: string): RegExp => {
    const sinTildes = texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const patron = [...sinTildes].map((c) => letrasConTilde[c] ?? escaparRegex(c)).join('');
    return new RegExp(patron, 'i');
};

const leerParametro = (valor: unknown): string | undefined => {
    if (typeof valor !== 'string') return undefined;
    const limpio = valor.trim();
    return limpio.length > 0 ? limpio : undefined;
};

// Consulta las entidades y les da el formato de respuesta común a la búsqueda y al mapa. 
const consultarEntidades = async (filtro: Record<string, unknown> = {}) => {
    const entidades = await Entidad.find(filtro)
        .populate({ path: 'localidad', select: 'nombre provincia', populate: { path: 'provincia', select: 'nombre' } })
        .sort({ nombre: 1 })
        .lean()
        .exec();

    return entidades.map((e) => {
        const loc = e.localidad as unknown as { nombre: string; provincia?: { nombre: string } } | null;
        return {
            id: String(e._id),
            nombre: e.nombre,
            tipo: e.ambito,
            direccion: e.direccion,
            codigo_postal: e.codigo_postal,
            localidad: loc?.nombre ?? null,
            provincia: loc?.provincia?.nombre ?? null,
            latitud: e.latitud,
            longitud: e.longitud,
            descripcion: e.descripcion ?? null,
            contacto: e.contacto ?? null,
            url: e.URL ?? null
        };
    });
};

// GET /api/busqueda/mapa: todas las entidades, sin filtros, para los marcadores del mapa. 
export const getEntidadesMapa: RequestHandler = async (_req, res, next) => {
    try {
        const resultados = await consultarEntidades();
        res.json({ total: resultados.length, resultados });
    } catch (error) {
        next(error);
    }
};

// GET /api/busqueda/entidades: entidades que cumplen los filtros del formulario. 
export const buscarEntidades: RequestHandler = async (req, res, next) => {
    try {
        const localidad = leerParametro(req.query.localidad);
        const provincia = leerParametro(req.query.provincia);
        const codigoPostal = leerParametro(req.query.codigo_postal);
        const tipo = leerParametro(req.query.tipo)?.toUpperCase();

        const errores: string[] = [];
        if (codigoPostal !== undefined && !/^\d{1,5}$/.test(codigoPostal)) {
            errores.push('codigo_postal debe contener entre 1 y 5 dígitos.');
        }
        if (tipo !== undefined && !ambitos.includes(tipo as Ambito)) {
            errores.push(`tipo no válido. Valores permitidos: ${ambitos.join(', ')}.`);
        }
        if (errores.length > 0) {
            res.status(400).json({ error: 'Parámetros de búsqueda no válidos.', detalles: errores });
            return;
        }

        const filtro: Record<string, unknown> = {};
        if (codigoPostal) filtro.codigo_postal = { $regex: `^${codigoPostal}` };
        if (tipo) filtro.ambito = tipo;

      
        if (localidad || provincia) {
            const filtroLocalidad: Record<string, unknown> = {};
            if (localidad) filtroLocalidad.nombre = regexFlexible(localidad);
            if (provincia) {
                const idsProvincia = await Provincia.find({ nombre: regexFlexible(provincia) }).distinct('_id');
                filtroLocalidad.provincia = { $in: idsProvincia };
            }
            const idsLocalidad = await Localidad.find(filtroLocalidad).distinct('_id');
            filtro.localidad = { $in: idsLocalidad };
        }

        const resultados = await consultarEntidades(filtro);

        res.json({
            filtros: {
                localidad: localidad ?? null,
                codigo_postal: codigoPostal ?? null,
                provincia: provincia ?? null,
                tipo: tipo ?? null
            },
            total: resultados.length,
            resultados
        });
    } catch (error) {
        next(error);
    }
};

import { RequestHandler } from 'express';
import Entidad, { Ambito, ambitos } from '../../models/Entidad';
import Localidad from '../../models/Localidad';
import Provincia from '../../models/Provincia';

// ---------- Utilidades ----------

/** Escapa caracteres especiales para que el texto del usuario no rompa la regex. */
const escaparRegex = (texto: string): string => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const letrasConTilde: Record<string, string> = {
    a: '[aáàäâ]', e: '[eéèëê]', i: '[iíìïî]', o: '[oóòöô]', u: '[uúùüû]', n: '[nñ]', c: '[cç]'
};

/** Regex que ignora mayúsculas y tildes: "alacant" encuentra "Alacànt". */
const regexFlexible = (texto: string): RegExp => {
    const sinTildes = texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    const patron = [...sinTildes].map((c) => letrasConTilde[c] ?? escaparRegex(c)).join('');
    return new RegExp(patron, 'i');
};

/** Devuelve el parámetro limpio, o undefined si no viene o está vacío. */
const leerParametro = (valor: unknown): string | undefined => {
    if (typeof valor !== 'string') return undefined;
    const limpio = valor.trim();
    return limpio.length > 0 ? limpio : undefined;
};

// ---------- Controladores ----------

/** GET /api/busqueda/tipos → opciones del desplegable "Tipo". */
export const getTipos: RequestHandler = (_req, res) => {
    res.json({ tipos: ambitos });
};

/** GET /api/busqueda/entidades?localidad=&codigo_postal=&provincia=&tipo= */
export const buscarEntidades: RequestHandler = async (req, res, next) => {
    try {
        // 1. Leer parámetros
        const localidad = leerParametro(req.query.localidad);
        const provincia = leerParametro(req.query.provincia);
        const codigoPostal = leerParametro(req.query.codigo_postal);
        const tipo = leerParametro(req.query.tipo)?.toUpperCase();

        // 2. Validar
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

        // 3. Construir el filtro
        const filtro: Record<string, unknown> = {};
        if (codigoPostal) filtro.codigo_postal = { $regex: `^${codigoPostal}` };
        if (tipo) filtro.ambito = tipo;

        // Localidad y provincia no están en Entidad (solo su referencia),
        // así que primero buscamos sus ids y luego filtramos por ellos.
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

        // 4. Consultar (populate trae los nombres de localidad y provincia)
        const entidades = await Entidad.find(filtro)
            .populate({ path: 'localidad', select: 'nombre provincia', populate: { path: 'provincia', select: 'nombre' } })
            .sort({ nombre: 1 })
            .lean()
            .exec();

        // 5. Dar forma a la respuesta
        const resultados = entidades.map((e) => {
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

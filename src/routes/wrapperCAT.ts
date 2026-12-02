import express from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import { convertXML } from 'simple-xml-to-json';

const ruta = path.resolve(
    process.cwd(),
    'src',
    'public',
    'fuentes_de_datos',
    'Entitats_ONGD_pretty.xml'
);

/** Devuelve el XML catalán convertido, con la estructura que espera el extractor. */
const convertirXMLCat = async (): Promise<unknown> => {
    const xml = await fs.readFile(ruta, 'utf8');
    return convertXML(xml);
};

const router = express.Router();

router.get(['/cat', '/wrapperCAT'], async (_req, res) => {
    try {
        res.json(await convertirXMLCat());
    } catch (error) {
        console.error('Error al convertir el XML de CAT:', error);
        res.status(500).json({ error: 'Error al convertir el XML de CAT' });
    }
});

export default router;

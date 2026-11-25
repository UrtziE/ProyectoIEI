import express from 'express';
import path from 'node:path';
import fs from 'node:fs/promises';
import { convertXML } from 'simple-xml-to-json';

async function extraerJsonCV(): Promise<Record<string, string>[]>{
    const filePath = path.resolve(process.cwd(), 'src', 'public', 'fuentes_de_datos', 'entidades_CV.xml');
    const xml = await fs.readFile(filePath, 'utf8');

    return convertXML(xml);
}


const router = express.Router();

router.get('/wrapperCAT', async (_req, res) => {
    try {
        const registros = await extraerJsonCV();
        res.json(registros);
    } catch (error) {
        console.error('Error al extraer los datos del XML:', error);
        res.status(500).json({ error: 'Error al extraer los datos del XML' });
    }
});

export default router;
import express from 'express';
import fs from 'node:fs/promises';



const leerFicheroCan = async (filePath: string) => {
    const content = await fs.readFile(filePath, 'utf8');
    const parsed: unknown = JSON.parse(content);
};

const router = express.Router();

router.get('/can', async (_req, res) => {
    try {
        const registros = await leerFicheroCan('src/public/fuentes_de_datos/entidades_CAN.json');
        res.json(registros);
    } catch (error) {
        console.error('Error al extraer los datos del fichero CAN:', error);
        res.status(500).json({ error: 'Error al extraer los datos del fichero CAN' });
    }
});

export default router;
import express from 'express';
import csvToJson from 'convert-csv-to-json';
import path from 'path';

const ruta = path.resolve(process.cwd(), 'src', 'public', 'fuentes_de_datos', 'entidades_CV.csv');

function extraerJsonCV(): Record<string, string>[] {
    return csvToJson
        .fieldDelimiter(',')
        .supportQuotedField(true)
        .getJsonFromCsv(ruta);
}

const router = express.Router();

router.get('/cv', (_req, res) => {
    try {
        res.json(extraerJsonCV());
    } catch (error) {
        console.error('Error al extraer los datos del CSV de CV:', error);
        res.status(500).json({ error: 'Error al extraer los datos del CSV de CV' });
    }
});

export default router;
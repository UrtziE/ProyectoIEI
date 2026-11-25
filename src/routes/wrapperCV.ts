import express from 'express';
import csvToJson from 'convert-csv-to-json';
import path from 'path';

const ruta = path.resolve(process.cwd(), 'src', 'public', 'fuentes_de_datos', 'entidades_CV.csv');

function extraerJsonCV(): Record<string,string>[]{
    const registros = csvToJson
        .fieldDelimiter(',')
        .supportQuotedField(true)
        .getJsonFromCsv(ruta);

    return registros
}

const router = express.Router();

router.get('/cv', (_req, res) => {
    res.json(extraerJsonCV());
});

export default router;
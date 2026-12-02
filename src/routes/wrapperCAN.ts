import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';

const ruta = path.resolve(
    process.cwd(),
    'src',
    'public',
    'fuentes_de_datos',
    'datos-abiertos-csv-segundo-trimestre26.json'
);

interface RegistroCan {
    denominacion?: string;
    direccion_tipo_via?: string;
    direccion_nombre_via?: string;
    direccion_numero?: string;
    direccion_provincia_nombre?: string;
    direccion_municipio_nombre?: string;
    area_nombre?: string;
    subarea_nombre?: string;
    [campo: string]: string | undefined;
}

const leerRegistrosCan = async (): Promise<RegistroCan[]> => {
    const contenido = await fs.readFile(ruta, 'utf8');
    const parsed: unknown = JSON.parse(contenido);

    if (!Array.isArray(parsed)) {
        throw new Error(`El fichero ${ruta} debe contener un array JSON.`);
    }

    return parsed as RegistroCan[];
};

const router = express.Router();

router.get('/can', async (_req, res) => {
    try {
        res.json(await leerRegistrosCan());
    } catch (error) {
        console.error('Error al extraer los datos del JSON de CAN:', error);
        res.status(500).json({ error: 'Error al extraer los datos del JSON de CAN' });
    }
});

export default router;

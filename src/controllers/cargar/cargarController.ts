import { RequestHandler } from 'express';
import { extractCV } from '../../extractors/extractorCV';
import { extractCAN } from '../../extractors/extractorCAN';
import { extractCAT } from '../../extractors/extractorCat';
import type { ResultadoExtractor } from '../../extractors/resultadoExtractor';
import vaciarBaseDatos from '../../utils/vaciarBaseDatos';


export const cargarDatos: RequestHandler = async (req, res) => {
  const cat = req.body.cat === 'true';
  const cv  = req.body.cv === 'true';
  const can = req.body.can === 'true';
  const resultados: ResultadoExtractor[] = [];

  try{
    if (cat) resultados.push(await extractCAT());
    if (cv) resultados.push(await extractCV());
    if (can) resultados.push(await extractCAN());
    return res.render('carga', { resultados });
  }catch (error) {
    console.error('Error al cargar los datos:', error);
    const mensaje = error instanceof Error ? error.message : 'Error desconocido';
    return res.status(500).render('carga', { error: mensaje, resultados });
  }
};

export const vaciarBaseDatosController: RequestHandler = async (_req, res) => {
  try {
    await vaciarBaseDatos();
    return res.render('carga', {
      mensaje: 'OK: La base de datos se ha vaciado correctamente.',
      tipoMensaje: 'success'
    });
  } catch (error: unknown) {
    const detalle = error instanceof Error ? error.message : String(error);
    console.error('[DB] Error al vaciar la base de datos:', detalle);
    return res.status(500).render('carga', {
      mensaje: `No OK: No se pudo vaciar la base de datos. ${detalle}`,
      tipoMensaje: 'error'
    });
  }
};
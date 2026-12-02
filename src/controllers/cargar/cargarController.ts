import { RequestHandler } from 'express';
// import extractorCV from '../../extractors/extractorCV'
// import run from '../../extractors/extractorCat'
// import run from '../../extractors/extractorCAT'
export const cargarDatos: RequestHandler = async (req, res, next) => {
  const cat = req.body.cat === 'true';
  const cv  = req.body.cv === 'true';
  const can = req.body.can === 'true';
  let datosCan= null;
  let datosCat= null;
  let datosCv= null;

  try{
  if (cat) {
   
  }
  if (cv) {
   
  }
  if (can) {
    

  datosCan = 
  console.log(datosCan);
  }
  console.log('cat:', cat, 'cv:', cv, 'can:', can);
}catch (error) {
  console.error('Error al cargar los datos:', error);
  const mensaje = error instanceof Error ? error.message : 'Error desconocido';
  res.render('home', { error: mensaje });
}
};
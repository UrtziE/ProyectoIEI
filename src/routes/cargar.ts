import express from 'express';
import { cargarDatos, vaciarBaseDatosController } from '../controllers/cargar/cargarController';

const router = express.Router();

router.post('/borrar', vaciarBaseDatosController);
router.post('/', cargarDatos);

export default router;
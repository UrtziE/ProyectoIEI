import express from 'express';
import { buscarEntidades, getEntidadesMapa } from '../controllers/busqueda/busquedaController';

const router = express.Router();

router.get('/entidades', buscarEntidades);
router.get('/mapa', getEntidadesMapa);

export default router;

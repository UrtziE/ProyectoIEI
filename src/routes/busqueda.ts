import express from 'express';
import { buscarEntidades, getTipos } from '../controllers/busqueda/busquedaController';

const router = express.Router();

router.get('/entidades', buscarEntidades);
router.get('/tipos', getTipos);

export default router;

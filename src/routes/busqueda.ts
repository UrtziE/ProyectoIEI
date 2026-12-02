import express from 'express';
import { buscarEntidades, getTipos } from '../controllers/busqueda/busquedaController';

const router = express.Router();

// Montado en /api/busqueda (ver app.ts)
router.get('/entidades', buscarEntidades);
router.get('/tipos', getTipos);

export default router;

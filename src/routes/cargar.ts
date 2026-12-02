import express from 'express';
import {cargarDatos } from '../controllers/cargar/cargarController';

const router = express.Router();


router.post('/borrar', cargarDatos);
router.post('/', cargarDatos);

export default router;
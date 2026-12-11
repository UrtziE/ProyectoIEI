import express from 'express';
import { getHomePage, getCargaPage, getBusquedaPage } from '../controllers/home/homeController';

const router = express.Router();

router.get('/vista-carga', getCargaPage);
router.get('/vista-busqueda', getBusquedaPage);

router.get('/', getHomePage);

export default router;
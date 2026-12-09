import express from 'express';
import { getHomePage, getCargaPage } from '../controllers/home/homeController';

const router = express.Router();

router.get('/vista-carga', getCargaPage);

router.get('/', getHomePage);

export default router;
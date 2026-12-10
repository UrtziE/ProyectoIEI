import { RequestHandler } from 'express';
import Provincia from '../../models/Provincia';

export const getHomePage: RequestHandler = async (_req, res, next) => {
    try {
        
            res.render('home');
       
    } catch (error) {
        next(error);
    }
};

export const getCargaPage: RequestHandler = async (_req, res, next) => {
            res.render('carga');
};
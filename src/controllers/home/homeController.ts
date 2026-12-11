import { RequestHandler } from 'express';
import config from '../../config/config';
import { Ambito, ambitos } from '../../models/Entidad';
import Provincia from '../../models/Provincia';

const etiquetasAmbito: Record<Ambito, string> = {
    MAYORES: 'Mayores',
    DISCAPACIDAD: 'Discapacidad',
    SALUD_MENTAL: 'Salud mental',
    INFANCIA_Y_JUVENTUD: 'Infancia y juventud',
    MUJER: 'Mujer',
    MIGRACION: 'Migración',
    INCLUSION_SOCIAL: 'Inclusión social',
    EDUCACION_Y_FORMACION: 'Educación y formación',
    EMPLEO_E_INSERCION_LABORAL: 'Empleo e inserción laboral',
    SALUD_Y_ATENCION_SOCIOSANITARIA: 'Salud y atención sociosanitaria',
    VOLUNTARIADO_Y_PARTICIPACION_COMUNITARIA: 'Voluntariado y participación comunitaria',
    CULTURA_Y_DESARROLLO_COMUNITARIO: 'Cultura y desarrollo comunitario'
};

const tiposBusqueda = ambitos.map((value) => ({
    value,
    label: etiquetasAmbito[value]
}));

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

export const getBusquedaPage: RequestHandler = (_req, res) => {
    res.render('busqueda', {
        tipos: tiposBusqueda,
        mapsApiKey: config.googleMapsApiKey
    });
};
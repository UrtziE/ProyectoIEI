import express from 'express';
import path from 'path';
import indexRouter from './routes';
import wrapperCV from './routes/wrapperCV';
import wrapperCAN from './routes/wrapperCAN';
import wrapperCAT from './routes/wrapperCAT';
import busquedaRouter from './routes/busqueda';

const app = express();

app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/', indexRouter);
app.use('/api/busqueda', busquedaRouter);

// Fuentes de datos de cada comunidad, servidas como JSON para los extractores.
app.use('/api/wrappers', wrapperCV);
app.use('/api/wrappers', wrapperCAN);
app.use('/api/wrappers', wrapperCAT);

// Errores de la API en JSON (en vez de la página HTML por defecto de Express)
app.use('/api', (err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('[API]', err);
    res.status(500).json({ error: 'Error interno del servidor.' });
});

module.exports = app;

import express from 'express';
import path from 'path';
import indexRouter from './routes';
import cargarRouter from './routes/cargar';
import wrapperCV from './routes/wrapperCV';
import wrapperCAN from './routes/wrapperCAN';
import wrapperCAT from './routes/wrapperCAT';

const app = express();

app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));


app.use('/cargar', cargarRouter);
// Fuentes de datos de cada comunidad, servidas como JSON para los extractores.
app.use('/api/wrappers', wrapperCV);
app.use('/api/wrappers', wrapperCAN);
app.use('/api/wrappers', wrapperCAT);
app.use('/', indexRouter);



module.exports = app;
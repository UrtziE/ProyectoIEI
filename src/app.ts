import express from 'express';
import path from 'path';
import indexRouter from './routes';
import cargarRouter from './routes/cargar';
const app = express();

app.set('views', path.join(__dirname, 'views'));
app.set('view engine', 'ejs');

app.use(express.json());
app.use(express.urlencoded({ extended: false }));
app.use(express.static(path.join(__dirname, 'public')));


app.use('/cargar', cargarRouter);
app.use('/', indexRouter);

module.exports = app;
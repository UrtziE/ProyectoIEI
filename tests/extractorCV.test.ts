import assert from 'node:assert/strict';
import test from 'node:test';
import { convertirCoordenadasCSV, extraer } from '../src/extractors/extractorCV';

test('recupera y_25830 del WKT cuando falta en la columna', () => {
    const coordenadas = convertirCoordenadasCSV({
        WKT: 'POINT (715185 4369513)',
        x_25830: '715185',
        y_25830: ''
    });

    assert.ok(coordenadas);
    assert.ok(Math.abs(coordenadas.latitud - 39.448312) < 0.00001);
    assert.ok(Math.abs(coordenadas.longitud - -0.499244) < 0.00001);
    assert.ok(coordenadas.reparaciones.some((motivo) =>
        motivo.includes('y_25830') && motivo.includes('WKT')
    ));
});

test('mantiene la conversión numérica de coordenadas UTM con coma decimal', () => {
    const coordenadas = convertirCoordenadasCSV({
        WKT: 'POINT (691303 4333847)',
        x_25830: '691303',
        y_25830: '4333847,00'
    });

    assert.ok(coordenadas);
    assert.ok(Math.abs(coordenadas.latitud - 39.132806) < 0.00001);
    assert.ok(coordenadas.reparaciones.some((motivo) =>
        motivo.includes('4333847,00') && motivo.includes('4333847.00')
    ));
});

test('rechaza coordenadas ausentes cuando el WKT no tiene formato POINT válido', () => {
    const coordenadas = convertirCoordenadasCSV({
        WKT: 'LINESTRING (715185 4369513)',
        x_25830: '715185',
        y_25830: ''
    });

    assert.equal(coordenadas, null);
});

test('informa la coordenada recuperada del WKT aunque rechace la entidad por CP ausente', async () => {
    const resultado = await extraer([{
        id: '11318',
        nombre: 'Ciudad de la Esperanza (Residencia A)',
        sector: 'POBLACION EN GENERAL Y COLECTIVOS SOCIALMENTE DESFAVORECIDOS',
        WKT: 'POINT (715185 4369513)',
        x_25830: '715185',
        y_25830: '',
        provincia: 'València/Valencia',
        municipio: 'Aldaia',
        domici: 'Carretera Plá de Quart, Km 3'
    }], async () => '');

    assert.equal(resultado.entidadesInsertadas, 0);
    assert.equal(resultado.rechazados.length, 1);
    assert.match(resultado.rechazados[0].motivo, /Código postal inválido/);
    assert.ok(resultado.modificaciones.some(({ motivo }) =>
        motivo.includes('y_25830') && motivo.includes('WKT')
    ));
});

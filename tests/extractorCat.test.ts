import assert from 'node:assert/strict';
import test from 'node:test';
import { comprobarCodigoPostalGPS } from '../src/extractors/extractorCat';

test('CAT6 rechaza el CP 08226 de Terrassa para el municipio de Barcelona', () => {
    const motivo = comprobarCodigoPostalGPS('08226', 'Barcelona', 'Barcelona');

    assert.match(motivo ?? '', /no es de la ciudad de Barcelona/);
});

test('CAT6 acepta un CP de Barcelona capital', () => {
    assert.equal(comprobarCodigoPostalGPS('08012', 'Barcelona', 'Barcelona'), undefined);
});

test('rechaza un CP de Girona para un registro de Barcelona', () => {
    assert.match(
        comprobarCodigoPostalGPS('17012', 'Barcelona', 'Barcelona') ?? '',
        /es de Girona/
    );
});

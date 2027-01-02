/**
 * Tests de las utilidades de fotos (js/core/utils.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { utils } = require('./load-core');

test('nameKey: ignora mayúsculas y espacios sobrantes, pero no las tildes', () => {
    assert.equal(utils.nameKey('  Juan   Pérez '), 'juan pérez');
    assert.equal(utils.nameKey('JUAN PÉREZ'), utils.nameKey('juan pérez'));
    assert.notEqual(utils.nameKey('Ana'), utils.nameKey('Aná'));
    assert.equal(utils.nameKey(''), '');
    assert.equal(utils.nameKey(null), '');
});

test('getSquareCrop: recorte cuadrado centrado que nunca amplía la imagen', () => {
    // Foto vertical de móvil: se recorta arriba y abajo
    assert.deepEqual(utils.getSquareCrop(3000, 4000, 256), { sx: 0, sy: 500, side: 3000, output: 256 });
    // Foto apaisada: se recorta a los lados
    assert.deepEqual(utils.getSquareCrop(1600, 900, 256), { sx: 350, sy: 0, side: 900, output: 256 });
    // Imagen pequeña: se conserva su tamaño
    assert.deepEqual(utils.getSquareCrop(100, 120, 256), { sx: 0, sy: 10, side: 100, output: 100 });
});

test('getMatchStartedAt: usa matchStartTime, si no el primer punto con hora y si no el final', () => {
    assert.equal(utils.getMatchStartedAt({ matchStartTime: 1000, points: [{ timestamp: 5 }] }), 1000);
    assert.equal(utils.getMatchStartedAt({ points: [{}, { timestamp: 2000 }], finishedAt: 9000 }), 2000);
    assert.equal(utils.getMatchStartedAt({ points: [], finishedAt: 9000 }), 9000);
    assert.equal(utils.getMatchStartedAt({}), null);
    assert.equal(utils.getMatchStartedAt(null), null);
});

test('fileTimestamp: fecha y hora local sin ":" para nombres de archivo', () => {
    const epoch = new Date(2026, 11, 10, 8, 5).getTime(); // 10 dic 2026, 08:05 hora local
    assert.equal(utils.fileTimestamp(epoch), '2026-12-10_08h05');
    assert.equal(utils.fileTimestamp(null), '');
    assert.equal(utils.fileTimestamp(NaN), '');
});

test('mirrorPoint: giro de 180° de un punto de la cancha (también fuera de las líneas)', () => {
    assert.deepEqual(utils.mirrorPoint({ x: 20, y: 30 }), { x: 80, y: 70 });
    assert.deepEqual(utils.mirrorPoint({ x: -10, y: 105.5 }), { x: 110, y: -5.5 });
    assert.deepEqual(utils.mirrorPoint(utils.mirrorPoint({ x: 33.33, y: 12.5 })), { x: 33.33, y: 12.5 });
});

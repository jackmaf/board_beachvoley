/**
 * Tests de las deducciones del Scout por gesto (js/core/swipe-scout.js).
 * Recordatorio: el equipo A juega en la mitad de arriba (y < 50) y el B abajo.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { swipeScout } = require('./load-core');

test('un ataque de A que cae dentro del campo de B se propone como punto de A', () => {
    const s = swipeScout.suggest({ x: 50, y: 40 }, { x: 30, y: 80 });
    assert.equal(s.team, 'A');
    assert.equal(s.actionType, 'punto');
    assert.equal(s.actionDetail, 'Ataque');
    assert.equal(s.reason, 'in-opponent');
    assert.equal(s.isSwipe, true);
});

test('un balón que cae fuera de las líneas es error de quien lo golpeó', () => {
    const long = swipeScout.suggest({ x: 50, y: 60 }, { x: 50, y: -8 });
    assert.equal(long.team, 'B');
    assert.equal(long.actionType, 'error');
    assert.equal(long.reason, 'out');

    const wide = swipeScout.suggest({ x: 50, y: 40 }, { x: 105, y: 75 });
    assert.equal(wide.reason, 'out');
});

test('un balón que se queda en su propio campo (red) es error', () => {
    const s = swipeScout.suggest({ x: 50, y: 70 }, { x: 50, y: 55 });
    assert.equal(s.team, 'B');
    assert.equal(s.actionType, 'error');
    assert.equal(s.reason, 'own-side');
});

test('golpear desde detrás de la línea de fondo propone saque', () => {
    const aceB = swipeScout.suggest({ x: 70, y: 106 }, { x: 20, y: 20 });
    assert.equal(aceB.team, 'B');
    assert.equal(aceB.actionDetail, 'Saque');
    assert.equal(aceB.actionType, 'punto');

    const serveA = swipeScout.suggest({ x: 20, y: -5 }, { x: 50, y: 40 });
    assert.equal(serveA.actionDetail, 'Saque');
    assert.equal(serveA.reason, 'own-side', 'saque que no pasa la red');
});

test('la distancia se mide en metros reales (8 × 16 m) y un toque corto no es gesto', () => {
    assert.equal(swipeScout.distanceMeters({ x: 0, y: 0 }, { x: 100, y: 0 }), 8);
    assert.equal(swipeScout.distanceMeters({ x: 0, y: 0 }, { x: 0, y: 100 }), 16);
    assert.equal(swipeScout.suggest({ x: 50, y: 30 }, { x: 52, y: 31 }).isSwipe, false);
});

test('playerLabels usa la inicial y la alarga sólo cuando hay coincidencias', () => {
    assert.deepEqual(
        swipeScout.playerLabels({ pA1: 'Ana', pA2: 'bea', pB1: 'Carlos', pB2: 'Dani' }),
        { A1: 'A', A2: 'B', B1: 'C', B2: 'D' }
    );
    assert.deepEqual(
        swipeScout.playerLabels({ pA1: 'Ana', pA2: 'Bea', pB1: 'Alberto', pB2: 'Dani' }),
        { A1: 'AN', A2: 'BE', B1: 'AL', B2: 'DA' },
        'Ana y Alberto comparten inicial: todas pasan a 2 letras'
    );
});

test('playerLabels recurre al identificador con nombres idénticos o vacíos', () => {
    const same = swipeScout.playerLabels({ pA1: 'Juan', pA2: 'Juan', pB1: 'Eva', pB2: 'Zoe' });
    assert.deepEqual(same, { A1: 'A1', A2: 'A2', B1: 'B1', B2: 'B2' });
    const empty = swipeScout.playerLabels({ pA1: '', pB1: '  ' });
    assert.deepEqual(empty, { A1: 'A1', A2: 'A2', B1: 'B1', B2: 'B2' });
});

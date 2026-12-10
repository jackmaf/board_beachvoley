/**
 * Tests de la Pizarra táctica (js/core/board.js).
 * Unidades: 10 = 1 m; superficie 120 × 200 con la cancha en (20, 20)–(100, 180).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { board } = require('./load-core');

test('la pizarra nueva no tiene trazos y trae las 4 fichas y el balón', () => {
    const state = board.createBoard();
    assert.deepEqual(state.strokes, []);
    assert.deepEqual(state.tokens.map((t) => t.id), ['A1', 'A2', 'B1', 'B2', 'ball']);
    // A arriba de la red y B abajo, como en el resto de la app
    state.tokens.filter((t) => t.team === 'A').forEach((t) => assert.ok(t.y < board.BOARD.netY));
    state.tokens.filter((t) => t.team === 'B').forEach((t) => assert.ok(t.y > board.BOARD.netY));
});

test('un punto fuera de la superficie se trae al borde y se redondea a 1 decimal', () => {
    assert.deepEqual(board.clampPoint({ x: -5, y: 250 }), [0, 200]);
    assert.deepEqual(board.clampPoint({ x: 33.333, y: 66.666 }), [33.3, 66.7]);
});

test('simplificar quita los puntos de una recta y conserva las esquinas', () => {
    const straight = Array.from({ length: 50 }, (_, i) => [i, i * 2]);
    assert.deepEqual(board.simplify(straight), [[0, 0], [49, 98]]);

    const corner = [[0, 0], [10, 0], [20, 0], [20, 10], [20, 20]];
    assert.deepEqual(board.simplify(corner), [[0, 0], [20, 0], [20, 20]]);

    assert.deepEqual(board.simplify([[1, 1]]), [[1, 1]]);
});

test('el trazo se dibuja con curvas que empiezan y acaban en sus extremos', () => {
    assert.equal(board.pathData([]), '');
    assert.equal(board.pathData([[5, 5]]), 'M5 5l0.01 0');
    assert.equal(board.pathData([[0, 0], [10, 10]]), 'M0 0L10 10');
    const d = board.pathData([[0, 0], [10, 0], [10, 10]]);
    assert.ok(d.startsWith('M0 0Q10 0 10 5'));
    assert.ok(d.endsWith('L10 10'));
});

test('la goma encuentra el trazo más reciente bajo el dedo', () => {
    const strokes = [
        { tool: 'pen', color: 'ink', points: [[0, 50], [100, 50]] },
        { tool: 'arrow', color: 'a', points: [[50, 0], [50, 100]] }
    ];
    assert.equal(board.findStrokeAt(strokes, [50, 50]), 1); // cruce: gana el de encima
    assert.equal(board.findStrokeAt(strokes, [10, 52]), 0);
    assert.equal(board.findStrokeAt(strokes, [10, 90]), -1);
    assert.equal(board.findStrokeAt([{ tool: 'pen', color: 'ink', points: [[30, 30]] }], [32, 31]), 0);
});

test('una pizarra guardada dañada se repara sin perder lo válido', () => {
    const fixed = board.sanitizeBoard({
        strokes: [
            { tool: 'pen', color: 'a', points: [[1, 2], [3, 4]] },
            { tool: 'laser', color: 'a', points: [[1, 2]] },
            { tool: 'arrow', color: 'rosa', points: [[1, 2], [500, 4]] },
            { tool: 'pen', color: 'b', points: [] },
            null
        ],
        tokens: [{ id: 'A1', x: 10, y: 10 }, { id: 'ball', x: 'x', y: 3 }]
    });
    assert.equal(fixed.strokes.length, 2);
    assert.equal(fixed.strokes[1].color, 'ink');
    assert.deepEqual(fixed.strokes[1].points[1], [120, 4]);
    assert.deepEqual(fixed.tokens.find((t) => t.id === 'A1'), { id: 'A1', team: 'A', x: 10, y: 10 });
    assert.deepEqual(fixed.tokens.find((t) => t.id === 'ball'), board.defaultTokens().find((t) => t.id === 'ball'));

    assert.deepEqual(board.sanitizeBoard('basura'), board.createBoard());
});

test('tamaños: escala de las fichas alrededor de su centro y valores desconocidos al normal', () => {
    assert.deepEqual(Object.keys(board.SIZES), ['m', 'l', 'xl']);
    assert.equal(board.tokenTransform({ x: 30, y: 50 }, 'm'), 'translate(30 50)');
    assert.equal(board.tokenTransform({ x: 30, y: 50 }, 'l'), 'translate(30 50) scale(1.25)');
    assert.equal(board.tokenTransform({ x: 30, y: 50 }, 'xl'), 'translate(30 50) scale(1.5)');
    assert.equal(board.normalizeSize('gigante'), 'm');
    assert.equal(board.normalizeSize(null), 'm');
    assert.equal(board.tokenTransform({ x: 1, y: 2 }, undefined), 'translate(1 2)');
});

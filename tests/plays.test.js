/**
 * Tests de las jugadas animadas (js/core/plays.js).
 * Metros sobre la cancha de playa: x de 0 a 8, y de 0 (fondo de A) a 16 (fondo de B), red en y = 8.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { plays, board } = require('./load-core');

const clone = (value) => JSON.parse(JSON.stringify(value));
const near = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: ${actual} ≠ ${expected}`);

/** Jugada mínima para los casos de reglas: B saca y A recibe, coloca y ataca. */
function samplePlay(extra = {}) {
    return {
        id: 'prueba',
        modality: 'beach-2',
        duration: 6,
        winner: 'A',
        players: [
            { id: 'A1', team: 'A', role: 'receiver', track: [[0, 6, 3], [2, 6, 3], [5, 6, 7]] },
            { id: 'A2', team: 'A', role: 'setter', track: [[0, 2, 3], [4, 4, 6.5]] },
            { id: 'B1', team: 'B', role: 'server', track: [[0, 4, 16.6]] },
            { id: 'B2', team: 'B', role: 'blocker', track: [[0, 4, 9]] }
        ],
        ball: [
            { t: 0, at: [4, 16.3, 2.8], by: 'B1', skill: 'Saque' },
            { t: 2, at: [6, 3.3, 0.8], by: 'A1', skill: 'Antebrazos' },
            { t: 4, at: [4, 6.8, 2.2], by: 'A2', skill: 'Dedos' },
            { t: 5, at: [6, 7.3, 3], by: 'A1', skill: 'Ataque' },
            { t: 5.8, at: [2, 14, 0] }
        ],
        phases: [[0, 2], [2, 4], [4, 6]],
        ...extra
    };
}

test('la biblioteca trae 8 jugadas de playa 2×2, todas distintas', () => {
    assert.equal(plays.PLAYS.length, 8);
    assert.equal(new Set(plays.PLAYS.map((p) => p.id)).size, 8);
    assert.equal(plays.list('beach-2').length, 8);
    assert.equal(plays.list().length, 8, 'sin modalidad es playa 2×2');
    assert.deepEqual(plays.list('beach-3'), []);
    assert.deepEqual(plays.list('indoor-6'), []);
    assert.equal(plays.get('k1Cross').id, 'k1Cross');
    assert.equal(plays.get('no-existe'), null);
});

test('cada jugada cumple el reglamento y sus datos son coherentes', () => {
    plays.PLAYS.forEach((play) => assert.deepEqual(plays.validate(play), [], play.id));
    assert.deepEqual(plays.validate(samplePlay()), []);
});

test('hay jugadas que gana cada equipo y alguna que acaba con el balón vivo', () => {
    const winners = new Set(plays.PLAYS.map((p) => p.winner));
    assert.deepEqual([...winners].sort(), ['A', 'B', null].sort());
});

test('el jugador está en su recorrido en cada punto y acelera y frena con suavidad', () => {
    const play = samplePlay();
    assert.deepEqual(plays.samplePlayer(play, 'A1', -1), { x: 6, y: 3 }, 'antes de empezar, en el primer punto');
    assert.deepEqual(plays.samplePlayer(play, 'A1', 2), { x: 6, y: 3 });
    assert.deepEqual(plays.samplePlayer(play, 'A1', 9), { x: 6, y: 7 }, 'al acabar, en el último');
    near(plays.samplePlayer(play, 'A1', 3.5).y, 5, 'a mitad de tramo, a mitad de camino');
    assert.ok(plays.samplePlayer(play, 'A1', 2.75).y < 4, 'al arrancar va más despacio que en línea recta');
    assert.equal(plays.samplePlayer(play, 'Z9', 1), null);
});

test('el balón pasa por cada toque, avanza recto en planta y bota en el suelo', () => {
    const play = samplePlay();
    play.ball.forEach((touch) => {
        const at = plays.sampleBall(play, touch.t);
        assert.deepEqual([at.x, at.y, at.z], touch.at);
    });
    // En planta va a velocidad constante: a mitad del tiempo, a mitad del camino
    const middle = plays.sampleBall(play, 3);
    near(middle.x, 5, 'x a mitad de la colocación');
    near(middle.y, 5.05, 'y a mitad de la colocación');
    assert.ok(middle.z > 2.2, 'la colocación sube por encima de sus dos extremos');
    assert.equal(plays.sampleBall(play, 99).z, 0, 'después del bote sigue en el suelo');
});

test('en todas las jugadas el balón pasa la red por encima (masculina y femenina)', () => {
    const crossings = (play, netHeight) => {
        const path = plays.ballPath(play, 0, play.duration, 0.01, netHeight);
        const heights = [];
        for (let i = 1; i < path.length; i++) {
            const [p, q] = [path[i - 1], path[i]];
            if ((p.y - plays.NET_Y) * (q.y - plays.NET_Y) < 0) {
                const u = (plays.NET_Y - p.y) / (q.y - p.y);
                heights.push(p.z + (q.z - p.z) * u);
            }
        }
        return heights;
    };
    plays.PLAYS.forEach((play) => {
        const male = crossings(play, plays.NET_HEIGHTS.M);
        assert.ok(male.length >= 1, `${play.id}: el balón cruza la red`);
        male.forEach((z) => assert.ok(z >= plays.NET_HEIGHTS.M, `${play.id}: cruza a ${z.toFixed(2)} m`));
        crossings(play, plays.NET_HEIGHTS.F).forEach((z) => assert.ok(z >= plays.NET_HEIGHTS.F, play.id));
        plays.ballPath(play, 0, play.duration, 0.05).forEach((p) => assert.ok(p.z >= 0, `${play.id}: bajo tierra`));
    });
});

test('la parábola sube lo justo para pasar la red y no cambia si el tramo no la cruza', () => {
    const lowServe = [[4, 16.4, 2.8], [4, 3.4, 0]];
    const apex = plays.segmentApex(...lowServe, 'float');
    assert.ok(apex > plays.ARCS.float, 'un saque flotante bajo se eleva');
    // Con esa subida, en la red va justo a la altura mínima (red + margen)
    const u = (plays.NET_Y - 16.4) / (3.4 - 16.4);
    near(2.8 * (1 - u) + 4 * apex * u * (1 - u), plays.NET_HEIGHTS.M + 0.15, 'altura en la red');
    assert.ok(plays.segmentApex(...lowServe, 'float', plays.NET_HEIGHTS.F) < apex, 'con la red femenina sube menos');

    assert.equal(plays.segmentApex([4, 3, 0.8], [4, 6.8, 2.2], 'pass'), plays.ARCS.pass, 'sin cruzar la red');
    assert.equal(plays.segmentApex([5.6, 7.4, 3], [5.6, 8, 3], 'spike'), plays.ARCS.spike, 'un bloqueo en la red no es cruzarla');
    assert.equal(plays.segmentApex(...lowServe, 'straight'), 0);
});

test('la trayectoria incluye cada toque, va en orden y admite los extremos al revés', () => {
    const play = samplePlay();
    const path = plays.ballPath(play, 0, play.duration, 0.5);
    play.ball.forEach((touch) => {
        assert.ok(path.some((p) => p.x === touch.at[0] && p.y === touch.at[1] && p.z === touch.at[2]), `toque en t=${touch.t}`);
    });
    assert.deepEqual(plays.ballPath(play, 3, 1, 0.5), plays.ballPath(play, 1, 3, 0.5));
    assert.equal(plays.ballPath(play, 2, 2).length, 1);
});

test('el paso activo es el último que ha empezado', () => {
    const play = samplePlay({ phases: [[0, 2], [2.5, 4], [4, 6]] });
    assert.equal(plays.phaseAt(play, -0.1), -1);
    assert.equal(plays.phaseAt(play, 0), 0);
    assert.equal(plays.phaseAt(play, 2.2), 0, 'en el hueco entre pasos sigue el anterior');
    assert.equal(plays.phaseAt(play, 2.5), 1);
    assert.equal(plays.phaseAt(play, 6), 2);
});

test('el destello marca el toque más reciente durante un momento', () => {
    const play = samplePlay();
    const flash = plays.contactAt(play, 2);
    assert.equal(flash.by, 'A1');
    assert.equal(flash.progress, 0);
    near(plays.contactAt(play, 2 + plays.CONTACT_FLASH / 2).progress, 0.5, 'a mitad del destello');
    assert.equal(plays.contactAt(play, 2 + plays.CONTACT_FLASH + 0.01), null);
    assert.equal(plays.contactAt(play, 5.8), null, 'el bote no destella como un toque');
});

test('cada jugador muestra su gesto al tocar el balón o al hacerlo sin tocarlo', () => {
    const play = plays.get('k1Cross');
    assert.equal(plays.skillAt(play, 'A1', 5.3), 'Ataque');
    assert.equal(plays.skillAt(play, 'A1', 5.0), 'Ataque', 'un poco antes de tocarlo');
    assert.equal(plays.skillAt(play, 'A2', 3.9), 'Dedos');
    assert.equal(plays.skillAt(play, 'B2', 5.3), 'Bloqueo', 'salta al bloqueo sin tocar el balón');
    assert.equal(plays.skillAt(play, 'A2', 1), null);
});

test('gana el punto el rival del campo donde bota o, si sale, el de quien lo tocó', () => {
    const play = samplePlay();
    assert.equal(plays.rallyWinner(play), 'A', 'bota dentro del campo de B');
    const inA = samplePlay({ ball: [...samplePlay().ball.slice(0, 4), { t: 5.8, at: [4, 5, 0] }] });
    assert.equal(plays.rallyWinner(inA), 'B', 'bota dentro del campo de A');
    const out = samplePlay({ ball: [...samplePlay().ball.slice(0, 4), { t: 5.8, at: [4, 17, 0] }] });
    assert.equal(plays.rallyWinner(out), 'B', 'A la tocó por última vez y salió');
    const live = samplePlay({ ball: samplePlay().ball.slice(0, 4) });
    assert.equal(plays.rallyWinner(live), null, 'sin bote, el punto sigue');
    assert.deepEqual(plays.landingOf(play), { t: 5.8, x: 2, y: 14 });
    assert.equal(plays.landingOf(live), null);
});

test('la validación detecta jugadas imposibles', () => {
    const problems = (mutate) => {
        const play = clone(samplePlay());
        mutate(play);
        return plays.validate(play).join(' | ');
    };
    assert.match(problems((p) => p.ball.splice(3, 0, { t: 4.5, at: [5, 6, 2], by: 'A2', skill: 'Dedos' })), /más de 3 toques|dos veces seguidas/);
    assert.match(problems((p) => { p.ball[3].by = 'A2'; p.players[1].track.push([5, 6, 7]); }), /A2 toca dos veces seguidas/);
    assert.match(problems((p) => { p.ball[2].at = [4, 9, 2.2]; }), /campo rival/);
    assert.match(problems((p) => { p.ball[1].at = [1, 3.3, 0.8]; }), /lejos del balón/);
    assert.match(problems((p) => { p.ball[0].at = [4, 15, 2.8]; }), /detrás de la línea de fondo/);
    assert.match(problems((p) => { p.winner = 'B'; }), /gana A, no B/);
    assert.match(problems((p) => { p.ball[1].skill = 'Voleo'; }), /gesto desconocido/);
    assert.match(problems((p) => { p.phases = [[0, 3], [2, 6]]; }), /pisa al anterior/);
    assert.match(problems((p) => { p.players.pop(); }), /equipo B tiene 1 jugadores/);
});

test('tras su bloqueo, el mismo jugador puede dar el siguiente toque', () => {
    const play = clone(samplePlay({ duration: 7, phases: [[0, 2], [2, 4], [4, 7]] }));
    play.players[3].track = [[0, 4, 9], [5.2, 6, 8.4], [6.2, 5, 10.2]];
    play.ball = [
        ...play.ball.slice(0, 4),
        { t: 5.2, at: [6, 8, 3], by: 'B2', skill: 'Bloqueo' },
        { t: 6.2, at: [5, 9.8, 2], by: 'B2', skill: 'Dedos' }
    ];
    play.winner = null;
    assert.deepEqual(plays.validate(play), []);
});

test('los metros se pasan a la pizarra y el balón se dibuja más arriba cuanto más alto va', () => {
    const geo = board.getGeometry('beach-2');
    assert.deepEqual(plays.toBoard({ x: 0, y: 0 }, geo), { x: 20, y: 20 });
    assert.deepEqual(plays.toBoard({ x: 8, y: 16 }, geo), { x: 100, y: 180 });
    const ground = plays.projectBall({ x: 4, y: 8, z: 0 }, geo);
    const high = plays.projectBall({ x: 4, y: 8, z: 2 }, geo);
    assert.deepEqual(ground, { x: 60, y: 100 });
    assert.equal(high.x, 60);
    near(ground.y - high.y, 2 * plays.HEIGHT_LIFT * 10, 'sube HEIGHT_LIFT m de pantalla por metro de altura');
});

test('cada papel de las jugadas está en la lista de papeles', () => {
    plays.PLAYS.forEach((play) => play.players.forEach((p) => assert.ok(plays.ROLES.includes(p.role), p.role)));
});

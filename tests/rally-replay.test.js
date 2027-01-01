/**
 * Tests de js/core/rally-replay.js: cada punto anotado se reconstruye como una jugada
 * posible (plays.validate), respetando exactamente lo anotado.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { plays, rallyReplay, rules } = require('./load-core');

let counter = 0;
const pt = (fields) => ({ setNumber: 1, pointNumber: ++counter, tipoAccion: 'punto', actionDetail: 'Ataque', ...fields });
const near = (a, b, eps = 0.02) => Math.abs(a - b) <= eps;
const meters = (c) => rallyReplay.toMeters(c);

/** Un caso por forma de acabar el punto (A arriba: y% < 50 es el campo de A). */
const CASES = {
    sideOutSwipe: pt({ equipo: 'A', jugadorId: 'A1', servingTeam: 'B', origen: { x: 70, y: 44 }, coordenadas: { x: 15, y: 85 }, reception: { playerId: 'A1', grade: 3 } }),
    sideOutScout: pt({ equipo: 'A', jugadorId: 'A2', actionDetail: 'Toque', servingTeam: 'B', coordenadas: { x: 90, y: 60 } }),
    ace: pt({ equipo: 'B', jugadorId: 'B1', actionDetail: 'Saque', servingTeam: 'B', coordenadas: { x: 50, y: 20 }, reception: { playerId: 'A2', grade: 0 } }),
    serveOut: pt({ equipo: 'A', jugadorId: 'A2', actionDetail: 'Saque', tipoAccion: 'error', servingTeam: 'A', coordenadas: { x: 50, y: 105 } }),
    serveNet: pt({ equipo: 'B', jugadorId: 'B2', actionDetail: 'Saque', tipoAccion: 'error', servingTeam: 'B', coordenadas: { x: 40, y: 55 } }),
    receptionError: pt({ equipo: 'A', jugadorId: 'A1', actionDetail: 'Antebrazos', tipoAccion: 'error', servingTeam: 'B', coordenadas: { x: 110, y: 30 } }),
    secondTouch: pt({ equipo: 'A', jugadorId: 'A2', actionDetail: 'Garrita', servingTeam: 'B', coordenadas: { x: 30, y: 75 }, reception: { playerId: 'A1', grade: 2 } }),
    breakPoint: pt({ equipo: 'B', jugadorId: 'B2', servingTeam: 'B', coordenadas: { x: 20, y: 30 } }),
    digError: pt({ equipo: 'B', jugadorId: 'B1', actionDetail: 'Antebrazos', tipoAccion: 'error', servingTeam: 'B', coordenadas: { x: 50, y: 110 } }),
    blockBreak: pt({ equipo: 'A', jugadorId: 'A1', actionDetail: 'Bloqueo', servingTeam: 'A', coordenadas: { x: 40, y: 60 } }),
    blockSideOut: pt({ equipo: 'B', jugadorId: 'B2', actionDetail: 'Bloqueo', servingTeam: 'A', coordenadas: { x: 60, y: 45 } }),
    attackOut: pt({ equipo: 'A', jugadorId: 'A1', tipoAccion: 'error', servingTeam: 'B', coordenadas: { x: -10, y: 80 } }),
    attackDeflect: pt({ equipo: 'A', jugadorId: 'A1', servingTeam: 'B', coordenadas: { x: 50, y: 115 } }),
    attackNet: pt({ equipo: 'B', jugadorId: 'B1', tipoAccion: 'error', servingTeam: 'A', coordenadas: { x: 40, y: 55 } }),
    breakDeflect: pt({ equipo: 'B', jugadorId: 'B2', servingTeam: 'B', coordenadas: { x: 50, y: -8 } }),
    aceDeflect: pt({ equipo: 'A', jugadorId: 'A1', actionDetail: 'Saque', servingTeam: 'A', coordenadas: { x: 112, y: 90 } })
};

const EXPECTED = {
    sideOutSwipe: ['sideOut', 'point'],
    sideOutScout: ['sideOut', 'point'],
    ace: ['ace', 'point'],
    serveOut: ['serveError', 'out'],
    serveNet: ['serveError', 'net'],
    receptionError: ['receptionFinal', 'out'],
    secondTouch: ['secondTouch', 'point'],
    breakPoint: ['transition', 'point'],
    digError: ['transition', 'out'],
    blockBreak: ['blockBreak', 'point'],
    blockSideOut: ['blockSideOut', 'point'],
    attackOut: ['sideOut', 'out'],
    attackDeflect: ['sideOut', 'deflect'],
    attackNet: ['sideOut', 'net'],
    breakDeflect: ['transition', 'deflect'],
    aceDeflect: ['ace', 'deflect']
};

test('rallyReplay: cada forma de acabar el punto se reconstruye como una jugada válida', () => {
    Object.entries(CASES).forEach(([name, point]) => {
        const play = rallyReplay.buildRally(point);
        assert.ok(play, name);
        assert.deepEqual(plays.validate(play), [], name);
        assert.deepEqual([play.replay.kind, play.replay.result], EXPECTED[name], name);
        assert.equal(play.winner, rules.getPointWinner(point), name);
        assert.equal(play.replay.consistent, true, name);
    });
});

test('rallyReplay: respeta lo anotado (caída, origen, quién y con qué gesto)', () => {
    Object.entries(CASES).forEach(([name, point]) => {
        const play = rallyReplay.buildRally(point);
        const landing = play.ball[play.ball.length - 1];
        const expected = meters(point.coordenadas);
        assert.equal(landing.by, undefined, name);
        assert.ok(near(landing.at[0], Math.max(-1.9, Math.min(9.9, expected.x))) && near(landing.at[1], Math.max(-1.9, Math.min(17.9, expected.y))), `${name}: caída`);

        const finals = play.ball.filter((touch) => touch.by === point.jugadorId && touch.skill === point.actionDetail && !touch.estimated);
        assert.equal(finals.length, 1, `${name}: el toque anotado`);
        if (point.origen && point.actionDetail !== 'Saque') {
            const origin = meters(point.origen);
            assert.ok(near(finals[0].at[0], origin.x) && near(finals[0].at[1], origin.y), `${name}: origen`);
        }
    });
});

test('rallyReplay: la recepción anotada es real y la nota decide dónde queda el pase', () => {
    const play = rallyReplay.buildRally(CASES.sideOutSwipe);
    assert.equal(play.ball[1].by, 'A1');
    assert.equal(play.ball[1].skill, 'Antebrazos');
    assert.equal(play.ball[1].estimated, false);
    // Nota 3: el pase llega a 1,5 m de la red
    assert.ok(near(plays.NET_Y - play.ball[2].at[1], 1.5));
    assert.equal(play.ball[2].estimated, true, 'la colocación siempre es estimada');

    const worse = rallyReplay.buildRally({ ...CASES.sideOutSwipe, reception: { playerId: 'A1', grade: 1 } });
    assert.ok(plays.NET_Y - worse.ball[2].at[1] > 3, 'una recepción de 1 deja el pase lejos de la red');

    // Sin recepción anotada, recibe quien remata y la recepción es estimada
    const scout = rallyReplay.buildRally(CASES.sideOutScout);
    assert.equal(scout.ball[1].by, 'A2');
    assert.equal(scout.ball[1].estimated, true);
    assert.equal(scout.ball[2].by, 'A1');
});

test('rallyReplay: pasos, fases y calidad', () => {
    Object.entries(CASES).forEach(([name, point]) => {
        const play = rallyReplay.buildRally(point);
        assert.equal(play.replay.steps.length, play.phases.length, name);
        assert.equal(play.replay.steps[0].code, 'serve', name);
        assert.equal(play.phases[0][0], 0, name);
        assert.equal(play.phases[play.phases.length - 1][1], play.duration, name);
    });
    assert.equal(rallyReplay.buildRally(CASES.sideOutSwipe).replay.quality, 'full');
    assert.equal(rallyReplay.buildRally(CASES.sideOutScout).replay.quality, 'partial');
    // Lo que no se anotó del break point va marcado como estimado
    const rally = rallyReplay.buildRally(CASES.breakPoint);
    assert.deepEqual(rally.replay.steps.map((step) => step.code), ['serve', 'rivalRally', 'defense', 'final']);
    assert.ok(rally.ball.slice(0, -2).every((touch) => touch.estimated));
});

test('rallyReplay: un origen de Swipe en el campo rival se corrige y la jugada sigue siendo válida', () => {
    const point = pt({ equipo: 'A', jugadorId: 'A2', servingTeam: 'B', origen: { x: 30, y: 60 }, coordenadas: { x: 40, y: 80 } });
    const play = rallyReplay.buildRally(point);
    assert.deepEqual(plays.validate(play), []);
    assert.equal(play.replay.quality, 'partial');
});

test('rallyReplay: lo que no cuadra se dibuja tal cual y se marca', () => {
    // Error de A con el balón dentro del campo de B (una falta: red, pisada…)
    const fault = rallyReplay.buildRally(pt({ equipo: 'A', jugadorId: 'A1', tipoAccion: 'error', servingTeam: 'B', coordenadas: { x: 50, y: 75 } }));
    assert.equal(fault.replay.result, 'fault');
    assert.equal(fault.replay.consistent, false);
    assert.equal(fault.winner, 'B');
    // Sólo falla la comprobación de quién gana: la jugada es posible
    assert.deepEqual(plays.validate(fault).filter((problem) => !problem.includes(' gana ')), []);
});

test('rallyReplay: 3.000 puntos al azar dan siempre jugadas posibles', () => {
    // Generador determinista (mulberry32): si falla, falla siempre igual
    let seed = 20270101;
    const random = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let r = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
        return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
    const pick = (list) => list[Math.floor(random() * list.length)];
    const skills = ['Saque', 'Antebrazos', 'Dedos', 'Toque', 'Garrita', 'Ataque', 'Bloqueo'];
    for (let i = 0; i < 3000; i++) {
        const player = pick(['A1', 'A2', 'B1', 'B2']);
        const receivingPlayer = pick(['A1', 'A2', 'B1', 'B2']);
        const point = pt({
            equipo: player[0],
            jugadorId: player,
            actionDetail: pick(skills),
            tipoAccion: pick(['punto', 'error']),
            servingTeam: pick(['A', 'B']),
            coordenadas: { x: random() * 160 - 30, y: random() * 160 - 30 },
            origen: random() < 0.5 ? { x: random() * 140 - 20, y: random() * 140 - 20 } : undefined,
            reception: random() < 0.4 ? { playerId: receivingPlayer, grade: Math.floor(random() * 4) } : undefined
        });
        const play = rallyReplay.buildRally(point, { server: pick(['A1', 'A2', 'B1', 'B2']), index: i });
        const problems = plays.validate(play).filter((problem) => play.replay.consistent || !problem.includes(' gana '));
        assert.deepEqual(problems, [], JSON.stringify(point));
        assert.equal(play.winner, rules.getPointWinner(point));
    }
});

test('rallyReplay: no reconstruye tiempos muertos ni puntos del Marcador Vivo', () => {
    assert.equal(rallyReplay.buildRally(pt({ equipo: 'A', jugadorId: 'Fast_A', actionDetail: 'FastScore', coordenadas: { x: 50, y: 50 } })), null);
    assert.equal(rallyReplay.buildRally({ tipoAccion: 'timeout', equipo: 'A', jugadorId: 'Eq.A' }), null);
    assert.equal(rallyReplay.buildRally(pt({ equipo: 'A', jugadorId: 'A1' })), null, 'sin caída');
    assert.equal(rallyReplay.isReplayable(CASES.ace), true);
});

test('rallyReplay.inferServers: los compañeros se turnan cada vez que su equipo recupera el saque', () => {
    const serving = ['A', 'A', 'B', 'A', 'B', 'B', 'A'];
    const points = [
        ...serving.map((team) => ({ setNumber: 1, tipoAccion: 'punto', servingTeam: team })),
        { tipoAccion: 'timeout', equipo: 'A' },
        { setNumber: 2, tipoAccion: 'punto', servingTeam: 'B' }
    ];
    assert.deepEqual(rallyReplay.inferServers(points), ['A1', 'A1', 'B1', 'A2', 'B2', 'B2', 'A1', null, 'B1']);
});

test('rallyReplay.buildRallies: usa el sacador deducido y deja fuera lo que no se puede repetir', () => {
    const points = [
        pt({ equipo: 'A', jugadorId: 'A1', servingTeam: 'A', actionDetail: 'Saque', coordenadas: { x: 50, y: 80 } }),
        pt({ equipo: 'B', jugadorId: 'B1', servingTeam: 'A', coordenadas: { x: 40, y: 30 } }),
        { tipoAccion: 'timeout', equipo: 'A', jugadorId: 'Eq.A' },
        pt({ equipo: 'A', jugadorId: 'A2', servingTeam: 'B', coordenadas: { x: 30, y: 80 } }),
        pt({ equipo: 'B', jugadorId: 'B2', servingTeam: 'A', tipoAccion: 'error', coordenadas: { x: 50, y: 105 } })
    ];
    const rallies = rallyReplay.buildRallies(points);
    assert.equal(rallies.length, points.length);
    assert.equal(rallies[2].play, null);
    assert.equal(rallies[0].play.replay.server, 'A1');
    assert.equal(rallies[3].play.replay.server, 'B1');
    assert.equal(rallies[4].play.replay.server, 'A2', 'A recupera el saque: saca el compañero');
    rallies.filter((rally) => rally.play).forEach((rally) => assert.deepEqual(plays.validate(rally.play), []));
});

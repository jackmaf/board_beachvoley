/**
 * Jugadas tipo (core/rally-patterns.js): agrupar por gesto y zona, muestra mínima, lado de
 * origen, punto promedio jugable y torneo girado al campo A.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { plays, rallyReplay, rallyPatterns } = require('./load-core');

let counter = 0;
const pt = (fields) => ({ setNumber: 1, pointNumber: ++counter, tipoAccion: 'punto', actionDetail: 'Ataque', servingTeam: 'B', ...fields });

// A juega arriba: su fondo-izquierda (vista desde A, que mira hacia abajo) es la esquina de abajo a la derecha de la pantalla
const A_DEEP_LEFT = { x: 85, y: 92 };
const A_DEEP_RIGHT = { x: 15, y: 92 };

test('agrupa por gesto y zona de caída vista desde quien golpea, con la muestra mínima', () => {
    const points = [
        pt({ equipo: 'A', jugadorId: 'A1', coordenadas: A_DEEP_LEFT }),
        pt({ equipo: 'A', jugadorId: 'A1', coordenadas: { x: 80, y: 95 } }),
        pt({ equipo: 'A', jugadorId: 'A2', coordenadas: { x: 90, y: 90 } }),
        pt({ equipo: 'A', jugadorId: 'A1', coordenadas: A_DEEP_RIGHT }),
        pt({ equipo: 'A', jugadorId: 'A2', actionDetail: 'Toque', coordenadas: { x: 50, y: 55 } }),
        pt({ equipo: 'A', jugadorId: 'A2', tipoAccion: 'error', actionDetail: 'Saque', coordenadas: { x: 50, y: 110 } })
    ];
    const { patterns, total, hidden } = rallyPatterns.computePatterns(points, { kind: 'won' });
    assert.equal(total, 5, 'sólo los puntos (el error no cuenta para «gana»)');
    assert.equal(patterns.length, 1);
    assert.equal(hidden, 2, 'la diagonal suelta y el toque no llegan a 3');
    const [top] = patterns;
    assert.equal(top.skill, 'Ataque');
    assert.equal(top.zone, 'fondo-izq');
    assert.equal(top.count, 3);
    assert.ok(Math.abs(top.share - 0.6) < 1e-9);
    assert.deepEqual(top.players.map((p) => [p.id, p.count]), [['A1', 2], ['A2', 1]]);
    assert.equal(top.side, null, 'sin jugadas de Swipe no se sabe desde dónde golpea');

    const lost = rallyPatterns.computePatterns(points, { kind: 'lost', minSample: 1 });
    assert.equal(lost.total, 1);
    assert.equal(lost.patterns[0].zone, 'fuera');
    assert.equal(lost.patterns[0].skill, 'Saque');
});

test('las zonas de B se ven desde B (mira hacia arriba) y el lado de origen necesita dos tercios', () => {
    const points = [
        pt({ equipo: 'B', jugadorId: 'B1', coordenadas: { x: 10, y: 8 }, origen: { x: 10, y: 55 } }),
        pt({ equipo: 'B', jugadorId: 'B1', coordenadas: { x: 20, y: 5 }, origen: { x: 20, y: 56 } }),
        pt({ equipo: 'B', jugadorId: 'B2', coordenadas: { x: 15, y: 10 }, origen: { x: 80, y: 60 } })
    ];
    const [pattern] = rallyPatterns.computePatterns(points).patterns;
    assert.equal(pattern.zone, 'fondo-izq', 'para B la izquierda es la x baja');
    assert.equal(pattern.side, 'izq', '2 de 3 golpean desde su izquierda');
    assert.equal(rallyPatterns.originSide(points[2]), 'der');

    const split = [...points, pt({ equipo: 'B', jugadorId: 'B2', coordenadas: { x: 12, y: 6 }, origen: { x: 85, y: 58 } })];
    assert.equal(rallyPatterns.computePatterns(split).patterns[0].side, null, '2 de 4 no es mayoría clara');
});

test('el punto promedio usa la mediana y el jugador habitual, y se reconstruye como jugada válida', () => {
    const points = [
        pt({ equipo: 'A', jugadorId: 'A1', coordenadas: { x: 80, y: 90 }, origen: { x: 70, y: 46 }, reception: { playerId: 'A1', grade: 3 } }),
        pt({ equipo: 'A', jugadorId: 'A1', coordenadas: { x: 84, y: 94 }, origen: { x: 74, y: 45 }, reception: { playerId: 'A1', grade: 2 } }),
        pt({ equipo: 'A', jugadorId: 'A2', coordenadas: { x: 90, y: 92 }, reception: { playerId: 'A1', grade: 2 } })
    ];
    const [pattern] = rallyPatterns.computePatterns(points).patterns;
    const { point, server } = rallyPatterns.representative(pattern);
    assert.deepEqual(point.coordenadas, { x: 84, y: 92 });
    assert.deepEqual(point.origen, { x: 72, y: 45.5 }, 'mediana de los dos orígenes');
    assert.equal(point.jugadorId, 'A1');
    assert.deepEqual(point.reception, { playerId: 'A1', grade: 2 });
    assert.equal(server, null);

    const play = rallyReplay.buildRally(point, { server });
    assert.ok(play, 'se puede reconstruir');
    assert.deepEqual(plays.validate(play), []);
    assert.equal(play.winner, 'A');
});

test('un patrón de saque lleva al sacador y su jugada es un ace válido', () => {
    const aces = [1, 2, 3].map((i) => pt({ equipo: 'B', jugadorId: 'B2', actionDetail: 'Saque', servingTeam: 'B', coordenadas: { x: 45 + i, y: 25 } }));
    const [pattern] = rallyPatterns.computePatterns(aces).patterns;
    const { point, server } = rallyPatterns.representative(pattern);
    assert.equal(server, 'B2');
    const play = rallyReplay.buildRally(point, { server });
    assert.deepEqual(plays.validate(play), []);
    assert.equal(play.replay.kind, 'ace');
});

test('torneo: junta por equipo y gira al campo A las jugadas en las que era B', () => {
    const config = (teamA, teamB) => ({ teamA, teamB, pA1: `${teamA} 1`, pA2: `${teamA} 2`, pB1: `${teamB} 1`, pB2: `${teamB} 2`, firstServer: 'A' });
    const history = [
        {
            tournamentId: 't1',
            config: config('Tiburones', 'Delfines'),
            points: [
                pt({ equipo: 'A', jugadorId: 'A1', coordenadas: A_DEEP_LEFT, servingTeam: undefined }),
                pt({ equipo: 'B', jugadorId: 'B2', coordenadas: { x: 30, y: 20 }, origen: { x: 40, y: 60 }, servingTeam: undefined })
            ]
        },
        {
            tournamentId: 't1',
            config: config('Delfines', 'Tiburones'),
            points: [pt({ equipo: 'B', jugadorId: 'B1', coordenadas: { x: 15, y: 8 }, origen: { x: 20, y: 55 }, servingTeam: undefined })]
        },
        { tournamentId: 'otro', config: config('X', 'Y'), points: [pt({ equipo: 'A', jugadorId: 'A1', coordenadas: A_DEEP_LEFT })] }
    ];
    const teams = rallyPatterns.collectTournament({ id: 't1' }, history);
    assert.deepEqual(teams.map((team) => [team.name, team.points.length]), [['Tiburones', 2], ['Delfines', 1]]);

    const tiburones = teams[0].points;
    assert.ok(tiburones.every((point) => point.equipo === 'A'));
    const turned = tiburones[1];
    assert.equal(turned.jugadorId, 'A1', 'B1 pasa a A1');
    assert.equal(turned.playerName, 'Tiburones 1', 'conserva el nombre de quien golpeó');
    assert.deepEqual(turned.coordenadas, { x: 85, y: 92 }, 'girada 180°');
    assert.deepEqual(turned.origen, { x: 80, y: 45 });
    assert.equal(rallyPatterns.zoneKey(turned), rallyPatterns.zoneKey(tiburones[0]), 'la misma zona vista desde el equipo');
    assert.ok(['A', 'B'].includes(turned.servingTeam), 'el saque se reconstruye y se gira');
});

test('sin jugadas o sin muestra suficiente no hay patrones', () => {
    assert.deepEqual(rallyPatterns.computePatterns([]), { patterns: [], total: 0, hidden: 0 });
    const two = [pt({ equipo: 'A', jugadorId: 'A1', coordenadas: A_DEEP_LEFT }), pt({ equipo: 'A', jugadorId: 'A1', coordenadas: A_DEEP_LEFT })];
    assert.deepEqual(rallyPatterns.computePatterns(two), { patterns: [], total: 2, hidden: 2 });
    // Los puntos del Marcador Vivo y los tiempos muertos no tienen jugada
    const match = { config: { teamA: 'A', teamB: 'B' }, points: [{ equipo: 'A', jugadorId: 'Fast_A', tipoAccion: 'punto' }, { equipo: 'A', tipoAccion: 'timeout' }] };
    assert.deepEqual(rallyPatterns.collectMatch(match), { A: [], B: [] });
});

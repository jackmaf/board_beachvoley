/**
 * Tests de las modalidades (js/core/modality.js) y de cómo las respeta el resto del
 * núcleo: reglas, estadísticas, Swipe, torneos, premios, Queen & King, pizarra e IA.
 * Los tests de cada módulo siguen probando playa 2×2 (los datos sin `modality`).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const VP = require('./load-core');

const { modality, rules, statsEngine: stats, swipeScout, tournamentEngine: engine, prizeEngine: prize } = VP;
const { TOURNAMENT_FORMAT } = VP.constants;

/** Config de partido con `size` jugadores por equipo ('Ana1'…, 'Bea1'…). */
function configOf(id, extra = {}) {
    const config = { modality: id, teamA: 'Locales', teamB: 'Visitantes', ...extra };
    modality.rosterIds(id).forEach((pid) => {
        config[`p${pid}`] = `${pid.startsWith('A') ? 'Ana' : 'Bea'}${pid.slice(1)}`;
    });
    return config;
}

/** Equipos de torneo con `size` jugadores: { name, p1…pN }. */
const teamsOf = (count, size) =>
    Array.from({ length: count }, (_, i) => {
        const team = { name: `E${i + 1}` };
        for (let n = 1; n <= size; n++) team[`p${n}`] = `J${i + 1}-${n}`;
        return team;
    });

test('catálogo: sin modalidad o desconocida es playa 2×2; piso es 6×6 en 9 × 18 m', () => {
    assert.deepEqual(modality.IDS, ['beach-2', 'beach-3', 'beach-4', 'beach-5', 'indoor-6']);
    assert.equal(modality.idOf(undefined), 'beach-2');
    assert.equal(modality.idOf({}), 'beach-2');
    assert.equal(modality.idOf({ modality: 'x' }), 'beach-2');
    assert.equal(modality.idOf({ config: { modality: 'beach-4' } }), 'beach-4', 'acepta un partido guardado');
    assert.equal(modality.teamSize('beach-5'), 5);
    assert.deepEqual(modality.courtMeters('indoor-6'), { width: 9, length: 18 });
    assert.deepEqual(modality.courtMeters('beach-3'), { width: 8, length: 16 });
    assert.equal(modality.isPair('beach-2'), true);
    assert.equal(modality.isPair('beach-3'), false);
    assert.equal(modality.usesJerseys('indoor-6'), true);
    assert.equal(modality.usesJerseys('beach-4'), false);
});

test('jugadores: ids A1…An / B1…Bn, claves p1…pN y qué es un id de jugador', () => {
    assert.deepEqual(modality.rosterIds({}), ['A1', 'A2', 'B1', 'B2']);
    assert.deepEqual(modality.teamPlayerIds('B', 'beach-3'), ['B1', 'B2', 'B3']);
    assert.equal(modality.rosterIds('indoor-6').length, 12);
    assert.deepEqual(modality.playerKeys('beach-4'), ['p1', 'p2', 'p3', 'p4']);
    assert.deepEqual(modality.teamPlayers({ p1: 'Ana', p3: 'Eva' }, 'beach-3'), ['Ana', '', 'Eva']);
    assert.equal(modality.isPlayerId('B6'), true);
    assert.equal(modality.isPlayerId('Eq.A'), false);
    assert.equal(modality.isPlayerId('Fast_A'), false);
});

test('reglas por defecto según la modalidad; piso: 5 sets a 25 y 2 tiempos muertos', () => {
    assert.deepEqual(rules.normalizeRules({ modality: 'indoor-6' }), { maxSets: 5, ptsNormal: 25, ptsTiebreak: 15, modality: 'indoor-6' });
    assert.deepEqual(rules.normalizeRules({ modality: 'beach-4', ptsNormal: 15 }), { maxSets: 3, ptsNormal: 15, ptsTiebreak: 15, modality: 'beach-4' });
    assert.equal(rules.getSetsToWin({ modality: 'indoor-6' }), 3);
    assert.equal(rules.getSetTarget(4, { modality: 'indoor-6' }), 15, 'el 5.º set es el decisivo');
    assert.equal(modality.timeoutsPerSet('indoor-6'), 2);
    assert.equal(modality.timeoutsPerSet('beach-3'), 1);
});

test('cambio de lado en piso: sólo en el set decisivo, cuando el que va ganando llega a 8', () => {
    const indoor = rules.normalizeRules({ modality: 'indoor-6' });
    const set = (a, b) => ({ scoreA: a, scoreB: b });
    assert.equal(rules.isSideChange(set(8, 5), 4, indoor, 'A'), true);
    assert.equal(rules.isSideChange(set(5, 8), 4, indoor, 'B'), true);
    assert.equal(rules.isSideChange(set(8, 6), 4, indoor, 'B'), false, 'A ya tenía 8: el cambio fue antes');
    assert.equal(rules.isSideChange(set(8, 8), 4, indoor, 'B'), false, 'el que llega a 8 no va ganando');
    assert.equal(rules.isSideChange(set(7, 7), 0, indoor, 'A'), false, 'en los sets normales no hay cambio a mitad');
    assert.equal(rules.isSideChange(set(8, 2), 0, indoor, 'A'), false);
    assert.equal(rules.isSideChange(set(8, 5), 4, indoor), false, 'sin saber quién anotó no se anuncia');
    // Las modalidades de playa siguen cambiando cada 7 (5 en el tie-break)
    assert.equal(rules.isSideChange(set(4, 3), 0, { modality: 'beach-4' }), true);
    assert.equal(rules.isSideChange(set(3, 2), 2, { modality: 'beach-5' }), true);
});

test('estadísticas con 6 jugadores por equipo: totales, recepción y metros en la cancha de piso', () => {
    const config = configOf('indoor-6');
    const points = [
        { equipo: 'A', jugadorId: 'A6', tipoAccion: 'punto', actionDetail: 'Ataque', servingTeam: 'B', reception: { playerId: 'A5', grade: 3 }, coordenadas: { x: 50, y: 50 } },
        { equipo: 'B', jugadorId: 'B4', tipoAccion: 'error', actionDetail: 'Saque', servingTeam: 'B' }
    ];
    const totals = stats.computePlayerTotals(points, config);
    assert.equal(Object.keys(totals).length, 12);
    assert.equal(totals.A6.pts, 1);
    assert.equal(totals.A6.name, 'Ana6');
    assert.equal(totals.B4.errs, 1);

    const pro = stats.computeProIndicators(points, config);
    assert.equal(Object.keys(pro.players).length, 12);
    assert.equal(pro.players.A5.count, 1);
    assert.equal(pro.players.A5.average, 3);
    // Sin config (datos de antes) también cuenta a un receptor que no sea de 2×2
    assert.equal(stats.computeProIndicators(points).players.A5.count, 1);

    const row = stats.toLogRow(points[0], 'Ana6', modality.courtMeters(config));
    assert.deepEqual([row.xMeters, row.yMeters], ['4.5', '9.0']);
});

test('mapa por zonas: 13 × 22 celdas de 1 m en la cancha de piso', () => {
    const grid = stats.computeHeatGrid([{ tipoAccion: 'punto', coordenadas: { x: 100, y: 100 } }], (p) => p.coordenadas, modality.courtMeters('indoor-6'));
    assert.equal(grid.cols, 13);
    assert.equal(grid.rows, 22);
    // 9 m + 2 de margen = columna 11; 18 m + 2 = fila 20
    assert.equal(grid.cells[20 * 13 + 11].count, 1);
    assert.equal(stats.computeHeatGrid([], (p) => p.coordenadas).cols, 12, 'sin medidas, playa');
});

test('Swipe: distancia con las medidas de la cancha y etiquetas para 12 jugadores con dorsal', () => {
    const indoor = modality.courtMeters('indoor-6');
    assert.equal(swipeScout.distanceMeters({ x: 0, y: 0 }, { x: 100, y: 0 }, indoor), 9);
    assert.equal(swipeScout.suggest({ x: 50, y: 30 }, { x: 50, y: 80 }, indoor).meters, 9);

    const config = configOf('indoor-6', { nA1: '7', nA2: '12' });
    const labels = swipeScout.playerLabels(config);
    assert.equal(Object.keys(labels).length, 12);
    assert.equal(labels.A1, '7');
    assert.equal(labels.A2, '12');
    // Los demás: «ANA3», «ANA4»… comparten inicial y se quedan en el id
    assert.equal(labels.A3, 'A3');
    assert.equal(new Set(Object.values(labels)).size, 12);
    // Con ids explícitos se etiqueta sólo a esos
    assert.deepEqual(Object.keys(swipeScout.playerLabels({ pA1: 'Ana', pA3: 'Luz' }, ['A1', 'A3'])), ['A1', 'A3']);
});

test('torneo de piso: guarda la modalidad y los 6 jugadores de cada equipo en los partidos', () => {
    const tour = engine.createTournament({
        name: 'Liga', category: 'A', gender: 'X', format: TOURNAMENT_FORMAT.KNOCKOUT,
        rules: {}, teams: teamsOf(3, 6), modality: 'indoor-6'
    });
    assert.equal(tour.modality, 'indoor-6');
    assert.deepEqual(tour.config_sets, { maxSets: 5, ptsNormal: 25, ptsTiebreak: 15, modality: 'indoor-6' });

    const first = tour.matches.find((m) => m.teamA === 'E1' || m.teamB === 'E1');
    const slot = first.teamA === 'E1' ? 'teamA' : 'teamB';
    const team = engine.getSlotTeam(first, slot, 6);
    assert.equal(team.p6, 'J1-6');
    assert.equal(team.p1, 'J1-1');

    // Cambiar el equipo de un hueco borra los jugadores que ya no tiene
    engine.setMatchTeam(tour, first.id, slot, { name: 'Nuevo', p1: 'X' });
    const replaced = engine.getSlotTeam(tour.matches.find((m) => m.id === first.id), slot, 6);
    assert.equal(replaced.p1, 'X');
    assert.equal(replaced.p6, '');
});

test('torneo sin modalidad: sigue siendo de playa 2×2 como antes', () => {
    const tour = engine.createTournament({ name: 'T', category: 'A', gender: 'X', format: TOURNAMENT_FORMAT.ROUND_ROBIN, rules: {}, teams: teamsOf(3, 2) });
    assert.equal('modality' in tour, false);
    assert.deepEqual(tour.config_sets, { maxSets: 3, ptsNormal: 21, ptsTiebreak: 15 });
    assert.deepEqual(engine.getSlotTeam(tour.matches[0], 'teamA'), { name: 'E1', p1: 'J1-1', p2: 'J1-2' });
});

test('premios con equipos de 4: inscripción por jugador, pagos p1…p4 e importe por jugador', () => {
    const tour = engine.createTournament({
        name: 'T', category: 'A', gender: 'X', format: TOURNAMENT_FORMAT.ROUND_ROBIN,
        rules: { maxSets: 1 }, teams: teamsOf(3, 4), modality: 'beach-4'
    });
    prize.enablePrize(tour, { feePerPlayer: 1000, poolPercent: 100, distribution: [100] }, { E1: { p1: true, p2: true, p3: true, p4: true } });
    assert.deepEqual(Object.keys(tour.prize.entries[0].paid), ['p1', 'p2', 'p3', 'p4']);
    assert.equal(tour.prize.entries[0].p4, 'J1-4', 'los jugadores se leen de los partidos');
    assert.equal(prize.setPayment(tour, 'E2', 'p4', true), true);
    assert.equal(prize.setPayment(tour, 'E2', 'p5', true), false, 'no hay jugador 5 en 4×4');

    const summary = prize.summarize(tour);
    assert.equal(summary.teamSize, 4);
    assert.equal(summary.totalPlayers, 12);
    assert.equal(summary.expected, 12000);
    assert.equal(summary.collected, 5000);
    assert.equal(summary.paidTeams, 1);
    assert.equal(summary.partialTeams, 1);
    assert.equal(summary.feePerTeam, 4000);
    assert.equal(summary.awards[0].perPlayer, summary.awards[0].amount / 4);
    assert.deepEqual(prize.project(2, { feePerPlayer: 1000, poolPercent: 100, distribution: [100] }, 6).total, 12000);
});

test('Queen & King con equipos de 3 conserva a todos los jugadores', () => {
    const state = VP.kotcEngine.createState(teamsOf(3, 3));
    assert.equal(state.teams[0].p3, 'J1-3');
    const tour = { modality: 'beach-3', kotc: state, teams: [], matches: [] };
    assert.deepEqual(prize.readTeams(tour)[0], { name: 'E1', p1: 'J1-1', p2: 'J1-2', p3: 'J1-3' });
});

test('nombres al azar: mismo género que el primer compañero reconocible', () => {
    const rng = () => 0.99; // Sin compañeros, 0.99 elegiría «M»
    const name = VP.randomNames.randomPlayerName({ rng, teammates: ['', 'Zzz', 'Lucía Pérez'] });
    assert.equal(VP.randomNames.genderOf(name), 'F');
});

test('pizarra de piso: 13 × 22 m, línea de ataque a 3 m y 12 fichas + balón dentro', () => {
    const geo = VP.board.getGeometry('indoor-6');
    assert.deepEqual([geo.width, geo.height, geo.netY, geo.attackOffset], [130, 220, 110, 30]);
    assert.deepEqual(VP.board.getGeometry(), VP.board.BOARD);
    assert.equal(VP.board.BOARD.attackOffset, 0);

    const tokens = VP.board.defaultTokens('indoor-6');
    assert.equal(tokens.length, 13);
    tokens.forEach((t) => {
        assert.ok(t.x >= 0 && t.x <= geo.width && t.y >= 0 && t.y <= geo.height, `${t.id} dentro de la superficie`);
        if (t.team === 'A') assert.ok(t.y < geo.netY, `${t.id} en el campo de arriba`);
    });
    [3, 4, 5].forEach((size) => assert.equal(VP.board.defaultTokens(`beach-${size}`).length, size * 2 + 1));

    const board = VP.board.sanitizeBoard({ strokes: [{ tool: 'pen', color: 'a', points: [[125, 215]] }], tokens: [{ id: 'B6', x: 999, y: 10 }] }, 'indoor-6');
    assert.deepEqual(board.strokes[0].points[0], [125, 215], 'en piso cabe más que en playa');
    assert.deepEqual(board.tokens.find((t) => t.id === 'B6'), { id: 'B6', team: 'B', x: 130, y: 10 });
});

test('IA: el resumen de un partido de piso trae la modalidad y a los 12 jugadores', () => {
    const config = configOf('indoor-6');
    const match = {
        config,
        sets: [{ scoreA: 1, scoreB: 0, timeoutsA: 0, timeoutsB: 0 }],
        points: [{ equipo: 'A', jugadorId: 'A6', tipoAccion: 'punto', actionDetail: 'Ataque', setNumber: 1, coordenadas: { x: 50, y: 70 } }]
    };
    const digest = VP.aiCoach.buildMatchDigest(match);
    assert.deepEqual(digest.partido.modalidad, { superficie: 'piso', jugadoresPorEquipo: 6 });
    assert.equal('modality' in digest.partido.reglas, false);
    assert.equal(digest.partido.reglas.ptsNormal, 25);
    assert.equal(digest.jugadores.length, 12);
    assert.equal(digest.jugadores.find((p) => p.id === 'A6').puntos, 1);
});

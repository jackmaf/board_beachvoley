/**
 * Tests del motor de torneos (js/core/tournament-engine.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { tournamentEngine: engine, constants } = require('./load-core');

const { SLOT, MATCH_STATUS, TOURNAMENT_FORMAT } = constants;
const teams = (n) => Array.from({ length: n }, (_, i) => ({ name: `D${i + 1}`, p1: `J${i + 1}a`, p2: `J${i + 1}b` }));
const create = (format, n) =>
    engine.createTournament({ name: 'Test', category: 'A', gender: 'X', format, rules: { maxSets: 3 }, teams: teams(n) });

test('Round Robin genera n·(n-1)/2 partidos con los jugadores asignados', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 4);
    assert.equal(t.matches.length, 6);
    assert.equal(t.matches[0].teamA_p1, 'J1a');
});

test('orden de cabezas de serie estándar', () => {
    assert.deepEqual(engine.bracketSeedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
});

test('eliminación con 5 duplas: 7 partidos, sin BYE vs BYE y BYEs resueltos', () => {
    const t = create(TOURNAMENT_FORMAT.KNOCKOUT, 5);
    assert.equal(t.matches.length, 7);

    const firstRound = engine.getKnockoutRounds(t)[0];
    assert.ok(firstRound.every((m) => !(m.teamA === SLOT.BYE && m.teamB === SLOT.BYE)));

    // 3 partidos con BYE se resuelven solos y sus ganadores avanzan
    const walkovers = t.matches.filter((m) => m.walkover);
    assert.equal(walkovers.length, 3);
    const semis = engine.getKnockoutRounds(t)[1];
    const placed = semis.flatMap((m) => [m.teamA, m.teamB]).filter(engine.isRealTeam);
    assert.equal(placed.length, 3); // D1, D2 y D3 ya esperan en semifinales
});

test('registrar un resultado hace avanzar al ganador con sus jugadores', () => {
    const t = create(TOURNAMENT_FORMAT.KNOCKOUT, 4);
    const [m1, m2] = t.matches;
    assert.equal(engine.recordResult(t, m1.id, 2, 0).ok, true);
    assert.equal(engine.recordResult(t, m2.id, 1, 2).ok, true);

    const final = t.matches[2];
    assert.equal(final.teamA, m1.teamA);
    assert.equal(final.teamA_p1, m1.teamA_p1);
    assert.equal(final.teamB, m2.teamB);
    assert.equal(engine.isPlayable(final), true);

    engine.recordResult(t, final.id, 2, 1);
    assert.equal(engine.getChampion(t), m1.teamA);
});

test('no se puede cambiar el ganador si el siguiente partido ya se jugó', () => {
    const t = create(TOURNAMENT_FORMAT.KNOCKOUT, 4);
    const [m1, m2, final] = t.matches;
    engine.recordResult(t, m1.id, 2, 0);
    engine.recordResult(t, m2.id, 2, 0);
    engine.recordResult(t, final.id, 2, 0);
    assert.equal(engine.recordResult(t, m1.id, 0, 2).ok, false);
});

test('corregir un resultado antes de jugar la siguiente ronda reemplaza al clasificado', () => {
    const t = create(TOURNAMENT_FORMAT.KNOCKOUT, 4);
    const [m1, , final] = t.matches;
    engine.recordResult(t, m1.id, 2, 0);
    engine.recordResult(t, m1.id, 0, 2);
    assert.equal(final.teamA, m1.teamB);
});

test('un empate no es un resultado válido', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 3);
    assert.equal(engine.recordResult(t, t.matches[0].id, 1, 1).ok, false);
});

test('torneos antiguos con BYE vs BYE se reparan con resolveByes', () => {
    // Forma de los datos de la versión anterior: sin `round` ni `winner`
    const legacy = {
        format: TOURNAMENT_FORMAT.KNOCKOUT,
        matches: [
            { id: 'a', teamA: 'D1', teamB: 'D2', status: 'programado', score: '0 - 0', nextMatchId: 'e', nextMatchSlot: 'teamA' },
            { id: 'b', teamA: 'D3', teamB: 'D4', status: 'programado', score: '0 - 0', nextMatchId: 'e', nextMatchSlot: 'teamB' },
            { id: 'c', teamA: 'D5', teamB: 'BYE', status: 'programado', score: '0 - 0', nextMatchId: 'f', nextMatchSlot: 'teamA' },
            { id: 'd', teamA: 'BYE', teamB: 'BYE', status: 'programado', score: '0 - 0', nextMatchId: 'f', nextMatchSlot: 'teamB' },
            { id: 'e', teamA: 'TBD', teamB: 'TBD', status: 'programado', score: '0 - 0', nextMatchId: 'g', nextMatchSlot: 'teamA' },
            { id: 'f', teamA: 'TBD', teamB: 'TBD', status: 'programado', score: '0 - 0', nextMatchId: 'g', nextMatchSlot: 'teamB' },
            { id: 'g', teamA: 'TBD', teamB: 'TBD', status: 'programado', score: '0 - 0', nextMatchId: null, nextMatchSlot: null }
        ]
    };
    assert.equal(engine.resolveByes(legacy), true);
    assert.equal(engine.findMatch(legacy, 'g').teamB, 'D5'); // D5 pasa directo a la final
    assert.equal(engine.getKnockoutRounds(legacy).map((r) => r.length).join(','), '4,2,1');
});

test('el ganador se calcula numéricamente (antes "10" < "9" como texto)', () => {
    assert.equal(engine.getWinnerSlot({ status: MATCH_STATUS.FINISHED, score: '10 - 9', teamA: 'X', teamB: 'Y' }), 'teamA');
});

test('clasificación Round Robin: 2 pts por victoria, 1 por derrota y desempate por sets', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 3);
    const [ab, ac, bc] = t.matches; // D1-D2, D1-D3, D2-D3
    engine.recordResult(t, ab.id, 2, 0); // gana D1
    engine.recordResult(t, ac.id, 1, 2); // gana D3
    engine.recordResult(t, bc.id, 2, 0); // gana D2

    const table = engine.computeStandings(t);
    // Triple empate a 3 pts (1V + 1D) → decide la diferencia de sets: D1 +1, D2 0, D3 -1
    assert.deepEqual(table.map((r) => r.team), ['D1', 'D2', 'D3']);
    assert.ok(table.every((r) => r.points === 3));
    assert.equal(engine.getChampion(t), 'D1');
});

test('rotar cruces: cambia los emparejamientos en eliminación directa sin perder jugadores ni pagos y se bloquea tras jugar', () => {
    const t = create(TOURNAMENT_FORMAT.KNOCKOUT, 4);
    assert.equal(engine.canReshuffle(t), true);
    const originalTeams = [...t.teams];
    const firstRoundPairs = () =>
        engine.getKnockoutRounds(t)[0].map((m) => [m.teamA, m.teamB].sort().join(' vs ')).sort();
    const before = firstRoundPairs();

    // RNG determinista que varía el orden
    let seed = 1;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const res = engine.reshuffleMatches(t, rng);
    assert.equal(res.ok, true);
    assert.notDeepEqual(firstRoundPairs(), before, 'los cruces de primera ronda deben cambiar');
    assert.deepEqual(t.teams, originalTeams, 'conserva el orden de inscripción de las duplas');

    // Todos los jugadores siguen presentes tras rotar
    const p1s = engine.getKnockoutRounds(t)[0].flatMap((m) => [m.teamA_p1, m.teamB_p1]).sort();
    assert.deepEqual(p1s, ['J1a', 'J2a', 'J3a', 'J4a']);

    // Al jugar un partido ya no se puede rotar
    engine.recordResult(t, t.matches[0].id, 2, 0);
    assert.equal(engine.canReshuffle(t), false);
    assert.equal(engine.reshuffleMatches(t).code, 'cannotReshuffle');
});

test('rotar cruces: en Round Robin cambia el orden de partidos y con 2 duplas no aplica', () => {
    const small = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 2);
    assert.equal(engine.canReshuffle(small), false);

    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 4);
    const before = t.matches.map((m) => `${m.teamA} vs ${m.teamB}`);
    let seed = 42;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    assert.equal(engine.reshuffleMatches(t, rng).ok, true);
    assert.equal(t.matches.length, 6);
    assert.notDeepEqual(t.matches.map((m) => `${m.teamA} vs ${m.teamB}`), before);
});

test('reordenar partidos: mueve el partido 4 al puesto 1 sin romper el cuadro de eliminación', () => {
    const rr = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 4); // 6 partidos
    const fourthId = rr.matches[3].id;
    assert.equal(engine.reorderMatch(rr, 3, 0), true);
    assert.equal(rr.matches[0].id, fourthId);
    assert.equal(engine.reorderMatch(rr, 0, 0), false);
    assert.equal(engine.reorderMatch(rr, -1, 2), false);

    // En eliminación directa, mover el 4.º partido al 1.º mantiene el árbol del cuadro intacto
    const ko = create(TOURNAMENT_FORMAT.KNOCKOUT, 8);
    const roundsBefore = engine.getKnockoutRounds(ko).map((r) => r.map((m) => m.id));
    const q4 = ko.matches[3];
    assert.equal(engine.reorderMatch(ko, 3, 0), true);
    assert.equal(ko.matches[0].id, q4.id, 'en la lista de juego ahora es el Partido 1');

    const roundsAfter = engine.getKnockoutRounds(ko).map((r) => r.map((m) => m.id));
    assert.deepEqual(roundsAfter, roundsBefore, 'el cuadro visual sigue alineado con sus enlaces');

    // Ganar el partido movido avanza al hueco correcto de semifinal
    assert.equal(engine.recordResult(ko, q4.id, 2, 0).ok, true);
    const nextMatch = engine.findMatch(ko, q4.nextMatchId);
    assert.equal(nextMatch[q4.nextMatchSlot], q4.teamA);
});

test('Grupos + Eliminación: planGroups reparte siempre en grupos equilibrados de 3 o 4 duplas', () => {
    assert.deepEqual(engine.planGroups(6, 3), [3, 3]);
    assert.deepEqual(engine.planGroups(7, 3), [4, 3]);
    assert.deepEqual(engine.planGroups(8, 4), [4, 4]);
    assert.deepEqual(engine.planGroups(9, 3), [3, 3, 3]);
    assert.deepEqual(engine.planGroups(9, 4), [3, 3, 3]);
    assert.deepEqual(engine.planGroups(10, 3), [4, 3, 3]);
    assert.deepEqual(engine.planGroups(12, 3), [3, 3, 3, 3]);
    assert.deepEqual(engine.planGroups(12, 4), [4, 4, 4]);
    assert.deepEqual(engine.planGroups(16, 4), [4, 4, 4, 4]);
});

test('Grupos + Eliminación (6 duplas, 2 grupos de 3, pasan 2): cruces 1.º A vs 2.º B, avance automático y campeón', () => {
    const t = engine.createTournament({
        name: 'Playa 2x2',
        category: 'A',
        gender: 'X',
        format: TOURNAMENT_FORMAT.GROUPS_KNOCKOUT,
        rules: { maxSets: 3 },
        groupSettings: { groupSize: 3, advancePerGroup: 2 },
        teams: teams(6)
    });
    assert.equal(t.groups.length, 2);
    assert.deepEqual(t.groups[0].teams, ['D1', 'D2', 'D3']);
    assert.deepEqual(t.groups[1].teams, ['D4', 'D5', 'D6']);

    const groupMatches = t.matches.filter((m) => m.stage === 'group');
    const koRounds = engine.getKnockoutRounds(t);
    assert.equal(groupMatches.length, 6, '3 partidos por grupo × 2 grupos');
    assert.equal(koRounds.length, 2, 'Semifinales + Final');
    assert.equal(koRounds[0].length, 2);

    // Verificar cruces cruzados: 1.º A vs 2.º B y 1.º B vs 2.º A
    const [semi1, semi2] = koRounds[0];
    assert.deepEqual(semi1.sourceA, { group: 'A', rank: 1 });
    assert.deepEqual(semi1.sourceB, { group: 'B', rank: 2 });
    assert.deepEqual(semi2.sourceA, { group: 'B', rank: 1 });
    assert.deepEqual(semi2.sourceB, { group: 'A', rank: 2 });

    // Jugar todos los partidos del Grupo A (gana siempre el primero: D1 > D2 > D3)
    groupMatches.filter((m) => m.group === 'A').forEach((m) => {
        assert.equal(engine.recordResult(t, m.id, 2, 0).ok, true);
    });
    assert.equal(semi1.teamA, 'D1', '1.º A pasa automáticamente a Semi 1');
    assert.equal(semi1.teamA_p1, 'J1a', 'conserva sus jugadores');
    assert.equal(semi2.teamB, 'D2', '2.º A pasa automáticamente a Semi 2');
    assert.equal(semi1.teamB, SLOT.TBD, 'Grupo B aún no termina');

    // Jugar Grupo B (D4 > D5 > D6)
    groupMatches.filter((m) => m.group === 'B').forEach((m) => {
        assert.equal(engine.recordResult(t, m.id, 2, 0).ok, true);
    });
    assert.equal(semi1.teamB, 'D5');
    assert.equal(semi2.teamA, 'D4');

    // Jugar Semis y Final
    assert.equal(engine.recordResult(t, semi1.id, 2, 0).ok, true); // gana D1
    assert.equal(engine.recordResult(t, semi2.id, 2, 1).ok, true); // gana D4
    const final = koRounds[1][0];
    assert.equal(final.teamA, 'D1');
    assert.equal(final.teamB, 'D4');

    // No se puede alterar un resultado del Grupo A que cambiaría a D1 si Semi 1 ya se jugó
    const a1 = groupMatches.find((m) => m.group === 'A' && m.teamA === 'D1' && m.teamB === 'D2');
    assert.equal(engine.recordResult(t, a1.id, 0, 2).code, 'nextMatchPlayed');

    assert.equal(engine.recordResult(t, final.id, 2, 0).ok, true);
    assert.equal(engine.getChampion(t), 'D1');
});

test('Grupos + Eliminación (9 duplas, 3 grupos de 3, pasan 2): BYEs se resuelven al cerrar el grupo y rotar grupos funciona', () => {
    const t = engine.createTournament({
        name: 'Playa 9',
        category: 'A',
        gender: 'M',
        format: TOURNAMENT_FORMAT.GROUPS_KNOCKOUT,
        rules: { maxSets: 1 },
        groupSettings: { groupSize: 3, advancePerGroup: 2 },
        teams: teams(9)
    });
    assert.equal(t.groups.length, 3);
    assert.equal(engine.canReshuffle(t), true);
    const groupsBefore = t.groups.map((g) => [...g.teams].sort().join(',')).sort();
    let seed = 7;
    const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    assert.equal(engine.reshuffleMatches(t, rng).ok, true);
    assert.notDeepEqual(t.groups.map((g) => [...g.teams].sort().join(',')).sort(), groupsBefore);

    // Cerrar todos los grupos: los BYE de Cuartos deben avanzar solos a Semifinales
    t.matches.filter((m) => m.stage === 'group').forEach((m) => engine.recordResult(t, m.id, 1, 0));
    const [quarters, semis] = engine.getKnockoutRounds(t);
    assert.equal(quarters.length, 4);
    assert.equal(quarters.filter((m) => m.walkover).length, 2, '6 clasificados → 2 pases por BYE');
    assert.equal(semis.flatMap((m) => [m.teamA, m.teamB]).filter(engine.isRealTeam).length, 2);
});

test('Grupos + Eliminación: mover y reordenar duplas entre grupos regenera partidos y protege el mínimo de 2', () => {
    const t = engine.createTournament({
        name: 'Playa 6',
        category: 'A',
        gender: 'X',
        format: TOURNAMENT_FORMAT.GROUPS_KNOCKOUT,
        rules: { maxSets: 1 },
        groupSettings: { groupSize: 3, advancePerGroup: 2 },
        teams: teams(6)
    });
    // Reordenar dentro del mismo grupo A: D3 pasa al puesto 0
    let res = engine.moveTeamInGroups(t, 'A', 'D3', 'A', 0);
    assert.equal(res.ok, true);
    assert.equal(res.swapped, false);
    assert.deepEqual(t.groups[0].teams, ['D3', 'D1', 'D2']);

    // Mover D3 del Grupo A (3 duplas) al Grupo B (3 duplas) → A queda con 2, B con 4
    res = engine.moveTeamInGroups(t, 'A', 'D3', 'B', 1);
    assert.equal(res.ok, true);
    assert.equal(res.swapped, false);
    assert.deepEqual(t.groups[0].teams, ['D1', 'D2']);
    assert.deepEqual(t.groups[1].teams, ['D4', 'D3', 'D5', 'D6']);
    assert.equal(t.matches.filter((m) => m.stage === 'group' && m.group === 'A').length, 1);
    assert.equal(t.matches.filter((m) => m.stage === 'group' && m.group === 'B').length, 6);
    // Conserva los jugadores tras mover de grupo
    const bMatchWithD3 = t.matches.find((m) => m.stage === 'group' && m.group === 'B' && (m.teamA === 'D3' || m.teamB === 'D3'));
    assert.equal(bMatchWithD3[bMatchWithD3.teamA === 'D3' ? 'teamA_p1' : 'teamB_p1'], 'J3a');

    // Si Grupo A sólo tiene 2 duplas e intentamos sacar D1 a Grupo B, intercambia con el destino
    res = engine.moveTeamInGroups(t, 'A', 'D1', 'B', 0);
    assert.equal(res.ok, true);
    assert.equal(res.swapped, true);
    assert.equal(res.swappedWith, 'D4');
    assert.deepEqual(t.groups[0].teams, ['D4', 'D2']);
    assert.deepEqual(t.groups[1].teams, ['D1', 'D3', 'D5', 'D6']);

    // Al jugar un partido ya no se pueden modificar los grupos
    engine.recordResult(t, t.matches[0].id, 1, 0);
    assert.equal(engine.moveTeamInGroups(t, 'B', 'D6', 'A', 0).code, 'cannotReshuffle');
});

test('cociente de sets (CS) y cociente de puntos (CP): desempatan correctamente en grupos y Round Robin', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 3);
    const [ab, ac, bc] = t.matches; // D1-D2, D1-D3, D2-D3
    // Triple empate en puntos (3 pts) Y en sets (3-2? no: todos 2-1 → cada uno gana 2-1 y pierde 1-2 → sets 3-3, CS=1.00)
    engine.recordResult(t, ab.id, 2, 1, [{ a: 21, b: 10 }, { a: 18, b: 21 }, { a: 15, b: 10 }]); // D1 +13 pts
    engine.recordResult(t, ac.id, 1, 2, [{ a: 21, b: 19 }, { a: 19, b: 21 }, { a: 13, b: 15 }]); // D3 +2 pts
    engine.recordResult(t, bc.id, 2, 1, [{ a: 21, b: 19 }, { a: 19, b: 21 }, { a: 15, b: 13 }]); // D2 +2 pts

    const table = engine.computeStandings(t);
    assert.equal(table[0].team, 'D1', 'D1 desempata por mejor cociente de puntos (CP)');
    assert.equal(table[0].setRatio, 1);
    assert.ok(table[0].pointRatio > table[1].pointRatio);
});

test('Grupos + Eliminación: ranking general (1.º a N.º) y cuadro de repechaje automático', () => {
    const t = engine.createTournament({
        name: 'Playa 8',
        category: 'A',
        gender: 'X',
        format: TOURNAMENT_FORMAT.GROUPS_KNOCKOUT,
        rules: { maxSets: 1 },
        groupSettings: { groupSize: 4, advancePerGroup: 2, repechage: true },
        teams: teams(8)
    });
    assert.equal(engine.hasRepechage(t), true);
    const mainRounds = engine.getKnockoutRounds(t, 'main');
    const repRounds = engine.getKnockoutRounds(t, 'repechage');
    assert.equal(mainRounds.length, 2, 'Cuadro principal: Semis + Final');
    assert.equal(repRounds.length, 2, 'Repechaje: Semis + Final para 3.º y 4.º de ambos grupos');

    // Jugar todos los partidos de grupos con puntos de set
    t.matches
        .filter((m) => m.stage === 'group')
        .forEach((m) => engine.recordResult(t, m.id, 1, 0, [{ a: 21, b: 15 }]));

    const overall = engine.computeOverallGroupRanking(t);
    assert.equal(overall.length, 8, 'rankea todas las posiciones de 1.º a 8.º');
    assert.equal(overall[0].overallRank, 1);
    assert.equal(overall[7].overallRank, 8);
    assert.equal(overall.filter((r) => r.bracket === 'main').length, 4);
    assert.equal(overall.filter((r) => r.bracket === 'repechage').length, 4);

    // Repechaje se llena automáticamente con 3.º A vs 4.º B y 3.º B vs 4.º A
    const [repSemis, [repFinal]] = engine.getKnockoutRounds(t, 'repechage');
    assert.ok(engine.isPlayable(repSemis[0]));
    assert.ok(engine.isPlayable(repSemis[1]));
    engine.recordResult(t, repSemis[0].id, 1, 0);
    engine.recordResult(t, repSemis[1].id, 1, 0);
    engine.recordResult(t, repFinal.id, 1, 0);
    assert.equal(engine.getRepechageChampion(t), repFinal.teamA);
});

test('agregar nueva dupla a torneos ya empezados conserva resultados e IDs intactos', () => {
    // 1) Round Robin empezado
    const rr = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 3);
    const firstId = rr.matches[0].id;
    engine.recordResult(rr, firstId, 2, 0, [{ a: 21, b: 12 }, { a: 21, b: 14 }]);
    const resRR = engine.addTeamToTournament(rr, { name: 'D4', p1: 'J4a', p2: 'J4b' });
    assert.equal(resRR.ok, true);
    assert.equal(resRR.addedMatches, 3);
    assert.equal(rr.matches.length, 6);
    assert.equal(engine.findMatch(rr, firstId).status, MATCH_STATUS.FINISHED, 'partido jugado intacto');
    assert.equal(engine.addTeamToTournament(rr, { name: 'd4' }).code, 'teamExists');

    // 2) Grupos + Eliminación empezado: agregar dupla a Grupo B
    const gk = engine.createTournament({
        name: 'GK',
        category: 'A',
        gender: 'X',
        format: TOURNAMENT_FORMAT.GROUPS_KNOCKOUT,
        rules: { maxSets: 1 },
        groupSettings: { groupSize: 3, advancePerGroup: 2, repechage: true },
        teams: teams(6)
    });
    const playedA = gk.matches.find((m) => m.stage === 'group' && m.group === 'A');
    engine.recordResult(gk, playedA.id, 1, 0, [{ a: 21, b: 10 }]);
    const resGK = engine.addTeamToTournament(gk, { name: 'D7', p1: 'J7a', p2: 'J7b' }, { groupId: 'B' });
    assert.equal(resGK.ok, true);
    assert.equal(resGK.groupId, 'B');
    assert.equal(resGK.addedMatches, 3);
    assert.equal(gk.groups[1].teams.length, 4);
    assert.equal(engine.findMatch(gk, playedA.id).score, '1 - 0', 'Grupo A jugado intacto');

    // 3) Eliminación directa llena (4 duplas, 1 semifinal ya jugada): inserta ronda previa en la otra rama
    const ko = create(TOURNAMENT_FORMAT.KNOCKOUT, 4);
    const [semi1, semi2] = engine.getKnockoutRounds(ko)[0];
    engine.recordResult(ko, semi1.id, 2, 0);
    const targets = engine.getAddTeamTargets(ko);
    assert.ok(targets.some((x) => x.kind === 'playin' && x.matchId === semi2.id));
    const resKO = engine.addTeamToTournament(ko, { name: 'D5', p1: 'J5a', p2: 'J5b' }, { matchId: semi2.id, slot: 'teamB' });
    assert.equal(resKO.ok, true);
    assert.equal(resKO.addedMatches, 1);
    assert.equal(engine.findMatch(ko, semi1.id).status, MATCH_STATUS.FINISHED, 'semi1 jugada intacta');
    assert.equal(engine.getKnockoutRounds(ko).length, 3, 'Ronda previa + Semis + Final');
});

test('retirar dupla de torneos en curso actualiza partidos, llaves y grupos conservando los demás', () => {
    // 1) Round Robin: elimina sus partidos, conserva los del resto y respeta el mínimo de 2 duplas
    const rr = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 4);
    const keepMatch = rr.matches.find((m) => m.teamA !== 'D4' && m.teamB !== 'D4');
    engine.recordResult(rr, keepMatch.id, 2, 0);
    const resRR = engine.removeTeamFromTournament(rr, 'D4');
    assert.equal(resRR.ok, true);
    assert.equal(resRR.removedMatches, 3);
    assert.equal(rr.teams.length, 3);
    assert.equal(rr.matches.length, 3);
    assert.equal(engine.findMatch(rr, keepMatch.id).status, MATCH_STATUS.FINISHED, 'partido de otras duplas intacto');
    assert.equal(engine.removeTeamFromTournament(rr, 'D3').ok, true);
    assert.equal(engine.removeTeamFromTournament(rr, 'D2').code, 'cannotRemoveTeam', 'no baja de 2 duplas');

    // 2) Grupos + Eliminación: retirar de Grupo A conserva partidos de Grupo B y actualiza repechaje/llaves
    const gk = engine.createTournament({
        name: 'GK',
        category: 'A',
        gender: 'X',
        format: TOURNAMENT_FORMAT.GROUPS_KNOCKOUT,
        rules: { maxSets: 1 },
        groupSettings: { groupSize: 3, advancePerGroup: 2, repechage: true },
        teams: teams(6)
    });
    const playedB = gk.matches.find((m) => m.stage === 'group' && m.group === 'B');
    engine.recordResult(gk, playedB.id, 1, 0, [{ a: 21, b: 14 }]);
    const teamA3 = gk.groups[0].teams[2];
    const resGK = engine.removeTeamFromTournament(gk, teamA3);
    assert.equal(resGK.ok, true);
    assert.equal(resGK.removedMatches, 2);
    assert.equal(gk.groups[0].teams.length, 2);
    assert.equal(engine.findMatch(gk, playedB.id).status, MATCH_STATUS.FINISHED, 'Grupo B intacto');
    // Si retiramos otra del Grupo A (queda 1 dupla), el grupo se completa y su 2.º puesto en llaves pasa a BYE
    const teamA2 = gk.groups[0].teams[1];
    assert.equal(engine.removeTeamFromTournament(gk, teamA2).ok, true);
    assert.equal(gk.groups[0].teams.length, 1);
    const groupAStanding = engine.computeGroupStandings(gk).find((g) => g.id === 'A');
    assert.equal(groupAStanding.complete, true, 'grupo con 1 sola dupla queda completo');
    // No se puede vaciar un grupo (mínimo 1 dupla)
    assert.equal(engine.removeTeamFromTournament(gk, gk.groups[0].teams[0]).code, 'cannotRemoveTeam');

    // 3) Eliminación directa: hueco pendiente pasa a BYE (W.O. al rival) y partidos ya jugados no se pierden
    const ko = create(TOURNAMENT_FORMAT.KNOCKOUT, 4);
    const [semi1, semi2] = engine.getKnockoutRounds(ko)[0];
    const [final] = engine.getKnockoutRounds(ko)[1];
    engine.recordResult(ko, semi1.id, 2, 0);
    const withdrawn = semi2.teamB;
    const opponent = semi2.teamA;
    const resKO = engine.removeTeamFromTournament(ko, withdrawn);
    assert.equal(resKO.ok, true);
    assert.equal(engine.findMatch(ko, semi1.id).status, MATCH_STATUS.FINISHED, 'semi1 jugada intacta');
    assert.equal(semi2.walkover, true, 'semi2 se resuelve por pase directo (BYE)');
    assert.equal(final.teamB, opponent, 'rival avanza automáticamente a la final');
});

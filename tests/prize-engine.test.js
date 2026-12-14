/**
 * Tests del motor de premios (js/core/prize-engine.js).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { prizeEngine: prize, tournamentEngine: engine, constants, utils } = require('./load-core');

const { TOURNAMENT_FORMAT } = constants;
const teams = (n) => Array.from({ length: n }, (_, i) => ({ name: `D${i + 1}`, p1: `J${i + 1}a`, p2: `J${i + 1}b` }));
const create = (format, n) =>
    engine.createTournament({ name: 'Test', category: 'A', gender: 'X', format, rules: { maxSets: 1 }, teams: teams(n) });
const settings = (overrides = {}) => ({ feePerPlayer: 5000, poolPercent: 100, distribution: [60, 30, 10], ...overrides });

/** Marca como pagados los dos jugadores de las primeras `n` duplas. */
const payTeams = (t, n) => t.prize.entries.slice(0, n).forEach((e) => {
    prize.setPayment(t, e.name, 'p1', true);
    prize.setPayment(t, e.name, 'p2', true);
});

/** Juega un partido: gana el hueco indicado 1-0. */
const play = (t, match, winner = 'teamA') =>
    engine.recordResult(t, match.id, winner === 'teamA' ? 1 : 0, winner === 'teamA' ? 0 : 1);

test('valida inscripción, porcentaje para la bolsa y que el reparto sume 100', () => {
    assert.equal(prize.validateSettings(settings()).ok, true);
    assert.equal(prize.validateSettings(settings({ feePerPlayer: 0 })).code, 'fee');
    assert.equal(prize.validateSettings(settings({ poolPercent: 120 })).code, 'pool');
    assert.equal(prize.validateSettings(settings({ distribution: [] })).code, 'noPlaces');
    assert.equal(prize.validateSettings(settings({ distribution: [60, 30] })).code, 'sum');
    assert.equal(prize.validateSettings(settings({ distribution: [100, 0] })).code, 'placePercent');
});

test('la bolsa se calcula sobre lo PAGADO; ejemplo 10 duplas × $10.000', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 10);
    prize.enablePrize(t, settings({ poolPercent: 80 }));
    assert.equal(t.prize.entries.length, 10);
    assert.equal(t.prize.entries[0].p1, 'J1a', 'los jugadores se leen de los partidos');

    let s = prize.summarize(t);
    assert.equal(s.expected, 100000);
    assert.equal(s.collected, 0);
    assert.equal(s.pool, 0, 'sin pagos no hay bolsa');
    assert.equal(s.projectedPool, 80000);

    payTeams(t, 7);
    prize.setPayment(t, 'D8', 'p1', true); // Un solo jugador de la dupla 8
    s = prize.summarize(t);
    assert.equal(s.paidPlayers, 15);
    assert.equal(s.paidTeams, 7);
    assert.equal(s.partialTeams, 1);
    assert.equal(s.unpaidTeams, 2);
    assert.equal(s.collected, 75000);
    assert.equal(s.pending, 25000);
    assert.equal(s.pool, 60000);
    assert.equal(s.admin, 15000);
    assert.deepEqual(s.awards.map((a) => a.amount), [36000, 18000, 6000]);
    assert.equal(s.awards[0].perPlayer, 18000);
});

test('reparto exacto: no se pierde ni un peso y no se redondea a miles', () => {
    assert.deepEqual(prize.splitExact(100, [1, 1, 1]), [34, 33, 33]);
    assert.deepEqual(prize.splitExact(17500, [60, 30, 10]), [10500, 5250, 1750]);
    const parts = prize.splitExact(70001, [60, 30, 10]);
    assert.equal(parts.reduce((a, b) => a + b, 0), 70001);
});

test('eliminación directa: campeón, finalista y 3.º compartido por los semifinalistas', () => {
    const t = create(TOURNAMENT_FORMAT.KNOCKOUT, 4);
    prize.enablePrize(t, settings({ distribution: [60, 30, 10] }));
    payTeams(t, 4); // 4 duplas × $10.000 = $40.000

    const [semis, [final]] = engine.getKnockoutRounds(t);
    play(t, semis[0], 'teamA');
    play(t, semis[1], 'teamB');
    let s = prize.summarize(t);
    const third = s.awards.find((a) => a.rank === 3);
    assert.equal(third.shared, true);
    assert.equal(third.slots, 2);
    assert.equal(third.amount, 4000);
    assert.equal(third.perTeam, 2000);
    assert.equal(third.teams.length, 2);
    assert.equal(s.awards[0].decided, false, 'la final aún no se juega');

    play(t, engine.findMatch(t, final.id), 'teamB');
    s = prize.summarize(t);
    assert.deepEqual(s.awards[0].teams, [engine.findMatch(t, final.id).teamB]);
    assert.equal(s.awards[0].amount, 24000);
    assert.equal(s.awards[1].amount, 12000);
    assert.equal(s.awards.reduce((sum, a) => sum + a.amount, 0), s.pool);
});

test('eliminación directa con BYE: los pases automáticos no ocupan puesto', () => {
    const t = create(TOURNAMENT_FORMAT.KNOCKOUT, 5); // 3 BYE en primera ronda
    const groups = prize.getRankGroups(t);
    const firstRound = groups[groups.length - 1];
    assert.equal(firstRound.rank, 5);
    assert.equal(firstRound.size, 1, 'sólo un partido real en primera ronda');
});

test('Round Robin: orden provisional hasta jugar todos los partidos', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 3);
    prize.enablePrize(t, settings({ distribution: [100] }));
    assert.deepEqual(prize.summarize(t).awards[0].teams, [], 'sin partidos no hay líder');

    play(t, t.matches[0], 'teamA');
    let award = prize.summarize(t).awards[0];
    assert.equal(award.teams.length, 1);
    assert.equal(award.decided, false);

    t.matches.slice(1).forEach((m) => play(t, m, 'teamA'));
    award = prize.summarize(t).awards[0];
    assert.equal(award.decided, true);
    assert.deepEqual(award.teams, [engine.getChampion(t)]);
});

test('reconfigurar conserva los pagos; desactivar no los borra', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 3);
    prize.enablePrize(t, settings(), { D2: { p1: true, p2: false } });
    assert.equal(prize.summarize(t).paidPlayers, 1);

    prize.enablePrize(t, settings({ feePerPlayer: 8000 }));
    assert.equal(prize.summarize(t).collected, 8000);

    prize.disablePrize(t);
    assert.equal(prize.summarize(t), null);
    assert.equal(t.prize.entries[1].paid.p1, true);
});

test('torneos sin premios (o antiguos) no rompen nada', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 3);
    assert.equal(prize.isEnabled(t), false);
    assert.equal(prize.summarize(t), null);
    assert.equal(prize.syncEntries(t), false);
});

test('formatMoney: pesos colombianos sin redondear', () => {
    assert.equal(utils.formatMoney(10000, 'es-CO'), '$ 10.000');
    assert.equal(utils.formatMoney(10000, 'en-US'), '$10,000');
    assert.equal(utils.formatMoney(3500.5, 'es-CO'), '$ 3.500,5');
});

test('Queen & King of the Court: jugadores de su cola y puestos por puntos de trono', () => {
    const t = create(TOURNAMENT_FORMAT.KING_OF_COURT, 4);
    prize.enablePrize(t, settings({ distribution: [70, 30] }));
    payTeams(t, 4);
    assert.equal(t.prize.entries[0].p1, 'J1a', 'los jugadores salen de tournament.kotc.teams');
    assert.deepEqual(prize.summarize(t).awards[0].teams, [], 'sin rallies no hay líder');

    const kotc = require('./load-core').kotcEngine;
    kotc.applyRally(t.kotc, 'throne'); // D1 suma desde el trono
    let s = prize.summarize(t);
    assert.deepEqual(s.awards[0].teams, ['D1']);
    assert.equal(s.awards[0].decided, false);

    while (!t.kotc.winnerId) kotc.applyRally(t.kotc, 'throne');
    s = prize.summarize(t);
    assert.equal(s.awards[0].decided, true);
    assert.deepEqual(s.awards[0].teams, ['D1']);
    assert.equal(s.awards[0].amount, 28000);
});

test('tarifa de club opcional: valida valores y calcula esperado mixto ($7.000 club / $15.000 general)', () => {
    assert.equal(prize.validateSettings(settings({ feePerPlayer: 15000, clubFeePerPlayer: 7000 })).ok, true);
    assert.equal(prize.validateSettings(settings({ feePerPlayer: 15000, clubFeePerPlayer: 0 })).ok, true);
    assert.equal(prize.validateSettings(settings({ feePerPlayer: 15000, clubFeePerPlayer: null })).ok, true);
    assert.equal(prize.validateSettings(settings({ feePerPlayer: 15000, clubFeePerPlayer: -100 })).code, 'clubFee');
    assert.equal(prize.validateSettings(settings({ feePerPlayer: 15000, clubFeePerPlayer: NaN })).code, 'clubFee');

    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 2); // 4 jugadores
    prize.enablePrize(t, settings({ feePerPlayer: 15000, clubFeePerPlayer: 7000, poolPercent: 100 }));
    prize.setClubMember(t, 'D1', 'p1', true);
    prize.setClubMember(t, 'D2', 'p2', true);

    const s = prize.summarize(t);
    assert.equal(s.hasClubFee, true);
    assert.equal(s.clubPlayers, 2);
    assert.equal(s.expected, 7000 * 2 + 15000 * 2); // 44.000
    assert.equal(s.pending, 44000);

    const proj = prize.project(2, { feePerPlayer: 15000, clubFeePerPlayer: 7000, poolPercent: 100, distribution: [100] }, 2, 2);
    assert.equal(proj.total, 44000);
    assert.equal(proj.pool, 44000);
});

test('montos entregados: abonos parciales suman a la bolsa y pagos de más generan vuelto (no inflan la bolsa)', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 2);
    prize.enablePrize(t, settings({ feePerPlayer: 15000, clubFeePerPlayer: 7000, poolPercent: 100, distribution: [100] }));

    // D1: p1 es club ($7.000) y paga con billete de $10.000 -> vuelto $3.000; p2 es general ($15.000) y abona $10.000 -> debe $5.000
    prize.setClubMember(t, 'D1', 'p1', true);
    prize.setPaymentAmount(t, 'D1', 'p1', 10000);
    prize.setPaymentAmount(t, 'D1', 'p2', 10000);

    // D2: p1 es general ($15.000) y paga con $20.000 -> vuelto $5.000; p2 sin pagar ($15.000)
    prize.setPaymentAmount(t, 'D2', 'p1', 20000);

    let s = prize.summarize(t);
    assert.equal(s.expected, 7000 + 15000 + 15000 + 15000); // 52.000
    assert.equal(s.collected, 7000 + 10000 + 15000);        // 32.000 (los vueltos NO inflan la bolsa)
    assert.equal(s.pool, 32000);
    assert.equal(s.pending, 5000 + 15000);                  // 20.000
    assert.equal(s.changeOwed, 3000 + 5000);                // 8.000
    assert.equal(s.totalGiven, 40000);                      // 32.000 + 8.000
    assert.equal(s.paidPlayers, 2);                         // D1.p1 y D2.p1 cubrieron su tarifa
    assert.equal(s.playersWithChange, 2);
    assert.equal(s.teamsWithChange, 2);
    assert.equal(s.partialTeams, 2);
    assert.equal(s.entries[0].players.p1.change, 3000);
    assert.equal(s.entries[0].players.p2.owed, 5000);
    assert.equal(s.entries[0].players.p2.partial, true);

    // Al entregar el vuelto a D1.p1, baja changeOwed pero collected/pool no cambia
    prize.settleChange(t, 'D1', 'p1');
    s = prize.summarize(t);
    assert.equal(s.collected, 32000);
    assert.equal(s.changeOwed, 5000);
    assert.equal(s.playersWithChange, 1);
    assert.equal(s.entries[0].players.p1.change, 0);
    assert.equal(s.entries[0].players.p1.given, 7000);
});

test('cambiar a tarifa club con monto ya anotado recalcula el vuelto; tarifa club $0 queda al día', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 2);
    prize.enablePrize(
        t,
        settings({ feePerPlayer: 15000, clubFeePerPlayer: 7000, poolPercent: 100, distribution: [100] }),
        { D1: { p1: { paid: true, amount: 15000, club: false }, p2: { paid: false, amount: 0, club: true } } }
    );

    // Si descubrimos que D1.p1 era del club y ya entregó $15.000, ahora le debemos $8.000
    prize.setClubMember(t, 'D1', 'p1', true);
    let s = prize.summarize(t);
    assert.equal(s.entries[0].players.p1.fee, 7000);
    assert.equal(s.entries[0].players.p1.change, 8000);
    assert.equal(s.collected, 7000);

    // Si el club es gratis ($0), los socios quedan al día sin deber nada
    prize.enablePrize(t, settings({ feePerPlayer: 15000, clubFeePerPlayer: 0, poolPercent: 100, distribution: [100] }));
    s = prize.summarize(t);
    assert.equal(s.entries[0].players.p2.owed, 0);
    assert.equal(s.entries[0].players.p2.paid, true);
    assert.equal(s.entries[0].players.p1.change, 15000);
    prize.settleChange(t, 'D1', 'p1');
    s = prize.summarize(t);
    assert.equal(s.entries[0].players.p1.change, 0);
    assert.equal(s.entries[0].players.p1.paid, true);
});

test('Grupos + Eliminación directa: los premios se reparten según las llaves finales', () => {
    const t = engine.createTournament({
        name: 'Grupos Premios',
        category: 'A',
        gender: 'X',
        format: TOURNAMENT_FORMAT.GROUPS_KNOCKOUT,
        rules: { maxSets: 1 },
        groupSettings: { groupSize: 3, advancePerGroup: 2 },
        teams: teams(6)
    });
    prize.enablePrize(t, settings({ feePerPlayer: 10000, poolPercent: 100, distribution: [60, 30, 10] }));
    payTeams(t, 6); // 12 jugadores × $10.000 = $120.000

    // Jugar fase de grupos y luego semis + final
    t.matches.filter((m) => m.stage === 'group').forEach((m) => play(t, m, 'teamA'));
    const [semis, [final]] = engine.getKnockoutRounds(t);
    play(t, semis[0], 'teamA');
    play(t, semis[1], 'teamA');
    play(t, final, 'teamA');

    const s = prize.summarize(t);
    assert.equal(s.pool, 120000);
    assert.deepEqual(s.awards[0].teams, [final.teamA]);
    assert.equal(s.awards[0].amount, 72000);
    assert.equal(s.awards[1].amount, 36000);
    assert.equal(s.awards[2].shared, true);
    assert.equal(s.awards[2].amount, 12000);
});

test('métodos de pago (efectivo vs transferencia), limpiar varios y deshacer con snapshot', () => {
    const t = create(TOURNAMENT_FORMAT.ROUND_ROBIN, 2);
    prize.enablePrize(
        t,
        settings({ feePerPlayer: 15000, clubFeePerPlayer: 7000, poolPercent: 100, distribution: [100] }),
        {
            D1: { p1: { paid: true, club: true, method: 'transfer' }, p2: { amount: 20000, method: 'cash' } },
            D2: { p1: { paid: true, method: 'transfer' }, p2: { paid: false } }
        }
    );

    let s = prize.summarize(t);
    assert.equal(s.collectedCash, 15000);
    assert.equal(s.givenCash, 20000);
    assert.equal(s.cashPlayers, 1);
    assert.equal(s.collectedTransfer, 7000 + 15000);
    assert.equal(s.transferPlayers, 2);
    assert.equal(s.entries[0].players.p1.method, 'transfer');
    assert.equal(s.entries[0].players.p2.method, 'cash');

    // Cambiar método de D2.p1 a efectivo
    prize.setPaymentMethod(t, 'D2', 'p1', 'cash');
    s = prize.summarize(t);
    assert.equal(s.collectedCash, 30000);
    assert.equal(s.collectedTransfer, 7000);

    // Guardar instantánea antes de limpiar varios pagos por error y restaurar (Deshacer)
    const snap = prize.snapshotPayments(t);
    const cleared = prize.clearPayments(t, [
        { teamName: 'D1', playerKey: 'p2' },
        { teamName: 'D2', playerKey: 'p1' }
    ]);
    assert.equal(cleared, 2);
    s = prize.summarize(t);
    assert.equal(s.collected, 7000);
    assert.equal(s.entries[0].players.p1.club, true, 'conserva la marca de club');

    prize.restorePayments(t, snap);
    s = prize.summarize(t);
    assert.equal(s.collected, 37000);
    assert.equal(s.changeOwed, 5000);

    // Limpiar todos los pagos
    assert.equal(prize.clearPayments(t, null), 3);
    assert.equal(prize.summarize(t).collected, 0);
});

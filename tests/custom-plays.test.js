/**
 * Tests de js/core/custom-plays.js: jugadas propias de la Pizarra (pasos → jugada animada).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { board, plays, customPlays } = require('./load-core');

const geo = board.getGeometry('beach-2');
const tokens = board.defaultTokens('beach-2');

/** Saque de B1, recepción de A1, colocación de A2, remate de A1 y bote en el campo de B. */
function sideOutPlay() {
    let play = customPlays.createPlay({ id: 'p1', modality: 'beach-2', tokens, geometry: geo, now: 1 });
    const move = (index, players, ball, extra = {}) => {
        play = customPlays.addStep(play, index - 1);
        const step = play.steps[index];
        play = customPlays.updateStep(play, index, { players: { ...step.players, ...players }, ball, ...extra });
    };
    // El balón empieza en la mano de B1 (detrás de su fondo)
    const b1 = play.steps[0].players.B1;
    play = customPlays.updateStep(play, 0, { ball: [b1[0] + 0.3, b1[1]], text: 'Saca B1' });
    move(1, { A1: [5.8, 3] }, [5.8, 3.3], { text: 'Recibe A1' });
    move(2, { A2: [4.2, 6.4] }, [4.2, 6.7]);
    move(3, { A1: [5.8, 7], A2: [3.8, 6] }, [5.8, 7.3]);
    move(4, { B1: [2, 13], B2: [5, 9] }, [1, 15]);
    return play;
}

test('customPlays: una jugada nueva empieza con las fichas de la pizarra', () => {
    const play = customPlays.createPlay({ id: 'x', modality: 'beach-2', tokens, geometry: geo, now: 5 });
    assert.equal(play.steps.length, 1);
    assert.deepEqual(Object.keys(play.steps[0].players).sort(), ['A1', 'A2', 'B1', 'B2']);
    const ballToken = tokens.find((token) => token.id === 'ball');
    assert.deepEqual(customPlays.toBoard(play.steps[0].ball, geo), { x: ballToken.x, y: ballToken.y });
    assert.equal(play.createdAt, 5);
});

test('customPlays: el gesto sale solo del orden de toques y el último paso sin toque es el bote', () => {
    const resolved = customPlays.resolveSteps(sideOutPlay());
    assert.deepEqual(resolved.map((step) => step.by), ['B1', 'A1', 'A2', 'A1', null]);
    assert.deepEqual(resolved.map((step) => step.skill), ['Saque', 'Antebrazos', 'Dedos', 'Ataque', null]);
    assert.equal(resolved[4].landing, true);
});

test('customPlays: se puede elegir quién toca, con qué gesto, o que nadie toque', () => {
    let play = sideOutPlay();
    play = customPlays.updateStep(play, 3, { skill: 'Toque' });
    play = customPlays.updateStep(play, 2, { by: 'none' });
    const resolved = customPlays.resolveSteps(play);
    assert.equal(resolved[2].by, null);
    assert.equal(resolved[3].skill, 'Toque');
    // Un balón junto a la red justo después de un toque rival es un bloqueo
    const block = customPlays.updateStep(play, 4, { players: { ...play.steps[4].players, B2: [5.8, 8.4] }, ball: [5.8, 8.1] });
    assert.equal(customPlays.resolveSteps(block)[4].skill, 'Bloqueo');
});

test('customPlays.toPlay: tiempos, recorridos, balón y explicación de cada paso', () => {
    const play = customPlays.toPlay(sideOutPlay());
    assert.equal(play.custom, true);
    assert.deepEqual(play.court, { width: 8, length: 16 });
    assert.equal(play.ball.length, 5);
    assert.equal(play.phases.length, 5);
    const times = play.ball.map((touch) => touch.t);
    assert.ok(times.every((time, i) => i === 0 || time > times[i - 1]), 'los pasos avanzan en el tiempo');
    assert.equal(times[0], 0);
    assert.equal(play.phases[4][1], play.duration);
    // El saque tarda lo que tarda en cruzar la cancha
    assert.ok(times[1] >= 1.5);
    play.players.forEach((player) => assert.equal(player.track.length, 5));
    assert.deepEqual(plays.landingOf(play), { t: times[4], x: 1, y: 15 });
    assert.equal(play.ball[0].at[2], plays.CONTACT_Z.Saque);
    assert.deepEqual(play.texts, ['Saca B1', 'Recibe A1', '', '', '']);
    // El reproductor la anima sin problemas: el balón pasa por cada paso
    play.ball.forEach((touch) => {
        const at = plays.sampleBall(play, touch.t);
        assert.ok(Math.abs(at.x - touch.at[0]) < 1e-9 && Math.abs(at.y - touch.at[1]) < 1e-9);
    });
});

test('customPlays.toPlay: el balón pasa la red de la cancha de su modalidad', () => {
    const indoorGeo = board.getGeometry('indoor-6');
    let play = customPlays.createPlay({ id: 'i', modality: 'indoor-6', tokens: board.defaultTokens('indoor-6'), geometry: indoorGeo, now: 1 });
    assert.equal(Object.keys(play.steps[0].players).length, 12);
    play = customPlays.updateStep(play, 0, { ball: [4.5, 18.5], players: { ...play.steps[0].players, B1: [4.5, 18.8] }, by: 'B1' });
    play = customPlays.addStep(play, 0);
    play = customPlays.updateStep(play, 1, { ball: [4.5, 2] });
    const animated = customPlays.toPlay(play);
    assert.deepEqual(animated.court, { width: 9, length: 18 });
    const midway = animated.ball[1].t * ((18.5 - 9) / (18.5 - 2));
    assert.ok(plays.sampleBall(animated, midway).z > plays.NET_HEIGHTS.M, 'la red de piso está en y = 9');
});

test('customPlays: añadir y quitar pasos', () => {
    let play = sideOutPlay();
    const before = play.steps.length;
    play = customPlays.addStep(play, 1);
    assert.equal(play.steps.length, before + 1);
    assert.deepEqual(play.steps[2].players, play.steps[1].players, 'el paso nuevo copia las posiciones');
    assert.equal(play.steps[2].text, '');
    play = customPlays.removeStep(play, 2);
    assert.equal(play.steps.length, before);
    let single = customPlays.createPlay({ id: 's', modality: 'beach-2', tokens, geometry: geo, now: 1 });
    single = customPlays.removeStep(single, 0);
    assert.equal(single.steps.length, 1, 'siempre queda un paso');
    let full = single;
    for (let i = 0; i < customPlays.MAX_STEPS + 3; i++) full = customPlays.addStep(full, full.steps.length - 1);
    assert.equal(full.steps.length, customPlays.MAX_STEPS);
});

test('customPlays.sanitizeList: repara lo guardado', () => {
    const good = sideOutPlay();
    const list = customPlays.sanitizeList([
        good,
        good, // repetida
        null,
        { id: 'sin-pasos', steps: [] },
        { id: 'rara', name: 'x'.repeat(200), steps: [{ players: { A1: [50, -40] }, ball: 'no', by: 'Z9', skill: 'Volea', text: 7 }] }
    ], 'beach-2');
    assert.equal(list.length, 2);
    assert.deepEqual(list[0].steps, good.steps);
    const rara = list[1];
    assert.equal(rara.name.length, customPlays.MAX_NAME);
    assert.deepEqual(rara.steps[0].players.A1, [10, -2], 'dentro de la zona libre');
    assert.deepEqual(Object.keys(rara.steps[0].players).sort(), ['A1', 'A2', 'B1', 'B2'], 'completa los jugadores que faltan');
    assert.equal(rara.steps[0].by, 'auto');
    assert.equal(rara.steps[0].skill, 'auto');
    assert.equal(rara.steps[0].text, '');
    assert.deepEqual(customPlays.sanitizeList('basura', 'beach-2'), []);
});

test('customPlays: guardar, reemplazar y borrar en la lista', () => {
    const play = sideOutPlay();
    let { list, ok } = customPlays.upsert([], play);
    assert.ok(ok);
    ({ list } = customPlays.upsert(list, { ...play, name: 'Side-out' }));
    assert.equal(list.length, 1);
    assert.equal(list[0].name, 'Side-out');
    const many = Array.from({ length: customPlays.MAX_PLAYS }, (_, i) => ({ ...play, id: `p${i}` }));
    assert.equal(customPlays.upsert(many, { ...play, id: 'nueva' }).ok, false);
    assert.equal(customPlays.upsert(many, { ...play, id: 'p3', name: 'editada' }).ok, true);
    assert.equal(customPlays.removePlay(list, 'p1').length, 0);
});

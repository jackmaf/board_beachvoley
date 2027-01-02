/**
 * Tests de core/voice-scout.js: zonas numeradas y frase dictada → rally de Swipe.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { voiceScout, swipeScout } = require('./load-core');

const CONFIG = {
    modality: 'beach-2',
    teamA: 'Tiburones',
    teamB: 'Delfines Dorados',
    pA1: 'Ana García',
    pA2: 'Lucía',
    pB1: 'Juan Pérez',
    pB2: 'Sara'
};

const read = (text, config = CONFIG) => {
    const parsed = voiceScout.parse(text, { config });
    return { parsed, rally: voiceScout.resolve(parsed, { config }) };
};
const codes = (rally) => rally.warnings.map((w) => w.code);

test('las 18 zonas bajan por la pantalla: 1-9 campo de A, 10-18 campo de B, 3 × 3 por campo', () => {
    assert.equal(voiceScout.ZONE_COUNT, 18);
    assert.deepEqual(voiceScout.zoneCenter(1), { x: 16.67, y: 8.33 });
    assert.deepEqual(voiceScout.zoneCenter(8), { x: 50, y: 41.67 });
    assert.deepEqual(voiceScout.zoneCenter(18), { x: 83.33, y: 91.67 });
    assert.equal(voiceScout.zoneTeam(9), 'A');
    assert.equal(voiceScout.zoneTeam(10), 'B');
    assert.equal(voiceScout.zoneRect(0), null);
    assert.equal(voiceScout.zoneRect(19), null);
    for (let n = 1; n <= 18; n++) assert.equal(voiceScout.zoneAt(voiceScout.zoneCenter(n)), n, `centro de la zona ${n}`);
    assert.equal(voiceScout.zoneAt({ x: 100, y: 100 }), 18, 'la esquina es de la última zona');
    assert.equal(voiceScout.zoneAt({ x: -1, y: 50 }), null, 'fuera de las líneas no hay zona');
});

test('«Ana, ataque del 8 al 14»: jugador, gesto, origen y caída; punto porque cae en campo rival', () => {
    const { parsed, rally } = read('Ana, ataque del 8 al 14');
    assert.equal(parsed.playerId, 'A1');
    assert.equal(parsed.from, 8);
    assert.equal(parsed.to, 14);
    assert.equal(rally.team, 'A');
    assert.equal(rally.actionDetail, 'Ataque');
    assert.equal(rally.actionType, 'punto');
    assert.equal(rally.reason, 'in-opponent');
    assert.deepEqual(rally.start, voiceScout.zoneCenter(8));
    assert.deepEqual(rally.end, voiceScout.zoneCenter(14));
    assert.deepEqual(rally.missing, []);
    assert.deepEqual(rally.voice, { text: 'Ana, ataque del 8 al 14', from: 8, to: 14 });
    // Lo mismo que si se hubiera deslizado de una zona a la otra
    const swipe = swipeScout.suggest(rally.start, rally.end);
    assert.equal(swipe.team, rally.team);
    assert.equal(swipe.actionType, rally.actionType);
    assert.ok(Math.abs(swipe.meters - rally.meters) < 1e-9);
});

test('el orden y la forma de decir las zonas dan igual', () => {
    const variants = [
        'Ana ataque 8 14',
        'desde el punto 8 hasta el punto 14, Ana, ataque',
        'ataque de Ana de la zona 8 a la zona 14',
        'Ana García remata del ocho al catorce',
        'Ana attack from eight to fourteen'
    ];
    variants.forEach((text) => {
        const { parsed, rally } = read(text);
        assert.equal(parsed.playerId, 'A1', text);
        assert.equal(parsed.from, 8, text);
        assert.equal(parsed.to, 14, text);
        assert.equal(rally.actionDetail, 'Ataque', text);
        assert.equal(rally.actionType, 'punto', text, '«punto 8» señala una zona, no el resultado');
    });
    assert.equal(read('Juan del 10 al diez y seis').parsed.to, 16, '«diez y seis»');
    assert.equal(read('Ana from eight to sixty').parsed.to, 16, '«sixty» se oye por «sixteen»');
    assert.equal(read('Ana del 8 al 60').parsed.to, 16);
});

test('el saque sale de detrás del fondo, en la columna de la zona dicha; «ace» es saque y punto', () => {
    const { parsed, rally } = read('Saque de Juan del 18 al 4, ace');
    assert.equal(parsed.playerId, 'B1');
    assert.equal(rally.actionDetail, 'Saque');
    assert.equal(rally.actionType, 'punto');
    assert.equal(rally.start.x, voiceScout.zoneCenter(18).x);
    assert.equal(rally.start.y, 106.25, '1 m detrás del fondo de B (16 m de cancha)');
    assert.deepEqual(rally.end, voiceScout.zoneCenter(4));
    // Como en Swipe: un gesto que empieza detrás de la línea de fondo es un saque
    assert.equal(swipeScout.suggest(rally.start, rally.end).actionDetail, 'Saque');

    const top = read('Lucía saca al 14').rally;
    assert.deepEqual(top.start, { x: 50, y: -6.25 }, 'sin zona de origen, desde el centro de su fondo');
    assert.equal(read('Ana ace al 17').rally.actionDetail, 'Saque');
});

test('«fuera» alarga la flecha hasta 1 m pasada la línea; «red» la deja en su campo pegada a la red', () => {
    const out = read('Juan remata del 11 al 2 fuera').rally;
    assert.equal(out.actionType, 'error');
    assert.equal(out.reason, 'out');
    assert.deepEqual(out.end, { x: 50, y: -6.25 }, 'sigue la línea del 11 al 2 y cae detrás del fondo de A');

    const wide = read('Ana del 9 al 13 fuera').rally;
    assert.ok(wide.end.x < 0, 'en diagonal hacia la banda izquierda de la pantalla');
    assert.equal(wide.reason, 'out');

    const long = read('Sara ataque del 11 fuera').rally;
    assert.deepEqual(long.end, { x: 50, y: -6.25 }, 'sin caída: pasada la línea de fondo rival');

    const net = read('Lucía, shot del 9 a la red').rally;
    assert.equal(net.actionDetail, 'Toque');
    assert.equal(net.actionType, 'error');
    assert.equal(net.reason, 'own-side');
    assert.deepEqual(net.end, { x: voiceScout.zoneCenter(9).x, y: 46.875 }, '0,5 m antes de la red, en su campo');

    const saved = read('Ana del 8 al 3 fuera, punto').rally;
    assert.equal(saved.actionType, 'punto', 'lo dicho manda (p. ej. tocó el bloqueo antes de salir)');
});

test('el jugador se reconoce por nombre, apellido, parecido por sonido, id o dorsal', () => {
    assert.equal(read('García del 8 al 14').parsed.playerId, 'A1');
    assert.equal(read('Lusía del 8 al 14').parsed.playerId, 'A2', 'c/z/s suenan igual');
    assert.equal(read('A1 del 8 al 14').parsed.playerId, 'A1');
    assert.equal(read('B 2 del 12 al 3').parsed.playerId, 'B2');
    assert.equal(read('be dos del 12 al 3').parsed.playerId, 'B2');
    assert.equal(read('jugador a 2 del 8 al 14').parsed.playerId, 'A2');
    assert.equal(read('de 8 a 2').parsed.playerId, null, '«a 2» en minúscula es «hacia la 2», no el jugador A2');
    assert.equal(read('de 8 a 2').parsed.to, 2);

    const names = { ...CONFIG, pA1: 'Valentina', pB1: 'Jeison' };
    assert.equal(read('Balentina del 8 al 14', names).parsed.playerId, 'A1', 'b/v');
    assert.equal(read('Yeison del 11 al 5', names).parsed.playerId, 'B1', 'una letra de diferencia');
    assert.equal(read('saca del 17 al 5').parsed.playerId, null, '«saca» no es «Sara»: las palabras clave no se aproximan');

    const indoor = { modality: 'indoor-6', teamA: 'Norte', teamB: 'Sur', pA1: 'Ana', nA4: '7', pA4: 'Luz' };
    const jersey = read('dorsal 7 ataque del 8 al 14', indoor);
    assert.equal(jersey.parsed.playerId, 'A4');
    assert.deepEqual([jersey.parsed.from, jersey.parsed.to], [8, 14], 'el 7 del dorsal no es una zona');
});

test('sin jugador: el equipo sale de su nombre o de la zona de origen; lo que falta se avisa', () => {
    const team = read('Delfines ataca del 11 al 5');
    assert.equal(team.parsed.playerId, null);
    assert.equal(team.rally.team, 'B');

    const zones = read('ataque del 8 al 14').rally;
    assert.equal(zones.team, 'A');
    assert.equal(zones.playerId, null);

    const onlyFrom = read('Ana del 8').rally;
    assert.deepEqual(onlyFrom.missing, ['landing']);
    assert.equal(onlyFrom.actionType, null);

    const onlyTo = read('Ana ataque al 14').rally;
    assert.equal(onlyTo.start, null, 'un solo número es dónde cayó: queda sin origen, como en el Scout clásico');
    assert.equal(onlyTo.actionType, 'punto');
    assert.equal(onlyTo.meters, null);

    assert.deepEqual(read('').rally.missing, ['landing', 'team']);
});

test('avisos: jugadores que se parecen, zonas que no existen, de más o en el campo equivocado', () => {
    const twins = { ...CONFIG, pA2: 'Ana López' };
    const ambiguous = read('Ana del 8 al 14', twins);
    assert.equal(ambiguous.parsed.playerId, null);
    assert.deepEqual(ambiguous.parsed.warnings[0], { code: 'ambiguousPlayer', params: { ids: ['A1', 'A2'] } });
    assert.equal(read('Ana López del 8 al 14', twins).parsed.playerId, 'A2', 'el nombre completo desempata');

    const bad = read('Ana del 8 al 25');
    assert.deepEqual(codes(bad.rally), ['badZone']);
    assert.equal(bad.parsed.to, null);
    assert.deepEqual(codes(read('Ana del 8 al 14 y al 15').rally), ['extraZones']);

    // Dejado como se dijo, la zona de origen del campo rival se avisa
    const parsed = voiceScout.parse('Juan ataque del 8 al 16', { config: CONFIG });
    const wrongSide = voiceScout.resolve({ ...parsed, turn: false }, { config: CONFIG });
    assert.deepEqual(wrongSide.warnings.map((w) => [w.code, w.params.zoneTeam, w.params.team]), [['sideMismatch', 'A', 'B']]);
    assert.equal(wrongSide.team, 'B', 'manda el jugador dicho');
});

test('nadie golpea desde el campo rival: con el origen del otro lado se leen las zonas al revés', () => {
    // Ana es de A (arriba): «del 14 al 8» es la cancha real tras un cambio de lado
    const { rally } = read('Ana ataque del 14 al 8');
    assert.equal(rally.turned, true);
    assert.equal(rally.autoTurned, true);
    assert.deepEqual([rally.voice.from, rally.voice.to], [5, 11]);
    assert.deepEqual([rally.team, rally.actionType, rally.reason], ['A', 'punto', 'in-opponent']);
    assert.equal(rally.voice.flipped, true, 'los números de la frase son los de la cancha al revés');
    assert.equal(codes(rally).includes('sideMismatch'), false);

    // También con el equipo dicho, y en el saque (sale de detrás del fondo de quien saca)
    const team = read('Tiburones ataque del 14 al 8').rally;
    assert.deepEqual([team.voice.from, team.voice.to, team.actionType], [5, 11, 'punto']);
    const serve = read('Saque de Juan del 2 al 14').rally;
    assert.deepEqual([serve.team, serve.voice.from, serve.voice.to, serve.actionType], ['B', 17, 5, 'punto']);
    assert.ok(serve.start.y > 100);

    // «Dejarlo como lo dije» (turn: false) y leer al revés a mano (turn: true)
    const parsed = voiceScout.parse('Ana ataque del 14 al 8', { config: CONFIG });
    const kept = voiceScout.resolve({ ...parsed, turn: false }, { config: CONFIG });
    assert.deepEqual([kept.turned, kept.voice.from, kept.voice.to, kept.actionType], [false, 14, 8, 'error']);
    assert.equal('flipped' in kept.voice, false);
    const manual = voiceScout.resolve({ ...voiceScout.parse('Ana ataque del 8 al 14', { config: CONFIG }), turn: true }, { config: CONFIG });
    assert.deepEqual([manual.turned, manual.autoTurned, manual.voice.from, manual.voice.to], [true, false, 11, 5]);

    // Sin jugador ni equipo, o sólo con la caída, no se puede saber: se deja como se dijo
    assert.equal(read('del 14 al 8').rally.turned, false);
    assert.equal(read('Ana ataque al 8').rally.turned, false);
});

test('palabras de acierto y error: acierto, anota, buena, kill · mala, pierde, erró, missed', () => {
    const result = (text) => read(text).rally.actionType;
    ['acierto', 'acertó', 'anota', 'anotó', 'buena', 'good'].forEach((word) => assert.equal(result(`Ana ataque del 8 al 2 ${word}`), 'punto', word));
    ['mala', 'malo', 'pierde', 'perdió', 'erró', 'se equivocó', 'bad', 'missed'].forEach((word) => assert.equal(result(`Ana ataque del 8 al 14 ${word}`), 'error', word));
    const kill = read('Ana kill del 8 al 14').rally;
    assert.deepEqual([kill.actionDetail, kill.actionType, kill.resultSource], ['Ataque', 'punto', 'said']);
    assert.equal(read('Ana ataque del 8 al 14').rally.resultSource, 'zones');
    // «bien» y «mal» sueltas no cuentan
    assert.equal(read('Ana ataque del 8 al 14 bien colocada').rally.resultSource, 'zones');
});

test('tocó el bloqueo: si sale, es punto del que atacó (y «bloqueo» no es el gesto)', () => {
    const touched = read('Ana ataque del 8 al 14 fuera, tocó el bloqueo');
    assert.equal(touched.parsed.blockOut, true);
    assert.deepEqual([touched.rally.actionDetail, touched.rally.actionType, touched.rally.reason], ['Ataque', 'punto', 'block-out']);
    const noZone = read('Ana ataque del 8, tocó el bloqueo').rally;
    assert.deepEqual([noZone.actionType, noZone.reason], ['punto', 'block-out'], 'sin caída dicha, salió');
    assert.ok(noZone.end.y > 100);
    const english = read('Ana attack from 8 to 14 block out').rally;
    assert.deepEqual([english.actionDetail, english.actionType, english.reason], ['Ataque', 'punto', 'block-out']);
    assert.equal(read('Lucía spike from 7 off the block').rally.reason, 'block-out');
    // Si vuelve a su campo, es un bloqueo del rival: error
    assert.deepEqual([read('Ana ataque del 8 al 2, tocó el bloqueo').rally.actionType], ['error']);
    // Sin «tocó», «bloqueo» sigue siendo el gesto
    assert.equal(read('Juan bloqueo del 11 al 5').rally.actionDetail, 'Bloqueo');
});

test('lo dicho contra las zonas: aviso que se arregla leyendo al revés; a mano manda y no avisa', () => {
    const { parsed, rally } = read('Ana ataque al 8, punto');
    assert.deepEqual([rally.actionType, rally.reason], ['punto', 'own-side'], 'lo dicho manda');
    assert.deepEqual(rally.warnings.find((w) => w.code === 'resultMismatch').params, { result: 'punto', zoneTeam: 'A', canTurn: true });
    const turned = voiceScout.resolve({ ...parsed, turn: true }, { config: CONFIG });
    assert.deepEqual([turned.voice.to, turned.reason], [11, 'in-opponent']);
    assert.equal(codes(turned).includes('resultMismatch'), false);

    assert.equal(read('Ana ataque al 14, error').rally.warnings[0].params.zoneTeam, 'B');
    assert.equal(read('Ana ataque a la red, punto').rally.warnings[0].params.canTurn, false, 'a la red no se arregla girando');
    assert.equal(codes(read('Ana ataque del 8 al 14 fuera, punto').rally).length, 0, 'fuera + punto puede ser un toque del rival');

    const changed = voiceScout.resolve({ ...parsed, manualResult: 'error' }, { config: CONFIG });
    assert.deepEqual([changed.actionType, changed.resultSource, codes(changed)], ['error', 'manual', []]);
    const zones = voiceScout.resolve({ ...voiceScout.parse('Ana ataque del 8 al 14', { config: CONFIG }), manualResult: 'error' }, { config: CONFIG });
    assert.deepEqual([zones.actionType, zones.reason], ['error', 'in-opponent']);
});

test('tocar el mapa cambia las zonas y el resto se recalcula', () => {
    const parsed = voiceScout.parse('Ana ataque', { config: CONFIG });
    assert.deepEqual(voiceScout.resolve(parsed, { config: CONFIG }).missing, ['landing']);
    const rally = voiceScout.resolve({ ...parsed, from: 7, to: 18 }, { config: CONFIG });
    assert.deepEqual(rally.start, voiceScout.zoneCenter(7));
    assert.deepEqual(rally.end, voiceScout.zoneCenter(18));
    assert.equal(rally.actionType, 'punto');
    assert.deepEqual(rally.voice, { text: 'Ana ataque', from: 7, to: 18 });
});

test('en piso (9 × 18 m) las zonas son de 3 × 3 m y el saque sale 1 m detrás del fondo', () => {
    const indoor = { modality: 'indoor-6', teamA: 'Norte', teamB: 'Sur', pB3: 'Mario' };
    const { rally } = read('Mario saca del 17 al 2', indoor);
    assert.equal(rally.team, 'B');
    assert.ok(Math.abs(rally.start.y - (100 + 100 / 18)) < 0.01);
    assert.ok(Math.abs(rally.meters - 17.5) < 0.01, 'de 1 m detrás del fondo de B (19 m) al centro de la zona 2 (1,5 m)');
});

test('gestos en español e inglés, también con verbos', () => {
    const cases = {
        'Ana levanta del 8 al 14': 'Dedos',
        'Ana colocación del 8 al 14': 'Dedos',
        'Ana bloquea del 8 al 11': 'Bloqueo',
        'Ana finta del 8 al 14': 'Toque',
        'Ana cobra del 8 al 14': 'Garrita',
        'Ana recibe del 2 al 14': 'Antebrazos',
        'Ana spiked from 8 to 14': 'Ataque',
        'Ana served from 2 to 14': 'Saque'
    };
    Object.entries(cases).forEach(([text, skill]) => assert.equal(read(text).rally.actionDetail, skill, text));
    assert.equal(read('Ana del 8 al 14').rally.actionDetail, 'Ataque', 'sin gesto, el de siempre');
});

test('sanitizeVoice repara lo guardado', () => {
    assert.deepEqual(voiceScout.sanitizeVoice({ text: ' Ana del 8 al 14 ', from: 8, to: 14 }), { text: 'Ana del 8 al 14', from: 8, to: 14 });
    assert.deepEqual(voiceScout.sanitizeVoice({ text: 'x', from: 40, to: '3' }), { text: 'x', from: null, to: null });
    assert.equal(voiceScout.sanitizeVoice({ text: '   ' }), null);
    assert.equal(voiceScout.sanitizeVoice('texto'), null);
    assert.equal(voiceScout.sanitizeVoice({ text: 'a'.repeat(500) }).text.length, voiceScout.MAX_TEXT);
});

test('sanitizeVoice conserva la marca de la cancha girada (y sólo si es true)', () => {
    assert.deepEqual(voiceScout.sanitizeVoice({ text: 'Ana del 14 al 8', from: 5, to: 11, flipped: true }), { text: 'Ana del 14 al 8', from: 5, to: 11, flipped: true });
    assert.equal('flipped' in voiceScout.sanitizeVoice({ text: 'x', flipped: 'sí' }), false);
});

test('mirrorZone: la misma zona vista desde el otro lado (giro de 180°)', () => {
    assert.equal(voiceScout.mirrorZone(1), 18);
    assert.equal(voiceScout.mirrorZone(8), 11);
    assert.equal(voiceScout.mirrorZone(14), 5);
    assert.equal(voiceScout.mirrorZone(null), null);
    assert.equal(voiceScout.mirrorZone(19), null);
    for (let n = 1; n <= voiceScout.ZONE_COUNT; n++) {
        assert.equal(voiceScout.mirrorZone(voiceScout.mirrorZone(n)), n);
        // Cambia de campo y su centro es el punto girado
        assert.notEqual(voiceScout.zoneTeam(voiceScout.mirrorZone(n)), voiceScout.zoneTeam(n));
        const c = voiceScout.zoneCenter(n);
        const m = voiceScout.zoneCenter(voiceScout.mirrorZone(n));
        assert.ok(Math.abs(m.x - (100 - c.x)) < 0.02 && Math.abs(m.y - (100 - c.y)) < 0.02, `zona ${n}`);
    }
});

test('con la cancha girada, «Ana del 14 al 8» (zonas de pantalla) es un acierto de Ana', () => {
    // Lo dicho mirando la cancha girada se pasa a A arriba antes de resolver (como hace el diálogo)
    const said = voiceScout.parse('Ana ataque del 14 al 8', { config: CONFIG });
    const rally = voiceScout.resolve({ ...said, from: voiceScout.mirrorZone(said.from), to: voiceScout.mirrorZone(said.to) }, { config: CONFIG });
    assert.equal(rally.team, 'A');
    assert.equal(rally.actionType, 'punto');
    assert.equal(rally.reason, 'in-opponent');
    assert.deepEqual([rally.voice.from, rally.voice.to], [5, 11]);
    assert.equal(rally.warnings.some((w) => w.code === 'sideMismatch'), false);
});

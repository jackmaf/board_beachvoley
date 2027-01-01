/**
 * Tests de core/ai-plays.js: prompt para la IA y respuesta pegada → jugada propia.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { aiPlays, customPlays, modality, constants } = require('./load-core');

const START = {
    players: { A1: [2, 4], A2: [6, 4], B1: [2, 12], B2: [6, 12] },
    ball: [4, 8]
};
const NAMES = { A1: 'Ana García', A2: 'Bea', B1: 'Carla', B2: 'Diana' };
const options = (extra = {}) => ({ modalityId: 'beach-2', start: START, names: NAMES, id: 'play-1', now: 5, ...extra });

const SIDE_OUT = {
    name: 'Side-out por la línea',
    steps: [
        { players: { A1: [2, 4], A2: [6, 4], B1: [6, 17], B2: [2, 12] }, ball: [6, 16.5], by: 'B1', skill: 'Saque', text: 'B1 saca a A1' },
        { players: { A1: [2.5, 3] }, ball: [2.5, 3.5], by: 'A1', skill: 'Antebrazos', text: 'A1 recibe' },
        { players: { A2: [4, 6.5] }, ball: [4, 7], by: 'A2', skill: 'Dedos' },
        { players: { A1: [3.5, 6.4] }, ball: [3.5, 7.2], by: 'A1', skill: 'Ataque', text: 'A1 remata a la línea' },
        { ball: [7.5, 14.5], by: 'none', text: 'Cae junto a la banda' }
    ]
};

test('extractJson encuentra el JSON con texto o bloque ```json alrededor y arregla comillas y comas', () => {
    const value = { steps: [{ ball: [1, 2] }] };
    assert.deepEqual(aiPlays.extractJson(JSON.stringify(value)).value, value);
    assert.deepEqual(aiPlays.extractJson(`Aquí tienes:\n\`\`\`json\n${JSON.stringify(value, null, 2)}\n\`\`\`\n¡Suerte!`).value, value);
    assert.deepEqual(aiPlays.extractJson(`La jugada es ${JSON.stringify(value)} y ya.`).value, value);
    assert.deepEqual(aiPlays.extractJson('{ “steps”: [ { “ball”: [1, 2], }, ], }').value, value, 'comillas tipográficas y comas sobrantes');
    assert.deepEqual(aiPlays.extractJson('[{"ball":[1,2]}]').value, [{ ball: [1, 2] }], 'también una lista de pasos');

    assert.equal(aiPlays.extractJson('   ').code, 'empty');
    assert.equal(aiPlays.extractJson('No puedo ayudarte con eso.').code, 'noJson');
    assert.equal(aiPlays.extractJson('{"steps": [{"ball": [1, 2]').code, 'badJson', 'respuesta cortada');
});

test('fromAssistant convierte una jugada completa: arrastra a quien no se mueve y respeta toques y gestos', () => {
    const result = aiPlays.fromAssistant(SIDE_OUT, options());
    assert.equal(result.ok, true);
    assert.deepEqual(result.warnings, []);
    const { play } = result;
    assert.equal(play.id, 'play-1');
    assert.equal(play.name, 'Side-out por la línea');
    assert.equal(play.modality, 'beach-2');
    assert.equal(play.createdAt, 5);
    assert.equal(play.steps.length, 5);
    assert.deepEqual(play.steps[1].players.A2, [6, 4], 'A2 no aparece en el paso 2: sigue donde estaba');
    assert.deepEqual(play.steps[4].players.A1, [3.5, 6.4], 'en el último paso todos siguen donde estaban');
    assert.deepEqual(play.steps.map((s) => s.by), ['B1', 'A1', 'A2', 'A1', 'none']);
    assert.deepEqual(play.steps.map((s) => s.skill), ['Saque', 'Antebrazos', 'Dedos', 'Ataque', 'auto']);
    assert.equal(play.steps[2].text, '');

    const resolved = customPlays.resolveSteps(play);
    assert.equal(resolved[4].landing, true, 'el último paso es el bote');
    const animated = customPlays.toPlay(play);
    assert.equal(animated.players.length, 4);
    assert.ok(animated.duration > 3);
});

test('fromAssistant reconoce jugadores por nombre o «a 1», gestos con sinónimos y posiciones {x, y}', () => {
    const value = {
        steps: [
            { players: [{ id: 'carla', x: 6, y: 17 }], ball: { x: '6', y: '16,5' }, by: 'Carla', skill: 'serve' },
            { players: { 'Ana García': [2.5, 3] }, ball: [2.5, 3.5], by: 'a 1', skill: 'Recepción' },
            { players: { bea: { x: 4, y: 6.5 } }, ball: [4, 7], by: 'BEA', skill: 'colocación' },
            { players: { Ana: [3.5, 6.4] }, ball: [3.5, 7.2], by: 'ana', skill: 'remate' },
            { ball: [7.5, 14.5], by: 'nadie', skill: 'Ataque' }
        ]
    };
    const { ok, play, warnings } = aiPlays.fromAssistant(value, options());
    assert.equal(ok, true);
    assert.deepEqual(warnings, []);
    assert.deepEqual(play.steps[0].players.B1, [6, 17]);
    assert.deepEqual(play.steps[0].ball, [6, 16.5]);
    assert.deepEqual(play.steps.map((s) => s.by), ['B1', 'A1', 'A2', 'A1', 'none']);
    assert.deepEqual(play.steps.map((s) => s.skill), ['Saque', 'Antebrazos', 'Dedos', 'Ataque', 'auto'], 'sin nadie que toque no hay gesto');

    assert.equal(aiPlays.toSkill('Spike'), 'Ataque');
    assert.equal(aiPlays.toSkill('cut shot'), 'Toque');
    assert.equal(aiPlays.toSkill('Cobra'), 'Garrita');
    assert.equal(aiPlays.toSkill('volea rara'), 'auto');
    constants.SKILLS.forEach((skill) => assert.equal(aiPlays.toSkill(skill.key), skill.key));
});

test('fromAssistant avisa de lo que corrige: jugadores que no existen, posiciones fuera y quien toca lejos', () => {
    const value = {
        steps: [
            { players: { A3: [1, 1], Zoe: [2, 2] }, ball: [40, 90], by: 'B1', skill: 'Saque' },
            { ball: [2, 4.2], by: 'A1', skill: 'Antebrazos' },
            { ball: [5, 5], by: 'Pedro' }
        ]
    };
    const { ok, play, warnings } = aiPlays.fromAssistant(value, options());
    assert.equal(ok, true);
    const codes = warnings.map((w) => w.code);
    assert.deepEqual(codes, ['unknownPlayers', 'clamped', 'adjusted']);
    assert.equal(warnings[0].params.list, 'A3, Zoe, Pedro', 'A3 no existe en 2×2');
    assert.deepEqual(play.steps[0].ball, [10, 18], 'el balón se queda en la zona libre (2 m alrededor)');
    // B1 sacaba a 7 m del balón: se acerca hasta 0,5 m, del lado por el que venía
    const b1 = play.steps[0].players.B1;
    assert.ok(Math.hypot(b1[0] - 10, b1[1] - 18) <= 0.51);
    assert.equal(warnings[2].params.count, 1, 'A1 ya estaba a 0,2 m del balón en el paso 2');
    assert.equal(play.steps[2].by, 'auto', 'un jugador desconocido en «by» queda en automático');
});

test('fromAssistant: sin pasos no hay jugada; con más de MAX_STEPS se recorta; con uno avisa', () => {
    assert.deepEqual(aiPlays.fromAssistant({ name: 'x' }, options()), { ok: false, code: 'noSteps' });
    assert.deepEqual(aiPlays.fromAssistant({ steps: [] }, options()), { ok: false, code: 'noSteps' });
    assert.deepEqual(aiPlays.fromAssistant({ steps: ['a', 3] }, options()), { ok: false, code: 'noSteps' });
    assert.deepEqual(aiPlays.fromAssistant(null, options()), { ok: false, code: 'noSteps' });

    const many = Array.from({ length: customPlays.MAX_STEPS + 5 }, (_, i) => ({ ball: [4, 1 + (i % 14)] }));
    const long = aiPlays.fromAssistant(many, options());
    assert.equal(long.play.steps.length, customPlays.MAX_STEPS);
    assert.deepEqual(long.warnings, [{ code: 'truncated', params: { max: customPlays.MAX_STEPS } }]);

    const one = aiPlays.fromAssistant({ steps: [{ ball: [4, 4] }] }, options());
    assert.equal(one.play.steps.length, 1);
    assert.deepEqual(one.warnings, [{ code: 'oneStep' }]);
    assert.deepEqual(one.play.steps[0].players, START.players, 'sin jugadores en el paso, empiezan donde estaban en el editor');
});

test('buildContext lleva la cancha, los jugadores de la modalidad con su nombre, dónde empiezan y los gestos', () => {
    const context = aiPlays.buildContext({ modalityId: 'beach-2', start: START, names: NAMES, teams: { A: 'Tiburones', B: '' } });
    assert.deepEqual(context.court, { width: 8, length: 16, netY: 8 });
    assert.deepEqual(context.players.map((p) => p.id), ['A1', 'A2', 'B1', 'B2']);
    assert.deepEqual(context.players[0], { id: 'A1', team: 'A', name: 'Ana García' });
    assert.deepEqual(context.start.A1, [2, 4]);
    assert.deepEqual(context.start.ball, [4, 8]);
    assert.deepEqual(context.skills, constants.SKILLS.map((s) => s.key));
    assert.deepEqual(context.teams, { A: 'Tiburones', B: 'B' });

    const bare = aiPlays.buildContext({ modalityId: 'indoor-6', start: { players: {}, ball: [4.5, 9] } });
    assert.equal(bare.players.length, 12);
    assert.equal(bare.players[0].name, undefined, 'sin partido no hay nombres');
    assert.equal(bare.teams, undefined);
    assert.deepEqual(bare.court, { width: 9, length: 18, netY: 9 });
});

test('el ejemplo del prompt es una respuesta válida en todas las modalidades (sin avisos)', () => {
    modality.IDS.forEach((id) => {
        const court = modality.courtMeters(id);
        const start = {
            players: Object.fromEntries(modality.rosterIds(id).map((pid, i) => [pid, [1 + (i % 3), pid[0] === 'A' ? 4 : court.length - 4]])),
            ball: [court.width / 2, court.length / 2]
        };
        const example = aiPlays.buildExample({ modalityId: id, start, texts: { name: 'Ejemplo', serve: 'Saca B1' } });
        const result = aiPlays.fromAssistant(JSON.parse(JSON.stringify(example)), { modalityId: id, start, id: 'x' });
        assert.equal(result.ok, true, id);
        assert.deepEqual(result.warnings, [], id);
        assert.deepEqual(result.play.steps.map((s) => s.by), ['B1', 'A1', 'A2', 'A1', 'none'], id);
        assert.equal(result.play.steps[0].text, 'Saca B1');
        assert.equal(customPlays.resolveSteps(result.play)[4].landing, true, `${id}: acaba en el bote`);
    });
});

test('el prompt (ES/EN) lleva lo dictado, los datos, el ejemplo y las reglas del formato', () => {
    const dictionaries = { es: require('../js/i18n/es.js'), en: require('../js/i18n/en.js') };
    Object.entries(dictionaries).forEach(([lang, dict]) => {
        const { prompt } = dict.plays.voice;
        ['{{modality}}', '{{transcript}}', '{{data}}', '{{example}}', '{{width}}', '{{length}}', '{{net}}', '{{maxSteps}}', '{{skills}}'].forEach((variable) => {
            assert.ok(prompt.includes(variable), `${lang}: falta ${variable}`);
        });
        ['"steps"', '"players"', '"ball"', '"by"', '"skill"', '"text"', '"none"'].forEach((key) => {
            assert.ok(prompt.includes(key), `${lang}: el prompt explica ${key}`);
        });
    });
});

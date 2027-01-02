/**
 * Tests de las traducciones (js/i18n/*.js).
 *
 * No prueban textos concretos: protegen contra los olvidos típicos al
 * añadir un texto (crearlo en un idioma y no en el otro, o usar en el HTML
 * o en el JS una clave que no existe).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { constants, plays, rallyReplay, rallyPatterns, voiceConfig } = require('./load-core');
const es = require('../js/i18n/es.js');
const en = require('../js/i18n/en.js');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

/** Aplana { a: { b: 'x' } } → { 'a.b': 'x' }. */
function flatten(node, prefix = '', out = {}) {
    Object.entries(node).forEach(([key, value]) => {
        const full = prefix ? `${prefix}.${key}` : key;
        if (value && typeof value === 'object') flatten(value, full, out);
        else out[full] = value;
    });
    return out;
}

const flatEs = flatten(es);
const flatEn = flatten(en);

/** ¿Existe la clave (o su forma plural) en un diccionario aplanado? */
const has = (flat, key) => key in flat || `${key}_one` in flat || `${key}_other` in flat;

/** Variables `{{x}}` de un texto, ordenadas. */
const variables = (text) => [...String(text).matchAll(/{{\s*(\w+)\s*}}/g)].map((m) => m[1]).sort();

/**
 * Variante «equipo» de una clave (`clave_team`, `clave_team_one`…): la usa `t()` en las
 * modalidades de más de 2 jugadores. Sólo hace falta en el idioma cuyo texto dice
 * «dupla»/«pair», así que puede faltar en el otro.
 */
const TEAM_VARIANT = /_team(_one|_other)?$/;
const baseOf = (key) => key.replace(TEAM_VARIANT, '$1');

test('español e inglés tienen exactamente las mismas claves (salvo las variantes «equipo»)', () => {
    const onlyEs = Object.keys(flatEs).filter((k) => !(k in flatEn) && !TEAM_VARIANT.test(k));
    const onlyEn = Object.keys(flatEn).filter((k) => !(k in flatEs) && !TEAM_VARIANT.test(k));
    assert.deepEqual(onlyEs, [], 'claves que faltan en en.js');
    assert.deepEqual(onlyEn, [], 'claves que faltan en es.js');
});

test('cada variante «equipo» tiene su clave original y usa sus mismas variables', () => {
    [flatEs, flatEn].forEach((flat) => {
        Object.keys(flat).filter((k) => TEAM_VARIANT.test(k)).forEach((key) => {
            const base = baseOf(key);
            assert.ok(base in flat, `${key}: falta ${base}`);
            assert.deepEqual(variables(flat[key]), variables(flat[base]), key);
        });
    });
});

test('todo texto que dice «dupla» (o «pair») tiene su variante «equipo»', () => {
    const variantOf = (key) => key.replace(/(_one|_other)?$/, '_team$1');
    const missing = [
        ...Object.keys(flatEs).filter((k) => !TEAM_VARIANT.test(k) && /dupla/i.test(flatEs[k]) && !(variantOf(k) in flatEs)),
        ...Object.keys(flatEn).filter((k) => !TEAM_VARIANT.test(k) && /pairs?/i.test(flatEn[k]) && !(variantOf(k) in flatEn))
    ];
    assert.deepEqual(missing, []);
});

test('las traducciones usan las mismas variables {{x}} en los dos idiomas', () => {
    const mismatched = Object.keys(flatEs).filter((k) => !TEAM_VARIANT.test(k)).filter((k) => {
        // En los plurales `_one` la variable count puede omitirse en un idioma
        const a = variables(flatEs[k]).filter((v) => v !== 'count');
        const b = variables(flatEn[k] ?? '').filter((v) => v !== 'count');
        return JSON.stringify(a) !== JSON.stringify(b);
    });
    assert.deepEqual(mismatched, []);
});

test('toda clave de index.html (data-i18n, data-i18n-html, data-i18n-attr) existe', () => {
    const html = read('index.html');
    const keys = new Set();
    for (const m of html.matchAll(/data-i18n(?:-html)?="([^"]+)"/g)) keys.add(m[1]);
    for (const m of html.matchAll(/data-i18n-attr="([^"]+)"/g)) {
        m[1].split(';').forEach((pair) => keys.add(pair.split(':')[1].trim()));
    }
    assert.ok(keys.size > 100, 'se esperaban muchas claves en el HTML');
    assert.deepEqual([...keys].filter((k) => !has(flatEs, k)), []);
});

test('toda clave literal usada en el JavaScript existe', () => {
    const namespaces = Object.keys(es).join('|');
    const keyPattern = new RegExp(`['"\`]((?:${namespaces})\\.[A-Za-z0-9_.]+)['"\`]`, 'g');
    const dirs = ['js/views', 'js/ui', 'js/services'];
    const files = dirs.flatMap((dir) => fs.readdirSync(path.join(ROOT, dir)).map((f) => path.join(dir, f)));
    files.push('js/main.js');

    const missing = [];
    files.forEach((file) => {
        for (const m of read(file).matchAll(keyPattern)) {
            if (!has(flatEs, m[1])) missing.push(`${file}: ${m[1]}`);
        }
    });
    assert.deepEqual(missing, []);
});

test('las claves dinámicas del dominio están traducidas', () => {
    const { SKILLS, RECEPTION_GRADES, TOURNAMENT_FORMAT, GENDER_LABEL } = constants;
    const expected = [
        ...SKILLS.flatMap((s) => [`skills.${s.key}`, `awards.${s.key}`]),
        'awards.topScorer',
        'awards.mostErrors',
        ...RECEPTION_GRADES.flatMap((g) => [`reception.grade${g.grade}`, `reception.hint${g.grade}`]),
        ...Object.values(TOURNAMENT_FORMAT).map((f) => `formats.${f}`),
        ...Object.keys(GENDER_LABEL).map((g) => `genders.${g}`),
        ...['final', 'semifinals', 'quarterfinals', 'roundOf16', 'round'].map((r) => `rounds.${r}`),
        ...['played', 'won', 'lost', 'sets', 'points'].flatMap((k) => [`standings.${k}`, `standings.${k}Hint`]),
        'stats.unit_pts',
        'stats.unit_errs',
        ...['throneWin', 'dethrone', 'adjust', 'timeUp'].map((code) => `kotc.log.${code}`),
        ...['F', 'M', 'X'].map((g) => `kotc.throne.${g}`),
        // Jugadas animadas: nombre, resumen y el título y la explicación de cada paso
        ...plays.PLAYS.flatMap((play) => [
            `plays.items.${play.id}.name`,
            `plays.items.${play.id}.summary`,
            ...play.phases.flatMap((_, i) => [`plays.items.${play.id}.phase${i + 1}`, `plays.items.${play.id}.caption${i + 1}`])
        ]),
        ...plays.ROLES.map((role) => `plays.roles.${role}`),
        ...['line', 'trail', 'off'].map((mode) => `plays.trail.${mode}`),
        // Jugadas del partido (Stats): título de cada paso, explicación, resultado y calidad
        ...rallyReplay.STEP_CODES.map((code) => `replay.phase.${code}`),
        ...['serve', 'serveEstimated', 'receptionGraded', 'receptionEstimated', 'receptionOnly', 'rivalRally', 'defense', 'counter',
            'final', 'finalDig', 'receptionFinal', 'secondTouch', 'block', 'ace', 'aceReceiver', 'aceDeflect', 'serveError'].map((key) => `replay.caption.${key}`),
        ...rallyReplay.RESULTS.map((result) => `replay.result.${result}`),
        ...['full', 'partial'].map((quality) => `replay.quality.${quality}`),
        // Jugadas tipo (Stats): filas y columnas de la zona de caída y lado desde el que se golpea
        ...['red', 'medio', 'fondo'].map((row) => `patterns.rows.${row}`),
        ...rallyPatterns.SIDES.flatMap((side) => [`patterns.cols.${side}`, `patterns.side.${side}`]),
        // Jugada por voz con IA (Pizarra): errores al leer la respuesta y avisos de lo que se corrigió
        ...['empty', 'noJson', 'badJson', 'noSteps'].map((code) => `plays.voice.errors.${code}`),
        ...['unknownPlayers', 'clamped', 'truncated', 'adjusted', 'oneStep'].map((code) => `plays.voice.warnings.${code}`),
        // Dictar un punto (Scout y Swipe): lo que falta y los avisos de lo entendido
        ...['landing', 'team'].map((what) => `rallyVoice.missing.${what}`),
        ...['ambiguousPlayer', 'badZone', 'extraZones', 'sideMismatch'].map((code) => `rallyVoice.warnings.${code}`),
        // Configurar hablando (Config): notas y avisos del núcleo y de la vista, sets del resumen
        'configVoice.notes.setsFromWins',
        ...['badSets', 'badPoints', 'badPlayer', 'extraPlayers', 'unknownServer', 'ignored'].map((code) => `configVoice.warnings.${code}`),
        ...voiceConfig.SET_OPTIONS.map((sets) => `config.sets${sets}`)
    ];
    // Formatos con espacios ("Round Robin") son claves de un nivel: se buscan dentro de su grupo
    const missing = expected.filter((key) => {
        const [group, ...rest] = key.split('.');
        return !(rest.join('.') in es[group]) && !has(flatEs, key);
    });
    assert.deepEqual(missing, []);
});

test('los códigos de error del núcleo tienen traducción', () => {
    const sources = ['js/core/rules.js', 'js/core/tournament-engine.js', 'js/core/kotc-engine.js', 'js/state/match-store.js', 'js/services/storage.js'];
    const codes = new Set();
    sources.forEach((file) => {
        for (const m of read(file).matchAll(/(?:code|warningCode): '(\w+)'/g)) codes.add(m[1]);
    });
    assert.ok(codes.size >= 10);
    assert.deepEqual([...codes].filter((c) => !has(flatEs, `errors.${c}`)), []);

    const prizeCodes = new Set([...read('js/core/prize-engine.js').matchAll(/code: '(\w+)'/g)].map((m) => m[1]));
    assert.deepEqual([...prizeCodes].filter((c) => !has(flatEs, `errors.prize.${c}`)), []);
});

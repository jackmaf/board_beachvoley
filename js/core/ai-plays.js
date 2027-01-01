/**
 * @file ai-plays.js
 * @description Jugada propia contada con palabras (por voz o escrita) → IA → JSON → editor de la Pizarra.
 *
 * La app no llama a ninguna IA ni guarda claves: arma las instrucciones (el prompt) con la cancha,
 * los jugadores, dónde empiezan y el formato que espera; el entrenador las abre en el asistente que
 * prefiera (Gemini, Claude, ChatGPT…) y pega aquí su respuesta. Este módulo hace lo que no depende
 * de la pantalla:
 *  - buildContext / buildExample: datos y ejemplo de respuesta que van en el prompt;
 *  - extractJson: encuentra el JSON en lo pegado (bloque ```json, texto alrededor, comillas
 *    tipográficas, comas sobrantes);
 *  - fromAssistant: lo convierte en una jugada propia (formato de core/custom-plays.js) y avisa de lo
 *    que tuvo que corregir. Acepta jugadores por id, nombre o «a 1», gestos en inglés o con
 *    sinónimos («remate», «serve»), posiciones [x, y] o { x, y } y pasos con sólo los que se mueven;
 *    quien toca el balón se acerca a él si la IA lo dejó lejos.
 *
 * Metros como en core/plays.js: x de 0 al ancho (hacia la derecha de la pantalla), y desde el fondo
 * de A (arriba) hasta el de B, red en el medio.
 *
 * Sin DOM ni storage: se prueba con Node (tests/ai-plays.test.js).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const modality = VP.modality;
    const customPlays = VP.customPlays;
    const { SKILLS } = VP.constants;

    const SKILL_KEYS = SKILLS.map((skill) => skill.key);

    /** Zona libre alrededor de la cancha a la que puede ir una ficha (m), como en custom-plays. */
    const MARGIN = 2;

    /** Quien toca el balón debe estar a esta distancia como mucho (m); si no, se le acerca… */
    const TOUCH_REACH = 1;
    /** …hasta quedar a esta distancia, del lado por el que venía. */
    const TOUCH_GAP = 0.5;

    /** Lo que se copia de un nombre o un texto de la IA. */
    const MAX_LABEL = 20;

    /**
     * Sinónimos de cada gesto (sin tildes y en minúsculas), en español e inglés: la IA a veces
     * responde con el nombre del gesto en vez del valor pedido.
     */
    const SKILL_ALIASES = Object.freeze({
        Saque: ['saque', 'saca', 'sacar', 'servicio', 'serve', 'serves', 'serving', 'service'],
        Antebrazos: ['antebrazos', 'antebrazo', 'recepcion', 'recibe', 'defensa', 'defiende', 'reception', 'receive', 'pass', 'passing', 'bump', 'dig', 'defense', 'forearm', 'forearms'],
        Dedos: ['dedos', 'colocacion', 'coloca', 'armado', 'arma', 'set', 'setting', 'overhand'],
        Ataque: ['ataque', 'ataca', 'remate', 'remata', 'attack', 'spike', 'hit', 'kill'],
        Bloqueo: ['bloqueo', 'bloquea', 'block'],
        Garrita: ['garrita', 'cobra', 'knuckle', 'pokey', 'poke'],
        Toque: ['toque', 'finta', 'shot', 'cut', 'cutshot', 'tip', 'dink', 'roll', 'rollshot']
    });

    /** Valores de «by» que significan que nadie toca el balón (el bote). */
    const NOBODY = new Set(['none', 'nadie', 'nobody', 'ninguno', 'no one', 'noone', '-', '']);

    const round1 = (value) => Math.round(value * 10) / 10;
    const round2 = (value) => Math.round(value * 100) / 100;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const plain = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
    const label = (value, max = MAX_LABEL) => String(value ?? '').trim().slice(0, max);

    // ---------------------------------------------------------------------
    // Lo que va en el prompt
    // ---------------------------------------------------------------------

    /**
     * Datos de la jugada para el prompt: cancha, jugadores (con su nombre si se conoce), dónde
     * empiezan y gestos válidos. Claves en inglés, como el formato de respuesta.
     * @param {Object} options
     * @param {string} options.modalityId
     * @param {{players:Object<string, number[]>, ball:number[]}} options.start Primer paso del editor (metros).
     * @param {Object<string, string>} [options.names] Nombre de cada jugador ({ A1: 'Ana' }).
     * @param {{A?:string, B?:string}} [options.teams] Nombre de cada equipo.
     */
    function buildContext({ modalityId, start, names = {}, teams = {} }) {
        const id = modality.idOf(modalityId);
        const court = modality.courtMeters(id);
        const players = modality.rosterIds(id).map((pid) => {
            const entry = { id: pid, team: pid[0] };
            const name = label(names[pid], 40);
            if (name) entry.name = name;
            return entry;
        });
        const positions = {};
        modality.rosterIds(id).forEach((pid) => {
            const at = start?.players?.[pid];
            if (Array.isArray(at)) positions[pid] = at.map(round1);
        });
        const context = {
            court: { width: court.width, length: court.length, netY: court.length / 2 },
            players,
            start: { ...positions, ball: (start?.ball || [court.width / 2, court.length / 2]).map(round1) },
            skills: SKILL_KEYS
        };
        const teamA = label(teams.A, 40);
        const teamB = label(teams.B, 40);
        if (teamA || teamB) context.teams = { A: teamA || 'A', B: teamB || 'B' };
        return context;
    }

    /**
     * Ejemplo de respuesta para el prompt (un side-out: saque de B1, recepción de A1, colocación de
     * A2, remate de A1 y bote), con las posiciones de partida y la cancha de la modalidad.
     * Pasa sin avisos por fromAssistant (lo comprueba el test).
     * @param {Object} options
     * @param {string} options.modalityId
     * @param {{players:Object<string, number[]>, ball:number[]}} options.start
     * @param {{name?:string, serve?:string, reception?:string, set?:string, attack?:string, landing?:string}} [options.texts]
     */
    function buildExample({ modalityId, start, texts = {} }) {
        const court = modality.courtMeters(modalityId);
        const w = court.width;
        const length = court.length;
        const net = length / 2;
        const first = {};
        modality.rosterIds(modalityId).forEach((pid) => {
            const at = start?.players?.[pid];
            first[pid] = Array.isArray(at) ? at.map(round1) : [round1(w / 2), round1(pid[0] === 'A' ? net / 2 : net * 1.5)];
        });
        const serveX = round1(w * 0.75);
        first.B1 = [serveX, round1(length + 1)];
        const receive = [round1(w * 0.3), round1(net * 0.35)];
        const setAt = [round1(w * 0.5), round1(net - 1.5)];
        const attackAt = [round1(w * 0.45), round1(net - 1.6)];
        return {
            name: texts.name || '',
            steps: [
                { players: first, ball: [serveX, round1(length + 0.5)], by: 'B1', skill: 'Saque', text: texts.serve || '' },
                { players: { A1: receive }, ball: [receive[0], round1(receive[1] + 0.5)], by: 'A1', skill: 'Antebrazos', text: texts.reception || '' },
                { players: { A2: setAt }, ball: [setAt[0], round1(setAt[1] + 0.5)], by: 'A2', skill: 'Dedos', text: texts.set || '' },
                { players: { A1: attackAt }, ball: [attackAt[0], round1(attackAt[1] + 0.7)], by: 'A1', skill: 'Ataque', text: texts.attack || '' },
                { ball: [round1(w * 0.85), round1(length - 1.5)], by: 'none', text: texts.landing || '' }
            ]
        };
    }

    // ---------------------------------------------------------------------
    // Lo que se pega
    // ---------------------------------------------------------------------

    /** Desde la primera { o [ hasta la última } o ] que le corresponde (o hasta el final si falta). */
    function outermost(text) {
        const start = text.search(/[{[]/);
        if (start < 0) return null;
        const end = text.lastIndexOf(text[start] === '{' ? '}' : ']');
        return end > start ? text.slice(start, end + 1) : text.slice(start);
    }

    /** Arreglos que no cambian el sentido: comillas tipográficas y comas antes de } o ]. */
    const repair = (text) => text
        .replace(/[\u201C\u201D\u201E\u201F\u2033]/g, '"')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/,\s*([}\]])/g, '$1');

    /**
     * Saca el JSON de lo que se pegó: la respuesta entera del asistente, con texto o un bloque
     * ```json alrededor.
     * @param {string} text
     * @returns {{ok:true, value:*} | {ok:false, code:'empty'|'noJson'|'badJson'}}
     */
    function extractJson(text) {
        const raw = String(text ?? '').trim();
        if (!raw) return { ok: false, code: 'empty' };
        const candidates = [...raw.matchAll(/```[a-zA-Z]*\s*([\s\S]*?)```/g)].map((m) => m[1]);
        candidates.push(raw);
        let found = false;
        for (const candidate of candidates) {
            const slice = outermost(candidate);
            if (!slice) continue;
            found = true;
            for (const attempt of [slice, repair(slice)]) {
                try {
                    return { ok: true, value: JSON.parse(attempt) };
                } catch {
                    // Se prueba el arreglo o el siguiente candidato
                }
            }
        }
        return { ok: false, code: found ? 'badJson' : 'noJson' };
    }

    /** Número de la IA: número o texto numérico (no null, '' ni true, que Number() da por 0 o 1). */
    function toNumber(value) {
        if (typeof value === 'number') return value;
        if (typeof value === 'string' && value.trim() !== '') return Number(value.replace(',', '.'));
        return NaN;
    }

    /** [x, y] o { x, y } → [x, y], o null. */
    function toPosition(value) {
        let pair = null;
        if (Array.isArray(value) && value.length >= 2) pair = value;
        else if (value && typeof value === 'object') pair = [value.x, value.y];
        if (!pair) return null;
        const [x, y] = pair.map(toNumber);
        return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
    }

    /** Gesto de la IA → clave de SKILLS, o 'auto' si no se reconoce. */
    function toSkill(value) {
        if (SKILL_KEYS.includes(value)) return value;
        const key = plain(value).replace(/[\s_-]/g, '');
        if (!key) return 'auto';
        const found = Object.entries(SKILL_ALIASES).find(([, aliases]) => aliases.includes(key));
        return found ? found[0] : 'auto';
    }

    /**
     * Traductor de lo que la IA pone como jugador («A1», «a 1», «Ana», «Ana García») a su id.
     * @returns {(raw:*) => string|null}
     */
    function playerResolver(ids, names) {
        const byId = new Map(ids.map((pid) => [pid.toLowerCase(), pid]));
        const byName = new Map();
        ids.forEach((pid) => {
            const full = plain(names[pid]);
            if (!full) return;
            if (!byName.has(full)) byName.set(full, pid);
            const firstWord = full.split(' ')[0];
            if (!byName.has(firstWord)) byName.set(firstWord, pid);
        });
        return (raw) => {
            if (typeof raw !== 'string' && typeof raw !== 'number') return null;
            const compact = String(raw).replace(/[\s_.-]/g, '').toLowerCase();
            if (byId.has(compact)) return byId.get(compact);
            return byName.get(plain(raw)) || null;
        };
    }

    /** Jugadores de un paso: { A1: [x, y] } o [{ id, x, y }] / [{ id, position }]. */
    function playerEntries(value) {
        if (Array.isArray(value)) {
            return value
                .filter((item) => item && typeof item === 'object')
                .map((item) => [item.id ?? item.player ?? item.name, item.position ?? item.pos ?? item.at ?? item]);
        }
        return value && typeof value === 'object' ? Object.entries(value) : [];
    }

    /** Un punto a `gap` metros de `target`, en la dirección desde la que venía `from`. */
    function nextTo(target, from, gap) {
        const d = dist(target, from);
        if (d === 0) return [...target];
        return [round2(target[0] + ((from[0] - target[0]) / d) * gap), round2(target[1] + ((from[1] - target[1]) / d) * gap)];
    }

    /**
     * Convierte la respuesta de la IA (ya leída con extractJson) en una jugada propia.
     * @param {*} value `{ name, steps: [...] }` o directamente la lista de pasos.
     * @param {Object} options
     * @param {string} options.modalityId
     * @param {{players:Object<string, number[]>, ball:number[]}} options.start Dónde empieza cada uno (metros):
     *   quien no aparece en el primer paso se queda ahí.
     * @param {Object<string, string>} [options.names] Nombre de cada jugador, para reconocerlo.
     * @param {string} options.id Id de la jugada.
     * @param {number} [options.now]
     * @returns {{ok:true, play:Object, warnings:Array<{code:string, params?:Object}>} | {ok:false, code:'noSteps'}}
     *   Avisos: unknownPlayers (se ignoraron), clamped (posiciones fuera de la superficie), truncated (más de
     *   MAX_STEPS pasos), adjusted (quien toca estaba lejos del balón), oneStep (hace falta otro para guardarla).
     */
    function fromAssistant(value, { modalityId, start, names = {}, id, now = 0 }) {
        const mid = modality.idOf(modalityId);
        const ids = modality.rosterIds(mid);
        const court = modality.courtMeters(mid);
        const rawSteps = Array.isArray(value) ? value : value && typeof value === 'object' ? value.steps ?? value.pasos : null;
        if (!Array.isArray(rawSteps) || !rawSteps.some((step) => step && typeof step === 'object')) return { ok: false, code: 'noSteps' };

        const resolve = playerResolver(ids, names);
        const unknown = new Set();
        let clamped = false;
        let adjusted = 0;

        const inside = ([x, y]) => {
            const fixed = [round2(clamp(x, -MARGIN, court.width + MARGIN)), round2(clamp(y, -MARGIN, court.length + MARGIN))];
            if (fixed[0] !== round2(x) || fixed[1] !== round2(y)) clamped = true;
            return fixed;
        };

        const fallback = (pid) => [court.width / 2, pid[0] === 'A' ? court.length / 4 : (court.length * 3) / 4];
        let previous = {
            players: Object.fromEntries(ids.map((pid) => [pid, toPosition(start?.players?.[pid]) || fallback(pid)])),
            ball: toPosition(start?.ball) || [court.width / 2, court.length / 2]
        };

        const steps = rawSteps
            .filter((step) => step && typeof step === 'object')
            .slice(0, customPlays.MAX_STEPS)
            .map((source) => {
                // Quien no aparece se queda donde estaba
                const players = Object.fromEntries(ids.map((pid) => [pid, [...previous.players[pid]]]));
                playerEntries(source.players ?? source.jugadores).forEach(([key, raw]) => {
                    const pid = resolve(key);
                    if (!pid) {
                        if (label(key)) unknown.add(label(key));
                        return;
                    }
                    const at = toPosition(raw);
                    if (at) players[pid] = inside(at);
                });
                const rawBall = toPosition(source.ball ?? source.balon);
                const ball = rawBall ? inside(rawBall) : [...previous.ball];

                let by = 'auto';
                const rawBy = source.by ?? source.toca;
                if (rawBy === null || (typeof rawBy === 'string' && NOBODY.has(plain(rawBy)))) by = 'none';
                else if (rawBy !== undefined) {
                    by = resolve(rawBy) || 'auto';
                    if (by === 'auto' && label(rawBy)) unknown.add(label(rawBy));
                }

                // Quien toca, junto al balón (si no, la animación lo toca a distancia)
                if (by !== 'auto' && by !== 'none' && dist(players[by], ball) > TOUCH_REACH) {
                    players[by] = nextTo(ball, players[by], TOUCH_GAP);
                    adjusted += 1;
                }

                const rawText = source.text ?? source.texto;
                const step = {
                    players,
                    ball,
                    by,
                    skill: by === 'none' ? 'auto' : toSkill(source.skill ?? source.gesto),
                    text: typeof rawText === 'string' ? rawText.trim().slice(0, customPlays.MAX_TEXT) : ''
                };
                previous = step;
                return step;
            });

        const rawName = value && !Array.isArray(value) ? value.name ?? value.nombre : '';
        const play = customPlays.sanitizePlay(
            { id, name: typeof rawName === 'string' ? rawName : '', modality: mid, createdAt: now, updatedAt: now, steps },
            mid
        );

        const warnings = [];
        if (unknown.size) warnings.push({ code: 'unknownPlayers', params: { list: [...unknown].slice(0, 6).join(', ') } });
        if (clamped) warnings.push({ code: 'clamped' });
        if (rawSteps.filter((step) => step && typeof step === 'object').length > customPlays.MAX_STEPS) {
            warnings.push({ code: 'truncated', params: { max: customPlays.MAX_STEPS } });
        }
        if (adjusted) warnings.push({ code: 'adjusted', params: { count: adjusted } });
        if (play.steps.length < 2) warnings.push({ code: 'oneStep' });
        return { ok: true, play, warnings };
    }

    VP.aiPlays = Object.freeze({
        SKILL_ALIASES,
        TOUCH_REACH,
        buildContext,
        buildExample,
        extractJson,
        toSkill,
        fromAssistant
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.aiPlays;
})(typeof window !== 'undefined' ? window : globalThis);

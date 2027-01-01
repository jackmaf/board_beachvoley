/**
 * @file custom-plays.js
 * @description Jugadas propias de la Pizarra: el entrenador las arma paso a paso y luego las
 * reproduce con el mismo reproductor que las jugadas básicas.
 *
 * Una jugada propia es una lista de pasos. En cada paso el entrenador coloca a los jugadores y
 * el balón donde estarán en ese momento; el balón lo toca el jugador más cercano (o el que se
 * elija, o nadie) con el gesto que toque por el orden de toques (saque, recepción, colocación,
 * ataque, bloqueo junto a la red), o con el que se elija. Si en el último paso nadie toca el
 * balón, ese es el bote. Cada paso puede llevar una explicación.
 *
 *   { id, name, modality, createdAt, updatedAt,
 *     steps: [{ players: { A1: [x, y], … }, ball: [x, y], by: 'auto'|'none'|'A1'…,
 *               skill: 'auto'|'Saque'…, text }] }
 *
 * Las posiciones van en metros desde la esquina de la cancha (x hacia la derecha de la
 * pantalla, y desde el fondo de A), como en core/plays.js. `toPlay()` la convierte a ese
 * formato: los tiempos salen solos del vuelo del balón y de lo que corren los jugadores.
 *
 * Sin DOM ni storage: se prueba con Node (tests/custom-plays.test.js).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const plays = VP.plays;
    const modality = VP.modality;
    const { SKILLS } = VP.constants;

    const MAX_PLAYS = 40;
    const MAX_STEPS = 24;
    const MAX_NAME = 60;
    const MAX_TEXT = 200;

    /** Sin elegir, toca el balón el jugador más cercano si está a esta distancia (m). */
    const AUTO_REACH = 1.5;

    /** Velocidad de un jugador (m/s) y duración mínima de un paso (s). */
    const PLAYER_SPEED = 4.5;
    const MIN_STEP = 0.7;

    /** Segundos que sigue la jugada tras el último paso. */
    const TAIL = 1;

    /** Altura del balón en un paso en el que nadie lo toca y que no es el bote (m). */
    const FLY_Z = 1.6;

    /** Zona libre alrededor de la cancha a la que se puede llevar una ficha (m). */
    const MARGIN = 2;

    const SKILL_KEYS = SKILLS.map((skill) => skill.key);
    const round = (value) => Math.round(value * 100) / 100;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

    /** Cancha de la modalidad en metros: { width, length }. */
    const courtOf = (modalityId) => modality.courtMeters(modalityId);

    const clampToSurface = ([x, y], court) => [
        round(clamp(x, -MARGIN, court.width + MARGIN)),
        round(clamp(y, -MARGIN, court.length + MARGIN))
    ];

    // ---------------------------------------------------------------------
    // Fichas de la pizarra ↔ metros
    // ---------------------------------------------------------------------

    /**
     * Metros de una posición en unidades de pizarra.
     * @param {{x:number, y:number}} point Unidades de pizarra.
     * @param {Object} geometry `VP.board.getGeometry(modalidad)`.
     * @returns {number[]} [x, y] en metros.
     */
    const toMeters = (point, geometry) => [
        round((point.x - geometry.court.x) / VP.board.UNITS_PER_METER),
        round((point.y - geometry.court.y) / VP.board.UNITS_PER_METER)
    ];

    /** Unidades de pizarra de una posición en metros ([x, y]). */
    const toBoard = ([x, y], geometry) => ({
        x: geometry.court.x + x * VP.board.UNITS_PER_METER,
        y: geometry.court.y + y * VP.board.UNITS_PER_METER
    });

    /**
     * Paso con las fichas de la pizarra tal como están.
     * @param {Array<{id:string, x:number, y:number}>} tokens Fichas (unidades de pizarra), balón incluido.
     */
    function stepFromTokens(tokens, geometry) {
        const players = {};
        let ball = [0, 0];
        tokens.forEach((token) => {
            if (token.id === 'ball') ball = toMeters(token, geometry);
            else players[token.id] = toMeters(token, geometry);
        });
        return { players, ball, by: 'auto', skill: 'auto', text: '' };
    }

    // ---------------------------------------------------------------------
    // Edición (todo devuelve una jugada nueva: la vista guarda el deshacer)
    // ---------------------------------------------------------------------

    /**
     * Jugada nueva con un primer paso: las fichas de la pizarra en su sitio.
     * @param {{id:string, modality:string, tokens:Array, geometry:Object, now:number}} options
     */
    function createPlay({ id, modality: modalityId, tokens, geometry, now }) {
        return { id, name: '', modality: modality.idOf(modalityId), createdAt: now, updatedAt: now, steps: [stepFromTokens(tokens, geometry)] };
    }

    /**
     * Añade un paso detrás de `index` copiando sus posiciones (el entrenador sólo mueve lo que cambia).
     * @returns {Object} La jugada con el paso nuevo (o la misma si ya tiene MAX_STEPS).
     */
    function addStep(play, index) {
        if (play.steps.length >= MAX_STEPS) return play;
        const base = play.steps[index] || play.steps[play.steps.length - 1];
        const copy = {
            players: Object.fromEntries(Object.entries(base.players).map(([pid, pos]) => [pid, [...pos]])),
            ball: [...base.ball],
            by: 'auto',
            skill: 'auto',
            text: ''
        };
        const steps = [...play.steps];
        steps.splice(index + 1, 0, copy);
        return { ...play, steps };
    }

    /** Quita un paso (siempre queda al menos uno). */
    function removeStep(play, index) {
        if (play.steps.length <= 1) return play;
        return { ...play, steps: play.steps.filter((_, i) => i !== index) };
    }

    /** Cambia campos de un paso ({ players, ball, by, skill, text }). */
    function updateStep(play, index, changes) {
        return { ...play, steps: play.steps.map((step, i) => (i === index ? { ...step, ...changes } : step)) };
    }

    // ---------------------------------------------------------------------
    // Quién toca y con qué gesto
    // ---------------------------------------------------------------------

    /** Jugador más cercano al balón, si está a AUTO_REACH o menos. */
    function nearestPlayer(step) {
        let best = null;
        let bestDistance = AUTO_REACH;
        Object.entries(step.players).forEach(([id, pos]) => {
            const d = dist(pos, step.ball);
            if (d <= bestDistance) {
                best = id;
                bestDistance = d;
            }
        });
        return best;
    }

    /**
     * Quién toca el balón y con qué gesto en cada paso (resolviendo los «auto»), y si el
     * último paso es el bote.
     *  - Gesto automático: el primer toque desde detrás de la línea de fondo es el saque; junto
     *    a la red, justo después de un toque rival, el bloqueo; si no, el 1.º, 2.º y 3.º toque de
     *    cada lado son recepción o defensa (antebrazos), colocación (dedos) y ataque.
     * @returns {Array<{by:string|null, skill:string|null, landing:boolean}>}
     */
    function resolveSteps(play) {
        const court = courtOf(play.modality);
        const netY = court.length / 2;
        let lastTeam = null;
        let count = 0;
        let touched = false;
        return play.steps.map((step, index) => {
            const last = index === play.steps.length - 1;
            let by = null;
            if (step.by === 'auto') by = nearestPlayer(step);
            else if (step.by !== 'none' && step.players[step.by]) by = step.by;
            if (!by) return { by: null, skill: null, landing: last && index > 0 };

            const team = by[0];
            let skill = SKILL_KEYS.includes(step.skill) ? step.skill : null;
            if (!skill) {
                const depth = team === 'A' ? netY - step.ball[1] : step.ball[1] - netY;
                if (!touched && depth >= netY - 0.3) skill = 'Saque';
                else if (lastTeam && lastTeam !== team && Math.abs(step.ball[1] - netY) <= 0.8) skill = 'Bloqueo';
                else {
                    const n = lastTeam === team ? count + 1 : 1;
                    skill = n === 1 ? 'Antebrazos' : n === 2 ? 'Dedos' : 'Ataque';
                }
            }
            count = lastTeam === team ? count + 1 : 1;
            lastTeam = team;
            touched = true;
            return { by, skill, landing: false };
        });
    }

    // ---------------------------------------------------------------------
    // A jugada animada (formato de core/plays.js)
    // ---------------------------------------------------------------------

    /**
     * Convierte una jugada propia al formato del reproductor. Cada paso dura lo que tarde el
     * balón en llegar (vuelo de su gesto) o lo que tarde en colocarse el jugador que más corre.
     * @returns {Object} Jugada con `custom: true`, `name`, `court` y `texts` (la explicación de cada paso).
     */
    function toPlay(play) {
        const court = courtOf(play.modality);
        const resolved = resolveSteps(play);
        const times = [0];
        play.steps.forEach((step, i) => {
            if (i === 0) return;
            const previous = play.steps[i - 1];
            const ballMeters = dist(previous.ball, step.ball);
            const flight = resolved[i - 1].by ? plays.flightTime(resolved[i - 1].skill, ballMeters) : ballMeters / 8 + 0.4;
            const run = Math.max(0, ...Object.keys(step.players).map((id) => dist(previous.players[id] || step.players[id], step.players[id]) / PLAYER_SPEED + 0.2));
            const moved = ballMeters > 0.05 ? flight : 0;
            times.push(round(times[i - 1] + Math.max(MIN_STEP, moved, run)));
        });
        const end = times[times.length - 1];
        const duration = round(end + TAIL);

        const ids = Object.keys(play.steps[0].players).sort((a, b) => a[0].localeCompare(b[0]) || Number(a.slice(1)) - Number(b.slice(1)));
        const players = ids.map((id) => ({
            id,
            team: id[0],
            role: 'custom',
            track: play.steps.map((step, i) => [times[i], ...(step.players[id] || play.steps[0].players[id])])
        }));
        const ball = play.steps.map((step, i) => {
            const { by, skill, landing } = resolved[i];
            if (landing) return { t: times[i], at: [...step.ball, 0] };
            if (!by) return { t: times[i], at: [...step.ball, FLY_Z], by: null, skill: null };
            return { t: times[i], at: [...step.ball, plays.CONTACT_Z[skill]], by, skill };
        });
        const phases = times.map((time, i) => [time, i < times.length - 1 ? times[i + 1] : duration]);

        return {
            id: play.id,
            custom: true,
            name: play.name,
            modality: play.modality,
            court: { width: court.width, length: court.length },
            duration,
            winner: null,
            players,
            ball,
            phases,
            texts: play.steps.map((step) => step.text || '')
        };
    }

    // ---------------------------------------------------------------------
    // Lo guardado
    // ---------------------------------------------------------------------

    const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
    const position = (value) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);

    /**
     * Repara una jugada guardada: posiciones dentro de la superficie, jugadores de la
     * modalidad (un jugador que falta en un paso se queda donde estaba en el anterior),
     * textos acotados. @returns {Object|null} null si no se puede aprovechar.
     */
    function sanitizePlay(raw, modalityId) {
        if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !Array.isArray(raw.steps) || !raw.steps.length) return null;
        const id = modality.idOf(modalityId);
        const court = courtOf(id);
        const ids = modality.rosterIds(id);
        const fallback = (pid) => [court.width / 2, pid[0] === 'A' ? court.length / 4 : (court.length * 3) / 4];
        let previous = null;
        const steps = raw.steps.slice(0, MAX_STEPS).map((step) => {
            const source = step && typeof step === 'object' ? step : {};
            const players = {};
            ids.forEach((pid) => {
                const pos = source.players?.[pid];
                players[pid] = position(pos) ? clampToSurface(pos, court) : previous ? [...previous.players[pid]] : fallback(pid);
            });
            const ball = position(source.ball) ? clampToSurface(source.ball, court) : previous ? [...previous.ball] : [court.width / 2, court.length / 2];
            const by = source.by === 'none' || ids.includes(source.by) ? source.by : 'auto';
            const skill = SKILL_KEYS.includes(source.skill) ? source.skill : 'auto';
            previous = { players, ball, by, skill, text: text(source.text, MAX_TEXT) };
            return previous;
        });
        const createdAt = Number.isFinite(raw.createdAt) ? raw.createdAt : 0;
        return {
            id: raw.id.slice(0, 40),
            name: text(raw.name, MAX_NAME),
            modality: id,
            createdAt,
            updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : createdAt,
            steps
        };
    }

    /** Lista guardada de una modalidad, reparada (sin repetidos y como mucho MAX_PLAYS). */
    function sanitizeList(raw, modalityId) {
        if (!Array.isArray(raw)) return [];
        const seen = new Set();
        return raw
            .map((item) => sanitizePlay(item, modalityId))
            .filter((item) => item && !seen.has(item.id) && seen.add(item.id))
            .slice(0, MAX_PLAYS);
    }

    /**
     * Guarda (o reemplaza) una jugada en la lista, la más reciente primero.
     * @returns {{list:Array, ok:boolean}} ok = false si ya hay MAX_PLAYS y la jugada es nueva.
     */
    function upsert(list, play) {
        const exists = list.some((item) => item.id === play.id);
        if (!exists && list.length >= MAX_PLAYS) return { list, ok: false };
        return { list: [play, ...list.filter((item) => item.id !== play.id)], ok: true };
    }

    const removePlay = (list, id) => list.filter((item) => item.id !== id);

    VP.customPlays = Object.freeze({
        MAX_PLAYS,
        MAX_STEPS,
        MAX_NAME,
        MAX_TEXT,
        AUTO_REACH,
        toMeters,
        toBoard,
        stepFromTokens,
        createPlay,
        addStep,
        removeStep,
        updateStep,
        resolveSteps,
        toPlay,
        sanitizePlay,
        sanitizeList,
        upsert,
        removePlay
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.customPlays;
})(typeof window !== 'undefined' ? window : globalThis);

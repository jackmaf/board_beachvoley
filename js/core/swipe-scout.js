/**
 * @file swipe-scout.js
 * @description Deducciones del Scout por gesto (vista «Swipe»).
 *
 * El usuario desliza el dedo desde donde se GOLPEÓ el balón hasta donde CAYÓ.
 * Con esas dos posiciones (en % de la cancha, igual que `coordenadas`) se
 * propone todo lo demás, para que registrar un rally sea «gesto + un toque»:
 *
 *   origen (y < 50 → mitad del equipo A) ──▶ equipo que ejecuta
 *   destino dentro y en campo rival       ──▶ punto
 *   destino fuera o en su propio campo    ──▶ error (fuera / red)
 *   origen detrás de su línea de fondo    ──▶ saque
 *
 * Son SUGERENCIAS: la vista las muestra preseleccionadas y el usuario puede
 * corregirlas antes de elegir al jugador. Sin DOM: se prueba con Node.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { ACTION, COURT_METERS, DEFAULT_SKILL } = VP.constants;
    const modality = VP.modality;

    /** Un desplazamiento menor que esto (en metros reales) es un toque, no un gesto. */
    const MIN_SWIPE_METERS = 0.75;

    /** Letras máximas de la etiqueta de un jugador antes de rendirse y usar «A1». */
    const MAX_LABEL_LENGTH = 3;

    /** Gesto que se propone cuando el golpe sale de detrás de la línea de fondo. */
    const SERVE_SKILL = 'Saque';

    /**
     * Motivo de la sugerencia de punto/error (la vista lo traduce):
     *  - 'in-opponent': cayó dentro del campo rival → punto
     *  - 'out':         cayó fuera de las líneas → error
     *  - 'own-side':    se quedó en su propio campo (red) → error
     * @typedef {'in-opponent'|'out'|'own-side'} LandingReason
     */

    /**
     * @typedef {Object} SwipeSuggestion
     * @property {boolean} isSwipe        false si fue un simple toque (no hay dirección)
     * @property {'A'|'B'} team           Equipo que ejecuta (mitad donde empieza el gesto)
     * @property {'punto'|'error'} actionType
     * @property {string} actionDetail    Gesto técnico propuesto
     * @property {LandingReason} reason
     * @property {number} meters          Longitud de la trayectoria en metros reales
     */

    /** Mitad de la cancha de una posición: arriba (y < 50) juega A, abajo B. */
    const sideOf = (point) => (point.y < 50 ? 'A' : 'B');

    const isInside = (point) => point.x >= 0 && point.x <= 100 && point.y >= 0 && point.y <= 100;

    /** ¿Está detrás de la línea de fondo de ese equipo (zona de saque)? */
    const isBehindBaseline = (point, team) => (team === 'A' ? point.y < 0 : point.y > 100);

    /**
     * Distancia en metros reales entre dos posiciones en % de la cancha
     * (en playa el ancho son 8 m y el largo 16 m, así que un % no vale lo mismo en cada eje).
     * @param {{width:number, length:number}} [court] Medidas de la cancha (por defecto, playa).
     */
    function distanceMeters(from, to, court = COURT_METERS) {
        const dx = ((to.x - from.x) / 100) * court.width;
        const dy = ((to.y - from.y) / 100) * court.length;
        return Math.hypot(dx, dy);
    }

    /**
     * Propone equipo, punto/error y gesto a partir de un gesto en la cancha.
     * @param {{x:number, y:number}} start Donde se golpeó (en % de la cancha; puede salir de 0-100).
     * @param {{x:number, y:number}} end   Donde cayó.
     * @param {{width:number, length:number}} [court] Medidas de la cancha de la modalidad.
     * @returns {SwipeSuggestion}
     */
    function suggest(start, end, court) {
        const team = sideOf(start);
        const meters = distanceMeters(start, end, court);

        let reason;
        if (!isInside(end)) reason = 'out';
        else if (sideOf(end) === team) reason = 'own-side';
        else reason = 'in-opponent';

        return {
            isSwipe: meters >= MIN_SWIPE_METERS,
            team,
            actionType: reason === 'in-opponent' ? ACTION.POINT : ACTION.ERROR,
            actionDetail: isBehindBaseline(start, team) ? SERVE_SKILL : DEFAULT_SKILL,
            reason,
            meters
        };
    }

    /**
     * Etiqueta corta de cada jugador para marcar quién hizo cada trayectoria:
     * la inicial de su nombre («Ana» → «A»). Si dos jugadores comparten inicial
     * se alargan todas las etiquetas lo justo para distinguirlos («An» / «Al»);
     * con nombres idénticos o vacíos se usa el identificador («A1»).
     * Un jugador con dorsal (`nA1`…, voleibol de piso) lleva su número («7»), que ya
     * lo identifica en la cancha; el resto se distingue entre sí por las iniciales.
     * @param {Object} config Configuración del partido (pA1…pAn, pB1…pBn y dorsales nA1…).
     * @param {string[]} [ids] Jugadores a etiquetar (por defecto, los de la modalidad de `config`).
     * @returns {Record<string, string>} { A1: 'A', A2: 'B', B1: 'C', B2: 'D' }
     */
    function playerLabels(config, ids = modality.rosterIds(config || {})) {
        const source = config || {};
        const clean = (value) => Array.from(String(value || '').toUpperCase()).filter((ch) => /[\p{L}\p{N}]/u.test(ch));
        const fixed = {};
        ids.forEach((id) => {
            const jersey = clean(source[`n${id}`]);
            if (jersey.length) fixed[id] = jersey.slice(0, MAX_LABEL_LENGTH).join('');
        });
        const named = ids.filter((id) => !(id in fixed));
        const letters = named.map((id) => clean(source[`p${id}`]));
        for (let length = 1; length <= MAX_LABEL_LENGTH; length++) {
            const labels = letters.map((chars, i) => (chars.length ? chars.slice(0, length).join('') : named[i]));
            if (new Set(labels).size === named.length) {
                return { ...fixed, ...Object.fromEntries(named.map((id, i) => [id, labels[i]])) };
            }
        }
        return { ...fixed, ...Object.fromEntries(named.map((id) => [id, id])) };
    }

    VP.swipeScout = Object.freeze({ MIN_SWIPE_METERS, suggest, distanceMeters, playerLabels });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.swipeScout;
})(typeof window !== 'undefined' ? window : globalThis);

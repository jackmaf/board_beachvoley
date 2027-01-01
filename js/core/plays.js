/**
 * @file plays.js
 * @description Jugadas animadas de la Pizarra (modo «Jugadas»): biblioteca de jugadas
 * básicas de vóley playa y las funciones puras que las animan y las validan.
 *
 * Cada jugada se describe en METROS sobre la cancha, con la altura del balón, para que
 * el mismo dato sirva a la pizarra 2D de hoy y a una posible vista 3D más adelante:
 *  - x: de 0 a 8, de la banda izquierda a la derecha de la pantalla.
 *  - y: de 0 a 16, desde la línea de fondo del equipo A (arriba) hasta la del B (abajo).
 *    La red está en y = 8. Se puede salir hasta 2 m (la zona libre de la pizarra).
 *  - z: altura en metros (sólo el balón).
 *
 * Una jugada tiene:
 *  - players: cada jugador con su equipo, su papel (`role`, se traduce en `plays.roles.*`)
 *    y su recorrido (`track`): puntos [t, x, y], o [t, x, y, gesto] cuando hace un gesto
 *    SIN tocar el balón (saltar al bloqueo, lanzarse a defender).
 *  - ball: los toques en orden, { t, at: [x, y, z], by, skill, arc? }, y, si el punto se
 *    acaba, el bote final { t, at: [x, y, 0] } sin `by`.
 *  - phases: [inicio, fin] de cada paso. El título y la explicación están en los
 *    diccionarios (`plays.items.<id>.phaseN` / `captionN`): el núcleo no traduce.
 *  - winner: quién gana el punto ('A' | 'B'), o null si la jugada acaba con el balón vivo.
 *
 * Entre dos puntos del recorrido cada jugador acelera y frena con suavidad. El balón va a
 * velocidad constante y su altura sigue una parábola (`arc`) que sube lo necesario para
 * pasar la red cuando el tramo la cruza.
 *
 * Sin DOM: se prueba con Node (tests/plays.test.js), que además valida cada jugada contra
 * las reglas (3 toques, nadie toca dos veces seguidas, quién gana el punto…).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { SKILLS } = VP.constants;

    /** Las jugadas son de playa 2×2: cancha de 8 × 16 m con la red en el centro. */
    const MODALITY = 'beach-2';
    const COURT = Object.freeze({ width: 8, length: 16 });
    const NET_Y = COURT.length / 2;

    /** Zona libre alrededor de la cancha hasta la que pueden llegar jugadores y balón (m). */
    const MARGIN = 2;

    /** Altura de la red (m): femenina y masculina. Por defecto el balón pasa la más alta. */
    const NET_HEIGHTS = Object.freeze({ F: 2.24, M: 2.43 });

    /** Lo que el balón (radio ≈ 0,1 m) debe sobrar por encima de la red al cruzarla. */
    const NET_MARGIN = 0.15;

    /**
     * Cuánto sube la parábola en el centro de cada tramo, además de la recta entre sus
     * dos alturas (m). Un remate va casi recto; una recepción, alta.
     */
    const ARCS = Object.freeze({
        straight: 0,
        spike: 0.15,
        rebound: 0.4,
        low: 0.6,
        float: 1,
        shot: 1.5,
        set: 1.6,
        pass: 2.2
    });

    /** Arco de cada gesto cuando el toque no dice otro. */
    const SKILL_ARC = Object.freeze({
        Saque: 'float',
        Antebrazos: 'pass',
        Dedos: 'set',
        Toque: 'shot',
        Garrita: 'shot',
        Ataque: 'spike',
        Bloqueo: 'rebound'
    });

    /**
     * Altura típica del balón al tocarlo con cada gesto (m). La usan las jugadas que se arman
     * solas: las reconstruidas en Stats (core/rally-replay.js) y las propias (core/custom-plays.js).
     */
    const CONTACT_Z = Object.freeze({ Saque: 2.8, Antebrazos: 0.8, Dedos: 2.2, Ataque: 3, Toque: 2.9, Garrita: 2.9, Bloqueo: 3 });

    /** Vuelo típico del balón tras cada gesto: [segundos, metros a los que corresponde]. */
    const FLIGHT = Object.freeze({
        Saque: Object.freeze([2, 13]),
        Antebrazos: Object.freeze([1.8, 4]),
        Dedos: Object.freeze([1.3, 2.5]),
        Ataque: Object.freeze([0.9, 8]),
        Toque: Object.freeze([1.5, 8]),
        Garrita: Object.freeze([1.4, 7]),
        Bloqueo: Object.freeze([0.9, 3])
    });

    /**
     * Segundos de vuelo del balón tras un gesto que recorre `meters` (el de referencia más o
     * menos un 50 %: un remate largo tarda algo más que uno corto).
     */
    function flightTime(skill, meters) {
        const [seconds, reference] = FLIGHT[skill] || [1.2, 5];
        return seconds * Math.min(1.5, Math.max(0.75, meters / reference));
    }

    /** Segundos antes y después de un gesto en los que el jugador lo muestra. */
    const SKILL_WINDOW = Object.freeze({ before: 0.35, after: 0.6 });

    /** Duración (s) del destello de cada toque. */
    const CONTACT_FLASH = 0.35;

    /**
     * En la pizarra 2D el balón se dibuja desplazado hacia arriba de la pantalla según su
     * altura (como visto desde detrás de la línea de fondo de B) y su sombra se queda en el
     * suelo: así se ve lo alto que va. Metros de pantalla por metro de altura.
     */
    const HEIGHT_LIFT = 0.32;

    /** Distancia máxima (m) entre el jugador y el balón en el momento de tocarlo. */
    const CONTACT_REACH = 1;

    const SKILL_KEYS = SKILLS.map((skill) => skill.key);

    // ---------------------------------------------------------------------
    // Biblioteca
    // ---------------------------------------------------------------------

    /**
     * Jugadas básicas, en orden didáctico: tres formas de atacar en recepción (K1), el
     * saque, tres del sistema de bloqueo y defensa, y el contraataque tras sacar (K2).
     * A juega arriba y B abajo, como en el resto de la app. Los jugadores de A miran hacia
     * abajo: su izquierda es la x alta.
     */
    const PLAYS = Object.freeze([
        {
            id: 'k1Cross',
            modality: MODALITY,
            duration: 7.2,
            winner: 'A',
            players: [
                { id: 'A1', team: 'A', role: 'receiver', track: [[0, 6, 3.6], [2, 5.8, 2.9], [3.9, 6.4, 4.4], [5.3, 5.9, 6.9], [7.2, 5.8, 6.6]] },
                { id: 'A2', team: 'A', role: 'setter', track: [[0, 2, 3.6], [2, 3.3, 5.4], [3.9, 4.1, 6.4], [5.3, 3.9, 6], [7.2, 3.6, 5.6]] },
                { id: 'B1', team: 'B', role: 'server', track: [[0, 2.5, 16.8], [1.2, 2.7, 15.2], [3.9, 3.8, 13.4], [5.3, 3.9, 13.2], [6.2, 2.2, 14.3, 'Antebrazos'], [7.2, 2.1, 14.4]] },
                { id: 'B2', team: 'B', role: 'blocker', track: [[0, 4.2, 9], [3.9, 5.4, 8.8], [5.3, 6.4, 8.5, 'Bloqueo'], [6.2, 6.2, 8.9], [7.2, 6, 9.2]] }
            ],
            ball: [
                { t: 0, at: [2.6, 16.4, 2.8], by: 'B1', skill: 'Saque' },
                { t: 2, at: [5.8, 3.2, 0.8], by: 'A1', skill: 'Antebrazos' },
                { t: 3.9, at: [4.2, 6.8, 2.2], by: 'A2', skill: 'Dedos' },
                { t: 5.3, at: [5.8, 7.3, 3], by: 'A1', skill: 'Ataque' },
                { t: 6.2, at: [1, 15, 0] }
            ],
            phases: [[0, 2.2], [2.2, 4.4], [4.4, 7.2]]
        },
        {
            id: 'lineShot',
            modality: MODALITY,
            duration: 7.4,
            winner: 'A',
            players: [
                { id: 'A1', team: 'A', role: 'receiver', track: [[0, 6.2, 3.5], [2, 6, 2.9], [3.9, 6.9, 4.5], [5.2, 6.7, 6.9], [7.4, 6.6, 6.6]] },
                { id: 'A2', team: 'A', role: 'setter', track: [[0, 1.8, 3.6], [2, 3.6, 5.4], [3.9, 5, 6.5], [5.2, 4.6, 6.1], [7.4, 4.3, 5.8]] },
                { id: 'B1', team: 'B', role: 'server', track: [[0, 5.5, 16.8], [1.2, 5.2, 15.2], [3.9, 3.6, 13], [5.2, 2.8, 12.6], [6.6, 5.8, 14, 'Antebrazos'], [7.4, 6, 14.2]] },
                { id: 'B2', team: 'B', role: 'blocker', track: [[0, 4, 9], [3.9, 5.6, 8.8], [5.2, 6, 8.5, 'Bloqueo'], [6.4, 6, 8.9], [7.4, 5.8, 9.2]] }
            ],
            ball: [
                { t: 0, at: [5.4, 16.4, 2.7], by: 'B1', skill: 'Saque' },
                { t: 2, at: [6, 3.3, 0.8], by: 'A1', skill: 'Antebrazos' },
                { t: 3.9, at: [5.1, 6.9, 2.3], by: 'A2', skill: 'Dedos' },
                { t: 5.2, at: [6.6, 7.3, 2.95], by: 'A1', skill: 'Toque' },
                { t: 6.9, at: [7.4, 15.2, 0] }
            ],
            phases: [[0, 2.1], [2.1, 4.3], [4.3, 7.4]]
        },
        {
            id: 'cutShot',
            modality: MODALITY,
            duration: 7,
            winner: 'A',
            players: [
                { id: 'A1', team: 'A', role: 'receiver', track: [[0, 6, 3.6], [2, 5.6, 2.9], [3.9, 6.2, 4.5], [5.2, 5.5, 7], [7, 5.4, 6.7]] },
                { id: 'A2', team: 'A', role: 'setter', track: [[0, 2, 3.7], [2, 3.4, 5.4], [3.9, 4.5, 6.5], [5.2, 4.1, 6.1], [7, 3.8, 5.8]] },
                { id: 'B1', team: 'B', role: 'server', track: [[0, 2.2, 16.8], [1.2, 2.5, 15.2], [3.9, 3.2, 13.8], [5.2, 3, 13.9], [6.3, 2.2, 11.2, 'Antebrazos'], [7, 2.1, 11]] },
                { id: 'B2', team: 'B', role: 'blocker', track: [[0, 4.5, 9], [3.9, 5.4, 8.8], [5.2, 5.9, 8.5, 'Bloqueo'], [6.3, 5.7, 8.9], [7, 5.5, 9.2]] }
            ],
            ball: [
                { t: 0, at: [2.3, 16.4, 2.7], by: 'B1', skill: 'Saque' },
                { t: 2, at: [5.6, 3.3, 0.8], by: 'A1', skill: 'Antebrazos' },
                { t: 3.9, at: [4.6, 6.9, 2.2], by: 'A2', skill: 'Dedos' },
                { t: 5.2, at: [5.4, 7.4, 2.95], by: 'A1', skill: 'Toque', arc: 'low' },
                { t: 6.3, at: [1.2, 9.8, 0] }
            ],
            phases: [[0, 2.1], [2.1, 4.3], [4.3, 7]]
        },
        {
            id: 'seamServe',
            modality: MODALITY,
            duration: 4.4,
            winner: 'B',
            players: [
                { id: 'A1', team: 'A', role: 'passer', track: [[0, 6, 3.6], [1.6, 5.1, 3.4], [2.4, 4.9, 3.4], [4.4, 4.9, 3.4]] },
                { id: 'A2', team: 'A', role: 'passer', track: [[0, 2, 3.6], [1.6, 2.9, 3.5], [2.5, 3.3, 3.6, 'Antebrazos'], [4.4, 3.2, 3.7]] },
                { id: 'B1', team: 'B', role: 'server', track: [[0, 4.6, 16.8], [1.2, 4.5, 15.4], [4.4, 4.2, 13.6]] },
                { id: 'B2', team: 'B', role: 'blocker', track: [[0, 4, 9], [4.4, 4, 9.2]] }
            ],
            ball: [
                { t: 0, at: [4.5, 16.4, 2.8], by: 'B1', skill: 'Saque' },
                { t: 2.4, at: [4, 3.4, 0] }
            ],
            phases: [[0, 1.2], [1.2, 2.5], [2.5, 4.4]]
        },
        {
            id: 'blockSignal',
            modality: MODALITY,
            duration: 8.4,
            winner: null,
            players: [
                { id: 'A1', team: 'A', role: 'receiver', track: [[0, 6, 3.5], [2, 5.8, 2.9], [3.9, 6.3, 4.5], [5.2, 5.7, 7], [8.4, 5.6, 6.6]] },
                { id: 'A2', team: 'A', role: 'setter', track: [[0, 2, 3.6], [2, 3.4, 5.4], [3.9, 4.3, 6.5], [5.2, 4, 6.1], [8.4, 3.7, 5.6]] },
                { id: 'B1', team: 'B', role: 'server', track: [[0, 3, 16.8], [1.2, 3.2, 15.2], [3.9, 2.8, 13.4], [5.2, 2.4, 13.2], [5.9, 2.3, 13.4], [8.4, 2.6, 12.6]] },
                { id: 'B2', team: 'B', role: 'blockerSetter', track: [[0, 4, 8.8], [3.9, 5.4, 8.8], [5.2, 6.1, 8.5, 'Bloqueo'], [6.2, 5.6, 9.2], [7.9, 3.7, 10], [8.4, 3.7, 10]] }
            ],
            ball: [
                { t: 0, at: [3, 16.4, 2.7], by: 'B1', skill: 'Saque' },
                { t: 2, at: [5.8, 3.3, 0.8], by: 'A1', skill: 'Antebrazos' },
                { t: 3.9, at: [4.4, 6.9, 2.2], by: 'A2', skill: 'Dedos' },
                { t: 5.2, at: [5.6, 7.4, 3], by: 'A1', skill: 'Ataque' },
                { t: 5.9, at: [2.3, 13, 0.5], by: 'B1', skill: 'Antebrazos' },
                { t: 7.9, at: [3.6, 9.6, 2.2], by: 'B2', skill: 'Dedos' }
            ],
            phases: [[0, 2.1], [2.1, 4.5], [4.5, 8.4]]
        },
        {
            id: 'blockPoint',
            modality: MODALITY,
            duration: 7.4,
            winner: 'B',
            players: [
                { id: 'A1', team: 'A', role: 'receiver', track: [[0, 6.2, 3.5], [2.1, 6, 3], [4, 6.4, 4.5], [5.3, 5.7, 7], [7.4, 5.6, 6.7]] },
                { id: 'A2', team: 'A', role: 'setter', track: [[0, 1.8, 3.6], [2.1, 3.4, 5.4], [4, 4.3, 6.5], [5.3, 4.2, 6], [6.5, 4.2, 5.4, 'Antebrazos'], [7.4, 4.1, 5.4]] },
                { id: 'B1', team: 'B', role: 'server', track: [[0, 4.2, 16.8], [1.2, 4, 15.2], [4, 3.2, 13.4], [7.4, 3, 13.2]] },
                { id: 'B2', team: 'B', role: 'blocker', track: [[0, 4, 9], [4, 5, 8.8], [5.3, 5.6, 8.5, 'Bloqueo'], [5.55, 5.6, 8.4], [7.4, 5.4, 9]] }
            ],
            ball: [
                { t: 0, at: [4.2, 16.4, 2.8], by: 'B1', skill: 'Saque' },
                { t: 2.1, at: [6, 3.4, 0.8], by: 'A1', skill: 'Antebrazos' },
                { t: 4, at: [4.4, 6.9, 2.2], by: 'A2', skill: 'Dedos' },
                { t: 5.3, at: [5.6, 7.4, 3], by: 'A1', skill: 'Ataque' },
                { t: 5.55, at: [5.6, 8, 3], by: 'B2', skill: 'Bloqueo' },
                { t: 6.5, at: [5.2, 6.5, 0] }
            ],
            phases: [[0, 2.3], [2.3, 4.6], [4.6, 7.4]]
        },
        {
            id: 'pullBlock',
            modality: MODALITY,
            duration: 7,
            winner: 'A',
            players: [
                { id: 'A1', team: 'A', role: 'receiver', track: [[0, 6, 3.5], [2, 5.7, 2.9], [3.9, 6.3, 4.5], [5.2, 5.6, 7], [7, 5.5, 6.7]] },
                { id: 'A2', team: 'A', role: 'setter', track: [[0, 2, 3.6], [2, 3.4, 5.4], [3.9, 4.4, 6.5], [5.2, 4.1, 6.1], [7, 3.8, 5.7]] },
                { id: 'B1', team: 'B', role: 'server', track: [[0, 5, 16.8], [1.2, 5, 15.2], [3.9, 6, 13.6], [5.2, 6.4, 13.2], [6.1, 5, 14.4, 'Antebrazos'], [7, 4.9, 14.5]] },
                { id: 'B2', team: 'B', role: 'pull', track: [[0, 4, 9], [3.9, 5.4, 8.7], [5.2, 2.8, 11.2], [6.1, 2.9, 11.6], [7, 3, 11.6]] }
            ],
            ball: [
                { t: 0, at: [4.9, 16.4, 2.7], by: 'B1', skill: 'Saque' },
                { t: 2, at: [5.7, 3.3, 0.8], by: 'A1', skill: 'Antebrazos' },
                { t: 3.9, at: [4.5, 6.9, 2.2], by: 'A2', skill: 'Dedos' },
                { t: 5.2, at: [5.5, 7.4, 3], by: 'A1', skill: 'Ataque' },
                { t: 6.1, at: [3.6, 15, 0] }
            ],
            phases: [[0, 2.1], [2.1, 4.3], [4.3, 7]]
        },
        {
            id: 'k2Counter',
            modality: MODALITY,
            duration: 7.2,
            winner: 'A',
            players: [
                { id: 'A1', team: 'A', role: 'blockerSetter', track: [[0, 3.2, 7.5], [1.4, 1.7, 7.5, 'Bloqueo'], [2.2, 2.4, 7], [4, 4.1, 6.2], [5.4, 4, 5.8], [7.2, 3.8, 5.6]] },
                { id: 'A2', team: 'A', role: 'defenderAttacker', track: [[0, 4.6, 3.6], [1.4, 5.2, 3.3], [2.1, 5.4, 3.2], [4, 6.2, 4.6], [5.4, 5.8, 6.9], [7.2, 5.7, 6.6]] },
                { id: 'B1', team: 'B', role: 'attacker', track: [[0, 2, 11.2], [1.4, 2, 9.1], [2.6, 2.2, 9.8], [4, 4.4, 9.2], [5.4, 5, 8.5, 'Bloqueo'], [6.3, 5, 8.9], [7.2, 4.9, 9.2]] },
                { id: 'B2', team: 'B', role: 'setter', track: [[0, 4, 9.6], [1.4, 3.7, 10.2], [3, 3.4, 12.2], [5.4, 3.4, 13], [6.3, 5.6, 14.3, 'Antebrazos'], [7.2, 5.7, 14.4]] }
            ],
            ball: [
                { t: 0, at: [4, 9.2, 2.2], by: 'B2', skill: 'Dedos' },
                { t: 1.4, at: [2.2, 8.7, 3], by: 'B1', skill: 'Ataque' },
                { t: 2.1, at: [5.4, 3.6, 0.5], by: 'A2', skill: 'Antebrazos' },
                { t: 4, at: [4.2, 6.6, 2.2], by: 'A1', skill: 'Dedos' },
                { t: 5.4, at: [5.9, 7.3, 3], by: 'A2', skill: 'Ataque' },
                { t: 6.3, at: [7.1, 15.1, 0] }
            ],
            phases: [[0, 2.3], [2.3, 4.5], [4.5, 7.2]]
        }
    ].map(deepFreeze));

    function deepFreeze(value) {
        if (value && typeof value === 'object') {
            Object.values(value).forEach(deepFreeze);
            Object.freeze(value);
        }
        return value;
    }

    /** Papeles que usan las jugadas (se traducen en `plays.roles.*`). */
    const ROLES = Object.freeze([...new Set(PLAYS.flatMap((play) => play.players.map((p) => p.role)))]);

    /**
     * Jugadas de una modalidad (por ahora sólo hay de playa 2×2).
     * @param {string|Object} [source] Id de modalidad o dato que la lleve (sin ella, playa 2×2).
     * @returns {Object[]}
     */
    const list = (source) => PLAYS.filter((play) => play.modality === VP.modality.idOf(source));

    /** @returns {Object|null} La jugada con ese id. */
    const get = (id) => PLAYS.find((play) => play.id === id) || null;

    // ---------------------------------------------------------------------
    // Animación
    // ---------------------------------------------------------------------

    /** Interpolación exacta en los extremos (u = 1 da b sin error de redondeo: el balón cae justo en cada toque). */
    const lerp = (a, b, u) => a * (1 - u) + b * u;

    /** Arranca y frena con suavidad (un jugador no se mueve a velocidad constante). */
    const ease = (u) => u * u * (3 - 2 * u);

    const playerOf = (play, id) => play.players.find((p) => p.id === id) || null;

    /** @returns {'A'|'B'|null} Equipo de un jugador de la jugada. */
    const teamOf = (play, id) => playerOf(play, id)?.team || null;

    const other = (team) => (team === 'A' ? 'B' : 'A');

    /**
     * Dónde está un jugador en el instante t (antes del primer punto, en el primero; después
     * del último, en el último).
     * @returns {{x:number, y:number}|null}
     */
    function samplePlayer(play, id, t) {
        const track = playerOf(play, id)?.track;
        if (!track || !track.length) return null;
        if (t <= track[0][0]) return { x: track[0][1], y: track[0][2] };
        for (let i = 1; i < track.length; i++) {
            const [t1, x1, y1] = track[i];
            if (t <= t1) {
                const [t0, x0, y0] = track[i - 1];
                const u = ease((t - t0) / Math.max(1e-6, t1 - t0));
                return { x: lerp(x0, x1, u), y: lerp(y0, y1, u) };
            }
        }
        const last = track[track.length - 1];
        return { x: last[1], y: last[2] };
    }

    /**
     * Red de una jugada: la mitad de su cancha. Las jugadas propias de la Pizarra llevan `court`
     * (en piso, 9 × 18 m); las de la biblioteca y las de Stats son de playa.
     */
    const netYOf = (play) => (play.court?.length ?? COURT.length) / 2;

    /** Nombre del arco del tramo que sale de un toque. */
    const arcOf = (touch) => touch.arc || SKILL_ARC[touch.skill] || 'low';

    /**
     * Subida de la parábola de un tramo: la de su arco o, si el tramo cruza la red, la
     * necesaria para pasarla con margen (lo que sea mayor). Un tramo recto no sube.
     * @param {number[]} from [x, y, z] del toque.
     * @param {number[]} to [x, y, z] del siguiente toque o del bote.
     * @param {string} arc Clave de ARCS.
     * @param {number} [netHeight=NET_HEIGHTS.M]
     * @param {number} [netY=NET_Y] Dónde está la red (m desde el fondo de A): la mitad de la cancha.
     * @returns {number} Metros.
     */
    function segmentApex(from, to, arc, netHeight = NET_HEIGHTS.M, netY = NET_Y) {
        if (arc === 'straight') return 0;
        const apex = ARCS[arc] ?? ARCS.low;
        const [, y0, z0] = from;
        const [, y1, z1] = to;
        // Cruza si empieza y acaba en campos distintos (un toque justo en la red, como el
        // bloqueo, no cuenta como cruce)
        if ((y0 - netY) * (y1 - netY) >= 0) return apex;
        const u = (netY - y0) / (y1 - y0);
        const base = lerp(z0, z1, u);
        // En u = 0 o 1 la parábola no sube: se acota para no pedir una subida infinita
        const needed = (netHeight + NET_MARGIN - base) / Math.max(0.04, 4 * u * (1 - u));
        return Math.max(apex, needed);
    }

    /**
     * Dónde está el balón en el instante t.
     * @param {Object} play
     * @param {number} t Segundos.
     * @param {number} [netHeight=NET_HEIGHTS.M]
     * @returns {{x:number, y:number, z:number}}
     */
    function sampleBall(play, t, netHeight = NET_HEIGHTS.M) {
        const ball = play.ball;
        const at = ([x, y, z]) => ({ x, y, z });
        if (t <= ball[0].t) return at(ball[0].at);
        for (let i = 1; i < ball.length; i++) {
            const next = ball[i];
            if (t <= next.t) {
                const touch = ball[i - 1];
                const u = (t - touch.t) / Math.max(1e-6, next.t - touch.t);
                const apex = segmentApex(touch.at, next.at, arcOf(touch), netHeight, netYOf(play));
                const [x0, y0, z0] = touch.at;
                const [x1, y1, z1] = next.at;
                return { x: lerp(x0, x1, u), y: lerp(y0, y1, u), z: Math.max(0, lerp(z0, z1, u) + 4 * apex * u * (1 - u)) };
            }
        }
        return at(ball[ball.length - 1].at);
    }

    /**
     * Puntos del vuelo del balón entre dos instantes, cada `step` segundos y con los toques
     * incluidos (para que las esquinas de la trayectoria caigan justo en cada toque).
     * @returns {Array<{x:number, y:number, z:number}>}
     */
    function ballPath(play, from, to, step = 0.04, netHeight = NET_HEIGHTS.M) {
        const start = Math.max(0, Math.min(from, to));
        const end = Math.max(start, from, to);
        const times = [start];
        for (let t = start + step; t < end; t += step) times.push(t);
        play.ball.forEach((touch) => {
            if (touch.t > start && touch.t < end) times.push(touch.t);
        });
        if (end > start) times.push(end);
        return times.sort((a, b) => a - b).map((t) => sampleBall(play, t, netHeight));
    }

    /**
     * Paso de la jugada en el instante t: el último que ha empezado (así la explicación no
     * parpadea si hay un hueco entre pasos). -1 antes del primero.
     */
    function phaseAt(play, t) {
        let index = -1;
        play.phases.forEach(([start], i) => {
            if (t >= start) index = i;
        });
        return index;
    }

    /** Toques del balón (sin el bote final). */
    const contacts = (play) => play.ball.filter((touch) => touch.by);

    /**
     * Toque que debe destellar en el instante t: el más reciente de los últimos `window` s.
     * @returns {{by:string, skill:string, at:number[], progress:number}|null} progress de 0 a 1.
     */
    function contactAt(play, t, window = CONTACT_FLASH) {
        let found = null;
        contacts(play).forEach((touch) => {
            const dt = t - touch.t;
            if (dt >= 0 && dt <= window) found = { by: touch.by, skill: touch.skill, at: touch.at, progress: dt / window };
        });
        return found;
    }

    /**
     * Gesto que hace un jugador en el instante t (tocando el balón o no), para mostrarlo
     * junto a su ficha un poco antes y después de hacerlo.
     * @returns {string|null} Clave de SKILLS.
     */
    function skillAt(play, id, t) {
        const moments = [
            ...contacts(play).filter((touch) => touch.by === id).map((touch) => [touch.t, touch.skill]),
            ...(playerOf(play, id)?.track || []).filter((point) => point[3]).map((point) => [point[0], point[3]])
        ];
        let best = null;
        let bestDistance = Infinity;
        moments.forEach(([when, skill]) => {
            const inside = t >= when - SKILL_WINDOW.before && t <= when + SKILL_WINDOW.after;
            if (inside && Math.abs(t - when) < bestDistance) {
                best = skill;
                bestDistance = Math.abs(t - when);
            }
        });
        return best;
    }

    /** @returns {{t:number, x:number, y:number}|null} Dónde y cuándo bota el balón (si el punto acaba). */
    function landingOf(play) {
        const last = play.ball[play.ball.length - 1];
        return last.by ? null : { t: last.t, x: last.at[0], y: last.at[1] };
    }

    const insideCourt = (x, y) => x >= 0 && x <= COURT.width && y >= 0 && y <= COURT.length;

    /**
     * Quién gana el punto según dónde bota el balón: dentro de un campo, lo gana el otro
     * equipo; fuera, el rival de quien lo tocó por última vez. null si el balón sigue vivo.
     * @returns {'A'|'B'|null}
     */
    function rallyWinner(play) {
        const landing = landingOf(play);
        if (!landing) return null;
        const touches = contacts(play);
        if (!touches.length) return null;
        if (!insideCourt(landing.x, landing.y)) return other(teamOf(play, touches[touches.length - 1].by));
        return other(landing.y < NET_Y ? 'A' : 'B');
    }

    // ---------------------------------------------------------------------
    // Validación (la usan los tests: cada jugada debe cumplir las reglas)
    // ---------------------------------------------------------------------

    const onSurface = (x, y) => x >= -MARGIN && x <= COURT.width + MARGIN && y >= -MARGIN && y <= COURT.length + MARGIN;
    const increasing = (times) => times.every((t, i) => i === 0 || t > times[i - 1]);

    /**
     * Problemas de una jugada: datos mal formados y jugadas imposibles según el reglamento
     * de playa (más de 3 toques, el mismo jugador dos veces seguidas salvo tras su bloqueo,
     * tocar el balón en el campo rival, un jugador lejos del balón al tocarlo…).
     * @param {Object} play
     * @returns {string[]} Vacío si la jugada es válida.
     */
    function validate(play) {
        const problems = [];
        const fail = (message) => problems.push(`${play.id}: ${message}`);
        const { duration } = play;

        // Jugadores: los de la modalidad, con recorridos ordenados y dentro de la superficie
        const ids = play.players.map((p) => p.id);
        if (new Set(ids).size !== ids.length) fail('jugadores repetidos');
        ['A', 'B'].forEach((team) => {
            const count = play.players.filter((p) => p.team === team).length;
            if (count !== VP.modality.teamSize(play.modality)) fail(`el equipo ${team} tiene ${count} jugadores`);
        });
        play.players.forEach((p) => {
            if (!p.role) fail(`${p.id} sin papel`);
            if (!p.track.length || !increasing(p.track.map((point) => point[0]))) fail(`${p.id}: recorrido desordenado`);
            p.track.forEach(([t, x, y, act]) => {
                if (t < 0 || t > duration) fail(`${p.id}: t=${t} fuera de la jugada`);
                if (!onSurface(x, y)) fail(`${p.id}: (${x}, ${y}) fuera de la pizarra`);
                if (act && !SKILL_KEYS.includes(act)) fail(`${p.id}: gesto desconocido ${act}`);
            });
        });

        // Balón: toques ordenados, el bote (si lo hay) al final y en el suelo
        const ball = play.ball;
        if (!ball.length || !increasing(ball.map((touch) => touch.t))) fail('toques del balón desordenados');
        ball.forEach((touch, i) => {
            const [x, y, z] = touch.at;
            if (touch.t < 0 || touch.t > duration) fail(`balón: t=${touch.t} fuera de la jugada`);
            if (!onSurface(x, y) || z < 0) fail(`balón: (${x}, ${y}, ${z}) fuera de la pizarra`);
            if (!touch.by) {
                if (i !== ball.length - 1) fail('sólo el último punto del balón puede ser el bote');
                if (z !== 0) fail('el bote debe estar en el suelo');
                return;
            }
            if (!ids.includes(touch.by)) fail(`toque de un jugador desconocido: ${touch.by}`);
            if (!SKILL_KEYS.includes(touch.skill)) fail(`gesto desconocido: ${touch.skill}`);
            if (touch.arc && !(touch.arc in ARCS)) fail(`arco desconocido: ${touch.arc}`);
            const player = samplePlayer(play, touch.by, touch.t);
            if (player && Math.hypot(player.x - x, player.y - y) > CONTACT_REACH) fail(`${touch.by} está lejos del balón en t=${touch.t}`);
        });

        // Reglamento: campo de cada toque, saque, 3 toques y toques seguidos
        let possession = null;
        let count = 0;
        contacts(play).forEach((touch, i, all) => {
            const team = teamOf(play, touch.by);
            const y = touch.at[1];
            const previous = all[i - 1];
            if (touch.skill === 'Saque') {
                if (i !== 0) fail('el saque debe ser el primer toque');
                const behind = team === 'A' ? y <= 0 : y >= COURT.length;
                if (!behind) fail('el saque se hace detrás de la línea de fondo');
            } else if (touch.skill === 'Bloqueo') {
                if (Math.abs(y - NET_Y) > 0.5) fail(`bloqueo lejos de la red en t=${touch.t}`);
            } else if ((team === 'A') !== (y < NET_Y)) {
                fail(`${touch.by} toca el balón en el campo rival en t=${touch.t}`);
            }
            if (previous?.skill === 'Saque' && team === teamOf(play, previous.by)) fail('el saque debe pasar al otro campo');

            // En playa el bloqueo cuenta como toque y quien bloquea puede dar el siguiente
            count = team === possession ? count + 1 : 1;
            possession = team;
            if (count > 3) fail(`${team} da más de 3 toques`);
            const samePlayer = previous && previous.by === touch.by && teamOf(play, previous.by) === team;
            if (samePlayer && previous.skill !== 'Bloqueo') fail(`${touch.by} toca dos veces seguidas en t=${touch.t}`);
        });

        // Pasos: empiezan en 0, no se pisan y el último acaba con la jugada
        const phases = play.phases;
        if (!phases.length || phases[0][0] !== 0) fail('el primer paso debe empezar en 0');
        phases.forEach(([start, end], i) => {
            if (end <= start) fail(`paso ${i + 1} sin duración`);
            if (i && start < phases[i - 1][1]) fail(`el paso ${i + 1} pisa al anterior`);
        });
        if (phases.length && phases[phases.length - 1][1] !== duration) fail('el último paso debe acabar con la jugada');

        if (play.winner !== rallyWinner(play)) fail(`gana ${rallyWinner(play)}, no ${play.winner}`);
        return problems;
    }

    // ---------------------------------------------------------------------
    // Paso a la pizarra (unidades del viewBox)
    // ---------------------------------------------------------------------

    /**
     * Punto del suelo en unidades de pizarra (la altura no cuenta: así se dibujan los
     * jugadores y la sombra del balón).
     * @param {{x:number, y:number}} point Metros.
     * @param {{court:{x:number, y:number}}} geometry `VP.board.getGeometry(modalidad)` (10 unidades = 1 m en todas).
     * @returns {{x:number, y:number}}
     */
    function toBoard(point, geometry) {
        const scale = VP.board.UNITS_PER_METER;
        return { x: geometry.court.x + point.x * scale, y: geometry.court.y + point.y * scale };
    }

    /**
     * El balón en la pizarra: subido hacia arriba de la pantalla según su altura.
     * @param {{x:number, y:number, z:number}} point Metros.
     * @returns {{x:number, y:number}}
     */
    function projectBall(point, geometry) {
        return toBoard({ x: point.x, y: point.y - (point.z || 0) * HEIGHT_LIFT }, geometry);
    }

    VP.plays = Object.freeze({
        MODALITY,
        COURT,
        NET_Y,
        NET_HEIGHTS,
        ARCS,
        SKILL_ARC,
        SKILL_WINDOW,
        CONTACT_Z,
        FLIGHT,
        flightTime,
        CONTACT_FLASH,
        HEIGHT_LIFT,
        PLAYS,
        ROLES,
        list,
        get,
        teamOf,
        samplePlayer,
        segmentApex,
        sampleBall,
        ballPath,
        phaseAt,
        contactAt,
        skillAt,
        landingOf,
        rallyWinner,
        validate,
        toBoard,
        projectBall
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.plays;
})(typeof window !== 'undefined' ? window : globalThis);

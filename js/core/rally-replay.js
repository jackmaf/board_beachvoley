/**
 * @file rally-replay.js
 * @description Reconstruye como jugada animada un punto anotado en Scout o Swipe, para
 * repetirlo en Stats con el mismo reproductor de la Pizarra.
 *
 * Un punto sólo guarda la acción que lo terminó (quién, qué gesto, punto o error, dónde
 * cayó y, en Swipe, desde dónde se golpeó), qué equipo sacó y, a veces, quién recibió y con
 * qué nota. Lo demás se completa con lo típico del vóley playa:
 *  - el sacador se deduce por el orden de saque (los dos compañeros se turnan cada vez que
 *    su equipo recupera el saque);
 *  - sin recepción anotada, quien recibe es quien ataca y su compañero coloca;
 *  - la nota de la recepción decide dónde queda el pase;
 *  - sin origen (Scout), el golpe final sale de la posición típica del gesto, en diagonal.
 *
 * Cada toque lleva `estimated` (true si no sale de lo anotado) y la jugada un `replay` con el
 * tipo de rally, los pasos para la explicación ({ code, params }: la vista los traduce), la
 * calidad ('full' con origen de Swipe, 'partial' sin él) y si lo anotado cuadra con dónde
 * cayó el balón (`consistent`). La jugada tiene el formato de core/plays.js, así que
 * `plays.validate()` comprueba que es posible (tests/rally-replay.test.js).
 *
 * Sólo playa 2×2, como las jugadas de la Pizarra. Sin DOM.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const plays = VP.plays;
    const { ACTION, DEFAULT_SKILL, SKILLS } = VP.constants;
    const { COURT, NET_Y } = plays;

    const MODALITY = plays.MODALITY;

    /** Velocidad de un jugador en la arena (m/s) y margen para llegar antes que el balón (s). */
    const PLAYER_SPEED = 4.5;
    const REACT = 0.3;

    /** Al tocar, el jugador queda un poco por detrás del balón, hacia su fondo (m). */
    const BEHIND = 0.35;

    /** Segundos que sigue la jugada tras el bote. */
    const TAIL = 1.2;

    /** Hasta dónde se dibuja fuera de la cancha (m): la zona libre de la pizarra, con margen. */
    const SURFACE = 1.9;

    /** Altura del balón al tocarlo con cada gesto (m): la misma que en las jugadas propias. */
    const { CONTACT_Z } = plays;

    /** Distancia a la red a la que llega el pase según la nota de la recepción (m). */
    const PASS_DEPTH = Object.freeze({ 0: 4.5, 1: 4, 2: 2.5, 3: 1.5 });

    /** Distancia a la red desde la que se hace cada gesto final cuando no se anotó el origen (m). */
    const ORIGIN_DEPTH = Object.freeze({ Ataque: 1, Toque: 1.2, Garrita: 1.1, Dedos: 1.6, Antebrazos: 3 });

    /** Gestos de ataque cerca de la red: los puede tocar el bloqueo rival. */
    const NET_ATTACKS = Object.freeze(['Ataque', 'Toque', 'Garrita']);

    const SKILL_KEYS = SKILLS.map((skill) => skill.key);
    const PLAYER_ID = /^[AB][12]$/;

    const other = (team) => (team === 'A' ? 'B' : 'A');
    const partnerOf = (id) => `${id[0]}${id[1] === '1' ? 2 : 1}`;
    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
    const round = (value) => Math.round(value * 100) / 100;
    const lerp = (a, b, u) => a + (b - a) * u;
    const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

    /** y de un punto a `depth` metros de la red en el campo de `team` (A arriba). */
    const yAt = (team, depth) => (team === 'A' ? NET_Y - depth : NET_Y + depth);
    /** Metros desde la red hacia el fondo de `team` (negativo: está en el campo rival). */
    const depthOf = (team, y) => (team === 'A' ? NET_Y - y : y - NET_Y);
    const at = (team, x, depth, z) => ({ x, y: yAt(team, depth), z });

    /** % de la cancha (como se guardan los puntos) → metros de core/plays.js. */
    const toMeters = (coords) => ({ x: (coords.x / 100) * COURT.width, y: (coords.y / 100) * COURT.length });
    const onSurface = ({ x, y }) => ({
        x: clamp(x, -SURFACE, COURT.width + SURFACE),
        y: clamp(y, -SURFACE, COURT.length + SURFACE)
    });
    const inside = ({ x, y }) => x >= 0 && x <= COURT.width && y >= 0 && y <= COURT.length;
    /** Campo donde cae un punto ('A' | 'B'), o null si cae fuera. */
    const sideOf = (point) => (inside(point) ? (point.y < NET_Y ? 'A' : 'B') : null);

    /** x de cada receptor en su posición de recepción. */
    const laneX = (id) => (id[1] === '1' ? 2.4 : 5.6);

    // ---------------------------------------------------------------------
    // Qué se puede repetir y quién sacó
    // ---------------------------------------------------------------------

    /**
     * ¿Se puede reconstruir? Hace falta un jugador concreto, un gesto y dónde cayó: no los
     * tienen los tiempos muertos ni los puntos del Marcador Vivo.
     */
    function isReplayable(point) {
        if (!point || (point.tipoAccion !== ACTION.POINT && point.tipoAccion !== ACTION.ERROR)) return false;
        if (!PLAYER_ID.test(point.jugadorId || '') || point.jugadorId[0] !== point.equipo) return false;
        if (!point.coordenadas || !Number.isFinite(point.coordenadas.x) || !Number.isFinite(point.coordenadas.y)) return false;
        return SKILL_KEYS.includes(point.actionDetail || DEFAULT_SKILL);
    }

    /**
     * Sacador de cada rally según el orden de saque de playa: en cada set, cada equipo
     * empieza con su jugador 1 y, cada vez que recupera el saque, saca el compañero del
     * último que sacó. Es una estimación: no se anota quién sacó primero.
     * @param {Array} points Bitácora COMPLETA con `servingTeam` (statsEngine.withServingTeam).
     * @param {number} [teamSize=2]
     * @returns {Array<string|null>} Id del sacador de cada punto (null en los tiempos muertos).
     */
    function inferServers(points, teamSize = 2) {
        const bySet = {};
        return (points || []).map((point) => {
            if (!point || point.tipoAccion === ACTION.TIMEOUT || (point.servingTeam !== 'A' && point.servingTeam !== 'B')) return null;
            const set = point.setNumber || 1;
            if (!bySet[set]) bySet[set] = { last: { A: 0, B: 0 }, team: null };
            const state = bySet[set];
            const team = point.servingTeam;
            if (team !== state.team) {
                state.last[team] = (state.last[team] % teamSize) + 1;
                state.team = team;
            }
            return `${team}${state.last[team]}`;
        });
    }

    // ---------------------------------------------------------------------
    // Reconstrucción
    // ---------------------------------------------------------------------

    /**
     * Cómo acaba el punto según lo anotado y dónde cayó el balón:
     *  - point: punto y cae en el campo rival · deflect: punto y cae fuera (lo tocó el rival)
     *  - out: error fuera · net: error que no pasa la red · own: bloqueo que cae en su campo
     *  - fault: error con el balón dentro del campo rival (red, pisada…)
     *  - mismatch: punto con el balón en su propio campo (no cuadra)
     */
    function resultOf(won, team, skill, landing) {
        const side = sideOf(landing);
        if (won) {
            if (side === other(team)) return 'point';
            return side === null ? 'deflect' : 'mismatch';
        }
        if (side === null) return 'out';
        if (side === team) return skill === 'Bloqueo' ? 'own' : 'net';
        return 'fault';
    }

    /**
     * Reconstruye un punto como jugada (formato de core/plays.js).
     * @param {Object} point Punto de la bitácora con `servingTeam`.
     * @param {{server?: string, index?: number}} [options] Sacador deducido (inferServers) e índice
     *        del punto (elige al receptor cuando no se anotó).
     * @returns {Object|null} Jugada con `replay`, o null si el punto no se puede reconstruir.
     */
    function buildRally(point, options = {}) {
        if (!isReplayable(point)) return null;

        const team = point.equipo;
        const player = point.jugadorId;
        const skill = point.actionDetail || DEFAULT_SKILL;
        const won = point.tipoAccion === ACTION.POINT;
        const winner = won ? team : other(team);
        const serving = skill === 'Saque' ? team : point.servingTeam === 'A' || point.servingTeam === 'B' ? point.servingTeam : other(team);
        const receiving = other(serving);
        // Si lo anotado es el saque, el sacador es ese jugador (no el deducido por el orden)
        const server = skill === 'Saque'
            ? player
            : PLAYER_ID.test(options.server || '') && options.server[0] === serving ? options.server : `${serving}1`;
        const reception = point.reception && PLAYER_ID.test(point.reception.playerId || '') && point.reception.playerId[0] === receiving
            ? { playerId: point.reception.playerId, grade: clamp(Math.round(Number(point.reception.grade) || 0), 0, 3) }
            : null;
        const landing = onSurface(toMeters(point.coordenadas));
        const result = resultOf(won, team, skill, landing);

        // Origen anotado (Swipe): sólo vale en el campo de quien golpea (y un saque, detrás de su fondo)
        let origin = point.origen && Number.isFinite(point.origen.x) && Number.isFinite(point.origen.y) ? onSurface(toMeters(point.origen)) : null;
        let originAdjusted = false;
        if (origin && skill !== 'Bloqueo' && depthOf(team, origin.y) < 0.1) {
            origin = { x: origin.x, y: yAt(team, 0.5) };
            originAdjusted = true;
        }

        const ids = [`${team}1`, `${team}2`, `${other(team)}1`, `${other(team)}2`].sort();
        const starts = {};
        const roles = {};
        const events = [];
        const touch = (by, touchSkill, point3, estimated, step) => {
            const event = { type: 'touch', by, skill: touchSkill, at: point3, estimated, acts: [], moves: [], step };
            events.push(event);
            return event;
        };
        const land = (step) => {
            const event = { type: 'land', at: { x: landing.x, y: landing.y, z: 0 }, acts: [], moves: [], dives: [], step };
            events.push(event);
            return event;
        };

        // Posición estimada del golpe final (sin Swipe): la típica del gesto, en diagonal hacia la caída
        const estimatedOrigin = (depth) => ({ x: landing.x < COURT.width / 2 ? 5.6 : 2.4, y: yAt(team, depth) });
        const finalOrigin = origin || estimatedOrigin(ORIGIN_DEPTH[skill] ?? 1.5);
        const finalAt = { x: finalOrigin.x, y: finalOrigin.y, z: CONTACT_Z[skill] };
        const blockX = clamp(origin ? origin.x : landing.x, 0.8, COURT.width - 0.8);

        // El saque: detrás del fondo, del lado hacia el que va
        const serveAt = (target) => {
            const fromSwipe = skill === 'Saque' && origin;
            const x = clamp(fromSwipe ? origin.x : lerp(COURT.width / 2, target.x, 0.35), 0.8, COURT.width - 0.8);
            const depth = fromSwipe ? Math.max(8.2, depthOf(serving, origin.y)) : 8.4;
            return at(serving, x, Math.min(depth, 8 + SURFACE - 0.6), CONTACT_Z.Saque);
        };
        const serveStep = { code: 'serve', params: { player: server, estimated: skill !== 'Saque' } };
        const serverPartner = partnerOf(server);

        // Formación de partida: el que saca detrás de su fondo y su compañero en la red; los
        // receptores, cada uno en su lado
        const place = (id, x, depth) => {
            starts[id] = { x, y: yAt(id[0], depth) };
        };
        const receiveFormation = (receiver, receiverX) => {
            place(receiver, receiverX, 5.3);
            place(partnerOf(receiver), receiverX < COURT.width / 2 ? 5.8 : 2.2, 5.3);
            roles[receiver] = 'receiver';
            roles[partnerOf(receiver)] = 'setter';
        };
        const serveFormation = (serve, netPlayerAtNet = true) => {
            starts[server] = groundOf(server, serve);
            roles[server] = 'server';
            if (netPlayerAtNet) place(serverPartner, COURT.width / 2, 1);
            roles[serverPartner] = 'blocker';
        };

        // Tras un punto, el toque del rival que lo manda fuera (bloqueo si el golpe fue cerca de la red)
        const rival = other(team);
        const addDeflection = (fromAt, blocker, digger) => {
            const nearNet = NET_ATTACKS.includes(skill) && depthOf(team, fromAt.y) <= 2.5;
            const targetY = yAt(rival, nearNet ? 0.15 : 4);
            const u = (targetY - fromAt.y) / ((landing.y - fromAt.y) || 1e-6);
            const x = clamp(u > 0 && u < 1 ? lerp(fromAt.x, landing.x, u) : fromAt.x, 0.5, COURT.width - 0.5);
            if (nearNet) return touch(blocker, 'Bloqueo', { x, y: targetY, z: CONTACT_Z.Bloqueo }, true);
            return touch(digger, 'Antebrazos', { x, y: yAt(rival, clamp(depthOf(rival, lerp(fromAt.y, landing.y, u > 0 && u < 1 ? u : 0.7)), 0.5, 7.5)), z: 0.6 }, true);
        };

        let kind;
        const finalStep = (code, params = {}) => ({ code, params: { player, skill, result, ...params } });

        if (skill === 'Saque') {
            // Ace o error de saque: el saque es lo anotado
            kind = won ? 'ace' : 'serveError';
            const serve = serveAt(landing);
            serveFormation(serve);
            const diver = reception?.playerId || nearestTo(landing, [`${receiving}1`, `${receiving}2`], { [`${receiving}1`]: { x: laneX(`${receiving}1`), y: yAt(receiving, 5.3) }, [`${receiving}2`]: { x: laneX(`${receiving}2`), y: yAt(receiving, 5.3) } });
            place(`${receiving}1`, laneX(`${receiving}1`), 5.3);
            place(`${receiving}2`, laneX(`${receiving}2`), 5.3);
            roles[`${receiving}1`] = 'passer';
            roles[`${receiving}2`] = 'passer';
            touch(server, 'Saque', serve, false, serveStep);
            if (result === 'deflect') {
                const deflect = addDeflection(serve, diver, diver);
                deflect.step = finalStep('ace', { receiver: diver });
                land();
            } else {
                const landingEvent = land(finalStep(won ? 'ace' : 'serveError', { receiver: won ? diver : null }));
                if (won) landingEvent.dives.push(diver);
            }
        } else if (skill === 'Bloqueo' && team === serving) {
            // Punto de bloqueo tras sacar: el rival recibe y ataca contra la red
            kind = 'blockBreak';
            const receiver = reception?.playerId || `${receiving}${((options.index || 0) % 2) + 1}`;
            const grade = reception ? reception.grade : 2;
            const receiverX = laneX(receiver);
            const recAt = at(receiving, receiverX, 5, 0.8);
            const serve = serveAt(recAt);
            serveFormation(serve, serverPartner === player);
            if (serverPartner !== player) place(serverPartner, lerp(COURT.width / 2, blockX, 0.5), 5);
            receiveFormation(receiver, receiverX);
            roles[player] = 'blocker';
            touch(server, 'Saque', serve, true, serveStep);
            touch(receiver, 'Antebrazos', recAt, !reception, { code: 'rivalRally', params: { receiver, setter: partnerOf(receiver) } });
            touch(partnerOf(receiver), 'Dedos', at(receiving, lerp(COURT.width / 2, receiverX, 0.25), PASS_DEPTH[grade], 2.2), true);
            touch(receiver, 'Ataque', at(receiving, blockX, 1, 3), true);
            if (server === player) events[0].moves.push({ id: player, pos: { x: COURT.width / 2, y: yAt(serving, 1) }, delay: 1.5 });
            else events[0].moves.push({ id: server, pos: { x: lerp(COURT.width / 2, 8 - blockX, 0.6), y: yAt(serving, 5) }, delay: 1.4 });
            touch(player, 'Bloqueo', at(serving, blockX, 0.15, 3), false, finalStep('block'));
            land();
        } else if (skill === 'Bloqueo') {
            // Bloqueo del que recibe: rally largo (recepción, ataque, contraataque rival) que acaba en su red
            kind = 'blockSideOut';
            const receiver = reception?.playerId || partnerOf(player);
            const grade = reception ? reception.grade : 2;
            const receiverX = laneX(receiver);
            const recAt = at(receiving, receiverX, 5, 0.8);
            const serve = serveAt(recAt);
            serveFormation(serve);
            receiveFormation(receiver, receiverX);
            const defender = server;
            const digX = clamp(COURT.width - receiverX, 1.5, COURT.width - 1.5);
            touch(server, 'Saque', serve, true, serveStep);
            touch(receiver, 'Antebrazos', recAt, !reception, { code: 'rivalRally', params: { receiver, setter: partnerOf(receiver) } });
            touch(partnerOf(receiver), 'Dedos', at(receiving, lerp(COURT.width / 2, receiverX, 0.25), PASS_DEPTH[grade], 2.2), true);
            const attack = touch(receiver, 'Ataque', at(receiving, clamp(receiverX, 1.2, 6.8), 1, 3), true);
            attack.acts.push({ id: serverPartner, pos: { x: clamp(receiverX, 0.8, 7.2), y: yAt(serving, 0.4) }, act: 'Bloqueo' });
            events[0].moves.push({ id: server, pos: { x: digX, y: yAt(serving, 5.5) }, delay: 1.4 });
            touch(defender, 'Antebrazos', at(serving, digX, 4.5, 0.6), true, { code: 'counter', params: { defender, setter: serverPartner } });
            touch(serverPartner, 'Dedos', at(serving, lerp(COURT.width / 2, digX, 0.25), 2.2, 2.2), true);
            touch(defender, 'Ataque', at(serving, blockX, 1, 3), true);
            touch(player, 'Bloqueo', at(receiving, blockX, 0.15, 3), false, finalStep('block'));
            land();
        } else if (team === receiving) {
            const firstTouch = skill === 'Antebrazos' && (!reception || (reception.playerId === player && reception.grade <= 1));
            const secondTouch = !firstTouch && reception && reception.playerId !== player;
            const serveTarget = (recAt) => serveAt(recAt);
            const blockJump = (event, x) => event.acts.push({ id: serverPartner, pos: { x: clamp(x, 0.8, 7.2), y: yAt(serving, 0.4) }, act: 'Bloqueo' });
            const serverBack = (x) => ({ id: server, pos: { x: clamp(x, 1.5, 6.5), y: yAt(serving, 5.5) }, delay: 1.4 });

            if (firstTouch) {
                // La recepción termina el punto (error de recepción o balón que pasa directo)
                kind = 'receptionFinal';
                const recAt = origin ? { x: origin.x, y: origin.y, z: 0.8 } : at(receiving, laneX(player), 5, 0.8);
                const serve = serveTarget(recAt);
                serveFormation(serve);
                receiveFormation(player, clamp(recAt.x, 1, 7));
                starts[player] = groundOf(player, recAt);
                touch(server, 'Saque', serve, true, serveStep);
                events[0].moves.push(serverBack(8 - recAt.x));
                const final = touch(player, 'Antebrazos', recAt, false, finalStep('receptionFinal'));
                if (result === 'deflect') addDeflection(final.at, serverPartner, server);
                land();
            } else if (secondTouch) {
                // Recibe el compañero y el jugador juega el balón de segunda
                kind = 'secondTouch';
                const receiver = reception.playerId;
                const receiverX = laneX(receiver);
                const recAt = at(receiving, receiverX, 5, 0.8);
                const serve = serveTarget(recAt);
                serveFormation(serve);
                receiveFormation(receiver, receiverX);
                roles[player] = 'attacker';
                const contact = origin
                    ? { x: origin.x, y: origin.y, z: CONTACT_Z[skill] }
                    : at(receiving, lerp(COURT.width / 2, receiverX, 0.25), PASS_DEPTH[reception.grade], CONTACT_Z[skill]);
                touch(server, 'Saque', serve, true, serveStep);
                events[0].moves.push(serverBack(8 - receiverX));
                touch(receiver, 'Antebrazos', recAt, false, { code: 'reception', params: { receiver, grade: reception.grade } });
                const final = touch(player, skill, contact, false, finalStep('secondTouch'));
                if (depthOf(receiving, contact.y) <= 2.5) blockJump(final, contact.x);
                if (result === 'deflect') addDeflection(final.at, serverPartner, server);
                const landingEvent = land();
                if (result === 'point' && sideOf(landing) === serving) landingEvent.dives.push(server);
            } else {
                // Side-out: recibe, el compañero coloca y remata quien recibió
                kind = 'sideOut';
                const grade = reception ? reception.grade : null;
                const receiverX = clamp(finalOrigin.x, 1.5, 6.5);
                const recAt = at(receiving, receiverX, 5, 0.8);
                const serve = serveTarget(recAt);
                serveFormation(serve);
                receiveFormation(player, receiverX);
                roles[player] = 'receiver';
                const passDepth = PASS_DEPTH[grade ?? 2];
                const setAt = at(receiving, lerp(COURT.width / 2, receiverX, (grade ?? 2) >= 2 ? 0.25 : 0.7), passDepth, 2.2);
                touch(server, 'Saque', serve, true, serveStep);
                events[0].moves.push(serverBack(8 - receiverX));
                touch(player, 'Antebrazos', recAt, !reception, { code: 'reception', params: { receiver: player, setter: partnerOf(player), grade } });
                touch(partnerOf(player), 'Dedos', setAt, true);
                const final = touch(player, skill, finalAt, false, finalStep('final'));
                if (depthOf(team, finalAt.y) <= 2.5) blockJump(final, finalAt.x);
                if (result === 'deflect') addDeflection(finalAt, serverPartner, server);
                const landingEvent = land();
                if (result === 'point' && sideOf(landing) === serving) landingEvent.dives.push(server);
            }
        } else {
            // Break point: el rival recibe y ataca (estimado); el que sacó defiende y cierra
            kind = 'transition';
            const receiver = reception?.playerId || `${receiving}${((options.index || 0) % 2) + 1}`;
            const grade = reception ? reception.grade : 2;
            const receiverX = laneX(receiver);
            const recAt = at(receiving, receiverX, 5, 0.8);
            const serve = serveAt(recAt);
            const blocker = partnerOf(player);
            const digX = clamp(finalOrigin.x, 1.5, 6.5);
            serveFormation(serve, server !== blocker ? true : false);
            if (server === blocker) place(player, digX, 5.5);
            else if (server !== player) place(server, digX, 5.5);
            receiveFormation(receiver, receiverX);
            roles[player] = 'defenderAttacker';
            roles[blocker] = 'blockerSetter';
            roles[receiver] = 'attacker';
            touch(server, 'Saque', serve, true, serveStep);
            if (server === blocker) events[0].moves.push({ id: server, pos: { x: COURT.width / 2, y: yAt(serving, 1) }, delay: 1.5 });
            else events[0].moves.push({ id: server, pos: { x: digX, y: yAt(serving, 5.5) }, delay: 1.4 });
            touch(receiver, 'Antebrazos', recAt, !reception, { code: 'rivalRally', params: { receiver, setter: partnerOf(receiver) } });
            touch(partnerOf(receiver), 'Dedos', at(receiving, lerp(COURT.width / 2, receiverX, 0.25), PASS_DEPTH[grade], 2.2), true);
            const rivalAttack = touch(receiver, 'Ataque', at(receiving, clamp(receiverX, 1.2, 6.8), 1, 3), true);
            rivalAttack.acts.push({ id: blocker, pos: { x: clamp(receiverX, 0.8, 7.2), y: yAt(serving, 0.4) }, act: 'Bloqueo' });

            let final;
            if (skill === 'Antebrazos') {
                // La defensa es lo anotado: acaba el punto (error de defensa o balón que pasa directo)
                const digAt = origin ? { x: origin.x, y: origin.y, z: 0.6 } : at(serving, digX, 4.5, 0.6);
                final = touch(player, 'Antebrazos', digAt, false, finalStep('finalDig'));
            } else {
                touch(player, 'Antebrazos', at(serving, digX, 4.5, 0.6), true, { code: 'defense', params: { defender: player, setter: blocker } });
                touch(blocker, 'Dedos', at(serving, lerp(COURT.width / 2, digX, 0.25), 2.2, 2.2), true);
                final = touch(player, skill, finalAt, false, finalStep('final'));
                if (depthOf(team, finalAt.y) <= 2.5 && result !== 'deflect') {
                    final.acts.push({ id: partnerOf(receiver), pos: { x: clamp(finalAt.x, 0.8, 7.2), y: yAt(receiving, 0.4) }, act: 'Bloqueo' });
                }
            }
            if (result === 'deflect') addDeflection(final.at, partnerOf(receiver), receiver);
            const landingEvent = land();
            if (result === 'point' && sideOf(landing) === receiving) landingEvent.dives.push(receiver);
        }

        ids.forEach((id) => {
            if (!starts[id]) place(id, laneX(id), 5);
            if (!roles[id]) roles[id] = 'passer';
        });

        const play = assemble(point, events, starts, ids, roles);
        play.winner = winner;
        play.replay = Object.freeze({
            kind,
            result,
            server,
            steps: events.filter((event) => event.step).map((event) => event.step),
            quality: origin && !originAdjusted ? 'full' : 'partial',
            consistent: plays.rallyWinner(play) === winner
        });
        return play;
    }

    /** Dónde está el jugador al tocar el balón: un poco por detrás de él, hacia su fondo. */
    function groundOf(id, point3) {
        const team = id[0];
        return onSurface({ x: point3.x, y: yAt(team, depthOf(team, point3.y) + BEHIND) });
    }

    function nearestTo(target, candidates, positions) {
        return candidates.reduce((best, id) => (dist(positions[id], target) < dist(positions[best], target) ? id : best));
    }

    /**
     * Pone tiempos a los toques (el vuelo del balón, y lo que tarda el siguiente jugador en
     * llegar) y arma los recorridos: cada jugador sale a tiempo hacia su toque, llega justo y
     * espera; los gestos sin balón (saltar al bloqueo, lanzarse) también llevan su punto.
     */
    function assemble(point, events, starts, ids, roles) {
        const tracks = {};
        ids.forEach((id) => {
            tracks[id] = [{ t: 0, x: starts[id].x, y: starts[id].y }];
        });
        const lastOf = (id) => tracks[id][tracks[id].length - 1];
        const reachTime = (id, pos) => {
            const last = lastOf(id);
            return last.t + dist(last, pos) / PLAYER_SPEED + REACT;
        };

        /**
         * Lleva a un jugador a `pos` en el instante t. Sale lo más tarde que le permite llegar
         * sin correr (como en la pista: no se mueve antes de tiempo). Los movimientos opcionales
         * (ir a su sitio tras sacar) ceden ante un toque.
         */
        const moveTo = (id, t, pos, { act = null, optional = false } = {}) => {
            const list = tracks[id];
            while (list.length > 1 && list[list.length - 1].optional && list[list.length - 1].t >= t - 0.1) list.pop();
            const last = list[list.length - 1];
            if (t <= last.t + 0.05) {
                if (optional) return;
                if (t === 0) {
                    list[0] = { t: 0, x: pos.x, y: pos.y, act };
                    return;
                }
            }
            const travel = (dist(last, pos) / PLAYER_SPEED) * 1.6 + 0.2;
            const leave = round(t - travel);
            if (leave > last.t + 0.1) list.push({ t: leave, x: last.x, y: last.y, optional });
            list.push({ t, x: pos.x, y: pos.y, act, optional });
        };

        let previous = null;
        events.forEach((event) => {
            let time = 0;
            if (previous) {
                time = previous.t + plays.flightTime(previous.skill, dist(previous.at, event.at));
                if (event.type === 'touch') time = Math.max(time, reachTime(event.by, groundOf(event.by, event.at)));
                event.acts.forEach((act) => {
                    time = Math.max(time, Math.min(reachTime(act.id, act.pos), previous.t + 2.5));
                });
            }
            event.t = round(time);
            if (event.type === 'touch') moveTo(event.by, event.t, groundOf(event.by, event.at));
            event.acts.forEach((act) => moveTo(act.id, event.t, act.pos, { act: act.act }));
            event.moves.forEach((move) => moveTo(move.id, round(event.t + move.delay), move.pos, { optional: true }));
            (event.dives || []).forEach((id) => {
                // Se lanza hacia el balón hasta donde le da tiempo, sin llegar a tocarlo
                const last = lastOf(id);
                const gap = dist(last, event.at);
                const reach = Math.max(0, (event.t - last.t - REACT) * PLAYER_SPEED * 0.9);
                const run = clamp(Math.min(gap - 1.1, reach), 0, gap);
                if (run < 0.3 || event.t <= last.t + 0.2) return;
                const u = run / gap;
                moveTo(id, event.t, { x: lerp(last.x, event.at.x, u), y: lerp(last.y, event.at.y, u) }, { act: 'Antebrazos' });
            });
            previous = event;
        });

        const landingEvent = events[events.length - 1];
        const duration = round(landingEvent.t + TAIL);
        const players = ids.map((id) => ({
            id,
            team: id[0],
            role: roles[id],
            track: tracks[id]
                .filter((key) => key.t <= duration)
                .map((key) => (key.act ? [key.t, round(key.x), round(key.y), key.act] : [key.t, round(key.x), round(key.y)]))
        }));
        const ball = events.map((event) => {
            const coords = [round(event.at.x), round(event.at.y), event.type === 'land' ? 0 : round(event.at.z)];
            return event.type === 'land'
                ? { t: event.t, at: coords }
                : { t: event.t, at: coords, by: event.by, skill: event.skill, estimated: Boolean(event.estimated) };
        });
        const starters = events.filter((event) => event.step);
        const phases = starters.map((event, i) => [i === 0 ? 0 : event.t, i < starters.length - 1 ? starters[i + 1].t : duration]);

        return {
            id: `rally-${point.setNumber || 1}-${point.pointNumber ?? 0}`,
            modality: MODALITY,
            duration,
            winner: null,
            players,
            ball,
            phases
        };
    }

    /**
     * Reconstruye todos los puntos de un partido (los que no se pueden, con `play: null`).
     * @param {Array} points Bitácora COMPLETA con `servingTeam`.
     * @returns {Array<{point:Object, play:Object|null}>}
     */
    function buildRallies(points) {
        const servers = inferServers(points);
        return (points || []).map((point, index) => ({ point, play: buildRally(point, { server: servers[index], index }) }));
    }

    /** Pasos que puede tener un rally reconstruido (`replay.steps[].code`: la vista los traduce). */
    const STEP_CODES = Object.freeze(['serve', 'reception', 'rivalRally', 'defense', 'counter', 'final', 'finalDig', 'receptionFinal', 'secondTouch', 'block', 'ace', 'serveError']);

    /** Cómo acaba el punto (`replay.result`, ver resultOf). */
    const RESULTS = Object.freeze(['point', 'deflect', 'out', 'net', 'own', 'fault', 'mismatch']);

    VP.rallyReplay = Object.freeze({
        MODALITY,
        STEP_CODES,
        RESULTS,
        isReplayable,
        inferServers,
        buildRally,
        buildRallies,
        toMeters
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.rallyReplay;
})(typeof window !== 'undefined' ? window : globalThis);

/**
 * @file rally-patterns.js
 * @description Jugadas tipo: cómo gana sus puntos un equipo y cómo los falla, a partir de lo
 * anotado en Scout y Swipe.
 *
 * Agrupa las jugadas de un equipo por **gesto** y **zona donde cayó el balón** (la cuadrícula
 * 3 × 3 del campo rival que ya usa la IA, vista desde quien golpea: red / medio / fondo ×
 * izquierda / centro / derecha, más «fuera» y «en su campo»). De cada grupo con la muestra
 * mínima sale su frecuencia, quién lo hace, desde qué lado golpea (si hay jugadas de Swipe) y
 * un punto «promedio» (mediana de caídas y orígenes) que core/rally-replay.js convierte en
 * jugada animada.
 *
 * En un torneo, las jugadas en las que el equipo era B se giran 180° para que todas se vean
 * como si atacara desde arriba (igual que las trayectorias del torneo).
 *
 * Sin DOM ni storage: se prueba con Node (tests/rally-patterns.test.js).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { ACTION, DEFAULT_SKILL, SKILLS } = VP.constants;

    /** Un patrón necesita al menos estas jugadas para mostrarse. */
    const MIN_SAMPLE = 3;

    /** Columnas del origen (vistas desde quien golpea), como las de la zona de caída. */
    const SIDES = Object.freeze(['izq', 'centro', 'der']);

    /** Qué jugadas de un equipo cuentan: sus puntos o sus errores. */
    const KINDS = Object.freeze({ won: ACTION.POINT, lost: ACTION.ERROR });

    const SKILL_ORDER = SKILLS.map((skill) => skill.key);
    const other = (team) => (team === 'A' ? 'B' : 'A');
    const round = (value) => Math.round(value * 100) / 100;

    function median(values) {
        const sorted = [...values].sort((a, b) => a - b);
        const mid = Math.floor(sorted.length / 2);
        return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }

    /** El valor que más se repite (en empate, el primero que apareció). */
    function mode(values) {
        const counts = new Map();
        values.forEach((value) => counts.set(value, (counts.get(value) || 0) + 1));
        let best = null;
        let bestCount = 0;
        counts.forEach((count, value) => {
            if (count > bestCount) {
                best = value;
                bestCount = count;
            }
        });
        return best;
    }

    // ---------------------------------------------------------------------
    // Zonas
    // ---------------------------------------------------------------------

    /** Zona de caída como texto: «fondo-izq», «fuera», «enSuCampo». */
    function zoneKey(point) {
        const zone = VP.aiCoach.landingZone(point.coordenadas, point.equipo);
        return typeof zone === 'string' ? zone : `${zone.row}-${zone.col}`;
    }

    /**
     * Lado desde el que golpea (columna vista desde quien golpea), o null sin origen (Scout clásico).
     * Para A, que juega arriba mirando hacia abajo, su izquierda es la x alta.
     */
    function originSide(point) {
        if (!point.origen || !Number.isFinite(point.origen.x)) return null;
        const screenCol = Math.min(2, Math.max(0, Math.floor(point.origen.x / (100 / 3))));
        return SIDES[point.equipo === 'A' ? 2 - screenCol : screenCol];
    }

    // ---------------------------------------------------------------------
    // Jugadas de cada equipo
    // ---------------------------------------------------------------------

    /** ¿Sirve para un patrón? Un jugador concreto, un gesto y dónde cayó (como en la repetición). */
    const usable = (point) => VP.rallyReplay.isReplayable(point);

    /**
     * Jugadas de un partido por equipo (con quién sacó reconstruido).
     * @returns {{A:Array, B:Array}}
     */
    function collectMatch(match) {
        const points = VP.statsEngine.withServingTeam(match?.points || [], match?.config?.firstServer);
        const out = { A: [], B: [] };
        points.forEach((point) => {
            if (usable(point)) out[point.equipo].push(point);
        });
        return out;
    }

    const rotate = (coord) => (coord ? { x: round(100 - coord.x), y: round(100 - coord.y) } : coord);

    /**
     * La misma jugada vista como si el equipo atacara desde arriba (campo A): se giran caída y
     * origen 180° y se cambian los equipos de jugador, saque y recepción. Lleva el nombre de
     * quien golpeó (`playerName`), porque el id (A1, A2) no es el mismo en todos los partidos.
     */
    function asTeamA(point, config) {
        const playerName = config?.[`p${point.jugadorId}`] || point.jugadorId;
        if (point.equipo === 'A') return { ...point, playerName };
        const swap = (id) => (id ? `${other(id[0])}${id.slice(1)}` : id);
        return {
            ...point,
            playerName,
            equipo: 'A',
            jugadorId: swap(point.jugadorId),
            coordenadas: rotate(point.coordenadas),
            origen: rotate(point.origen),
            servingTeam: point.servingTeam ? other(point.servingTeam) : point.servingTeam,
            reception: point.reception ? { ...point.reception, playerId: swap(point.reception.playerId) } : point.reception
        };
    }

    /**
     * Jugadas de cada equipo en todos los partidos archivados de un torneo, giradas al campo A.
     * @param {Object} tournament
     * @param {Array} history Partidos finalizados (storage.getHistory()).
     * @returns {Array<{name:string, points:Array}>} De más a menos jugadas.
     */
    function collectTournament(tournament, history) {
        const teams = new Map();
        (history || [])
            .filter((match) => match && match.tournamentId === tournament?.id && match.config)
            .forEach((match) => {
                const { config } = match;
                const byTeam = collectMatch(match);
                [...byTeam.A, ...byTeam.B].forEach((point) => {
                    const name = point.equipo === 'A' ? config.teamA : config.teamB;
                    if (!teams.has(name)) teams.set(name, { name, points: [] });
                    teams.get(name).points.push(asTeamA(point, config));
                });
            });
        return [...teams.values()].sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name));
    }

    // ---------------------------------------------------------------------
    // Patrones
    // ---------------------------------------------------------------------

    /**
     * Jugadas tipo de un equipo.
     * @param {Array} points Jugadas del equipo (collectMatch / collectTournament).
     * @param {{kind?: 'won'|'lost', minSample?: number}} [options] won: sus puntos; lost: sus errores.
     * @returns {{patterns:Array, total:number, hidden:number}} Patrones de más a menos frecuentes;
     *   `total`: jugadas de ese tipo; `hidden`: las que quedan en grupos sin la muestra mínima.
     *   Cada patrón: { key, skill, zone, side, count, share, players: [{id, name, count}], points }.
     */
    function computePatterns(points, { kind = 'won', minSample = MIN_SAMPLE } = {}) {
        const action = KINDS[kind] || KINDS.won;
        const selected = (points || []).filter((point) => point.tipoAccion === action);
        const groups = new Map();
        selected.forEach((point) => {
            const skill = point.actionDetail || DEFAULT_SKILL;
            const zone = zoneKey(point);
            const key = `${skill}|${zone}`;
            if (!groups.has(key)) groups.set(key, { key, skill, zone, points: [] });
            groups.get(key).points.push(point);
        });

        const total = selected.length;
        const patterns = [...groups.values()]
            .filter((group) => group.points.length >= minSample)
            .map((group) => {
                const count = group.points.length;
                // Lado desde el que golpea: sólo si lo dicen al menos dos tercios de las jugadas con origen
                const sides = group.points.map(originSide).filter(Boolean);
                const side = mode(sides);
                const sideCount = sides.filter((value) => value === side).length;
                const byPlayer = new Map();
                group.points.forEach((point) => {
                    const entry = byPlayer.get(point.jugadorId) || { id: point.jugadorId, name: point.playerName || point.jugadorId, count: 0 };
                    entry.count += 1;
                    byPlayer.set(point.jugadorId, entry);
                });
                return {
                    ...group,
                    count,
                    share: total ? count / total : 0,
                    side: sides.length >= 2 && sideCount * 3 >= sides.length * 2 ? side : null,
                    players: [...byPlayer.values()].sort((a, b) => b.count - a.count || a.id.localeCompare(b.id))
                };
            })
            .sort((a, b) => b.count - a.count || SKILL_ORDER.indexOf(a.skill) - SKILL_ORDER.indexOf(b.skill) || a.zone.localeCompare(b.zone));
        const shown = patterns.reduce((sum, pattern) => sum + pattern.count, 0);
        return { patterns, total, hidden: total - shown };
    }

    /**
     * El punto «promedio» de un patrón, listo para rallyReplay.buildRally: mediana de dónde cayó
     * y, si al menos la mitad lo tiene, de dónde se golpeó; el jugador, el saque y la recepción
     * más habituales.
     * @returns {{point:Object, server:string|null}}
     */
    function representative(pattern) {
        const list = pattern.points;
        const team = list[0].equipo;
        const origins = list.filter((point) => point.origen && Number.isFinite(point.origen.x));
        const player = mode(list.map((point) => point.jugadorId));
        const servingTeam = mode(list.map((point) => point.servingTeam).filter(Boolean)) || other(team);
        const receptions = list.map((point) => point.reception).filter(Boolean);
        const receiver = mode(receptions.map((reception) => reception.playerId));
        const point = {
            equipo: team,
            jugadorId: player,
            tipoAccion: list[0].tipoAccion,
            actionDetail: pattern.skill,
            coordenadas: { x: round(median(list.map((p) => p.coordenadas.x))), y: round(median(list.map((p) => p.coordenadas.y))) },
            servingTeam,
            setNumber: 1,
            pointNumber: 0
        };
        if (origins.length * 2 >= list.length) {
            point.origen = { x: round(median(origins.map((p) => p.origen.x))), y: round(median(origins.map((p) => p.origen.y))) };
        }
        // Recepción: la habitual, si la mayoría de las jugadas la anotó
        if (receiver && receptions.length * 2 > list.length) {
            const grades = receptions.filter((reception) => reception.playerId === receiver).map((reception) => reception.grade);
            point.reception = { playerId: receiver, grade: Math.round(median(grades)) };
        }
        return { point, server: pattern.skill === 'Saque' ? player : null };
    }

    VP.rallyPatterns = Object.freeze({
        MIN_SAMPLE,
        SIDES,
        KINDS,
        zoneKey,
        originSide,
        collectMatch,
        collectTournament,
        asTeamA,
        computePatterns,
        representative
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.rallyPatterns;
})(typeof window !== 'undefined' ? window : globalThis);

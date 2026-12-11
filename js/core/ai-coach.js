/**
 * @file ai-coach.js
 * @description Resumen compacto de un partido para pedir recomendaciones a una IA
 * (Gemini) y el enlace que la abre con el prompt ya escrito.
 *
 * Por qué un resumen y no el JSON de la copia de seguridad: el prompt viaja en la
 * URL (`?q=`, como el botón de WhatsApp) y Google rechaza URLs muy largas. Aquí se
 * condensa la bitácora en totales, indicadores pro y una cuadrícula 3 × 3 de dónde
 * cayeron los balones de cada equipo en el campo rival (base del mapa de calor).
 *
 * PURO: sin DOM ni storage. El texto del prompt lo pone la vista con i18n.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { ACTION, SKILLS, AI_ASSISTANTS, AI_MAX_URL_LENGTH } = VP.constants;
    const modality = VP.modality;
    const { countSetsWon, getMatchWinner, getSetWinner, getPointWinner, normalizeRules } = VP.rules;
    const stats = VP.statsEngine;

    /** Redondea a 1 decimal; `null` se mantiene (sin muestra). */
    const round1 = (value) => (value === null || value === undefined ? null : Math.round(value * 10) / 10);

    /** Objeto sólo con los gestos que tienen algún valor (JSON más corto). */
    const nonZero = (counts) => Object.fromEntries(Object.entries(counts).filter(([, n]) => n > 0));

    const COLUMNS = ['izq', 'centro', 'der'];
    const ROWS = ['red', 'medio', 'fondo'];

    /** Cuadrícula vacía { red: { izq: {pts, err}, … }, … } + fuera / enSuCampo. */
    function emptyZones() {
        const cell = () => ({ pts: 0, err: 0 });
        return {
            ...Object.fromEntries(ROWS.map((row) => [row, Object.fromEntries(COLUMNS.map((col) => [col, cell()]))])),
            fuera: cell(),
            enSuCampo: cell()
        };
    }

    /**
     * Zona del campo rival donde cayó un balón golpeado por `team`.
     *
     * El equipo A juega arriba (y < 50) mirando hacia abajo y el B abajo mirando
     * hacia arriba. Las columnas se dan desde el punto de vista de QUIEN GOLPEA:
     * para A, su izquierda es el lado derecho de la pantalla (x alta).
     *
     * @param {{x:number,y:number}} coord % de la cancha.
     * @param {'A'|'B'} team Equipo que golpeó.
     * @returns {{row:string,col:string}|'fuera'|'enSuCampo'}
     */
    function landingZone(coord, team) {
        const { x, y } = coord;
        const depth = team === 'A' ? y - 50 : 50 - y; // % de cancha desde la red hacia el fondo rival
        if (x < 0 || x > 100 || depth > 50) return 'fuera';
        if (depth < 0) return 'enSuCampo';
        const third = (n) => Math.min(2, Math.floor(n / (100 / 3)));
        const screenCol = third(x); // 0 = izquierda de la pantalla
        const col = COLUMNS[team === 'A' ? 2 - screenCol : screenCol];
        const row = ROWS[Math.min(2, Math.floor(depth / (50 / 3)))];
        return { row, col };
    }

    /**
     * Cuenta puntos y errores de cada equipo según dónde cayó el balón.
     * Cada celda sale como texto «puntos/errores» («3/1»): el JSON ocupa la mitad
     * que con objetos y el prompt cabe en la URL.
     */
    function computeLandingZones(points) {
        const zones = { A: emptyZones(), B: emptyZones() };
        points.forEach((p) => {
            if (!stats.hasRealCoords(p) || !zones[p.equipo]) return;
            const key = p.tipoAccion === ACTION.POINT ? 'pts' : p.tipoAccion === ACTION.ERROR ? 'err' : null;
            if (!key) return;
            const zone = landingZone(p.coordenadas, p.equipo);
            const cell = typeof zone === 'string' ? zones[p.equipo][zone] : zones[p.equipo][zone.row][zone.col];
            cell[key]++;
        });
        const toText = (node) =>
            'pts' in node ? `${node.pts}/${node.err}` : Object.fromEntries(Object.entries(node).map(([k, v]) => [k, toText(v)]));
        return { A: toText(zones.A), B: toText(zones.B) };
    }

    /** Errores por gesto técnico de un jugador (computePlayerTotals sólo da los puntos). */
    function errorsBySkill(points, playerId) {
        const counts = Object.fromEntries(SKILLS.map((s) => [s.key, 0]));
        points.forEach((p) => {
            if (p.jugadorId === playerId && p.tipoAccion === ACTION.ERROR && p.actionDetail in counts) counts[p.actionDetail]++;
        });
        return nonZero(counts);
    }

    /**
     * @typedef {Object} MatchDigest Resumen listo para `JSON.stringify` (claves en español,
     * como el resto de exportaciones).
     */

    /**
     * Resume un partido (en curso o del historial).
     * @param {Object} match Estado del partido (`config`, `sets`, `points`, `matchTimeSeconds`…).
     * @returns {MatchDigest}
     */
    function buildMatchDigest(match) {
        const config = match.config || {};
        // La modalidad va aparte (`partido.modalidad`), no dentro de las reglas
        const { modality: _modalityId, ...rules } = normalizeRules(config);
        const mode = modality.get(config);
        const roster = modality.rosterIds(config);
        const points = stats.withServingTeam(match.points || [], config.firstServer);
        const rallies = points.filter((p) => p.tipoAccion !== ACTION.TIMEOUT);
        const pro = stats.computeProIndicators(points, config);
        const totals = stats.computePlayerTotals(points, config);
        const detailed = rallies.some((p) => roster.includes(p.jugadorId));

        const sets = (match.sets || [])
            .filter((set) => set.scoreA + set.scoreB > 0)
            .map((set, index) => ({ set: index + 1, marcador: `${set.scoreA}-${set.scoreB}`, ganador: getSetWinner(set, index, rules) }));

        const team = (id) => {
            const own = rallies.filter((p) => p.equipo === id);
            const proTeam = pro.teams[id];
            return {
                nombre: config[`team${id}`] || id,
                puntosGanados: rallies.filter((p) => getPointWinner(p) === id).length,
                puntosDirectos: own.filter((p) => p.tipoAccion === ACTION.POINT && p.actionDetail !== 'FastScore').length,
                erroresPropios: own.filter((p) => p.tipoAccion === ACTION.ERROR).length,
                sideOutPct: round1(proTeam.sideOutPct),
                breakPct: round1(proTeam.breakPct),
                aces: proTeam.aces,
                erroresSaque: proTeam.serveErrors,
                recepcionMedia: round1(proTeam.reception.average)
            };
        };

        const players = detailed
            ? roster.map((id) => {
                  const p = totals[id];
                  const actions = p.pts + p.errs;
                  return {
                      id,
                      nombre: p.name,
                      equipo: p.team,
                      puntos: p.pts,
                      errores: p.errs,
                      eficaciaPct: actions ? round1(((p.pts - p.errs) / actions) * 100) : null,
                      puntosPorGesto: nonZero(p.skills),
                      erroresPorGesto: errorsBySkill(points, id),
                      recepcionMedia: round1(pro.players[id].average)
                  };
              })
            : [];

        const winner = getMatchWinner(match.sets || [], rules);
        return {
            partido: {
                modalidad: { superficie: mode.surface === 'indoor' ? 'piso' : 'playa', jugadoresPorEquipo: mode.teamSize },
                equipoA: config.teamA,
                equipoB: config.teamB,
                reglas: rules,
                sets,
                setsGanados: countSetsWon(match.sets || [], rules),
                ganador: winner || null,
                terminado: Boolean(match.finishedAt || winner),
                duracionMin: Math.round((match.matchTimeSeconds || 0) / 60),
                rallies: rallies.length,
                scoutDetallado: detailed
            },
            equipos: { A: team('A'), B: team('B') },
            jugadores: players,
            zonasDeCaida: computeLandingZones(rallies)
        };
    }

    /**
     * Asistente por id (o el predeterminado si no existe, p. ej. un valor guardado antiguo).
     * @param {string} [id]
     */
    const getAssistant = (id) => AI_ASSISTANTS.find((a) => a.id === id) || AI_ASSISTANTS[0];

    /**
     * Enlace que abre el asistente con el prompt escrito. Se abre sin texto
     * (`prefilled: false`) si el sitio no admite precargarlo (`reason: 'unsupported'`)
     * o si la URL saldría demasiado larga (`reason: 'tooLong'`): el prompt se pega a mano.
     * @param {string} prompt
     * @param {string} [assistantId] Id de AI_ASSISTANTS (por defecto, el primero).
     * @returns {{url:string, prefilled:boolean, reason:(null|'unsupported'|'tooLong'), assistant:Object}}
     */
    function buildAssistantUrl(prompt, assistantId) {
        const assistant = getAssistant(assistantId);
        if (!assistant.param) return { url: assistant.url, prefilled: false, reason: 'unsupported', assistant };
        const url = `${assistant.url}?${assistant.param}=${encodeURIComponent(prompt)}`;
        return url.length <= AI_MAX_URL_LENGTH
            ? { url, prefilled: true, reason: null, assistant }
            : { url: assistant.url, prefilled: false, reason: 'tooLong', assistant };
    }

    VP.aiCoach = Object.freeze({ buildMatchDigest, buildAssistantUrl, getAssistant, landingZone });
    if (typeof module !== 'undefined' && module.exports) module.exports = VP.aiCoach;
})(typeof window !== 'undefined' ? window : globalThis);

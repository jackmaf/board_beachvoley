/**
 * @file modality.js
 * @description Modalidades de juego (voley playa 2×2, 3×3, 4×4, 5×5 y voleibol de piso 6×6).
 * Funciones PURAS: traducen el id de modalidad guardado en un partido o torneo a lo que
 * cambia entre modalidades (jugadores por equipo, medidas de la cancha, reglas por
 * defecto, tiempos muertos). El catálogo está en `constants.MODALITIES`.
 *
 * Todo dato sin `modality` (partidos y torneos de antes) es de voley playa 2×2: así
 * los datos guardados siguen valiendo sin migrarlos.
 *
 * Los jugadores siguen el esquema que ya usaba la app, ampliado a N:
 *  - partido:          `config.pA1 … config.pAn`, `config.pB1 … config.pBn` (ids 'A1'…'Bn').
 *  - equipo de torneo: `p1 … pn` (y en cada partido del cuadro `teamA_p1 … teamA_pn`).
 * Los dorsales (sólo voleibol de piso) van en `config.nA1 …` y en `n1 … nn` del equipo.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { MODALITIES, DEFAULT_MODALITY } = VP.constants;

    /** Ids de las modalidades, en el orden del selector. */
    const IDS = Object.freeze(Object.keys(MODALITIES));

    /** ¿Es un id de modalidad conocido? */
    const isValid = (id) => Object.prototype.hasOwnProperty.call(MODALITIES, id);

    /**
     * Modalidad a partir de su id o de cualquier objeto que la lleve: config de partido,
     * partido guardado (`{ config }`) o torneo. Desconocida o sin valor → playa 2×2.
     * @param {string|Object|null|undefined} source
     */
    function get(source) {
        const id = typeof source === 'string' ? source : source?.modality ?? source?.config?.modality;
        return MODALITIES[isValid(id) ? id : DEFAULT_MODALITY];
    }

    /** Id de la modalidad de un dato (los antiguos, sin `modality`, son 'beach-2'). */
    const idOf = (source) => get(source).id;

    /** Jugadores por equipo. */
    const teamSize = (source) => get(source).teamSize;

    /** Números de jugador de un equipo: [1, 2, …, n]. */
    const numbers = (source) => Array.from({ length: teamSize(source) }, (_, i) => i + 1);

    /** Ids de los jugadores de un equipo: 'A' → ['A1', 'A2', …]. */
    const teamPlayerIds = (team, source) => numbers(source).map((n) => `${team}${n}`);

    /** Ids de todos los jugadores del partido: A1…An, B1…Bn. */
    const rosterIds = (source) => [...teamPlayerIds('A', source), ...teamPlayerIds('B', source)];

    /** ¿Tiene forma de id de jugador ('A1', 'B6'…)? Excluye 'Eq.A' y 'Fast_A'. */
    const isPlayerId = (id) => typeof id === 'string' && /^[AB][1-9]\d*$/.test(id);

    /** Claves de los jugadores de un equipo de torneo: ['p1', 'p2', …]. */
    const playerKeys = (source) => numbers(source).map((n) => `p${n}`);

    /** Claves de los dorsales de un equipo de torneo: ['n1', 'n2', …]. */
    const jerseyKeys = (source) => numbers(source).map((n) => `n${n}`);

    /** Medidas reales de la cancha en metros: { width, length }. */
    const courtMeters = (source) => get(source).court;

    /** Reglas por defecto de la modalidad: { maxSets, ptsNormal, ptsTiebreak }. */
    const defaultRules = (source) => get(source).rules;

    /** Tiempos muertos por equipo y set. */
    const timeoutsPerSet = (source) => get(source).timeoutsPerSet;

    /** ¿Los equipos son duplas? (los textos dicen «dupla» o «equipo»). */
    const isPair = (source) => get(source).pair;

    /** ¿La modalidad usa dorsales? */
    const usesJerseys = (source) => get(source).jerseys;

    /**
     * Nombres de los jugadores de un equipo de torneo (`{ p1, p2, … }`) en orden.
     * @returns {string[]} Con `teamSize` entradas ('' si falta).
     */
    const teamPlayers = (team, source) => playerKeys(source).map((key) => (team && team[key]) || '');

    VP.modality = Object.freeze({
        IDS,
        isValid,
        get,
        idOf,
        teamSize,
        numbers,
        teamPlayerIds,
        rosterIds,
        isPlayerId,
        playerKeys,
        jerseyKeys,
        courtMeters,
        defaultRules,
        timeoutsPerSet,
        isPair,
        usesJerseys,
        teamPlayers
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.modality;
})(typeof window !== 'undefined' ? window : globalThis);

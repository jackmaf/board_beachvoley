/**
 * @file tournament-engine.js
 * @description Lógica pura de torneos: generación de partidos (Round Robin y
 * Eliminación Directa), registro de resultados, avance de ganadores en el
 * cuadro, pases automáticos por BYE, tabla de clasificación y campeón.
 *
 * Todas las funciones trabajan sobre objetos planos y MUTAN el torneo que
 * reciben (salvo `createTournament`, que lo crea). Quien llama es responsable
 * de persistirlo (ver `VP.storage.updateTournament`).
 *
 * Forma de un torneo guardado:
 * {
 *   id, name, category, gender, format, status, createdAt,
 *   config_sets: { maxSets, ptsNormal, ptsTiebreak },
 *   teams: ['Dupla 1', 'Dupla 2', …],
 *   matches: [TournamentMatch, …]
 * }
 *
 * Forma de un partido del torneo (TournamentMatch):
 * {
 *   id, round, teamA, teamB,               // round = 0 es la primera ronda
 *   teamA_p1, teamA_p2, teamB_p1, teamB_p2, // jugadores (opcionales; hasta _pN según la modalidad)
 *   teamA_n1 …                             // dorsales (opcionales, voleibol de piso)
 *   status: 'programado' | 'finalizado',
 *   score: '2 - 1',                        // sets ganados A - B
 *   winner: 'teamA' | 'teamB',             // presente cuando está finalizado
 *   walkover: true,                        // si se resolvió por BYE
 *   nextMatchId, nextMatchSlot             // sólo en eliminación directa
 * }
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { TOURNAMENT_FORMAT, MATCH_STATUS, SLOT, STANDING_POINTS, GROUPS_DEFAULTS } = VP.constants;
    const { createId } = VP.utils;
    const { normalizeRules } = VP.rules;

    /** ¿El nombre corresponde a una dupla real (no TBD ni BYE)? */
    function isRealTeam(name) {
        return Boolean(name) && name !== SLOT.TBD && name !== SLOT.BYE;
    }

    /** ¿Se puede jugar ya este partido? (dos duplas reales y aún no finalizado) */
    function isPlayable(match) {
        return match.status !== MATCH_STATUS.FINISHED && isRealTeam(match.teamA) && isRealTeam(match.teamB);
    }

    /** Crea un partido vacío con la forma estándar. */
    function createMatch(teamA, teamB, round = 0) {
        return {
            id: createId('m'),
            round,
            teamA,
            teamB,
            status: MATCH_STATUS.SCHEDULED,
            score: '0 - 0',
            nextMatchId: null,
            nextMatchSlot: null
        };
    }

    /** Claves de jugador (`p1`…) y dorsal (`n1`…) de un equipo. */
    const MEMBER_KEY = /^[pn][1-9]\d*$/;

    /**
     * Copia los jugadores (y dorsales) de un equipo a un hueco (`teamA` / `teamB`) del
     * partido: `teamA_p1`, `teamA_p2`… Los que el equipo no trae se borran del hueco.
     */
    function assignTeam(match, slot, team) {
        match[slot] = team.name;
        const prefix = `${slot}_`;
        Object.keys(match).forEach((key) => {
            if (key.startsWith(prefix) && MEMBER_KEY.test(key.slice(prefix.length))) delete match[key];
        });
        Object.entries(team).forEach(([key, value]) => {
            if (MEMBER_KEY.test(key) && value) match[prefix + key] = value;
        });
    }

    /**
     * Lee los jugadores de un hueco del partido: `{ name, p1, p2, … }` con al menos
     * `size` jugadores ('' si falta) y los dorsales que tenga (`n1`…).
     * @param {Object} match
     * @param {'teamA'|'teamB'} slot
     * @param {number} [size=2] Jugadores por equipo de la modalidad del torneo.
     */
    function getSlotTeam(match, slot, size = 2) {
        const team = { name: match[slot] };
        const prefix = `${slot}_`;
        for (let n = 1; n <= size; n++) team[`p${n}`] = '';
        Object.keys(match).forEach((key) => {
            const member = key.slice(prefix.length);
            if (key.startsWith(prefix) && MEMBER_KEY.test(member)) team[member] = match[key] || '';
        });
        return team;
    }

    /**
     * Round Robin: todos contra todos → n·(n-1)/2 partidos.
     * @param {Array<{name:string,p1:string,p2:string}>} teams
     */
    function generateRoundRobin(teams) {
        const matches = [];
        for (let i = 0; i < teams.length; i++) {
            for (let j = i + 1; j < teams.length; j++) {
                const match = createMatch(teams[i].name, teams[j].name, 0);
                assignTeam(match, 'teamA', teams[i]);
                assignTeam(match, 'teamB', teams[j]);
                matches.push(match);
            }
        }
        return matches;
    }

    /**
     * Orden estándar de cabezas de serie en un cuadro de `size` plazas.
     * Para 8 → [1, 8, 4, 5, 2, 7, 3, 6]. Así los BYE (las "semillas" más altas)
     * siempre se emparejan con duplas reales y nunca hay un "BYE vs BYE".
     * @param {number} size Potencia de 2.
     * @returns {number[]} Semillas (1-based) en orden de aparición en el cuadro.
     */
    function bracketSeedOrder(size) {
        let order = [1, 2];
        while (order.length < size) {
            const nextSize = order.length * 2;
            order = order.flatMap((seed) => [seed, nextSize + 1 - seed]);
        }
        return order;
    }

    /**
     * Eliminación directa completa: genera TODAS las rondas hasta la final y
     * enlaza cada partido con el siguiente mediante `nextMatchId`/`nextMatchSlot`.
     *
     * El array resultante queda ordenado por ronda:
     *   [ ronda 0 (n/2 partidos) | ronda 1 (n/4) | … | final ]
     *
     * @param {Array<{name:string,p1:string,p2:string}>} teams
     */
    function generateKnockout(teams) {
        const size = Math.max(2, 2 ** Math.ceil(Math.log2(teams.length)));
        const seeds = bracketSeedOrder(size).map((seed) => teams[seed - 1] || { name: SLOT.BYE });

        // 1) Crear los partidos de cada ronda
        const rounds = [];
        for (let round = 0, count = size / 2; count >= 1; round++, count /= 2) {
            rounds.push(Array.from({ length: count }, () => createMatch(SLOT.TBD, SLOT.TBD, round)));
        }

        // 2) Colocar las duplas en la primera ronda
        rounds[0].forEach((match, i) => {
            assignTeam(match, 'teamA', seeds[i * 2]);
            assignTeam(match, 'teamB', seeds[i * 2 + 1]);
        });

        // 3) Enlazar cada partido con su "padre" de la ronda siguiente.
        //    Los partidos 0 y 1 alimentan al 0 de la siguiente ronda (huecos A y B), etc.
        for (let r = 0; r < rounds.length - 1; r++) {
            rounds[r].forEach((match, i) => {
                match.nextMatchId = rounds[r + 1][Math.floor(i / 2)].id;
                match.nextMatchSlot = i % 2 === 0 ? 'teamA' : 'teamB';
            });
        }

        return rounds.flat();
    }

    /**
     * Planifica tamaños equilibrados de grupos (3 o 4 duplas por grupo) para `teamCount` equipos.
     * Con 6+ duplas todos los grupos quedan de 3 o 4 (nunca de 2 ni de 5).
     * @param {number} teamCount
     * @param {number} [preferredSize=3] 3 o 4 duplas por grupo.
     * @returns {number[]} Tamaños de cada grupo, cuya suma es `teamCount`.
     */
    function planGroups(teamCount, preferredSize = GROUPS_DEFAULTS.groupSize) {
        if (teamCount < 4) return [];
        if (teamCount < GROUPS_DEFAULTS.minTeams) return [teamCount];
        const pref = Number(preferredSize) === 4 ? 4 : 3;
        const numGroups = pref === 4 ? Math.max(2, Math.ceil(teamCount / 4)) : Math.max(2, Math.floor(teamCount / 3));
        const base = Math.floor(teamCount / numGroups);
        const extra = teamCount % numGroups;
        return Array.from({ length: numGroups }, (_, i) => base + (i < extra ? 1 : 0));
    }

    /**
     * Construye los cruces de eliminación directa a partir de los grupos,
     * separando en mitades opuestas del cuadro al 1.º y 2.º del mismo grupo
     * para evitar revanchas inmediatas en primera ronda.
     * @param {string[]} groupIds Ej. ['A', 'B', 'C']
     * @param {number} advancePerGroup 1 o 2
     * @returns {Array<{group:string, rank:number} | null>} Longitud potencia de 2 (`null` = BYE).
     */
    function buildGroupBracketSlots(groupIds, advancePerGroup) {
        const numGroups = groupIds.length;
        const total = numGroups * advancePerGroup;
        const bracketSize = Math.max(2, 2 ** Math.ceil(Math.log2(total)));
        const seedOrder = bracketSeedOrder(bracketSize); // Ej. 8 → [1,8,4,5,2,7,3,6]

        // Mapa semilla (1-based) → mitad del cuadro (0 = superior, 1 = inferior) y semilla rival
        const seedMeta = new Map();
        for (let i = 0; i < seedOrder.length; i++) {
            const seed = seedOrder[i];
            const oppSeed = seedOrder[i % 2 === 0 ? i + 1 : i - 1];
            seedMeta.set(seed, { half: i < seedOrder.length / 2 ? 0 : 1, oppSeed });
        }

        // Semillas 1..numGroups: primeros de cada grupo
        const bySeed = new Map();
        const winnerHalf = new Map();
        groupIds.forEach((group, idx) => {
            const seed = idx + 1;
            bySeed.set(seed, { group, rank: 1 });
            winnerHalf.set(group, seedMeta.get(seed).half);
        });

        // Semillas siguientes (2.º de cada grupo): priorizar mitad opuesta y rival de otro grupo
        if (advancePerGroup >= 2) {
            const freeSeeds = [];
            for (let s = numGroups + 1; s <= total; s++) freeSeeds.push(s);
            groupIds.forEach((group) => {
                const wantHalf = 1 - winnerHalf.get(group);
                const pick = (predicate) => {
                    const idx = freeSeeds.findIndex(predicate);
                    return idx >= 0 ? freeSeeds.splice(idx, 1)[0] : null;
                };
                const diffOpp = (s) => bySeed.get(seedMeta.get(s).oppSeed)?.group !== group;
                const chosen =
                    pick((s) => seedMeta.get(s).half === wantHalf && diffOpp(s)) ??
                    pick((s) => diffOpp(s)) ??
                    freeSeeds.shift();
                bySeed.set(chosen, { group, rank: 2 });
            });
        }

        return seedOrder.map((seed) => bySeed.get(seed) || null);
    }

    /**
     * Construye los cruces del cuadro de repechaje / consolación con las posiciones
     * que no clasificaron al cuadro principal (ej. 3.º y 4.º de cada grupo),
     * separando duplas del mismo grupo en mitades opuestas cuando es posible.
     * Devuelve `[]` si hay menos de 2 duplas eliminadas.
     */
    function buildRepechageBracketSlots(groups, advancePerGroup) {
        const layers = [];
        const maxGroupSize = Math.max(0, ...groups.map((g) => g.teams.length));
        for (let rank = advancePerGroup + 1; rank <= maxGroupSize; rank++) {
            const layer = groups
                .filter((g) => g.teams.length >= rank)
                .map((g) => ({ group: g.id, rank }));
            if (layer.length) layers.push(layer);
        }
        const flat = layers.flat();
        if (flat.length < 2) return [];

        const total = flat.length;
        const bracketSize = Math.max(2, 2 ** Math.ceil(Math.log2(total)));
        const seedOrder = bracketSeedOrder(bracketSize);
        const seedMeta = new Map();
        for (let i = 0; i < seedOrder.length; i++) {
            const seed = seedOrder[i];
            const oppSeed = seedOrder[i % 2 === 0 ? i + 1 : i - 1];
            seedMeta.set(seed, { half: i < seedOrder.length / 2 ? 0 : 1, oppSeed });
        }

        const bySeed = new Map();
        const firstHalf = new Map();
        const firstLayer = layers[0] || [];
        firstLayer.forEach((entry, idx) => {
            const seed = idx + 1;
            bySeed.set(seed, entry);
            firstHalf.set(entry.group, seedMeta.get(seed).half);
        });

        const freeSeeds = [];
        for (let s = firstLayer.length + 1; s <= total; s++) freeSeeds.push(s);

        layers.slice(1).flat().forEach((entry) => {
            const wantHalf = firstHalf.has(entry.group) ? 1 - firstHalf.get(entry.group) : 0;
            const pick = (predicate) => {
                const idx = freeSeeds.findIndex(predicate);
                return idx >= 0 ? freeSeeds.splice(idx, 1)[0] : null;
            };
            const diffOpp = (s) => bySeed.get(seedMeta.get(s).oppSeed)?.group !== entry.group;
            const chosen =
                pick((s) => seedMeta.get(s).half === wantHalf && diffOpp(s)) ??
                pick((s) => diffOpp(s)) ??
                freeSeeds.shift();
            bySeed.set(chosen, entry);
        });

        return seedOrder.map((seed) => bySeed.get(seed) || null);
    }

    /** Crea los partidos enlazados de un cuadro de eliminación directa (`main` o `repechage`) desde `slots`. */
    function buildKnockoutBracketFromSlots(slots, bracket) {
        if (slots.length < 2) return [];
        const rounds = [];
        for (let round = 0, count = slots.length / 2; count >= 1; round++, count /= 2) {
            rounds.push(
                Array.from({ length: count }, () => ({
                    ...createMatch(SLOT.TBD, SLOT.TBD, round),
                    stage: 'knockout',
                    bracket
                }))
            );
        }
        rounds[0].forEach((match, i) => {
            const a = slots[i * 2];
            const b = slots[i * 2 + 1];
            if (a) match.sourceA = a;
            else match.teamA = SLOT.BYE;
            if (b) match.sourceB = b;
            else match.teamB = SLOT.BYE;
        });
        for (let r = 0; r < rounds.length - 1; r++) {
            rounds[r].forEach((match, i) => {
                match.nextMatchId = rounds[r + 1][Math.floor(i / 2)].id;
                match.nextMatchSlot = i % 2 === 0 ? 'teamA' : 'teamB';
            });
        }
        return rounds.flat();
    }

    /**
     * Genera un torneo de Fase de Grupos (todos contra todos en grupos de 3-4)
     * seguido de Cuadro Principal y, opcionalmente (por defecto sí), Cuadro de
     * Repechaje / Consolación para las duplas que no clasificaron al principal.
     */
    function generateGroupsKnockout(teams, options = {}) {
        const groupSize = Number(options.groupSize) === 4 ? 4 : GROUPS_DEFAULTS.groupSize;
        const advancePerGroup = Number(options.advancePerGroup) === 1 ? 1 : GROUPS_DEFAULTS.advancePerGroup;
        const repechage = options.repechage !== undefined ? Boolean(options.repechage) : GROUPS_DEFAULTS.repechage;
        const sizes = planGroups(teams.length, groupSize);

        // 1) Repartir duplas en grupos A, B, C… y crear los Round Robin por grupo
        const groups = [];
        const perGroupMatches = [];
        let cursor = 0;
        sizes.forEach((size, idx) => {
            const id = String.fromCharCode(65 + idx);
            const slice = teams.slice(cursor, cursor + size);
            cursor += size;
            groups.push({ id, teams: slice.map((t) => t.name) });
            const rr = generateRoundRobin(slice).map((m) => ({ ...m, stage: 'group', group: id }));
            perGroupMatches.push(rr);
        });

        // Intercalar partidos entre grupos para que las duplas descansen entre juegos
        const groupMatches = [];
        const maxLen = Math.max(0, ...perGroupMatches.map((list) => list.length));
        for (let i = 0; i < maxLen; i++) {
            perGroupMatches.forEach((list) => {
                if (list[i]) groupMatches.push(list[i]);
            });
        }

        // 2) Crear cuadro principal y (si aplica) cuadro de repechaje / consolación
        const mainSlots = buildGroupBracketSlots(groups.map((g) => g.id), advancePerGroup);
        const mainMatches = buildKnockoutBracketFromSlots(mainSlots, 'main');
        const repSlots = repechage ? buildRepechageBracketSlots(groups, advancePerGroup) : [];
        const repMatches = buildKnockoutBracketFromSlots(repSlots, 'repechage');

        return {
            groups,
            groupSettings: { groupSize, advancePerGroup, repechage },
            matches: [...groupMatches, ...mainMatches, ...repMatches]
        };
    }

    /**
     * Genera los partidos de fase de grupos (intercalados entre grupos) a partir
     * de `groups` y un mapa `name -> team` con jugadores y dorsales.
     */
    function buildInterleavedGroupMatches(groups, teamByName) {
        const perGroupMatches = groups.map((g) => {
            const slice = g.teams.map((name) => teamByName.get(name) || { name });
            return generateRoundRobin(slice).map((m) => ({ ...m, stage: 'group', group: g.id }));
        });
        const out = [];
        const maxLen = Math.max(0, ...perGroupMatches.map((list) => list.length));
        for (let i = 0; i < maxLen; i++) {
            perGroupMatches.forEach((list) => {
                if (list[i]) out.push(list[i]);
            });
        }
        return out;
    }

    /**
     * Mueve una dupla dentro del mismo grupo o de un grupo a otro (antes de jugar
     * ningún partido) y regenera los partidos de la fase de grupos conservando
     * jugadores, dorsales, llaves y pagos.
     *
     * Si el grupo de origen sólo tiene 2 duplas y se intenta sacar una a otro grupo,
     * la intercambia con la dupla del puesto destino para no dejar un grupo con 1 dupla.
     *
     * @param {Object} tournament
     * @param {string} fromGroupId
     * @param {string} teamName
     * @param {string} toGroupId
     * @param {number} toIndex Posición destino en `toGroup.teams` (0-based).
     * @returns {{ok:true, swapped:boolean, swappedWith?:string} | {ok:false, code:string}}
     */
    function moveTeamInGroups(tournament, fromGroupId, teamName, toGroupId, toIndex) {
        if (tournament?.format !== TOURNAMENT_FORMAT.GROUPS_KNOCKOUT || !canReshuffle(tournament)) {
            return { ok: false, code: 'cannotReshuffle' };
        }
        const fromGroup = tournament.groups?.find((g) => g.id === fromGroupId);
        const toGroup = tournament.groups?.find((g) => g.id === toGroupId);
        if (!fromGroup || !toGroup) return { ok: false, code: 'cannotReshuffle' };
        const fromIndex = fromGroup.teams.indexOf(teamName);
        if (fromIndex < 0) return { ok: false, code: 'cannotReshuffle' };

        const fullTeams = extractTeams(tournament);
        const teamByName = new Map(fullTeams.map((t) => [t.name, t]));
        let swapped = false;
        let swappedWith;

        if (fromGroupId === toGroupId) {
            const clamped = Math.max(0, Math.min(toIndex, fromGroup.teams.length - 1));
            if (clamped === fromIndex) return { ok: true, swapped: false };
            const [moved] = fromGroup.teams.splice(fromIndex, 1);
            fromGroup.teams.splice(clamped, 0, moved);
        } else if (fromGroup.teams.length <= 2) {
            // Un grupo no puede quedarse con menos de 2 duplas: intercambiar con el puesto destino
            const swapIdx = Math.max(0, Math.min(toIndex, toGroup.teams.length - 1));
            swappedWith = toGroup.teams[swapIdx];
            fromGroup.teams[fromIndex] = swappedWith;
            toGroup.teams[swapIdx] = teamName;
            swapped = true;
        } else {
            const clamped = Math.max(0, Math.min(toIndex, toGroup.teams.length));
            fromGroup.teams.splice(fromIndex, 1);
            toGroup.teams.splice(clamped, 0, teamName);
        }

        const groupMatches = buildInterleavedGroupMatches(tournament.groups, teamByName);
        const mainMatches = (tournament.matches || []).filter((m) => m.stage === 'knockout' && (m.bracket || 'main') === 'main');
        const repEnabled = tournament.groupSettings?.repechage !== false;
        const advance = tournament.groupSettings?.advancePerGroup ?? GROUPS_DEFAULTS.advancePerGroup;
        const repMatches = repEnabled
            ? buildKnockoutBracketFromSlots(buildRepechageBracketSlots(tournament.groups, advance), 'repechage')
            : [];
        tournament.matches = [...groupMatches, ...mainMatches, ...repMatches];
        return { ok: true, swapped, swappedWith };
    }

    /**
     * Devuelve las ubicaciones disponibles para añadir una nueva dupla a un torneo
     * (incluso si ya se jugaron partidos) sin tocar ningún resultado existente.
     */
    function getAddTeamTargets(tournament) {
        if (!tournament || tournament.kotc) return [];
        if (tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) {
            return (tournament.groups || []).map((g) => ({
                kind: 'group',
                groupId: g.id,
                count: g.teams.length
            }));
        }
        if (tournament.format === TOURNAMENT_FORMAT.KNOCKOUT) {
            const targets = [];
            const seen = new Set();
            const isNextPlayed = (m) => {
                if (!m.nextMatchId) return false;
                const next = findMatch(tournament, m.nextMatchId);
                return Boolean(next && next.status === MATCH_STATUS.FINISHED && !next.walkover);
            };
            // 1) Huecos BYE cuyo partido siguiente aún no se jugó
            (tournament.matches || []).forEach((m) => {
                if (m.walkover && !isNextPlayed(m)) {
                    const slot = m.teamA === SLOT.BYE ? 'teamA' : m.teamB === SLOT.BYE ? 'teamB' : null;
                    if (!slot) return;
                    const opponent = m[slot === 'teamA' ? 'teamB' : 'teamA'];
                    if (!isRealTeam(opponent)) return;
                    targets.push({ kind: 'bye', matchId: m.id, slot, opponent, round: m.round || 0 });
                    seen.add(`${m.id}:${slot}`);
                }
            });
            // 2) Huecos TBD de partidos aún sin jugar (que no esperen ganador previo)
            const fedSlots = new Set(
                (tournament.matches || [])
                    .filter((m) => m.nextMatchId && m.nextMatchSlot)
                    .map((m) => `${m.nextMatchId}:${m.nextMatchSlot}`)
            );
            (tournament.matches || []).forEach((m) => {
                if (m.status === MATCH_STATUS.FINISHED) return;
                ['teamA', 'teamB'].forEach((slot) => {
                    const key = `${m.id}:${slot}`;
                    if (m[slot] === SLOT.TBD && !fedSlots.has(key) && !seen.has(key)) {
                        const opp = m[slot === 'teamA' ? 'teamB' : 'teamA'];
                        targets.push({ kind: 'tbd', matchId: m.id, slot, opponent: isRealTeam(opp) ? opp : '', round: m.round || 0 });
                        seen.add(key);
                    }
                });
            });
            // 3) Ramas de partidos aún no jugados con dupla real (generan ronda previa / play-in)
            (tournament.matches || []).forEach((m) => {
                if (m.status === MATCH_STATUS.FINISHED) return;
                ['teamA', 'teamB'].forEach((slot) => {
                    const key = `${m.id}:${slot}`;
                    if (isRealTeam(m[slot]) && !fedSlots.has(key) && !seen.has(key)) {
                        targets.push({ kind: 'playin', matchId: m.id, slot, opponent: m[slot], round: m.round || 0 });
                        seen.add(key);
                    }
                });
            });
            return targets;
        }
        return [];
    }

    /**
     * Agrega una nueva dupla/equipo a un torneo ya creado o en curso, sin borrar ni
     * alterar partidos jugados ni estadísticas archivadas.
     *  - Round Robin: crea sólo los partidos nuevos contra las duplas existentes.
     *  - Grupos + Eliminación: la suma al grupo elegido (`options.groupId`) y crea sólo
     *    los partidos nuevos dentro de ese grupo; actualiza repechaje si no se jugó.
     *  - Eliminación directa: ocupa un BYE/TBD disponible o inserta una ronda previa
     *    en la rama elegida (`options.matchId`, `options.slot`) manteniendo intactos los IDs.
     *  - Queen & King: la añade al final de la cola.
     *
     * @param {Object} tournament
     * @param {{name:string, p1?:string, p2?:string}} team
     * @param {{groupId?:string, matchId?:string, slot?:'teamA'|'teamB'}} [options]
     * @returns {{ok:true, addedMatches:number, groupId?:string} | {ok:false, code:string}}
     */
    function addTeamToTournament(tournament, team, options = {}) {
        if (!tournament) return { ok: false, code: 'cannotAddTeam' };
        const name = String(team?.name || '').trim();
        if (!name || name === SLOT.TBD || name === SLOT.BYE) return { ok: false, code: 'teamInvalid' };
        if ((tournament.teams || []).some((existing) => existing.toLowerCase() === name.toLowerCase())) {
            return { ok: false, code: 'teamExists' };
        }
        const cleanTeam = { ...team, name };

        // Queen & King of the Court
        if (tournament.kotc) {
            const res = VP.kotcEngine.addTeam(tournament.kotc, cleanTeam);
            if (!res.ok) return res;
            tournament.teams = [...(tournament.teams || []), name];
            VP.prizeEngine?.syncEntries(tournament);
            return { ok: true, addedMatches: 0 };
        }

        // Round Robin
        if (tournament.format === TOURNAMENT_FORMAT.ROUND_ROBIN) {
            const existing = extractTeams(tournament);
            tournament.teams = [...(tournament.teams || []), name];
            const newMatches = existing.map((rival) => {
                const m = createMatch(rival.name, name, 0);
                assignTeam(m, 'teamA', rival);
                assignTeam(m, 'teamB', cleanTeam);
                return m;
            });
            tournament.matches.push(...newMatches);
            VP.prizeEngine?.syncEntries(tournament);
            return { ok: true, addedMatches: newMatches.length };
        }

        // Grupos + Eliminación directa
        if (tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) {
            const groups = tournament.groups || [];
            if (!groups.length) return { ok: false, code: 'cannotAddTeam' };
            const target =
                groups.find((g) => g.id === options.groupId) ||
                [...groups].sort((a, b) => a.teams.length - b.teams.length)[0];
            const existingInGroup = target.teams.map((tName) => findTeamWithPlayers(tournament, tName));

            tournament.teams = [...(tournament.teams || []), name];
            target.teams.push(name);

            const newMatches = existingInGroup.map((rival) => {
                const m = { ...createMatch(rival.name, name, 0), stage: 'group', group: target.id };
                assignTeam(m, 'teamA', rival);
                assignTeam(m, 'teamB', cleanTeam);
                return m;
            });

            // Insertar justo al final de la fase de grupos (antes de las llaves)
            const firstKoIdx = tournament.matches.findIndex((m) => m.stage === 'knockout');
            if (firstKoIdx >= 0) tournament.matches.splice(firstKoIdx, 0, ...newMatches);
            else tournament.matches.push(...newMatches);

            // Si hay repechaje y aún no se jugó ningún partido de repechaje, actualizar sus huecos
            const repEnabled = tournament.groupSettings?.repechage !== false;
            const repMatches = tournament.matches.filter((m) => m.stage === 'knockout' && m.bracket === 'repechage');
            const repPlayed = repMatches.some((m) => m.status === MATCH_STATUS.FINISHED && !m.walkover);
            if (repEnabled && !repPlayed) {
                const advance = tournament.groupSettings?.advancePerGroup ?? GROUPS_DEFAULTS.advancePerGroup;
                const freshRep = buildKnockoutBracketFromSlots(buildRepechageBracketSlots(groups, advance), 'repechage');
                tournament.matches = [
                    ...tournament.matches.filter((m) => !(m.stage === 'knockout' && m.bracket === 'repechage')),
                    ...freshRep
                ];
            }

            syncGroupKnockout(tournament);
            VP.prizeEngine?.syncEntries(tournament);
            return { ok: true, groupId: target.id, addedMatches: newMatches.length };
        }

        // Eliminación directa
        if (tournament.format === TOURNAMENT_FORMAT.KNOCKOUT) {
            const targets = getAddTeamTargets(tournament);
            if (!targets.length) return { ok: false, code: 'cannotAddTeam' };
            const chosen =
                (options.matchId && targets.find((t) => t.matchId === options.matchId && (!options.slot || t.slot === options.slot))) ||
                targets[0];
            const match = findMatch(tournament, chosen.matchId);
            if (!match) return { ok: false, code: 'cannotAddTeam' };

            if (chosen.kind === 'bye') {
                // Deshacer el pase directo por BYE (si el siguiente partido no se jugó)
                match.status = MATCH_STATUS.SCHEDULED;
                delete match.walkover;
                delete match.winner;
                match.score = '0 - 0';
                if (match.nextMatchId) {
                    const next = findMatch(tournament, match.nextMatchId);
                    if (next && (next.status !== MATCH_STATUS.FINISHED || next.walkover)) {
                        if (next.walkover) {
                            next.status = MATCH_STATUS.SCHEDULED;
                            delete next.walkover;
                            delete next.winner;
                            next.score = '0 - 0';
                        }
                        assignTeam(next, match.nextMatchSlot, { name: SLOT.TBD });
                    }
                }
                assignTeam(match, chosen.slot, cleanTeam);
                tournament.teams = [...(tournament.teams || []), name];
                resolveByes(tournament);
                VP.prizeEngine?.syncEntries(tournament);
                return { ok: true, addedMatches: 0 };
            }

            if (chosen.kind === 'tbd') {
                assignTeam(match, chosen.slot, cleanTeam);
                tournament.teams = [...(tournament.teams || []), name];
                resolveByes(tournament);
                VP.prizeEngine?.syncEntries(tournament);
                return { ok: true, addedMatches: 0 };
            }

            // kind === 'playin': insertar ronda previa alimentando la rama elegida sin tocar IDs existentes
            const size = VP.modality.teamSize(tournament);
            const existingTeam = getSlotTeam(match, chosen.slot, size);
            assignTeam(match, chosen.slot, { name: SLOT.TBD });

            let playInRound = (match.round || 0) - 1;
            if (playInRound < 0) {
                tournament.matches.forEach((m) => {
                    m.round = (m.round || 0) + 1;
                });
                playInRound = 0;
            }

            const playIn = createMatch(existingTeam.name, name, playInRound);
            assignTeam(playIn, 'teamA', existingTeam);
            assignTeam(playIn, 'teamB', cleanTeam);
            playIn.nextMatchId = match.id;
            playIn.nextMatchSlot = chosen.slot;
            tournament.matches.unshift(playIn);
            tournament.teams = [...(tournament.teams || []), name];
            VP.prizeEngine?.syncEntries(tournament);
            return { ok: true, addedMatches: 1 };
        }

        return { ok: false, code: 'cannotAddTeam' };
    }

    /**
     * Retira/elimina una dupla de un torneo (antes o durante el torneo) por retiro
     * o inasistencia, ajustando partidos, llaves, grupos y premios sin romper el resto.
     *  - Round Robin: quita los partidos de esa dupla y recalcula la tabla.
     *  - Grupos + Eliminación: la quita de su grupo, borra sus partidos de grupo,
     *    recalcula clasificados/repechaje y convierte puestos vacíos en BYE.
     *  - Eliminación directa: sustituye sus huecos pendientes por BYE para que su
     *    rival avance por pase directo (W.O.) conservando los partidos ya jugados.
     *  - Queen & King: la quita de la cola o del trono (mín. 3 duplas para seguir).
     *
     * @param {Object} tournament
     * @param {string} teamName
     * @returns {{ok:true, removedMatches:number} | {ok:false, code:string}}
     */
    function removeTeamFromTournament(tournament, teamName) {
        if (!tournament || !teamName) return { ok: false, code: 'cannotRemoveTeam' };
        const teams = tournament.teams || [];
        const teamIdx = teams.indexOf(teamName);
        if (teamIdx < 0) return { ok: false, code: 'cannotRemoveTeam' };

        // Queen & King of the Court
        if (tournament.kotc) {
            const res = VP.kotcEngine.removeTeam(tournament.kotc, teamName);
            if (!res.ok) return res;
            tournament.teams = teams.filter((n) => n !== teamName);
            VP.prizeEngine?.syncEntries(tournament);
            return { ok: true, removedMatches: 0 };
        }

        if (teams.length <= 2) return { ok: false, code: 'cannotRemoveTeam' };

        // Round Robin
        if (tournament.format === TOURNAMENT_FORMAT.ROUND_ROBIN) {
            const before = tournament.matches.length;
            tournament.teams = teams.filter((n) => n !== teamName);
            tournament.matches = tournament.matches.filter((m) => m.teamA !== teamName && m.teamB !== teamName);
            VP.prizeEngine?.syncEntries(tournament);
            return { ok: true, removedMatches: before - tournament.matches.length };
        }

        // Grupos + Eliminación directa
        if (tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) {
            const groups = tournament.groups || [];
            const group = groups.find((g) => g.teams.includes(teamName));
            if (!group || group.teams.length <= 1) return { ok: false, code: 'cannotRemoveTeam' };

            const before = tournament.matches.length;
            tournament.teams = teams.filter((n) => n !== teamName);
            group.teams = group.teams.filter((n) => n !== teamName);
            tournament.matches = tournament.matches.filter(
                (m) => !(m.stage === 'group' && (m.teamA === teamName || m.teamB === teamName))
            );
            const removedMatches = before - tournament.matches.length;

            // Si la dupla ya estaba en algún partido de eliminación aún no jugado, sustituir por BYE/TBD
            tournament.matches.forEach((m) => {
                if (m.stage !== 'knockout') return;
                if (m.status === MATCH_STATUS.FINISHED && !m.walkover) return;
                const next = m.nextMatchId ? findMatch(tournament, m.nextMatchId) : null;
                if (m.walkover && next && next.status === MATCH_STATUS.FINISHED && !next.walkover) return;
                ['teamA', 'teamB'].forEach((slot) => {
                    if (m[slot] !== teamName) return;
                    if (m.walkover) {
                        m.status = MATCH_STATUS.SCHEDULED;
                        delete m.walkover;
                        delete m.winner;
                        m.score = '0 - 0';
                    }
                    const sourceKey = slot === 'teamA' ? 'sourceA' : 'sourceB';
                    assignTeam(m, slot, { name: m[sourceKey] ? SLOT.TBD : SLOT.BYE });
                });
            });

            // Si hay repechaje sin partidos jugados, reconstruirlo para reflejar el nuevo tamaño del grupo
            const repEnabled = tournament.groupSettings?.repechage !== false;
            const repMatches = tournament.matches.filter((m) => m.stage === 'knockout' && m.bracket === 'repechage');
            const repPlayed = repMatches.some((m) => m.status === MATCH_STATUS.FINISHED && !m.walkover);
            if (repEnabled && !repPlayed) {
                const advance = tournament.groupSettings?.advancePerGroup ?? GROUPS_DEFAULTS.advancePerGroup;
                const freshRep = buildKnockoutBracketFromSlots(buildRepechageBracketSlots(groups, advance), 'repechage');
                tournament.matches = [
                    ...tournament.matches.filter((m) => !(m.stage === 'knockout' && m.bracket === 'repechage')),
                    ...freshRep
                ];
            }

            syncGroupKnockout(tournament);
            VP.prizeEngine?.syncEntries(tournament);
            return { ok: true, removedMatches };
        }

        // Eliminación directa: reemplazar sus huecos aún no jugados por BYE (pase directo al rival)
        if (tournament.format === TOURNAMENT_FORMAT.KNOCKOUT) {
            tournament.teams = teams.filter((n) => n !== teamName);
            let touched = 0;
            tournament.matches.forEach((m) => {
                if (m.status === MATCH_STATUS.FINISHED && !m.walkover) return;
                const next = m.nextMatchId ? findMatch(tournament, m.nextMatchId) : null;
                if (m.walkover && next && next.status === MATCH_STATUS.FINISHED && !next.walkover) return;
                ['teamA', 'teamB'].forEach((slot) => {
                    if (m[slot] !== teamName) return;
                    if (m.walkover) {
                        m.status = MATCH_STATUS.SCHEDULED;
                        delete m.walkover;
                        delete m.winner;
                        m.score = '0 - 0';
                    }
                    assignTeam(m, slot, { name: SLOT.BYE });
                    touched++;
                });
            });
            resolveByes(tournament);
            VP.prizeEngine?.syncEntries(tournament);
            return { ok: true, removedMatches: touched };
        }

        return { ok: false, code: 'cannotRemoveTeam' };
    }

    /**
     * Crea un torneo nuevo con sus partidos ya generados.
     * @param {Object} input
     * @param {string} input.name
     * @param {string} input.category
     * @param {string} input.gender
     * @param {string} input.format  Valor de `TOURNAMENT_FORMAT`.
     * @param {Object} input.rules   Reglas de los partidos.
     * @param {Array<{name:string,p1:string,p2:string}>} input.teams Con `p1…pN` según la modalidad.
     * @param {string} [input.modality] Id de la modalidad (sin él, playa 2×2).
     * @param {{groupSize?:number, advancePerGroup?:number}} [input.groupSettings] Sólo Grupos + Eliminación.
     */
    function createTournament({ name, category, gender, format, rules, teams, kotc, groupSettings, modality }) {
        const isKnockout = format === TOURNAMENT_FORMAT.KNOCKOUT;
        const isGroupsKnockout = format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT;
        const isKingOfCourt = format === TOURNAMENT_FORMAT.KING_OF_COURT;
        const grouped = isGroupsKnockout ? generateGroupsKnockout(teams, groupSettings) : null;
        const tournament = {
            id: createId('t'),
            createdAt: Date.now(),
            name,
            category,
            gender,
            format,
            config_sets: normalizeRules({ ...rules, modality }),
            status: 'creado',
            teams: teams.map((t) => t.name),
            // Queen & King of the Court no tiene partidos: es una sola cancha con cola de duplas
            matches: isKingOfCourt ? [] : isGroupsKnockout ? grouped.matches : isKnockout ? generateKnockout(teams) : generateRoundRobin(teams)
        };
        if (isGroupsKnockout) {
            tournament.groups = grouped.groups;
            tournament.groupSettings = grouped.groupSettings;
        }
        if (VP.modality.isValid(modality)) tournament.modality = modality;
        if (isKnockout || isGroupsKnockout) resolveByes(tournament);
        if (isKingOfCourt) tournament.kotc = VP.kotcEngine.createState(teams, kotc);
        return tournament;
    }

    /** Busca un partido por id. */
    function findMatch(tournament, matchId) {
        return tournament.matches.find((m) => m.id === matchId) || null;
    }

    /** Interpreta un marcador "2 - 1" → {a:2, b:1}. Devuelve null si no es válido. */
    function parseScore(score) {
        const parts = String(score || '').split('-').map((p) => parseInt(p, 10));
        return parts.length === 2 && parts.every(Number.isFinite) ? { a: parts[0], b: parts[1] } : null;
    }

    /**
     * Hueco ganador de un partido finalizado.
     * Usa el campo `winner` y, para datos antiguos que no lo tienen, compara el marcador
     * NUMÉRICAMENTE (antes se comparaban strings y "10" < "9").
     * @returns {'teamA'|'teamB'|null}
     */
    function getWinnerSlot(match) {
        if (match.status !== MATCH_STATUS.FINISHED) return null;
        if (match.winner) return match.winner;
        if (match.teamB === SLOT.BYE) return 'teamA';
        if (match.teamA === SLOT.BYE) return 'teamB';
        const parsed = parseScore(match.score);
        if (!parsed || parsed.a === parsed.b) return null;
        return parsed.a > parsed.b ? 'teamA' : 'teamB';
    }

    /** Coloca al ganador de `match` (con sus jugadores) en el partido siguiente. */
    function advanceWinner(tournament, match) {
        if (!match.nextMatchId) return; // Era la final
        const next = findMatch(tournament, match.nextMatchId);
        const winnerSlot = getWinnerSlot(match);
        if (!next || !winnerSlot) return;
        assignTeam(next, match.nextMatchSlot, getSlotTeam(match, winnerSlot));
    }

    /**
     * Resuelve automáticamente los partidos con BYE (pase directo).
     * Se repite hasta que no haya cambios porque un pase puede habilitar otro
     * en la ronda siguiente (datos antiguos podían tener "BYE vs BYE").
     * @returns {boolean} `true` si cambió algo.
     */
    function resolveByes(tournament) {
        const isKo = tournament.format === TOURNAMENT_FORMAT.KNOCKOUT;
        const isGroupsKo = tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT;
        if (!isKo && !isGroupsKo) return false;
        const pool = isGroupsKo ? tournament.matches.filter((m) => m.stage === 'knockout') : tournament.matches;
        let changed = false;
        let keepGoing = true;

        while (keepGoing) {
            keepGoing = false;
            for (const match of pool) {
                if (match.status === MATCH_STATUS.FINISHED) continue;
                const aBye = match.teamA === SLOT.BYE;
                const bBye = match.teamB === SLOT.BYE;
                if (!aBye && !bBye) continue;
                // Esperar si el otro hueco aún no tiene dupla definida
                if ((aBye && match.teamB === SLOT.TBD) || (bBye && match.teamA === SLOT.TBD)) continue;

                match.status = MATCH_STATUS.FINISHED;
                match.walkover = true;
                match.winner = aBye && !bBye ? 'teamB' : 'teamA'; // BYE vs BYE propaga un BYE
                match.score = aBye && bBye ? '0 - 0' : match.winner === 'teamA' ? '1 - 0' : '0 - 1';
                advanceWinner(tournament, match);
                changed = true;
                keepGoing = true;
            }
        }
        return changed;
    }

    /** Cociente oficial FIVB (`for / against`; `Infinity` si no recibió ninguno y sumó > 0). */
    function computeRatio(forVal, againstVal) {
        if (forVal === 0 && againstVal === 0) return 0;
        if (againstVal === 0) return Infinity;
        return forVal / againstVal;
    }

    /** Comparador descendente seguro con `Infinity`. */
    const compareDesc = (a, b) => (a === b ? 0 : b > a ? 1 : -1);

    /** Suma puntos de `setScores` (si el partido guarda los parciales de cada set). */
    function sumMatchPoints(match) {
        if (!Array.isArray(match.setScores) || !match.setScores.length) return null;
        return match.setScores.reduce(
            (acc, s) => {
                const a = Number(s?.a);
                const b = Number(s?.b);
                if (Number.isFinite(a) && Number.isFinite(b)) {
                    acc.a += a;
                    acc.b += b;
                }
                return acc;
            },
            { a: 0, b: 0 }
        );
    }

    /** Construye y ordena filas de tabla de clasificación (FIVB: puntos → cociente de sets → cociente de puntos). */
    function finalizeStandingsRows(table) {
        return [...table.values()]
            .map((row) => ({
                ...row,
                setRatio: computeRatio(row.setsFor, row.setsAgainst),
                pointRatio: computeRatio(row.pointsFor, row.pointsAgainst)
            }))
            .sort(
                (x, y) =>
                    y.points - x.points ||
                    compareDesc(x.setRatio, y.setRatio) ||
                    compareDesc(x.pointRatio, y.pointRatio) ||
                    y.setsFor - y.setsAgainst - (x.setsFor - x.setsAgainst) ||
                    y.setsFor - x.setsFor ||
                    x.team.localeCompare(y.team)
            );
    }

    /** Aplica un partido finalizado a sus dos filas de tabla (sets + puntos de set). */
    function accumulateMatchRow(rowA, rowB, match) {
        const winnerSlot = getWinnerSlot(match);
        const score = parseScore(match.score);
        if (!winnerSlot || !score) return false;
        const [winner, loser] = winnerSlot === 'teamA' ? [rowA, rowB] : [rowB, rowA];
        rowA.played++;
        rowB.played++;
        rowA.setsFor += score.a;
        rowA.setsAgainst += score.b;
        rowB.setsFor += score.b;
        rowB.setsAgainst += score.a;
        const pts = sumMatchPoints(match);
        if (pts) {
            rowA.pointsFor += pts.a;
            rowA.pointsAgainst += pts.b;
            rowB.pointsFor += pts.b;
            rowB.pointsAgainst += pts.a;
        }
        winner.won++;
        winner.points += STANDING_POINTS.win;
        loser.lost++;
        loser.points += STANDING_POINTS.loss;
        return true;
    }

    const emptyStandingRow = (team) => ({
        team,
        played: 0,
        won: 0,
        lost: 0,
        setsFor: 0,
        setsAgainst: 0,
        pointsFor: 0,
        pointsAgainst: 0,
        points: 0
    });

    /**
     * Clasificación de cada grupo en un torneo «Grupos + Eliminación directa».
     * Incluye todas las duplas del grupo, cociente de sets (`setRatio`),
     * cociente de puntos (`pointRatio`), progreso y marca de clasificados.
     */
    function computeGroupStandings(tournament) {
        if (tournament.format !== TOURNAMENT_FORMAT.GROUPS_KNOCKOUT || !tournament.groups?.length) return [];
        const advance = tournament.groupSettings?.advancePerGroup ?? GROUPS_DEFAULTS.advancePerGroup;

        return tournament.groups.map((group) => {
            const matches = tournament.matches.filter((m) => m.stage === 'group' && m.group === group.id);
            const table = new Map(group.teams.map((team) => [team, emptyStandingRow(team)]));
            let done = 0;
            matches.forEach((match) => {
                if (!isRealTeam(match.teamA) || !isRealTeam(match.teamB)) return;
                const rowA = table.get(match.teamA);
                const rowB = table.get(match.teamB);
                if (!rowA || !rowB) return;
                if (accumulateMatchRow(rowA, rowB, match)) done++;
            });

            const total = matches.length;
            const complete = (total > 0 && done === total) || (total === 0 && group.teams.length === 1);
            const rows = finalizeStandingsRows(table).map((row, idx) => ({
                ...row,
                rank: idx + 1,
                qualified: idx < advance,
                confirmed: complete && idx < advance
            }));

            return { id: group.id, done, total, complete, rows };
        });
    }

    /**
     * Ranking general de TODAS las posiciones de la fase de grupos (1.º hasta el último):
     * ordena primero por puesto dentro del grupo (todos los 1.º, luego los 2.º, 3.º, 4.º…)
     * y desempata entre grupos con puntos promedio por partido (equitativo entre grupos
     * de 3 y 4 duplas), cociente de sets y cociente de puntos.
     */
    function computeOverallGroupRanking(tournament) {
        const groups = computeGroupStandings(tournament);
        if (!groups.length) return [];
        const advance = tournament.groupSettings?.advancePerGroup ?? GROUPS_DEFAULTS.advancePerGroup;
        const allComplete = groups.every((g) => g.complete);
        const flat = groups.flatMap((g) =>
            g.rows.map((r) => ({
                ...r,
                group: g.id,
                groupRank: r.rank,
                pointsAvg: r.played ? r.points / r.played : 0,
                bracket: r.rank <= advance ? 'main' : 'repechage',
                groupComplete: g.complete
            }))
        );
        flat.sort(
            (x, y) =>
                x.groupRank - y.groupRank ||
                compareDesc(x.pointsAvg, y.pointsAvg) ||
                compareDesc(x.setRatio, y.setRatio) ||
                compareDesc(x.pointRatio, y.pointRatio) ||
                y.setsFor - y.setsAgainst - (x.setsFor - x.setsAgainst) ||
                x.team.localeCompare(y.team)
        );
        return flat.map((row, idx) => ({
            ...row,
            overallRank: idx + 1,
            confirmed: allComplete
        }));
    }

    /** Busca una dupla (con sus jugadores y dorsales) dentro de los partidos del torneo. */
    function findTeamWithPlayers(tournament, teamName) {
        const size = VP.modality.teamSize(tournament);
        for (const match of tournament.matches || []) {
            const slot = match.teamA === teamName ? 'teamA' : match.teamB === teamName ? 'teamB' : null;
            if (slot) return getSlotTeam(match, slot, size);
        }
        return { name: teamName };
    }

    /**
     * Llena automáticamente las llaves de eliminación directa cuando un grupo
     * termina todos sus partidos, y resuelve los BYE que queden listos.
     * @returns {boolean} `true` si cambió algún hueco.
     */
    function syncGroupKnockout(tournament) {
        if (tournament.format !== TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) return false;
        const tables = computeGroupStandings(tournament);
        const byGroup = new Map(tables.map((g) => [g.id, g]));
        let changed = false;

        tournament.matches.forEach((match) => {
            if (match.stage !== 'knockout') return;
            [['teamA', 'sourceA'], ['teamB', 'sourceB']].forEach(([slot, sourceKey]) => {
                const source = match[sourceKey];
                if (!source) return;
                const group = byGroup.get(source.group);
                let nextTeam = { name: SLOT.TBD };
                if (group?.complete) {
                    const qualifier = group.rows[source.rank - 1]?.team;
                    nextTeam = qualifier ? findTeamWithPlayers(tournament, qualifier) : { name: SLOT.BYE };
                }

                if (match[slot] === nextTeam.name) return;
                if (match.status === MATCH_STATUS.FINISHED && !match.walkover) return;
                if (match.walkover) {
                    match.status = MATCH_STATUS.SCHEDULED;
                    delete match.walkover;
                    delete match.winner;
                    match.score = '0 - 0';
                }
                assignTeam(match, slot, nextTeam);
                changed = true;
            });
        });

        if (resolveByes(tournament)) changed = true;
        return changed;
    }

    /**
     * Registra el resultado de un partido (sets ganados por cada dupla) y, en
     * eliminación directa o fase de grupos, actualiza el avance correspondiente.
     *
     * Si se corrige un resultado y cambia el ganador o clasificado, se reemplaza
     * en la ronda siguiente, salvo que ese partido ya se haya jugado (sería
     * inconsistente), en cuyo caso se devuelve un error.
     *
     * @returns {{ok:true} | {ok:false, error:string}}
     */
    function recordResult(tournament, matchId, setsA, setsB, setScores = null) {
        const match = findMatch(tournament, matchId);
        if (!match) return { ok: false, code: 'matchNotFound', error: 'No se encontró el partido.' };
        if (setsA === setsB) return { ok: false, code: 'matchTied', error: 'Un partido de voley playa no puede terminar empatado.' };

        const newWinner = setsA > setsB ? 'teamA' : 'teamB';
        const previousWinner = getWinnerSlot(match);
        const normalizedSetScores = Array.isArray(setScores)
            ? setScores
                  .filter((s) => s && Number.isFinite(Number(s.a)) && Number.isFinite(Number(s.b)))
                  .map((s) => ({ a: Number(s.a), b: Number(s.b) }))
            : null;

        // En Grupos + Eliminación, impedir corregir un partido de grupo si cambiaría
        // un clasificado cuyo cruce de eliminación directa ya fue jugado.
        if (tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT && match.stage === 'group' && match.status === MATCH_STATUS.FINISHED) {
            const playedDeps = tournament.matches.filter(
                (m) =>
                    m.stage === 'knockout' &&
                    m.status === MATCH_STATUS.FINISHED &&
                    !m.walkover &&
                    (m.sourceA?.group === match.group || m.sourceB?.group === match.group)
            );
            if (playedDeps.length) {
                const prevSnapshot = { status: match.status, score: match.score, winner: match.winner, setScores: match.setScores };
                match.score = `${setsA} - ${setsB}`;
                match.winner = newWinner;
                if (normalizedSetScores?.length) match.setScores = normalizedSetScores;
                const afterGroup = computeGroupStandings(tournament).find((g) => g.id === match.group);
                Object.assign(match, prevSnapshot);
                const wouldBreak = playedDeps.some((dep) =>
                    [['teamA', 'sourceA'], ['teamB', 'sourceB']].some(([slot, sk]) => {
                        const src = dep[sk];
                        if (!src || src.group !== match.group) return false;
                        return afterGroup?.rows[src.rank - 1]?.team !== dep[slot];
                    })
                );
                if (wouldBreak) {
                    return { ok: false, code: 'nextMatchPlayed', error: 'No se puede cambiar el ganador: el siguiente partido ya se jugó.' };
                }
            }
        }

        if (previousWinner && previousWinner !== newWinner && match.nextMatchId) {
            const next = findMatch(tournament, match.nextMatchId);
            if (next && next.status === MATCH_STATUS.FINISHED && !next.walkover) {
                return { ok: false, code: 'nextMatchPlayed', error: 'No se puede cambiar el ganador: el siguiente partido ya se jugó.' };
            }
            if (next && next.walkover) {
                // Deshacer el pase automático para recalcularlo con el nuevo ganador
                next.status = MATCH_STATUS.SCHEDULED;
                delete next.walkover;
                delete next.winner;
                next.score = '0 - 0';
            }
        }

        match.status = MATCH_STATUS.FINISHED;
        match.score = `${setsA} - ${setsB}`;
        match.winner = newWinner;
        if (normalizedSetScores?.length) match.setScores = normalizedSetScores;
        delete match.walkover;

        if (tournament.format === TOURNAMENT_FORMAT.KNOCKOUT) {
            advanceWinner(tournament, match);
            resolveByes(tournament);
        } else if (tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) {
            if (match.stage === 'group') {
                syncGroupKnockout(tournament);
            } else {
                advanceWinner(tournament, match);
                resolveByes(tournament);
            }
        }
        return { ok: true };
    }

    /**
     * Cambia la dupla (y sus jugadores) de un hueco de un partido.
     * Nombre vacío → vuelve a "TBD".
     */
    function setMatchTeam(tournament, matchId, slot, team) {
        const match = findMatch(tournament, matchId);
        if (!match) return false;
        assignTeam(match, slot, { ...team, name: team.name || SLOT.TBD });
        resolveByes(tournament);
        return true;
    }

    /**
     * ¿Se pueden rotar/sortear los cruces del torneo?
     * Sólo si es Round Robin, Eliminación Directa o Grupos + Eliminación,
     * tiene el mínimo de duplas y todavía no se jugó ningún partido real.
     */
    function canReshuffle(tournament) {
        if (!tournament || tournament.kotc) return false;
        const allowed =
            tournament.format === TOURNAMENT_FORMAT.ROUND_ROBIN ||
            tournament.format === TOURNAMENT_FORMAT.KNOCKOUT ||
            tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT;
        if (!allowed) return false;
        const min = tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT ? GROUPS_DEFAULTS.minTeams : 3;
        if ((tournament.teams || []).length < min) return false;
        return getProgress(tournament).done === 0;
    }

    /** Reconstruye los equipos completos (con jugadores y dorsales) desde los partidos actuales. */
    function extractTeams(tournament) {
        const size = VP.modality.teamSize(tournament);
        return (tournament.teams || []).map((name) => {
            for (const match of tournament.matches || []) {
                const slot = match.teamA === name ? 'teamA' : match.teamB === name ? 'teamB' : null;
                if (!slot) continue;
                return getSlotTeam(match, slot, size);
            }
            return { name };
        });
    }

    /** Mezcla una copia del array (Fisher-Yates). */
    function shuffleArray(items, rng = Math.random) {
        const copy = [...items];
        for (let i = copy.length - 1; i > 0; i--) {
            const j = Math.floor(rng() * (i + 1));
            [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        return copy;
    }

    /** Firma de los cruces actuales para evitar que al rotar salga exactamente lo mismo. */
    function matchupsSignature(tournament) {
        if (tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) {
            return (tournament.groups || [])
                .map((g) => [...g.teams].sort().join('::'))
                .sort()
                .join('|');
        }
        if (tournament.format === TOURNAMENT_FORMAT.KNOCKOUT) {
            const firstRound = getKnockoutRounds(tournament)[0] || [];
            return firstRound
                .map((m) => [m.teamA, m.teamB].sort().join('::'))
                .sort()
                .join('|');
        }
        return (tournament.matches || []).map((m) => `${m.teamA}::${m.teamB}`).join('|');
    }

    /**
     * Rota/sortea aleatoriamente los cruces (o los grupos) del torneo cuando aún no se jugó
     * ningún partido. Conserva nombres de jugadores, dorsales y pagos (`teams`
     * mantiene el orden original de inscripción).
     * @param {Object} tournament
     * @param {() => number} [rng=Math.random] Generador para tests deterministas.
     * @returns {{ok:true} | {ok:false, code:string, error:string}}
     */
    function reshuffleMatches(tournament, rng = Math.random) {
        if (!canReshuffle(tournament)) {
            return { ok: false, code: 'cannotReshuffle', error: 'No se pueden rotar los cruces una vez iniciados los partidos.' };
        }
        const teams = extractTeams(tournament);
        const before = matchupsSignature(tournament);
        const isKnockout = tournament.format === TOURNAMENT_FORMAT.KNOCKOUT;
        const isGroupsKo = tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT;

        // Intentar varias veces para garantizar un sorteo visiblemente distinto al actual
        for (let attempt = 0; attempt < 12; attempt++) {
            const shuffled = shuffleArray(teams, rng);
            if (isGroupsKo) {
                const grouped = generateGroupsKnockout(shuffled, tournament.groupSettings);
                const trial = { ...tournament, groups: grouped.groups, matches: grouped.matches };
                resolveByes(trial);
                if (matchupsSignature(trial) !== before || attempt === 11) {
                    tournament.groups = trial.groups;
                    tournament.matches = trial.matches;
                    return { ok: true };
                }
            } else {
                const candidate = isKnockout ? generateKnockout(shuffled) : generateRoundRobin(shuffled);
                const trial = { ...tournament, matches: candidate };
                if (isKnockout) resolveByes(trial);
                if (matchupsSignature(trial) !== before || attempt === 11) {
                    tournament.matches = trial.matches;
                    return { ok: true };
                }
            }
        }
        return { ok: true };
    }

    /**
     * Cambia la posición de un partido en la lista de juego (p. ej. pasar el
     * partido 4 al partido 1). No altera los enlaces `nextMatchId` del cuadro.
     * @param {Object} tournament
     * @param {number} fromIndex Índice actual (0-based).
     * @param {number} toIndex   Índice destino (0-based).
     * @returns {boolean} `true` si cambió el orden.
     */
    function reorderMatch(tournament, fromIndex, toIndex) {
        const matches = tournament?.matches;
        if (!Array.isArray(matches)) return false;
        if (fromIndex < 0 || fromIndex >= matches.length || toIndex < 0 || toIndex >= matches.length) return false;
        if (fromIndex === toIndex) return false;
        const [moved] = matches.splice(fromIndex, 1);
        matches.splice(toIndex, 0, moved);
        return true;
    }

    /** ¿El torneo tiene cuadro de repechaje / consolación? */
    function hasRepechage(tournament) {
        return (tournament?.matches || []).some((m) => m.stage === 'knockout' && m.bracket === 'repechage');
    }

    /**
     * Agrupa los partidos de eliminación directa por ronda, respetando el árbol
     * del cuadro (`nextMatchId` + `nextMatchSlot`) aunque el usuario haya movido
     * el orden de juego en la lista de partidos.
     * @param {Object} tournament
     * @param {'main'|'repechage'} [bracket='main'] Cuadro a extraer en Grupos + Eliminación.
     * @returns {TournamentMatch[][]}
     */
    function getKnockoutRounds(tournament, bracket = 'main') {
        const matches =
            tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT
                ? (tournament.matches || []).filter((m) => m.stage === 'knockout' && (m.bracket || 'main') === bracket)
                : bracket === 'main'
                    ? tournament.matches || []
                    : [];
        if (!matches.length) return [];

        // Si los partidos forman un árbol completo hacia la final, ordenar cada ronda
        // siguiendo `teamA` antes que `teamB` para que el cuadro nunca se cruce al reordenar
        const finals = matches.filter((m) => !m.nextMatchId);
        if (finals.length === 1 && matches.length > 1) {
            const byParent = new Map();
            matches.forEach((m) => {
                if (!m.nextMatchId) return;
                const list = byParent.get(m.nextMatchId) || [];
                list.push(m);
                byParent.set(m.nextMatchId, list);
            });
            const rounds = [[finals[0]]];
            let visited = 1;
            while (true) {
                const prev = [];
                rounds[0].forEach((parent) => {
                    const children = byParent.get(parent.id) || [];
                    const slotA = children.find((c) => c.nextMatchSlot === 'teamA');
                    const slotB = children.find((c) => c.nextMatchSlot === 'teamB');
                    if (slotA) prev.push(slotA);
                    if (slotB) prev.push(slotB);
                });
                if (!prev.length) break;
                rounds.unshift(prev);
                visited += prev.length;
                if (visited > matches.length) break;
            }
            if (visited === matches.length) return rounds;
        }

        if (matches.every((m) => Number.isInteger(m.round))) {
            const rounds = [];
            matches.forEach((m) => (rounds[m.round] = rounds[m.round] || []).push(m));
            return rounds.filter(Boolean);
        }
        const rounds = [];
        let index = 0;
        for (let count = (matches.length + 1) / 2; count >= 1 && index < matches.length; count /= 2) {
            rounds.push(matches.slice(index, index + count));
            index += count;
        }
        return rounds;
    }

    /** Nombre de una ronda según cuántas quedan hasta la final. */
    function getRoundLabel(roundIndex, totalRounds) {
        const remaining = totalRounds - roundIndex;
        const labels = { 1: 'Final', 2: 'Semifinales', 3: 'Cuartos de final', 4: 'Octavos de final' };
        return labels[remaining] || `Ronda ${roundIndex + 1}`;
    }

    /**
     * Tabla de clasificación (Round Robin).
     * Orden FIVB: puntos → cociente de sets → cociente de puntos → diferencia de sets → nombre.
     */
    function computeStandings(tournament) {
        const table = new Map();
        const row = (team) => {
            if (!table.has(team)) table.set(team, emptyStandingRow(team));
            return table.get(team);
        };

        tournament.matches.forEach((match) => {
            if (!isRealTeam(match.teamA) || !isRealTeam(match.teamB)) return;
            accumulateMatchRow(row(match.teamA), row(match.teamB), match);
        });

        return finalizeStandingsRows(table);
    }

    /**
     * Campeón del torneo (cuadro principal en Grupos + Eliminación), si ya está decidido.
     * @returns {string|null}
     */
    function getChampion(tournament) {
        if (tournament.kotc) {
            const winner = VP.kotcEngine.getTeam(tournament.kotc, tournament.kotc.winnerId);
            return winner ? winner.name : null;
        }
        if (!tournament.matches.length) return null;

        if (tournament.format === TOURNAMENT_FORMAT.KNOCKOUT || tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) {
            const pool =
                tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT
                    ? tournament.matches.filter((m) => m.stage === 'knockout' && (m.bracket || 'main') === 'main')
                    : tournament.matches;
            const final = pool.find((m) => !m.nextMatchId);
            const slot = final && getWinnerSlot(final);
            return slot && isRealTeam(final[slot]) ? final[slot] : null;
        }

        const pending = tournament.matches.some(
            (m) => isRealTeam(m.teamA) && isRealTeam(m.teamB) && m.status !== MATCH_STATUS.FINISHED
        );
        if (pending) return null;
        const standings = computeStandings(tournament);
        return standings.length ? standings[0].team : null;
    }

    /** Ganador del cuadro de repechaje / consolación, si existe y ya terminó. */
    function getRepechageChampion(tournament) {
        if (tournament?.format !== TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) return null;
        const pool = (tournament.matches || []).filter((m) => m.stage === 'knockout' && m.bracket === 'repechage');
        const final = pool.find((m) => !m.nextMatchId);
        const slot = final && getWinnerSlot(final);
        return slot && isRealTeam(final[slot]) ? final[slot] : null;
    }

    /** Progreso del torneo: partidos jugados (sin contar pases por BYE) / total. */
    function getProgress(tournament) {
        const real = tournament.matches.filter((m) => !m.walkover);
        const done = real.filter((m) => m.status === MATCH_STATUS.FINISHED).length;
        return { done, total: real.length };
    }

    VP.tournamentEngine = Object.freeze({
        isRealTeam,
        isPlayable,
        bracketSeedOrder,
        planGroups,
        buildGroupBracketSlots,
        buildRepechageBracketSlots,
        generateRoundRobin,
        generateKnockout,
        generateGroupsKnockout,
        createTournament,
        findMatch,
        parseScore,
        computeRatio,
        getWinnerSlot,
        getSlotTeam,
        resolveByes,
        syncGroupKnockout,
        recordResult,
        setMatchTeam,
        canReshuffle,
        reshuffleMatches,
        moveTeamInGroups,
        getAddTeamTargets,
        addTeamToTournament,
        removeTeamFromTournament,
        reorderMatch,
        hasRepechage,
        getKnockoutRounds,
        getRoundLabel,
        computeGroupStandings,
        computeOverallGroupRanking,
        computeStandings,
        getChampion,
        getRepechageChampion,
        getProgress
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.tournamentEngine;
})(typeof window !== 'undefined' ? window : globalThis);

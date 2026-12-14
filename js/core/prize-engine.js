/**
 * @file prize-engine.js
 * @description Motor PURO de los premios de un torneo: inscripciones, pagos
 * por jugador, bolsa, administración y reparto por puestos.
 *
 * Reglas:
 *  - Cada JUGADOR paga `feePerPlayer` (o `clubFeePerPlayer` si está marcado
 *    como socio del club y el torneo tiene tarifa de club).
 *  - Cada jugador puede registrar el monto exacto que entregó (`amounts`):
 *    · Abono parcial (`given < fee`): lo entregado ya entra a lo recaudado y el
 *      resto queda pendiente (`owed = fee - given`).
 *    · Pago de más (`given > fee`): a la bolsa sólo entra hasta su tarifa
 *      (`applied = min(given, fee)`) y el sobrante se muestra como vuelto que el
 *      organizador le debe al jugador (`change = given - fee`).
 *  - `poolPercent` de lo recaudado va a premios; el resto es administración.
 *  - La bolsa se reparte por puestos según `distribution` (suma 100 %).
 *  - Montos exactos en pesos: sin redondear a miles. Para que no se "pierda"
 *    ningún peso, los repartos usan el método del mayor resto (la suma de
 *    las partes es SIEMPRE igual al total).
 *  - Puestos compartidos: en eliminación directa no hay partido por el 3.º,
 *    así que los dos perdedores de semifinal comparten los puestos 3.º y 4.º
 *    (y los de cuartos, del 5.º al 8.º). Su premio se suma y se divide.
 *  - Queen & King of the Court: los puestos salen de su tabla (puntos de trono).
 *
 * Forma de los datos (se guarda en `tournament.prize`):
 * {
 *   enabled: true,
 *   feePerPlayer: 15000,
 *   clubFeePerPlayer: 7000,          // opcional (`null` si todos pagan lo mismo)
 *   poolPercent: 100,
 *   distribution: [60, 30, 10],
 *   entries: [{
 *     name, p1, p2,
 *     paid: { p1: true, p2: false }, // compatibilidad y pago rápido exacto
 *     amounts: { p1: 10000 },        // opcional: dinero entregado cuando se anota monto
 *     club: { p1: true }             // opcional: jugadores con tarifa de club
 *   }]
 * }
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { TOURNAMENT_FORMAT, MATCH_STATUS, PRIZE_DEFAULTS, MAX_PRIZE_PLACES } = VP.constants;
    const engine = VP.tournamentEngine;

    /** Los dos jugadores de una dupla (playa 2×2), en el orden en que se guardan. */
    const PLAYER_KEYS = Object.freeze(['p1', 'p2']);

    /** Medios de pago soportados. */
    const PAYMENT_METHOD = Object.freeze({ CASH: 'cash', TRANSFER: 'transfer' });

    /** Normaliza un medio de pago: 'transfer' o 'cash' por defecto. */
    const normalizeMethod = (value) => (value === PAYMENT_METHOD.TRANSFER ? PAYMENT_METHOD.TRANSFER : PAYMENT_METHOD.CASH);

    /** Claves de los jugadores de cada equipo del torneo según su modalidad: p1…pN. */
    const playerKeysOf = (tournament) => VP.modality.playerKeys(tournament || {});

    /** Equipo `{ name, p1, …, pN }` con los jugadores de `source` ('' si faltan). */
    const pickPlayers = (name, source, keys) => ({ name, ...Object.fromEntries(keys.map((k) => [k, (source && source[k]) || ''])) });

    /** Normaliza la tarifa opcional de club: `null` si viene vacía. */
    const normalizeClubFee = (value) => (value === null || value === undefined || value === '' ? null : Number(value));

    /** ¿El torneo tiene configurada una tarifa especial de club? */
    const hasClubFee = (prize) =>
        prize?.clubFeePerPlayer !== null && prize?.clubFeePerPlayer !== undefined && Number.isFinite(Number(prize.clubFeePerPlayer));

    /** Tarifa que corresponde pagar a un jugador concreto (general o club). */
    function getPlayerFee(prize, entry, playerKey) {
        if (hasClubFee(prize) && entry?.club?.[playerKey]) return Number(prize.clubFeePerPlayer);
        return Number(prize?.feePerPlayer) || 0;
    }

    /**
     * Dinero entregado por un jugador. Si tiene un monto anotado en `amounts`,
     * manda ese valor; si no (datos antiguos o pago rápido exacto), `paid` equivale
     * a haber pagado exactamente su tarifa.
     */
    function getPlayerGiven(prize, entry, playerKey) {
        const raw = entry?.amounts?.[playerKey];
        if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
        return entry?.paid?.[playerKey] ? getPlayerFee(prize, entry, playerKey) : 0;
    }

    // =====================================================================
    // CONFIGURACIÓN
    // =====================================================================

    /**
     * Valida los ajustes del formulario de premios.
     * @param {{feePerPlayer:number, clubFeePerPlayer?:number|null, poolPercent:number, distribution:number[]}} settings
     * @returns {{ok:true} | {ok:false, code:string, params?:Object}} `code` es la
     *   clave de traducción del error (`errors.prize.<code>`).
     */
    function validateSettings({ feePerPlayer, clubFeePerPlayer = null, poolPercent, distribution }) {
        if (!Number.isFinite(feePerPlayer) || feePerPlayer <= 0) return { ok: false, code: 'fee' };
        const clubFee = normalizeClubFee(clubFeePerPlayer);
        if (clubFee !== null && (!Number.isFinite(clubFee) || clubFee < 0)) return { ok: false, code: 'clubFee' };
        if (!Number.isFinite(poolPercent) || poolPercent < 0 || poolPercent > 100) return { ok: false, code: 'pool' };
        if (!Array.isArray(distribution) || distribution.length === 0) return { ok: false, code: 'noPlaces' };
        if (distribution.length > MAX_PRIZE_PLACES) return { ok: false, code: 'tooManyPlaces', params: { max: MAX_PRIZE_PLACES } };
        if (distribution.some((pct) => !Number.isFinite(pct) || pct <= 0)) return { ok: false, code: 'placePercent' };
        const sum = distribution.reduce((total, pct) => total + pct, 0);
        // Tolerancia mínima por si se usan decimales (33,3 + 33,3 + 33,4)
        if (Math.abs(sum - 100) > 1e-9) return { ok: false, code: 'sum', params: { sum } };
        return { ok: true };
    }

    /**
     * Jugadores de cada dupla del torneo. Los torneos sólo guardan el NOMBRE
     * de la dupla en `teams`; los jugadores viven en los partidos (o, en
     * Queen & King of the Court, en `tournament.kotc.teams`).
     * @returns {Array<{name:string, p1:string, p2:string}>} Con `p1…pN` según la modalidad.
     */
    function readTeams(tournament) {
        const keys = playerKeysOf(tournament);
        if (tournament.kotc?.teams) {
            return tournament.kotc.teams.map((team) => pickPlayers(team.name, team, keys));
        }
        return (tournament.teams || []).map((name) => {
            for (const match of tournament.matches || []) {
                const slot = match.teamA === name ? 'teamA' : match.teamB === name ? 'teamB' : null;
                if (!slot) continue;
                const players = engine.getSlotTeam(match, slot, keys.length);
                if (keys.some((k) => players[k])) return pickPlayers(name, players, keys);
            }
            return pickPlayers(name, null, keys);
        });
    }

    /**
     * Activa (o reconfigura) los premios de un torneo. Conserva los pagos ya
     * marcados: sirve tanto al crear el torneo como al editar los ajustes.
     *
     * @param {Object} tournament Se modifica en el sitio.
     * @param {{feePerPlayer:number, clubFeePerPlayer?:number|null, poolPercent:number, distribution:number[]}} settings
     * @param {Object<string, Object<string, boolean|{paid?:boolean, amount?:number|null, club?:boolean}>>} [payments]
     *   Pagos iniciales por nombre de dupla (p1…pN). Acepta booleanos (legado) u objetos con monto/club.
     * @returns {Object} `tournament.prize`
     */
    function enablePrize(tournament, settings, payments = {}) {
        const previous = tournament.prize;
        const clubFee = normalizeClubFee(settings.clubFeePerPlayer);
        tournament.prize = {
            enabled: true,
            feePerPlayer: Number(settings.feePerPlayer),
            clubFeePerPlayer: clubFee,
            poolPercent: Number(settings.poolPercent),
            distribution: settings.distribution.map(Number),
            entries: previous?.entries || []
        };
        syncEntries(tournament);
        Object.entries(payments).forEach(([name, teamPayments]) => {
            playerKeysOf(tournament).forEach((key) => {
                const info = teamPayments?.[key];
                if (info && typeof info === 'object') {
                    if ('club' in info) setClubMember(tournament, name, key, Boolean(info.club));
                    if (info.amount !== null && info.amount !== undefined && info.amount !== '') {
                        setPaymentAmount(tournament, name, key, Number(info.amount));
                    } else {
                        setPayment(tournament, name, key, Boolean(info.paid));
                    }
                    if (info.method) setPaymentMethod(tournament, name, key, info.method);
                } else {
                    setPayment(tournament, name, key, Boolean(info));
                }
            });
        });
        return tournament.prize;
    }

    /** Desactiva los premios sin borrar los pagos (se pueden volver a activar). */
    function disablePrize(tournament) {
        if (tournament.prize) tournament.prize.enabled = false;
    }

    /** ¿El torneo tiene los premios activos? */
    const isEnabled = (tournament) => Boolean(tournament?.prize?.enabled);

    /**
     * Alinea la lista de pagos con las duplas del torneo: añade las que falten
     * (sin pagar) y actualiza los nombres de los jugadores. Los pagos, montos y
     * marca de club se conservan. Devuelve `true` si cambió algo.
     */
    function syncEntries(tournament) {
        const prize = tournament.prize;
        if (!prize) return false;
        const keys = playerKeysOf(tournament);
        const previous = new Map((prize.entries || []).map((entry) => [entry.name, entry]));
        const entries = readTeams(tournament).map((team) => {
            const old = previous.get(team.name);
            const paid = {};
            const amounts = {};
            const club = {};
            const methods = {};
            keys.forEach((k) => {
                if (old?.club?.[k]) club[k] = true;
                if (old?.methods?.[k] === PAYMENT_METHOD.TRANSFER) methods[k] = PAYMENT_METHOD.TRANSFER;
                const raw = old?.amounts?.[k];
                if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
                    amounts[k] = raw;
                    paid[k] = raw >= getPlayerFee(prize, { club }, k);
                } else {
                    paid[k] = Boolean(old?.paid?.[k]);
                }
            });
            const entry = {
                name: team.name,
                ...Object.fromEntries(keys.map((k) => [k, team[k] || old?.[k] || ''])),
                paid
            };
            if (Object.keys(amounts).length) entry.amounts = amounts;
            if (Object.keys(club).length) entry.club = club;
            if (Object.keys(methods).length) entry.methods = methods;
            return entry;
        });
        const changed = JSON.stringify(entries) !== JSON.stringify(prize.entries || []);
        prize.entries = entries;
        return changed;
    }

    /** Busca una entrada de pago válida y verifica la clave del jugador. */
    function findEntry(tournament, teamName, playerKey) {
        const entry = tournament.prize?.entries?.find((e) => e.name === teamName);
        if (!entry || !playerKeysOf(tournament).includes(playerKey)) return null;
        return entry;
    }

    /** Elimina una clave de un mapa opcional del entry sin dejar objetos vacíos. */
    function clearOptionalKey(entry, prop, key) {
        if (!entry[prop] || !(key in entry[prop])) return;
        const copy = { ...entry[prop] };
        delete copy[key];
        if (Object.keys(copy).length) entry[prop] = copy;
        else delete entry[prop];
    }

    /**
     * Marca o desmarca el pago exacto de un jugador (atajo de un toque).
     * Borra cualquier monto personalizado previo para que siga exactamente su tarifa.
     * @param {Object} tournament
     * @param {string} teamName
     * @param {string} playerKey 'p1'…'pN'
     * @param {boolean} paid
     * @returns {boolean} `false` si la dupla no existe.
     */
    function setPayment(tournament, teamName, playerKey, paid) {
        const entry = findEntry(tournament, teamName, playerKey);
        if (!entry) return false;
        entry.paid = { ...entry.paid, [playerKey]: Boolean(paid) };
        clearOptionalKey(entry, 'amounts', playerKey);
        if (!paid) clearOptionalKey(entry, 'methods', playerKey);
        return true;
    }

    /**
     * Cambia el medio de pago de un jugador ('cash' efectivo | 'transfer' transferencia).
     * @param {Object} tournament
     * @param {string} teamName
     * @param {string} playerKey
     * @param {'cash'|'transfer'} method
     * @returns {boolean}
     */
    function setPaymentMethod(tournament, teamName, playerKey, method) {
        const entry = findEntry(tournament, teamName, playerKey);
        if (!entry) return false;
        if (normalizeMethod(method) === PAYMENT_METHOD.TRANSFER) {
            entry.methods = { ...(entry.methods || {}), [playerKey]: PAYMENT_METHOD.TRANSFER };
        } else {
            clearOptionalKey(entry, 'methods', playerKey);
        }
        return true;
    }

    /** Quita por completo el pago de un jugador (monto, marca y método; conserva si es club). */
    function clearPayment(tournament, teamName, playerKey) {
        return setPayment(tournament, teamName, playerKey, false);
    }

    /**
     * Quita el pago a varios jugadores (si se pasa `targets`) o a todos los del torneo
     * (si `targets` es `null`). Conserva la marca de club. Devuelve cuántos se limpiaron.
     * @param {Object} tournament
     * @param {Array<{teamName:string, playerKey:string}>|null} [targets=null]
     * @returns {number}
     */
    function clearPayments(tournament, targets = null) {
        const prize = tournament?.prize;
        if (!prize?.entries) return 0;
        const keys = playerKeysOf(tournament);
        const list =
            targets ||
            prize.entries.flatMap((entry) => keys.map((playerKey) => ({ teamName: entry.name, playerKey })));
        let cleared = 0;
        list.forEach(({ teamName, playerKey }) => {
            const entry = findEntry(tournament, teamName, playerKey);
            if (!entry) return;
            const hadAny = Boolean(entry.paid?.[playerKey]) || getPlayerGiven(prize, entry, playerKey) > 0;
            if (hadAny) cleared++;
            clearPayment(tournament, teamName, playerKey);
        });
        return cleared;
    }

    /** Instantánea profunda de las entradas de pagos para poder deshacer cambios. */
    function snapshotPayments(tournament) {
        return JSON.parse(JSON.stringify(tournament?.prize?.entries || []));
    }

    /** Restaura una instantánea previa de pagos (deshacer). */
    function restorePayments(tournament, snapshot) {
        if (!tournament?.prize || !Array.isArray(snapshot)) return false;
        tournament.prize.entries = JSON.parse(JSON.stringify(snapshot));
        return true;
    }

    /**
     * Registra el monto exacto entregado por un jugador (permite abonos parciales
     * y pagos de más que generan vuelto). `null`, `''` o `0` lo dejan sin pago.
     * @param {Object} tournament
     * @param {string} teamName
     * @param {string} playerKey 'p1'…'pN'
     * @param {number|string|null} amount
     * @returns {boolean} `false` si la dupla no existe.
     */
    function setPaymentAmount(tournament, teamName, playerKey, amount) {
        const entry = findEntry(tournament, teamName, playerKey);
        if (!entry) return false;
        if (amount === null || amount === undefined || amount === '') {
            return setPayment(tournament, teamName, playerKey, false);
        }
        const value = Number(amount);
        if (!Number.isFinite(value) || value <= 0) {
            return setPayment(tournament, teamName, playerKey, false);
        }
        const fee = getPlayerFee(tournament.prize, entry, playerKey);
        entry.amounts = { ...(entry.amounts || {}), [playerKey]: value };
        entry.paid = { ...entry.paid, [playerKey]: value >= fee };
        return true;
    }

    /**
     * Marca o desmarca a un jugador como socio del club (aplica `clubFeePerPlayer`).
     * Si ya tenía un monto anotado, lo conserva para reflejar de inmediato si sobra vuelto.
     * @param {Object} tournament
     * @param {string} teamName
     * @param {string} playerKey 'p1'…'pN'
     * @param {boolean} isClub
     * @returns {boolean}
     */
    function setClubMember(tournament, teamName, playerKey, isClub) {
        const entry = findEntry(tournament, teamName, playerKey);
        if (!entry) return false;
        if (isClub) entry.club = { ...(entry.club || {}), [playerKey]: true };
        else clearOptionalKey(entry, 'club', playerKey);

        const raw = entry.amounts?.[playerKey];
        if (typeof raw === 'number' && Number.isFinite(raw)) {
            const fee = getPlayerFee(tournament.prize, entry, playerKey);
            entry.paid = { ...entry.paid, [playerKey]: raw >= fee };
        }
        return true;
    }

    /**
     * Marca el vuelto de un jugador como entregado: ajusta su monto al valor exacto
     * de su tarifa (si la tarifa es 0, borra el monto excedente).
     * @param {Object} tournament
     * @param {string} teamName
     * @param {string} playerKey 'p1'…'pN'
     * @returns {boolean}
     */
    function settleChange(tournament, teamName, playerKey) {
        const entry = findEntry(tournament, teamName, playerKey);
        if (!entry) return false;
        const fee = getPlayerFee(tournament.prize, entry, playerKey);
        if (fee <= 0) {
            clearOptionalKey(entry, 'amounts', playerKey);
            entry.paid = { ...entry.paid, [playerKey]: true };
            return true;
        }
        entry.amounts = { ...(entry.amounts || {}), [playerKey]: fee };
        entry.paid = { ...entry.paid, [playerKey]: true };
        return true;
    }

    // =====================================================================
    // DINERO
    // =====================================================================

    /**
     * Reparte un total entero según unos pesos (porcentajes) sin perder ni un
     * peso: método del mayor resto. Ej.: 100 entre [1,1,1] → [34, 33, 33].
     * @param {number} total Pesos enteros.
     * @param {number[]} weights
     * @returns {number[]}
     */
    function splitExact(total, weights) {
        const weightSum = weights.reduce((sum, w) => sum + w, 0);
        if (!weightSum || total <= 0) return weights.map(() => 0);
        const raw = weights.map((w) => (total * w) / weightSum);
        const parts = raw.map(Math.floor);
        let remainder = total - parts.reduce((sum, p) => sum + p, 0);
        // Los pesos sobrantes van a quien tenga mayor parte decimal (empate → el primero)
        const order = raw
            .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
            .sort((x, y) => y.fraction - x.fraction || x.index - y.index);
        for (let i = 0; remainder > 0; i = (i + 1) % order.length, remainder--) parts[order[i].index]++;
        return parts;
    }

    // =====================================================================
    // PUESTOS FINALES
    // =====================================================================

    /**
     * @typedef {Object} RankGroup
     * @property {number}   rank     Primer puesto que ocupa el grupo (1, 2, 3, 5…).
     * @property {number}   size     Cuántos puestos ocupa (1, o 2 para los semifinalistas…).
     * @property {string[]} teams    Duplas ya conocidas en ese puesto.
     * @property {boolean}  decided  ¿Ya se jugaron los partidos que lo definen?
     */

    /**
     * Eliminación directa: campeón, finalista y luego los perdedores de cada
     * ronda, de la última a la primera. Los pases por BYE no ocupan puesto.
     * @returns {RankGroup[]}
     */
    function knockoutGroups(tournament) {
        const rounds = engine.getKnockoutRounds(tournament);
        if (!rounds.length) return [];
        const decided = (match) => match.status === MATCH_STATUS.FINISHED && Boolean(engine.getWinnerSlot(match));
        const loserOf = (match) => {
            const slot = engine.getWinnerSlot(match);
            const loser = match[slot === 'teamA' ? 'teamB' : 'teamA'];
            return engine.isRealTeam(loser) ? loser : null;
        };

        const final = rounds[rounds.length - 1][0];
        const finalDone = Boolean(final) && decided(final);
        const winnerSlot = finalDone ? engine.getWinnerSlot(final) : null;
        const groups = [
            { rank: 1, size: 1, teams: finalDone ? [final[winnerSlot]] : [], decided: finalDone },
            { rank: 2, size: 1, teams: finalDone && loserOf(final) ? [loserOf(final)] : [], decided: finalDone }
        ];

        let nextRank = 3;
        for (let r = rounds.length - 2; r >= 0; r--) {
            // Los pases por BYE no tienen perdedor: no reservan puesto
            const played = rounds[r].filter((m) => !m.walkover);
            if (!played.length) continue;
            groups.push({
                rank: nextRank,
                size: played.length,
                teams: played.filter(decided).map(loserOf).filter(Boolean),
                decided: played.every(decided)
            });
            nextRank += played.length;
        }
        return groups;
    }

    /**
     * Round Robin: un puesto por dupla según la clasificación. Mientras falten
     * partidos, el orden es provisional (`decided: false`).
     * @returns {RankGroup[]}
     */
    function roundRobinGroups(tournament) {
        const finished = Boolean(engine.getChampion(tournament));
        const standings = engine.computeStandings(tournament);
        const anyPlayed = standings.some((row) => row.played > 0);
        return standings.map((row, index) => ({
            rank: index + 1,
            size: 1,
            // Sin partidos jugados la tabla sólo está ordenada por nombre: no se muestra a nadie
            teams: anyPlayed ? [row.team] : [],
            decided: finished
        }));
    }

    /**
     * Queen & King of the Court: un puesto por dupla según su tabla (puntos,
     * tronos…). Provisional hasta que haya campeón.
     * @returns {RankGroup[]}
     */
    function kingOfCourtGroups(tournament) {
        const state = tournament.kotc;
        const kotc = VP.kotcEngine;
        if (!state || !kotc) return [];
        const decided = Boolean(state.winnerId);
        return kotc.computeStandings(state).map((row, index) => ({
            rank: index + 1,
            size: 1,
            // Antes del primer rally la tabla sólo está ordenada por nombre
            teams: state.rallies > 0 || decided ? [row.name] : [],
            decided
        }));
    }

    /**
     * Puestos del torneo agrupados (empates incluidos).
     * Los formatos sin puestos definidos todavía devuelven `[]`.
     * @returns {RankGroup[]}
     */
    function getRankGroups(tournament) {
        if (tournament.format === TOURNAMENT_FORMAT.KNOCKOUT || tournament.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) {
            return knockoutGroups(tournament);
        }
        if (tournament.format === TOURNAMENT_FORMAT.ROUND_ROBIN) return roundRobinGroups(tournament);
        if (tournament.format === TOURNAMENT_FORMAT.KING_OF_COURT) return kingOfCourtGroups(tournament);
        return [];
    }

    // =====================================================================
    // RESUMEN
    // =====================================================================

    /**
     * @typedef {Object} PrizeAward Premio de un puesto (o de un grupo de puestos compartidos).
     * @property {number}   rank       Puesto (1, 2, 3…). Si es compartido, el primero.
     * @property {number}   rankTo     Último puesto que cubre (igual a `rank` si no se comparte).
     * @property {number}   percent    % de la bolsa (suma de los puestos que cubre).
     * @property {number}   amount     Pesos para el puesto completo.
     * @property {number}   slots      Duplas que se lo reparten (1 o más).
     * @property {number}   perTeam    Pesos por dupla (puede llevar decimales si el reparto es impar).
     * @property {number}   perPlayer  Pesos por jugador.
     * @property {string[]} teams      Duplas conocidas.
     * @property {boolean}  decided
     * @property {boolean}  shared
     */

    /**
     * Calcula todo lo que muestra la pestaña «Premios».
     * @param {Object} tournament
     * @returns {Object|null} `null` si el torneo no tiene premios activos.
     */
    function summarize(tournament) {
        const prize = tournament?.prize;
        if (!prize?.enabled) return null;

        const fee = Number(prize.feePerPlayer) || 0;
        const clubEnabled = hasClubFee(prize);
        const clubFee = clubEnabled ? Number(prize.clubFeePerPlayer) : null;
        const poolPercent = Number(prize.poolPercent) || 0;
        const distribution = prize.distribution?.length ? prize.distribution : [...PRIZE_DEFAULTS.distribution];
        const rawEntries = prize.entries || [];
        const keys = playerKeysOf(tournament); // Jugadores por equipo de su modalidad

        let expected = 0;
        let collected = 0;
        let collectedCash = 0;
        let collectedTransfer = 0;
        let totalGiven = 0;
        let givenCash = 0;
        let givenTransfer = 0;
        let changeOwed = 0;
        let paidPlayers = 0;
        let clubPlayers = 0;
        let cashPlayers = 0;
        let transferPlayers = 0;
        let playersWithChange = 0;
        let paidTeams = 0;
        let partialTeams = 0;
        let teamsWithChange = 0;

        const entries = rawEntries.map((e) => {
            const players = {};
            let teamExpected = 0;
            let teamCollected = 0;
            let teamGiven = 0;
            let teamOwed = 0;
            let teamChange = 0;
            let paidCount = 0;

            keys.forEach((k) => {
                const isClub = clubEnabled && Boolean(e.club?.[k]);
                const playerFee = isClub ? clubFee : fee;
                const given = getPlayerGiven(prize, e, k);
                const applied = Math.min(given, playerFee);
                const owed = Math.max(0, playerFee - given);
                const change = Math.max(0, given - playerFee);
                const isPaid = owed === 0;
                const partial = owed > 0 && given > 0;
                const method = normalizeMethod(e.methods?.[k]);

                if (isClub) clubPlayers++;
                if (isPaid) {
                    paidPlayers++;
                    paidCount++;
                }
                if (given > 0) {
                    if (method === PAYMENT_METHOD.TRANSFER) {
                        transferPlayers++;
                        collectedTransfer += applied;
                        givenTransfer += given;
                    } else {
                        cashPlayers++;
                        collectedCash += applied;
                        givenCash += given;
                    }
                }
                if (change > 0) playersWithChange++;

                teamExpected += playerFee;
                teamCollected += applied;
                teamGiven += given;
                teamOwed += owed;
                teamChange += change;

                players[k] = {
                    key: k,
                    name: e[k] || '',
                    club: isClub,
                    method,
                    fee: playerFee,
                    given,
                    applied,
                    owed,
                    change,
                    paid: isPaid,
                    partial
                };
            });

            expected += teamExpected;
            collected += teamCollected;
            totalGiven += teamGiven;
            changeOwed += teamChange;

            if (paidCount === keys.length) paidTeams++;
            else if (teamGiven > 0 || paidCount > 0) partialTeams++;
            if (teamChange > 0) teamsWithChange++;

            return {
                ...e,
                players,
                paidCount,
                expected: teamExpected,
                collected: teamCollected,
                given: teamGiven,
                owed: teamOwed,
                change: teamChange,
                hasPartial: teamOwed > 0 && teamGiven > 0
            };
        });

        const totalPlayers = rawEntries.length * keys.length;
        const [pool, admin] = splitExact(collected, [poolPercent, 100 - poolPercent]);
        const projectedPool = splitExact(expected, [poolPercent, 100 - poolPercent])[0];

        const placeAmounts = splitExact(pool, distribution);
        const awards = buildAwards(getRankGroups(tournament), distribution, placeAmounts, keys.length);
        const assigned = awards.reduce((sum, a) => sum + a.amount, 0);

        return {
            feePerPlayer: fee,
            clubFeePerPlayer: clubFee,
            hasClubFee: clubEnabled,
            feePerTeam: fee * keys.length,
            teamSize: keys.length,
            poolPercent,
            adminPercent: 100 - poolPercent,
            distribution: [...distribution],
            teams: rawEntries.length,
            totalPlayers,
            paidPlayers,
            clubPlayers,
            cashPlayers,
            transferPlayers,
            playersWithChange,
            paidTeams,
            partialTeams,
            unpaidTeams: rawEntries.length - paidTeams - partialTeams,
            teamsWithChange,
            expected,
            collected,
            collectedCash,
            collectedTransfer,
            totalGiven,
            givenCash,
            givenTransfer,
            changeOwed,
            pending: expected - collected,
            pool,
            admin,
            projectedPool,
            awards,
            // Puestos configurados que el torneo no llega a tener (p. ej. 4 premios con 3 duplas)
            unassigned: pool - assigned,
            entries
        };
    }

    /**
     * Une los grupos de puestos con el reparto: cada grupo cobra la suma de los
     * puestos que cubre y la divide entre sus duplas.
     * @param {number} [teamSize=2] Jugadores por equipo (para el importe por jugador).
     * @returns {PrizeAward[]}
     */
    function buildAwards(groups, distribution, placeAmounts, teamSize = 2) {
        const awards = [];
        const covered = new Set();

        groups.forEach((group) => {
            const places = [];
            for (let place = group.rank; place < group.rank + group.size; place++) {
                if (place <= distribution.length) places.push(place);
            }
            if (!places.length) return;
            places.forEach((p) => covered.add(p));

            const amount = places.reduce((sum, p) => sum + placeAmounts[p - 1], 0);
            const percent = places.reduce((sum, p) => sum + distribution[p - 1], 0);
            const slots = group.size;
            awards.push({
                rank: group.rank,
                rankTo: group.rank + group.size - 1,
                percent,
                amount,
                slots,
                perTeam: amount / slots,
                perPlayer: amount / slots / teamSize,
                teams: group.teams,
                decided: group.decided,
                shared: slots > 1
            });
        });

        // Puestos sin grupo todavía (p. ej. un torneo sin partidos generados)
        distribution.forEach((percent, index) => {
            const place = index + 1;
            if (covered.has(place) || groups.length) return;
            awards.push({
                rank: place, rankTo: place, percent, amount: placeAmounts[index], slots: 1,
                perTeam: placeAmounts[index], perPlayer: placeAmounts[index] / teamSize,
                teams: [], decided: false, shared: false
            });
        });
        return awards.sort((a, b) => a.rank - b.rank);
    }

    /**
     * Proyección para el formulario de creación: cuánto habría si TODAS las
     * duplas pagaran (teniendo en cuenta los jugadores marcados como club).
     * @param {number} teamCount
     * @param {{feePerPlayer:number, clubFeePerPlayer?:number|null, poolPercent:number, distribution:number[]}} settings
     * @param {number} [teamSize=2] Jugadores por equipo de la modalidad.
     * @param {number} [clubPlayers=0] Jugadores marcados con tarifa de club.
     */
    function project(teamCount, { feePerPlayer, clubFeePerPlayer = null, poolPercent, distribution }, teamSize = 2, clubPlayers = 0) {
        const fee = Number(feePerPlayer) || 0;
        const clubFee = normalizeClubFee(clubFeePerPlayer);
        const useClub = clubFee !== null && Number.isFinite(clubFee) && clubFee >= 0;
        const totalPlayers = teamCount * teamSize;
        const club = useClub ? Math.min(Math.max(0, clubPlayers), totalPlayers) : 0;
        const regular = totalPlayers - club;
        const total = regular * fee + club * (useClub ? clubFee : 0);
        const [pool, admin] = splitExact(total, [poolPercent, 100 - poolPercent]);
        return { total, pool, admin, places: splitExact(pool, distribution) };
    }

    VP.prizeEngine = Object.freeze({
        PLAYER_KEYS,
        PAYMENT_METHOD,
        playerKeysOf,
        hasClubFee,
        getPlayerFee,
        getPlayerGiven,
        validateSettings,
        readTeams,
        enablePrize,
        disablePrize,
        isEnabled,
        syncEntries,
        setPayment,
        setPaymentAmount,
        setPaymentMethod,
        clearPayment,
        clearPayments,
        snapshotPayments,
        restorePayments,
        setClubMember,
        settleChange,
        splitExact,
        getRankGroups,
        summarize,
        project
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.prizeEngine;
})(typeof window !== 'undefined' ? window : globalThis);

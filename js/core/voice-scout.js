/**
 * @file voice-scout.js
 * @description Scout por voz de la vista «Swipe»: una frase dictada → un rally.
 *
 * La cancha se divide en 18 zonas numeradas que bajan por la pantalla (el equipo A
 * juega arriba): del 1 al 9 el campo de A y del 10 al 18 el de B, 3 × 3 por campo.
 * Son las mismas celdas que usan las jugadas tipo y la IA (`aiCoach.landingZone`).
 *
 *   «Ana, ataque del 8 al 14»       → Ana · Ataque · origen zona 8 → caída zona 14
 *   «Saque de Juan del 17 al 5, ace» → sale de detrás del fondo de B (columna del 17)
 *   «… del 11 al 2 fuera»            → la flecha se alarga hasta 1 m fuera de la cancha
 *   «… del 9 a la red»               → cae en su propio campo, pegado a la red
 *
 * Sin IA ni red: la frase es corta y en un partido hay que anotar al instante.
 * `parse` saca las piezas (jugador, gesto, zonas, resultado) y `resolve` las convierte
 * en lo mismo que un gesto de Swipe (origen y caída en % de la cancha, equipo,
 * punto/error). Entiende español e inglés sea cual sea el idioma de la app. Sin DOM.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { ACTION, DEFAULT_SKILL, SKILLS } = VP.constants;
    const modality = VP.modality;
    const swipeScout = VP.swipeScout;
    const { SKILL_ALIASES } = VP.aiPlays;

    /** Zonas por fila y filas por campo: 3 × 3 en cada mitad. */
    const COLS = 3;
    const ROWS_PER_HALF = 3;
    const ZONE_COUNT = COLS * ROWS_PER_HALF * 2;

    /** Distancias (m): el saque sale detrás del fondo; «fuera» cae pasada la línea; «red», antes de ella. */
    const BEHIND_BASELINE = 1;
    const OUT_BEYOND = 1;
    const NET_GAP = 0.5;

    /** Lo que se guarda de la frase en el punto. */
    const MAX_TEXT = 200;

    const SKILL_KEYS = SKILLS.map((skill) => skill.key);

    /** Números dichos en letra (la voz a veces no los escribe en cifras). «un/una» no: son artículos. */
    const NUMBER_WORDS = Object.freeze({
        uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10,
        once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18,
        one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
        eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18,
        // «sixteen» se oye «sixty»: toZone las devuelve a 13…18
        thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80
    });

    /** «zona 8», «punto 8» («desde el punto tal»): el número es una zona y la palabra no cuenta como resultado. */
    const ZONE_MARKERS = new Set(['zona', 'zone', 'punto', 'point', 'numero', 'number', 'casilla', 'cuadro', 'cuadrante', 'square']);
    /** «dorsal 7»: el número es el de la camiseta (piso 6×6), no una zona. */
    const JERSEY_MARKERS = new Set(['dorsal', 'camiseta', 'jersey', 'shirt']);
    /** Con un solo número: si va detrás de estas palabras es el origen; si no, la caída. */
    const FROM_WORDS = new Set(['desde', 'del', 'de', 'from']);
    /** Palabras que se saltan al mirar qué hay delante de un número. */
    const FILLERS = new Set(['el', 'la', 'los', 'las', 'the', ...ZONE_MARKERS]);
    const PLAYER_WORDS = new Set(['jugador', 'jugadora', 'player']);
    const TEAM_WORDS = new Set(['equipo', 'team']);

    const POINT_WORDS = new Set(['punto', 'point', 'winner', 'gana', 'gano', 'ganado']);
    const ERROR_WORDS = new Set(['error', 'falla', 'fallo', 'fallado', 'errado', 'errada', 'falta', 'mistake', 'fault']);
    const ACE_WORDS = new Set(['ace', 'aces']);
    const OUT_WORDS = new Set(['fuera', 'afuera', 'out', 'outside', 'long', 'wide']);
    const NET_WORDS = new Set(['red', 'malla', 'net']);

    /** Formas habladas de cada gesto que no están en los sinónimos de la Pizarra (verbos, pasado, inglés). */
    const SPOKEN_SKILLS = Object.freeze({
        Saque: ['saco', 'sacando', 'saques', 'served'],
        Ataque: ['ataco', 'atacando', 'remato', 'rematando', 'attacks', 'attacked', 'spikes', 'spiked', 'hits', 'smash', 'kills'],
        Bloqueo: ['bloqueando', 'blocks', 'blocked'],
        Dedos: ['levante', 'levanta', 'levanto', 'levantando', 'colocando', 'armando', 'sets'],
        Antebrazos: ['recibio', 'recibiendo', 'defendio', 'passes', 'digs', 'defends'],
        Toque: ['fintea', 'finteo', 'amortiguada', 'tips', 'shots', 'dinks'],
        Garrita: []
    });

    /** Palabra (sin tildes, en minúsculas) → clave del gesto en SKILLS. */
    const SKILL_WORDS = new Map();
    SKILL_KEYS.forEach((key) => {
        [key.toLowerCase(), ...(SKILL_ALIASES[key] || []), ...(SPOKEN_SKILLS[key] || [])].forEach((word) => {
            if (!SKILL_WORDS.has(word)) SKILL_WORDS.set(word, key);
        });
    });

    /** Palabras con significado propio: no sirven para reconocer un nombre. */
    const KEYWORDS = new Set([
        ...SKILL_WORDS.keys(), ...ZONE_MARKERS, ...JERSEY_MARKERS, ...FROM_WORDS, ...FILLERS, ...POINT_WORDS,
        ...ERROR_WORDS, ...ACE_WORDS, ...OUT_WORDS, ...NET_WORDS, ...Object.keys(NUMBER_WORDS),
        'al', 'a', 'hasta', 'hacia', 'to', 'into', 'y', 'e', 'o', 'and', 'con', 'with', 'en', 'in', 'por', 'by', 'que',
        'se', 'le', 'lo', 'su', 'luego', 'despues', 'then', 'cae', 'cayo', 'golpea', 'golpeo', 'pelota', 'balon', 'ball',
        'diagonal', 'linea', 'paralela', 'line', 'cross', 'fondo', 'medio', 'centro', 'esquina', 'otro', 'otra'
    ]);

    const plain = (value) => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    const round2 = (value) => Math.round(value * 100) / 100;
    const opponentOf = (team) => (team === 'A' ? 'B' : 'A');

    // ---------------------------------------------------------------------
    // Zonas
    // ---------------------------------------------------------------------

    const isZone = (n) => Number.isInteger(n) && n >= 1 && n <= ZONE_COUNT;

    /**
     * Rectángulo de una zona en % de la cancha (x: ancho; y: largo, A arriba).
     * @param {number} n 1-18
     * @returns {{n:number, row:number, col:number, team:'A'|'B', x0:number, x1:number, y0:number, y1:number}|null}
     */
    function zoneRect(n) {
        if (!isZone(n)) return null;
        const row = Math.floor((n - 1) / COLS);
        const col = (n - 1) % COLS;
        const w = 100 / COLS;
        const h = 100 / (ROWS_PER_HALF * 2);
        return { n, row, col, team: row < ROWS_PER_HALF ? 'A' : 'B', x0: col * w, x1: (col + 1) * w, y0: row * h, y1: (row + 1) * h };
    }

    /** Centro de una zona en % de la cancha, o null. */
    function zoneCenter(n) {
        const rect = zoneRect(n);
        return rect && { x: round2((rect.x0 + rect.x1) / 2), y: round2((rect.y0 + rect.y1) / 2) };
    }

    /** Equipo en cuyo campo está la zona. */
    const zoneTeam = (n) => zoneRect(n)?.team ?? null;

    /** Zona de una posición en % de la cancha (null fuera de las líneas). */
    function zoneAt(point) {
        if (!point || point.x < 0 || point.x > 100 || point.y < 0 || point.y > 100) return null;
        const col = Math.min(COLS - 1, Math.floor(point.x / (100 / COLS)));
        const row = Math.min(ROWS_PER_HALF * 2 - 1, Math.floor(point.y / (100 / (ROWS_PER_HALF * 2))));
        return row * COLS + col + 1;
    }

    /**
     * Número oído → zona. En inglés «sixteen» y «sixty» se confunden: como no hay zonas
     * por encima de 18, 30…80 se leen como 13…18.
     * @returns {number|null}
     */
    function toZone(value) {
        if (isZone(value)) return value;
        if (value >= 30 && value <= 80 && value % 10 === 0) return 10 + value / 10;
        return null;
    }

    // ---------------------------------------------------------------------
    // Palabras y nombres
    // ---------------------------------------------------------------------

    /** Palabras de la frase, sin tildes; `raw` conserva mayúsculas («A 1» sí es un jugador, «a 14» no). */
    function tokenize(text) {
        const words = String(text ?? '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .match(/[\p{L}\p{N}]+/gu) || [];
        const tokens = words.map((raw) => {
            const word = raw.toLowerCase();
            const num = /^\d+$/.test(word) ? Number(word) : NUMBER_WORDS[word] ?? null;
            return { raw, word, num, used: false };
        });
        // «diez y seis» → 16
        for (let i = 0; i + 2 < tokens.length; i++) {
            const unit = tokens[i + 2].num;
            if (tokens[i].word === 'diez' && tokens[i + 1].word === 'y' && unit >= 6 && unit <= 9) {
                tokens[i].num = 10 + unit;
                tokens.splice(i + 1, 2);
            }
        }
        return tokens;
    }

    /**
     * Clave «por sonido» de una palabra en español: la voz escribe los nombres como suenan
     * (b/v, ll/y, c/z/s, h muda, qu/k, g/j delante de e/i; letras dobles).
     */
    function sound(word) {
        return plain(word)
            .replace(/[^a-z0-9]/g, '')
            .replace(/ch/g, '§')
            .replace(/ph/g, 'f')
            .replace(/h/g, '')
            .replace(/qu/g, 'k')
            .replace(/c(?=[ei])/g, 's')
            .replace(/c/g, 'k')
            .replace(/z/g, 's')
            .replace(/v/g, 'b')
            .replace(/w/g, 'u')
            .replace(/ll/g, 'y')
            .replace(/g(?=[ei])/g, 'j')
            .replace(/y$/, 'i')
            .replace(/(.)\1+/g, '$1')
            .replace(/§/g, 'ch');
    }

    /** Distancia de edición (para nombres mal escritos por la voz: «Jeison» / «Yeison»). */
    function editDistance(a, b) {
        const row = Array.from({ length: b.length + 1 }, (_, j) => j);
        for (let i = 1; i <= a.length; i++) {
            let prev = row[0];
            row[0] = i;
            for (let j = 1; j <= b.length; j++) {
                const tmp = row[j];
                row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
                prev = tmp;
            }
        }
        return row[b.length];
    }

    /**
     * Formas en que se puede nombrar a alguien: el nombre completo (vale más) y cada palabra
     * de 3 letras o más que no sea una palabra clave.
     */
    function nameCandidates(name) {
        const words = plain(name).split(/[^a-z0-9]+/).filter(Boolean);
        const sounds = words.map(sound).filter(Boolean);
        const list = [];
        if (sounds.length > 1) list.push({ words: sounds, score: 2 + sounds.length });
        words.forEach((word) => {
            if (word.length >= 3 && !KEYWORDS.has(word)) list.push({ words: [sound(word)], score: 2 });
        });
        return list;
    }

    /**
     * Busca en la frase las formas de nombrar a cada uno. Exacta por sonido, o con una letra
     * de diferencia en palabras de 4 letras o más (vale menos).
     * @returns {{score:number, index:number, length:number}|null}
     */
    function bestMention(tokens, candidates) {
        let best = null;
        const keys = tokens.map((token) => (token.used || token.num !== null ? null : sound(token.word)));
        // Con una letra de diferencia «saca» se parecería a «Sara»: las palabras clave no cuentan
        const fuzzy = tokens.map((token, i) => keys[i] && keys[i].length >= 3 && !KEYWORDS.has(token.word));
        candidates.forEach(({ words, score }) => {
            for (let i = 0; i + words.length <= keys.length; i++) {
                let found = 0;
                if (words.every((w, k) => keys[i + k] === w)) found = score;
                else if (words.length === 1 && words[0].length >= 4 && fuzzy[i] && editDistance(keys[i], words[0]) <= 1) found = 1;
                if (found && (!best || found > best.score)) best = { score: found, index: i, length: words.length };
            }
        });
        return best;
    }

    const markUsed = (tokens, index, length = 1) => {
        for (let k = index; k < index + length; k++) tokens[k].used = true;
    };

    /**
     * ¿Quién hizo la jugada? Por dorsal («dorsal 7»), por id («A1», «B 2», «jugador a 1») o por nombre.
     * @returns {{playerId:string|null, ambiguous:string[]}}
     */
    function findPlayer(tokens, config, ids) {
        // Dorsal
        for (let i = 0; i + 1 < tokens.length; i++) {
            if (!JERSEY_MARKERS.has(tokens[i].word) || tokens[i + 1].num === null) continue;
            const pid = ids.find((id) => String(config[`n${id}`] ?? '').trim() === String(tokens[i + 1].num));
            markUsed(tokens, i, 2);
            if (pid) return { playerId: pid, ambiguous: [] };
        }
        // Identificador
        const byId = new Set(ids);
        for (let i = 0; i < tokens.length; i++) {
            const joined = /^([ab])(\d)$/.exec(tokens[i].word);
            if (joined && byId.has(`${joined[1].toUpperCase()}${joined[2]}`)) {
                markUsed(tokens, i);
                return { playerId: `${joined[1].toUpperCase()}${joined[2]}`, ambiguous: [] };
            }
            const next = tokens[i + 1];
            if (!next || next.num === null) continue;
            const { raw, word } = tokens[i];
            const prev = tokens[i - 1]?.word;
            let team = null;
            if (word === 'b' || word === 'be' || word === 'bee') team = 'B';
            else if (word === 'a' && (raw === 'A' || PLAYER_WORDS.has(prev))) team = 'A';
            if (team && byId.has(`${team}${next.num}`)) {
                markUsed(tokens, i, 2);
                return { playerId: `${team}${next.num}`, ambiguous: [] };
            }
        }
        // Nombre
        const found = ids
            .map((pid) => ({ pid, mention: bestMention(tokens, nameCandidates(config[`p${pid}`])) }))
            .filter((entry) => entry.mention);
        if (!found.length) return { playerId: null, ambiguous: [] };
        const top = Math.max(...found.map((entry) => entry.mention.score));
        const winners = found.filter((entry) => entry.mention.score === top);
        winners.forEach(({ mention }) => markUsed(tokens, mention.index, mention.length));
        if (winners.length > 1) return { playerId: null, ambiguous: winners.map((entry) => entry.pid) };
        return { playerId: winners[0].pid, ambiguous: [] };
    }

    /** Equipo nombrado sin jugador: por su nombre o «equipo A / team B». */
    function findTeam(tokens, config) {
        for (let i = 0; i + 1 < tokens.length; i++) {
            if (!TEAM_WORDS.has(tokens[i].word)) continue;
            const next = tokens[i + 1].word;
            if (next === 'a' || next === 'b' || next === 'be') {
                markUsed(tokens, i, 2);
                return next === 'a' ? 'A' : 'B';
            }
        }
        const mentions = ['A', 'B']
            .map((team) => ({ team, mention: bestMention(tokens, nameCandidates(config[`team${team}`])) }))
            .filter((entry) => entry.mention && entry.mention.score >= 2); // el nombre de un equipo, sin aproximar
        if (!mentions.length) return null;
        const top = Math.max(...mentions.map((entry) => entry.mention.score));
        const winners = mentions.filter((entry) => entry.mention.score === top);
        if (winners.length !== 1) return null;
        markUsed(tokens, winners[0].mention.index, winners[0].mention.length);
        return winners[0].team;
    }

    // ---------------------------------------------------------------------
    // Frase → piezas
    // ---------------------------------------------------------------------

    /**
     * @typedef {Object} VoiceParse
     * @property {string} text
     * @property {string|null} playerId
     * @property {'A'|'B'|null} team       Del jugador o del equipo nombrado.
     * @property {string|null} skill       Clave de SKILLS, si se dijo.
     * @property {'punto'|'error'|null} result Si se dijo («punto», «error», «ace»).
     * @property {boolean} ace
     * @property {boolean} out
     * @property {boolean} net
     * @property {number|null} from        Zona desde donde se golpeó.
     * @property {number|null} to          Zona donde cayó.
     * @property {{code:string, params:Object}[]} warnings
     */

    /**
     * Saca de una frase dictada el jugador, el gesto, las zonas y el resultado.
     * @param {string} text
     * @param {{config?: Object}} [options] Configuración del partido (nombres, dorsales, modalidad).
     * @returns {VoiceParse}
     */
    function parse(text, { config = {} } = {}) {
        const tokens = tokenize(text);
        const ids = modality.rosterIds(config);
        const warnings = [];

        const { playerId, ambiguous } = findPlayer(tokens, config, ids);
        if (ambiguous.length) warnings.push({ code: 'ambiguousPlayer', params: { ids: ambiguous } });
        const team = playerId ? playerId.charAt(0) : findTeam(tokens, config);

        // «zona 8», «punto 8»: la palabra sólo señala el número
        tokens.forEach((token, i) => {
            if (!token.used && ZONE_MARKERS.has(token.word) && tokens[i + 1] && tokens[i + 1].num !== null) token.used = true;
        });

        // Zonas, en el orden en que se dijeron
        const zones = [];
        tokens.forEach((token, i) => {
            if (token.used || token.num === null) return;
            token.used = true;
            const zone = toZone(token.num);
            if (zone === null) {
                warnings.push({ code: 'badZone', params: { value: token.num } });
                return;
            }
            let k = i - 1;
            while (k >= 0 && FILLERS.has(tokens[k].word)) k--;
            zones.push({ zone, afterFrom: k >= 0 && FROM_WORDS.has(tokens[k].word) });
        });
        let from = null;
        let to = null;
        if (zones.length >= 2) {
            [from, to] = [zones[0].zone, zones[1].zone];
            if (zones.length > 2) warnings.push({ code: 'extraZones', params: { total: zones.length } });
        } else if (zones.length === 1) {
            if (zones[0].afterFrom) from = zones[0].zone;
            else to = zones[0].zone;
        }

        const free = tokens.filter((token) => !token.used).map((token) => token.word);
        const has = (set) => free.some((word) => set.has(word));
        const ace = has(ACE_WORDS);
        const skillWord = free.find((word) => SKILL_WORDS.has(word));
        const skill = ace ? 'Saque' : skillWord ? SKILL_WORDS.get(skillWord) : null;
        const firstOf = (sets) => free.findIndex((word) => sets.some((set) => set.has(word)));
        const pointAt = free.findIndex((word) => POINT_WORDS.has(word) || ACE_WORDS.has(word));
        const errorAt = free.findIndex((word) => ERROR_WORDS.has(word));
        let result = null;
        if (pointAt >= 0 && (errorAt < 0 || pointAt < errorAt)) result = ACTION.POINT;
        else if (errorAt >= 0) result = ACTION.ERROR;
        const outAt = firstOf([OUT_WORDS]);
        const netAt = firstOf([NET_WORDS]);
        const net = netAt >= 0 && (outAt < 0 || netAt < outAt);
        const out = outAt >= 0 && !net;

        return {
            text: String(text ?? '').trim().slice(0, MAX_TEXT),
            playerId,
            team,
            skill,
            result,
            ace,
            out,
            net,
            from,
            to,
            warnings
        };
    }

    // ---------------------------------------------------------------------
    // Piezas → rally de Swipe
    // ---------------------------------------------------------------------

    /**
     * Punto donde la línea que sale de `anchor` (dentro de la cancha) en la dirección `dir`
     * cruza las líneas, más `beyond` metros. Todo en metros.
     */
    function exitPoint(anchor, dir, court, beyond) {
        const len = Math.hypot(dir.x, dir.y) || 1;
        const dx = dir.x / len;
        const dy = dir.y / len;
        const tx = dx > 0 ? (court.width - anchor.x) / dx : dx < 0 ? -anchor.x / dx : Infinity;
        const ty = dy > 0 ? (court.length - anchor.y) / dy : dy < 0 ? -anchor.y / dy : Infinity;
        const t = Math.max(0, Math.min(tx, ty)) + beyond;
        return { x: anchor.x + dx * t, y: anchor.y + dy * t };
    }

    /**
     * @typedef {Object} VoiceRally
     * @property {'A'|'B'|null} team           Equipo que golpeó.
     * @property {string|null} playerId
     * @property {{x:number,y:number}|null} start Donde se golpeó (% de la cancha).
     * @property {{x:number,y:number}|null} end   Donde cayó.
     * @property {'punto'|'error'|null} actionType
     * @property {string} actionDetail
     * @property {'in-opponent'|'out'|'own-side'|null} reason Como `swipeScout.suggest`.
     * @property {number|null} meters
     * @property {('landing'|'team')[]} missing  Lo que falta para registrar.
     * @property {{code:string, params:Object}[]} warnings
     * @property {{text:string, from:number|null, to:number|null}} voice Lo que se guarda en el punto.
     */

    /**
     * Convierte lo entendido en un rally de Swipe: origen y caída en % de la cancha,
     * equipo, punto/error y gesto. Lo que no se dijo se deduce como al deslizar.
     * @param {VoiceParse} parsed Se pueden cambiar `from` y `to` (p. ej. al tocar el mapa).
     * @param {{config?: Object}} [options]
     * @returns {VoiceRally}
     */
    function resolve(parsed, { config = {} } = {}) {
        const court = modality.courtMeters(config);
        const pct = (m) => ({ x: (m.x / court.width) * 100, y: (m.y / court.length) * 100 });
        const meters = (p) => ({ x: (p.x / 100) * court.width, y: (p.y / 100) * court.length });
        const warnings = [...(parsed.warnings || [])];
        const from = isZone(parsed.from) ? parsed.from : null;
        const to = isZone(parsed.to) ? parsed.to : null;
        const { out, net } = parsed;

        let team = parsed.playerId ? parsed.playerId.charAt(0) : parsed.team || null;
        if (!team && from) team = zoneTeam(from);
        if (!team && to) team = net ? zoneTeam(to) : opponentOf(zoneTeam(to));
        if (parsed.playerId && from && zoneTeam(from) !== team) {
            warnings.push({ code: 'sideMismatch', params: { zone: from, zoneTeam: zoneTeam(from), team, playerId: parsed.playerId } });
        }

        const skill = parsed.skill || null;
        const serve = skill === 'Saque';

        // Origen: el saque siempre sale de detrás de su línea de fondo, en la columna de la zona dicha
        let start = null;
        if (serve && team) {
            const behind = (BEHIND_BASELINE / court.length) * 100;
            start = { x: from ? zoneCenter(from).x : 50, y: team === 'A' ? -behind : 100 + behind };
        } else if (from) {
            start = zoneCenter(from);
        }

        // Caída
        let end = null;
        if (net) {
            if (team) {
                const gap = (NET_GAP / court.length) * 100;
                const x = to ? zoneCenter(to).x : start ? Math.min(100, Math.max(0, start.x)) : 50;
                end = { x, y: team === 'A' ? 50 - gap : 50 + gap };
            }
        } else if (out) {
            let anchor = null;
            let dir = null;
            if (to) {
                anchor = meters(zoneCenter(to));
                if (start) {
                    const s = meters(start);
                    dir = { x: anchor.x - s.x, y: anchor.y - s.y };
                } else {
                    dir = { x: 0, y: zoneTeam(to) === 'B' ? 1 : -1 }; // más al fondo del campo donde se dijo
                }
            } else if (team) {
                anchor = meters({ x: start ? Math.min(100, Math.max(0, start.x)) : 50, y: 50 });
                dir = { x: 0, y: team === 'A' ? 1 : -1 }; // pasada la línea de fondo rival
            }
            if (anchor) {
                if (Math.hypot(dir.x, dir.y) < 1e-6) dir = { x: anchor.x < court.width / 2 ? -1 : 1, y: 0 };
                const p = pct(exitPoint(anchor, dir, court, OUT_BEYOND));
                end = { x: round2(p.x), y: round2(p.y) };
            }
        } else if (to) {
            end = zoneCenter(to);
        }
        if (start) start = { x: round2(start.x), y: round2(start.y) };

        let reason = null;
        if (end && team) {
            const inside = end.x >= 0 && end.x <= 100 && end.y >= 0 && end.y <= 100;
            const side = end.y < 50 ? 'A' : 'B';
            reason = !inside ? 'out' : side === team ? 'own-side' : 'in-opponent';
        }
        let actionType = parsed.result || null;
        if (!actionType && reason) actionType = reason === 'in-opponent' ? ACTION.POINT : ACTION.ERROR;

        const missing = [];
        if (!end) missing.push('landing');
        if (!team) missing.push('team');

        return {
            team,
            playerId: parsed.playerId || null,
            start,
            end,
            actionType,
            actionDetail: skill || DEFAULT_SKILL,
            reason,
            meters: start && end ? swipeScout.distanceMeters(start, end, court) : null,
            missing,
            warnings,
            voice: { text: String(parsed.text || '').slice(0, MAX_TEXT), from, to }
        };
    }

    /**
     * Lo guardado de una frase en un punto, reparado (datos importados o antiguos).
     * @returns {{text:string, from:number|null, to:number|null}|null}
     */
    function sanitizeVoice(value) {
        if (!value || typeof value !== 'object') return null;
        const text = String(value.text ?? '').trim().slice(0, MAX_TEXT);
        if (!text) return null;
        return { text, from: isZone(value.from) ? value.from : null, to: isZone(value.to) ? value.to : null };
    }

    VP.voiceScout = Object.freeze({
        COLS,
        ROWS_PER_HALF,
        ZONE_COUNT,
        MAX_TEXT,
        zoneRect,
        zoneCenter,
        zoneTeam,
        zoneAt,
        sound,
        parse,
        resolve,
        sanitizeVoice
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.voiceScout;
})(typeof window !== 'undefined' ? window : globalThis);

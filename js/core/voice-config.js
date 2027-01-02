/**
 * @file voice-config.js
 * @description Configurar el partido hablando: una frase en lenguaje natural → campos de Config.
 *
 *   «El equipo A es Tiburones con Ana y Lucía, el equipo B es Delfines: jugador 1 Juan,
 *    jugador 2 Sara. Al mejor de 3 a 21, el tercero a 15, saca primero Delfines
 *    y avisa el cambio de cancha.»
 *   «Tiburones contra Delfines, un set a 15» · «Partido entre Brasil y España, 4 por 4»
 *
 * Sin IA ni red. Va en dos pasos sobre el texto sin tildes ni mayúsculas (misma longitud
 * que el original, así los nombres se copian del original con sus mayúsculas y tildes):
 *   1. Las reglas, que tienen formas fijas (sets, puntos, tie-break, cambio de cancha,
 *      modalidad y dorsales), se leen y se tachan del texto.
 *   2. En lo que queda se buscan marcas («equipo A», «jugador 2», «A1», «con … y …»,
 *      «contra», «entre … y …», «saca primero») y el texto entre una marca y la siguiente
 *      es su valor: el nombre de un equipo, de un jugador o una lista de jugadores.
 * La voz no escribe comas: las marcas bastan para separar. Lo que no se entiende se
 * devuelve como aviso. Español e inglés sea cual sea el idioma de la app. Sin DOM.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const modality = VP.modality;

    /** Límites de los campos de Config (los mismos del formulario). */
    const MAX_NAME = 40;
    const SET_OPTIONS = Object.freeze([1, 3, 5]);
    const POINTS_MIN = 1;
    const POINTS_MAX = 50;
    /** «a 21» sin decir «puntos»: sólo se toma como puntos por set desde este valor. */
    const BARE_POINTS_MIN = 5;

    /** Tachado de una regla ya leída: separa como un punto. */
    const MASK = '|';

    // ---------------------------------------------------------------------
    // Texto y números
    // ---------------------------------------------------------------------

    /**
     * Texto sin tildes y en minúsculas, con la MISMA longitud que el original (carácter a
     * carácter): los índices de una coincidencia sirven para recortar el original.
     */
    function fold(text) {
        let out = '';
        for (let i = 0; i < text.length; i++) {
            const ch = text[i];
            let folded = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
            if (ch === '×') folded = 'x';
            else if (ch === '(' || ch === '[') folded = ',';
            else if (ch === '’' || ch === '´') folded = "'";
            if (folded.length !== 1) folded = ' ';
            out += folded;
        }
        return out;
    }

    const NUMBER_WORDS = Object.freeze({
        un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9,
        diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17,
        dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintidos: 22, veintitres: 23,
        veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29,
        treinta: 30,
        one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
        eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17,
        eighteen: 18, nineteen: 19, twenty: 20, 'twenty one': 21, 'twenty two': 22, 'twenty three': 23,
        'twenty four': 24, 'twenty five': 25, 'twenty six': 26, 'twenty seven': 27, 'twenty eight': 28,
        'twenty nine': 29, thirty: 30
    });

    /** Un número en cifras o en letra («21», «veintiuno», «twenty-one»). */
    const N = `(\\d{1,2}|${Object.keys(NUMBER_WORDS)
        .sort((a, b) => b.length - a.length)
        .map((word) => word.replace(' ', '[\\s-]'))
        .join('|')})`;

    function toNumber(value) {
        if (/^\d+$/.test(value)) return Number(value);
        return NUMBER_WORDS[value.replace(/[\s-]+/g, ' ')] ?? null;
    }

    /** Lado de un equipo dicho: «a», «b», «uno», «dos», «1», «2», «primer», «second»… */
    const TEAM_SLOT = '(a|b|uno|dos|one|two|1|2|local|visitante|home|away|visitors?)';
    const TEAM_ORDINAL = '(primer|primero|primera|segundo|segunda|first|second)';
    const TEAM_WORD = '(?:equipo|dupla|pareja|team|pair|squad)';
    const teamOfSlot = (slot) => (/^(b|dos|two|2|segund[oa]|second|visitante|away|visitors?)$/.test(slot) ? 'B' : 'A');
    const opponentOf = (team) => (team === 'A' ? 'B' : 'A');

    const ORDINALS = Object.freeze({
        primer: 1, primero: 1, primera: 1, segundo: 2, segunda: 2, tercer: 3, tercero: 3, tercera: 3,
        cuarto: 4, cuarta: 4, quinto: 5, quinta: 5, sexto: 6, sexta: 6,
        first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6
    });

    // ---------------------------------------------------------------------
    // Reglas (paso 1)
    // ---------------------------------------------------------------------

    const POINTS_WORD = '(?:puntos?|points?|pts?|tantos)';
    /** Set decisivo: «tie-break», «desempate», «el tercero», «el último set», «third set»… */
    const TIEBREAK =
        '(?:tie[\\s-]?break|tiebreak|desempate|set\\s+(?:de\\s+)?desempate|set\\s+decisivo|' +
        '(?:el\\s+)?(?:tercer|tercero|quinto|ultimo)(?:\\s+set)?|deciding\\s+set|decider|' +
        '(?:the\\s+)?(?:third|fifth|last|final)\\s+set)';
    const CHANGE =
        '(?:cambios?\\s+de\\s+(?:cancha|lado|campo)|cambiar\\s+de\\s+(?:cancha|lado|campo)|' +
        'side\\s+(?:change|switch)e?s?|switch(?:ing)?\\s+sides|court\\s+(?:change|switch)e?s?|' +
        'change\\s+(?:of\\s+)?(?:sides|courts?|ends))' +
        // «cada 7 puntos» es la regla de siempre: se lee con el cambio para que no sean los puntos del set
        `(?:\\s+(?:cada|every)\\s+${N}\\s*${POINTS_WORD}?)?` +
        '(?:\\s+(?:alerts?|warnings?|notices?|avisos?|alertas?|notifications?))?';
    /** Lo que cabe entre «con»/«sin» y «cambio de cancha» («con aviso de…», «no avises el…»): nunca un nombre. */
    const CHANGE_FILLER =
        "(?:(?:el|la|los|las|un|una|de|del|al|aviso|avisos|alerta|alertas|que|avise|avises|avisar|avisa|cuando|haya|hay|" +
        "sobre|para|me|nos|the|a|an|of|alert|alerts|warning|warnings|notice|notices|for|on|about)\\s+){0,4}";

    const re = (source) => new RegExp(source, 'g');

    /**
     * Lee las reglas de `state.work` y las tacha. Cada hallazgo guarda su posición: si algo se
     * dice dos veces, manda lo último («a 3 sets… no, mejor a 5»).
     */
    function readRules(state, options) {
        const { found, warnings, notes } = state;
        const put = (field, value, at) => found.push({ field, value, at });

        const setsFromWins = (wins, at) => {
            const sets = wins * 2 - 1;
            if (!SET_OPTIONS.includes(sets)) {
                warnings.push({ code: 'badSets', params: { value: wins } });
                return;
            }
            if (wins > 1) notes.push({ code: 'setsFromWins', params: { wins, sets } });
            put('maxSets', sets, at);
        };
        const setCount = (value, at) => {
            if (SET_OPTIONS.includes(value)) put('maxSets', value, at);
            else if (value === 2) setsFromWins(2, at); // «a 2 sets»: gana quien gane 2
            else warnings.push({ code: 'badSets', params: { value } });
        };
        const points = (field, value, at) => {
            if (value >= POINTS_MIN && value <= POINTS_MAX) put(field, value, at);
            else warnings.push({ code: 'badPoints', params: { value } });
        };

        // Modalidad: «4 por 4», «2x2», «dos contra dos», «voleibol de piso», «vóley playa»
        scan(state, `\\b${N}\\s*(?:x|por|vs|contra|versus|on)\\s*${N}\\b`, ([a, b], at) => {
            const size = toNumber(a);
            if (size !== toNumber(b) || size < 2 || size > 6) return false;
            put('modality', size === 6 ? 'indoor-6' : `beach-${size}`, at);
        });
        // «Playa», «Arena» o «Sala» sueltas pueden ser parte de un nombre: sólo con «vóley», «modalidad», «en»…
        const VOLLEY = '(?:voley(?:bol)?|voleibol|volei|volley(?:ball)?)';
        scan(state, `\\b(?:${VOLLEY}\\s+(?:de\\s+)?(?:piso|sala|pista|indoor)|(?:modalidad|en|mode)\\s+(?:de\\s+)?(?:piso|sala|indoor)|indoor(?:\\s+volley(?:ball)?)?)\\b`, (_groups, at) => {
            put('modality', 'indoor-6', at);
        });
        scan(state, `\\b(?:${VOLLEY}\\s+(?:de\\s+)?(?:playa|arena)|(?:modalidad|en|mode)\\s+(?:de\\s+)?(?:playa|arena)|beach(?:\\s+volley(?:ball)?)?)\\b`, (_groups, at) => {
            const current = modality.get(options.modality);
            put('modality', current.surface === 'beach' ? current.id : 'beach-2', at);
        });

        // Dorsales (piso): se tachan con espacios para no cortar la lista de nombres
        scan(
            state,
            `(?:\\bcon\\s+(?:el\\s+)?(?:dorsal|camiseta|numero|jersey|shirt)|\\bdorsal|\\bcamiseta|\\bjersey|\\bshirt|#)\\s*(?:(?:numero|number|no)\\s*\\.?\\s*)?(\\d{1,3}|${N.slice(1, -1)})\\b`,
            ([value], at) => {
                const number = /^\d+$/.test(value) ? value : String(toNumber(value) ?? '');
                if (number) state.jerseys.push({ at, value: number });
            },
            ' '
        );

        // Cambio de cancha: «sin aviso de cambio de cancha», «con aviso…», «avisa el cambio de lado»
        scan(state, `\\b(?:sin|no|without|don'?t|do\\s+not|desactiva\\w*|quita\\w*|turn\\s+off|disable\\w*)\\s+${CHANGE_FILLER}${CHANGE}`, (_groups, at) => put('sideChangeEnabled', false, at));
        scan(state, `\\b${CHANGE}\\s+(?:desactivado|apagado|off|disabled|no)\\b`, (_groups, at) => put('sideChangeEnabled', false, at));
        scan(state, `(?:\\b(?:con|avisa\\w*|activa\\w*|quiero|with|enable\\w*|turn\\s+on|alert\\w*|notify)\\s+${CHANGE_FILLER})?\\b${CHANGE}(?:\\s+(?:activado|activo|encendido|on|enabled|si))?`, (_groups, at) => put('sideChangeEnabled', true, at));

        // Set decisivo: «tie-break a 15», «el tercero a 15», «15 en el desempate»
        scan(state, `\\b${TIEBREAK}\\s*(?:(?:se\\s+juega|es|sera|va|is|goes)\\s+)?(?:a|al|de|hasta|to|at|of)?\\s*${N}\\b(?:\\s*${POINTS_WORD})?`, ([value], at) => {
            points('ptsTiebreak', toNumber(value), at);
        });
        scan(state, `\\b${N}\\s*${POINTS_WORD}?\\s+(?:en|para|in|for)\\s+(?:el\\s+|the\\s+)?${TIEBREAK}`, ([value], at) => {
            points('ptsTiebreak', toNumber(value), at);
        });

        // Sets: «al mejor de 3», «2 de 3 sets», «gana quien gane 2 sets», «3 sets a 21», «un solo set», «3 sets»
        scan(state, `\\b(?:(?:al|a|el)\\s+)?(?:mejor\\s+de|best\\s+of)\\s+${N}(?:\\s+sets?)?\\b`, ([value], at) => {
            const n = toNumber(value);
            if (n % 2 === 1) setCount(n, at);
            else setsFromWins(n, at); // «el mejor de 2»: gana quien gane 2 → 3 sets
        });
        scan(state, `\\b(?:gana\\w*\\s+)?${N}\\s+(?:de|out\\s+of|of)\\s+${N}(?:\\s+sets?)\\b`, ([, total], at) => setCount(toNumber(total), at));
        scan(
            state,
            `\\b(?:gana\\w*\\s+(?:[a-z]+\\s+){0,5}?|quien\\s+(?:gane|llegue\\s+a)\\s+|el\\s+primero\\s+(?:en|que)\\s+(?:ganar|gane|llegue\\s+a)\\s+|first\\s+to\\s+|wins?\\s+|winning\\s+)(?:a\\s+)?${N}\\s+sets?\\b`,
            ([value], at) => setsFromWins(toNumber(value), at)
        );
        scan(state, `\\b${N}\\s+sets?\\s+(?:ganados|para\\s+ganar|to\\s+win|won)\\b`, ([value], at) => setsFromWins(toNumber(value), at));
        scan(state, `\\b(?:a\\s+)?${N}\\s+sets?\\s+(?:a|de|hasta|to|of)\\s+${N}\\b(?:\\s*${POINTS_WORD})?`, ([sets, value], at) => {
            setCount(toNumber(sets), at);
            points('ptsNormal', toNumber(value), at);
        });
        scan(state, '\\b(?:(?:a|un|one|a\\s+un)\\s+)?(?:solo|unico|single)\\s+set\\b|\\bset\\s+unico\\b', (_groups, at) => setCount(1, at));

        // Puntos: «21 puntos (por set)», «sets a 21»
        scan(state, `\\b(?:(?:a|de|hasta|to|at)\\s+)?${N}\\s+${POINTS_WORD}\\b(?:\\s+(?:por|cada|each|per|a|every)\\s+set)?`, ([value], at) => {
            points('ptsNormal', toNumber(value), at);
        });
        scan(state, `\\bsets?\\s+(?:a|de|hasta|to|of)\\s+${N}\\b`, ([value], at) => points('ptsNormal', toNumber(value), at));
        scan(state, `\\b(?:a\\s+)?${N}\\s+sets?\\b`, ([value], at) => setCount(toNumber(value), at));

        // «a 21» a secas (después de todo lo demás): sólo si no se dijeron ya los puntos
        if (!found.some((item) => item.field === 'ptsNormal')) {
            scan(state, `\\b(?:a|hasta|to)\\s+${N}\\b`, ([value], at) => {
                const n = toNumber(value);
                if (n < BARE_POINTS_MIN || n > POINTS_MAX) return false;
                put('ptsNormal', n, at);
            });
        }
    }

    /**
     * Busca `source` en el texto de trabajo y tacha cada coincidencia con `mask`
     * (salvo que `handler` devuelva false). `handler(groups, index, match)`.
     */
    function scan(state, source, handler, mask = MASK) {
        state.work = state.work.replace(re(source), (...args) => {
            const match = args[0];
            const at = args[args.length - 2];
            const groups = args.slice(1, -2).map((group) => group ?? '');
            if (handler(groups, at, match) === false) return match;
            return mask.repeat(match.length);
        });
    }

    // ---------------------------------------------------------------------
    // Nombres
    // ---------------------------------------------------------------------

    /** Lo que se dice delante de un nombre («es», «se llama»…) y no forma parte de él. */
    const LEAD_PHRASES = [
        'que se llama', 'se va a llamar', 'el nombre es', 'se llaman', 'se llama', 'de nombre', 'con nombre',
        'is called', 'will be', 'llamados', 'llamadas', 'llamado', 'llamada', 'seran', 'sera', 'que es',
        'called', 'named', 'son', 'es', 'is', 'are', 'y', 'e', 'and'
    ].sort((a, b) => b.length - a.length);
    /** Palabras sueltas al final de un valor (lo que iba delante de la siguiente marca). */
    const TRAIL_WORDS = new Set(['y', 'e', 'and', 'el', 'la', 'los', 'las', 'the', 'con', 'de', 'del', 'que', 'a', 'al', 'en', 'por', 'with', 'of', 'to', 'es', 'is', 'son']);
    /** Relleno de una frase que no es ningún nombre («configura un partido de…»). */
    const FILLER_WORDS = new Set([
        'hola', 'hey', 'oye', 'ok', 'okay', 'vale', 'bueno', 'bien', 'listo', 'porfa', 'favor', 'por', 'please',
        'quiero', 'queremos', 'vamos', 'configura', 'configurar', 'configurame', 'configuremos', 'configure',
        'crea', 'crear', 'creame', 'arma', 'armar', 'pon', 'poner', 'prepara', 'preparar', 'set', 'up', 'setup',
        'create', 'lets', "let's", 'un', 'una', 'el', 'la', 'los', 'las', 'nuevo', 'nueva', 'partido', 'juego',
        'match', 'game', 'new', 'de', 'del', 'para', 'a', 'y', 'e', 'and', 'the', 'es', 'sera', 'que', 'con',
        'reglas', 'rules', 'is', 'of', 'to', 'en', 'in', 'sets', 'puntos', 'points', 'no', 'mejor', 'perdon', 'digo',
        'sorry', 'mean', 'actually', 'better', 'i', 'o', 'sea', 'eso', 'si', 'yes'
    ]);
    /** Palabras de un nombre que se dejan en minúscula al capitalizar («Club de Playa»). */
    const NAME_CONNECTORS = new Set(['de', 'del', 'la', 'las', 'los', 'y', 'e', 'da', 'do', 'das', 'dos', 'van', 'von', 'of', 'the', 'and']);
    const EDGE_PUNCTUATION = /^[\s,.;:!?¿¡"'«»“”()[\]\-–—=|/]+|[\s,.;:!?¿¡"'«»“”()[\]\-–—=|/]+$/g;

    /** Capitaliza las palabras escritas todo en minúscula (la voz suele escribir «ana garcía»). */
    function titleCase(text) {
        return text
            .split(' ')
            .map((word, index) => {
                if (word !== word.toLocaleLowerCase('es')) return word; // ya trae mayúsculas: se respeta
                if (index > 0 && NAME_CONNECTORS.has(fold(word))) return word;
                return word.charAt(0).toLocaleUpperCase('es') + word.slice(1);
            })
            .join(' ');
    }

    /**
     * Nombre limpio del tramo [start, end) del original: sin lo tachado, sin «es»/«se llama»
     * delante ni conectores detrás, capitalizado y con el largo del formulario.
     * @param {boolean} [filler] Quita además el relleno de frase («configura un partido…»).
     */
    function cleanName(state, start, end, filler = false) {
        let text = '';
        for (let i = start; i < end; i++) text += state.work[i] === MASK || (state.work[i] === ' ' && state.folded[i] !== ' ') ? ' ' : state.raw[i];
        let words = text.replace(/\s+/g, ' ').replace(EDGE_PUNCTUATION, '').split(' ').filter(Boolean);

        const strip = () => {
            let changed = true;
            while (changed && words.length) {
                changed = false;
                const foldedText = fold(words.join(' ').replace(EDGE_PUNCTUATION, ''));
                const lead = LEAD_PHRASES.find((phrase) => foldedText === phrase || foldedText.startsWith(`${phrase} `));
                if (lead) {
                    words = words.slice(lead.split(' ').length);
                    changed = true;
                }
                const last = fold(words[words.length - 1] || '').replace(EDGE_PUNCTUATION, '');
                if (words.length && (TRAIL_WORDS.has(last) || !last)) {
                    words.pop();
                    changed = true;
                }
                const first = fold(words[0] || '').replace(EDGE_PUNCTUATION, '');
                if (filler && words.length && (FILLER_WORDS.has(first) || !first)) {
                    words.shift();
                    changed = true;
                }
            }
        };
        strip();
        const name = words.join(' ').replace(EDGE_PUNCTUATION, '');
        return titleCase(name).slice(0, MAX_NAME).trim();
    }

    // ---------------------------------------------------------------------
    // Marcas (paso 2)
    // ---------------------------------------------------------------------

    const PLAYER_WORD = '(?:jugador(?:a)?|player|integrante|miembro)';
    /** «del equipo B», «of team two»: a qué equipo va una marca de jugador o de lista. */
    const TEAM_QUALIFIER = `(?:\\s+(?:del|de\\s+la|de|of|from|for|en\\s+el|in)\\s+(?:(?:el|la|the)\\s+)?${TEAM_WORD}\\s+${TEAM_SLOT})?`;

    /**
     * Tipos de marca por prioridad: una marca que pisa a otra de más prioridad se descarta
     * («jugador 1 del equipo A» no abre además el equipo A).
     */
    const MARKERS = [
        {
            type: 'serve',
            source:
                '\\b(?:saca(?:ra|n)?\\s+(?:de\\s+)?primer[oa]?|empieza(?:n)?\\s+sacando|comienza(?:n)?\\s+sacando|abre(?:n)?\\s+sacando|' +
                '(?:el\\s+)?primer\\s+saque(?:\\s+(?:es|sera|lo\\s+tiene|lo\\s+hace))?(?:\\s+(?:para|de|del))?|' +
                '(?:el\\s+)?saque\\s+inicial(?:\\s+(?:es|sera|lo\\s+tiene))?(?:\\s+(?:para|de|del))?|' +
                '(?:el\\s+)?saque\\s+(?:es\\s+|sera\\s+|va\\s+)?(?:para|de|del)|serves?\\s+first|serving\\s+first|' +
                '(?:the\\s+)?first\\s+serve(?:\\s+(?:is|goes\\s+to|for|to|by))?|starts?\\s+serving|saca(?:ra|n)?|serves?)' +
                `(?:\\s+(?:(?:el|la|the)\\s+)?${TEAM_WORD}\\s+${TEAM_SLOT})?\\b`,
            read: ([slot]) => ({ team: slot ? teamOfSlot(slot) : null })
        },
        {
            type: 'player',
            source: `\\b(?:(?:el|la|the)\\s+)?${PLAYER_WORD}\\s+(?:(?:numero|number|no|n)\\s*\\.?\\s*)?${N}${TEAM_QUALIFIER}\\b`,
            read: ([number, slot]) => ({ number: toNumber(number), team: slot ? teamOfSlot(slot) : null })
        },
        {
            type: 'player',
            source: `\\b(?:(?:el|la|the)\\s+)?(${Object.keys(ORDINALS).join('|')})\\s+${PLAYER_WORD}${TEAM_QUALIFIER}\\b`,
            read: ([ordinal, slot]) => ({ number: ORDINALS[ordinal], team: slot ? teamOfSlot(slot) : null })
        },
        {
            // «A1 es Ana», «B 2 Sara»: junto, o separado sólo con la letra en mayúscula («a 2» es otra cosa)
            type: 'id',
            source: '\\b([ab])(\\s?)([1-6])\\b',
            read: ([letter, space, number], at, raw) => {
                if (space && raw[at] !== raw[at].toUpperCase()) return null;
                return { team: letter.toUpperCase(), number: Number(number) };
            }
        },
        {
            // «los jugadores del equipo B son…»: antes que «equipo B», que si no se lo quedaría
            type: 'list',
            source: `\\b(?:(?:los|las|sus|the)\\s+)?(?:jugador(?:es|as)|players|integrantes)${TEAM_QUALIFIER.slice(0, -1)}\\b`,
            read: ([slot]) => ({ team: teamOfSlot(slot) })
        },
        {
            type: 'team',
            source: `\\b(?:(?:el|la|the)\\s+)?${TEAM_WORD}\\s+(?:(?:numero|number)\\s+)?${TEAM_SLOT}\\b`,
            read: ([slot]) => ({ team: teamOfSlot(slot) })
        },
        {
            // «… y el B es Delfines»: el equipo sin decir «equipo»
            type: 'team',
            source: '\\b(?:el|la|the)\\s+([ab])(?=\\s+(?:es|sera|se\\s+llama|is|con|with|contra)\\b)',
            read: ([slot]) => ({ team: teamOfSlot(slot) })
        },
        {
            // «el otro equipo es…»: el contrario al último nombrado (se resuelve al recorrer)
            type: 'other',
            source: `\\b(?:(?:el|la)\\s+)?otr[oa]\\s+${TEAM_WORD}|\\b(?:the\\s+)?other\\s+${TEAM_WORD}`,
            read: () => ({})
        },
        {
            type: 'team',
            source: `\\b(?:(?:el|la|the)\\s+)?${TEAM_ORDINAL}\\s+${TEAM_WORD}\\b`,
            read: ([ordinal]) => ({ team: teamOfSlot(ordinal) })
        },
        { type: 'between', source: '\\b(?:entre|between)\\b', read: () => ({}) },
        { type: 'versus', source: '\\b(?:contra|versus|vs\\.?|frente\\s+a|against)(?=\\s|$|[,.;|])', read: () => ({}) },
        {
            type: 'list',
            source:
                '\\b(?:con|with|(?:los\\s+|las\\s+|sus\\s+|the\\s+)?(?:jugador(?:es|as)|players|integrantes)|' +
                `(?:formad|integrad|conformad|compuest)[oa]s?\\s+por|made\\s+up\\s+of|featuring)${TEAM_QUALIFIER}\\b`,
            read: ([slot]) => ({ team: slot ? teamOfSlot(slot) : null })
        }
    ];

    function findMarkers(state) {
        const markers = [];
        const overlaps = (start, end) => markers.some((m) => start < m.end && end > m.start);
        MARKERS.forEach(({ type, source, read }) => {
            for (const match of state.work.matchAll(re(source))) {
                const start = match.index;
                const end = start + match[0].length;
                if (!match[0].trim() || overlaps(start, end)) continue;
                const data = read(match.slice(1).map((g) => g ?? ''), start, state.raw);
                if (data) markers.push({ type, start, end, ...data });
            }
        });
        markers.sort((a, b) => a.start - b.start);
        // Valor de cada marca: de su final hasta la siguiente marca o el primer separador fuerte
        markers.forEach((marker, i) => {
            const limit = i + 1 < markers.length ? markers[i + 1].start : state.work.length;
            let start = marker.end;
            while (start < limit && /[\s,:=\-–—]/.test(state.work[start])) start++;
            let end = start;
            while (end < limit && !/[|.;!?\n]/.test(state.work[end])) end++;
            marker.value = { start, end };
            marker.next = limit;
        });
        return markers;
    }

    /** Tramos [start, end) de una lista «Ana, Lucía y Marta» (separadores: , y e and & con with). */
    function splitList(state, start, end) {
        const parts = [];
        const separator = /\s*(?:,|&|\by\b|\be\b|\band\b|\bcon\b|\bwith\b)\s*/g;
        const slice = state.work.slice(start, end);
        let last = 0;
        for (const match of slice.matchAll(separator)) {
            parts.push([start + last, start + match.index]);
            last = match.index + match[0].length;
        }
        parts.push([start + last, end]);
        return parts;
    }

    /** Tramos de cada palabra de un nombre (sin conectores como «de»). */
    function wordRanges(state, start, end) {
        const ranges = [];
        for (const match of state.work.slice(start, end).matchAll(/[^\s|,]+/g)) {
            if (NAME_CONNECTORS.has(match[0]) || TRAIL_WORDS.has(match[0])) continue;
            ranges.push([start + match.index, start + match.index + match[0].length]);
        }
        return ranges;
    }

    /** Primera coma de un tramo (separa «Tiburones, Ana y Lucía»), o -1. */
    const commaIn = (state, start, end) => {
        const index = state.work.slice(start, end).indexOf(',');
        return index < 0 ? -1 : start + index;
    };

    // ---------------------------------------------------------------------
    // API
    // ---------------------------------------------------------------------

    /**
     * Interpreta una frase de configuración.
     * @param {string} text Lo dictado o escrito.
     * @param {Object} [options]
     * @param {string} [options.modality] Modalidad del formulario (jugadores por equipo).
     * @param {boolean} [options.lockModality] Si no se puede cambiar de modalidad (partido en curso):
     *   la dicha se devuelve, pero los jugadores se cuentan con la del formulario.
     * @param {{teamA?:string, teamB?:string, players?:Object<string,string>}} [options.current]
     *   Lo que ya hay en el formulario: sirve para entender «saca primero Delfines» sin volver a dictar los equipos.
     * @returns {{text:string, modality:string|null, teamA:string|null, teamB:string|null,
     *   players:Object<string,string>, jerseys:Object<string,string>, maxSets:number|null,
     *   ptsNormal:number|null, ptsTiebreak:number|null, firstServer:'A'|'B'|null,
     *   sideChangeEnabled:boolean|null, notes:Array<{code:string,params:Object}>,
     *   warnings:Array<{code:string,params:Object}>, empty:boolean}}
     */
    function parse(text, options = {}) {
        const raw = String(text ?? '');
        const folded = fold(raw);
        const state = { raw, folded, work: folded, found: [], warnings: [], notes: [], jerseys: [] };
        const result = {
            text: raw.trim(),
            modality: null,
            teamA: null,
            teamB: null,
            players: {},
            jerseys: {},
            maxSets: null,
            ptsNormal: null,
            ptsTiebreak: null,
            firstServer: null,
            sideChangeEnabled: null,
            notes: state.notes,
            warnings: state.warnings,
            empty: true
        };
        if (!raw.trim()) return result;

        readRules(state, options);
        // Lo último que se dijo de cada regla manda
        [...state.found].sort((a, b) => a.at - b.at).forEach(({ field, value }) => {
            result[field] = value;
        });
        const sizeSource = result.modality && !options.lockModality ? result.modality : options.modality;
        const teamSize = modality.teamSize(sizeSource || undefined);

        // --- Equipos y jugadores ---
        const markers = findMarkers(state);
        const teams = { A: null, B: null };
        const assigned = []; // { id, start, end } para pegar los dorsales
        const serveRefs = [];
        let context = 'A';
        let explicit = false; // ¿se nombró ya algún equipo? (si no, «jugador 1» repetido pasa al B)
        const ignored = (start, end) => {
            const name = cleanName(state, start, end, true);
            if (name) state.warnings.push({ code: 'ignored', params: { text: name } });
        };

        const assign = (team, number, start, end) => {
            const name = cleanName(state, start, end);
            if (!name) return;
            if (!(number >= 1 && number <= teamSize)) {
                state.warnings.push({ code: 'badPlayer', params: { number, size: teamSize } });
                return;
            }
            result.players[`${team}${number}`] = name;
            assigned.push({ id: `${team}${number}`, start, end });
        };
        const assignList = (team, start, end) => {
            let items = splitList(state, start, end).filter(([s, e]) => cleanName(state, s, e));
            const used = new Set(assigned.filter((a) => a.id[0] === team).map((a) => Number(a.id.slice(1))));
            // Sin comas («Ana Lucía Marta y Sofía» en 4×4): si las palabras son justo los huecos, una por jugador
            const free = teamSize - used.size;
            if (items.length < free) {
                const words = items.flatMap(([s, e]) => wordRanges(state, s, e));
                if (words.length === free) items = words;
            }
            let extra = 0;
            items.forEach(([s, e]) => {
                let number = 1;
                while (used.has(number)) number++;
                if (number > teamSize) {
                    extra++;
                    return;
                }
                used.add(number);
                assign(team, number, s, e);
            });
            if (extra) state.warnings.push({ code: 'extraPlayers', params: { team, size: teamSize } });
        };
        const nameTeam = (team, start, end, filler = false) => {
            const name = cleanName(state, start, end, filler);
            if (name) teams[team] = name;
            return Boolean(name);
        };
        /** Valor de «equipo A …» o «contra …»: el nombre y, tras una coma, sus jugadores. */
        const teamValue = (team, { start, end }) => {
            const lead = fold(state.work.slice(start, end)).trim();
            if (/^(?:estan|juegan|juega|estaran|play|plays)\b/.test(lead)) {
                assignList(team, start + lead.indexOf(' ') + 1, end);
                return;
            }
            const comma = commaIn(state, start, end);
            nameTeam(team, start, comma < 0 ? end : comma);
            if (comma >= 0) assignList(team, comma + 1, end);
        };
        /** Nombre suelto (sin marca delante): un equipo si va antes de «con …» o «contra …». */
        const orphan = (start, end, next) => {
            if (!cleanName(state, start, end, true)) return;
            if (next?.type === 'serve' && !next.team && next.value.start >= next.value.end) {
                serveRefs.push({ start, end, at: next.start });
                next.handled = true;
                return;
            }
            if (next && (next.type === 'versus' || (next.type === 'list' && !next.team))) {
                const team = teams[context] && !teams[opponentOf(context)] ? opponentOf(context) : context;
                if (!teams[team]) {
                    context = team;
                    nameTeam(team, start, end, true);
                    return;
                }
            }
            ignored(start, end);
        };

        let cursor = 0;
        markers.forEach((marker, i) => {
            orphan(cursor, marker.start, marker);
            const { start, end } = marker.value;
            cursor = end;
            switch (marker.type) {
                case 'team':
                    context = marker.team;
                    explicit = true;
                    teamValue(marker.team, marker.value);
                    break;
                case 'versus':
                case 'other':
                    context = opponentOf(context);
                    explicit = true;
                    teamValue(context, marker.value);
                    break;
                case 'between': {
                    const split = state.work.slice(start, end).search(/\s(?:y|e|and|&)\s/);
                    if (split < 0) {
                        nameTeam(context, start, end);
                        break;
                    }
                    const gap = state.work.slice(start + split).match(/^\s(?:y|e|and|&)\s/)[0].length;
                    nameTeam('A', start, start + split);
                    nameTeam('B', start + split + gap, end);
                    context = 'B';
                    explicit = true;
                    break;
                }
                case 'list':
                    if (marker.team) {
                        context = marker.team;
                        explicit = true;
                    }
                    assignList(marker.team || context, start, end);
                    break;
                case 'player':
                case 'id': {
                    let team = marker.team;
                    let number = marker.number;
                    if (!team && number > teamSize && number <= teamSize * 2) {
                        team = 'B'; // «jugador 3» en 2×2: el primero del equipo B
                        number -= teamSize;
                    }
                    if (!team && !explicit && result.players[`${context}${number}`]) context = 'B'; // «jugador 1» otra vez
                    const comma = commaIn(state, start, end);
                    assign(team || context, number, start, comma < 0 ? end : comma);
                    if (comma >= 0) ignored(comma + 1, end);
                    break;
                }
                case 'serve':
                    if (marker.team) serveRefs.push({ team: marker.team, at: marker.start });
                    else if (start < end) serveRefs.push({ start, end, at: marker.start });
                    else if (!marker.handled) serveRefs.push({ team: context, at: marker.start });
                    break;
                default:
                    break;
            }
            if (i === markers.length - 1) orphan(cursor, state.work.length, null);
        });
        if (!markers.length) orphan(0, state.work.length, null);

        result.teamA = teams.A;
        result.teamB = teams.B;

        // Dorsales: del jugador en cuyo tramo se dijo o, si no, del nombrado justo antes
        state.jerseys.forEach(({ at, value }) => {
            const owner =
                assigned.find((a) => a.start <= at && at < a.end) ||
                assigned.filter((a) => a.end <= at).sort((a, b) => b.end - a.end)[0];
            if (owner) result.jerseys[owner.id] = value.slice(0, 3);
        });

        // Quién saca primero (lo último que se dijo)
        const serve = serveRefs.sort((a, b) => a.at - b.at).pop();
        if (serve) {
            const team = serve.team || resolveTeamRef(state.work.slice(serve.start, serve.end), result, options.current);
            if (team) result.firstServer = team;
            else state.warnings.push({ code: 'unknownServer', params: { text: cleanName(state, serve.start, serve.end, true) } });
        }

        result.empty =
            !result.modality && !result.teamA && !result.teamB && !Object.keys(result.players).length &&
            result.maxSets === null && result.ptsNormal === null && result.ptsTiebreak === null &&
            result.firstServer === null && result.sideChangeEnabled === null;
        return result;
    }

    const REF_ARTICLES = new Set(['el', 'la', 'los', 'las', 'the', 'al', 'de', 'del', 'para', 'to']);
    const cleanTextOf = (text) => String(text).replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);

    /**
     * A qué equipo se refiere un texto («Delfines», «el equipo B», «b», «Juan»): por su nombre
     * (el dictado o el del formulario) o por el de uno de sus jugadores.
     * @returns {'A'|'B'|null}
     */
    function resolveTeamRef(text, parsed, current = {}) {
        const target = fold(cleanTextOf(text))
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter((word) => word && !REF_ARTICLES.has(word))
            .join(' ');
        if (!target) return null;
        const slot = target.match(new RegExp(`^(?:${TEAM_WORD}\\s+)?${TEAM_SLOT}$`));
        if (slot) return teamOfSlot(slot[1]);

        const contains = (name) => {
            const folded = fold(String(name || '')).trim();
            if (folded.length < 2) return false;
            return target === folded || (` ${target} `).includes(` ${folded} `) || (target.length >= 3 && folded.includes(target));
        };
        const teamHits = ['A', 'B'].filter((team) => contains(parsed[`team${team}`]) || contains(current[`team${team}`]));
        if (teamHits.length === 1) return teamHits[0];
        if (teamHits.length > 1) return null;

        const players = { ...(current.players || {}), ...parsed.players };
        const playerHits = new Set(
            Object.entries(players)
                .filter(([, name]) => contains(name) || contains(String(name || '').trim().split(/\s+/)[0]))
                .map(([id]) => id[0])
        );
        return playerHits.size === 1 ? [...playerHits][0] : null;
    }

    VP.voiceConfig = Object.freeze({
        MAX_NAME,
        SET_OPTIONS,
        fold,
        parse,
        resolveTeamRef
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.voiceConfig;
})(typeof window !== 'undefined' ? window : globalThis);

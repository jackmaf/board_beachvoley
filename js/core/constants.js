/**
 * @file constants.js
 * @description Constantes de dominio compartidas por toda la aplicación.
 *
 * Centralizar aquí los "números mágicos" (puntos por set, máximo de tiempos
 * muertos, claves de localStorage, gestos técnicos…) permite cambiar una regla
 * en UN solo lugar y que el resto del código la respete automáticamente.
 *
 * Patrón de módulo usado en todo el proyecto
 * ------------------------------------------
 * Cada archivo es una IIFE (función autoejecutable) que cuelga su API pública
 * del espacio de nombres global `VP` (Voley Playa). Así:
 *   - No contaminamos `window` con decenas de variables sueltas.
 *   - Funciona abriendo `index.html` directamente (file://), cosa que los
 *     ES Modules (`import/export`) no permiten por las políticas CORS.
 *   - Los módulos "puros" también se exportan con `module.exports` para poder
 *     testearlos con Node (`npm test`) sin navegador.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});

    /** Claves usadas en localStorage. NO cambiarlas: romperían los datos guardados. */
    const STORAGE_KEYS = Object.freeze({
        CURRENT_MATCH: 'voley-currentMatch', // Partido en curso (se guarda tras cada acción)
        LAST_MATCH: 'voley-lastMatch',       // Último partido finalizado
        HISTORY: 'voley-history',            // Array con todos los partidos finalizados
        TOURNAMENTS: 'voley-tournaments',    // Array de torneos
        THEME: 'voley-theme',                // Tema visual elegido
        AI_ASSISTANT: 'voley-ai-assistant',  // Asistente de IA elegido en Config ('gemini' | 'claude'…)
        AI_DEPTH: 'voley-ai-depth',          // Tipo de análisis de IA ('full' | 'quick')
        LANGUAGE: 'voley-language',          // Idioma de la interfaz ('es' | 'en')
        PHOTOS: 'voley-photos',              // Fotos de jugadores y duplas (por nombre)
        BOARD: 'voley-board',                // Pizarra táctica (trazos y fichas)
        BOARD_SIZE: 'voley-board-size',      // Tamaño de botones y fichas de la pizarra ('m' | 'l' | 'xl')
        PLAYS: 'voley-plays',                // Jugadas propias de la Pizarra (por modalidad)
        MODALITY: 'voley-modality'           // Modalidad activa ('beach-2' … 'indoor-6')
    });

    /**
     * Idiomas de la interfaz y la configuración regional con la que se
     * formatean números, fechas y dinero en cada uno. El dinero siempre es
     * en pesos colombianos (COP): sólo cambia cómo se escribe.
     */
    const LANGUAGES = Object.freeze({
        es: Object.freeze({ label: 'Español', short: 'ES', locale: 'es-CO' }),
        en: Object.freeze({ label: 'English', short: 'EN', locale: 'en-US' })
    });

    /** Idioma por defecto (y de respaldo si falta una traducción). */
    const DEFAULT_LANGUAGE = 'es';

    /** Moneda de los premios de los torneos. */
    const CURRENCY = 'COP';

    /** Reglas por defecto de un partido de voley playa (FIVB). */
    const DEFAULT_RULES = Object.freeze({
        maxSets: 3,      // Al mejor de 3
        ptsNormal: 21,   // Puntos para ganar un set normal
        ptsTiebreak: 15  // Puntos para ganar el set decisivo
    });

    /** Diferencia mínima de puntos para cerrar un set (21-19, 22-20…). */
    const MIN_POINT_DIFF = 2;

    /** Tiempos muertos permitidos por equipo y por set. */
    const MAX_TIMEOUTS_PER_SET = 1;

    /** Cada cuántos puntos totales se cambia de lado (sets normales / tie-break). */
    const SIDE_CHANGE_EVERY = Object.freeze({ normal: 7, tiebreak: 5 });

    /** Medidas reales de la cancha de voley playa, en metros. */
    const COURT_METERS = Object.freeze({ width: 8, length: 16 });

    /**
     * Identificadores de los jugadores de un partido 2 vs 2 (la modalidad por defecto).
     * Para cualquier modalidad: `VP.modality.rosterIds(config)` → A1…An, B1…Bn.
     */
    const PLAYER_IDS = Object.freeze(['A1', 'A2', 'B1', 'B2']);

    /**
     * Modalidades de juego. El id se guarda en cada partido (`config.modality`) y torneo
     * (`tournament.modality`); sin él, el dato es de voley playa 2×2 (como antes).
     *  - teamSize:       jugadores por equipo en la cancha.
     *  - court:          medidas reales en metros. Las dos canchas son 1:2, así que las
     *                    coordenadas en % y la proporción de la cancha en pantalla no cambian.
     *  - attackLine:     metros desde la red de la línea de ataque (0 = no hay).
     *  - rules:          reglas por defecto del formulario (se pueden cambiar en Config).
     *  - sideChange:     'every' → cada `normal` puntos totales (`tiebreak` en el set decisivo);
     *                    'deciding' → sólo en el set decisivo, cuando el que va ganando llega a `at`.
     *  - timeoutsPerSet: tiempos muertos por equipo y set.
     *  - jerseys:        ¿se piden dorsales? En playa los jugadores ya son el 1 y el 2.
     *  - pair:           ¿el equipo es una dupla? Si no, los textos dicen «equipo».
     * 3×3, 4×4 y 5×5 no tienen un reglamento único: arrancan con las reglas de 2×2.
     */
    const BEACH_RULES = Object.freeze({ maxSets: 3, ptsNormal: 21, ptsTiebreak: 15 });
    const BEACH_SIDE_CHANGE = Object.freeze({ mode: 'every', normal: 7, tiebreak: 5 });
    const BEACH_COURT = Object.freeze({ width: 8, length: 16 });
    const beach = (teamSize) =>
        Object.freeze({
            id: `beach-${teamSize}`, surface: 'beach', teamSize, emoji: '🏖️', court: BEACH_COURT, attackLine: 0,
            rules: BEACH_RULES, sideChange: BEACH_SIDE_CHANGE, timeoutsPerSet: 1, jerseys: false, pair: teamSize === 2
        });
    const MODALITIES = Object.freeze({
        'beach-2': beach(2),
        'beach-3': beach(3),
        'beach-4': beach(4),
        'beach-5': beach(5),
        'indoor-6': Object.freeze({
            id: 'indoor-6', surface: 'indoor', teamSize: 6, emoji: '🏟️',
            court: Object.freeze({ width: 9, length: 18 }), attackLine: 3,
            rules: Object.freeze({ maxSets: 5, ptsNormal: 25, ptsTiebreak: 15 }),
            sideChange: Object.freeze({ mode: 'deciding', at: 8 }),
            timeoutsPerSet: 2, jerseys: true, pair: false
        })
    });

    /** Modalidad por defecto (y la de los datos guardados sin `modality`). */
    const DEFAULT_MODALITY = 'beach-2';

    /** Tipos de acción que puede tener un registro de la bitácora. */
    const ACTION = Object.freeze({
        POINT: 'punto',     // Punto ganador del jugador → suma a SU equipo
        ERROR: 'error',     // Error no forzado → suma al RIVAL
        TIMEOUT: 'timeout'  // Tiempo muerto (no suma puntos)
    });

    /**
     * Gestos técnicos. El orden de este array define el orden en el menú de
     * registro, los filtros, el desglose del jugador y los ejes del radar.
     * Para añadir un gesto nuevo basta con agregarlo aquí.
     */
    const SKILLS = Object.freeze([
        { key: 'Ataque', emoji: '🏐', award: 'Mejor Atacante' },
        { key: 'Saque', emoji: '🎯', award: 'Mejor Sacador' },
        { key: 'Bloqueo', emoji: '🧱', award: 'Muro del Bloqueo' },
        { key: 'Antebrazos', emoji: '💪', award: 'Defensor Clave' },
        { key: 'Garrita', emoji: '🤜', award: 'Letal con Garrita' },
        { key: 'Toque', emoji: '🤏', award: 'Mago del Toque' },
        { key: 'Dedos', emoji: '👐', award: 'Armador Fino' }
    ]);

    /**
     * Colores distintos de gesto que define tokens.css (`--color-skill-1…7`): cada gesto usa el de su posición
     * en SKILLS (`skill-chip--cN`); con más gestos que colores se repiten en orden.
     */
    const SKILL_COLOR_COUNT = 7;

    /** Gesto que se asume cuando un registro antiguo no trae `actionDetail`. */
    const DEFAULT_SKILL = 'Ataque';

    /**
     * Escala estándar de calidad de recepción en scouting de voley (0-3).
     * Ordenada de mejor a peor, que es como se muestra en la interfaz.
     */
    const RECEPTION_GRADES = Object.freeze([
        { grade: 3, label: 'Perfecta', hint: 'Pase ideal: permite cualquier ataque' },
        { grade: 2, label: 'Buena', hint: 'Se puede atacar con opciones limitadas' },
        { grade: 1, label: 'Mala', hint: 'Sólo ataque forzado o free ball' },
        { grade: 0, label: 'Error', hint: 'Ace o recepción fallida' }
    ]);

    /** Calidad mínima para considerar una recepción "positiva" (2 y 3). */
    const POSITIVE_RECEPTION_MIN = 2;

    /** Formatos de torneo soportados (el valor se guarda tal cual en localStorage). */
    const TOURNAMENT_FORMAT = Object.freeze({
        ROUND_ROBIN: 'Round Robin',
        KNOCKOUT: 'Eliminacion Directa',
        GROUPS_KNOCKOUT: 'Grupos y Eliminacion',
        KING_OF_COURT: 'Queen & King of the Court'
    });

    /** Etiqueta legible de cada formato (el valor guardado no lleva tildes). */
    const FORMAT_LABEL = Object.freeze({
        [TOURNAMENT_FORMAT.ROUND_ROBIN]: 'Round Robin',
        [TOURNAMENT_FORMAT.KNOCKOUT]: 'Eliminación directa',
        [TOURNAMENT_FORMAT.GROUPS_KNOCKOUT]: 'Grupos + Eliminación directa',
        [TOURNAMENT_FORMAT.KING_OF_COURT]: 'Queen & King of the Court'
    });

    /** Grupos + Eliminación directa: valores por defecto. */
    const GROUPS_DEFAULTS = Object.freeze({ groupSize: 3, advancePerGroup: 2, minTeams: 6, repechage: true });

    /** Estados de un partido dentro de un torneo. */
    const MATCH_STATUS = Object.freeze({
        SCHEDULED: 'programado',
        FINISHED: 'finalizado'
    });

    /** Marcadores de posición en el cuadro de eliminación. */
    const SLOT = Object.freeze({
        TBD: 'TBD', // "Por definir": espera al ganador de un partido previo
        BYE: 'BYE'  // Hueco libre: el rival pasa de ronda automáticamente
    });

    /** Puntos de clasificación en Round Robin (sistema FIVB: 2 por victoria, 1 por derrota). */
    const STANDING_POINTS = Object.freeze({ win: 2, loss: 1 });

    /** Emojis que identifican visualmente a cada dupla (se elige uno por hash del nombre). */
    const TEAM_EMOJIS = Object.freeze(['🏐', '🏖️', '🌴', '☀️', '🏄', '🌊', '🩳', '🕶️', '🍉', '🥥', '🏆', '🥇', '💪', '🔥', '⚡']);

    /** Etiquetas legibles para el género del torneo. */
    const GENDER_LABEL = Object.freeze({ M: 'Masculino', F: 'Femenino', X: 'Mixto' });

    /**
     * Premios de torneo: valores iniciales del formulario.
     *  - feePerPlayer: inscripción por JUGADOR (la dupla paga el doble).
     *  - poolPercent:  % de lo recaudado que va a la bolsa; el resto es administración.
     *  - distribution: % de la bolsa para cada puesto (1.º, 2.º…). Debe sumar 100.
     */
    const PRIZE_DEFAULTS = Object.freeze({ feePerPlayer: 5000, poolPercent: 100, distribution: Object.freeze([100]) });

    /** Repartos de la bolsa listos para elegir. */
    const PRIZE_PRESETS = Object.freeze({
        winner: Object.freeze([100]),
        top2: Object.freeze([70, 30]),
        top3: Object.freeze([60, 30, 10])
    });

    /** Máximo de puestos premiados que se pueden configurar. */
    const MAX_PRIZE_PLACES = 8;

    /**
     * Asistentes de IA para las recomendaciones tácticas (tarjeta de Config).
     *  - param: parámetro de la URL que precarga el prompt (`?q=`), como el botón de
     *    WhatsApp. `null` = el sitio no lo admite: se abre vacío y el usuario pega
     *    el prompt, que siempre se copia al portapapeles.
     * El orden es el del selector; el primero es el predeterminado.
     */
    const AI_ASSISTANTS = Object.freeze([
        Object.freeze({ id: 'gemini', name: 'Gemini', url: 'https://gemini.google.com/app', param: 'q' }),
        Object.freeze({ id: 'claude', name: 'Claude', url: 'https://claude.ai/new', param: 'q' }),
        Object.freeze({ id: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/', param: 'q' }),
        Object.freeze({ id: 'deepseek', name: 'DeepSeek', url: 'https://chat.deepseek.com/', param: null }),
        Object.freeze({ id: 'grok', name: 'Grok', url: 'https://grok.com/', param: 'q' })
    ]);

    /** Por encima de esta longitud la URL se abre sin texto (los servidores rechazan URLs muy largas). */
    const AI_MAX_URL_LENGTH = 8000;

    /**
     * Queen & King of the Court: valores por defecto.
     *  - targetPoints:     puntos para ganar (sólo se puntúa desde el trono).
     *  - timeLimitMinutes: 0 = sin límite de tiempo.
     *  - minTeams:         con menos de 3 duplas no hay cola y el formato no tiene sentido.
     */
    const KOTC_DEFAULTS = Object.freeze({ targetPoints: 15, timeLimitMinutes: 0, minTeams: 3 });

    /** Cómo se llama el trono según la rama del torneo. */
    const THRONE_LABEL = Object.freeze({ F: 'Reina', M: 'Rey', X: 'Trono' });

    /**
     * Fotos subidas por el usuario (jugadores y duplas).
     *  - size:         lado en px del cuadrado final. 256 px se ve nítido en el avatar
     *                  más grande (84 px a 3x) y deja cada foto en ~15-25 KB.
     *  - quality:      calidad JPEG. localStorage ronda los 5 MB, así que se prima el tamaño.
     *  - maxFileBytes: archivos más grandes ni se intentan decodificar (memoria del móvil).
     */
    const PHOTO = Object.freeze({ size: 256, quality: 0.82, maxFileBytes: 25 * 1024 * 1024 });

    /** A partir de cuántos registros se muestra el spinner al recalcular estadísticas. */
    const SPINNER_THRESHOLD = 300;

    VP.constants = Object.freeze({
        STORAGE_KEYS,
        LANGUAGES,
        DEFAULT_LANGUAGE,
        CURRENCY,
        DEFAULT_RULES,
        MIN_POINT_DIFF,
        MAX_TIMEOUTS_PER_SET,
        SIDE_CHANGE_EVERY,
        COURT_METERS,
        PLAYER_IDS,
        MODALITIES,
        DEFAULT_MODALITY,
        ACTION,
        SKILLS,
        DEFAULT_SKILL,
        SKILL_COLOR_COUNT,
        RECEPTION_GRADES,
        POSITIVE_RECEPTION_MIN,
        TOURNAMENT_FORMAT,
        FORMAT_LABEL,
        GROUPS_DEFAULTS,
        MATCH_STATUS,
        SLOT,
        STANDING_POINTS,
        TEAM_EMOJIS,
        GENDER_LABEL,
        PRIZE_DEFAULTS,
        PRIZE_PRESETS,
        MAX_PRIZE_PLACES,
        KOTC_DEFAULTS,
        AI_ASSISTANTS,
        AI_MAX_URL_LENGTH,
        THRONE_LABEL,
        PHOTO,
        SPINNER_THRESHOLD
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.constants;
})(typeof window !== 'undefined' ? window : globalThis);

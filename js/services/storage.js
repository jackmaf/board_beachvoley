/**
 * @file storage.js
 * @description Única puerta de acceso a `localStorage`.
 *
 * Antes, `JSON.parse(localStorage.getItem('voley-tournaments'))` se repetía
 * más de 10 veces por el código. Ahora todo pasa por aquí, lo que aporta:
 *  - Tolerancia a fallos: si el JSON está corrupto o el navegador bloquea el
 *    almacenamiento (modo privado), se devuelve un valor por defecto en vez
 *    de romper la app.
 *  - Un único lugar para cambiar el mecanismo de persistencia en el futuro
 *    (IndexedDB, backend…).
 *  - Copia de seguridad (exportar/importar) de todos los datos.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { STORAGE_KEYS, DEFAULT_MODALITY } = VP.constants;

    /**
     * Versión del formato de copia de seguridad.
     * v2 añade `data.photos`; las copias v1 (sin fotos) se siguen importando.
     */
    const BACKUP_VERSION = 2;

    /**
     * Lee y parsea una clave. Nunca lanza excepciones.
     * @template T
     * @param {string} key
     * @param {T} fallback Valor si la clave no existe o es inválida.
     * @returns {T}
     */
    function read(key, fallback) {
        try {
            const raw = localStorage.getItem(key);
            return raw === null ? fallback : JSON.parse(raw);
        } catch (error) {
            console.warn(`[storage] No se pudo leer "${key}":`, error);
            return fallback;
        }
    }

    /**
     * Serializa y guarda un valor.
     * @returns {boolean} `false` si falló (p. ej. cuota de almacenamiento llena).
     */
    function write(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
            return true;
        } catch (error) {
            console.error(`[storage] No se pudo guardar "${key}":`, error);
            return false;
        }
    }

    function remove(key) {
        try {
            localStorage.removeItem(key);
        } catch (error) {
            console.warn(`[storage] No se pudo borrar "${key}":`, error);
        }
    }

    // ---------------------------------------------------------------------
    // Partido en curso / último partido / historial
    // ---------------------------------------------------------------------

    const getCurrentMatch = () => read(STORAGE_KEYS.CURRENT_MATCH, null);
    const saveCurrentMatch = (match) => write(STORAGE_KEYS.CURRENT_MATCH, match);

    const getLastMatch = () => read(STORAGE_KEYS.LAST_MATCH, null);
    const saveLastMatch = (match) => write(STORAGE_KEYS.LAST_MATCH, match);

    /** @returns {Array} Partidos finalizados, del más antiguo al más reciente. */
    const getHistory = () => {
        const history = read(STORAGE_KEYS.HISTORY, []);
        return Array.isArray(history) ? history : [];
    };

    /** Añade un partido finalizado al historial y lo marca como "último partido". */
    function archiveMatch(match) {
        const history = getHistory();
        history.push(match);
        write(STORAGE_KEYS.HISTORY, history);
        saveLastMatch(match);
    }

    /** Elimina un partido del historial por su posición. */
    function removeFromHistory(index) {
        const history = getHistory();
        history.splice(index, 1);
        write(STORAGE_KEYS.HISTORY, history);
    }

    // ---------------------------------------------------------------------
    // Torneos
    // ---------------------------------------------------------------------

    /** @returns {Array} Todos los torneos guardados. */
    const getTournaments = () => {
        const list = read(STORAGE_KEYS.TOURNAMENTS, []);
        return Array.isArray(list) ? list : [];
    };

    const saveTournaments = (list) => write(STORAGE_KEYS.TOURNAMENTS, list);

    const getTournament = (id) => getTournaments().find((t) => t.id === id) || null;

    function addTournament(tournament) {
        const list = getTournaments();
        list.push(tournament);
        saveTournaments(list);
    }

    /**
     * Lee un torneo, lo modifica con `mutator` y lo guarda.
     * Patrón "leer → modificar → guardar" en un solo paso para no olvidar persistir.
     *
     * @template R
     * @param {string} id
     * @param {(tournament:Object) => R} mutator Recibe el torneo y lo modifica in situ.
     * @returns {{tournament:Object, result:R} | null} `null` si no existe.
     */
    function updateTournament(id, mutator) {
        const list = getTournaments();
        const tournament = list.find((t) => t.id === id);
        if (!tournament) return null;
        const result = mutator(tournament);
        saveTournaments(list);
        return { tournament, result };
    }

    function deleteTournament(id) {
        saveTournaments(getTournaments().filter((t) => t.id !== id));
    }

    // ---------------------------------------------------------------------
    // Fotos de jugadores y duplas
    // ---------------------------------------------------------------------

    /*
     * Van en una clave PROPIA (y no dentro de cada partido o torneo) por dos motivos:
     *  - Un jugador juega muchos partidos: guardar su foto en cada uno la
     *    duplicaría en el historial y agotaría enseguida los ~5 MB de localStorage.
     *  - Si la cuota se llena, falla sólo la foto, nunca el guardado del partido.
     */

    /** @returns {{players:Object<string,string>, teams:Object<string,string>}} nombre normalizado → data URL. */
    function getPhotos() {
        const photos = read(STORAGE_KEYS.PHOTOS, null);
        const isMap = (value) => value && typeof value === 'object' && !Array.isArray(value);
        return {
            players: isMap(photos?.players) ? photos.players : {},
            teams: isMap(photos?.teams) ? photos.teams : {}
        };
    }

    /** @returns {boolean} `false` si no cupo (cuota de almacenamiento llena). */
    const savePhotos = (photos) => write(STORAGE_KEYS.PHOTOS, photos);

    // ---------------------------------------------------------------------
    // Pizarra táctica
    // ---------------------------------------------------------------------

    /*
     * Cada modalidad tiene su pizarra (la cancha y las fichas cambian):
     * `{ byModality: { 'beach-2': {strokes, tokens}, 'indoor-6': … } }`.
     * Lo guardado antes (`{ strokes, tokens }` sin más) es la pizarra de playa 2×2.
     */

    /** Todas las pizarras guardadas, por modalidad. */
    function getBoards() {
        const raw = read(STORAGE_KEYS.BOARD, null);
        if (!raw || typeof raw !== 'object') return {};
        if (raw.byModality && typeof raw.byModality === 'object') return { ...raw.byModality };
        if (Array.isArray(raw.strokes) || Array.isArray(raw.tokens)) return { [DEFAULT_MODALITY]: raw };
        return {};
    }

    /**
     * @param {string} [modalityId] Sin él, la de playa 2×2.
     * @returns {*} Lo guardado tal cual (lo valida `VP.board.sanitizeBoard`) o `null`.
     */
    const getBoard = (modalityId = DEFAULT_MODALITY) => getBoards()[modalityId] || null;

    /**
     * @param {Object} board
     * @param {string} [modalityId] Sin él, la de playa 2×2.
     * @returns {boolean} `false` si no cupo.
     */
    const saveBoard = (board, modalityId = DEFAULT_MODALITY) =>
        write(STORAGE_KEYS.BOARD, { byModality: { ...getBoards(), [modalityId]: board } });

    /** Lo guardado de la pizarra tal cual (copia de seguridad). */
    const getBoardRaw = () => read(STORAGE_KEYS.BOARD, null);

    /*
     * Jugadas propias de la Pizarra (las crea el entrenador paso a paso), por modalidad:
     * `{ byModality: { 'beach-2': [jugada…], … } }`. Las valida `VP.customPlays.sanitizeList`.
     */

    function getAllCustomPlays() {
        const raw = read(STORAGE_KEYS.PLAYS, null);
        return raw && raw.byModality && typeof raw.byModality === 'object' ? { ...raw.byModality } : {};
    }

    /** @returns {Array} Lo guardado de esa modalidad, tal cual (puede venir dañado). */
    const getCustomPlays = (modalityId = DEFAULT_MODALITY) => {
        const list = getAllCustomPlays()[modalityId];
        return Array.isArray(list) ? list : [];
    };

    /** @returns {boolean} `false` si no cupo. */
    const saveCustomPlays = (list, modalityId = DEFAULT_MODALITY) =>
        write(STORAGE_KEYS.PLAYS, { byModality: { ...getAllCustomPlays(), [modalityId]: list } });

    /** Tamaño de botones y fichas de la pizarra (texto plano; lo valida `VP.board.normalizeSize`). */
    function getBoardSize() {
        try {
            return localStorage.getItem(STORAGE_KEYS.BOARD_SIZE);
        } catch {
            return null;
        }
    }

    function saveBoardSize(size) {
        try {
            localStorage.setItem(STORAGE_KEYS.BOARD_SIZE, size);
        } catch (error) {
            console.warn('[storage] No se pudo guardar el tamaño de la pizarra:', error);
        }
    }

    // ---------------------------------------------------------------------
    // Preferencias
    // ---------------------------------------------------------------------

    /*
     * El tema se guarda como texto plano (no JSON) para mantener
     * compatibilidad con las versiones anteriores de la app.
     */
    function getTheme() {
        try {
            return localStorage.getItem(STORAGE_KEYS.THEME) || 'classic';
        } catch {
            return 'classic';
        }
    }

    function saveTheme(theme) {
        try {
            localStorage.setItem(STORAGE_KEYS.THEME, theme);
        } catch (error) {
            console.warn('[storage] No se pudo guardar el tema:', error);
        }
    }

    /** Modalidad activa (id de MODALITIES, texto plano). `null` si nunca se eligió. */
    function getModality() {
        try {
            return localStorage.getItem(STORAGE_KEYS.MODALITY);
        } catch {
            return null;
        }
    }

    function saveModality(id) {
        try {
            localStorage.setItem(STORAGE_KEYS.MODALITY, id);
        } catch (error) {
            console.warn('[storage] No se pudo guardar la modalidad:', error);
        }
    }

    /** Idioma elegido ('es' | 'en'), también como texto plano. `null` si nunca se eligió. */
    function getLanguage() {
        try {
            return localStorage.getItem(STORAGE_KEYS.LANGUAGE);
        } catch {
            return null;
        }
    }

    function saveLanguage(language) {
        try {
            localStorage.setItem(STORAGE_KEYS.LANGUAGE, language);
        } catch (error) {
            console.warn('[storage] No se pudo guardar el idioma:', error);
        }
    }

    /** Asistente de IA elegido en Config (id de AI_ASSISTANTS, texto plano). `null` si nunca se eligió. */
    function getAiAssistant() {
        try {
            return localStorage.getItem(STORAGE_KEYS.AI_ASSISTANT);
        } catch {
            return null;
        }
    }

    function saveAiAssistant(id) {
        try {
            localStorage.setItem(STORAGE_KEYS.AI_ASSISTANT, id);
        } catch (error) {
            console.warn('[storage] No se pudo guardar el asistente de IA:', error);
        }
    }

    /** Tipo de análisis de IA: 'quick' (respuesta corta) o 'full' (informe completo, por defecto). */
    function getAiDepth() {
        try {
            return localStorage.getItem(STORAGE_KEYS.AI_DEPTH) === 'quick' ? 'quick' : 'full';
        } catch {
            return 'full';
        }
    }

    function saveAiDepth(depth) {
        try {
            localStorage.setItem(STORAGE_KEYS.AI_DEPTH, depth);
        } catch (error) {
            console.warn('[storage] No se pudo guardar el tipo de análisis:', error);
        }
    }

    // ---------------------------------------------------------------------
    // Borrado total y copia de seguridad
    // ---------------------------------------------------------------------

    /**
     * Borra TODOS los datos de juego (partidos, historial, torneos, fotos, pizarra y jugadas propias).
     * El tema visual y el idioma se conservan porque son preferencias, no datos.
     */
    function clearAllData() {
        [
            STORAGE_KEYS.CURRENT_MATCH,
            STORAGE_KEYS.LAST_MATCH,
            STORAGE_KEYS.HISTORY,
            STORAGE_KEYS.TOURNAMENTS,
            STORAGE_KEYS.PHOTOS,
            STORAGE_KEYS.BOARD,
            STORAGE_KEYS.PLAYS
        ].forEach(remove);
    }

    /** Objeto serializable con todos los datos de la app. */
    function exportBackup() {
        return {
            app: 'voley-playa-scout',
            version: BACKUP_VERSION,
            exportedAt: new Date().toISOString(),
            data: {
                currentMatch: getCurrentMatch(),
                lastMatch: getLastMatch(),
                history: getHistory(),
                tournaments: getTournaments(),
                photos: getPhotos(),
                board: getBoardRaw(),
                plays: read(STORAGE_KEYS.PLAYS, null)
            }
        };
    }

    /**
     * Restaura una copia de seguridad (reemplaza los datos actuales).
     * @returns {{ok:true, warning?:string, warningCode?:string} | {ok:false, error:string, code:string}}
     */
    function importBackup(backup) {
        if (!backup || backup.app !== 'voley-playa-scout' || !backup.data) {
            return { ok: false, code: 'notBackup', error: 'El archivo no es una copia de seguridad de Voley Playa Scout.' };
        }
        const { currentMatch, lastMatch, history, tournaments, photos, board, plays } = backup.data;
        if (!Array.isArray(history) || !Array.isArray(tournaments)) {
            return { ok: false, code: 'backupDamaged', error: 'La copia de seguridad está incompleta o dañada.' };
        }
        clearAllData();
        if (currentMatch) saveCurrentMatch(currentMatch);
        if (lastMatch) saveLastMatch(lastMatch);
        write(STORAGE_KEYS.HISTORY, history);
        saveTournaments(tournaments);
        if (board) write(STORAGE_KEYS.BOARD, board); // copias anteriores a la pizarra no la traen (getBoards entiende los dos formatos)
        if (plays) write(STORAGE_KEYS.PLAYS, plays); // ni las jugadas propias
        // Las fotos van al final: si no caben, al menos los partidos ya están restaurados
        if (photos && !savePhotos(photos)) {
            return { ok: true, warningCode: 'photosNotSaved', warning: 'Los datos se importaron, pero las fotos no cupieron en el almacenamiento.' };
        }
        return { ok: true };
    }

    // ---------------------------------------------------------------------
    // Partido en curso en un archivo (para cambiar de modalidad y retomarlo después)
    // ---------------------------------------------------------------------

    /** Versión del formato del archivo de partido. */
    const MATCH_FILE_VERSION = 1;

    /** Objeto serializable con el partido en curso, o `null` si no hay. */
    function exportCurrentMatch() {
        const match = getCurrentMatch();
        if (!match?.config) return null;
        return { app: 'voley-playa-scout', kind: 'match', version: MATCH_FILE_VERSION, exportedAt: new Date().toISOString(), match };
    }

    /** ¿El JSON leído es un archivo de partido (y no una copia de seguridad)? */
    const isMatchFile = (file) => Boolean(file) && file.app === 'voley-playa-scout' && file.kind === 'match';

    /**
     * Valida un archivo de partido y lo deja como partido en curso. No pisa uno
     * que ya esté en curso: primero hay que terminarlo o guardarlo.
     * @returns {{ok:true, match:Object} | {ok:false, code:string, error:string}}
     */
    function importMatchFile(file) {
        const match = file?.match;
        const valid = isMatchFile(file) && match?.config && Array.isArray(match.sets) && match.sets.length && Array.isArray(match.points);
        if (!valid) return { ok: false, code: 'notMatchFile', error: 'El archivo no es un partido guardado de Voley Scout.' };
        if (getCurrentMatch()?.config) return { ok: false, code: 'matchInProgress', error: 'Ya hay un partido en curso: termínalo o guárdalo antes de cargar otro.' };
        saveCurrentMatch(match);
        return { ok: true, match };
    }

    VP.storage = Object.freeze({
        exportCurrentMatch,
        isMatchFile,
        importMatchFile,
        getCurrentMatch,
        saveCurrentMatch,
        getLastMatch,
        getHistory,
        archiveMatch,
        removeFromHistory,
        getTournaments,
        getTournament,
        addTournament,
        updateTournament,
        deleteTournament,
        getPhotos,
        savePhotos,
        getBoard,
        saveBoard,
        getModality,
        saveModality,
        getCustomPlays,
        saveCustomPlays,
        getBoardSize,
        saveBoardSize,
        getTheme,
        saveTheme,
        getLanguage,
        saveLanguage,
        getAiAssistant,
        saveAiAssistant,
        getAiDepth,
        saveAiDepth,
        clearAllData,
        exportBackup,
        importBackup
    });
})(typeof window !== 'undefined' ? window : globalThis);

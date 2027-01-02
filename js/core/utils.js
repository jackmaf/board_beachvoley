/**
 * @file utils.js
 * @description Funciones auxiliares puras (sin DOM ni estado) reutilizadas en
 * toda la aplicación: escapado de HTML, formato de tiempo, conversión de
 * coordenadas, generación de IDs, avatares, CSV…
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { COURT_METERS, TEAM_EMOJIS, CURRENCY } = VP.constants;

    /**
     * Escapa caracteres especiales de HTML.
     *
     * IMPORTANTE: todo texto que escriba el usuario (nombres de equipos,
     * jugadores, torneos) DEBE pasar por aquí antes de insertarse con
     * `innerHTML`. Evita inyección de HTML/JS (XSS) y que un apóstrofe
     * en "D'Angelo" rompa el marcado.
     *
     * @param {unknown} value Valor a mostrar.
     * @returns {string} Texto seguro para interpolar en HTML.
     */
    function escapeHtml(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    /**
     * Convierte segundos en formato reloj `mm:ss` (o `h:mm:ss` si supera una hora).
     * @param {number} totalSeconds
     * @returns {string}
     */
    function formatDuration(totalSeconds) {
        const safe = Math.max(0, Math.floor(totalSeconds || 0));
        const hours = Math.floor(safe / 3600);
        const minutes = Math.floor((safe % 3600) / 60);
        const seconds = safe % 60;
        const mm = String(minutes).padStart(2, '0');
        const ss = String(seconds).padStart(2, '0');
        return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
    }

    /**
     * Minuto "humano" (empieza en 1) en el que ocurrió una acción.
     * @param {number} matchSecond Segundo del cronómetro oficial.
     */
    function toMatchMinute(matchSecond) {
        return Math.floor((matchSecond || 0) / 60) + 1;
    }

    /**
     * Convierte coordenadas en % de la cancha a metros reales.
     * La cancha de playa mide 8 m de ancho (eje X) y 16 m de largo (eje Y); la de piso, 9 × 18.
     * @param {{x:number, y:number}} coords Porcentajes (pueden salir de 0-100 si el balón cayó fuera).
     * @param {{width:number, length:number}} [court] Medidas de la cancha (`VP.modality.courtMeters`).
     * @returns {{x:number, y:number}} Metros.
     */
    function percentToMeters(coords, court = COURT_METERS) {
        return {
            x: (coords.x / 100) * court.width,
            y: (coords.y / 100) * court.length
        };
    }

    /**
     * Punto de la cancha visto desde el otro lado (giro de 180°): lo que para A es su
     * izquierda sigue siéndolo. Sirve para la cancha girada de Scout y Swipe (los datos se
     * guardan siempre con A arriba) y para llevar al campo A las jugadas de un equipo que era B.
     * @param {{x:number, y:number}} point En % de la cancha (puede salir de 0-100).
     * @returns {{x:number, y:number}}
     */
    function mirrorPoint(point) {
        return { x: Math.round((100 - point.x) * 100) / 100, y: Math.round((100 - point.y) * 100) / 100 };
    }

    /**
     * Hash numérico determinista de un texto (algoritmo djb2 simplificado).
     * Sirve para que el mismo nombre obtenga siempre el mismo emoji.
     * @param {string} text
     * @returns {number} Entero positivo.
     */
    function hashString(text) {
        let hash = 0;
        for (let i = 0; i < text.length; i++) {
            hash = text.charCodeAt(i) + ((hash << 5) - hash);
            hash |= 0; // Fuerza entero de 32 bits para evitar desbordes
        }
        return Math.abs(hash);
    }

    /** Emoji identificativo y estable para una dupla. */
    function pickTeamEmoji(teamName) {
        return TEAM_EMOJIS[hashString(String(teamName)) % TEAM_EMOJIS.length];
    }

    /**
     * Genera un identificador único y legible.
     * Combina timestamp + aleatorio para no colisionar si se crean varios en el mismo milisegundo.
     * @param {string} [prefix]
     */
    function createId(prefix = 'id') {
        const random = Math.random().toString(36).slice(2, 8);
        return `${prefix}_${Date.now()}_${random}`;
    }

    /**
     * URL del avatar de un jugador (servicio DiceBear, SVG generado a partir del nombre).
     * Heurística original del proyecto: los nombres terminados en "a" usan la
     * colección "lorelei" y el resto "adventurer". Es solo estética.
     * @param {string} name
     */
    function getAvatarUrl(name) {
        if (!name) return '';
        const firstName = String(name).trim().split(' ')[0].toLowerCase();
        const seed = encodeURIComponent(name);
        return firstName.endsWith('a')
            ? `https://api.dicebear.com/7.x/lorelei/svg?seed=${seed}&backgroundColor=ffdfbf`
            : `https://api.dicebear.com/7.x/adventurer/svg?seed=${seed}&backgroundColor=b6e3f4`;
    }

    /** URL del logo abstracto (formas geométricas) de un equipo. */
    function getTeamLogoUrl(teamName) {
        if (!teamName) return '';
        return `https://api.dicebear.com/7.x/shapes/svg?seed=${encodeURIComponent(teamName)}&backgroundColor=ffffff`;
    }

    /**
     * Clave con la que se guarda la foto de un jugador o una dupla.
     * Ignora mayúsculas y espacios sobrantes para que «Juan  Pérez» y
     * «juan pérez» compartan foto. Las tildes SÍ cuentan (son nombres distintos).
     * @param {string} name
     * @returns {string} '' si el nombre está vacío.
     */
    function nameKey(name) {
        return String(name ?? '').trim().replace(/\s+/g, ' ').toLocaleLowerCase('es');
    }

    /**
     * Recorte cuadrado centrado de una imagen (para avatares redondos sin deformar).
     * @param {number} width  Ancho original.
     * @param {number} height Alto original.
     * @param {number} maxSide Lado máximo del resultado.
     * @returns {{sx:number, sy:number, side:number, output:number}}
     *   Origen y lado del recorte en la imagen original, y lado final (nunca amplía).
     */
    function getSquareCrop(width, height, maxSide) {
        const side = Math.min(width, height);
        return {
            sx: Math.round((width - side) / 2),
            sy: Math.round((height - side) / 2),
            side,
            output: Math.max(1, Math.min(side, maxSide))
        };
    }

    /**
     * Escapa una celda para CSV (RFC 4180): si contiene comas, comillas o
     * saltos de línea se envuelve en comillas dobles y se duplican las internas.
     */
    function toCsvCell(value) {
        const text = String(value ?? '');
        return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }

    /** Convierte una lista de filas (arrays) en texto CSV. */
    function toCsv(rows) {
        return rows.map((row) => row.map(toCsvCell).join(',')).join('\n');
    }

    /** Convierte un texto en un nombre de archivo seguro ("Juan Pérez" → "Juan_Perez"). */
    function slugify(text) {
        return String(text || 'archivo')
            .normalize('NFD').replace(/[̀-ͯ]/g, '') // Quita tildes
            .replace(/[^\w-]+/g, '_')
            .replace(/_+/g, '_')
            .replace(/^_|_$/g, '');
    }

    /**
     * Cuándo empezó un partido (epoch ms). `matchStartTime` se fija con el primer punto;
     * en datos antiguos sin él se usa el primer punto con hora y, si no, el final.
     * @param {Object} match Partido en curso o del historial.
     * @returns {number|null}
     */
    function getMatchStartedAt(match) {
        if (!match) return null;
        if (match.matchStartTime) return match.matchStartTime;
        const first = (match.points || []).find((p) => p && p.timestamp);
        return first ? first.timestamp : match.finishedAt || null;
    }

    /**
     * Fecha y hora local para un nombre de archivo, sin caracteres que algunos
     * sistemas no admiten (":" en Windows): 2026-12-10_18h05.
     * @param {number} epoch
     * @returns {string} '' si no hay fecha válida.
     */
    function fileTimestamp(epoch) {
        if (!epoch) return '';
        const date = new Date(epoch);
        if (Number.isNaN(date.getTime())) return '';
        const pad = (n) => String(n).padStart(2, '0');
        return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}h${pad(date.getMinutes())}`;
    }

    /**
     * Retrasa la ejecución de `fn` hasta que pasen `wait` ms sin nuevas llamadas.
     * Útil para inputs que recalculan estadísticas en cada tecla.
     */
    function debounce(fn, wait = 250) {
        let timer = null;
        return function debounced(...args) {
            clearTimeout(timer);
            timer = setTimeout(() => fn.apply(this, args), wait);
        };
    }

    /** Copia profunda de datos serializables (los que guardamos en localStorage). */
    function deepClone(data) {
        return JSON.parse(JSON.stringify(data));
    }

    /** Convierte a entero con valor por defecto si no es un número válido. */
    function toInt(value, fallback) {
        const parsed = parseInt(value, 10);
        return Number.isFinite(parsed) ? parsed : fallback;
    }

    /**
     * Formatea un monto en pesos colombianos.
     * Sin redondeos: los montos enteros salen sin decimales ("$ 10.000") y,
     * si hay centavos (p. ej. la mitad de un premio impar), se muestran.
     * @param {number} amount
     * @param {string} [locale='es-CO'] 'es-CO' → "$ 10.000" · 'en-US' → "$10,000"
     * @returns {string}
     */
    function formatMoney(amount, locale = 'es-CO') {
        return new Intl.NumberFormat(locale, {
            style: 'currency',
            currency: CURRENCY,
            currencyDisplay: 'narrowSymbol',
            minimumFractionDigits: 0,
            maximumFractionDigits: 2
        }).format(Number(amount) || 0);
    }

    VP.utils = Object.freeze({
        escapeHtml,
        formatDuration,
        toMatchMinute,
        percentToMeters,
        mirrorPoint,
        hashString,
        pickTeamEmoji,
        createId,
        getAvatarUrl,
        getTeamLogoUrl,
        nameKey,
        getSquareCrop,
        toCsvCell,
        toCsv,
        slugify,
        getMatchStartedAt,
        fileTimestamp,
        debounce,
        deepClone,
        toInt,
        formatMoney
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.utils;
})(typeof window !== 'undefined' ? window : globalThis);

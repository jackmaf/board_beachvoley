/**
 * @file random-names.js
 * @description Nombres aleatorios para jugadores y duplas (botón 🎲 de Config).
 *
 * Sirven para empezar un partido de prueba o de entrenamiento sin escribir
 * nombres. Reglas:
 *  - Jugador: nombre + apellido. Si el compañero ya tiene un nombre de la lista,
 *    se elige del mismo género (en voley playa las duplas suelen serlo).
 *  - Dupla: «Tiburones Dorados» en español / «Golden Sharks» en inglés
 *    (sustantivo plural + adjetivo concordado, sin género gramatical que romper).
 *  - Nunca repite un nombre que ya esté en el formulario (`exclude`).
 *
 * Funciones puras: el azar se inyecta (`rng`) para poder probarlas con Node.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});

    const FEMALE = Object.freeze([
        'Ana', 'Lucía', 'Valentina', 'Camila', 'Sofía', 'Isabela', 'Mariana', 'Daniela', 'Gabriela', 'Paula',
        'Laura', 'Carolina', 'Natalia', 'Juliana', 'Andrea', 'Sara', 'Elena', 'Martina', 'Renata', 'Victoria'
    ]);

    const MALE = Object.freeze([
        'Juan', 'Mateo', 'Santiago', 'Sebastián', 'Nicolás', 'Diego', 'Andrés', 'Felipe', 'Tomás', 'Samuel',
        'Gabriel', 'Lucas', 'Martín', 'Pablo', 'Carlos', 'Daniel', 'Emilio', 'Joaquín', 'Rafael', 'Simón'
    ]);

    const SURNAMES = Object.freeze([
        'García', 'Rodríguez', 'Martínez', 'López', 'Gómez', 'Herrera', 'Castro', 'Rojas', 'Vargas', 'Morales',
        'Ortiz', 'Silva', 'Torres', 'Ramírez', 'Mendoza', 'Ríos', 'Navarro', 'Cruz', 'Reyes', 'Suárez'
    ]);

    /** Palabras de nombres de dupla por idioma: [sustantivo, adjetivo] concordados en plural. */
    const TEAM_WORDS = Object.freeze({
        es: {
            nouns: ['Tiburones', 'Halcones', 'Delfines', 'Cóndores', 'Tigres', 'Jaguares', 'Pelícanos', 'Lobos', 'Rayos', 'Truenos'],
            adjectives: ['Dorados', 'Veloces', 'Salvajes', 'Invencibles', 'del Caribe', 'de Arena', 'del Sol', 'Imparables', 'Valientes', 'de Fuego']
        },
        en: {
            nouns: ['Sharks', 'Hawks', 'Dolphins', 'Condors', 'Tigers', 'Jaguars', 'Pelicans', 'Wolves', 'Bolts', 'Thunder'],
            adjectives: ['Golden', 'Swift', 'Wild', 'Unbeatable', 'Caribbean', 'Sandy', 'Sunny', 'Unstoppable', 'Brave', 'Fiery']
        }
    });

    /** Intentos antes de rendirse y añadir un número (sólo pasa con casi todo excluido). */
    const MAX_TRIES = 50;

    const pick = (list, rng) => list[Math.min(list.length - 1, Math.floor(rng() * list.length))];

    const normalize = (name) => String(name || '').trim().toLowerCase();

    /**
     * Género del nombre de un jugador según su primera palabra, si está en la lista.
     * @param {string} name
     * @returns {'F'|'M'|null}
     */
    function genderOf(name) {
        const first = normalize(name).split(/\s+/)[0];
        if (!first) return null;
        if (FEMALE.some((n) => n.toLowerCase() === first)) return 'F';
        if (MALE.some((n) => n.toLowerCase() === first)) return 'M';
        return null;
    }

    /** Repite `make` hasta obtener un nombre fuera de `exclude`. */
    function unique(make, exclude) {
        const taken = new Set((exclude || []).map(normalize));
        for (let i = 0; i < MAX_TRIES; i++) {
            const name = make();
            if (!taken.has(normalize(name))) return name;
        }
        let n = 2;
        const base = make();
        while (taken.has(normalize(`${base} ${n}`))) n++;
        return `${base} ${n}`;
    }

    /**
     * Nombre y apellido al azar.
     * @param {Object} [options]
     * @param {() => number} [options.rng=Math.random] Generador en [0, 1).
     * @param {'F'|'M'|string} [options.gender] Género preferido (p. ej. rama del torneo).
     * @param {string} [options.partner] Nombre del compañero (para elegir el mismo género).
     * @param {string[]} [options.teammates] Nombres de los compañeros de equipo (3×3…6×6): se
     *        usa el género del primero que se reconozca. `gender` tiene prioridad, luego `partner`.
     * @param {string[]} [options.exclude] Nombres ya usados en el formulario.
     * @returns {string}
     */
    function randomPlayerName({ rng = Math.random, gender, partner, teammates = [], exclude } = {}) {
        const forced = gender === 'F' || gender === 'M' ? gender : null;
        const known = [partner, ...teammates].map(genderOf).find(Boolean);
        const resolved = forced || known || (rng() < 0.5 ? 'F' : 'M');
        const names = resolved === 'F' ? FEMALE : MALE;
        return unique(() => `${pick(names, rng)} ${pick(SURNAMES, rng)}`, exclude);
    }

    /**
     * Nombre de dupla al azar en el idioma pedido (español si no se conoce).
     * @param {Object} [options]
     * @param {() => number} [options.rng=Math.random]
     * @param {string} [options.lang='es']
     * @param {string[]} [options.exclude]
     * @returns {string}
     */
    function randomTeamName({ rng = Math.random, lang = 'es', exclude } = {}) {
        const words = TEAM_WORDS[lang] || TEAM_WORDS.es;
        return unique(() => {
            const noun = pick(words.nouns, rng);
            const adjective = pick(words.adjectives, rng);
            return lang === 'en' ? `${adjective} ${noun}` : `${noun} ${adjective}`;
        }, exclude);
    }

    VP.randomNames = Object.freeze({ randomPlayerName, randomTeamName, genderOf });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.randomNames;
})(typeof window !== 'undefined' ? window : globalThis);

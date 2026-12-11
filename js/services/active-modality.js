/**
 * @file active-modality.js
 * @description Modalidad activa de la app (selector de la cabecera): playa 2×2…5×5 o piso 6×6.
 *
 * Funciona como un «espacio de trabajo»: los partidos y torneos nuevos se crean en
 * ella, y Torneos y Estadísticas sólo muestran los de esa modalidad. Se guarda en
 * `voley-modality` y pone `data-modality` en el `<body>` (por si el CSS lo necesita).
 *
 * Con un partido en curso no se puede cambiar (lo impide la cabecera): el partido
 * es de una modalidad y Scout, Swipe y Stats no deben mezclar dos.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { DEFAULT_MODALITY } = VP.constants;
    const modality = VP.modality;

    let current = DEFAULT_MODALITY;
    const listeners = new Set();

    /** Lee la modalidad guardada (desconocida o sin valor → playa 2×2). */
    function init() {
        const saved = VP.storage.getModality();
        current = modality.isValid(saved) ? saved : DEFAULT_MODALITY;
        applyToBody();
    }

    function applyToBody() {
        if (root.document?.body) root.document.body.dataset.modality = current;
    }

    /** @returns {string} Id de la modalidad activa. */
    const getId = () => current;

    /** @returns {Object} La modalidad activa (entrada de `constants.MODALITIES`). */
    const get = () => modality.get(current);

    /** ¿El dato (partido, torneo, partido del historial) es de la modalidad activa? */
    const includes = (source) => modality.idOf(source) === current;

    /**
     * Cambia la modalidad activa, la guarda y avisa a las vistas.
     * @param {string} id
     * @returns {boolean} `false` si el id no es válido o ya era la activa.
     */
    function set(id) {
        if (!modality.isValid(id) || id === current) return false;
        current = id;
        VP.storage.saveModality(id);
        applyToBody();
        listeners.forEach((listener) => listener(id));
        return true;
    }

    /**
     * Suscribe una función al cambio de modalidad.
     * @param {(id:string) => void} listener
     * @returns {() => void} Cancela la suscripción.
     */
    function onChange(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
    }

    VP.activeModality = Object.freeze({ init, getId, get, includes, set, onChange });
})(window);

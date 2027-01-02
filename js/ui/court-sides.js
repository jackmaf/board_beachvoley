/**
 * @file court-sides.js
 * @description Dónde juega cada equipo en una cancha (`.court`): nombres detrás de cada fondo y giro.
 *
 * Cada campo lleva por CSS un borde y un tinte del color de su equipo (`court__half--a/b`).
 * Aquí se ponen los nombres en las etiquetas `[data-court-team="A|B"]` (`court__team`) y se
 * gira la cancha (⇅, `court--flipped`): B arriba y A abajo, como se ve la cancha real tras un
 * cambio de lado. Girar es sólo cómo se ve: los datos se guardan siempre con A arriba, así
 * que lo que se toca en pantalla pasa por `view()` antes de guardarse, y al revés.
 *
 * El giro es de 180° con CSS: todo lo que va dentro de la cancha (campos, marcadores,
 * flechas, puntos) gira con ella sin cambiar cómo se dibuja. Sólo los textos necesitan
 * enderezarse (`court__team--upright`, `heat-dot--upright`, `trajectory.setFlipped`).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});

    /**
     * Pinta los nombres y el giro de una cancha.
     * @param {HTMLElement} court `.court`.
     * @param {Object} [options]
     * @param {boolean} [options.flipped] ¿Se ve girada (B arriba)?
     * @param {string} [options.nameA] Nombre del equipo A (sin nombre, su etiqueta se oculta).
     * @param {string} [options.nameB]
     */
    function apply(court, { flipped = false, nameA = '', nameB = '' } = {}) {
        if (!court) return;
        court.classList.toggle('court--flipped', flipped);
        court.querySelectorAll('[data-court-team]').forEach((label) => {
            const name = label.dataset.courtTeam === 'B' ? nameB : nameA;
            label.textContent = name || '';
            label.hidden = !name;
            label.classList.toggle('court__team--upright', flipped);
        });
    }

    /**
     * Punto en % de la pantalla → % de la cancha (o al revés: girar dos veces es no girar).
     * @param {{x:number, y:number}|null} point
     * @param {boolean} flipped
     * @returns {{x:number, y:number}|null}
     */
    const view = (point, flipped) => (flipped && point ? VP.utils.mirrorPoint(point) : point);

    VP.courtSides = Object.freeze({ apply, view });
})(window);

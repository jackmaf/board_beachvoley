/**
 * @file court-focus.js
 * @description Modo «cancha grande» de Scout y Swipe.
 *
 * Con un botón ⛶, la zona de la cancha (`.court-area`, con su menú u hoja de
 * confirmación dentro) pasa a ser una capa fija que ocupa toda la pantalla,
 * encima de la cabecera y de la barra inferior. La cancha toma el mayor tamaño
 * que cabe con su proporción 1:2, así es más fácil acertar dónde cayó el balón.
 * Arriba queda una barra pequeña con los dos marcadores (y quién saca), Deshacer,
 * 🎤 Dictar, ⇅ Girar la cancha y Salir. Los carriles de scroll se ocultan: en esa capa no hay nada que desplazar.
 *
 * Donde existe, también pide la pantalla completa del navegador para ocultar sus
 * barras (en iPhone no hay API: basta la capa fija). Se sale con ✕, con Esc (si no
 * hay un menú abierto encima) o al salir de la pantalla completa del navegador.
 *
 * Como el CSS usa una sola clase por selector, cada pieza recibe su modificador:
 * `court-area--focus`, `court-stage--fill`, `court-zone--fill` y `court--fill`. Lo que
 * deba cambiar dentro (hoja, menú) lleva el suyo en `data-focus-mod` y lo oculto, `data-focus-hide`.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});

    /**
     * Prepara el modo «cancha grande» de una vista.
     * @param {Object} options
     * @param {HTMLElement} options.area   `.court-area` de la vista.
     * @param {HTMLElement} options.zone   Zona de toque o gesto (`.court-zone`).
     * @param {HTMLElement} options.court  `.court`.
     * @param {HTMLButtonElement} options.toggle Botón ⛶ que activa el modo.
     * @param {() => void} options.onUndo  Qué hace «Deshacer» en la barra.
     * @param {() => void} [options.onVoice] Si se da, la barra muestra 🎤 (dictar).
     * @param {() => void} [options.onFlip] Si se da, la barra muestra ⇅ (girar la cancha).
     * @returns {{ isActive: () => boolean, setActive: (active: boolean) => void,
     *   update: (score: {nameA:string, nameB:string, scoreA:number, scoreB:number, serving:'A'|'B'|null, canUndo:boolean, flipped?:boolean}) => void }}
     */
    function create({ area, zone, court, toggle, onUndo, onVoice, onFlip }) {
        const bar = document.getElementById('tpl-focus-bar').content.firstElementChild.cloneNode(true);
        VP.language.translate(bar);
        area.prepend(bar);
        const part = (name) => bar.querySelector(`[data-focus="${name}"]`);
        const stage = area.querySelector('.court-stage');
        // .court--fit (Swipe) limita el ancho con el alto de pantalla: en este modo estorba
        const hadFit = court.classList.contains('court--fit');

        const isActive = () => area.classList.contains('court-area--focus');

        function setActive(active) {
            if (active === isActive()) return;
            area.classList.toggle('court-area--focus', active);
            stage.classList.toggle('court-stage--fill', active);
            zone.classList.toggle('court-zone--fill', active);
            court.classList.toggle('court--fill', active);
            if (hadFit) court.classList.toggle('court--fit', !active);
            bar.hidden = !active;
            area.querySelectorAll('.scroll-rail, [data-focus-hide]').forEach((node) => (node.hidden = active));
            // Piezas que aprovechan el espacio extra (p. ej. gestos en varias filas): su modificador en data-focus-mod
            area.querySelectorAll('[data-focus-mod]').forEach((node) => node.classList.toggle(node.dataset.focusMod, active));
            toggle.setAttribute('aria-pressed', String(active));

            if (active) {
                area.requestFullscreen?.().catch(() => {}); // Sin soporte (iPhone) basta la capa fija
            } else if (document.fullscreenElement === area) {
                document.exitFullscreen().catch(() => {});
            }
        }

        toggle.addEventListener('click', () => setActive(!isActive()));
        part('exit').addEventListener('click', () => setActive(false));
        part('undo').addEventListener('click', onUndo);
        if (onVoice) {
            part('voice').hidden = false;
            part('voice').addEventListener('click', onVoice);
        }
        if (onFlip) {
            part('flip').hidden = false;
            part('flip').addEventListener('click', onFlip);
        }
        document.addEventListener('fullscreenchange', () => {
            if (!document.fullscreenElement && isActive()) setActive(false);
        });
        document.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape' || !isActive()) return;
            // Con el menú o la hoja de confirmación abiertos, Esc cierra eso primero
            if (area.querySelector('[role="dialog"]:not([hidden])') || VP.dom.isAnyModalOpen()) return;
            setActive(false);
        });

        /** Pinta la barra: nombres, marcadores, quién saca, si se puede deshacer y si la cancha está girada. */
        function update({ nameA, nameB, scoreA, scoreB, serving, canUndo, flipped = false }) {
            part('name-a').textContent = nameA;
            part('name-b').textContent = nameB;
            VP.dom.setTextWithBump(part('score-a'), scoreA, 'focus-bar__points--bump');
            VP.dom.setTextWithBump(part('score-b'), scoreB, 'focus-bar__points--bump');
            // Con visibility y no con `hidden`: así el 🏐 conserva su columna y el marcador no se descoloca
            [['serve-a', 'A'], ['serve-b', 'B']].forEach(([name, team]) => {
                const off = serving !== team;
                part(name).classList.toggle('focus-bar__serve--off', off);
                part(name).setAttribute('aria-hidden', String(off));
            });
            part('undo').disabled = !canUndo;
            part('flip').setAttribute('aria-pressed', String(flipped));
        }

        return { isActive, setActive, update };
    }

    VP.courtFocus = Object.freeze({ create });
})(window);

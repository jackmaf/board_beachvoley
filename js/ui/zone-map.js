/**
 * @file zone-map.js
 * @description Mapa de zonas numeradas del Scout por voz (diálogo «🎤 Dictar» de Swipe).
 *
 * Cancha a escala (ui/court-svg.js) con las 18 zonas de `core/voice-scout.js`:
 * números grandes que bajan por la pantalla (1-9 campo de A, arriba; 10-18 campo
 * de B) y, cuando se entiende la frase, la zona de origen en violeta, la de caída
 * en verde azulado (los tonos de «dónde se golpea / dónde cae» del mapa de calor de
 * Stats) y la flecha del golpe con la inicial de quien golpeó. Cada campo lleva por
 * dentro de las líneas un borde del color de su equipo (`courtSvg.drawSides`).
 * Con la cancha girada (⇅) los números siguen en su sitio de la pantalla (1-9 arriba) y
 * lo que cambia es de quién es cada campo: quien llama pasa zonas y posiciones de
 * pantalla, y `flipped` sólo cambia el color de los bordes. La flecha se acorta
 * en las zonas para no tapar sus números; si sale de detrás del fondo (saque) o cae
 * fuera o en la red, llega al punto exacto. Los nombres de los equipos van fuera del
 * SVG (en la zona libre estorbarían al saque). Tocar una zona (o Enter/Espacio sobre
 * ella) avisa con `onZone(n)`: así se corrige lo que la voz no entendió.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { svgEl, drawCourtFor, drawSides } = VP.courtSvg;
    const voiceScout = VP.voiceScout;

    /** Tamaños en unidades de pizarra (10 = 1 m). */
    const NUMBER_SIZE = 11;
    const BADGE_RADIUS = 5;
    const HEAD = 4.5;
    /** Lo que se acorta la flecha en el centro de una zona (origen con su inicial, caída): deja ver su número. */
    const TRIM_START = 11;
    const TRIM_END = 7.5;

    const samePoint = (a, b) => Boolean(a && b) && Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01;

    /**
     * @param {Object} options
     * @param {(zone:number) => void} options.onZone  Al tocar una zona.
     * @param {(zone:number) => string} options.zoneLabel Nombre accesible de una zona («Zona 8, campo de Tiburones»).
     * @returns {{ svg: SVGSVGElement, render: (view: Object) => void }}
     */
    function create({ onZone, zoneLabel }) {
        const svg = svgEl('svg', { role: 'group' }, 'zone-map');
        const cells = svgEl('g', {}, 'zone-map__cells');
        const marks = svgEl('g', { 'aria-hidden': 'true' }, 'zone-map__marks');
        // Los números van encima de la flecha: lo que se quiere leer son las zonas
        const numbers = svgEl('g', { 'aria-hidden': 'true' }, 'zone-map__numbers');
        // Borde de cada equipo: debajo de las líneas; se rehace al girar la cancha
        const sides = svgEl('g', {}, 'zone-map__sides');
        let geometry = null;
        let toUnits = null;

        function setGeometry(next) {
            if (geometry && geometry.width === next.width && geometry.height === next.height) return;
            geometry = next;
            const { court } = geometry;
            toUnits = (p) => ({ x: court.x + (p.x / 100) * court.width, y: court.y + (p.y / 100) * court.height });
            svg.replaceChildren();
            drawCourtFor(svg, geometry, cells, sides);
            svg.append(marks, numbers);
        }

        /** Rejilla con los 18 números (se rehace con cada pintado: son pocos nodos). */
        function drawCells(from, to, flipped) {
            const nodes = [];
            const labels = [];
            for (let n = 1; n <= voiceScout.ZONE_COUNT; n++) {
                const rect = voiceScout.zoneRect(n);
                const a = toUnits({ x: rect.x0, y: rect.y0 });
                const b = toUnits({ x: rect.x1, y: rect.y1 });
                const state = n === from ? ' zone-map__cell--from' : n === to ? ' zone-map__cell--to' : '';
                const cell = svgEl(
                    'rect',
                    { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y, 'data-zone': n, tabindex: 0, role: 'button', 'aria-label': zoneLabel(n) },
                    `zone-map__cell zone-map__cell--${(flipped ? (rect.team === 'A' ? 'B' : 'A') : rect.team).toLowerCase()}${state}`
                );
                if (n === from || n === to) cell.setAttribute('aria-pressed', 'true');
                const label = svgEl(
                    'text',
                    { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': NUMBER_SIZE },
                    `zone-map__num${state ? ' zone-map__num--on' : ''}`
                );
                label.textContent = String(n);
                nodes.push(cell);
                labels.push(label);
            }
            cells.replaceChildren(...nodes);
            numbers.replaceChildren(...labels);
        }

        /**
         * Flecha del golpe: línea (discontinua si es error), punta e inicial en el origen. Los extremos
         * que son el centro de una zona se acortan (`trimStart` / `trimEnd`) para no tapar el número;
         * si la caída es un punto exacto (fuera, red), lleva además un aro.
         */
        function arrow(start, end, { team, label, isError, trimStart, trimEnd }) {
            const mod = (team || 'x').toLowerCase();
            let a = toUnits(start);
            let b = toUnits(end);
            const nodes = [];
            const full = Math.hypot(b.x - a.x, b.y - a.y);
            if (full > 0.5) {
                const ux = (b.x - a.x) / full;
                const uy = (b.y - a.y) / full;
                const room = full - HEAD - 2;
                const cutStart = trimStart ? Math.min(TRIM_START, room / 2) : 0;
                const cutEnd = trimEnd ? Math.min(TRIM_END, room / 2) : 0;
                a = { x: a.x + ux * cutStart, y: a.y + uy * cutStart };
                b = { x: b.x - ux * cutEnd, y: b.y - uy * cutEnd };
            }
            const len = Math.hypot(b.x - a.x, b.y - a.y);
            if (len > 0.5) {
                const ux = (b.x - a.x) / len;
                const uy = (b.y - a.y) / len;
                const base = { x: b.x - ux * HEAD, y: b.y - uy * HEAD };
                nodes.push(
                    svgEl('line', { x1: a.x, y1: a.y, x2: base.x, y2: base.y }, `zone-map__arrow zone-map__arrow--${mod}${isError ? ' zone-map__arrow--error' : ''}`),
                    svgEl(
                        'polygon',
                        { points: `${b.x},${b.y} ${base.x - uy * HEAD * 0.6},${base.y + ux * HEAD * 0.6} ${base.x + uy * HEAD * 0.6},${base.y - ux * HEAD * 0.6}` },
                        `zone-map__head zone-map__head--${mod}`
                    )
                );
            }
            if (!trimEnd) nodes.push(svgEl('circle', { cx: b.x, cy: b.y, r: 2.4 }, `zone-map__landing zone-map__landing--${mod}`));
            if (len > 0.5) {
                nodes.push(svgEl('circle', { cx: a.x, cy: a.y, r: BADGE_RADIUS }, `zone-map__badge zone-map__badge--${mod}`));
                if (label) {
                    const text = svgEl(
                        'text',
                        { x: a.x, y: a.y, 'text-anchor': 'middle', 'dominant-baseline': 'central' },
                        `zone-map__initial${label.length > 1 ? ' zone-map__initial--long' : ''}`
                    );
                    text.textContent = label;
                    nodes.push(text);
                }
            }
            return nodes;
        }

        const zoneOf = (event) => event.target.closest?.('[data-zone]');
        svg.addEventListener('click', (event) => {
            const cell = zoneOf(event);
            if (cell) onZone(Number(cell.dataset.zone));
        });
        svg.addEventListener('keydown', (event) => {
            const cell = zoneOf(event);
            if (!cell || (event.key !== 'Enter' && event.key !== ' ')) return;
            event.preventDefault();
            onZone(Number(cell.dataset.zone));
        });

        /**
         * @param {Object} view
         * @param {Object} view.geometry `VP.board.getGeometry(config)`.
         * @param {number|null} view.from  Zona de origen.
         * @param {number|null} view.to    Zona de caída.
         * @param {{x:number,y:number}|null} view.start Origen en % de la cancha (el saque sale de detrás del fondo).
         * @param {{x:number,y:number}|null} view.end   Caída en % (con «fuera», pasada la línea).
         * @param {'A'|'B'|null} view.team Equipo que golpeó (color de la flecha).
         * @param {string} [view.label] Inicial de quien golpeó.
         * @param {boolean} [view.isError]
         * @param {boolean} [view.flipped] Cancha girada: el campo de arriba es el de B (zonas y posiciones, de pantalla).
         */
        function render({ geometry: next, from, to, start, end, team, label = '', isError = false, flipped = false }) {
            setGeometry(next);
            sides.replaceChildren(drawSides(geometry, { flipped }));
            drawCells(from, to, flipped);
            if (!end) {
                marks.replaceChildren();
                return;
            }
            marks.replaceChildren(
                ...arrow(start || end, end, {
                    team,
                    label,
                    isError,
                    trimStart: Boolean(start) && samePoint(start, voiceScout.zoneCenter(from)),
                    trimEnd: samePoint(end, voiceScout.zoneCenter(to))
                })
            );
        }

        return { svg, render };
    }

    VP.zoneMap = Object.freeze({ create });
})(window);

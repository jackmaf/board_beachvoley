/**
 * @file heat-grid.js
 * @description Mapa de calor por zonas de 1 m² (Stats): dónde se golpea y dónde cae.
 *
 * Pinta en SVG la rejilla de `statsEngine.computeHeatGrid` sobre la cancha a
 * escala (ui/court-svg.js). Escala secuencial de un solo tono y 5 pasos
 * (`--heat-<tipo>-1…5` en tokens.css, con pasos propios en tema oscuro, que reparte
 * `.heat-scale--origin|landing` desde un contenedor); las
 * celdas vacías no se pintan. Cada celda lleva su detalle en <title> (ratón) y
 * al tocarla se escribe en el «lector» de debajo (en móvil no hay hover).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { svgEl, drawCourtFor, drawSides } = VP.courtSvg;
    const { BOARD } = VP.board;

    /** Unidades SVG por metro (core/board.js). */
    const UNITS_PER_METER = 10;

    /**
     * @param {Object} options
     * @param {(cell:Object, col:number, row:number) => string} options.describe Texto de una celda.
     * @param {(text:string) => void} [options.onSelect] Al tocar una celda.
     * @returns {{ svg: SVGSVGElement, render: (grid:Object, geometry?:Object) => void, setFlipped: (flipped:boolean) => void }}
     */
    function create({ describe, onSelect }) {
        const svg = svgEl('svg', { viewBox: `0 0 ${BOARD.width} ${BOARD.height}`, role: 'img' }, 'heat-grid');
        const cellsLayer = svgEl('g', {}, 'heat-grid__cells');
        const selection = svgEl('rect', { width: UNITS_PER_METER, height: UNITS_PER_METER }, 'heat-grid__selected');
        selection.toggleAttribute('hidden', true);
        let geometry = null;

        /** (Re)dibuja la cancha si cambian las medidas (playa 8 × 16 m o piso 9 × 18 m). */
        function setGeometry(next) {
            const same = geometry && geometry.width === next.width && geometry.height === next.height && geometry.attackOffset === next.attackOffset;
            if (same) return;
            geometry = next;
            svg.replaceChildren();
            // El borde de cada equipo va encima de las celdas y debajo de las líneas
            drawCourtFor(svg, geometry, cellsLayer, drawSides(geometry));
            svg.append(selection);
        }
        setGeometry(BOARD);

        let current = null;

        function select(index) {
            if (!current || index < 0) return;
            const col = index % current.cols;
            const row = Math.floor(index / current.cols);
            selection.setAttribute('x', col * UNITS_PER_METER);
            selection.setAttribute('y', row * UNITS_PER_METER);
            selection.toggleAttribute('hidden', false);
            onSelect?.(describe(current.cells[index], col, row));
        }

        svg.addEventListener('click', (event) => {
            const rect = event.target.closest('[data-cell]');
            if (rect) select(Number(rect.dataset.cell));
        });

        /**
         * @param {Object} grid Resultado de `statsEngine.computeHeatGrid`.
         * @param {Object} [nextGeometry] `VP.board.getGeometry(modalidad)` (por defecto, playa).
         */
        function render(grid, nextGeometry = BOARD) {
            setGeometry(nextGeometry);
            current = grid;
            selection.toggleAttribute('hidden', true);
            const size = UNITS_PER_METER;
            cellsLayer.replaceChildren(
                ...grid.cells.flatMap((cell, index) => {
                    if (!cell.count) return [];
                    const col = index % grid.cols;
                    const row = Math.floor(index / grid.cols);
                    const rect = svgEl(
                        'rect',
                        { x: col * size, y: row * size, width: size, height: size, 'data-cell': index },
                        `heat-grid__cell heat-grid__cell--${cell.level}`
                    );
                    const title = svgEl('title');
                    title.textContent = describe(cell, col, row);
                    rect.append(title);
                    return [rect];
                })
            );
        }

        /**
         * Partido con la cancha girada (⇅): el mapa se ve con B arriba, como en Scout y Swipe.
         * Se gira el SVG entero (no tiene textos); las celdas siguen siendo las de A arriba.
         * @param {boolean} flipped
         */
        function setFlipped(flipped) {
            svg.classList.toggle('heat-grid--flipped', Boolean(flipped));
        }

        return { svg, render, setFlipped };
    }

    VP.heatGrid = Object.freeze({ create });
})(window);

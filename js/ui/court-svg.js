/**
 * @file court-svg.js
 * @description Cancha en SVG a escala real, compartida por la Pizarra y el mapa
 * de calor por zonas.
 *
 * Unidades de pizarra (core/board.js): viewBox 0 0 120 200, 10 unidades = 1 m;
 * la cancha de 8 × 16 m va de (20, 20) a (100, 180) con 2 m de zona libre
 * alrededor. El equipo A juega arriba, como en el resto de la app.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { BOARD } = VP.board;

    const SVG_NS = 'http://www.w3.org/2000/svg';

    /**
     * Crea un elemento SVG.
     * @param {string} name
     * @param {Object<string, string|number>} [attrs]
     * @param {string} [className]
     * @returns {SVGElement}
     */
    function svgEl(name, attrs = {}, className = '') {
        const node = document.createElementNS(SVG_NS, name);
        Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
        if (className) node.setAttribute('class', className);
        return node;
    }

    /**
     * Pinta arena, campo, líneas y red. Las capas que se pasen quedan ENTRE el
     * campo y las líneas (p. ej. las celdas del mapa de calor, para que las
     * líneas sigan viéndose encima); lo que se añada después queda por encima de todo.
     * @param {SVGSVGElement} svg Con viewBox 0 0 120 200.
     * @param {...SVGElement} layers
     */
    function drawCourt(svg, ...layers) {
        const { court } = BOARD;
        svg.append(
            svgEl('rect', { x: 0, y: 0, width: BOARD.width, height: BOARD.height, rx: 3 }, 'court-svg__sand'),
            svgEl('rect', { x: court.x, y: court.y, width: court.width, height: court.height }, 'court-svg__court'),
            ...layers,
            svgEl('rect', { x: court.x, y: court.y, width: court.width, height: court.height }, 'court-svg__line'),
            svgEl('line', { x1: court.x - 4, y1: BOARD.netY, x2: court.x + court.width + 4, y2: BOARD.netY }, 'court-svg__net')
        );
    }

    VP.courtSvg = Object.freeze({ svgEl, drawCourt });
})(window);

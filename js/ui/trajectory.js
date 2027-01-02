/**
 * @file trajectory.js
 * @description Capa SVG con las trayectorias «golpe → caída» sobre una cancha.
 *
 * La usan Swipe (últimas jugadas y flecha en vivo) y Stats (todas las del
 * partido), así que las dos pantallas dibujan exactamente lo mismo. Cada
 * flecha parte de un círculo con la inicial de quien golpeó, para saber de
 * un vistazo quién la hizo; los errores van con línea discontinua.
 *
 * El viewBox es 100 × 200: la cancha mide 8 × 16 m (1:2), así que x va de
 * 0 a 100 y la y en % de la cancha se duplica. Las coordenadas que llegan
 * son las de `coordenadas` / `origen` (en % de la cancha, pueden salir de 0-100).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { ACTION } = VP.constants;

    const SVG_NS = 'http://www.w3.org/2000/svg';
    const BADGE_RADIUS = 4.6;
    /** Colores de la punta: uno por equipo y otro para el gesto en curso. */
    const TIPS = Object.freeze({ a: 7, b: 7, live: 10 });

    /** Elemento SVG con sus atributos. */
    function node(tag, attrs = {}) {
        const element = document.createElementNS(SVG_NS, tag);
        Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, value));
        return element;
    }

    /** Puntas de flecha. Los id llevan prefijo: deben ser únicos en todo el documento. */
    function createDefs(prefix) {
        const defs = node('defs');
        Object.entries(TIPS).forEach(([modifier, size]) => {
            const marker = node('marker', {
                id: `${prefix}-head-${modifier}`,
                viewBox: '0 0 10 10',
                refX: 7,
                refY: 5,
                markerWidth: size,
                markerHeight: size,
                markerUnits: 'userSpaceOnUse',
                orient: 'auto'
            });
            marker.append(node('path', { class: `trajectory__head trajectory__head--${modifier}`, d: 'M0,0 L10,5 L0,10 z' }));
            defs.append(marker);
        });
        return defs;
    }

    /**
     * Crea una capa de trayectorias lista para añadir dentro de `.court`.
     * @param {string} prefix Prefijo de los id internos (uno distinto por capa).
     * @returns {{
     *   svg: SVGSVGElement,
     *   setShots: (points: Array, options?: {labels?: Object, fade?: boolean}) => void,
     *   setLive: (start: {x:number,y:number}, end: {x:number,y:number}) => void,
     *   clearLive: () => void,
     *   setFlipped: (flipped: boolean) => void
     * }}
     */
    function createLayer(prefix) {
        const svg = node('svg', { class: 'trajectory', viewBox: '0 0 100 200', 'aria-hidden': 'true' });
        const shots = node('g');
        const live = node('g');
        svg.append(createDefs(prefix), shots, live);
        /** Cancha girada 180° (court--flipped): las iniciales se giran otra vez para leerse derechas. */
        let flipped = false;

        function upright(text) {
            if (flipped) text.setAttribute('transform', `rotate(180 ${text.getAttribute('x')} ${text.getAttribute('y')})`);
            else text.removeAttribute('transform');
        }

        /**
         * Flecha de `from` a `to`. Con `label` el origen es un círculo con esa
         * etiqueta; sin ella (gesto en curso) es un punto.
         */
        function arrow(from, to, modifier, { isError = false, label = '' } = {}) {
            const group = node('g', { class: 'trajectory__shot' });
            const cx = from.x;
            const cy = from.y * 2;
            group.append(
                node('line', {
                    class: `trajectory__line trajectory__line--${modifier}${isError ? ' trajectory__line--error' : ''}`,
                    x1: cx,
                    y1: cy,
                    x2: to.x,
                    y2: to.y * 2,
                    'marker-end': `url(#${prefix}-head-${modifier})`
                })
            );
            if (!label) {
                group.append(node('circle', { class: `trajectory__origin trajectory__origin--${modifier}`, cx, cy, r: 2.2 }));
                return group;
            }
            const text = node('text', {
                class: `trajectory__label${label.length > 1 ? ' trajectory__label--long' : ''}`,
                x: cx,
                y: cy,
                'text-anchor': 'middle',
                'dominant-baseline': 'central'
            });
            text.textContent = label;
            upright(text);
            group.append(node('circle', { class: `trajectory__badge trajectory__badge--${modifier}`, cx, cy, r: BADGE_RADIUS }), text);
            return group;
        }

        return {
            svg,

            /**
             * Dibuja las jugadas (sólo las que tienen `origen`).
             * @param {Array} points Registros de la bitácora.
             * @param {Object} [options]
             * @param {Record<string,string>} [options.labels] jugadorId → etiqueta (ver swipeScout.playerLabels).
             * @param {boolean} [options.fade] Las más antiguas se apagan (referencia en Swipe), sin bajar de la mitad para que la inicial siga legible.
             */
            setShots(points, { labels = {}, fade = false } = {}) {
                const withOrigin = points.filter((p) => p.origen);
                shots.replaceChildren(
                    ...withOrigin.map((p, i) => {
                        const group = arrow(p.origen, p.coordenadas, p.equipo.toLowerCase(), {
                            isError: p.tipoAccion === ACTION.ERROR,
                            label: labels[p.jugadorId] || ''
                        });
                        if (fade) group.style.opacity = String(0.5 + (0.5 * (i + 1)) / withOrigin.length);
                        return group;
                    })
                );
            },

            /** Flecha del gesto que se está dibujando con el dedo. */
            setLive(start, end) {
                live.replaceChildren(arrow(start, end, 'live'));
            },

            clearLive() {
                live.replaceChildren();
            },

            /**
             * La cancha que la contiene se ve girada (ver ui/court-sides.js): endereza las iniciales.
             * @param {boolean} value
             */
            setFlipped(value) {
                if (flipped === Boolean(value)) return;
                flipped = Boolean(value);
                svg.querySelectorAll('.trajectory__label').forEach(upright);
            }
        };
    }

    VP.trajectory = Object.freeze({ createLayer });
})(window);

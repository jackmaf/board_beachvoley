/**
 * @file board.js
 * @description Geometría y datos de la Pizarra táctica (vista «Pizarra»).
 *
 * La pizarra es una cancha vacía donde el entrenador dibuja jugadas a mano
 * alzada, flechas de desplazamiento y mueve fichas (A1, A2, B1, B2 y balón; hasta
 * A6/B6 según la modalidad).
 *
 * Coordenadas en «unidades de pizarra»: 10 unidades = 1 metro. En playa la superficie
 * mide 12 × 20 m (la cancha de 8 × 16 m más 2 m de zona libre a cada lado), así
 * que el SVG usa viewBox 0 0 120 200 y la cancha va de (20, 20) a (100, 180).
 * En piso (9 × 18 m) es 13 × 22 m → viewBox 0 0 130 220, con la línea de ataque a 3 m.
 * El equipo A juega arriba (como en el resto de la app).
 *
 * Sin DOM: lo que aquí se calcula (simplificar trazos, borrar con el dedo,
 * validar lo guardado) se prueba con Node.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const modality = VP.modality;

    /** Unidades por metro y metros de zona libre alrededor de la cancha. */
    const UNITS_PER_METER = 10;
    const MARGIN_METERS = 2;

    /**
     * Medidas de la superficie y de la cancha de una modalidad, en unidades (10 = 1 m).
     *  - attackOffset: distancia de la línea de ataque a la red (0 = no hay, como en playa).
     * @param {string|Object} [source] Id de modalidad o dato que la lleve (sin ella, playa).
     * @returns {{width:number, height:number, court:{x:number,y:number,width:number,height:number}, netY:number, attackOffset:number}}
     */
    function getGeometry(source) {
        const mode = modality.get(source);
        const margin = MARGIN_METERS * UNITS_PER_METER;
        const courtWidth = mode.court.width * UNITS_PER_METER;
        const courtHeight = mode.court.length * UNITS_PER_METER;
        return Object.freeze({
            width: courtWidth + 2 * margin,
            height: courtHeight + 2 * margin,
            court: Object.freeze({ x: margin, y: margin, width: courtWidth, height: courtHeight }),
            netY: margin + courtHeight / 2,
            attackOffset: mode.attackLine * UNITS_PER_METER
        });
    }

    /** Medidas de la pizarra de playa (la de siempre): viewBox 0 0 120 200. */
    const BOARD = getGeometry();

    /** Herramientas de dibujo. `erase` no crea trazos: borra el que toca. */
    const TOOLS = Object.freeze(['pen', 'arrow', 'erase']);

    /** Colores (la vista los traduce a tokens CSS): tinta, equipo A, equipo B y marcador. */
    const COLORS = Object.freeze(['ink', 'a', 'b', 'mark']);

    /**
     * Tamaños de la pizarra (control «A A A»): factor de escala de botones, colores y
     * fichas. «m» es el normal; los grandes ayudan con el dedo, al sol o en una tablet lejos.
     */
    const SIZES = Object.freeze({ m: 1, l: 1.25, xl: 1.5 });

    /**
     * Tamaño válido (un valor guardado desconocido vuelve al normal).
     * @param {string} [size]
     * @returns {'m'|'l'|'xl'}
     */
    const normalizeSize = (size) => (Object.prototype.hasOwnProperty.call(SIZES, size) ? size : 'm');

    /**
     * `transform` SVG de una ficha: posición y escala según el tamaño elegido.
     * La escala se aplica alrededor de su centro (la ficha está dibujada en 0,0).
     * @param {{x:number,y:number}} token
     * @param {string} [size]
     */
    function tokenTransform(token, size) {
        const scale = SIZES[normalizeSize(size)];
        return scale === 1 ? `translate(${token.x} ${token.y})` : `translate(${token.x} ${token.y}) scale(${scale})`;
    }

    /** Trazos máximos guardados: la pizarra es para explicar, no para un mural infinito. */
    const MAX_STROKES = 200;

    /** Tolerancia (en unidades) al simplificar un trazo: medio palmo de error, a ojo invisible. */
    const SIMPLIFY_TOLERANCE = 0.6;

    /** Radio (en unidades) en el que la goma «toca» un trazo: ~0,4 m, cómodo con el dedo. */
    const ERASE_RADIUS = 4;

    /**
     * @typedef {[number, number]} BoardPoint  [x, y] en unidades de pizarra
     * @typedef {{ tool: 'pen'|'arrow', color: string, points: BoardPoint[] }} Stroke
     * @typedef {{ id: string, team: 'A'|'B'|null, x: number, y: number }} Token
     * @typedef {{ strokes: Stroke[], tokens: Token[] }} BoardState
     */

    /**
     * Posiciones de partida por jugadores por equipo, en fracciones de SU campo:
     * fx de izquierda a derecha (0-1) y fy desde la red (0) hasta la línea de fondo (1).
     * A recibe arriba; B saca: su jugador 1 está detrás de la línea de fondo (fy > 1)
     * y el balón en su mano. Las de 2 × 2 son las de siempre (recepción típica).
     */
    const LAYOUTS = Object.freeze({
        2: { A: [[0.725, 0.475], [0.275, 0.475]], B: [[0.3125, 1.1], [0.6875, 0.625]], ball: [0.45, 1.05] },
        3: { A: [[0.2, 0.5], [0.5, 0.75], [0.8, 0.5]], B: [[0.3, 1.1], [0.25, 0.55], [0.75, 0.55]], ball: [0.42, 1.05] },
        4: { A: [[0.2, 0.35], [0.8, 0.35], [0.25, 0.75], [0.75, 0.75]], B: [[0.3, 1.1], [0.2, 0.4], [0.8, 0.4], [0.6, 0.75]], ball: [0.42, 1.05] },
        5: {
            A: [[0.15, 0.3], [0.5, 0.3], [0.85, 0.3], [0.3, 0.75], [0.7, 0.75]],
            B: [[0.3, 1.1], [0.15, 0.35], [0.5, 0.35], [0.85, 0.35], [0.65, 0.75]],
            ball: [0.42, 1.05]
        },
        6: {
            A: [[0.85, 0.75], [0.85, 0.2], [0.5, 0.2], [0.15, 0.2], [0.15, 0.75], [0.5, 0.75]],
            B: [[0.85, 1.1], [0.85, 0.2], [0.5, 0.2], [0.15, 0.2], [0.15, 0.7], [0.5, 0.7]],
            ball: [0.68, 1.08]
        }
    });

    /**
     * Fichas en su posición de partida para la modalidad: A recibe arriba y B saca
     * desde detrás de su línea de fondo (abajo), con el balón en la mano del sacador.
     * En 6 × 6 cada ficha ocupa su zona de rotación (1 = zaguero derecho…).
     * @param {string|Object} [source] Modalidad (sin ella, playa 2×2).
     * @returns {Token[]}
     */
    function defaultTokens(source) {
        const geo = getGeometry(source);
        const size = modality.teamSize(source);
        const layout = LAYOUTS[size] || LAYOUTS[2];
        const half = geo.court.height / 2;
        const { x: left, width } = geo.court;
        // A mira hacia abajo: su izquierda es la x alta; B mira hacia arriba
        const place = (team, [fx, fy]) =>
            team === 'A'
                ? { x: round1(left + width * (1 - fx)), y: round1(geo.netY - fy * half) }
                : { x: round1(left + width * fx), y: round1(geo.netY + fy * half) };
        const tokens = [];
        ['A', 'B'].forEach((team) => {
            layout[team].forEach((spot, i) => tokens.push({ id: `${team}${i + 1}`, team, ...place(team, spot) }));
        });
        tokens.push({ id: 'ball', team: null, ...place('B', layout.ball) });
        return tokens;
    }

    /**
     * @param {string|Object} [source] Modalidad (sin ella, playa 2×2).
     * @returns {BoardState} Pizarra limpia con las fichas en su sitio.
     */
    const createBoard = (source) => ({ strokes: [], tokens: defaultTokens(source) });

    const round1 = (n) => Math.round(n * 10) / 10;

    /**
     * Lleva un punto dentro de la superficie (un dedo puede salirse del borde) y lo
     * redondea a 1 decimal (1 cm): basta para dibujar y el guardado ocupa poco.
     * @param {{x:number, y:number}} point
     * @param {{width:number, height:number}} [geometry=BOARD] Medidas de la superficie.
     * @returns {BoardPoint}
     */
    function clampPoint(point, geometry = BOARD) {
        const x = Math.min(geometry.width, Math.max(0, Number(point.x) || 0));
        const y = Math.min(geometry.height, Math.max(0, Number(point.y) || 0));
        return [round1(x), round1(y)];
    }

    /** Distancia de un punto P al segmento AB. */
    function distanceToSegment(p, a, b) {
        const dx = b[0] - a[0];
        const dy = b[1] - a[1];
        const lengthSq = dx * dx + dy * dy;
        const t = lengthSq ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSq)) : 0;
        return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
    }

    /**
     * Quita los puntos que no cambian la forma del trazo (Ramer–Douglas–Peucker).
     * Un dedo genera cientos de puntos por segundo; así se guarda una fracción.
     * @param {BoardPoint[]} points
     * @param {number} [tolerance=SIMPLIFY_TOLERANCE]
     * @returns {BoardPoint[]}
     */
    function simplify(points, tolerance = SIMPLIFY_TOLERANCE) {
        if (!Array.isArray(points) || points.length < 3) return Array.isArray(points) ? points.slice() : [];
        const keep = new Array(points.length).fill(false);
        keep[0] = keep[points.length - 1] = true;
        const stack = [[0, points.length - 1]];
        while (stack.length) {
            const [first, last] = stack.pop();
            let maxDistance = 0;
            let index = -1;
            for (let i = first + 1; i < last; i++) {
                const d = distanceToSegment(points[i], points[first], points[last]);
                if (d > maxDistance) {
                    maxDistance = d;
                    index = i;
                }
            }
            if (index !== -1 && maxDistance > tolerance) {
                keep[index] = true;
                stack.push([first, index], [index, last]);
            }
        }
        return points.filter((_, i) => keep[i]);
    }

    /**
     * Atributo `d` de un trazo suavizado: curvas cuadráticas que pasan por el punto
     * medio de cada tramo (así las esquinas del dedo se ven redondeadas).
     * Un solo punto se dibuja como un punto (segmento mínimo con extremo redondo).
     * @param {BoardPoint[]} points
     * @returns {string}
     */
    function pathData(points) {
        if (!points || !points.length) return '';
        const [x0, y0] = points[0];
        if (points.length === 1) return `M${x0} ${y0}l0.01 0`;
        if (points.length === 2) return `M${x0} ${y0}L${points[1][0]} ${points[1][1]}`;
        let d = `M${x0} ${y0}`;
        for (let i = 1; i < points.length - 1; i++) {
            const [x, y] = points[i];
            const mx = round1((x + points[i + 1][0]) / 2);
            const my = round1((y + points[i + 1][1]) / 2);
            d += `Q${x} ${y} ${mx} ${my}`;
        }
        const [xl, yl] = points[points.length - 1];
        return `${d}L${xl} ${yl}`;
    }

    /**
     * Trazo que toca la goma en ese punto (el de más arriba, que es el último dibujado).
     * @param {Stroke[]} strokes
     * @param {BoardPoint} point
     * @param {number} [radius=ERASE_RADIUS]
     * @returns {number} Índice del trazo o -1.
     */
    function findStrokeAt(strokes, point, radius = ERASE_RADIUS) {
        for (let s = strokes.length - 1; s >= 0; s--) {
            const pts = strokes[s].points;
            if (pts.length === 1 && Math.hypot(point[0] - pts[0][0], point[1] - pts[0][1]) <= radius) return s;
            for (let i = 1; i < pts.length; i++) {
                if (distanceToSegment(point, pts[i - 1], pts[i]) <= radius) return s;
            }
        }
        return -1;
    }

    const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every((n) => Number.isFinite(n));

    /**
     * Valida y repara una pizarra guardada (localStorage o copia de seguridad):
     * descarta trazos rotos, completa fichas que falten y limita el número de trazos.
     * @param {*} raw
     * @param {string|Object} [source] Modalidad de la pizarra (sin ella, playa 2×2).
     * @returns {BoardState}
     */
    function sanitizeBoard(raw, source) {
        const geo = getGeometry(source);
        const board = createBoard(source);
        if (!raw || typeof raw !== 'object') return board;

        if (Array.isArray(raw.strokes)) {
            board.strokes = raw.strokes
                .filter((s) => s && (s.tool === 'pen' || s.tool === 'arrow') && Array.isArray(s.points) && s.points.length && s.points.every(isPoint))
                .map((s) => ({
                    tool: s.tool,
                    color: COLORS.includes(s.color) ? s.color : 'ink',
                    points: s.points.map((p) => clampPoint({ x: p[0], y: p[1] }, geo))
                }))
                .slice(-MAX_STROKES);
        }
        if (Array.isArray(raw.tokens)) {
            board.tokens = board.tokens.map((token) => {
                const saved = raw.tokens.find((t) => t && t.id === token.id);
                if (!saved || !Number.isFinite(saved.x) || !Number.isFinite(saved.y)) return token;
                const [x, y] = clampPoint(saved, geo);
                return { ...token, x, y };
            });
        }
        return board;
    }

    VP.board = Object.freeze({
        BOARD,
        UNITS_PER_METER,
        getGeometry,
        TOOLS,
        COLORS,
        SIZES,
        normalizeSize,
        tokenTransform,
        MAX_STROKES,
        ERASE_RADIUS,
        defaultTokens,
        createBoard,
        clampPoint,
        simplify,
        pathData,
        findStrokeAt,
        sanitizeBoard
    });

    if (typeof module !== 'undefined' && module.exports) module.exports = VP.board;
})(typeof window !== 'undefined' ? window : globalThis);

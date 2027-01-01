/**
 * @file board-view.js
 * @description Vista «Pizarra táctica»: una cancha limpia donde el entrenador
 * dibuja jugadas, traza flechas y mueve las fichas para explicar y recomendar.
 *
 *  - ✏️ Lápiz y ↗️ Flecha dibujan a mano alzada (la flecha acaba en punta).
 *  - 🧽 Goma: borra el trazo que se toca o sobre el que se arrastra.
 *  - Las fichas A1, A2, B1, B2 y el balón se arrastran con el dedo con
 *    cualquier herramienta (tocar una ficha nunca dibuja).
 *  - Deshacer, recolocar fichas, limpiar y descargar en PNG.
 *  - ⛶ Pantalla completa: la pizarra ocupa toda la pantalla para dibujar con
 *    más espacio (Esc o «Salir» vuelve).
 *  - «A A A»: botones, colores y fichas en tamaño normal, grande o muy grande
 *    (se recuerda en `voley-board-size`).
 *  - Cambiar el tema de la app sin ir a Config (mismos radios .theme-picker__input,
 *    que conecta config-view.js).
 *  - Se guarda sola en `voley-board` (no depende de ningún partido) y, si hay
 *    un partido en curso, las fichas llevan la inicial de sus jugadores.
 *  - Dos modos: ✏️ Dibujar (todo lo anterior) y 🎬 Jugadas (jugadas básicas animadas,
 *    js/views/board-plays.js). Cada elemento del HTML que es de un solo modo lleva
 *    `data-board-mode`; en «Jugadas» el dibujo y las fichas se ocultan (no se borran).
 *
 * La geometría (simplificar, borrar, validar) está en core/board.js.
 * El SVG usa unidades de pizarra: viewBox 0 0 120 200 (10 unidades = 1 m).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qs, qsa } = VP.dom;
    const { t } = VP.i18n;
    const boardCore = VP.board;

    const { svgEl, drawCourtFor } = VP.courtSvg;

    /** Instantáneas para deshacer (trazos y fichas). */
    const MAX_UNDO = 100;

    /** Factor de escala del PNG descargado respecto al viewBox (120×200 → 960×1600 en playa 2×2). */
    const PNG_SCALE = 8;

    /** Propiedades de estilo que se copian al SVG exportado (las clases CSS no viajan). */
    const EXPORT_STYLES = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-linecap',
        'stroke-linejoin', 'stroke-dasharray', 'opacity', 'font-size', 'font-weight', 'font-family', 'text-anchor',
        'dominant-baseline'];

    /**
     * Cada modalidad tiene su pizarra (su cancha y sus fichas): la de la modalidad
     * activa. Se cambia con el selector de la cabecera.
     */
    let modalityId = VP.modality.IDS[0];
    let geometry = boardCore.getGeometry(modalityId);

    /** @type {import('../core/board.js').BoardState} */
    let state = boardCore.createBoard(modalityId);
    const undoStack = [];

    /** Tamaño de botones y fichas: 'm' | 'l' | 'xl' (VP.board.SIZES). */
    let size = 'm';

    /** Gesto en curso: dibujo, goma o arrastre de ficha. */
    let gesture = null;

    /** Modo de la pizarra: 'draw' (dibujar) o 'plays' (jugadas animadas). */
    let mode = 'draw';

    let el = {};

    // ---------------------------------------------------------------------
    // Utilidades SVG
    // ---------------------------------------------------------------------

    /** Posición del puntero en unidades de pizarra (respeta el escalado del SVG). */
    function toBoardPoint(event) {
        const matrix = el.svg.getScreenCTM();
        if (!matrix) return [0, 0];
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        return boardCore.clampPoint(point, geometry);
    }

    const currentTool = () => qs('input[name="boardTool"]:checked', el.view)?.value || 'pen';
    const currentColor = () => qs('input[name="boardColor"]:checked', el.view)?.value || 'ink';

    // ---------------------------------------------------------------------
    // Construcción de la superficie
    // ---------------------------------------------------------------------

    /** Punta de flecha por color (los marcadores SVG no heredan el color del trazo). */
    function buildMarkers(defs) {
        boardCore.COLORS.forEach((color) => {
            const marker = svgEl('marker', {
                id: `board-head-${color}`,
                viewBox: '0 0 10 10',
                refX: '6',
                refY: '5',
                markerWidth: '4',
                markerHeight: '4',
                orient: 'auto-start-reverse'
            });
            marker.append(svgEl('path', { d: 'M0 0L10 5L0 10z' }, `board__head board__head--${color}`));
            defs.append(marker);
        });
    }

    /**
     * Cancha (arena, campo, líneas y red, de ui/court-svg.js) y capas de dibujo, con las
     * medidas de la modalidad. Se rehace al cambiar de modalidad.
     */
    function buildSurface() {
        const svg = el.svg;
        svg.replaceChildren();
        const defs = svgEl('defs');
        buildMarkers(defs);
        svg.append(defs);
        drawCourtFor(svg, geometry);
        // Proporción del viewBox para el CSS (aspect-ratio y tamaño en pantalla completa)
        svg.style.setProperty('--board-ratio', String(geometry.width / geometry.height));
        el.strokes = svgEl('g', {}, 'board__strokes');
        el.live = svgEl('path', {}, 'board__stroke');
        el.live.toggleAttribute('hidden', true);
        el.tokens = svgEl('g', {}, 'board__tokens');
        svg.append(el.strokes, el.live, el.tokens);
    }

    // ---------------------------------------------------------------------
    // Pintado
    // ---------------------------------------------------------------------

    /** Clase y punta de un trazo según herramienta y color. */
    function styleStroke(path, stroke) {
        path.setAttribute('class', `board__stroke board__stroke--${stroke.color}`);
        if (stroke.tool === 'arrow' && stroke.points.length > 1) path.setAttribute('marker-end', `url(#board-head-${stroke.color})`);
        else path.removeAttribute('marker-end');
    }

    function renderStrokes() {
        el.strokes.replaceChildren(
            ...state.strokes.map((stroke) => {
                const path = svgEl('path', { d: boardCore.pathData(stroke.points) });
                styleStroke(path, stroke);
                return path;
            })
        );
    }

    /**
     * Texto de cada ficha: la inicial del jugador si hay partido en curso
     * (mismas etiquetas que las trayectorias del Swipe), si no «A1»…
     */
    function tokenLabels() {
        const config = VP.matchStore.hasMatch() ? VP.matchStore.getState().config : null;
        return config ? VP.swipeScout.playerLabels(config) : {};
    }

    function tokenName(token) {
        if (token.id === 'ball') return t('board.ball');
        const config = VP.matchStore.hasMatch() ? VP.matchStore.getState().config : null;
        return (config && config[`p${token.id}`]) || token.id;
    }

    function renderTokens() {
        const labels = tokenLabels();
        el.tokens.replaceChildren(
            ...state.tokens.map((token) => {
                const group = svgEl('g', { transform: boardCore.tokenTransform(token, size), 'data-token': token.id });
                group.setAttribute('class', `board__token${gesture?.tokenId === token.id ? ' board__token--dragging' : ''}`);
                const title = svgEl('title');
                title.textContent = tokenName(token);
                if (token.id === 'ball') {
                    group.append(title, svgEl('circle', { r: 3.6 }, 'board__ball'), svgEl('path', { d: 'M-3.6 0Q0 -2 3.6 0M0 -3.6Q-1.6 0 0 3.6' }, 'board__ball-seam'));
                } else {
                    const team = token.team.toLowerCase();
                    const label = svgEl('text', { y: 0.4, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, 'board__token-label');
                    label.textContent = labels[token.id] || token.id;
                    group.append(title, svgEl('circle', { r: 6 }, `board__token-body board__token-body--${team}`), label);
                }
                return group;
            })
        );
    }

    /** Carga la pizarra guardada de una modalidad (su deshacer no se mezcla con el de otra). */
    function loadModality(id) {
        modalityId = id;
        geometry = boardCore.getGeometry(id);
        state = boardCore.sanitizeBoard(VP.storage.getBoard(id), id);
        undoStack.length = 0;
        buildSurface();
    }

    function render() {
        renderStrokes();
        renderTokens();
        el.undo.disabled = undoStack.length === 0;
        el.clear.disabled = state.strokes.length === 0;
    }

    // ---------------------------------------------------------------------
    // Estado: deshacer y guardado
    // ---------------------------------------------------------------------

    const snapshot = () => JSON.stringify(state);

    function pushUndo(before) {
        undoStack.push(before);
        if (undoStack.length > MAX_UNDO) undoStack.shift();
    }

    function save() {
        if (!VP.storage.saveBoard(state, modalityId)) VP.feedback.toast(t('board.notSaved'), { type: 'error' });
    }

    /** Aplica un cambio guardando antes la instantánea para poder deshacerlo. */
    function commit(mutator) {
        const before = snapshot();
        mutator();
        if (snapshot() === before) return;
        pushUndo(before);
        save();
        render();
    }

    function undo() {
        const previous = undoStack.pop();
        if (!previous) return;
        state = boardCore.sanitizeBoard(JSON.parse(previous), modalityId);
        save();
        render();
    }

    async function clearDrawing() {
        if (!state.strokes.length) return;
        const ok = await VP.feedback.confirm({
            title: t('board.clearTitle'),
            message: t('board.clearMessage'),
            confirmLabel: t('board.clearConfirm'),
            danger: true
        });
        if (ok) commit(() => { state.strokes = []; });
    }

    function resetTokens() {
        commit(() => { state.tokens = boardCore.defaultTokens(modalityId); });
    }

    // ---------------------------------------------------------------------
    // Gestos: dibujar, borrar, mover fichas
    // ---------------------------------------------------------------------

    function eraseAt(point) {
        const index = boardCore.findStrokeAt(state.strokes, point);
        if (index === -1) return false;
        state.strokes.splice(index, 1);
        renderStrokes();
        return true;
    }

    function handlePointerDown(event) {
        if (mode !== 'draw' || gesture || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const point = toBoardPoint(event);
        const tokenNode = event.target.closest('[data-token]');
        el.svg.setPointerCapture(event.pointerId);
        event.preventDefault();

        if (tokenNode) {
            const token = state.tokens.find((item) => item.id === tokenNode.dataset.token);
            gesture = { type: 'token', id: event.pointerId, tokenId: token.id, before: snapshot(), dx: token.x - point[0], dy: token.y - point[1] };
            renderTokens();
            return;
        }
        const tool = currentTool();
        if (tool === 'erase') {
            gesture = { type: 'erase', id: event.pointerId, before: snapshot(), erased: eraseAt(point) };
            return;
        }
        gesture = { type: 'draw', id: event.pointerId, stroke: { tool, color: currentColor(), points: [point] } };
        el.live.toggleAttribute('hidden', false);
        styleStroke(el.live, gesture.stroke);
        el.live.setAttribute('d', boardCore.pathData(gesture.stroke.points));
    }

    function handlePointerMove(event) {
        if (!gesture || event.pointerId !== gesture.id) return;
        const point = toBoardPoint(event);
        if (gesture.type === 'token') {
            const token = state.tokens.find((item) => item.id === gesture.tokenId);
            [token.x, token.y] = boardCore.clampPoint({ x: point[0] + gesture.dx, y: point[1] + gesture.dy }, geometry);
            qs(`[data-token="${token.id}"]`, el.tokens).setAttribute('transform', boardCore.tokenTransform(token, size));
        } else if (gesture.type === 'erase') {
            if (eraseAt(point)) gesture.erased = true;
        } else {
            const points = gesture.stroke.points;
            const last = points[points.length - 1];
            if (last[0] === point[0] && last[1] === point[1]) return;
            points.push(point);
            styleStroke(el.live, gesture.stroke);
            el.live.setAttribute('d', boardCore.pathData(points));
        }
    }

    function handlePointerUp(event) {
        if (!gesture || event.pointerId !== gesture.id) return;
        const done = gesture;
        gesture = null;
        el.live.toggleAttribute('hidden', true);

        if (done.type === 'draw') {
            const stroke = { ...done.stroke, points: boardCore.simplify(done.stroke.points) };
            commit(() => {
                state.strokes.push(stroke);
                if (state.strokes.length > boardCore.MAX_STROKES) state.strokes.shift();
            });
            return;
        }
        // Ficha o goma: el estado ya cambió en vivo; sólo falta guardarlo y apuntar el deshacer
        if (snapshot() !== done.before) {
            pushUndo(done.before);
            save();
        }
        render();
    }

    function handlePointerCancel(event) {
        if (!gesture || event.pointerId !== gesture.id) return;
        if (gesture.before) state = boardCore.sanitizeBoard(JSON.parse(gesture.before), modalityId);
        gesture = null;
        el.live.toggleAttribute('hidden', true);
        render();
    }

    // ---------------------------------------------------------------------
    // Descarga en PNG
    // ---------------------------------------------------------------------

    /**
     * Copia el SVG con los estilos calculados en línea (fuera de la página las
     * clases y los var() no existen) y lo rasteriza en un canvas.
     */
    function downloadPng() {
        const clone = el.svg.cloneNode(true);
        const sources = [el.svg, ...el.svg.querySelectorAll('*')];
        const targets = [clone, ...clone.querySelectorAll('*')];
        sources.forEach((node, i) => {
            const computed = getComputedStyle(node);
            const style = EXPORT_STYLES.map((prop) => `${prop}:${computed.getPropertyValue(prop)}`).join(';');
            targets[i].setAttribute('style', style);
            targets[i].removeAttribute('class');
        });
        clone.setAttribute('width', geometry.width * PNG_SCALE);
        clone.setAttribute('height', geometry.height * PNG_SCALE);
        qsa('title', clone).forEach((node) => node.remove());

        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
        const image = new Image();
        image.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = geometry.width * PNG_SCALE;
            canvas.height = geometry.height * PNG_SCALE;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = getComputedStyle(document.body).getPropertyValue('--color-surface').trim() || '#FFFFFF';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
            URL.revokeObjectURL(url);
            const link = document.createElement('a');
            link.href = canvas.toDataURL('image/png');
            link.download = `${t('board.fileName')}-${new Date().toISOString().slice(0, 10)}.png`;
            document.body.append(link);
            link.click();
            link.remove();
        };
        image.onerror = () => {
            URL.revokeObjectURL(url);
            VP.feedback.toast(t('board.downloadError'), { type: 'error' });
        };
        image.src = url;
    }

    // ---------------------------------------------------------------------
    // Inicialización
    // ---------------------------------------------------------------------

    function open() {
        VP.router.go('vista-pizarra');
    }

    // ---------------------------------------------------------------------
    // Pantalla completa
    // ---------------------------------------------------------------------

    const isExpanded = () => el.panel.classList.contains('board--expanded');

    /** Texto, icono y estado del botón ⛶ según el modo. */
    function renderExpandButton() {
        const expanded = isExpanded();
        el.expandLabel.textContent = t(expanded ? 'board.collapse' : 'board.expand');
        el.expandIcon.textContent = expanded ? '✕' : '⛶';
        el.expand.title = t(expanded ? 'board.collapseHint' : 'board.expandHint');
        el.expand.setAttribute('aria-pressed', String(expanded));
    }

    /**
     * Activa o quita la capa de pantalla completa. Los selectores CSS son de una
     * sola clase, así que cada pieza recibe su modificador y lo que sobra
     * (título, carriles de scroll) se oculta con `hidden`.
     * @param {boolean} expanded
     */
    function setExpanded(expanded) {
        el.panel.classList.toggle('board--expanded', expanded);
        el.stage.classList.toggle('court-stage--fill', expanded);
        el.zone.classList.toggle('board__zone--fill', expanded);
        el.svg.classList.toggle('board__surface--fill', expanded);
        // Menos aire entre filas y acciones en iconos: cada píxel de alto es cancha
        el.panel.classList.toggle('gap-3', !expanded);
        el.panel.classList.toggle('gap-2', expanded);
        el.actions.classList.toggle('board__actions--compact', expanded);
        // Herramientas y colores en una fila; si se pidió un tamaño mayor, manda el tamaño elegido
        el.tools.classList.toggle('btn-group-sm', expanded && size === 'm');
        qsa('.board__action-label', el.actions).forEach((label) => {
            label.hidden = expanded;
        });
        el.intro.hidden = expanded;
        qsa('.scroll-rail', el.stage).forEach((rail) => {
            rail.hidden = expanded;
        });
        VP.views.boardPlays.setCompact(expanded);
        renderExpandButton();
    }

    // ---------------------------------------------------------------------
    // Modo: dibujar o jugadas animadas
    // ---------------------------------------------------------------------

    /**
     * Muestra lo del modo activo. Se llama al cambiar de modo y cada vez que se rehace la
     * superficie (cambio de modalidad), porque la capa de las jugadas vive dentro del SVG.
     */
    function applyMode() {
        const plays = mode === 'plays';
        qsa('[data-board-mode]', el.view).forEach((node) => {
            node.hidden = node.dataset.boardMode !== mode;
        });
        qsa('input[name="boardMode"]', el.view).forEach((input) => {
            input.checked = input.value === mode;
        });
        el.strokes.toggleAttribute('hidden', plays);
        el.tokens.toggleAttribute('hidden', plays);
        el.svg.classList.toggle('board__surface--plays', plays);
        if (plays) {
            gesture = null;
            el.live.toggleAttribute('hidden', true);
            // Una jugada propia nueva empieza con las fichas donde están en la pizarra
            VP.views.boardPlays.activate({ svg: el.svg, modalityId, size, getTokens: () => state.tokens.map((token) => ({ ...token })) });
        } else {
            VP.views.boardPlays.deactivate();
        }
    }

    /** @param {'draw'|'plays'} next */
    function setMode(next) {
        mode = next === 'plays' ? 'plays' : 'draw';
        applyMode();
    }

    // ---------------------------------------------------------------------
    // Tamaño de botones y fichas («A A A»)
    // ---------------------------------------------------------------------

    /**
     * Aplica un tamaño: el CSS escala botones, colores y temas con `--board-scale`
     * (board--size-l / board--size-xl) y las fichas se escalan en el SVG.
     * @param {string} value 'm' | 'l' | 'xl'
     */
    function applySize(value) {
        size = boardCore.normalizeSize(value);
        el.panel.classList.toggle('board--size-l', size === 'l');
        el.panel.classList.toggle('board--size-xl', size === 'xl');
        qsa('input[name="boardSize"]', el.panel).forEach((input) => {
            input.checked = input.value === size;
        });
        el.tools.classList.toggle('btn-group-sm', isExpanded() && size === 'm');
        renderTokens();
        VP.views.boardPlays.setSize(size);
    }

    /** Botón ⛶: además de la capa fija pide la pantalla completa del navegador (oculta sus barras). */
    function toggleExpanded() {
        const expand = !isExpanded();
        setExpanded(expand);
        if (expand) {
            el.panel.requestFullscreen?.().catch(() => {}); // Sin soporte (iPhone) basta la capa fija
        } else if (document.fullscreenElement) {
            document.exitFullscreen().catch(() => {});
        }
    }

    function init() {
        el = {
            view: byId('vista-pizarra'),
            svg: byId('board-surface'),
            undo: byId('board-undo'),
            clear: byId('board-clear'),
            reset: byId('board-reset'),
            download: byId('board-download'),
            panel: byId('board-panel'),
            intro: qs('.board__intro', byId('board-panel')),
            stage: qs('.court-stage', byId('vista-pizarra')),
            zone: qs('.board__zone', byId('vista-pizarra')),
            actions: qs('.board__actions', byId('board-panel')),
            tools: qs('.board__toolbar .btn-group', byId('board-panel')),
            expand: byId('board-expand'),
            expandIcon: byId('board-expand-icon'),
            expandLabel: byId('board-expand-label')
        };
        loadModality(VP.activeModality.getId());

        el.svg.addEventListener('pointerdown', handlePointerDown);
        el.svg.addEventListener('pointermove', handlePointerMove);
        el.svg.addEventListener('pointerup', handlePointerUp);
        el.svg.addEventListener('pointercancel', handlePointerCancel);

        el.undo.addEventListener('click', undo);
        el.clear.addEventListener('click', clearDrawing);
        el.reset.addEventListener('click', resetTokens);
        el.download.addEventListener('click', downloadPng);
        byId('btn-board').addEventListener('click', open);
        el.expand.addEventListener('click', toggleExpanded);
        qsa('input[name="boardSize"]', el.panel).forEach((input) => {
            input.addEventListener('change', () => {
                applySize(input.value);
                VP.storage.saveBoardSize(size);
            });
        });
        qsa('input[name="boardMode"]', el.view).forEach((input) => {
            input.addEventListener('change', () => setMode(input.value));
        });
        // Esc del navegador (o girar el móvil, según el sistema) sale de su pantalla completa: quitar también la capa
        document.addEventListener('fullscreenchange', () => {
            if (!document.fullscreenElement && isExpanded()) setExpanded(false);
        });

        // Z / Ctrl+Z deshace mientras la pizarra está a la vista
        document.addEventListener('keydown', (event) => {
            if (VP.router.getCurrent() !== 'vista-pizarra' || VP.dom.isAnyModalOpen()) return;
            if (event.target instanceof Element && event.target.closest('input, textarea, select')) return;
            if (event.key === 'Escape' && isExpanded()) {
                event.preventDefault();
                setExpanded(false);
                return;
            }
            if (mode === 'draw' && (event.key === 'z' || event.key === 'Z')) {
                event.preventDefault();
                undo();
            }
        });

        // Las iniciales de las fichas dependen del partido en curso; una jugada animada no
        // sigue corriendo con la pizarra fuera de la vista
        VP.router.register('vista-pizarra', { onEnter: render, onLeave: VP.views.boardPlays.pause });
        VP.matchStore.subscribe((event) => {
            if (event === 'change' && VP.router.getCurrent() === 'vista-pizarra') renderTokens();
        });
        VP.i18n.onChange(() => {
            render();
            renderExpandButton();
        });
        VP.activeModality.onChange((id) => {
            gesture = null;
            loadModality(id);
            applyMode();
            render();
        });
        applySize(VP.storage.getBoardSize());
        applyMode();
        render();
        renderExpandButton();
    }

    VP.views = VP.views || {};
    VP.views.board = Object.freeze({ init, open });
})(window);

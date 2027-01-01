/**
 * @file board-editor.js
 * @description Editor de jugadas propias de la Pizarra (modo «🎬 Jugadas» → «➕ Nueva» / «✏️ Editar»).
 *
 * El entrenador arma la jugada paso a paso: en cada paso arrastra a los jugadores y el balón
 * (o toca la cancha para llevar el balón) a donde estarán en ese momento. Cada paso es un toque:
 * lo hace el jugador más cercano al balón con el gesto que toca por el orden de toques, o el
 * que se elija en «Toca el balón» y «Gesto». Si en el último paso nadie toca el balón, ahí bota.
 * Al guardar vuelve al reproductor con la jugada elegida y la reproduce.
 *
 *  - Sobre la cancha: las fichas del paso (se arrastran), en tenue dónde estaban en el paso
 *    anterior con una línea hasta donde van, el recorrido del balón hasta este paso, un aro en
 *    quien toca con el emoji de su gesto y una ✕ si bota.
 *  - Debajo: ◀️ «Paso N de M» ▶️, ➕ Paso (copia las posiciones de este), 🗑️, ↩️ Deshacer, quién
 *    toca y con qué gesto, la explicación del paso y 💾 Guardar / Cancelar.
 *  - «🎤 Dictar con IA» (js/views/board-voice.js): la jugada contada por voz vuelve de la IA como
 *    JSON y sustituye a la del editor (↩️ la recupera).
 *
 * Los datos y las reglas (quién toca, gesto, tiempos) están en core/custom-plays.js; esta vista
 * sólo pinta y escucha. board-plays.js la abre y le presta el SVG de la pizarra.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId } = VP.dom;
    const { t } = VP.i18n;
    const customPlays = VP.customPlays;
    const boardCore = VP.board;
    const { svgEl } = VP.courtSvg;
    const { SKILLS, SKILL_COLOR_COUNT } = VP.constants;

    /** Instantáneas para deshacer. */
    const MAX_UNDO = 100;

    /** Lo que puede moverse el dedo (unidades de pizarra, 10 = 1 m) y seguir siendo un toque. */
    const TAP_SLOP = 1.5;

    /** Al tocar a un jugador, el balón queda a esta distancia por delante de él, hacia la red (m). */
    const TAP_BALL_AHEAD = 0.5;

    const state = {
        open: false,
        svg: null,
        geometry: null,
        modalityId: null,
        size: 'm',
        compact: false,
        /** Jugada que se edita (formato de custom-plays) y cómo estaba al abrir. */
        draft: null,
        initial: '',
        isNew: true,
        index: 0,
        undo: [],
        /** Arrastre en curso: { pointer, id, dx, dy, before }. */
        drag: null,
        /** Campo de texto en el que se está escribiendo: una sola instantánea por racha de teclas. */
        typing: null,
        onClose: null
    };

    let el = {};
    let layer = null;

    const r2 = (n) => Math.round(n * 100) / 100;
    const skillColor = (key) => (Math.max(0, SKILLS.findIndex((s) => s.key === key)) % SKILL_COLOR_COUNT) + 1;
    const skillEmoji = (key) => SKILLS.find((s) => s.key === key)?.emoji || '';
    const teamClass = (id) => id[0].toLowerCase();

    const step = () => state.draft.steps[state.index];
    const toBoard = (meters) => customPlays.toBoard(meters, state.geometry);
    const snapshot = () => JSON.stringify({ draft: state.draft, index: state.index });
    const rosterIds = () => Object.keys(state.draft.steps[0].players);

    // ---------------------------------------------------------------------
    // Capa SVG
    // ---------------------------------------------------------------------

    function tokenNode(id, at, className) {
        const group = svgEl('g', { transform: boardCore.tokenTransform(at, state.size), 'data-edit': id }, className);
        const title = svgEl('title');
        title.textContent = id === 'ball' ? t('board.ball') : id;
        if (id === 'ball') {
            group.append(title, svgEl('circle', { r: 3.6 }, 'board__ball'), svgEl('path', { d: 'M-3.6 0Q0 -2 3.6 0M0 -3.6Q-1.6 0 0 3.6' }, 'board__ball-seam'));
            return group;
        }
        const label = svgEl('text', { y: 0.4, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, 'board__token-label');
        label.textContent = id;
        group.append(title, svgEl('circle', { r: 6 }, `board__token-body board__token-body--${teamClass(id)}`), label);
        return group;
    }

    /** Recorrido del balón de los pasos anteriores (tenue) y el del último tramo (marcado). */
    function ballTrace() {
        const points = state.draft.steps.slice(0, state.index + 1).map((item) => toBoard(item.ball));
        const trace = svgEl('path', { d: points.map((p, i) => `${i ? 'L' : 'M'}${r2(p.x)} ${r2(p.y)}`).join('') }, 'editor__trace');
        const nodes = [trace];
        if (points.length > 1) {
            const [from, to] = points.slice(-2);
            nodes.push(svgEl('line', { x1: r2(from.x), y1: r2(from.y), x2: r2(to.x), y2: r2(to.y) }, 'editor__path'));
        }
        return nodes;
    }

    /** Dónde estaban en el paso anterior y una línea hasta donde van (sólo los que se mueven). */
    function ghosts() {
        if (state.index === 0) return [];
        const previous = state.draft.steps[state.index - 1];
        const current = step();
        const nodes = [];
        rosterIds().forEach((id) => {
            const from = toBoard(previous.players[id]);
            const to = toBoard(current.players[id]);
            if (Math.hypot(from.x - to.x, from.y - to.y) < 1) return;
            nodes.push(svgEl('line', { x1: r2(from.x), y1: r2(from.y), x2: r2(to.x), y2: r2(to.y) }, `editor__move editor__move--${teamClass(id)}`));
            const ghost = svgEl('g', { transform: boardCore.tokenTransform(from, state.size) }, 'editor__ghost');
            const label = svgEl('text', { y: 0.4, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, 'board__token-label');
            label.textContent = id;
            ghost.append(svgEl('circle', { r: 6 }, `board__token-body board__token-body--${teamClass(id)}`), label);
            nodes.push(ghost);
        });
        return nodes;
    }

    /** Aro y gesto en quien toca el balón, o ✕ si en este paso bota. */
    function touchMarks(resolved) {
        const { by, skill, landing } = resolved;
        const scale = boardCore.SIZES[state.size] || 1;
        if (landing) {
            const at = toBoard(step().ball);
            return [svgEl('path', { d: 'M-4 -4L4 4M-4 4L4 -4', transform: `translate(${r2(at.x)} ${r2(at.y)}) scale(${scale})` }, 'editor__landing')];
        }
        if (!by) return [];
        const at = toBoard(step().players[by]);
        const ring = svgEl('circle', { cx: r2(at.x), cy: r2(at.y), r: r2(8.6 * scale) }, 'editor__ring');
        const badge = svgEl('g', { transform: `translate(${r2(at.x + 6.6 * scale)} ${r2(at.y - 6.6 * scale)}) scale(${scale})` }, `plays__skill plays__skill--c${skillColor(skill)}`);
        const emoji = svgEl('text', { y: 0.5, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, 'plays__skill-emoji');
        emoji.textContent = skillEmoji(skill);
        badge.append(svgEl('circle', { r: 4.2 }, 'plays__skill-dot'), emoji);
        return [ring, badge];
    }

    /** Vuelve a pintar la capa entera (son pocas piezas: así no hay nada que sincronizar). */
    function renderLayer() {
        if (!state.open || !state.svg) return;
        if (!layer) {
            layer = svgEl('g', {}, 'editor__layer');
            state.svg.append(layer);
        }
        const resolved = customPlays.resolveSteps(state.draft)[state.index];
        const current = step();
        const tokens = rosterIds().map((id) => tokenNode(id, toBoard(current.players[id]), state.drag?.id === id ? 'board__token board__token--dragging' : 'board__token'));
        const ball = tokenNode('ball', toBoard(current.ball), state.drag?.id === 'ball' ? 'board__token board__token--dragging' : 'board__token');
        layer.replaceChildren(...ghosts(), ...ballTrace(), ...touchMarks(resolved), ...tokens, ball);
    }

    // ---------------------------------------------------------------------
    // Controles
    // ---------------------------------------------------------------------

    function option(value, label, selected) {
        const node = document.createElement('option');
        node.value = value;
        node.textContent = label;
        node.selected = selected;
        return node;
    }

    /** Lo que haría «Automático» en este paso (aunque se haya elegido otra cosa). */
    function autoOf(field) {
        return customPlays.resolveSteps(customPlays.updateStep(state.draft, state.index, { [field]: 'auto' }))[state.index];
    }

    function renderControls() {
        if (!state.open) return;
        const { steps } = state.draft;
        const current = step();
        const resolved = customPlays.resolveSteps(state.draft)[state.index];

        el.count.textContent = t('plays.editor.step', { current: state.index + 1, total: steps.length });
        el.prev.disabled = state.index === 0;
        el.next.disabled = state.index === steps.length - 1;
        el.add.disabled = steps.length >= customPlays.MAX_STEPS;
        el.remove.disabled = steps.length <= 1;
        el.undo.disabled = state.undo.length === 0;

        // Quién toca: automático (diciendo a quién le toca), cada jugador o nadie
        const autoBy = autoOf('by').by;
        el.touch.replaceChildren(
            option('auto', autoBy ? t('plays.editor.touchAuto', { player: autoBy }) : t('plays.editor.touchAutoNone'), current.by === 'auto'),
            ...rosterIds().map((id) => option(id, id, current.by === id)),
            option('none', t('plays.editor.touchNone'), current.by === 'none')
        );

        // Gesto: automático (diciendo cuál sale) o uno de SKILLS; sin nadie que toque no hay gesto
        const autoSkill = autoOf('skill').skill;
        el.skill.replaceChildren(
            option('auto', autoSkill ? t('plays.editor.skillAuto', { skill: VP.i18n.skill(autoSkill) }) : t('plays.editor.skillAutoNone'), current.skill === 'auto'),
            ...SKILLS.map((skill) => option(skill.key, `${skill.emoji} ${VP.i18n.skill(skill.key)}`, current.skill === skill.key))
        );
        el.skill.disabled = !resolved.by;

        if (resolved.by) el.info.textContent = t('plays.editor.infoTouch', { emoji: skillEmoji(resolved.skill), player: resolved.by, skill: VP.i18n.skill(resolved.skill) });
        else el.info.textContent = t(resolved.landing ? 'plays.editor.infoLanding' : 'plays.editor.infoFly');

        // Sin pisar lo que se está escribiendo
        if (document.activeElement !== el.text) el.text.value = current.text || '';
        if (document.activeElement !== el.name) el.name.value = state.draft.name || '';
    }

    function renderTitle() {
        el.title.textContent = t(state.isNew ? 'plays.editor.titleNew' : 'plays.editor.titleEdit');
        applyCompact();
    }

    /**
     * En pantalla completa sólo quedan los pasos, quién toca, el gesto y guardar: título, «🎤 Dictar
     * con IA», nombre, ayuda, la línea de quién toca (ya se ve en la cancha) y la explicación se quitan, las
     * etiquetas quedan para los lectores de pantalla y los botones se achican.
     */
    function applyCompact() {
        const { compact } = state;
        [el.title, el.voice, el.name, el.hint, el.info, el.text].forEach((node) => {
            node.hidden = compact;
        });
        el.labels.forEach((label) => label.classList.toggle('visually-hidden', compact));
        el.buttons.forEach((button) => button.classList.toggle('editor__btn--sm', compact));
        el.actions.forEach((button) => button.classList.toggle('btn-sm', compact));
        el.addName.hidden = compact;
    }

    function render() {
        renderLayer();
        renderControls();
    }

    // ---------------------------------------------------------------------
    // Cambios (cada uno deja una instantánea para deshacer)
    // ---------------------------------------------------------------------

    function pushUndo(before) {
        state.undo.push(before);
        if (state.undo.length > MAX_UNDO) state.undo.shift();
    }

    /** Aplica un cambio a la jugada con su deshacer. */
    function change(mutator) {
        state.typing = null;
        const before = snapshot();
        mutator();
        if (snapshot() !== before) pushUndo(before);
        render();
    }

    function undo() {
        const previous = state.undo.pop();
        if (!previous) return;
        state.typing = null;
        ({ draft: state.draft, index: state.index } = JSON.parse(previous));
        render();
    }

    /**
     * Jugada que llega de «🎤 Dictar con IA»: sustituye a la del editor conservando su id, su fecha
     * de creación y el nombre escrito (si no hay, el que propone la IA). Se deshace con ↩️.
     * @param {Object} play Jugada reparada (core/ai-plays.js).
     * @param {string[]} warnings Avisos ya traducidos de lo que se tuvo que corregir.
     */
    function loadFromVoice(play, warnings) {
        if (!state.open) return;
        change(() => {
            state.draft = { ...play, id: state.draft.id, createdAt: state.draft.createdAt, name: state.draft.name || play.name };
            state.index = 0;
        });
        el.name.value = state.draft.name;
        const message = [t('plays.voice.loaded', { count: state.draft.steps.length }), ...warnings].join(' ');
        VP.feedback.toast(message, { type: warnings.length ? 'warning' : 'success' });
    }

    function openVoice() {
        if (!state.open) return;
        VP.views.boardVoice.open({ modalityId: state.modalityId, start: state.draft.steps[0], onLoad: loadFromVoice });
    }

    function goTo(index) {
        state.typing = null;
        state.index = Math.min(state.draft.steps.length - 1, Math.max(0, index));
        render();
    }

    /** Mueve una ficha del paso en curso a un punto en unidades de pizarra. */
    function moveToken(id, point) {
        const [x, y] = boardCore.clampPoint(point, state.geometry);
        const meters = customPlays.toMeters({ x, y }, state.geometry);
        const current = step();
        const changes = id === 'ball' ? { ball: meters } : { players: { ...current.players, [id]: meters } };
        state.draft = customPlays.updateStep(state.draft, state.index, changes);
    }

    /** Escribir en un campo deja una sola instantánea por racha (no una por tecla). */
    function typed(field, mutator) {
        if (state.typing !== field) {
            pushUndo(snapshot());
            state.typing = field;
        }
        mutator();
        el.undo.disabled = false;
    }

    // ---------------------------------------------------------------------
    // Puntero: arrastrar fichas o llevar el balón tocando la cancha
    // ---------------------------------------------------------------------

    function toPoint(event) {
        const matrix = state.svg.getScreenCTM();
        if (!matrix) return { x: 0, y: 0 };
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        return { x: point.x, y: point.y };
    }

    function handlePointerDown(event) {
        if (!state.open || state.drag || (event.pointerType === 'mouse' && event.button !== 0)) return;
        event.preventDefault();
        state.svg.setPointerCapture(event.pointerId);
        state.typing = null;
        const point = toPoint(event);
        const node = event.target instanceof Element ? event.target.closest('[data-edit]') : null;
        const before = snapshot();
        if (node) {
            const id = node.dataset.edit;
            const at = toBoard(id === 'ball' ? step().ball : step().players[id]);
            state.drag = { pointer: event.pointerId, id, dx: at.x - point.x, dy: at.y - point.y, start: point, moved: false, before };
        } else {
            // Tocar la cancha lleva el balón ahí (y se puede seguir arrastrando)
            state.drag = { pointer: event.pointerId, id: 'ball', dx: 0, dy: 0, start: point, moved: true, before };
            moveToken('ball', point);
        }
        render();
    }

    /**
     * Tocar a un jugador sin arrastrarlo le da el balón: medio metro por delante, hacia la red,
     * para que no tape su inicial (y así es él quien lo toca en este paso).
     */
    function giveBall(id) {
        const at = step().players[id];
        const netY = VP.modality.courtMeters(state.modalityId).length / 2;
        const ahead = at[1] < netY ? TAP_BALL_AHEAD : -TAP_BALL_AHEAD;
        state.draft = customPlays.updateStep(state.draft, state.index, { ball: [at[0], Math.round((at[1] + ahead) * 100) / 100] });
    }

    function handlePointerMove(event) {
        const { drag } = state;
        if (!drag || event.pointerId !== drag.pointer) return;
        const point = toPoint(event);
        // Hasta que el dedo se aleja un poco es un toque, no un arrastre
        if (!drag.moved && Math.hypot(point.x - drag.start.x, point.y - drag.start.y) < TAP_SLOP) return;
        drag.moved = true;
        moveToken(drag.id, { x: point.x + drag.dx, y: point.y + drag.dy });
        renderLayer();
    }

    function handlePointerUp(event) {
        const { drag } = state;
        if (!drag || event.pointerId !== drag.pointer) return;
        state.drag = null;
        if (!drag.moved && drag.id !== 'ball') giveBall(drag.id);
        if (snapshot() !== drag.before) pushUndo(drag.before);
        render();
    }

    function handlePointerCancel(event) {
        const { drag } = state;
        if (!drag || event.pointerId !== drag.pointer) return;
        state.drag = null;
        ({ draft: state.draft, index: state.index } = JSON.parse(drag.before));
        render();
    }

    const LISTENERS = [
        ['pointerdown', handlePointerDown],
        ['pointermove', handlePointerMove],
        ['pointerup', handlePointerUp],
        ['pointercancel', handlePointerCancel]
    ];

    /** Pinta sobre un SVG y escucha sus punteros (board-view ignora los suyos fuera de «Dibujar»). */
    function attach(svg, geometry) {
        detach();
        state.svg = svg;
        state.geometry = geometry;
        LISTENERS.forEach(([type, handler]) => svg.addEventListener(type, handler));
        svg.classList.add('board__surface--editing');
        renderTitle();
        render();
    }

    /** Quita la capa y los punteros del SVG (la jugada a medio hacer se conserva). */
    function detach() {
        state.drag = null;
        layer?.remove();
        layer = null;
        if (!state.svg) return;
        LISTENERS.forEach(([type, handler]) => state.svg.removeEventListener(type, handler));
        state.svg.classList.remove('board__surface--editing');
        state.svg = null;
    }

    // ---------------------------------------------------------------------
    // Abrir, guardar y cerrar
    // ---------------------------------------------------------------------

    /**
     * Abre el editor.
     * @param {Object} options
     * @param {SVGSVGElement} options.svg SVG de la pizarra.
     * @param {Object} options.geometry `VP.board.getGeometry(modalidad)`.
     * @param {string} options.modalityId
     * @param {string} options.size Tamaño «A A A».
     * @param {boolean} options.compact Pantalla completa.
     * @param {Object|null} options.play Jugada propia a editar (null = nueva).
     * @param {Array} options.tokens Fichas de la pizarra: el primer paso de una jugada nueva.
     * @param {(savedId: string|null) => void} options.onClose Al guardar (con su id) o cancelar.
     */
    function open({ svg, geometry, modalityId, size, compact, play, tokens, onClose }) {
        state.modalityId = modalityId;
        state.size = boardCore.normalizeSize(size);
        state.compact = Boolean(compact);
        state.isNew = !play;
        const source = play
            ? JSON.parse(JSON.stringify(play))
            : customPlays.createPlay({ id: VP.utils.createId('play'), modality: modalityId, tokens, geometry, now: Date.now() });
        // Reparada: todos los jugadores de la modalidad y posiciones dentro de la superficie
        state.draft = customPlays.sanitizePlay(source, modalityId);
        state.initial = JSON.stringify(state.draft);
        state.index = 0;
        state.undo = [];
        state.typing = null;
        state.onClose = onClose;
        state.open = true;
        el.name.value = state.draft.name;
        el.text.value = '';
        attach(svg, geometry);
        // El botón pulsado se oculta: el foco pasa al título (al nombre no, que en el móvil abre el teclado)
        el.title.focus({ preventScroll: true });
    }

    /** Cierra sin avisar a board-plays (lo usa él mismo al cambiar de modalidad). */
    function close() {
        VP.views.boardVoice.reset();
        detach();
        state.open = false;
        state.draft = null;
        state.undo = [];
    }

    function finish(savedId) {
        const callback = state.onClose;
        close();
        callback?.(savedId);
    }

    const isDirty = () => state.open && JSON.stringify(state.draft) !== state.initial;

    async function cancel() {
        if (isDirty()) {
            const ok = await VP.feedback.confirm({
                title: t('plays.editor.discardTitle'),
                message: t('plays.editor.discardMessage'),
                confirmLabel: t('plays.editor.discardConfirm'),
                danger: true
            });
            if (!ok) return;
        }
        finish(null);
    }

    function save() {
        if (state.draft.steps.length < 2) {
            VP.feedback.toast(t('plays.editor.needSteps'), { type: 'warning' });
            return;
        }
        const { modalityId } = state;
        const list = customPlays.sanitizeList(VP.storage.getCustomPlays(modalityId), modalityId);
        const position = list.findIndex((item) => item.id === state.draft.id);
        const number = position >= 0 ? position + 1 : list.length + 1;
        const name = el.name.value.trim() || t('plays.defaultName', { number });
        const play = customPlays.sanitizePlay({ ...state.draft, name, updatedAt: Date.now() }, modalityId);
        const result = customPlays.upsert(list, play);
        if (!result.ok) {
            VP.feedback.toast(t('plays.editor.tooMany', { max: customPlays.MAX_PLAYS }), { type: 'error' });
            return;
        }
        if (!VP.storage.saveCustomPlays(result.list, modalityId)) {
            VP.feedback.toast(t('plays.editor.notSaved'), { type: 'error' });
            return;
        }
        VP.feedback.toast(t('plays.editor.saved'), { type: 'success' });
        finish(play.id);
    }

    function init() {
        el = {
            title: byId('editor-title'),
            voice: byId('editor-voice'),
            name: byId('editor-name'),
            hint: byId('editor-head').querySelector('.editor__hint'),
            count: byId('editor-count'),
            prev: byId('editor-prev'),
            next: byId('editor-next'),
            add: byId('editor-add'),
            remove: byId('editor-remove'),
            undo: byId('editor-undo'),
            info: byId('editor-info'),
            touch: byId('editor-touch'),
            skill: byId('editor-skill'),
            text: byId('editor-text'),
            save: byId('editor-save'),
            cancel: byId('editor-cancel'),
            labels: [...byId('editor-foot').querySelectorAll('.editor__label')],
            buttons: [...byId('editor-foot').querySelectorAll('.editor__btn')],
            actions: [...byId('editor-foot').querySelectorAll('.editor__action')],
            addName: byId('editor-foot').querySelector('.editor__btn-name')
        };
        el.title.tabIndex = -1;

        el.prev.addEventListener('click', () => goTo(state.index - 1));
        el.next.addEventListener('click', () => goTo(state.index + 1));
        el.add.addEventListener('click', () => change(() => {
            const before = state.draft.steps.length;
            state.draft = customPlays.addStep(state.draft, state.index);
            if (state.draft.steps.length > before) state.index += 1;
        }));
        el.remove.addEventListener('click', () => change(() => {
            state.draft = customPlays.removeStep(state.draft, state.index);
            state.index = Math.min(state.index, state.draft.steps.length - 1);
        }));
        el.undo.addEventListener('click', undo);
        el.touch.addEventListener('change', () => change(() => {
            state.draft = customPlays.updateStep(state.draft, state.index, { by: el.touch.value });
        }));
        el.skill.addEventListener('change', () => change(() => {
            state.draft = customPlays.updateStep(state.draft, state.index, { skill: el.skill.value });
        }));
        el.text.addEventListener('input', () => typed('text', () => {
            state.draft = customPlays.updateStep(state.draft, state.index, { text: el.text.value.slice(0, customPlays.MAX_TEXT) });
        }));
        el.name.addEventListener('input', () => typed('name', () => {
            state.draft = { ...state.draft, name: el.name.value.slice(0, customPlays.MAX_NAME) };
        }));
        el.voice.addEventListener('click', openVoice);
        el.save.addEventListener('click', save);
        el.cancel.addEventListener('click', cancel);

        // Z deshace mientras se edita (fuera de los campos de texto, que tienen su propio deshacer)
        document.addEventListener('keydown', (event) => {
            if (!state.open || !state.svg || VP.router.getCurrent() !== 'vista-pizarra' || VP.dom.isAnyModalOpen()) return;
            if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) return;
            if (event.key === 'z' || event.key === 'Z') {
                event.preventDefault();
                undo();
            }
        });

        VP.i18n.onChange(() => {
            if (!state.open) return;
            renderTitle();
            render();
        });
    }

    VP.views = VP.views || {};
    VP.views.boardEditor = Object.freeze({
        init,
        open,
        close,
        attach,
        detach,
        isOpen: () => state.open,
        /** Tamaño «A A A»: las fichas del editor crecen igual que las de la pizarra. */
        setSize(size) {
            state.size = boardCore.normalizeSize(size);
            renderLayer();
        },
        /** En pantalla completa el editor se compacta: cada píxel es cancha. */
        setCompact(compact) {
            state.compact = Boolean(compact);
            applyCompact();
        }
    });
})(window);

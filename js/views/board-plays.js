/**
 * @file board-plays.js
 * @description Modo «Jugadas» de la Pizarra: jugadas básicas animadas y explicadas paso a paso,
 * y las jugadas propias que arma el entrenador.
 *
 *  - Selector con dos grupos: «Jugadas básicas» (core/plays.js, por ahora de playa 2×2) y «Mis
 *    jugadas» (core/custom-plays.js, guardadas por modalidad en `voley-plays`).
 *  - ➕ Nueva abre el editor (board-editor.js) con las fichas de la pizarra en su sitio; ✏️ Editar
 *    y 🗑️ Borrar sólo aparecen con una jugada propia elegida.
 *  - La jugada se ve con el reproductor compartido (ui/play-player.js): jugadores que miran al
 *    balón, gesto con su emoji y color, balón con sombra, trayectoria, paso en curso con su
 *    explicación, barra de tiempo y velocidad. Debajo, quién es quién (sólo en las básicas).
 *
 * board-view.js decide cuándo se ve (activate / deactivate) y le presta su SVG: el reproductor
 * y el editor le añaden su propia capa y la quitan al salir.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId } = VP.dom;
    const { escapeHtml } = VP.utils;
    const { t } = VP.i18n;
    const playsCore = VP.plays;
    const customPlays = VP.customPlays;
    const boardCore = VP.board;
    const { SKILLS } = VP.constants;

    /** Valor de cada opción del selector: «basic:k1Cross» o «mine:play_…». */
    const BASIC = 'basic:';
    const MINE = 'mine:';

    const state = {
        active: false,
        svg: null,
        modalityId: null,
        geometry: null,
        size: 'm',
        compact: false,
        /** Jugadas básicas de la modalidad. */
        basics: [],
        /** Jugadas propias guardadas (formato de custom-plays) y ya convertidas al del reproductor. */
        mine: [],
        minePlays: [],
        /** Valor del selector de la jugada en pantalla. */
        selected: null,
        /** Fichas de la pizarra (para empezar una jugada nueva donde están). */
        getTokens: null,
        editing: false
    };

    let el = {};
    let player = null;

    const skillEmoji = (key) => SKILLS.find((s) => s.key === key)?.emoji || '';

    // ---------------------------------------------------------------------
    // Jugadas disponibles
    // ---------------------------------------------------------------------

    /** Relee las jugadas de la modalidad (las propias, reparadas por si el guardado es antiguo o está dañado). */
    function loadLists() {
        state.basics = playsCore.list(state.modalityId);
        state.mine = customPlays.sanitizeList(VP.storage.getCustomPlays(state.modalityId), state.modalityId);
        state.minePlays = state.mine.map((play) => customPlays.toPlay(play));
    }

    /** Jugada del reproductor de un valor del selector (o null). */
    function playOf(value) {
        if (!value) return null;
        if (value.startsWith(BASIC)) return state.basics.find((play) => play.id === value.slice(BASIC.length)) || null;
        if (value.startsWith(MINE)) return state.minePlays.find((play) => play.id === value.slice(MINE.length)) || null;
        return null;
    }

    const valueOf = (play) => (play ? `${play.custom ? MINE : BASIC}${play.id}` : null);
    const currentPlay = () => playOf(state.selected);
    const currentCustom = () => {
        const play = currentPlay();
        return play?.custom ? state.mine.find((item) => item.id === play.id) || null : null;
    };

    /** Si lo elegido ya no existe (otra modalidad, jugada borrada), la primera que haya. */
    function ensureSelection() {
        if (playOf(state.selected)) return;
        state.selected = valueOf(state.basics[0] || state.minePlays[0] || null);
    }

    // ---------------------------------------------------------------------
    // Textos
    // ---------------------------------------------------------------------

    const itemKey = (play, key) => `plays.items.${play.id}.${key}`;

    /** Título del paso de una jugada propia: quién toca y con qué gesto, o el bote. */
    function customStepTitle(play, index) {
        const touch = play.ball[index];
        if (!touch) return '';
        if (touch.by) return t('plays.editor.infoTouch', { emoji: skillEmoji(touch.skill), player: touch.by, skill: VP.i18n.skill(touch.skill) });
        return index === play.ball.length - 1 && touch.at[2] === 0 ? t('plays.editor.infoLanding') : '';
    }

    /** Texto de cada paso para el reproductor. */
    function describe(play, index) {
        if (play.custom) return { title: customStepTitle(play, index), text: play.texts?.[index] || '' };
        return { title: t(itemKey(play, `phase${index + 1}`)), text: t(itemKey(play, `caption${index + 1}`)) };
    }

    const nameOf = (play) => play.name || t('plays.defaultName', { number: state.minePlays.indexOf(play) + 1 });

    function option(play, label) {
        const node = document.createElement('option');
        node.value = valueOf(play);
        node.textContent = label;
        node.selected = node.value === state.selected;
        return node;
    }

    function group(label, options) {
        const node = document.createElement('optgroup');
        node.label = label;
        node.append(...options);
        return node;
    }

    /** Selector, resumen, aviso, botones y quién es quién, en el idioma activo. */
    function renderTexts() {
        const play = currentPlay();
        const custom = Boolean(play?.custom);
        const groups = [];
        if (state.basics.length) {
            groups.push(group(t('plays.groupBasic'), state.basics.map((item, i) => option(item, t('plays.option', { number: i + 1, name: t(itemKey(item, 'name')) })))));
        }
        if (state.minePlays.length) groups.push(group(t('plays.groupMine'), state.minePlays.map((item) => option(item, nameOf(item)))));
        el.select.replaceChildren(...groups);

        el.select.hidden = !play;
        // El aviso «las básicas son de playa 2×2» sobra en cuanto hay alguna jugada que ver
        el.notice.hidden = Boolean(play);
        el.edit.hidden = !custom;
        el.remove.hidden = !custom;
        el.view.hidden = !play;
        el.summary.hidden = !play || state.compact;
        el.legend.hidden = !play || custom || state.compact;
        if (!play) return;

        el.summary.textContent = custom ? t('plays.customSummary', { count: play.phases.length }) : t(itemKey(play, 'summary'));
        if (!custom) {
            el.legend.innerHTML = play.players
                .map((item) => `<span class="plays__who" role="listitem"><span class="plays__dot plays__dot--${item.team.toLowerCase()}" aria-hidden="true"></span><strong class="plays__id">${escapeHtml(item.id)}</strong> ${escapeHtml(t(`plays.roles.${item.role}`))}</span>`)
                .join('');
        }
    }

    // ---------------------------------------------------------------------
    // Elegir, crear, editar y borrar
    // ---------------------------------------------------------------------

    /** Muestra la jugada elegida desde el principio (al elegirla a mano empieza sola). */
    function select(value, autoplay) {
        state.selected = value;
        ensureSelection();
        renderTexts();
        player.setPlay(currentPlay(), { autoplay });
    }

    /** Cambia entre el selector con el reproductor y el editor. */
    function showEditor(editing) {
        state.editing = editing;
        el.pick.hidden = editing;
        el.view.hidden = editing || !currentPlay();
        byId('editor-head').hidden = !editing;
        byId('editor-foot').hidden = !editing;
    }

    /** Abre el editor con una jugada propia (o una nueva si no se da). */
    function openEditor(custom) {
        player.detach();
        showEditor(true);
        const tokens = state.getTokens?.() || boardCore.defaultTokens(state.modalityId);
        VP.views.boardEditor.open({
            svg: state.svg,
            geometry: state.geometry,
            modalityId: state.modalityId,
            size: state.size,
            compact: state.compact,
            play: custom,
            tokens,
            count: state.mine.length,
            onClose: closeEditor
        });
    }

    /**
     * Vuelve del editor. Si se guardó, esa jugada queda elegida y se reproduce.
     * @param {string|null} savedId
     */
    function closeEditor(savedId) {
        showEditor(false);
        loadLists();
        if (savedId) state.selected = `${MINE}${savedId}`;
        ensureSelection();
        if (!state.active) return;
        player.attach(state.svg, state.geometry);
        select(state.selected, Boolean(savedId));
    }

    async function deleteCurrent() {
        const custom = currentCustom();
        if (!custom) return;
        const ok = await VP.feedback.confirm({
            title: t('plays.deleteTitle'),
            message: t('plays.deleteMessage', { name: nameOf(currentPlay()) }),
            confirmLabel: t('plays.deleteConfirm'),
            danger: true
        });
        if (!ok) return;
        const list = customPlays.removePlay(state.mine, custom.id);
        if (!VP.storage.saveCustomPlays(list, state.modalityId)) {
            VP.feedback.toast(t('plays.editor.notSaved'), { type: 'error' });
            return;
        }
        loadLists();
        state.selected = valueOf(state.minePlays[0] || null);
        select(state.selected, false);
        VP.feedback.toast(t('plays.deleted'), { type: 'success' });
    }

    // ---------------------------------------------------------------------
    // API para board-view.js
    // ---------------------------------------------------------------------

    /**
     * Muestra el modo «Jugadas» sobre el SVG de la pizarra (al entrar en el modo y cada vez
     * que la pizarra rehace su superficie, p. ej. al cambiar de modalidad).
     * @param {{svg: SVGSVGElement, modalityId: string, size: string, getTokens?: () => Array}} options
     */
    function activate({ svg, modalityId, size, getTokens }) {
        const sameModality = modalityId === state.modalityId;
        state.active = true;
        state.svg = svg;
        state.size = boardCore.normalizeSize(size);
        state.modalityId = modalityId;
        state.geometry = boardCore.getGeometry(modalityId);
        state.getTokens = getTokens || null;
        player.setSize(state.size);

        // Una jugada a medio hacer se conserva al pasar por «Dibujar», pero no al cambiar de modalidad
        if (state.editing && sameModality && VP.views.boardEditor.isOpen()) {
            VP.views.boardEditor.attach(svg, state.geometry);
            return;
        }
        if (state.editing) {
            VP.views.boardEditor.close();
            showEditor(false);
        }
        loadLists();
        ensureSelection();
        player.attach(svg, state.geometry);
        select(state.selected, false);
    }

    /** Sale del modo: para la animación y quita las capas del SVG (el editor guarda su borrador). */
    function deactivate() {
        state.active = false;
        player?.detach();
        if (state.editing) VP.views.boardEditor.detach();
    }

    const pause = () => player?.pause();

    /** Tamaño «A A A» de la pizarra: las fichas y el balón crecen igual que en el modo dibujo. */
    function setSize(size) {
        state.size = boardCore.normalizeSize(size);
        player?.setSize(state.size);
        VP.views.boardEditor.setSize(state.size);
    }

    /** En pantalla completa se quitan el resumen y quién es quién: cada píxel es cancha. */
    function setCompact(compact) {
        state.compact = compact;
        player?.setCompact(compact);
        VP.views.boardEditor.setCompact(compact);
        if (state.active && !state.editing) renderTexts();
    }

    function init() {
        el = {
            pick: byId('plays-pick'),
            select: byId('plays-select'),
            summary: byId('plays-summary'),
            notice: byId('plays-notice'),
            create: byId('plays-new'),
            edit: byId('plays-edit'),
            remove: byId('plays-delete'),
            view: byId('plays-view'),
            legend: byId('plays-legend')
        };

        player = VP.playPlayer.create({
            controls: byId('plays-player'),
            prefix: 'plays',
            describe,
            titleOf: (item) => (item.role && item.role !== 'custom' ? `${item.id} · ${t(`plays.roles.${item.role}`)}` : item.id)
        });

        el.select.addEventListener('change', () => select(el.select.value, true));
        el.create.addEventListener('click', () => openEditor(null));
        el.edit.addEventListener('click', () => {
            const custom = currentCustom();
            if (custom) openEditor(custom);
        });
        el.remove.addEventListener('click', deleteCurrent);

        // Espacio reproduce o pausa; ← → se mueven medio segundo (no mientras se edita)
        document.addEventListener('keydown', (event) => {
            if (!state.active || state.editing || VP.router.getCurrent() !== 'vista-pizarra' || VP.dom.isAnyModalOpen()) return;
            player.handleKey(event);
        });

        VP.i18n.onChange(() => {
            if (!state.active || state.editing) return;
            renderTexts();
            player.refresh();
        });
    }

    VP.views = VP.views || {};
    VP.views.boardPlays = Object.freeze({ init, activate, deactivate, pause, setSize, setCompact });
})(window);

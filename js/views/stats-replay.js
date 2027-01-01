/**
 * @file stats-replay.js
 * @description Tarjeta «🎬 Jugadas del partido» de Stats: cada punto anotado, reconstruido y
 * animado con el mismo reproductor que las jugadas de la Pizarra (ui/play-player.js).
 *
 *  - Lo anotado (quién hizo el punto o el error, con qué gesto, dónde cayó y, en Swipe, desde
 *    dónde golpeó) se dibuja tal cual; el saque, la recepción y las posiciones se deducen
 *    (core/rally-replay.js) y los tramos estimados se ven discontinuos.
 *  - ◀️ «Punto N de M» ▶️ con el set, el marcador y la acción; calidad de la reconstrucción
 *    (🟢 completa con Swipe, 🟡 parcial); aviso si lo anotado no cuadra con la caída; «Encadenar»
 *    pasa solo al siguiente punto al acabar; ⛶ lo lleva a pantalla completa.
 *  - Respeta los filtros de Stats (set, línea de tiempo, jugador, acción, gesto, minutos) y cada
 *    fila de la bitácora que se puede repetir lleva un 🎬 que la abre aquí.
 *
 * stats-view.js llama a `update()` en cada repintado y pregunta `indexOf()` al pintar la bitácora.
 * Sólo se reconstruye el punto que se ve: repintar durante la línea de tiempo sale barato.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, delegate, openModal, closeModal } = VP.dom;
    const { escapeHtml } = VP.utils;
    const { t } = VP.i18n;
    const rallyReplay = VP.rallyReplay;
    const boardCore = VP.board;
    const { drawCourtFor } = VP.courtSvg;

    const state = {
        config: null,
        /** Puntos que se pueden repetir, en orden: { point, server, key }. */
        list: [],
        /** Punto → su posición en `list` (los objetos de la bitácora filtrada de este repintado). */
        byPoint: new Map(),
        index: 0,
        /** Clave del punto en pantalla y su jugada (para no rehacerla si no cambió). */
        key: null,
        play: null,
        labels: {},
        chain: false
    };

    let el = {};
    let player = null;
    const geometry = boardCore.getGeometry(rallyReplay.MODALITY);

    /** Identifica un punto entre repintados (los objetos se copian al reconstruir el saque). */
    const keyOf = (point) =>
        [point.setNumber, point.pointNumber, point.jugadorId, point.tipoAccion, point.actionDetail, point.coordenadas?.x, point.coordenadas?.y, point.origen?.x, point.origen?.y, point.reception?.playerId, point.reception?.grade].join('|');

    const nameOf = (id) => (id && state.config?.[`p${id}`]) || id || '';

    // ---------------------------------------------------------------------
    // Textos de cada paso
    // ---------------------------------------------------------------------

    /** Variante de la explicación según los datos del paso (ver replay.caption.* en los diccionarios). */
    function captionKey(step, result) {
        const { code, params } = step;
        if (code === 'serve') return params.estimated ? 'serveEstimated' : 'serve';
        if (code === 'reception') {
            if (!params.setter) return 'receptionOnly';
            return Number.isInteger(params.grade) ? 'receptionGraded' : 'receptionEstimated';
        }
        if (code === 'ace') {
            if (result === 'deflect') return 'aceDeflect';
            return params.receiver ? 'aceReceiver' : 'ace';
        }
        return code;
    }

    /**
     * Título y explicación de un paso de un rally reconstruido (también los usa stats-patterns.js).
     * @param {Object} play Jugada de rallyReplay.buildRally.
     * @param {number} index Paso.
     * @param {(id:string) => string} names Nombre de cada jugador.
     */
    function describeStep(play, index, names) {
        const step = play.replay?.steps[index];
        if (!step) return { title: '', text: '' };
        const { params } = step;
        const values = {
            player: names(params.player),
            receiver: names(params.receiver),
            setter: names(params.setter),
            defender: names(params.defender),
            grade: params.grade,
            skill: params.skill ? VP.i18n.skill(params.skill) : '',
            result: params.result ? t(`replay.result.${params.result}`) : ''
        };
        return { title: t(`replay.phase.${step.code}`), text: t(`replay.caption.${captionKey(step, params.result)}`, values) };
    }

    const describe = (play, index) => describeStep(play, index, nameOf);

    // ---------------------------------------------------------------------
    // Pintado
    // ---------------------------------------------------------------------

    /** Reconstruye (si hace falta) y muestra el punto `state.index`. */
    function showCurrent({ autoplay = false, keepPlaying = false } = {}) {
        const item = state.list[state.index];
        if (!item) return;
        if (item.key !== state.key) {
            state.key = item.key;
            state.play = rallyReplay.buildRally(item.point, { server: item.server, index: state.index });
            player.setPlay(state.play, { autoplay, keepPlaying });
        } else if (autoplay) {
            player.restart();
            player.play({ scroll: false });
        }
        renderMeta();
    }

    function renderMeta() {
        const item = state.list[state.index];
        const { play } = state;
        if (!item || !play) return;
        const { point } = item;
        el.counter.textContent = t('replay.counter', { current: state.index + 1, total: state.list.length });
        el.summary.textContent = t('replay.summary', {
            set: point.setNumber || 1,
            score: point.marcadorMomento || '',
            player: nameOf(point.jugadorId),
            action: VP.i18n.describeAction(point)
        });
        el.summary.title = el.summary.textContent;
        el.prev.disabled = state.index === 0;
        el.next.disabled = state.index === state.list.length - 1;

        const { quality, consistent } = play.replay;
        el.quality.textContent = t(`replay.quality.${quality}`);
        el.quality.classList.toggle('replay__quality--full', quality === 'full');
        el.inconsistent.hidden = consistent;

        el.legend.innerHTML = play.players
            .map((item) => `<span class="plays__who" role="listitem"><span class="plays__dot plays__dot--${item.team.toLowerCase()}" aria-hidden="true"></span><strong class="plays__id">${escapeHtml(nameOf(item.id))}</strong> ${escapeHtml(t(`plays.roles.${item.role}`))}</span>`)
            .join('');
    }

    /** Sin puntos que repetir (o modalidad sin repetición): sólo el aviso. */
    function showEmpty(messageKey) {
        player.pause();
        state.list = [];
        state.byPoint = new Map();
        state.key = null;
        state.play = null;
        el.body.hidden = true;
        el.expand.hidden = true;
        el.empty.hidden = !messageKey;
        if (messageKey) el.empty.textContent = t(messageKey);
        if (el.dialog.open) closeModal(el.dialog);
    }

    /**
     * Pone al día la tarjeta con los puntos visibles de Stats.
     * @param {{config:Object, points:Array, visible:Array}|null} data `points`: bitácora COMPLETA con
     *        `servingTeam` (para deducir quién sacó); `visible`: los mismos objetos, ya filtrados.
     */
    function update(data) {
        if (!data?.config) {
            showEmpty(null);
            return;
        }
        const { config, points, visible } = data;
        state.config = config;
        if (VP.modality.idOf(config) !== rallyReplay.MODALITY) {
            showEmpty('replay.onlyBeach');
            return;
        }

        const servers = rallyReplay.inferServers(points);
        const position = new Map(points.map((point, i) => [point, i]));
        const list = visible
            .filter((point) => rallyReplay.isReplayable(point))
            .map((point) => ({ point, server: servers[position.get(point)] ?? null, key: keyOf(point) }));
        if (!list.length) {
            showEmpty('replay.none');
            return;
        }

        // Sigue en el mismo punto si aún se ve (la línea de tiempo repinta sin parar)
        const same = list.findIndex((item) => item.key === state.key);
        state.list = list;
        state.byPoint = new Map(list.map((item, i) => [item.point, i]));
        state.index = same >= 0 ? same : 0;
        state.labels = VP.swipeScout.playerLabels(config);
        if (same < 0) state.key = null;

        el.empty.hidden = true;
        el.body.hidden = false;
        el.expand.hidden = false;
        showCurrent();
    }

    /** Posición en la lista de un punto de la bitácora (-1 si no se puede repetir). */
    const indexOf = (point) => state.byPoint.get(point) ?? -1;

    /** Va a un punto de la lista. */
    function goTo(index, options = {}) {
        if (!state.list.length) return;
        state.index = Math.min(state.list.length - 1, Math.max(0, index));
        showCurrent(options);
    }

    /** Al acabar un punto con «Encadenar», el siguiente (sin volver a empezar el mismo). */
    function onEnd() {
        if (!state.chain || state.index >= state.list.length - 1) return false;
        goTo(state.index + 1, { keepPlaying: true });
        return true;
    }

    // ---------------------------------------------------------------------
    // Pantalla completa
    // ---------------------------------------------------------------------

    /**
     * El cuerpo de la tarjeta (controles incluidos, con sus eventos) pasa al diálogo y vuelve.
     * En grande se quitan las leyendas: cada píxel de alto es cancha.
     */
    function setFull(full) {
        el.body.classList.toggle('replay--full', full);
        el.stage.classList.toggle('replay__stage--full', full);
        el.surface.classList.toggle('replay__surface--full', full);
        el.key.hidden = full;
        el.legend.hidden = full;
        player.setCompact(full);
        if (full) el.dialogPanel.append(el.body);
        else el.card.append(el.body);
    }

    function openFull() {
        if (!state.list.length) return;
        setFull(true);
        openModal(el.dialog);
    }

    // ---------------------------------------------------------------------
    // Inicio
    // ---------------------------------------------------------------------

    function init() {
        el = {
            card: byId('replay-card'),
            body: byId('replay-body'),
            empty: byId('replay-empty'),
            expand: byId('replay-expand'),
            prev: byId('replay-prev'),
            next: byId('replay-next'),
            counter: byId('replay-counter'),
            summary: byId('replay-summary'),
            quality: byId('replay-quality'),
            chain: byId('replay-chain'),
            inconsistent: byId('replay-inconsistent'),
            stage: byId('replay-stage'),
            surface: byId('replay-surface'),
            legend: byId('replay-legend'),
            key: byId('replay-body').querySelector('.replay__key'),
            dialog: byId('replay-dialog'),
            dialogPanel: byId('replay-dialog-panel')
        };

        drawCourtFor(el.surface, geometry);
        el.surface.style.setProperty('--board-ratio', String(geometry.width / geometry.height));

        player = VP.playPlayer.create({
            controls: byId('replay-player'),
            prefix: 'replay',
            describe,
            labelOf: (id) => state.labels[id] || id,
            titleOf: (item) => `${nameOf(item.id)} · ${t(`plays.roles.${item.role}`)}`,
            onEnd,
            reveal: false
        });
        player.attach(el.surface, geometry);

        el.prev.addEventListener('click', () => goTo(state.index - 1, { autoplay: true }));
        el.next.addEventListener('click', () => goTo(state.index + 1, { autoplay: true }));
        el.chain.addEventListener('change', () => {
            state.chain = el.chain.checked;
        });
        el.expand.addEventListener('click', openFull);
        el.dialog.addEventListener('close', () => setFull(false));

        // 🎬 de la bitácora: abre ese punto aquí y lo reproduce
        delegate(byId('global-table-body'), 'click', '[data-replay]', (_event, button) => {
            goTo(Number(button.dataset.replay), { autoplay: true });
            el.card.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });

        // En grande: Espacio reproduce o pausa y ← → se mueven medio segundo
        document.addEventListener('keydown', (event) => {
            if (el.dialog.open) player.handleKey(event);
        });

        VP.i18n.onChange(() => {
            if (!state.play) return;
            player.refresh();
            renderMeta();
        });
    }

    VP.views = VP.views || {};
    VP.views.statsReplay = Object.freeze({
        init,
        update,
        indexOf,
        describeStep,
        pause: () => player?.pause()
    });
})(window);

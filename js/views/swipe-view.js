/**
 * @file swipe-view.js
 * @description Vista «Swipe»: Scout por gesto, alternativa rápida al Scout clásico.
 *
 * Flujo de un rally (gesto + un toque):
 *   1. El usuario apoya el dedo donde se GOLPEÓ el balón y lo arrastra hasta
 *      donde CAYÓ. Mientras arrastra se dibuja la flecha.
 *   2. Al soltar, `core/swipe-scout.js` propone equipo (mitad donde empezó),
 *      punto/error (dentro del campo rival = punto; fuera o en su campo = error)
 *      y gesto (desde detrás de la línea de fondo = saque).
 *   3. Se abre una hoja con todo preseleccionado; tocar al jugador registra.
 *      Si algo no cuadra, se corrige con un toque (punto/error, gesto, equipo).
 *
 * Guarda lo mismo que el Scout clásico (así las estadísticas funcionan igual)
 * y además `origen`: desde dónde se golpeó.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qs, delegate, setTextWithBump } = VP.dom;
    const { escapeHtml, formatDuration } = VP.utils;
    const { playerSrc, teamSrc } = VP.photos;
    const { SKILLS, MAX_TIMEOUTS_PER_SET, ACTION } = VP.constants;
    const { toast } = VP.feedback;
    const swipe = VP.swipeScout;
    const store = VP.matchStore;
    const actions = VP.views.matchActions;
    const i18n = VP.i18n;
    const { t } = i18n;

    const VIEW_ID = 'vista-swipe';
    /** Trayectorias anteriores que se dejan como referencia en la cancha. */
    const HISTORY_SIZE = 6;
    /**
     * Límites del gesto (en % de la cancha). Con el puntero capturado se puede
     * arrastrar fuera de la zona; más allá de esto ya no es un sitio realista.
     */
    const LIMIT = { minX: -30, maxX: 130, minY: -20, maxY: 120 };
    const SVG_NS = 'http://www.w3.org/2000/svg';

    let el = {};
    /** Gesto en curso: { pointerId, start, end } mientras el dedo está apoyado. */
    let drag = null;
    /** Rally pendiente de confirmar: { start, end, suggestion, team, actionType, actionDetail }. */
    let pending = null;

    // ---------------------------------------------------------------------
    // Coordenadas y dibujo
    // ---------------------------------------------------------------------

    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

    /** Posición del puntero en % de la cancha (puede quedar fuera de 0-100). */
    function toCourtPercent(event) {
        const rect = el.court.getBoundingClientRect();
        return {
            x: clamp(((event.clientX - rect.left) / rect.width) * 100, LIMIT.minX, LIMIT.maxX),
            y: clamp(((event.clientY - rect.top) / rect.height) * 100, LIMIT.minY, LIMIT.maxY)
        };
    }

    /** Elemento SVG con sus atributos. El viewBox es 100 × 200: y se duplica. */
    function svg(tag, attrs) {
        const node = document.createElementNS(SVG_NS, tag);
        Object.entries(attrs).forEach(([key, value]) => node.setAttribute(key, value));
        return node;
    }

    /**
     * Flecha de `from` a `to` con un punto en el origen.
     * @param {'a'|'b'|'live'} modifier Color: equipo o gesto en curso.
     * @param {boolean} [isError] Los errores se dibujan discontinuos.
     */
    function arrow(from, to, modifier, isError = false) {
        const marker = `swipe-head-${modifier}`;
        const group = svg('g', { class: 'trajectory__shot' });
        group.append(
            svg('circle', { class: `trajectory__origin trajectory__origin--${modifier}`, cx: from.x, cy: from.y * 2, r: 2.2 }),
            svg('line', {
                class: `trajectory__line trajectory__line--${modifier}${isError ? ' trajectory__line--error' : ''}`,
                x1: from.x,
                y1: from.y * 2,
                x2: to.x,
                y2: to.y * 2,
                'marker-end': `url(#${marker})`
            })
        );
        return group;
    }

    /** Pinta la flecha del gesto en curso o del rally pendiente. */
    function drawLive(start, end) {
        el.live.replaceChildren(arrow(start, end, 'live'));
    }

    const clearLive = () => el.live.replaceChildren();

    /** Últimas trayectorias del set en juego, más tenues cuanto más antiguas. */
    function drawHistory() {
        const { points, currentSetIndex } = store.getState();
        const shots = points
            .filter((p) => p.origen && (p.setNumber || 1) === currentSetIndex + 1)
            .slice(-HISTORY_SIZE);
        el.history.replaceChildren(
            ...shots.map((p, i) => {
                const node = arrow(p.origen, p.coordenadas, p.equipo.toLowerCase(), p.tipoAccion === ACTION.ERROR);
                // La más reciente casi opaca; las anteriores se van apagando
                node.style.opacity = String(0.25 + (0.55 * (i + 1)) / shots.length);
                return node;
            })
        );
    }

    // ---------------------------------------------------------------------
    // Hoja de confirmación
    // ---------------------------------------------------------------------

    /** Chips de gesto técnico (radios de Bootstrap) con el propuesto marcado. */
    function renderSkills() {
        el.skills.innerHTML = SKILLS.map(
            (skill) => `
            <input class="btn-check" type="radio" name="swipeSkill" id="swipe-skill-${skill.key}" value="${skill.key}"
                autocomplete="off" ${pending && skill.key === pending.actionDetail ? 'checked' : ''}>
            <label class="btn btn-sm btn-outline-secondary text-nowrap" for="swipe-skill-${skill.key}">${skill.emoji} ${escapeHtml(i18n.skill(skill.key))}</label>`
        ).join('');
    }

    /** Los dos jugadores del equipo que golpeó, grandes: un toque registra. */
    function renderPlayers() {
        const { config } = store.getState();
        const team = pending.team;
        el.sheetTitle.textContent = t('swipe.whoHit', { team: store.getTeamName(team) });
        el.players.innerHTML = [1, 2]
            .map((n) => {
                const id = `${team}${n}`;
                const name = config[`p${id}`] || id;
                return `
                <div class="col-6">
                    <button type="button" class="player-btn player-btn--${team.toLowerCase()} swipe-sheet__player w-100" data-player="${id}">
                        <img class="player-btn__avatar swipe-sheet__avatar" src="${escapeHtml(playerSrc(name))}" alt="">
                        <span class="player-btn__name text-truncate mw-100">${escapeHtml(name)}</span>
                    </button>
                </div>`;
            })
            .join('');
    }

    /** Explica por qué se propuso punto o error («Cayó fuera · 9,4 m»). */
    function renderReason() {
        const meters = pending.suggestion.meters.toLocaleString(i18n.getLocale(), { maximumFractionDigits: 1 });
        el.reason.textContent = t('swipe.reasonLine', { reason: t(`swipe.reason.${pending.suggestion.reason}`), meters });
    }

    function renderSheet() {
        if (!pending) return;
        qs(`input[name="swipeResult"][value="${pending.actionType}"]`, el.sheet).checked = true;
        renderReason();
        renderSkills();
        renderPlayers();
    }

    function openSheet(start, end, suggestion) {
        pending = {
            start,
            end,
            suggestion,
            team: suggestion.team,
            actionType: suggestion.actionType,
            actionDetail: suggestion.actionDetail
        };
        renderSheet();
        // La hoja va a la mitad contraria a la caída: así se sigue viendo dónde cayó
        el.sheet.classList.toggle('swipe-sheet--top', end.y >= 50);
        el.sheet.hidden = false;
        el.hint.hidden = true;
        qs('.player-btn', el.players)?.focus({ preventScroll: true });
    }

    function closeSheet() {
        pending = null;
        el.sheet.hidden = true;
        el.hint.hidden = false;
        clearLive();
    }

    /** Toque en un jugador: registra el rally con lo que haya en la hoja. */
    function commit(playerId) {
        if (!pending) return;
        const outcome = store.registerAction({
            team: pending.team,
            playerId,
            actionType: pending.actionType,
            actionDetail: pending.actionDetail,
            coords: pending.end,
            origin: pending.start
        });
        closeSheet();
        actions.announceOutcome(outcome);
    }

    // ---------------------------------------------------------------------
    // Gesto sobre la cancha (Pointer Events: dedo, lápiz y ratón)
    // ---------------------------------------------------------------------

    function handlePointerDown(event) {
        if (!event.isPrimary || drag) return;
        if (!store.hasMatch()) return;
        if (store.isMatchOver()) {
            actions.announceOutcome({ ok: false, reason: 'match-over' });
            return;
        }
        event.preventDefault(); // sin selección de texto ni foco al arrastrar con ratón
        if (pending) closeSheet(); // un gesto nuevo sustituye al que no se confirmó
        el.zone.setPointerCapture(event.pointerId);
        const start = toCourtPercent(event);
        drag = { pointerId: event.pointerId, start, end: start };
        drawLive(start, start);
    }

    function handlePointerMove(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        drag.end = toCourtPercent(event);
        drawLive(drag.start, drag.end);
    }

    function handlePointerUp(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        const { start, end } = drag;
        drag = null;
        const suggestion = swipe.suggest(start, end);
        if (!suggestion.isSwipe) {
            // Un toque no dice de dónde a dónde fue el balón: se recuerda cómo se usa
            clearLive();
            toast(t('swipe.tapHint'), { type: 'info' });
            return;
        }
        openSheet(start, end, suggestion);
    }

    function handlePointerCancel(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        drag = null;
        clearLive();
    }

    // ---------------------------------------------------------------------
    // Pintado del partido
    // ---------------------------------------------------------------------

    function renderStopwatch() {
        el.stopwatch.textContent = formatDuration(store.getElapsedSeconds());
        const { isTimerRunning } = store.getState();
        el.timer.textContent = isTimerRunning ? '⏸️' : '▶️';
        el.timer.disabled = !store.hasMatch() || (!isTimerRunning && store.isMatchOver());
    }

    function render() {
        if (!store.hasMatch()) return;
        const state = store.getState();
        const { config } = state;
        const set = store.getCurrentSet();
        const won = store.getSetsWon();
        const matchOver = store.isMatchOver();

        el.nameA.textContent = config.teamA;
        el.nameB.textContent = config.teamB;
        el.logoA.src = teamSrc(config.teamA);
        el.logoB.src = teamSrc(config.teamB);
        setTextWithBump(el.scoreA, set.scoreA, 'scoreboard__score--bump');
        setTextWithBump(el.scoreB, set.scoreB, 'scoreboard__score--bump');

        const serving = store.getServingTeam();
        el.serveA.hidden = matchOver || serving !== 'A';
        el.serveB.hidden = matchOver || serving !== 'B';

        el.setLabel.textContent = matchOver
            ? t('swipe.matchWon', { team: store.getTeamName(store.getMatchWinner()), a: won.A, b: won.B })
            : t('swipe.setLabel', { set: state.currentSetIndex + 1, a: won.A, b: won.B });

        el.toA.textContent = `${set.timeoutsA}/${MAX_TIMEOUTS_PER_SET}`;
        el.toB.textContent = `${set.timeoutsB}/${MAX_TIMEOUTS_PER_SET}`;
        el.timeoutA.disabled = matchOver || set.timeoutsA >= MAX_TIMEOUTS_PER_SET;
        el.timeoutB.disabled = matchOver || set.timeoutsB >= MAX_TIMEOUTS_PER_SET;
        el.undo.disabled = state.points.length === 0;
        el.finish.classList.toggle('btn--pulse', matchOver);

        drawHistory();
        renderStopwatch();
        if (pending) renderSheet(); // p. ej. al cambiar el idioma con la hoja abierta
    }

    function handleTimeout(team) {
        const result = store.registerTimeout(team);
        if (result.ok) toast(t('scout.timeoutTaken', { team: store.getTeamName(team) }), { type: 'info' });
        else if (result.reason === 'limit') toast(t('scout.timeoutLimit', { team: store.getTeamName(team) }), { type: 'warning' });
        else actions.announceOutcome(result);
    }

    // ---------------------------------------------------------------------
    // Inicialización
    // ---------------------------------------------------------------------

    function init() {
        el = {
            zone: byId('swipe-zone'),
            court: byId('swipe-court'),
            history: byId('swipe-history'),
            live: byId('swipe-live'),
            hint: byId('swipe-hint'),
            sheet: byId('swipe-sheet'),
            sheetTitle: byId('swipe-sheet-title'),
            reason: byId('swipe-reason'),
            skills: byId('swipe-skills'),
            players: byId('swipe-players'),
            nameA: byId('swipe-name-a'),
            nameB: byId('swipe-name-b'),
            logoA: byId('swipe-logo-a'),
            logoB: byId('swipe-logo-b'),
            scoreA: byId('swipe-score-a'),
            scoreB: byId('swipe-score-b'),
            serveA: byId('swipe-serve-a'),
            serveB: byId('swipe-serve-b'),
            setLabel: byId('swipe-set-label'),
            stopwatch: byId('swipe-stopwatch'),
            timer: byId('swipe-timer'),
            toA: byId('swipe-to-a'),
            toB: byId('swipe-to-b'),
            timeoutA: byId('swipe-timeout-a'),
            timeoutB: byId('swipe-timeout-b'),
            undo: byId('swipe-undo'),
            finish: byId('swipe-finish')
        };

        el.zone.addEventListener('pointerdown', handlePointerDown);
        el.zone.addEventListener('pointermove', handlePointerMove);
        el.zone.addEventListener('pointerup', handlePointerUp);
        el.zone.addEventListener('pointercancel', handlePointerCancel);

        // Hoja: correcciones de un toque y registro al elegir jugador
        el.sheet.addEventListener('change', (event) => {
            if (!pending) return;
            if (event.target.name === 'swipeResult') pending.actionType = event.target.value;
            if (event.target.name === 'swipeSkill') pending.actionDetail = event.target.value;
        });
        delegate(el.players, 'click', '[data-player]', (_event, button) => commit(button.dataset.player));
        byId('swipe-switch-team').addEventListener('click', () => {
            if (!pending) return;
            pending.team = VP.rules.opponentOf(pending.team);
            renderPlayers();
        });
        byId('swipe-cancel').addEventListener('click', closeSheet);
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && pending && VP.router.getCurrent() === VIEW_ID) closeSheet();
        });

        el.timer.addEventListener('click', () => (store.getState().isTimerRunning ? store.pauseTimer() : store.startTimer()));
        el.timeoutA.addEventListener('click', () => handleTimeout('A'));
        el.timeoutB.addEventListener('click', () => handleTimeout('B'));
        el.undo.addEventListener('click', actions.confirmAndUndo);
        el.finish.addEventListener('click', actions.confirmAndFinish);

        store.subscribe((event) => (event === 'tick' ? renderStopwatch() : render()));
        i18n.onChange(render);
        VP.router.register(VIEW_ID, {
            onEnter: () => {
                closeSheet();
                render();
            }
        });
    }

    VP.views = VP.views || {};
    VP.views.swipe = Object.freeze({ init, render });
})(window);

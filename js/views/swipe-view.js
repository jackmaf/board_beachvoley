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
 * y además `origen`: desde dónde se golpeó. La recepción es opcional y cabe en
 * una línea de la hoja: un toque en «3 · 2 · 1 · 0» junto al receptor.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qs, delegate, setTextWithBump } = VP.dom;
    const { escapeHtml, formatDuration } = VP.utils;
    const { playerSrc, teamSrc } = VP.photos;
    const { SKILLS, MAX_TIMEOUTS_PER_SET, RECEPTION_GRADES } = VP.constants;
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
    /** Pasos del scroll con las flechas de los carriles: fracción del alto de la pantalla. */
    const SCROLL_STEP = 0.6;

    let el = {};
    /** Capa SVG de trayectorias sobre la cancha (js/ui/trajectory.js). */
    let layer = null;
    /** Gesto en curso: { pointerId, start, end } mientras el dedo está apoyado. */
    let drag = null;
    /** Rally pendiente de confirmar: { start, end, suggestion, team, actionType, actionDetail, receivingTeam, reception }. */
    let pending = null;
    /** Modo «cancha grande» (js/ui/court-focus.js). */
    let focus = null;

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

    /** Últimas trayectorias del set en juego, con la inicial de quien golpeó; más tenues cuanto más antiguas. */
    function drawHistory() {
        const { points, currentSetIndex, config } = store.getState();
        const shots = points
            .filter((p) => p.origen && (p.setNumber || 1) === currentSetIndex + 1)
            .slice(-HISTORY_SIZE);
        layer.setShots(shots, { labels: swipe.playerLabels(config), fade: true });
    }

    // ---------------------------------------------------------------------
    // Hoja de confirmación
    // ---------------------------------------------------------------------

    /** Colores distintos de gesto que define tokens.css (--color-skill-1…7): con más gestos se repiten en orden. */
    const SKILL_COLORS = 7;

    /**
     * Chips de gesto técnico (radios de Bootstrap) con el propuesto marcado.
     * Cada gesto lleva su color (`swipe-sheet__skill--cN`, según su posición en SKILLS).
     */
    function renderSkills() {
        el.skills.innerHTML = SKILLS.map(
            (skill, i) => `
            <input class="btn-check" type="radio" name="swipeSkill" id="swipe-skill-${skill.key}" value="${skill.key}"
                autocomplete="off" ${pending && skill.key === pending.actionDetail ? 'checked' : ''}>
            <label class="btn btn-sm text-nowrap swipe-sheet__skill swipe-sheet__skill--c${(i % SKILL_COLORS) + 1}" for="swipe-skill-${skill.key}">
                <span class="swipe-sheet__skill-emoji" aria-hidden="true">${skill.emoji}</span> ${escapeHtml(i18n.skill(skill.key))}</label>`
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

    /**
     * Un error de saque acaba el rally sin que nadie reciba: ahí la fila de
     * recepción sobra. Un ace sí la muestra (es una recepción de 0).
     */
    const hasReception = () => !(pending.actionDetail === 'Saque' && pending.actionType === 'error');

    /**
     * Recepción en una sola línea: los dos jugadores del equipo que RECIBE con
     * 3·2·1·0 cada uno. Un toque guarda quién recibió y con qué calidad; tocar el
     * mismo botón lo quita. Mismos datos que el Scout clásico.
     *
     * Por defecto recibe el contrario al que saca (`pending.receivingTeam`); si la
     * app se equivocó, «⇄ Recibió el otro equipo» lo cambia. Es independiente de
     * «Fue el otro equipo», que cambia quién GOLPEÓ, no quién recibió el saque.
     */
    function renderReception() {
        el.reception.hidden = !hasReception();
        if (el.reception.hidden) return;
        const { config } = store.getState();
        const { receivingTeam } = pending;
        el.receptionTeam.textContent = store.getTeamName(receivingTeam);
        el.receptionRows.innerHTML = [1, 2]
            .map((n) => {
                const playerId = `${receivingTeam}${n}`;
                const name = config[`p${playerId}`] || playerId;
                const buttons = RECEPTION_GRADES.map((g) => {
                    const isActive = pending.reception?.playerId === playerId && pending.reception.grade === g.grade;
                    return `<button type="button" class="reception__grade reception__grade--sm reception__grade--g${g.grade} ${isActive ? 'reception__grade--active' : ''}"
                        data-player="${playerId}" data-grade="${g.grade}" aria-pressed="${isActive}"
                        title="${escapeHtml(`${g.grade} · ${t(`reception.grade${g.grade}`)}: ${t(`reception.hint${g.grade}`)}`)}">${g.grade}</button>`;
                }).join('');
                return `
                <div class="swipe-reception__row reception__row reception__row--${receivingTeam.toLowerCase()}" role="group"
                    aria-label="${escapeHtml(t('scout.receptionQuality', { name }))}">
                    <span class="reception__player text-truncate">${escapeHtml(name)}</span>
                    <div class="d-flex gap-1">${buttons}</div>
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
        renderReception();
        renderPlayers();
    }

    function openSheet(start, end, suggestion) {
        pending = {
            start,
            end,
            suggestion,
            team: suggestion.team,
            actionType: suggestion.actionType,
            actionDetail: suggestion.actionDetail,
            receivingTeam: VP.rules.opponentOf(store.getServingTeam()),
            reception: null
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
        // En «cancha grande» el aviso sigue oculto: si apareciera, la cancha cambiaría de tamaño
        el.hint.hidden = Boolean(focus?.isActive());
        layer.clearLive();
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
            origin: pending.start,
            reception: hasReception() ? pending.reception : null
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
        layer.setLive(start, start);
    }

    function handlePointerMove(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        drag.end = toCourtPercent(event);
        layer.setLive(drag.start, drag.end);
    }

    function handlePointerUp(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        const { start, end } = drag;
        drag = null;
        const suggestion = swipe.suggest(start, end);
        if (!suggestion.isSwipe) {
            // Un toque no dice de dónde a dónde fue el balón: se recuerda cómo se usa
            layer.clearLive();
            toast(t('swipe.tapHint'), { type: 'info' });
            return;
        }
        openSheet(start, end, suggestion);
    }

    function handlePointerCancel(event) {
        if (!drag || event.pointerId !== drag.pointerId) return;
        drag = null;
        layer.clearLive();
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
        focus.update({
            nameA: config.teamA,
            nameB: config.teamB,
            scoreA: set.scoreA,
            scoreB: set.scoreB,
            serving: matchOver ? null : serving,
            canUndo: state.points.length > 0
        });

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
            hint: byId('swipe-hint'),
            sheet: byId('swipe-sheet'),
            sheetTitle: byId('swipe-sheet-title'),
            reason: byId('swipe-reason'),
            skills: byId('swipe-skills'),
            players: byId('swipe-players'),
            reception: byId('swipe-reception'),
            receptionTeam: byId('swipe-reception-team'),
            receptionRows: byId('swipe-reception-rows'),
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

        layer = VP.trajectory.createLayer('swipe');
        el.court.append(layer.svg);
        focus = VP.courtFocus.create({
            area: el.zone.closest('.court-area'),
            zone: el.zone,
            court: el.court,
            toggle: byId('swipe-focus'),
            onUndo: actions.confirmAndUndo
        });

        el.zone.addEventListener('pointerdown', handlePointerDown);
        el.zone.addEventListener('pointermove', handlePointerMove);
        el.zone.addEventListener('pointerup', handlePointerUp);
        el.zone.addEventListener('pointercancel', handlePointerCancel);

        // Hoja: correcciones de un toque y registro al elegir jugador
        el.sheet.addEventListener('change', (event) => {
            if (!pending) return;
            if (event.target.name === 'swipeResult') pending.actionType = event.target.value;
            if (event.target.name === 'swipeSkill') pending.actionDetail = event.target.value;
            renderReception(); // con «Saque + Error» la fila desaparece
        });
        delegate(el.receptionRows, 'click', '.reception__grade', (_event, button) => {
            if (!pending) return;
            const choice = { playerId: button.dataset.player, grade: Number(button.dataset.grade) };
            const isSame = pending.reception?.playerId === choice.playerId && pending.reception.grade === choice.grade;
            pending.reception = isSame ? null : choice;
            renderReception();
        });
        byId('swipe-reception-switch').addEventListener('click', () => {
            if (!pending) return;
            pending.receivingTeam = VP.rules.opponentOf(pending.receivingTeam);
            pending.reception = null; // la elegida era de un jugador del otro equipo
            renderReception();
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
                focus.setActive(false); // la «cancha grande» no se queda abierta al volver a la vista
                closeSheet();
                render();
            }
        });
    }

    VP.views = VP.views || {};
    VP.views.swipe = Object.freeze({ init, render });
})(window);

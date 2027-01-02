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
 *
 * También se puede dictar (🎤, js/views/rally-voice.js): «Ana, ataque del 8 al 14»
 * mirando un mapa de zonas numeradas. Lo dictado llega a la misma hoja, con el
 * jugador propuesto marcado, y el punto guarda además la frase (`voice`).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qs, delegate, setTextWithBump } = VP.dom;
    const { escapeHtml, formatDuration } = VP.utils;
    const { teamSrc } = VP.photos;
    const { SKILLS, SKILL_COLOR_COUNT, ACTION } = VP.constants;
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
    /**
     * Rally pendiente de confirmar: { start, end, suggestion, team, actionType, actionDetail, receivingTeam,
     * reception, suggestedPlayer, voice }. Los dos últimos sólo si se dictó (start puede faltar: sin origen).
     */
    let pending = null;
    /** Modo «cancha grande» (js/ui/court-focus.js). */
    let focus = null;

    // ---------------------------------------------------------------------
    // Coordenadas y dibujo
    // ---------------------------------------------------------------------

    const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

    /**
     * Posición del puntero en % de la cancha (puede quedar fuera de 0-100). Con la cancha
     * girada se pasa a A arriba, que es como se guarda (los límites son simétricos).
     */
    function toCourtPercent(event) {
        const rect = el.court.getBoundingClientRect();
        const onScreen = {
            x: clamp(((event.clientX - rect.left) / rect.width) * 100, LIMIT.minX, LIMIT.maxX),
            y: clamp(((event.clientY - rect.top) / rect.height) * 100, LIMIT.minY, LIMIT.maxY)
        };
        return VP.courtSides.view(onScreen, store.isCourtFlipped());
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

    /**
     * Chips de gesto técnico (radios de Bootstrap) con el propuesto marcado.
     * Cada gesto lleva su color (`skill-chip--cN`, según su posición en SKILLS).
     */
    function renderSkills() {
        el.skills.innerHTML = SKILLS.map(
            (skill, i) => `
            <input class="btn-check" type="radio" name="swipeSkill" id="swipe-skill-${skill.key}" value="${skill.key}"
                autocomplete="off" ${pending && skill.key === pending.actionDetail ? 'checked' : ''}>
            <label class="btn btn-sm text-nowrap skill-chip skill-chip--c${(i % SKILL_COLOR_COUNT) + 1} swipe-sheet__skill" for="swipe-skill-${skill.key}">
                <span class="skill-chip__emoji" aria-hidden="true">${skill.emoji}</span> ${escapeHtml(i18n.skill(skill.key))}</label>`
        ).join('');
    }

    /** Los jugadores del equipo que golpeó (2 grandes, o 3-6 compactos): un toque registra. */
    function renderPlayers() {
        const { config } = store.getState();
        const team = pending.team;
        el.sheetTitle.textContent = t('swipe.whoHit', { team: store.getTeamName(team) });
        el.players.innerHTML = VP.roster.playerButtons(config, team, 'swipe-sheet__player', 'swipe-sheet__avatar');
        // Dictado: el jugador que se nombró lleva un aro (un toque en él registra, como siempre)
        if (pending.suggestedPlayer) qs(`[data-player="${pending.suggestedPlayer}"]`, el.players)?.classList.add('swipe-sheet__player--suggested');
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
        el.receptionRows.innerHTML = VP.roster.receptionRows({
            config,
            team: receivingTeam,
            reception: pending.reception,
            draft: pending.receiver,
            rowClass: 'swipe-reception__row',
            small: true
        });
    }

    /** Explica por qué se propuso punto o error («Cayó fuera · 9,4 m»); sin origen (dictado), sin metros. */
    function renderReason() {
        const reason = t(`swipe.reason.${pending.suggestion.reason}`);
        if (pending.suggestion.meters === null) {
            el.reason.textContent = t('swipe.reasonOnly', { reason });
            return;
        }
        const meters = pending.suggestion.meters.toLocaleString(i18n.getLocale(), { maximumFractionDigits: 1 });
        el.reason.textContent = t('swipe.reasonLine', { reason, meters });
    }

    /** La frase dictada, si el rally viene del 🎤. */
    function renderVoiceLine() {
        el.voiceLine.hidden = !pending.voice;
        if (pending.voice) el.voiceLine.textContent = t('rallyVoice.line', { text: pending.voice.text });
    }

    function renderSheet() {
        if (!pending) return;
        qs(`input[name="swipeResult"][value="${pending.actionType}"]`, el.sheet).checked = true;
        renderVoiceLine();
        renderReason();
        renderSkills();
        renderReception();
        renderPlayers();
    }

    /**
     * @param {{x:number,y:number}|null} start Donde se golpeó (null si se dictó sólo dónde cayó).
     * @param {{x:number,y:number}} end
     * @param {Object} suggestion Como `swipeScout.suggest` (meters null sin origen).
     * @param {{playerId?:string|null, voice?:Object|null}} [dictated] Lo que llega del 🎤.
     */
    function openSheet(start, end, suggestion, dictated = {}) {
        pending = {
            start,
            end,
            suggestion,
            team: suggestion.team,
            actionType: suggestion.actionType,
            actionDetail: suggestion.actionDetail,
            receivingTeam: VP.rules.opponentOf(store.getServingTeam()),
            reception: null,
            receiver: null, // Receptor tocado sin nota (3 o más jugadores, ver VP.roster)
            suggestedPlayer: dictated.playerId || null,
            voice: dictated.voice || null
        };
        renderSheet();
        // La hoja va a la mitad contraria a la caída EN PANTALLA: así se sigue viendo dónde cayó
        el.sheet.classList.toggle('swipe-sheet--top', VP.courtSides.view(end, store.isCourtFlipped()).y >= 50);
        el.sheet.hidden = false;
        el.hint.hidden = true;
        (qs('.swipe-sheet__player--suggested', el.players) || qs('.player-btn', el.players))?.focus({ preventScroll: true });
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
            reception: hasReception() ? pending.reception : null,
            voice: pending.voice
        });
        closeSheet();
        actions.announceOutcome(outcome);
    }

    // ---------------------------------------------------------------------
    // Dictado (🎤): mapa de zonas numeradas en un diálogo (js/views/rally-voice.js)
    // ---------------------------------------------------------------------

    function openVoice() {
        if (!store.hasMatch()) return;
        if (store.isMatchOver()) {
            actions.announceOutcome({ ok: false, reason: 'match-over' });
            return;
        }
        if (pending) closeSheet();
        VP.views.rallyVoice.open({ onUse: useVoice });
    }

    /**
     * Lo dictado pasa a la hoja de siempre (con la flecha en la cancha). Con «✔ Registrar»
     * se registra en el acto, como si se hubiera tocado al jugador.
     * @param {Object} rally Resultado de `voiceScout.resolve` (con caída y equipo).
     */
    function useVoice(rally, { register }) {
        const suggestion = {
            isSwipe: true,
            team: rally.team,
            actionType: rally.actionType || ACTION.POINT,
            actionDetail: rally.actionDetail,
            reason: rally.reason,
            meters: rally.meters
        };
        openSheet(rally.start, rally.end, suggestion, { playerId: rally.playerId, voice: rally.voice });
        layer.setLive(rally.start || rally.end, rally.end);
        if (register && rally.playerId) commit(rally.playerId);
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
        const suggestion = swipe.suggest(start, end, VP.modality.courtMeters(store.getState().config));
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

        const maxTimeouts = store.getMaxTimeouts();
        el.toA.textContent = `${set.timeoutsA}/${maxTimeouts}`;
        el.toB.textContent = `${set.timeoutsB}/${maxTimeouts}`;
        el.timeoutA.disabled = matchOver || set.timeoutsA >= maxTimeouts;
        el.timeoutB.disabled = matchOver || set.timeoutsB >= maxTimeouts;
        el.undo.disabled = state.points.length === 0;
        el.voice.disabled = matchOver;
        el.finish.classList.toggle('btn--pulse', matchOver);

        // Borde y nombre de cada equipo en su campo; con ⇅, B arriba (sólo cambia cómo se ve)
        const flipped = store.isCourtFlipped();
        VP.courtSides.apply(el.court, { flipped, nameA: config.teamA, nameB: config.teamB });
        layer.setFlipped(flipped);
        el.flip.setAttribute('aria-pressed', String(flipped));

        focus.update({
            nameA: config.teamA,
            nameB: config.teamB,
            scoreA: set.scoreA,
            scoreB: set.scoreB,
            serving: matchOver ? null : serving,
            canUndo: state.points.length > 0,
            flipped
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
            finish: byId('swipe-finish'),
            voice: byId('swipe-voice'),
            voiceLine: byId('swipe-voice-line'),
            flip: byId('swipe-flip')
        };

        layer = VP.trajectory.createLayer('swipe');
        el.court.append(layer.svg);
        focus = VP.courtFocus.create({
            area: el.zone.closest('.court-area'),
            zone: el.zone,
            court: el.court,
            toggle: byId('swipe-focus'),
            onUndo: actions.confirmAndUndo,
            onVoice: openVoice,
            onFlip: actions.flipCourt
        });
        el.voice.addEventListener('click', openVoice);
        el.flip.addEventListener('click', actions.flipCourt);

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
        delegate(el.receptionRows, 'click', '.reception__receiver', (_event, button) => {
            if (!pending) return;
            pending.receiver = button.dataset.receiver;
            if (pending.reception?.playerId !== pending.receiver) pending.reception = null;
            renderReception();
        });
        byId('swipe-reception-switch').addEventListener('click', () => {
            if (!pending) return;
            pending.receivingTeam = VP.rules.opponentOf(pending.receivingTeam);
            pending.reception = null; // la elegida era de un jugador del otro equipo
            pending.receiver = null;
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

/**
 * @file scout-view.js
 * @description Vista "Scout": registro táctico punto a punto.
 *
 * Flujo de un punto:
 *   1. El usuario toca la cancha (o la zona libre de alrededor).
 *   2. Se calcula la posición en % respecto a la cancha y se pinta un marcador.
 *   3. Se abre el menú: tipo (punto/error), gesto técnico y jugador.
 *   4. Al elegir jugador se llama a `matchStore.registerAction()`.
 *   5. El store emite 'change' y esta vista se repinta.
 *
 * También se puede dictar (🎤, js/views/rally-voice.js): «Ana, ataque del 8 al 14» registra
 * en el acto o abre este mismo menú con todo marcado (caída, punto/error, gesto y jugador).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qs, qsa, setTextWithBump } = VP.dom;
    const { escapeHtml, formatDuration } = VP.utils;
    const { teamSrc } = VP.photos;
    const { SKILLS, SKILL_COLOR_COUNT, DEFAULT_SKILL, ACTION } = VP.constants;
    const { toast } = VP.feedback;
    const store = VP.matchStore;
    const actions = VP.views.matchActions;
    const i18n = VP.i18n;
    const { t } = i18n;

    let el = {};
    /** Modo «cancha grande» (js/ui/court-focus.js). */
    let focus = null;

    /** Posición (en %) del toque pendiente de asignar a un jugador. */
    let pendingCoords = null;
    let pendingMarker = null;
    /** Recepción elegida para el rally pendiente: { playerId, grade } o null. */
    let pendingReception = null;
    /** Equipo que recibe en el rally pendiente: el contrario al que saca, salvo que se corrija con ⇄. */
    let pendingReceivingTeam = null;
    /** Receptor tocado sin nota todavía (modalidades de 3 o más jugadores, ver VP.roster). */
    let pendingReceiver = null;
    /**
     * Lo que llega del 🎤: dónde se golpeó (en %, o null), la frase y el jugador nombrado
     * (se marca con un aro en el menú).
     */
    let pendingDictation = null;
    let originMarker = null;

    // ---------------------------------------------------------------------
    // Pintado
    // ---------------------------------------------------------------------

    /**
     * Genera los botones de gesto técnico a partir de VP.constants.SKILLS.
     * Son radios de Bootstrap (.btn-check + label.btn): accesibles y con
     * aspecto de botón sin JS extra. Cada gesto lleva su color (`skill-chip--cN`,
     * según su posición en SKILLS), el mismo que en la hoja de Swipe.
     */
    function renderSkillChoices() {
        // Conserva el gesto elegido si se repinta (p. ej. al cambiar de idioma)
        const selected = qs('input[name="actionDetail"]:checked', el.skillGroup)?.value || DEFAULT_SKILL;
        el.skillGroup.innerHTML = SKILLS.map(
            (skill, i) => `
            <input class="btn-check" type="radio" name="actionDetail" id="skill-${skill.key}" value="${skill.key}"
                autocomplete="off" ${skill.key === selected ? 'checked' : ''}>
            <label class="btn skill-chip skill-chip--c${(i % SKILL_COLOR_COUNT) + 1} action-menu__skill" for="skill-${skill.key}">
                <span class="skill-chip__emoji" aria-hidden="true">${skill.emoji}</span> ${escapeHtml(i18n.skill(skill.key))}</label>`
        ).join('');
    }

    /**
     * Fila de recepción del menú: los jugadores del equipo que RECIBE (el contrario
     * al que saca) con botones 3·2·1·0. Un solo toque registra quién recibió y con qué
     * calidad; tocar de nuevo lo deselecciona. Con más de 2 jugadores por equipo se
     * toca primero al receptor (ver VP.roster). Si la app se equivocó de equipo,
     * «⇄ Recibió el otro equipo» lo cambia.
     */
    function renderReceptionChoices() {
        const { config } = store.getState();
        const receivingTeam = pendingReceivingTeam || VP.rules.opponentOf(store.getServingTeam());
        el.receptionTeam.textContent = store.getTeamName(receivingTeam);
        el.receptionRows.innerHTML = VP.roster.receptionRows({
            config,
            team: receivingTeam,
            reception: pendingReception,
            draft: pendingReceiver,
            rowClass: 'd-flex align-items-center gap-2'
        });
    }

    /** Reloj de Bogotá (hora oficial de referencia del proyecto). */
    function renderRealClock() {
        const time = new Intl.DateTimeFormat(i18n.getLocale(), {
            timeZone: 'America/Bogota',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false
        }).format(new Date());
        el.realClock.textContent = t('scout.bogotaClock', { time });
    }

    /** Cronómetro oficial y estado de sus botones. */
    function renderStopwatch() {
        const { isTimerRunning } = store.getState();
        el.stopwatch.textContent = formatDuration(store.getElapsedSeconds());
        el.timerPlay.disabled = isTimerRunning || !store.hasMatch() || store.isMatchOver();
        el.timerPause.disabled = !isTimerRunning;
    }

    /** Cajitas de sets ganados de cada equipo. */
    function renderSetBoxes() {
        const state = store.getState();
        const matchRules = store.getRules();
        const boxes = { A: [], B: [] };

        for (let i = 0; i < matchRules.maxSets; i++) {
            const winner = VP.rules.getSetWinner(state.sets[i], i, matchRules);
            ['A', 'B'].forEach((team) => {
                const won = winner === team ? `sets-tracker__box--won-${team.toLowerCase()}` : '';
                const label = t(winner === team ? 'scout.setBoxWon' : 'scout.setBox', { set: i + 1 });
                boxes[team].push(`<span class="sets-tracker__box ${won}" aria-label="${escapeHtml(label)}"></span>`);
            });
        }
        el.setBoxesA.innerHTML = boxes.A.join('');
        el.setBoxesB.innerHTML = boxes.B.join('');
    }

    /** Botones de jugador de los dos equipos (tantos como la modalidad del partido). */
    function renderPlayerButtons(config) {
        el.playersA.innerHTML = VP.roster.playerButtons(config, 'A');
        el.playersB.innerHTML = VP.roster.playerButtons(config, 'B');
        const suggested = pendingDictation?.playerId;
        if (suggested) qs(`.player-btn[data-player="${suggested}"]`, el.menu)?.classList.add('player-btn--suggested');
    }

    /** La frase dictada, encima del menú, si el punto viene del 🎤. */
    function renderVoiceLine() {
        const voice = pendingDictation?.voice;
        el.voiceLine.hidden = !voice;
        if (voice) el.voiceLine.textContent = t('rallyVoice.line', { text: voice.text });
    }

    /** Repinta toda la vista a partir del estado del store. */
    function render() {
        if (!store.hasMatch()) return;
        const state = store.getState();
        const { config } = state;
        const set = store.getCurrentSet();
        const won = store.getSetsWon();
        const matchOver = store.isMatchOver();

        // Equipos y logos
        el.nameA.textContent = config.teamA;
        el.nameB.textContent = config.teamB;
        el.setNameA.textContent = config.teamA;
        el.setNameB.textContent = config.teamB;
        [
            [el.logoA, config.teamA],
            [el.logoB, config.teamB]
        ].forEach(([img, name]) => {
            img.src = teamSrc(name);
            img.alt = t('scout.logoOf', { name });
            img.hidden = false;
        });
        renderPlayerButtons(config);

        // Marcador con animación de "salto" cuando cambia
        setTextWithBump(el.scoreA, set.scoreA, 'scoreboard__score--bump');
        setTextWithBump(el.scoreB, set.scoreB, 'scoreboard__score--bump');

        // Indicador de saque
        const serving = store.getServingTeam();
        el.serveA.hidden = matchOver || serving !== 'A';
        el.serveB.hidden = matchOver || serving !== 'B';

        // Etiqueta del set en juego
        const target = VP.rules.getSetTarget(state.currentSetIndex, store.getRules());
        el.setLabel.innerHTML = matchOver
            ? t('scout.matchWon', { team: `<strong>${escapeHtml(store.getTeamName(store.getMatchWinner()))}</strong>`, a: won.A, b: won.B })
            : escapeHtml(t('scout.setLabel', { set: state.currentSetIndex + 1, target, a: won.A, b: won.B }));

        // Tiempos muertos
        el.toLabelA.textContent = t('scout.timeoutLabel', { team: config.teamA });
        el.toLabelB.textContent = t('scout.timeoutLabel', { team: config.teamB });
        const maxTimeouts = store.getMaxTimeouts();
        el.toCountA.textContent = `(${set.timeoutsA}/${maxTimeouts})`;
        el.toCountB.textContent = `(${set.timeoutsB}/${maxTimeouts})`;
        el.timeoutA.disabled = matchOver || set.timeoutsA >= maxTimeouts;
        el.timeoutB.disabled = matchOver || set.timeoutsB >= maxTimeouts;

        // Si el partido terminó, el botón de finalizar llama la atención
        el.endMatch.classList.toggle('btn--pulse', matchOver);
        el.undo.disabled = state.points.length === 0;
        el.voice.disabled = matchOver;

        // Borde y nombre de cada equipo en su campo; con ⇅, B arriba (sólo cambia cómo se ve)
        const flipped = store.isCourtFlipped();
        VP.courtSides.apply(el.court, { flipped, nameA: config.teamA, nameB: config.teamB });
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

        renderSetBoxes();
        renderStopwatch();
    }

    // ---------------------------------------------------------------------
    // Interacción con la cancha
    // ---------------------------------------------------------------------

    /**
     * Toque en la cancha o zona libre: calcula la posición relativa a la
     * cancha (no a la zona libre), por eso puede ser < 0 o > 100 si el balón
     * cayó fuera. Con la cancha girada se pasa a A arriba, que es como se guarda.
     */
    function handleCourtClick(event) {
        if (!store.hasMatch()) return;
        if (store.isMatchOver()) {
            actions.announceOutcome({ ok: false, reason: 'match-over' });
            return;
        }

        const rect = el.court.getBoundingClientRect();
        const onScreen = {
            x: ((event.clientX - rect.left) / rect.width) * 100,
            y: ((event.clientY - rect.top) / rect.height) * 100
        };
        openMenu(VP.courtSides.view(onScreen, store.isCourtFlipped()));
    }

    /** Punto de la cancha (en %) marcado con un círculo; `modifier` para el origen dictado. */
    function placeMarker(coords, modifier = '') {
        const marker = document.createElement('div');
        marker.className = modifier ? `court-marker ${modifier}` : 'court-marker';
        marker.style.left = `${coords.x}%`;
        marker.style.top = `${coords.y}%`;
        el.court.appendChild(marker);
        return marker;
    }

    /**
     * Abre el menú para el balón que cayó en `coords`. Un toque en la cancha empieza como
     * «Punto (winner)» con el último gesto; lo dictado trae su punto/error, gesto y jugador.
     * @param {{x:number,y:number}} coords Dónde cayó (en % de la cancha).
     * @param {{actionType?:string, actionDetail?:string, playerId?:string|null,
     *   origin?:{x:number,y:number}|null, voice?:Object|null}} [dictated] Lo que llega del 🎤.
     */
    function openMenu(coords, dictated = null) {
        pendingCoords = coords;
        pendingDictation = dictated;
        pendingMarker?.remove();
        originMarker?.remove();
        pendingMarker = placeMarker(coords);
        originMarker = dictated?.origin ? placeMarker(dictated.origin, 'court-marker--origin') : null;

        // Cada punto nuevo empieza sin recepción; el gesto se mantiene salvo que se dicte otro
        const actionType = dictated?.actionType === ACTION.ERROR ? ACTION.ERROR : ACTION.POINT;
        qs(`input[name="actionType"][value="${actionType}"]`, el.menu).checked = true;
        const skill = dictated?.actionDetail && qs(`input[name="actionDetail"][value="${dictated.actionDetail}"]`, el.skillGroup);
        if (skill) skill.checked = true;
        pendingReception = null;
        pendingReceiver = null;
        pendingReceivingTeam = VP.rules.opponentOf(store.getServingTeam());
        renderReceptionChoices();
        renderPlayerButtons(store.getState().config);
        renderVoiceLine();
        el.menu.hidden = false;
        (qs('.player-btn--suggested', el.menu) || qs('.player-btn', el.menu)).focus({ preventScroll: true });
    }

    function closeMenu() {
        pendingMarker?.remove();
        originMarker?.remove();
        pendingMarker = null;
        originMarker = null;
        pendingCoords = null;
        pendingReception = null;
        pendingReceiver = null;
        pendingReceivingTeam = null;
        const hadSuggestion = Boolean(pendingDictation?.playerId);
        pendingDictation = null;
        if (hadSuggestion) qs('.player-btn--suggested', el.menu)?.classList.remove('player-btn--suggested');
        el.menu.hidden = true;
    }

    /** Clic en un jugador del menú: registra la acción en el store. */
    function handlePlayerPick(button) {
        if (!pendingCoords) return;
        const outcome = store.registerAction({
            team: button.dataset.team,
            playerId: button.dataset.player,
            actionType: qs('input[name="actionType"]:checked', el.menu).value,
            actionDetail: qs('input[name="actionDetail"]:checked', el.menu)?.value || DEFAULT_SKILL,
            coords: pendingCoords,
            origin: pendingDictation?.origin || null,
            reception: pendingReception,
            voice: pendingDictation?.voice || null
        });
        closeMenu();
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
        if (!el.menu.hidden) closeMenu();
        VP.views.rallyVoice.open({ onUse: useVoice });
    }

    /**
     * Con «✔ Registrar» se guarda en el acto, como si se hubiera tocado al jugador en el menú;
     * con «✏️ Revisar» se abre el menú con todo marcado para corregirlo.
     * Guarda también dónde se golpeó (`origen`), así el punto sale en las trayectorias de Stats.
     * @param {Object} rally Resultado de `voiceScout.resolve` (con caída y equipo).
     */
    function useVoice(rally, { register }) {
        if (register && rally.playerId) {
            const outcome = store.registerAction({
                team: rally.team,
                playerId: rally.playerId,
                actionType: rally.actionType || ACTION.POINT,
                actionDetail: rally.actionDetail,
                coords: rally.end,
                origin: rally.start,
                voice: rally.voice
            });
            actions.announceOutcome(outcome);
            return;
        }
        openMenu(rally.end, {
            actionType: rally.actionType,
            actionDetail: rally.actionDetail,
            playerId: rally.playerId,
            origin: rally.start,
            voice: rally.voice
        });
    }

    function handleTimeout(team) {
        const result = store.registerTimeout(team);
        if (result.ok) {
            toast(t('scout.timeoutTaken', { team: store.getTeamName(team) }), { type: 'info' });
        } else if (result.reason === 'limit') {
            toast(t('scout.timeoutLimit', { team: store.getTeamName(team) }), { type: 'warning' });
        } else {
            actions.announceOutcome(result);
        }
    }

    // ---------------------------------------------------------------------
    // Inicialización
    // ---------------------------------------------------------------------

    function init() {
        el = {
            court: byId('main-court'),
            freeZone: byId('free-zone'),
            menu: byId('player-menu'),
            receptionTeam: byId('reception-team'),
            receptionRows: byId('reception-rows'),
            playersA: byId('scout-players-a'),
            playersB: byId('scout-players-b'),
            skillGroup: byId('action-detail-group'),
            nameA: byId('name-team-a'),
            nameB: byId('name-team-b'),
            logoA: byId('logo-team-a'),
            logoB: byId('logo-team-b'),
            scoreA: byId('score-a'),
            scoreB: byId('score-b'),
            serveA: byId('serve-a'),
            serveB: byId('serve-b'),
            setNameA: byId('set-name-a'),
            setNameB: byId('set-name-b'),
            setBoxesA: byId('set-boxes-a'),
            setBoxesB: byId('set-boxes-b'),
            setLabel: byId('scout-set-label'),
            realClock: byId('bogota-clock'),
            stopwatch: byId('match-stopwatch'),
            timerPlay: byId('btn-timer-play'),
            timerPause: byId('btn-timer-pause'),
            timeoutA: byId('btn-timeout-a'),
            timeoutB: byId('btn-timeout-b'),
            toLabelA: byId('to-label-a'),
            toLabelB: byId('to-label-b'),
            toCountA: byId('to-count-a'),
            toCountB: byId('to-count-b'),
            undo: byId('btn-undo-action'),
            endMatch: byId('btn-end-match'),
            voice: byId('scout-voice'),
            voiceLine: byId('scout-voice-line'),
            flip: byId('scout-flip')
        };

        focus = VP.courtFocus.create({
            area: el.freeZone.closest('.court-area'),
            zone: el.freeZone,
            court: el.court,
            toggle: byId('scout-focus'),
            onUndo: actions.confirmAndUndo,
            onVoice: openVoice,
            onFlip: actions.flipCourt
        });

        renderSkillChoices();
        renderRealClock();
        setInterval(renderRealClock, 1000);

        el.freeZone.addEventListener('click', handleCourtClick);
        VP.dom.delegate(byId('scout-players'), 'click', '.player-btn', (_event, button) => handlePlayerPick(button));
        byId('cancel-point').addEventListener('click', closeMenu);
        VP.dom.delegate(el.receptionRows, 'click', '.reception__grade', (_event, button) => {
            const choice = { playerId: button.dataset.player, grade: Number(button.dataset.grade) };
            const isSame = pendingReception?.playerId === choice.playerId && pendingReception.grade === choice.grade;
            pendingReception = isSame ? null : choice;
            renderReceptionChoices();
        });
        // 3 o más jugadores: tocar al receptor muestra su 3·2·1·0
        VP.dom.delegate(el.receptionRows, 'click', '.reception__receiver', (_event, button) => {
            pendingReceiver = button.dataset.receiver;
            if (pendingReception?.playerId !== pendingReceiver) pendingReception = null;
            renderReceptionChoices();
        });
        byId('reception-switch').addEventListener('click', () => {
            if (!pendingCoords) return;
            pendingReceivingTeam = VP.rules.opponentOf(pendingReceivingTeam || VP.rules.opponentOf(store.getServingTeam()));
            pendingReception = null; // la elegida era de un jugador del otro equipo
            pendingReceiver = null;
            renderReceptionChoices();
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape' && !el.menu.hidden) closeMenu();
        });

        el.timerPlay.addEventListener('click', () => store.startTimer());
        el.timerPause.addEventListener('click', () => store.pauseTimer());
        el.timeoutA.addEventListener('click', () => handleTimeout('A'));
        el.timeoutB.addEventListener('click', () => handleTimeout('B'));
        el.undo.addEventListener('click', actions.confirmAndUndo);
        el.endMatch.addEventListener('click', actions.confirmAndFinish);
        el.voice.addEventListener('click', openVoice);
        el.flip.addEventListener('click', actions.flipCourt);

        // El store avisa: 'change' repinta todo, 'tick' sólo el cronómetro
        store.subscribe((event) => (event === 'tick' ? renderStopwatch() : render()));
        i18n.onChange(() => {
            renderSkillChoices();
            renderRealClock();
            if (!el.menu.hidden) {
                renderReceptionChoices();
                renderVoiceLine();
            }
            render();
        });
        VP.router.register('vista-registro', {
            onEnter: () => {
                focus.setActive(false); // la «cancha grande» no se queda abierta al volver a la vista
                render();
            }
        });
    }

    VP.views = VP.views || {};
    VP.views.scout = Object.freeze({ init, render });
})(window);

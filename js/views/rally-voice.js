/**
 * @file rally-voice.js
 * @description «🎤 Dictar» de Scout y Swipe: dictar un rally mirando un mapa de zonas numeradas.
 *
 * Diálogo `#rally-voice-dialog` (uno solo, lo abren las dos vistas con su `onUse`):
 *   1. Mapa de la cancha con las 18 zonas (ui/zone-map.js): se mira el número y se dice.
 *   2. 🎤 (arranca solo al abrir, si el navegador dicta) o se escribe la frase:
 *      «Ana, ataque del 8 al 14». Cada cambio se interpreta al momento
 *      (core/voice-scout.js) y el mapa marca origen, caída y la flecha.
 *   3. «Lo entendido»: jugador, gesto, zonas y punto/error, con lo que falta y los avisos.
 *      Tocar una zona del mapa corrige el origen o la caída sin volver a hablar, y tocar el
 *      chip de punto/error lo cambia. Si la app leyó las zonas al revés (el jugador no puede
 *      golpear desde el campo rival) lo dice, con «Dejarlo como lo dije» y «⇅ Girar la cancha».
 *   4. «✔ Registrar» (si se sabe el jugador) o «✏️ Revisar»: cierra y se lo pasa a la vista
 *      (`onUse`). Swipe abre su hoja y Scout su menú de siempre, con todo marcado.
 *
 * Con la cancha girada (⇅) el mapa también lo está: los números siguen en su sitio de la
 * pantalla (1-9 arriba) y arriba juega B. Lo dicho y lo tocado son zonas de pantalla y se
 * pasan a A arriba (`voiceScout.mirrorZone`) antes de resolver; la frase guardada lleva `flipped: true`.
 *
 * Sin IA ni red: sólo el audio va al servicio de voz del navegador, como el 🎤 de los nombres.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, openModal, closeModal } = VP.dom;
    const { escapeHtml } = VP.utils;
    const { SKILLS, ACTION } = VP.constants;
    const voiceScout = VP.voiceScout;
    const store = VP.matchStore;
    const i18n = VP.i18n;
    const { t } = i18n;

    let el = {};
    let map = null;
    /**
     * parsed: lo entendido de la frase; override: zonas tocadas en el mapa (de pantalla);
     * turn: leer las zonas al revés (null = lo decide la app); result: punto/error elegido a mano;
     * onUse: quién recibe el rally.
     */
    const state = { parsed: null, override: {}, turn: null, result: null, onUse: null };

    const config = () => store.getState().config || {};
    const nameOf = (id) => config()[`p${id}`] || id;
    const firstName = (id) => String(nameOf(id)).trim().split(/\s+/)[0] || id;
    const teamName = (team) => store.getTeamName(team);
    const flipped = () => store.isCourtFlipped();
    /** Zona de pantalla ↔ zona guardada (con A arriba): con la cancha girada, la del otro lado. */
    const screenZone = (zone) => (flipped() ? voiceScout.mirrorZone(zone) : zone);

    /**
     * Lo entendido más lo corregido a mano (zonas de pantalla, al revés, punto/error), ya
     * convertido en rally con A arriba.
     * @param {{manualResult?: string|null}} [changes] Para calcular el resultado sin el elegido a mano.
     */
    function current(changes = {}) {
        const cfg = config();
        const parsed = state.parsed || voiceScout.parse('', { config: cfg });
        const said = { ...parsed, ...state.override };
        const rally = voiceScout.resolve(
            { ...said, from: screenZone(said.from), to: screenZone(said.to), turn: state.turn, manualResult: state.result, ...changes },
            { config: cfg }
        );
        // La frase lleva los números de la cancha al revés si se leyó al revés o si la cancha está girada (no las dos)
        if (flipped() !== Boolean(rally.voice.flipped)) rally.voice = { ...rally.voice, flipped: true };
        else delete rally.voice.flipped;
        return rally;
    }

    // ---------------------------------------------------------------------
    // Pintado
    // ---------------------------------------------------------------------

    /** Ejemplos con los nombres del partido y la lista de jugadores («A1 Ana · …»). */
    function renderStatic() {
        const cfg = config();
        el.examples.textContent = t('rallyVoice.examples', { a: firstName('A1'), b: firstName('B1') });
        const list = VP.modality
            .rosterIds(cfg)
            .map((id) => (cfg[`p${id}`] ? `${id} ${cfg[`p${id}`]}` : id))
            .join(' · ');
        el.players.textContent = t('rallyVoice.players', { list });
        // Cada equipo junto a su fondo del mapa, con sus zonas (de pantalla): con la cancha girada, B arriba
        const [top, bottom] = flipped() ? ['B', 'A'] : ['A', 'B'];
        const half = voiceScout.ZONE_COUNT / 2;
        el.teamA.textContent = t('rallyVoice.teamZones', { team: teamName(top), first: 1, last: half });
        el.teamB.textContent = t('rallyVoice.teamZones', { team: teamName(bottom), first: half + 1, last: voiceScout.ZONE_COUNT });
        el.teamA.classList.toggle('rally-voice__team--a', top === 'A');
        el.teamA.classList.toggle('rally-voice__team--b', top === 'B');
        el.teamB.classList.toggle('rally-voice__team--a', bottom === 'A');
        el.teamB.classList.toggle('rally-voice__team--b', bottom === 'B');
    }

    function warningText({ code, params }) {
        if (code === 'ambiguousPlayer') return t('rallyVoice.warnings.ambiguousPlayer', { names: params.ids.map(nameOf).join(', ') });
        if (code === 'sideMismatch') {
            return t('rallyVoice.warnings.sideMismatch', {
                zone: screenZone(params.zone),
                zoneTeam: teamName(params.zoneTeam),
                name: nameOf(params.playerId),
                team: teamName(params.team)
            });
        }
        if (code === 'resultMismatch') {
            const key = params.result === ACTION.POINT ? 'resultMismatchPoint' : 'resultMismatchError';
            return t(`rallyVoice.warnings.${key}`, { team: teamName(params.zoneTeam) });
        }
        return t(`rallyVoice.warnings.${code}`, params);
    }

    /** Botón que lee las zonas al revés, o las deja como se dijeron si ya lo están. */
    const turnAction = (rally) => ({ action: 'turn', label: t(rally.turned ? 'rallyVoice.turned.keep' : 'rallyVoice.turnAction') });

    /** Botones de un aviso: los que se arreglan leyendo las zonas al revés (si ya se leyó, el botón está en su nota). */
    function warningActions(rally, { code, params }) {
        if (rally.turned) return [];
        if (code === 'sideMismatch' || (code === 'resultMismatch' && params.canTurn)) return [turnAction(rally)];
        return [];
    }

    /** «↻ Leí las zonas al revés…», con «Dejarlo como lo dije» y «⇅ Girar la cancha». */
    function turnedNote(rally) {
        const who = rally.playerId ? firstName(rally.playerId) : teamName(rally.team);
        const rival = teamName(rally.team === 'A' ? 'B' : 'A');
        return {
            text: rally.autoTurned ? t('rallyVoice.turned.auto', { who, rival }) : t('rallyVoice.turned.manual'),
            warn: false,
            actions: [turnAction(rally), { action: 'flip', label: t('rallyVoice.turned.flip') }]
        };
    }

    /** Texto del chip de punto/error: de dónde sale (lo dicho, a mano o dónde cayó). */
    function resultText(rally) {
        const label = t(rally.actionType === ACTION.POINT ? 'swipe.point' : 'swipe.error');
        let why = '';
        if (rally.resultSource === 'manual') why = t('rallyVoice.result.manual');
        else if (rally.resultSource === 'said') why = t('rallyVoice.result.said');
        else if (rally.reason) why = t(`swipe.reason.${rally.reason}`);
        return why ? `${label} · ${why}` : label;
    }

    /** Chips de lo entendido: jugador, gesto, zonas y resultado. */
    function renderUnderstood(rally) {
        const hasText = Boolean(el.text.value.trim()) || rally.voice.from !== null || rally.voice.to !== null;
        el.empty.hidden = hasText;
        el.understood.hidden = !hasText;
        if (!hasText) return;

        let who = t('rallyVoice.noPlayer');
        if (rally.playerId) who = t('rallyVoice.player', { name: nameOf(rally.playerId), team: teamName(rally.team) });
        else if (rally.team) who = t('rallyVoice.teamOnly', { team: teamName(rally.team) });

        const skill = SKILLS.find((s) => s.key === rally.actionDetail);
        const serve = rally.actionDetail === 'Saque';
        // Las zonas, como se ven (y se dicen) en el mapa
        const saidFrom = screenZone(rally.voice.from);
        const saidTo = screenZone(rally.voice.to);
        const from = saidFrom ?? (serve && rally.start ? t('rallyVoice.serveZone') : '?');
        let to = saidTo ?? '?';
        if (state.parsed?.net) to = t('rallyVoice.net');
        else if (state.parsed?.out) to = saidTo ? t('rallyVoice.outOf', { zone: saidTo }) : t('rallyVoice.out');

        const chips = [
            { mod: rally.playerId ? 'ok' : 'missing', text: who },
            { mod: 'ok', text: `${skill?.emoji || ''} ${i18n.skill(rally.actionDetail)}` },
            { mod: rally.end ? 'ok' : 'missing', text: t('rallyVoice.route', { from, to }) }
        ];
        let html = chips
            .map((chip) => `<li class="rally-voice__chip rally-voice__chip--${chip.mod}">${escapeHtml(chip.text)}</li>`)
            .join('');
        // Punto/error se cambia con un toque: «✔ Registrar» guarda lo que se ve
        if (rally.actionType) {
            const mod = rally.actionType === ACTION.POINT ? 'point' : 'error';
            html += `<li class="rally-voice__slot"><button type="button" class="rally-voice__chip rally-voice__chip--${mod} rally-voice__chip--toggle"
                data-voice-action="result" title="${escapeHtml(t('rallyVoice.result.toggle'))}">${escapeHtml(resultText(rally))}
                <span class="rally-voice__swap" aria-hidden="true">⇄</span></button></li>`;
        }
        el.chips.innerHTML = html;

        const notes = [
            ...(rally.turned ? [turnedNote(rally)] : []),
            ...rally.missing.map((what) => ({ text: t(`rallyVoice.missing.${what}`), warn: false, actions: [] })),
            ...rally.warnings.map((warning) => ({ text: warningText(warning), warn: true, actions: warningActions(rally, warning) }))
        ];
        el.notes.hidden = !notes.length;
        el.notes.innerHTML = notes
            .map((note) => {
                const buttons = note.actions
                    .map((a) => `<button type="button" class="btn btn-link btn-sm voice-panel__note-action" data-voice-action="${a.action}">${escapeHtml(a.label)}</button>`)
                    .join('');
                const actions = buttons ? `<span class="voice-panel__note-actions">${buttons}</span>` : '';
                return `<li class="voice-panel__note${note.warn ? ' voice-panel__note--warn' : ''}">${escapeHtml(note.text)}${actions}</li>`;
            })
            .join('');
    }

    function renderButtons(rally) {
        const ready = Boolean(rally.end && rally.team) && !store.isMatchOver();
        el.review.disabled = !ready;
        el.register.disabled = !(ready && rally.playerId);
        el.register.textContent = rally.playerId ? t('rallyVoice.registerAs', { name: firstName(rally.playerId) }) : t('rallyVoice.register');
    }

    function render() {
        const cfg = config();
        const rally = current();
        const flip = flipped();
        map.render({
            geometry: VP.board.getGeometry(cfg),
            from: screenZone(rally.voice.from),
            to: screenZone(rally.voice.to),
            start: VP.courtSides.view(rally.start, flip),
            end: VP.courtSides.view(rally.end, flip),
            flipped: flip,
            team: rally.team,
            label: rally.playerId ? VP.swipeScout.playerLabels(cfg)[rally.playerId] : '',
            isError: rally.actionType === ACTION.ERROR
        });
        renderUnderstood(rally);
        renderButtons(rally);
    }

    // ---------------------------------------------------------------------
    // Acciones
    // ---------------------------------------------------------------------

    function interpret(text) {
        state.parsed = text.trim() ? voiceScout.parse(text, { config: config() }) : null;
        // Una frase nueva manda sobre lo corregido antes
        state.override = {};
        state.turn = null;
        state.result = null;
        render();
    }

    function setListening(on) {
        el.listening.hidden = !on;
        el.micName.textContent = t(on ? 'rallyVoice.micStop' : 'rallyVoice.mic');
    }

    function handleMic() {
        const started = VP.voiceInput.dictate(el.mic, {
            activeClass: 'voice-panel__mic--listening',
            continuous: false,
            onText: (text, done) => {
                if (text || done) {
                    el.text.value = text;
                    interpret(text);
                }
                if (done) setListening(false);
            }
        });
        if (started) {
            setListening(true);
            el.text.value = '';
            interpret('');
        }
    }

    /**
     * Tocar el mapa: sin origen, la zona es el origen; con origen y sin caída, la caída;
     * con las dos, se empieza otra vez por el origen. Se parte de las zonas que se ven (ya
     * leídas al revés, si tocaba), y lo tocado se queda tal cual.
     */
    function handleZone(zone) {
        const rally = current();
        const from = screenZone(rally.voice.from);
        const to = screenZone(rally.voice.to);
        if (from === null) state.override = { from: zone, to };
        else if (to === null) state.override = { from, to: zone };
        else state.override = { from: zone, to: null };
        state.turn = false;
        render();
    }

    /** Botones de «Lo entendido»: cambiar punto/error, leer al revés y girar la cancha. */
    function handleAction(action) {
        const rally = current();
        if (action === 'result') {
            const next = rally.actionType === ACTION.POINT ? ACTION.ERROR : ACTION.POINT;
            // Otro toque lo devuelve a lo que salía solo (y deja de contar como cambiado a mano)
            state.result = next === current({ manualResult: null }).actionType ? null : next;
        } else if (action === 'turn') {
            state.turn = !rally.turned;
        } else if (action === 'flip') {
            // La jugada no cambia: las mismas zonas, ahora vistas con la cancha girada
            VP.views.matchActions.flipCourt();
            state.override = { from: screenZone(rally.voice.from), to: screenZone(rally.voice.to) };
            state.turn = false;
            renderStatic();
        } else {
            return;
        }
        render();
    }

    function use(register) {
        const rally = current();
        if (!rally.end || !rally.team || (register && !rally.playerId)) return;
        const onUse = state.onUse;
        closeModal(el.dialog);
        onUse?.(rally, { register });
    }

    // ---------------------------------------------------------------------
    // API
    // ---------------------------------------------------------------------

    /**
     * Abre el diálogo con el mapa y empieza a escuchar (si el navegador dicta).
     * @param {Object} options
     * @param {(rally: Object, options: {register: boolean}) => void} options.onUse Recibe el rally de
     *   `voiceScout.resolve` al pulsar «✔ Registrar» (register: true) o «✏️ Revisar».
     */
    function open({ onUse }) {
        state.onUse = onUse;
        state.parsed = null;
        state.override = {};
        state.turn = null;
        state.result = null;
        el.text.value = '';
        setListening(false);
        el.unsupported.hidden = VP.voiceInput.isSupported();
        el.mic.hidden = !VP.voiceInput.isSupported();
        renderStatic();
        render();
        openModal(el.dialog);
        if (VP.voiceInput.isSupported()) handleMic();
        else el.text.focus();
    }

    function init() {
        el = {
            dialog: byId('rally-voice-dialog'),
            mapHost: byId('rally-voice-map'),
            teamA: byId('rally-voice-team-a'),
            teamB: byId('rally-voice-team-b'),
            text: byId('rally-voice-text'),
            mic: byId('rally-voice-mic'),
            micName: byId('rally-voice-mic-name'),
            listening: byId('rally-voice-listening'),
            unsupported: byId('rally-voice-unsupported'),
            examples: byId('rally-voice-examples'),
            players: byId('rally-voice-players'),
            empty: byId('rally-voice-empty'),
            understood: byId('rally-voice-understood'),
            chips: byId('rally-voice-chips'),
            notes: byId('rally-voice-notes'),
            register: byId('rally-voice-register'),
            review: byId('rally-voice-review')
        };

        map = VP.zoneMap.create({
            onZone: handleZone,
            zoneLabel: (zone) => t('rallyVoice.zoneLabel', { zone, team: teamName(voiceScout.zoneTeam(screenZone(zone))) })
        });
        map.svg.setAttribute('aria-label', t('rallyVoice.mapLabel'));
        el.mapHost.append(map.svg);

        el.mic.addEventListener('click', handleMic);
        el.text.addEventListener('input', () => interpret(el.text.value));
        el.text.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter' || event.shiftKey) return;
            event.preventDefault(); // una frase: Enter registra (o abre la hoja si falta el jugador)
            if (!el.register.disabled) use(true);
            else if (!el.review.disabled) use(false);
        });
        const onAction = (event) => {
            const button = event.target.closest('[data-voice-action]');
            if (button) handleAction(button.dataset.voiceAction);
        };
        el.chips.addEventListener('click', onAction);
        el.notes.addEventListener('click', onAction);
        el.register.addEventListener('click', () => use(true));
        el.review.addEventListener('click', () => use(false));
        el.dialog.addEventListener('close', () => {
            VP.voiceInput.stop();
            setListening(false);
        });
        i18n.onChange(() => {
            map.svg.setAttribute('aria-label', t('rallyVoice.mapLabel'));
            if (!el.dialog.open) return;
            renderStatic();
            render();
        });
    }

    VP.views = VP.views || {};
    VP.views.rallyVoice = Object.freeze({ init, open });
})(window);

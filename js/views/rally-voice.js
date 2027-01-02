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
 *      Tocar una zona del mapa corrige el origen o la caída sin volver a hablar.
 *   4. «✔ Registrar» (si se sabe el jugador) o «✏️ Revisar»: cierra y se lo pasa a la vista
 *      (`onUse`). Swipe abre su hoja y Scout su menú de siempre, con todo marcado.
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
    /** parsed: lo entendido de la frase; override: zonas tocadas en el mapa; onUse: quién recibe el rally. */
    const state = { parsed: null, override: {}, onUse: null };

    const config = () => store.getState().config || {};
    const nameOf = (id) => config()[`p${id}`] || id;
    const firstName = (id) => String(nameOf(id)).trim().split(/\s+/)[0] || id;
    const teamName = (team) => store.getTeamName(team);

    /** Lo entendido más las zonas tocadas, ya convertido en rally. */
    function current() {
        const cfg = config();
        const parsed = state.parsed || voiceScout.parse('', { config: cfg });
        return voiceScout.resolve({ ...parsed, ...state.override }, { config: cfg });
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
        // Cada equipo junto a su fondo del mapa, con sus zonas
        el.teamA.textContent = t('rallyVoice.teamZones', { team: cfg.teamA, first: 1, last: voiceScout.ZONE_COUNT / 2 });
        el.teamB.textContent = t('rallyVoice.teamZones', { team: cfg.teamB, first: voiceScout.ZONE_COUNT / 2 + 1, last: voiceScout.ZONE_COUNT });
    }

    function warningText({ code, params }) {
        if (code === 'ambiguousPlayer') return t('rallyVoice.warnings.ambiguousPlayer', { names: params.ids.map(nameOf).join(', ') });
        if (code === 'sideMismatch') {
            return t('rallyVoice.warnings.sideMismatch', {
                zone: params.zone,
                zoneTeam: teamName(params.zoneTeam),
                name: nameOf(params.playerId),
                team: teamName(params.team)
            });
        }
        return t(`rallyVoice.warnings.${code}`, params);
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
        const from = rally.voice.from ?? (serve && rally.start ? t('rallyVoice.serveZone') : '?');
        let to = rally.voice.to ?? '?';
        if (state.parsed?.net) to = t('rallyVoice.net');
        else if (state.parsed?.out) to = rally.voice.to ? t('rallyVoice.outOf', { zone: rally.voice.to }) : t('rallyVoice.out');

        const chips = [
            { mod: rally.playerId ? 'ok' : 'missing', text: who },
            { mod: 'ok', text: `${skill?.emoji || ''} ${i18n.skill(rally.actionDetail)}` },
            { mod: rally.end ? 'ok' : 'missing', text: t('rallyVoice.route', { from, to }) }
        ];
        if (rally.actionType) {
            const reason = rally.reason ? ` · ${t(`swipe.reason.${rally.reason}`)}` : '';
            chips.push({ mod: rally.actionType === ACTION.POINT ? 'point' : 'error', text: `${t(rally.actionType === ACTION.POINT ? 'swipe.point' : 'swipe.error')}${reason}` });
        }
        el.chips.innerHTML = chips
            .map((chip) => `<li class="rally-voice__chip rally-voice__chip--${chip.mod}">${escapeHtml(chip.text)}</li>`)
            .join('');

        const notes = [
            ...rally.missing.map((what) => ({ text: t(`rallyVoice.missing.${what}`), warn: false })),
            ...rally.warnings.map((warning) => ({ text: warningText(warning), warn: true }))
        ];
        el.notes.hidden = !notes.length;
        el.notes.innerHTML = notes
            .map((note) => `<li class="voice-panel__note${note.warn ? ' voice-panel__note--warn' : ''}">${escapeHtml(note.text)}</li>`)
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
        map.render({
            geometry: VP.board.getGeometry(cfg),
            from: rally.voice.from,
            to: rally.voice.to,
            start: rally.start,
            end: rally.end,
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
        state.override = {}; // una frase nueva manda sobre lo tocado antes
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
     * con las dos, se empieza otra vez por el origen.
     */
    function handleZone(zone) {
        const { from, to } = current().voice;
        if (from === null) state.override = { ...state.override, from: zone };
        else if (to === null) state.override = { ...state.override, to: zone };
        else state.override = { from: zone, to: null };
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
            zoneLabel: (zone) => t('rallyVoice.zoneLabel', { zone, team: teamName(voiceScout.zoneTeam(zone)) })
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

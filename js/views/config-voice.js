/**
 * @file config-voice.js
 * @description «🎤 Configurar hablando» de Config: dictar el partido en lenguaje natural.
 *
 * Diálogo `#config-voice-dialog`:
 *   1. 🎤 (arranca solo al abrir, si el navegador dicta; escucha hasta «Parar») o se escribe:
 *      «El equipo A es Tiburones con Ana y Lucía, el equipo B es Delfines con Juan y Sara,
 *      al mejor de 3 a 21, saca primero Delfines».
 *   2. Cada cambio se interpreta al momento (core/voice-config.js) y «Lo entendido» muestra
 *      qué se va a poner en cada campo, con lo que no se entendió y lo que el torneo no deja cambiar.
 *   3. «✔ Poner en el formulario» cierra y se lo pasa a Config (`onApply`), que rellena los
 *      campos para revisarlos antes de «Empezar partido». Lo que no se dijo no se toca.
 *
 * Sin IA ni red: sólo el audio va al servicio de voz del navegador, como el 🎤 de los nombres.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, openModal, closeModal } = VP.dom;
    const { escapeHtml } = VP.utils;
    const voiceConfig = VP.voiceConfig;
    const i18n = VP.i18n;
    const { t } = i18n;

    /** Nombres de ejemplo para las modalidades de más de 2 jugadores por equipo. */
    const EXAMPLE_NAMES = {
        A: ['Ana', 'Lucía', 'Marta', 'Sofía', 'Elena', 'Paula'],
        B: ['Juan', 'Pedro', 'Luis', 'Carlos', 'Diego', 'Mateo']
    };

    let el = {};
    /**
     * getContext: lo que Config sabe del formulario ({ modality, modalityLock, tournamentLock, current });
     * onApply: recibe lo entendido; parsed: lo entendido de la frase actual.
     */
    const state = { getContext: null, onApply: null, parsed: null, base: '', listening: false };

    const context = () => state.getContext?.() || { modality: VP.activeModality.getId(), current: {} };

    function interpret() {
        const ctx = context();
        state.parsed = voiceConfig.parse(el.text.value, {
            modality: ctx.modality,
            lockModality: Boolean(ctx.modalityLock),
            current: ctx.current
        });
        render();
    }

    // ---------------------------------------------------------------------
    // Pintado
    // ---------------------------------------------------------------------

    /** Ejemplo con tantos jugadores como la modalidad del formulario. */
    function renderExamples() {
        const size = VP.modality.teamSize(context().modality);
        if (size === 2) {
            el.examples.textContent = t('configVoice.examples', { example: t('configVoice.example2') });
            return;
        }
        const list = (team) => EXAMPLE_NAMES[team].slice(0, size).join(', ');
        el.examples.textContent = t('configVoice.examples', { example: t('configVoice.exampleN', { a: list('A'), b: list('B') }) });
    }

    /** Modalidad con la que quedará el formulario: la dicha, si se puede cambiar. */
    const targetModality = (parsed, ctx) => (parsed.modality && !ctx.modalityLock ? parsed.modality : ctx.modality);

    /** «Ana García, #7 Lucía»: los jugadores dichos de un equipo, por orden. */
    function playersText(parsed, team, ctx) {
        const modalityId = targetModality(parsed, ctx);
        const jerseys = VP.modality.get(modalityId).jerseys;
        return VP.modality
            .teamPlayerIds(team, modalityId)
            .filter((id) => parsed.players[id])
            .map((id) => (jerseys && parsed.jerseys[id] ? `#${parsed.jerseys[id]} ${parsed.players[id]}` : parsed.players[id]))
            .join(', ');
    }

    /** Filas de «Lo entendido»: [etiqueta, valor, ¿bloqueado?, modificador de la etiqueta]. */
    function summaryRows(parsed, ctx) {
        const rows = [];
        const rulesLocked = Boolean(ctx.tournamentLock);
        if (parsed.modality && parsed.modality !== ctx.modality) {
            rows.push({ term: t('configVoice.terms.modality'), parts: [{ text: i18n.modalityLongLabel(parsed.modality), locked: Boolean(ctx.modalityLock) }] });
        }
        ['A', 'B'].forEach((team) => {
            const name = parsed[`team${team}`];
            const players = playersText(parsed, team, ctx);
            if (!name && !players) return;
            const parts = [];
            if (name) parts.push({ text: name, locked: rulesLocked, strong: true });
            if (players) parts.push({ text: players });
            rows.push({ term: t(`common.team${team}`), mod: team.toLowerCase(), parts });
        });
        if (parsed.maxSets) rows.push({ term: t('configVoice.terms.sets'), parts: [{ text: t(`config.sets${parsed.maxSets}`), locked: rulesLocked }] });
        if (parsed.ptsNormal) rows.push({ term: t('configVoice.terms.points'), parts: [{ text: String(parsed.ptsNormal), locked: rulesLocked }] });
        if (parsed.ptsTiebreak) rows.push({ term: t('configVoice.terms.tiebreak'), parts: [{ text: String(parsed.ptsTiebreak), locked: rulesLocked }] });
        if (parsed.firstServer) {
            const team = parsed.firstServer;
            const name = parsed[`team${team}`] || ctx.current?.[`team${team}`] || t(`common.team${team}`);
            rows.push({ term: t('configVoice.terms.serve'), parts: [{ text: `🏐 ${name}` }] });
        }
        if (parsed.sideChangeEnabled !== null) {
            rows.push({
                term: t('configVoice.terms.court'),
                parts: [{ text: t(parsed.sideChangeEnabled ? 'configVoice.sideChangeOn' : 'configVoice.sideChangeOff'), locked: rulesLocked }]
            });
        }
        return rows;
    }

    function warningText({ code, params }) {
        if (code === 'extraPlayers') {
            const team = state.parsed[`team${params.team}`] || context().current?.[`team${params.team}`] || t(`common.team${params.team}`);
            return t('configVoice.warnings.extraPlayers', { team, size: params.size });
        }
        return t(`configVoice.warnings.${code}`, params);
    }

    /** Avisos que dependen del formulario: modalidad o campos que fija el torneo. */
    function contextWarnings(parsed, ctx) {
        const notes = [];
        if (parsed.modality && parsed.modality !== ctx.modality && ctx.modalityLock) {
            notes.push(ctx.modalityLock === 'tournament'
                ? t('configVoice.warnings.modalityTournament')
                : t('configVoice.warnings.modalityLocked', { name: i18n.modalityLongLabel(ctx.modality) }));
        }
        const touchesLocked = parsed.teamA || parsed.teamB || parsed.maxSets || parsed.ptsNormal || parsed.ptsTiebreak || parsed.sideChangeEnabled !== null;
        if (ctx.tournamentLock && touchesLocked) notes.push(t('configVoice.warnings.tournamentLocked'));
        return notes;
    }

    /** ¿Queda algo que poner en el formulario (lo bloqueado no cuenta)? */
    function hasSomethingToApply(parsed, ctx) {
        const modality = parsed.modality && parsed.modality !== ctx.modality && !ctx.modalityLock;
        const free = Object.keys(parsed.players).length || parsed.firstServer;
        const lockable = parsed.teamA || parsed.teamB || parsed.maxSets || parsed.ptsNormal || parsed.ptsTiebreak || parsed.sideChangeEnabled !== null;
        return Boolean(modality || free || (lockable && !ctx.tournamentLock));
    }

    function render() {
        const ctx = context();
        const parsed = state.parsed;
        const hasText = Boolean(el.text.value.trim());
        const rows = parsed ? summaryRows(parsed, ctx) : [];
        const notes = parsed
            ? [
                  ...parsed.notes.map((note) => ({ text: t(`configVoice.notes.${note.code}`, note.params), warn: false })),
                  ...parsed.warnings.map((warning) => ({ text: warningText(warning), warn: true })),
                  ...contextWarnings(parsed, ctx).map((text) => ({ text, warn: true }))
              ]
            : [];

        el.empty.hidden = hasText && (rows.length > 0 || notes.length > 0);
        el.summary.hidden = !rows.length;
        el.summary.innerHTML = rows
            .map((row) => {
                const term = `config-voice__term${row.mod ? ` config-voice__term--${row.mod}` : ''}`;
                const value = row.parts
                    .map((part) => {
                        const text = escapeHtml(part.text);
                        if (part.locked) return `<s class="config-voice__locked">${text}</s>`;
                        return part.strong ? `<strong>${text}</strong>` : text;
                    })
                    .join(' · ');
                return `<dt class="${term}">${escapeHtml(row.term)}</dt><dd class="config-voice__value">${value}</dd>`;
            })
            .join('');
        el.notes.hidden = !notes.length;
        el.notes.innerHTML = notes
            .map((note) => `<li class="voice-panel__note${note.warn ? ' voice-panel__note--warn' : ''}">${escapeHtml(note.text)}</li>`)
            .join('');
        el.apply.disabled = !(parsed && hasSomethingToApply(parsed, ctx));
    }

    // ---------------------------------------------------------------------
    // Acciones
    // ---------------------------------------------------------------------

    function setListening(on) {
        state.listening = on;
        el.listening.hidden = !on;
        el.micName.textContent = t(on ? 'configVoice.micStop' : 'configVoice.mic');
    }

    /** Escucha hasta «Parar»: lo dicho se añade a lo que ya había escrito. */
    function handleMic() {
        const base = el.text.value.trim();
        const started = VP.voiceInput.dictate(el.mic, {
            activeClass: 'voice-panel__mic--listening',
            onText: (text, done) => {
                el.text.value = [state.base, text].filter(Boolean).join(' ');
                interpret();
                if (done) setListening(false);
            }
        });
        if (!started) {
            setListening(false);
            return;
        }
        state.base = base;
        setListening(true);
    }

    function apply() {
        if (el.apply.disabled || !state.parsed) return;
        const parsed = state.parsed;
        const onApply = state.onApply;
        closeModal(el.dialog);
        onApply?.(parsed);
    }

    // ---------------------------------------------------------------------
    // API
    // ---------------------------------------------------------------------

    /**
     * Abre el diálogo y empieza a escuchar (si el navegador dicta).
     * @param {Object} options
     * @param {() => {modality:string, modalityLock:('match'|'tournament'|null), tournamentLock:boolean,
     *   current:{teamA?:string, teamB?:string, players?:Object<string,string>}}} options.getContext
     *   Lo que hay en el formulario: modalidad, qué no se puede cambiar y los nombres escritos.
     * @param {(parsed: Object) => void} options.onApply Recibe lo de `voiceConfig.parse` al pulsar «Poner en el formulario».
     */
    function open({ getContext, onApply }) {
        state.getContext = getContext;
        state.onApply = onApply;
        state.parsed = null;
        state.base = '';
        el.text.value = '';
        setListening(false);
        const supported = VP.voiceInput.isSupported();
        el.unsupported.hidden = supported;
        el.mic.hidden = !supported;
        renderExamples();
        render();
        openModal(el.dialog);
        if (supported) handleMic();
        else el.text.focus();
    }

    function init() {
        el = {
            dialog: byId('config-voice-dialog'),
            examples: byId('config-voice-examples'),
            text: byId('config-voice-text'),
            mic: byId('config-voice-mic'),
            micName: byId('config-voice-mic-name'),
            listening: byId('config-voice-listening'),
            unsupported: byId('config-voice-unsupported'),
            empty: byId('config-voice-empty'),
            summary: byId('config-voice-summary'),
            notes: byId('config-voice-notes'),
            apply: byId('config-voice-apply')
        };

        el.mic.addEventListener('click', handleMic);
        el.text.addEventListener('input', () => {
            if (!state.listening) interpret();
        });
        el.text.addEventListener('keydown', (event) => {
            // Enter sólo escribe una línea (la frase puede ser larga); Ctrl/⌘ + Enter la pone en el formulario
            if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                apply();
            }
        });
        el.apply.addEventListener('click', apply);
        el.dialog.addEventListener('close', () => {
            VP.voiceInput.stop();
            setListening(false);
        });
        i18n.onChange(() => {
            if (!el.dialog.open) return;
            setListening(state.listening);
            renderExamples();
            render();
        });
    }

    VP.views = VP.views || {};
    VP.views.configVoice = Object.freeze({ init, open });
})(window);

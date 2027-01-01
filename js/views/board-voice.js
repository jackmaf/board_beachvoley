/**
 * @file board-voice.js
 * @description «🎤 Dictar con IA» del editor de jugadas propias (Pizarra → 🎬 Jugadas → ➕ Nueva / ✏️ Editar).
 *
 * El entrenador cuenta la jugada con sus palabras (por voz, con la Web Speech API, o escribiéndola)
 * y la app arma el prompt: la cancha, los jugadores (con su nombre si hay un partido en curso de la
 * misma modalidad), dónde empiezan, el formato de respuesta y un ejemplo (core/ai-plays.js +
 * `plays.voice.prompt`). Lo abre en el asistente que elija (mismo selector y misma preferencia,
 * `voley-ai-assistant`, que la IA de Config) o lo copia. El entrenador pega la respuesta: el JSON se
 * lee, se repara y la jugada entra en el editor, que sigue abierto para revisarla y guardarla.
 *
 * La app no llama a ninguna IA ni guarda claves: lo único que sale del dispositivo es el prompt que
 * el propio entrenador abre o pega en su asistente.
 *
 * Diálogo #voice-play-dialog: ① la jugada (🎤 Dictar) ② el asistente (✨ Abrir / 📋 Copiar / ver las
 * instrucciones) ③ la respuesta (📥 Cargar en el editor).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, openModal, closeModal } = VP.dom;
    const { t } = VP.i18n;
    const aiPlays = VP.aiPlays;

    const LISTENING_CLASS = 'voice-play__mic--listening';

    const state = {
        modalityId: 'beach-2',
        /** Primer paso de la jugada del editor: de ahí salen las posiciones de partida. */
        start: null,
        onLoad: null,
        /** Lo que había escrito al empezar a dictar: lo dictado se añade detrás. */
        base: '',
        listening: false
    };

    let el = {};

    /** Nombres de jugadores y equipos del partido en curso, si es de la modalidad del editor. */
    function matchInfo() {
        const empty = { names: {}, teams: {} };
        if (!VP.matchStore.hasMatch()) return empty;
        const { config } = VP.matchStore.getState();
        if (!config || VP.modality.idOf(config) !== state.modalityId) return empty;
        const names = {};
        VP.modality.rosterIds(state.modalityId).forEach((pid) => {
            const name = String(config[`p${pid}`] || '').trim();
            if (name) names[pid] = name;
        });
        return { names, teams: { A: config.teamA || '', B: config.teamB || '' } };
    }

    function buildPrompt() {
        const court = VP.modality.courtMeters(state.modalityId);
        const { names, teams } = matchInfo();
        const { modalityId, start } = state;
        return t('plays.voice.prompt', {
            modality: VP.i18n.modalityLongLabel(modalityId),
            transcript: el.text.value.trim(),
            width: court.width,
            length: court.length,
            net: court.length / 2,
            maxSteps: VP.customPlays.MAX_STEPS,
            skills: VP.constants.SKILLS.map((skill) => `"${skill.key}"`).join(', '),
            data: JSON.stringify(aiPlays.buildContext({ modalityId, start, names, teams })),
            example: JSON.stringify(aiPlays.buildExample({
                modalityId,
                start,
                texts: {
                    name: t('plays.voice.example.name'),
                    serve: t('plays.voice.example.serve'),
                    reception: t('plays.voice.example.reception'),
                    set: t('plays.voice.example.set'),
                    attack: t('plays.voice.example.attack'),
                    landing: t('plays.voice.example.landing')
                }
            }))
        });
    }

    /** Mensaje bajo un paso del diálogo (vacío = oculto). */
    function setStatus(node, message = '', isError = false) {
        node.textContent = message;
        node.hidden = !message;
        node.classList.toggle('voice-play__status--error', Boolean(message) && isError);
    }

    /** El prompt, o null (con el aviso) si todavía no se ha contado la jugada. */
    function promptOrWarn() {
        if (el.text.value.trim()) return buildPrompt();
        setStatus(el.askStatus, t('plays.voice.needText'), true);
        el.text.focus();
        return null;
    }

    // ---------------------------------------------------------------------
    // Pintar
    // ---------------------------------------------------------------------

    function renderPlayers() {
        const { names } = matchInfo();
        const list = VP.modality.rosterIds(state.modalityId).map((pid) => (names[pid] ? `${pid} ${names[pid]}` : pid)).join(' · ');
        el.players.textContent = t('plays.voice.players', { list });
    }

    function renderAssistant() {
        const assistant = VP.aiCoach.getAssistant(el.assistant.value);
        el.ask.textContent = t('plays.voice.ask', { name: assistant.name });
        el.note.textContent = t(assistant.param ? 'ai.notePrefilled' : 'ai.noteManual', { name: assistant.name });
    }

    function renderMic() {
        el.micName.textContent = t(state.listening ? 'plays.voice.micStop' : 'plays.voice.mic');
        el.listening.hidden = !state.listening;
    }

    /** Con «Ver las instrucciones» abierto, el texto se mantiene al día. */
    function renderPromptPreview() {
        if (el.details.open) el.prompt.value = buildPrompt();
    }

    // ---------------------------------------------------------------------
    // Acciones
    // ---------------------------------------------------------------------

    function handleMic() {
        const base = el.text.value.trim();
        const started = VP.voiceInput.dictate(el.mic, {
            activeClass: LISTENING_CLASS,
            onText(text, done) {
                el.text.value = [state.base, text].filter(Boolean).join(' ');
                if (done) {
                    state.listening = false;
                    renderMic();
                    renderPromptPreview();
                }
            }
        });
        if (!started) return;
        state.base = base;
        state.listening = true;
        setStatus(el.askStatus);
        renderMic();
    }

    function handleAsk() {
        const prompt = promptOrWarn();
        if (!prompt) return;
        const { prefilled, reason, copied, name } = VP.exporters.openAssistant(prompt, el.assistant.value, el.dialog);
        if (prefilled) setStatus(el.askStatus, t('plays.voice.opened', { name }));
        else if (!copied) setStatus(el.askStatus, t('plays.voice.copyFailed'), true);
        else setStatus(el.askStatus, t(reason === 'tooLong' ? 'plays.voice.openedPaste' : 'plays.voice.openedManual', { name }));
    }

    function handleCopy() {
        const prompt = promptOrWarn();
        if (!prompt) return;
        const copied = VP.exporters.copyText(prompt, el.dialog);
        setStatus(el.askStatus, t(copied ? 'plays.voice.copied' : 'plays.voice.copyFailed'), !copied);
    }

    function handleLoad() {
        const parsed = aiPlays.extractJson(el.json.value);
        if (!parsed.ok) {
            setStatus(el.loadStatus, t(`plays.voice.errors.${parsed.code}`), true);
            el.json.focus();
            return;
        }
        const result = aiPlays.fromAssistant(parsed.value, {
            modalityId: state.modalityId,
            start: state.start,
            names: matchInfo().names,
            id: 'voice',
            now: Date.now()
        });
        if (!result.ok) {
            setStatus(el.loadStatus, t(`plays.voice.errors.${result.code}`), true);
            return;
        }
        const callback = state.onLoad;
        el.json.value = '';
        setStatus(el.loadStatus);
        closeModal(el.dialog);
        callback?.(result.play, result.warnings.map((warning) => t(`plays.voice.warnings.${warning.code}`, warning.params)));
    }

    // ---------------------------------------------------------------------
    // API
    // ---------------------------------------------------------------------

    /**
     * Abre el diálogo para la jugada del editor.
     * @param {Object} options
     * @param {string} options.modalityId
     * @param {{players:Object<string, number[]>, ball:number[]}} options.start Primer paso de la jugada (metros).
     * @param {(play:Object, warnings:string[]) => void} options.onLoad Jugada lista para el editor y los avisos ya traducidos.
     */
    function open({ modalityId, start, onLoad }) {
        state.modalityId = VP.modality.idOf(modalityId);
        state.start = start;
        state.onLoad = onLoad;
        // La preferencia puede haber cambiado en Config
        el.assistant.value = VP.aiCoach.getAssistant(VP.storage.getAiAssistant()).id;
        renderAssistant();
        renderPlayers();
        renderMic();
        setStatus(el.askStatus);
        setStatus(el.loadStatus);
        renderPromptPreview();
        openModal(el.dialog);
    }

    /** Lo escrito y lo pegado se conservan mientras dure el editor; al cerrarlo se olvidan. */
    function reset() {
        if (!el.dialog) return;
        VP.voiceInput.stop();
        el.text.value = '';
        el.json.value = '';
        el.prompt.value = '';
        el.details.open = false;
        setStatus(el.askStatus);
        setStatus(el.loadStatus);
    }

    function init() {
        el = {
            dialog: byId('voice-play-dialog'),
            text: byId('voice-play-text'),
            mic: byId('voice-play-mic'),
            micName: byId('voice-play-mic-name'),
            listening: byId('voice-play-listening'),
            players: byId('voice-play-players'),
            assistant: byId('voice-play-assistant'),
            ask: byId('voice-play-ask'),
            copy: byId('voice-play-copy'),
            note: byId('voice-play-note'),
            askStatus: byId('voice-play-ask-status'),
            details: byId('voice-play-details'),
            prompt: byId('voice-play-prompt'),
            json: byId('voice-play-json'),
            load: byId('voice-play-load'),
            loadStatus: byId('voice-play-load-status')
        };

        VP.constants.AI_ASSISTANTS.forEach((assistant) => {
            const option = document.createElement('option');
            option.value = assistant.id;
            option.textContent = assistant.name;
            el.assistant.append(option);
        });

        el.mic.addEventListener('click', handleMic);
        el.ask.addEventListener('click', handleAsk);
        el.copy.addEventListener('click', handleCopy);
        el.load.addEventListener('click', handleLoad);
        el.assistant.addEventListener('change', () => {
            VP.storage.saveAiAssistant(el.assistant.value);
            renderAssistant();
        });
        el.text.addEventListener('input', () => setStatus(el.askStatus));
        el.details.addEventListener('toggle', renderPromptPreview);
        // Cerrar el diálogo (✕, Esc o al cargar) corta el dictado
        el.dialog.addEventListener('close', () => VP.voiceInput.stop());

        VP.i18n.onChange(() => {
            if (!el.dialog.open) return;
            renderAssistant();
            renderPlayers();
            renderMic();
            renderPromptPreview();
        });
    }

    VP.views = VP.views || {};
    VP.views.boardVoice = Object.freeze({ init, open, reset });
})(window);

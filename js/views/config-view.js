/**
 * @file config-view.js
 * @description Vista "Config": formulario del partido (equipos, jugadores,
 * sus fotos y reglas), tema visual, copia de seguridad, recomendaciones con IA
 * (Gemini, Claude, ChatGPT, DeepSeek o Grok) y borrado total de datos.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qs, qsa } = VP.dom;
    const { toInt, escapeHtml } = VP.utils;
    const { toast, confirm } = VP.feedback;
    const store = VP.matchStore;
    const i18n = VP.i18n;
    const { t } = i18n;
    const picker = VP.photoPicker;

    /** IDs de los inputs del formulario y la clave de config que alimentan. */
    const FIELD_MAP = {
        'input-team-a': 'teamA',
        'input-team-b': 'teamB',
        'input-a1': 'pA1',
        'input-a2': 'pA2',
        'input-b1': 'pB1',
        'input-b2': 'pB2'
    };

    /** Inputs de nombre como lista (para enganchar/refrescar/guardar sus fotos). */
    const nameInputs = () => Object.keys(FIELD_MAP).map(byId);

    /** Las claves `teamA`/`teamB` son duplas; el resto, jugadores. */
    const photoKindOf = (key) => (key.startsWith('team') ? VP.photos.KIND.TEAM : VP.photos.KIND.PLAYER);

    /**
     * Guarda las fotos pendientes con los nombres definitivos del partido
     * (incluidos los valores por defecto como «Equipo A»).
     */
    function commitPhotos(config) {
        Object.entries(FIELD_MAP).forEach(([inputId, key]) => picker.commit(byId(inputId), config[key]));
    }

    /** Valores por defecto si el usuario deja un nombre vacío (los de equipo, en el idioma activo). */
    const nameFallback = (key) =>
        ({ teamA: t('common.teamA'), teamB: t('common.teamB'), pA1: 'A1', pA2: 'A2', pB1: 'B1', pB2: 'B2' })[key];

    /**
     * Partido de torneo pendiente de empezar. Se rellena al pulsar "Pitar" en
     * un torneo y se consume al enviar el formulario.
     * `locked` guarda las duplas y reglas del torneo para ese partido.
     * @type {{tournamentId:string, tournamentMatchId:string, tournamentName:string, locked:Object}|null}
     */
    let pendingTournamentLink = null;

    /** Botones 🎲 por clave de FIELD_MAP (los de las duplas se desactivan en partidos de torneo). */
    const randomButtons = {};

    /**
     * Campos que fija el torneo: el nombre de la dupla identifica sus resultados y
     * estadísticas del torneo, y las reglas son las mismas para todos sus partidos.
     */
    const TOURNAMENT_LOCKED_NAMES = ['input-team-a', 'input-team-b'];
    const TOURNAMENT_LOCKED_RULES = ['input-max-sets', 'input-pts-normal', 'input-pts-tiebreak'];

    /** Lo que fija el torneo dentro de una config de partido. */
    const pickLocked = (config) => ({
        teamA: config.teamA,
        teamB: config.teamB,
        ...VP.rules.normalizeRules(config)
    });

    // ---------------------------------------------------------------------
    // Formulario del partido
    // ---------------------------------------------------------------------

    /** Lee el formulario y construye la config del partido. */
    function readForm() {
        const config = {};
        Object.entries(FIELD_MAP).forEach(([inputId, key]) => {
            config[key] = byId(inputId).value.trim() || nameFallback(key);
        });
        config.maxSets = toInt(byId('input-max-sets').value, 3);
        config.ptsNormal = toInt(byId('input-pts-normal').value, 21);
        config.ptsTiebreak = toInt(byId('input-pts-tiebreak').value, 15);
        config.firstServer = byId('input-first-server').value === 'B' ? 'B' : 'A';
        return config;
    }

    /** Las opciones de "Saque inicial" muestran el nombre real de cada dupla. */
    function syncFirstServerLabels() {
        const select = byId('input-first-server');
        select.options[0].textContent = `🏐 ${byId('input-team-a').value.trim() || t('common.teamA')}`;
        select.options[1].textContent = `🏐 ${byId('input-team-b').value.trim() || t('common.teamB')}`;
    }

    /** Rellena el formulario con una config (al volver a la vista o precargar un torneo). */
    function fillForm(config) {
        Object.entries(FIELD_MAP).forEach(([inputId, key]) => {
            byId(inputId).value = config[key] || '';
        });
        byId('input-max-sets').value = config.maxSets || 3;
        byId('input-pts-normal').value = config.ptsNormal || 21;
        byId('input-pts-tiebreak').value = config.ptsTiebreak || 15;
        byId('input-first-server').value = config.firstServer === 'B' ? 'B' : 'A';
        syncFirstServerLabels();
        picker.refresh(...nameInputs());
    }

    /** Deja el formulario vacío, con sus valores por defecto. */
    function resetForm() {
        byId('config-form').reset();
        syncFirstServerLabels();
        picker.refresh(...nameInputs());
    }

    /**
     * En un partido de torneo (por empezar o en curso) los nombres de las duplas
     * y las reglas no se editan aquí: se cambian desde el torneo.
     */
    function syncTournamentLock(locked) {
        const hint = locked ? t('config.lockedByTournament') : '';
        TOURNAMENT_LOCKED_NAMES.forEach((id) => {
            byId(id).readOnly = locked;
            byId(id).title = hint;
        });
        TOURNAMENT_LOCKED_RULES.forEach((id) => {
            byId(id).disabled = locked;
            byId(id).title = hint;
        });
        randomButtons.teamA.disabled = locked;
        randomButtons.teamB.disabled = locked;
    }

    /** Ajusta textos y botones según haya (o no) partido en curso. */
    function render() {
        const link = pendingTournamentLink;
        const isUpdating = store.hasPoints() && !link;
        byId('btn-start-match').textContent = t(isUpdating ? 'config.update' : 'config.start');
        byId('btn-discard-match').hidden = !store.hasMatch() || Boolean(link);

        // Aviso: partido de torneo por empezar o, si no, el que está en curso
        const playing = !link && store.isTournamentMatch() ? VP.storage.getTournament(store.getState().tournamentId) : null;
        const notice = byId('config-tournament-notice');
        notice.hidden = !link && !playing;
        if (link) notice.textContent = t('config.tournamentNotice', { name: link.tournamentName });
        else if (playing) notice.textContent = t('config.tournamentPlaying', { name: playing.name });

        if (store.hasMatch() && !link) fillForm(store.getState().config);
        syncTournamentLock(Boolean(link) || store.isTournamentMatch());
        renderAiOptions();
    }

    /**
     * Al salir de Config sin pulsar «Empezar partido», el partido de torneo
     * precargado se olvida. Si no, el siguiente envío del formulario (quizá un
     * amistoso, horas después) quedaría enlazado a ese partido del torneo.
     */
    function cancelPendingTournament() {
        if (!pendingTournamentLink) return;
        pendingTournamentLink = null;
        if (store.hasMatch()) fillForm(store.getState().config);
        else resetForm();
    }

    /**
     * Valida y envía el formulario.
     *  - Partido nuevo → `store.start()` y navega al marcador correspondiente.
     *  - Partido en curso → `store.updateConfig()` (corrige nombres/reglas sin perder puntos).
     */
    function handleSubmit(event) {
        event.preventDefault();
        const form = event.currentTarget;
        if (!form.reportValidity()) return;

        const link = pendingTournamentLink;
        const state = store.getState();
        // Partido de torneo ya empezado (aunque aún sin puntos): sigue enlazado a su torneo
        const currentLink = !link && store.isTournamentMatch()
            ? { tournamentId: state.tournamentId, tournamentMatchId: state.tournamentMatchId }
            : null;
        // Duplas y reglas las fija el torneo (los campos ya están bloqueados; esto es la red de seguridad)
        const locked = link ? link.locked : currentLink ? pickLocked(state.config) : null;
        const config = { ...readForm(), ...locked };
        // Antes de start/updateConfig: así el marcador ya se pinta con las fotos nuevas
        commitPhotos(config);

        if (store.hasPoints() && !link) {
            store.updateConfig(config);
            toast(t('config.updated'), { type: 'success' });
        } else {
            store.start(config, link || currentLink || {});
            toast(t('config.started', { teamA: config.teamA, teamB: config.teamB }), { type: 'success' });
        }
        pendingTournamentLink = null;
        VP.router.go(store.isTournamentMatch() ? 'vista-marcador-vivo' : 'vista-registro');
    }

    /**
     * Precarga el formulario con un partido de torneo y lleva al usuario a esta vista.
     * @param {Object} tournament
     * @param {Object} match Partido del torneo.
     */
    function prepareTournamentMatch(tournament, match) {
        const { getSlotTeam } = VP.tournamentEngine;
        const a = getSlotTeam(match, 'teamA');
        const b = getSlotTeam(match, 'teamB');
        const locked = { teamA: a.name, teamB: b.name, ...VP.rules.normalizeRules(tournament.config_sets) };
        // Si no hay jugadores cargados se usan nombres genéricos "Dupla 1", "Dupla 2"
        fillForm({
            ...locked,
            pA1: a.p1 || `${a.name} 1`,
            pA2: a.p2 || `${a.name} 2`,
            pB1: b.p1 || `${b.name} 1`,
            pB2: b.p2 || `${b.name} 2`
        });
        pendingTournamentLink = {
            tournamentId: tournament.id,
            tournamentMatchId: match.id,
            tournamentName: tournament.name,
            locked
        };
        VP.router.go('vista-configuracion');
    }

    async function handleDiscard() {
        const accepted = await confirm({
            title: t('config.discardTitle'),
            message: t('config.discardMessage'),
            confirmLabel: t('config.discardConfirm'),
            danger: true
        });
        if (!accepted) return;
        store.discard();
        resetForm();
        render();
        toast(t('config.discarded'), { type: 'info' });
    }

    // ---------------------------------------------------------------------
    // Tema visual
    // ---------------------------------------------------------------------

    /**
     * Aplica un tema. Además de nuestros tokens ([data-theme]) activa el modo
     * de color nativo de Bootstrap ([data-bs-theme]) para sus componentes.
     */
    function applyTheme(theme) {
        document.body.dataset.theme = theme;
        document.body.dataset.bsTheme = theme === 'dark' ? 'dark' : 'light';
        qsa('.theme-picker__input').forEach((input) => {
            input.checked = input.value === theme;
        });
    }

    // ---------------------------------------------------------------------
    // Copia de seguridad y borrado total
    // ---------------------------------------------------------------------

    async function handleImport(event) {
        const input = event.currentTarget;
        const [file] = input.files;
        input.value = ''; // Permite volver a elegir el mismo archivo
        if (!file) return;

        try {
            const backup = await VP.exporters.readJsonFile(file);
            const accepted = await confirm({
                title: t('backup.importTitle'),
                message: t('backup.importMessage'),
                confirmLabel: t('backup.importConfirm'),
                danger: true
            });
            if (!accepted) return;

            const result = VP.storage.importBackup(backup);
            if (!result.ok) {
                toast(i18n.errorMessage(result), { type: 'error' });
                return;
            }
            if (result.warning) toast(i18n.errorMessage({ code: result.warningCode, error: result.warning }), { type: 'warning' });
            toast(t('backup.imported'), { type: 'success' });
            setTimeout(() => window.location.reload(), result.warning ? 2500 : 800);
        } catch (error) {
            toast(error.message, { type: 'error' });
        }
    }

    async function handleReset() {
        const first = await confirm({
            title: t('reset.firstTitle'),
            message: t('reset.firstMessage'),
            confirmLabel: t('reset.firstConfirm'),
            danger: true
        });
        if (!first) return;
        const second = await confirm({
            title: t('reset.secondTitle'),
            message: t('reset.secondMessage'),
            confirmLabel: t('reset.secondConfirm'),
            danger: true
        });
        if (!second) return;

        VP.storage.clearAllData();
        window.location.reload();
    }

    // ---------------------------------------------------------------------
    // Recomendaciones con IA (Gemini, Claude, ChatGPT, DeepSeek, Grok)
    // ---------------------------------------------------------------------

    /** Partido elegido en el selector de IA ('current' o índice del historial). */
    function getAiMatch() {
        const value = byId('select-ai-match').value;
        if (value === 'current') return store.hasPoints() ? store.getState() : null;
        return value === '' ? null : VP.storage.getHistory()[Number(value)] || null;
    }

    /** Etiqueta «A vs B · 2-1 · 12 nov 18:30» de un partido. */
    function describeAiMatch(match) {
        const won = VP.rules.countSetsWon(match.sets || [], match.config || {});
        const timestamp = match.finishedAt || match.points?.[match.points.length - 1]?.timestamp;
        const date = timestamp
            ? new Date(timestamp).toLocaleString(i18n.getLocale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
            : '';
        return `${match.config.teamA} vs ${match.config.teamB} · ${won.A}-${won.B}${date ? ` · ${date}` : ''}`;
    }

    /**
     * Rellena los selectores de partido (en curso + historial, del más reciente
     * al más antiguo) y de equipo, conservando la elección si sigue disponible.
     */
    function renderAiOptions() {
        const matchSelect = byId('select-ai-match');
        const previous = matchSelect.value;
        const options = [];
        if (store.hasPoints()) options.push({ value: 'current', label: t('ai.inProgress', { match: describeAiMatch(store.getState()) }) });
        const history = VP.storage.getHistory();
        for (let i = history.length - 1; i >= 0; i--) {
            if (history[i]?.config && history[i].points?.length) options.push({ value: String(i), label: describeAiMatch(history[i]) });
        }

        matchSelect.innerHTML = options.length
            ? options.map((o) => `<option value="${o.value}">${escapeHtml(o.label)}</option>`).join('')
            : `<option value="">${escapeHtml(t('ai.noMatches'))}</option>`;
        if (options.some((o) => o.value === previous)) matchSelect.value = previous;
        matchSelect.disabled = !options.length;
        renderAiTeams();
        renderAiAssistant();
    }

    /** Opciones «Analizar para» con los nombres de las duplas del partido elegido. */
    function renderAiTeams() {
        const teamSelect = byId('select-ai-team');
        const match = getAiMatch();
        const previous = teamSelect.value || 'A';
        teamSelect.innerHTML = match
            ? ['A', 'B'].map((id) => `<option value="${id}">${escapeHtml(match.config[`team${id}`] || id)}</option>`).join('')
            : '';
        teamSelect.value = previous;
        teamSelect.disabled = !match;
        byId('btn-ai-open').disabled = !match;
    }

    /** Selector de asistente (con el guardado) y textos del botón y de la nota que dependen de él. */
    function renderAiAssistant() {
        const select = byId('select-ai-assistant');
        if (!select.options.length) {
            select.innerHTML = VP.constants.AI_ASSISTANTS.map((a) => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join('');
            select.value = VP.aiCoach.getAssistant(VP.storage.getAiAssistant()).id;
        }
        const assistant = VP.aiCoach.getAssistant(select.value);
        byId('btn-ai-open').textContent = t('ai.button', { name: assistant.name });
        byId('ai-assistant-note').textContent = t(assistant.param ? 'ai.notePrefilled' : 'ai.noteManual', { name: assistant.name });
    }

    /** Arma el prompt con el resumen del partido y abre el asistente elegido. */
    function handleAskAssistant() {
        const match = getAiMatch();
        if (!match) return;
        const myId = byId('select-ai-team').value === 'B' ? 'B' : 'A';
        const rivalId = myId === 'A' ? 'B' : 'A';
        const digest = VP.aiCoach.buildMatchDigest(match);
        // Completo: informe de ~5 min de lectura · Rápido: 6 líneas para decidir en un tiempo muerto
        const quick = qs('input[name="aiDepth"]:checked')?.value === 'quick';
        const prompt = t(quick ? 'ai.promptQuick' : 'ai.prompt', {
            myTeam: digest.equipos[myId].nombre,
            myId,
            rival: digest.equipos[rivalId].nombre,
            rivalId,
            data: JSON.stringify(digest)
        });

        const { prefilled, reason, copied, name } = VP.exporters.openAssistant(prompt, byId('select-ai-assistant').value);
        if (prefilled) toast(t('ai.opened', { name }), { type: 'success' });
        else if (!copied) toast(t('ai.copyFailed'), { type: 'error' });
        else toast(t(reason === 'tooLong' ? 'ai.openedPaste' : 'ai.openedManual', { name }), { type: 'info' });
    }

    // ---------------------------------------------------------------------
    // Nombres al azar (🎲)
    // ---------------------------------------------------------------------

    /** Compañero de cada jugador: el nombre aleatorio sale del mismo género que el suyo. */
    const PARTNER_OF = { pA1: 'pA2', pA2: 'pA1', pB1: 'pB2', pB2: 'pB1' };

    /**
     * Rellena un input con un nombre aleatorio distinto de los demás del formulario.
     * Se lanza 'input' para que se actualicen la vista previa de la foto y el saque.
     * @param {HTMLInputElement} input
     * @param {string} key Clave de FIELD_MAP (teamA, pA1…)
     */
    function fillRandomName(input, key) {
        const exclude = nameInputs().filter((other) => other !== input).map((other) => other.value);
        const partnerId = Object.keys(FIELD_MAP).find((id) => FIELD_MAP[id] === PARTNER_OF[key]);
        input.value = key.startsWith('team')
            ? VP.randomNames.randomTeamName({ lang: VP.i18n.getLanguage(), exclude })
            : VP.randomNames.randomPlayerName({ partner: partnerId ? byId(partnerId).value : '', exclude });
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    /** Pone el botón 🎲 al final de la fila del input (dentro del .photo-field si lo hay). */
    function attachRandomName(input, key) {
        const fragment = byId('tpl-random-name').content.cloneNode(true);
        VP.language.translate(fragment);
        const button = fragment.querySelector('.random-name');
        button.addEventListener('click', () => fillRandomName(input, key));
        input.after(button);
        randomButtons[key] = button;
    }

    // ---------------------------------------------------------------------
    // Inicialización
    // ---------------------------------------------------------------------

    function init() {
        Object.entries(FIELD_MAP).forEach(([inputId, key]) => {
            picker.attach(byId(inputId), photoKindOf(key));
            attachRandomName(byId(inputId), key);
        });
        byId('config-form').addEventListener('submit', handleSubmit);
        byId('input-team-a').addEventListener('input', syncFirstServerLabels);
        byId('input-team-b').addEventListener('input', syncFirstServerLabels);
        byId('btn-discard-match').addEventListener('click', handleDiscard);

        applyTheme(VP.storage.getTheme());
        qsa('.theme-picker__input').forEach((input) => {
            input.addEventListener('change', () => {
                applyTheme(input.value);
                VP.storage.saveTheme(input.value);
            });
        });

        byId('btn-backup-export').addEventListener('click', () => {
            VP.exporters.exportBackup();
            toast(t('backup.exported'), { type: 'success' });
        });
        byId('input-backup-import').addEventListener('change', handleImport);
        byId('select-ai-match').addEventListener('change', renderAiTeams);
        byId('btn-ai-open').addEventListener('click', handleAskAssistant);
        const savedDepth = VP.storage.getAiDepth();
        qsa('input[name="aiDepth"]').forEach((input) => {
            input.checked = input.value === savedDepth;
            input.addEventListener('change', () => VP.storage.saveAiDepth(input.value));
        });
        byId('select-ai-assistant').addEventListener('change', (event) => {
            VP.storage.saveAiAssistant(event.currentTarget.value);
            renderAiAssistant();
        });
        byId('btn-reset-db').addEventListener('click', handleReset);

        // Cambio de idioma: textos que pinta esta vista con JS
        i18n.onChange(() => {
            syncFirstServerLabels();
            render();
        });

        VP.router.register('vista-configuracion', { onEnter: render, onLeave: cancelPendingTournament });
    }

    VP.views = VP.views || {};
    VP.views.config = Object.freeze({ init, render, prepareTournamentMatch });
})(window);

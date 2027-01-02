/**
 * @file config-view.js
 * @description Vista "Config": formulario del partido (equipos, jugadores,
 * sus fotos y reglas, también dictado: js/views/config-voice.js), tema visual, copia de
 * seguridad, recomendaciones con IA (Gemini, Claude, ChatGPT, DeepSeek o Grok) y borrado total de datos.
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

    /** IDs de los inputs de nombre de las duplas/equipos y la clave de config que alimentan. */
    const TEAM_FIELDS = { 'input-team-a': 'teamA', 'input-team-b': 'teamB' };

    /** Input del nombre de un jugador ('A3' → 'input-a3') y de su dorsal. */
    const playerInputId = (playerId) => `input-${playerId.toLowerCase()}`;
    const jerseyInputId = (playerId) => `input-${playerId.toLowerCase()}-jersey`;

    /**
     * Modalidad para la que están pintados los jugadores del formulario (A1…An, B1…Bn).
     * Sigue a la modalidad activa, o a la del partido en curso / de torneo que se carga.
     */
    let formModality = null;

    /** IDs de los inputs de nombre del formulario → clave de config (teamA, pA1…). */
    function fieldMap() {
        const map = { ...TEAM_FIELDS };
        VP.modality.rosterIds(formModality).forEach((id) => {
            map[playerInputId(id)] = `p${id}`;
        });
        return map;
    }

    /** Inputs de nombre como lista (para enganchar/refrescar/guardar sus fotos). */
    const nameInputs = () => Object.keys(fieldMap()).map(byId);

    /** Las claves `teamA`/`teamB` son duplas; el resto, jugadores. */
    const photoKindOf = (key) => (key.startsWith('team') ? VP.photos.KIND.TEAM : VP.photos.KIND.PLAYER);

    /**
     * Guarda las fotos pendientes con los nombres definitivos del partido
     * (incluidos los valores por defecto como «Equipo A»).
     */
    function commitPhotos(config) {
        Object.entries(fieldMap()).forEach(([inputId, key]) => picker.commit(byId(inputId), config[key]));
    }

    /**
     * Valor por defecto si el usuario deja un nombre vacío: «Equipo A» (en el idioma activo)
     * o el id del jugador («A3»); con dorsal, «#7».
     */
    function nameFallback(key, config = {}) {
        if (key === 'teamA') return t('common.teamA');
        if (key === 'teamB') return t('common.teamB');
        const id = key.slice(1);
        return config[`n${id}`] ? `#${config[`n${id}`]}` : id;
    }

    /**
     * Pinta los jugadores de cada equipo para una modalidad: N filas con foto, nombre,
     * 🎲 y (en voleibol de piso) dorsal. Conserva lo escrito en los que siguen existiendo.
     * En 2×2 los dos nombres son obligatorios, como siempre; con más jugadores, opcionales.
     * @param {string} modalityId
     */
    function buildPlayerRows(modalityId) {
        const id = VP.modality.idOf(modalityId);
        if (id === formModality) return;
        const mode = VP.modality.get(id);
        const keep = {};
        qsa('.config-player__name, .config-player__jersey').forEach((input) => {
            keep[input.id] = input.value;
        });

        ['A', 'B'].forEach((team) => {
            const host = byId(`config-players-${team.toLowerCase()}`);
            host.replaceChildren();
            VP.modality.teamPlayerIds(team, id).forEach((playerId, index) => {
                const fragment = byId('tpl-config-player').content.cloneNode(true);
                const label = qs('.config-player__label', fragment);
                const name = qs('.config-player__name', fragment);
                const jersey = qs('.config-player__jersey', fragment);
                const number = index + 1;
                name.id = playerInputId(playerId);
                name.required = mode.teamSize === 2;
                name.value = keep[name.id] || '';
                // Ejemplos de siempre para la dupla; un texto genérico para el resto
                name.placeholder = number <= 2 ? t(`config.player${playerId}Placeholder`) : t('config.playerPlaceholder');
                label.htmlFor = name.id;
                label.textContent = t('config.playerLabel', { number });
                jersey.id = jerseyInputId(playerId);
                jersey.hidden = !mode.jerseys;
                jersey.value = keep[jersey.id] || '';
                jersey.setAttribute('aria-label', t('config.jerseyOf', { number }));
                jersey.title = t('config.jersey');
                host.append(fragment);

                picker.attach(name, VP.photos.KIND.PLAYER);
                attachRandomName(name, `p${playerId}`);
            });
        });
        formModality = id;
    }

    /** Pone las reglas por defecto de la modalidad del formulario (piso: 5 sets a 25). */
    function applyDefaultRules() {
        const rules = VP.modality.defaultRules(formModality);
        byId('input-max-sets').value = rules.maxSets;
        byId('input-pts-normal').value = rules.ptsNormal;
        byId('input-pts-tiebreak').value = rules.ptsTiebreak;
        byId('input-side-change').checked = false;
    }

    /**
     * Partido de torneo pendiente de empezar. Se rellena al pulsar "Pitar" en
     * un torneo y se consume al enviar el formulario.
     * `locked` guarda las duplas y reglas del torneo para ese partido.
     * @type {{tournamentId:string, tournamentMatchId:string, tournamentName:string, locked:Object}|null}
     */
    let pendingTournamentLink = null;

    /** Botones 🎲 y 🎤 por clave de FIELD_MAP (los de las duplas se desactivan en partidos de torneo). */
    const randomButtons = {};
    const voiceButtons = {};

    /**
     * Campos que fija el torneo: el nombre de la dupla identifica sus resultados y
     * estadísticas del torneo, y las reglas son las mismas para todos sus partidos.
     */
    const TOURNAMENT_LOCKED_NAMES = ['input-team-a', 'input-team-b'];
    const TOURNAMENT_LOCKED_RULES = ['input-max-sets', 'input-pts-normal', 'input-pts-tiebreak', 'input-side-change'];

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
        const config = { modality: formModality };
        const mode = VP.modality.get(formModality);
        if (mode.jerseys) {
            VP.modality.rosterIds(formModality).forEach((id) => {
                const jersey = byId(jerseyInputId(id)).value.trim();
                if (jersey) config[`n${id}`] = jersey;
            });
        }
        Object.entries(fieldMap()).forEach(([inputId, key]) => {
            config[key] = byId(inputId).value.trim() || nameFallback(key, config);
        });
        const defaults = mode.rules;
        config.maxSets = toInt(byId('input-max-sets').value, defaults.maxSets);
        config.ptsNormal = toInt(byId('input-pts-normal').value, defaults.ptsNormal);
        config.ptsTiebreak = toInt(byId('input-pts-tiebreak').value, defaults.ptsTiebreak);
        config.sideChangeEnabled = byId('input-side-change').checked;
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
        buildPlayerRows(VP.modality.idOf(config));
        const defaults = VP.modality.defaultRules(formModality);
        Object.entries(fieldMap()).forEach(([inputId, key]) => {
            byId(inputId).value = config[key] || '';
        });
        VP.modality.rosterIds(formModality).forEach((id) => {
            byId(jerseyInputId(id)).value = config[`n${id}`] || '';
        });
        byId('input-max-sets').value = config.maxSets || defaults.maxSets;
        byId('input-pts-normal').value = config.ptsNormal || defaults.ptsNormal;
        byId('input-pts-tiebreak').value = config.ptsTiebreak || defaults.ptsTiebreak;
        byId('input-side-change').checked = Boolean(config.sideChangeEnabled);
        byId('input-first-server').value = config.firstServer === 'B' ? 'B' : 'A';
        syncFirstServerLabels();
        picker.refresh(...nameInputs());
    }

    /** Deja el formulario vacío, con los jugadores y las reglas de la modalidad activa. */
    function resetForm() {
        byId('config-form').reset();
        buildPlayerRows(VP.activeModality.getId());
        qsa('.config-player__name, .config-player__jersey').forEach((input) => {
            input.value = '';
        });
        applyDefaultRules();
        syncFirstServerLabels();
        picker.refresh(...nameInputs());
    }

    /**
     * Cambió la modalidad activa (selector de la cabecera). Con un partido en curso no
     * puede pasar (la cabecera lo impide); un partido de torneo por empezar era de la
     * modalidad anterior, así que se olvida.
     */
    function handleModalityChange() {
        if (store.hasMatch()) return;
        pendingTournamentLink = null;
        resetForm();
        render();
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
        if (voiceButtons.teamA) voiceButtons.teamA.disabled = locked;
        if (voiceButtons.teamB) voiceButtons.teamB.disabled = locked;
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
        const modalityId = VP.modality.idOf(tournament);
        const size = VP.modality.teamSize(modalityId);
        const slots = { A: getSlotTeam(match, 'teamA', size), B: getSlotTeam(match, 'teamB', size) };
        const locked = {
            teamA: slots.A.name,
            teamB: slots.B.name,
            ...VP.rules.normalizeRules({ ...tournament.config_sets, modality: modalityId }),
            modality: modalityId
        };
        // Si no hay jugadores cargados se usan nombres genéricos "Dupla 1", "Dupla 2"…
        const players = {};
        ['A', 'B'].forEach((team) => {
            VP.modality.numbers(modalityId).forEach((n) => {
                const slot = slots[team];
                players[`p${team}${n}`] = slot[`p${n}`] || `${slot.name} ${n}`;
                if (slot[`n${n}`]) players[`n${team}${n}`] = slot[`n${n}`];
            });
        });
        fillForm({ ...locked, ...players });
        pendingTournamentLink = {
            tournamentId: tournament.id,
            tournamentMatchId: match.id,
            tournamentName: tournament.name,
            locked
        };
        VP.router.go('vista-configuracion');
    }

    // ---------------------------------------------------------------------
    // «🎤 Configurar hablando» (js/views/config-voice.js)
    // ---------------------------------------------------------------------

    /** Lo que hay escrito en el formulario: sirve para entender «saca primero Delfines». */
    function currentNames() {
        const players = {};
        VP.modality.rosterIds(formModality).forEach((id) => {
            const value = byId(playerInputId(id)).value.trim();
            if (value) players[id] = value;
        });
        return { teamA: byId('input-team-a').value.trim(), teamB: byId('input-team-b').value.trim(), players };
    }

    /**
     * Qué se puede cambiar al dictar: la modalidad no, con un partido en curso o de torneo;
     * las duplas y las reglas tampoco en un partido de torneo (ver syncTournamentLock).
     */
    function voiceContext() {
        const modalityLock = store.hasMatch() ? 'match' : pendingTournamentLink ? 'tournament' : null;
        return {
            modality: formModality,
            modalityLock,
            tournamentLock: Boolean(pendingTournamentLink) || store.isTournamentMatch(),
            current: currentNames()
        };
    }

    /** Pone un valor y avisa como si se hubiera escrito (foto por defecto y etiquetas del saque). */
    function setInput(input, value) {
        if (input.value === value) return;
        input.value = value;
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    /**
     * Rellena el formulario con lo dictado. Lo que no se dijo se queda como estaba; lo que
     * fija el torneo no se toca. Con otra modalidad, primero se cambia (el formulario se vacía).
     * @param {Object} parsed Resultado de `VP.voiceConfig.parse`.
     */
    function applyDictation(parsed) {
        const ctx = voiceContext();
        if (parsed.modality && parsed.modality !== formModality && !ctx.modalityLock) {
            VP.activeModality.set(parsed.modality); // → handleModalityChange: formulario de la nueva modalidad
        }
        const roster = VP.modality.rosterIds(formModality);
        if (!ctx.tournamentLock) {
            if (parsed.teamA) setInput(byId('input-team-a'), parsed.teamA);
            if (parsed.teamB) setInput(byId('input-team-b'), parsed.teamB);
        }
        Object.entries(parsed.players).forEach(([id, name]) => {
            if (roster.includes(id)) setInput(byId(playerInputId(id)), name);
        });
        if (VP.modality.get(formModality).jerseys) {
            Object.entries(parsed.jerseys).forEach(([id, number]) => {
                if (roster.includes(id)) byId(jerseyInputId(id)).value = number;
            });
        }
        if (!ctx.tournamentLock) {
            if (parsed.maxSets) byId('input-max-sets').value = String(parsed.maxSets);
            if (parsed.ptsNormal) byId('input-pts-normal').value = String(parsed.ptsNormal);
            if (parsed.ptsTiebreak) byId('input-pts-tiebreak').value = String(parsed.ptsTiebreak);
            if (parsed.sideChangeEnabled !== null) byId('input-side-change').checked = parsed.sideChangeEnabled;
        }
        if (parsed.firstServer) byId('input-first-server').value = parsed.firstServer;
        syncFirstServerLabels();
        toast(t('configVoice.applied', { button: byId('btn-start-match').textContent.trim() }), { type: 'success' });
        byId('config-form').scrollIntoView({ block: 'start', behavior: 'smooth' });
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
            // Un partido guardado al cambiar de modalidad se retoma, no reemplaza los datos
            if (VP.storage.isMatchFile(backup)) {
                importMatch(backup);
                return;
            }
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

    /**
     * Retoma un partido guardado en un archivo (`exporters.exportCurrentMatch`): pasa a
     * ser el partido en curso y la modalidad activa la suya.
     */
    function importMatch(file) {
        const result = VP.storage.importMatchFile(file);
        if (!result.ok) {
            toast(i18n.errorMessage(result), { type: 'error' });
            return;
        }
        VP.activeModality.set(VP.modality.idOf(result.match.config));
        store.load();
        toast(t('modality.matchLoaded', { teamA: store.getTeamName('A'), teamB: store.getTeamName('B') }), { type: 'success' });
        VP.router.go(store.isTournamentMatch() ? 'vista-marcador-vivo' : 'vista-registro');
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
     * Rellena los selectores de partido (en curso + historial de la modalidad activa,
     * del más reciente al más antiguo) y de equipo, conservando la elección si sigue disponible.
     */
    function renderAiOptions() {
        const matchSelect = byId('select-ai-match');
        const previous = matchSelect.value;
        const options = [];
        if (store.hasPoints()) options.push({ value: 'current', label: t('ai.inProgress', { match: describeAiMatch(store.getState()) }) });
        const history = VP.storage.getHistory();
        for (let i = history.length - 1; i >= 0; i--) {
            // Sólo los de la modalidad activa, como el historial de Stats
            if (history[i]?.config && history[i].points?.length && VP.activeModality.includes(history[i].config)) options.push({ value: String(i), label: describeAiMatch(history[i]) });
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
        }
        // Siempre el guardado: también se elige en «🎤 Dictar con IA» de la Pizarra
        select.value = VP.aiCoach.getAssistant(VP.storage.getAiAssistant()).id;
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
            modality: i18n.modalityLongLabel(match.config),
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

    /**
     * Rellena un input con un nombre aleatorio distinto de los demás del formulario.
     * El de un jugador sale del mismo género que sus compañeros de equipo (el primero
     * que se reconozca). Se lanza 'input' para que se actualicen la foto y el saque.
     * @param {HTMLInputElement} input
     * @param {string} key Clave de config (teamA, pA1…)
     */
    function fillRandomName(input, key) {
        const exclude = nameInputs().filter((other) => other !== input).map((other) => other.value);
        if (key.startsWith('team')) {
            input.value = VP.randomNames.randomTeamName({ lang: VP.i18n.getLanguage(), exclude });
        } else {
            const playerId = key.slice(1);
            const teammates = VP.modality
                .teamPlayerIds(playerId.charAt(0), formModality)
                .filter((id) => id !== playerId)
                .map((id) => byId(playerInputId(id)).value);
            input.value = VP.randomNames.randomPlayerName({ teammates, exclude });
        }
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    /** Pone los botones 🎤 y 🎲 al final de la fila del input (dentro del .photo-field si lo hay). */
    function attachRandomName(input, key) {
        const fragment = byId('tpl-random-name').content.cloneNode(true);
        VP.language.translate(fragment);
        const button = fragment.querySelector('.random-name');
        button.addEventListener('click', () => fillRandomName(input, key));
        input.after(button);
        randomButtons[key] = button;
        voiceButtons[key] = VP.voiceInput.attach(input);
    }

    // ---------------------------------------------------------------------
    // Inicialización
    // ---------------------------------------------------------------------

    function init() {
        Object.entries(TEAM_FIELDS).forEach(([inputId, key]) => {
            picker.attach(byId(inputId), photoKindOf(key));
            attachRandomName(byId(inputId), key);
        });
        buildPlayerRows(VP.activeModality.getId());
        applyDefaultRules();
        VP.activeModality.onChange(handleModalityChange);
        byId('config-form').addEventListener('submit', handleSubmit);
        byId('input-team-a').addEventListener('input', syncFirstServerLabels);
        byId('input-team-b').addEventListener('input', syncFirstServerLabels);
        byId('btn-discard-match').addEventListener('click', handleDiscard);
        byId('btn-config-voice').addEventListener('click', () => {
            VP.views.configVoice.open({ getContext: voiceContext, onApply: applyDictation });
        });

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
            // Las etiquetas de los jugadores las pone JS: se vuelven a pintar (conservando lo escrito)
            const current = formModality;
            formModality = null;
            buildPlayerRows(current);
            syncFirstServerLabels();
            render();
        });

        VP.router.register('vista-configuracion', { onEnter: render, onLeave: cancelPendingTournament });
    }

    VP.views = VP.views || {};
    VP.views.config = Object.freeze({ init, render, prepareTournamentMatch });
})(window);

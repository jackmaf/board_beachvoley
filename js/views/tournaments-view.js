/**
 * @file tournaments-view.js
 * @description Vista "Torneos": listado, creación, detalle (partidos,
 * clasificación, llaves y premios), resultado manual y edición de duplas
 * (con sus fotos). Los torneos Queen & King of the Court se abren en su
 * propia pista (`kotc-view.js`).
 *
 * Esta vista sólo PINTA y RECOGE eventos. La lógica (generar llaves, avanzar
 * ganadores, BYE, clasificación) vive en `core/tournament-engine.js`, los
 * premios en `core/prize-engine.js` + `views/prize-panel.js` y la
 * persistencia en `services/storage.js`.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qs, qsa, delegate, openModal, closeModal } = VP.dom;
    const { escapeHtml, pickTeamEmoji, toInt } = VP.utils;
    const { TOURNAMENT_FORMAT, MATCH_STATUS, SLOT, STANDING_POINTS, KOTC_DEFAULTS, GROUPS_DEFAULTS } = VP.constants;
    const engine = VP.tournamentEngine;
    const prizeEngine = VP.prizeEngine;
    const prizePanel = VP.views.prizePanel;
    const bracketTree = VP.bracketTree;
    const storage = VP.storage;
    const i18n = VP.i18n;
    const { t } = i18n;
    const { toast, confirm } = VP.feedback;
    const picker = VP.photoPicker;
    const { KIND: PHOTO_KIND } = VP.photos;

    /** Mínimo de duplas para crear un torneo. */
    const MIN_TEAMS = 2;

    /** Pestañas del detalle y su panel. */
    const TABS = { fixture: 'panel-fixture', standings: 'panel-standings', bracket: 'panel-bracket', prizes: 'panel-prizes' };

    /** Contexto de los modales abiertos (qué torneo / partido / hueco se edita). */
    const context = {
        tournamentId: null,
        matchId: null,
        slot: null,
        activeTab: 'fixture',
        stageFilter: 'all',
        addTeamTourId: null,
        addTeamOnDone: null,
        removeTeamTourId: null,
        removeTeamOnDone: null
    };

    // Referencias al DOM (se rellenan en init)
    let el = {};

    // =====================================================================
    // LISTADO DE TORNEOS
    // =====================================================================

    /** Texto "Cat. A · Masculino". */
    const describeTournament = (tour) =>
        `${t('tournaments.categoryShort', { category: tour.category })} · ${i18n.genderLabel(tour.gender)}`;

    /** Resumen de premios para la tarjeta del listado ("💰 $ 80.000 · 7/10 duplas pagaron"). */
    function prizeBadgeHtml(tour) {
        const summary = prizeEngine.summarize(tour);
        if (!summary) return '';
        const change = summary.changeOwed > 0
            ? ` · 💸 ${escapeHtml(t('tournaments.prizeChangeBadge', { amount: i18n.money(summary.changeOwed) }))}`
            : '';
        return `
            <span class="tournament-card__prize">
                💰 ${escapeHtml(t('tournaments.prizeBadge', { amount: i18n.money(summary.pool), paid: summary.paidTeams, total: summary.teams }))}${change}
            </span>`;
    }

    /**
     * Línea de progreso de la tarjeta (ya escapada).
     *  - Formatos con partidos: "3/7 partidos jugados".
     *  - Queen & King: líder y puntos ("Líder: Brasil 12/15 pts · 40 rallies").
     */
    function describeProgress(tour) {
        if (!tour.kotc) {
            const { done, total } = engine.getProgress(tour);
            return escapeHtml(t('tournaments.matchesPlayed', { done, count: total }));
        }
        const [leader] = VP.kotcEngine.computeStandings(tour.kotc);
        const { targetPoints } = tour.kotc.settings;
        return escapeHtml(
            tour.kotc.rallies
                ? t('kotc.cardLeader', { name: leader.name, points: leader.points, target: targetPoints, count: tour.kotc.rallies })
                : t('kotc.cardReady', { target: targetPoints })
        );
    }

    /** Abre la pantalla adecuada según el formato del torneo. */
    function openTournament(id) {
        const tournament = storage.getTournament(id);
        if (tournament?.kotc) VP.views.kotc.open(id);
        else openDetail(id);
    }

    /** Pinta las tarjetas de los torneos de la modalidad activa (y avisa de los de otras). */
    function renderList() {
        const all = storage.getTournaments();
        const tournaments = all.filter((tour) => VP.activeModality.includes(tour));
        const note = i18n.otherModalitiesNote(all, 'otherTournaments');
        el.otherModalities.textContent = note;
        el.otherModalities.hidden = !note;

        if (tournaments.length === 0) {
            el.list.innerHTML = `
                <div class="text-center text-body-secondary py-4">
                    <div class="fs-1" aria-hidden="true">${VP.activeModality.get().emoji}</div>
                    <p>${escapeHtml(t('tournaments.empty'))}</p>
                </div>`;
            return;
        }

        // Los más recientes primero
        el.list.innerHTML = [...tournaments]
            .reverse()
            .map((tour) => {
                const champion = engine.getChampion(tour);
                return `
                <div class="tournament-card">
                    <button type="button" class="tournament-card__open" data-tournament-id="${escapeHtml(tour.id)}">
                        <span class="tournament-card__title">${escapeHtml(tour.name)}</span>
                        <span class="tournament-card__meta d-flex flex-wrap justify-content-between gap-2">
                            <span>${escapeHtml(describeTournament(tour))}</span>
                            <span class="badge text-bg-light">${escapeHtml(i18n.formatLabel(tour.format))}</span>
                        </span>
                        <span class="tournament-card__progress">
                            ${describeProgress(tour)}
                            ${champion ? `· 🏆 <strong>${escapeHtml(champion)}</strong>` : ''}
                        </span>
                        ${prizeBadgeHtml(tour)}
                    </button>
                    <button type="button" class="btn btn-outline-danger btn-sm btn--icon tournament-card__delete"
                        data-delete-tournament="${escapeHtml(tour.id)}"
                        title="${escapeHtml(t('detail.delete'))}"
                        aria-label="${escapeHtml(t('tournaments.deleteCardLabel', { name: tour.name }))}">
                        <span aria-hidden="true">🗑️</span>
                    </button>
                </div>`;
            })
            .join('');
    }

    // =====================================================================
    // CREACIÓN DE TORNEO
    // =====================================================================

    /** Modalidad de los torneos nuevos: la activa (cada modalidad tiene sus propios torneos). */
    const formModality = () => VP.activeModality.getId();

    function renderModalityNote() {
        const mode = VP.modality.get(formModality());
        byId('t-modality-note').textContent = t('tournamentForm.modalityNote', { name: `${mode.emoji} ${i18n.modalityLabel(mode.id)}` });
    }

    /**
     * Rellena un input de nombre del formulario de torneo (o «Editar dupla») con un
     * valor aleatorio sin repetir ninguno del mismo formulario. En jugadores respeta
     * la rama del torneo (F/M) o, en mixto, el género de sus compañeros.
     * @param {HTMLInputElement} input
     * @param {'team'|'player'} kind
     */
    function fillRandomName(input, kind) {
        const inCreate = Boolean(input.closest('#t-dynamic-teams'));
        const inAdd = Boolean(input.closest('#modal-add-tournament-team'));
        const activeTour = inAdd ? storage.getTournament(context.addTeamTourId) : getOpenTournament();
        if (kind === 'team') {
            const exclude = inCreate
                ? qsa('[data-field="name"]', el.teamRows).filter((other) => other !== input).map((other) => other.value)
                : (activeTour?.teams || []).filter((n) => n !== input.value);
            input.value = VP.randomNames.randomTeamName({ lang: i18n.getLanguage(), exclude });
        } else {
            const teamScope = input.closest('.team-row') || (inAdd ? el.addTeamPlayers : el.editTeamPlayers);
            const formScope = inCreate ? el.teamRows : teamScope;
            const teammates = qsa('.team-player__name', teamScope)
                .filter((other) => other !== input)
                .map((other) => other.value);
            const exclude = qsa('.team-player__name', formScope)
                .filter((other) => other !== input)
                .map((other) => other.value);
            const rawGender = inCreate ? byId('t-gender').value : activeTour?.gender;
            const gender = rawGender === 'F' || rawGender === 'M' ? rawGender : undefined;
            input.value = VP.randomNames.randomPlayerName({ gender, teammates, exclude });
        }
        input.dispatchEvent(new Event('input', { bubbles: true }));
    }

    /** Pone los botones 🎤 y 🎲 al final de un input de nombre (dentro de su `.photo-field`). */
    function attachRandomName(input, kind) {
        const fragment = byId('tpl-random-name').content.cloneNode(true);
        VP.language.translate(fragment);
        const button = qs('.random-name', fragment);
        button.addEventListener('click', () => fillRandomName(input, kind));
        input.after(button);
        VP.voiceInput.attach(input);
    }

    /**
     * Pinta los jugadores de un equipo de torneo (fila del formulario o diálogo «Editar»):
     * uno por jugador de la modalidad, con su selector de foto, botón 🎲 y, en piso, su dorsal.
     * @param {HTMLElement} container
     * @param {string} modalityId
     * @param {{required?:boolean, values?:Object, column?:string}} [options]
     *   `values`: `{ p1, n1, … }` ya guardados; `column`: clase de columna de Bootstrap.
     * @returns {HTMLInputElement[]} Inputs de nombre, en orden.
     */
    function buildTeamPlayers(container, modalityId, { required = false, values = {}, column = '' } = {}) {
        const jerseys = VP.modality.usesJerseys(modalityId);
        container.replaceChildren();
        return VP.modality.numbers(modalityId).map((number) => {
            const fragment = byId('tpl-team-player').content.cloneNode(true);
            const box = qs('.team-player', fragment);
            if (column) box.classList.add(column);
            const name = qs('.team-player__name', box);
            const jersey = qs('.team-player__jersey', box);
            name.dataset.field = `p${number}`;
            name.dataset.number = String(number);
            name.required = required;
            name.value = values[`p${number}`] || '';
            jersey.dataset.field = `n${number}`;
            jersey.value = values[`n${number}`] || '';
            jersey.hidden = !jerseys;
            container.append(fragment);
            picker.attach(name, PHOTO_KIND.PLAYER);
            attachRandomName(name, 'player');
            return name;
        });
    }

    /**
     * Textos de los jugadores de un equipo (se repiten al cambiar de idioma).
     * @param {HTMLElement} container
     * @param {(player:number) => string} ariaLabel Nombre accesible del input del jugador.
     */
    function labelTeamPlayers(container, ariaLabel) {
        qsa('.team-player__name', container).forEach((input) => {
            const number = Number(input.dataset.number);
            input.placeholder = t('config.playerLabel', { number });
            input.setAttribute('aria-label', ariaLabel(number));
            picker.setLabel(input);
            const jersey = qs(`[data-field="n${number}"]`, container);
            jersey.setAttribute('aria-label', t('config.jerseyOf', { number }));
            jersey.title = t('config.jersey');
        });
    }

    /**
     * Añade una fila de equipo clonando el <template id="tpl-team-row">. En 2×2 los dos
     * jugadores son obligatorios y el nombre de la dupla opcional; con más jugadores es
     * al revés: el nombre del equipo es obligatorio y los jugadores van plegados.
     */
    function addTeamRow() {
        const modalityId = formModality();
        const pair = VP.modality.isPair(modalityId);
        const fragment = byId('tpl-team-row').content.cloneNode(true);
        VP.language.translate(fragment);
        const row = qs('.team-row', fragment);
        const players = qs('.team-row__players', row);
        const roster = qs('.team-row__roster', row);
        const name = qs('[data-field="name"]', row);
        name.required = !pair;
        roster.hidden = pair;
        if (!pair) roster.append(players);
        el.teamRows.appendChild(fragment);
        picker.attach(name, PHOTO_KIND.TEAM);
        attachRandomName(name, 'team');
        buildTeamPlayers(players, modalityId, { required: pair, column: 'col-sm-6' });

        // Controles de pago por jugador (pago rápido, club opcional y monto recibido)
        const payments = qs('.team-row__payments', row);
        VP.modality.playerKeys(modalityId).forEach((key) => {
            const box = byId('tpl-team-paid').content.cloneNode(true);
            VP.language.translate(box);
            qs('.team-paid', box).dataset.playerKey = key;
            qs('[data-paid-check]', box).dataset.paid = key;
            qs('[data-paid-club]', box).dataset.club = key;
            qs('[data-paid-amount]', box).dataset.amount = key;
            qs('[data-paid-method]', box).dataset.methodKey = key;
            payments.append(box);
        });

        renumberTeamRows();
        prizePanel.syncTeamRowPayments();
        prizePanel.renderCreatePreview();
        renderGroupPreview();
        // Enfocar lo primero que hay que escribir para agilizar la carga
        (pair ? qs('[data-field="p1"]', row) : name)?.focus();
    }

    /** Actualiza los números visibles y las etiquetas accesibles de cada fila. */
    function renumberTeamRows() {
        // Con 3 o más jugadores, casillas «¿Pagó?» cortas («J3»): el nombre completo va en aria-label
        const paidText = VP.modality.isPair(formModality()) ? 'config.playerLabel' : 'tournamentForm.paidShort';
        qsa('.team-row', el.teamRows).forEach((row, index) => {
            const number = index + 1;
            qs('.team-row__number', row).textContent = number;
            const name = qs('[data-field="name"]', row);
            name.setAttribute('aria-label', t('tournamentForm.teamNameLabel', { number }));
            picker.setLabel(name);
            labelTeamPlayers(row, (player) => t('tournamentForm.playerLabel', { number, player }));
            qsa('[data-paid]', row).forEach((input) => {
                const player = Number(input.dataset.paid.slice(1));
                input.setAttribute('aria-label', t('tournamentForm.paidLabel', { number, player }));
                input.nextElementSibling.textContent = t(paidText, { number: player });
            });
            qsa('[data-club]', row).forEach((input) => {
                const player = Number(input.dataset.club.slice(1));
                input.setAttribute('aria-label', t('tournamentForm.clubLabel', { number, player }));
            });
            qsa('[data-amount]', row).forEach((input) => {
                const player = Number(input.dataset.amount.slice(1));
                input.setAttribute('aria-label', t('tournamentForm.amountLabel', { number, player }));
            });
        });
    }

    /** Muestra la vista previa de grupos y llaves en el formulario de creación. */
    function renderGroupPreview() {
        const preview = byId('t-groups-preview');
        if (!preview || byId('t-format').value !== TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) return;
        const count = collectTeamRows().length;
        const min = GROUPS_DEFAULTS.minTeams;
        if (count < min) {
            preview.textContent = t('groupsForm.previewMin', { count, min });
            return;
        }
        const size = toInt(byId('t-group-size').value, GROUPS_DEFAULTS.groupSize);
        const advance = toInt(byId('t-group-advance').value, GROUPS_DEFAULTS.advancePerGroup);
        const repechage = byId('t-group-repechage').checked;
        const sizes = engine.planGroups(count, size);
        const qualifiers = sizes.length * advance;
        const bracketSize = Math.max(2, 2 ** Math.ceil(Math.log2(qualifiers)));
        const rounds = Math.max(1, Math.log2(bracketSize));
        const startRound = i18n.roundLabel(0, rounds);
        const byes = bracketSize - qualifiers;
        const byeNote = byes > 0 ? ` · ${t('groupsForm.previewByes', { count: byes })}` : '';
        const repCount = count - qualifiers;
        const repNote = repechage && repCount >= 2 ? ` · ${t('groupsForm.previewRepechage', { count: repCount })}` : '';
        preview.textContent = t('groupsForm.preview', {
            teams: count,
            groups: sizes.length,
            sizes: sizes.join(' + '),
            qualifiers,
            round: startRound,
            byes: `${byeNote}${repNote}`
        });
    }

    /** Muestra las reglas de sets, grupos o Queen & King según el formato elegido. */
    function syncFormatPanels() {
        const format = byId('t-format').value;
        const isKingOfCourt = format === TOURNAMENT_FORMAT.KING_OF_COURT;
        const isGroupsKnockout = format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT;
        byId('t-rules-kotc').hidden = !isKingOfCourt;
        byId('t-rules-groups').hidden = !isGroupsKnockout;
        byId('t-rules-sets').hidden = isKingOfCourt;
        renderGroupPreview();
    }

    function openCreateModal() {
        el.formTournament.reset();
        const rules = VP.modality.defaultRules(formModality());
        byId('t-max-sets').value = rules.maxSets;
        byId('t-pts-normal').value = rules.ptsNormal;
        byId('t-pts-tiebreak').value = rules.ptsTiebreak;
        byId('t-side-change').checked = false;
        renderModalityNote();
        syncFormatPanels();
        el.teamRows.innerHTML = '';
        prizePanel.resetCreateForm();
        for (let i = 0; i < MIN_TEAMS; i++) addTeamRow();
        openModal(el.modalCreate);
        byId('t-name').focus();
    }

    /**
     * Lee los equipos del formulario (con sus pagos). En 2×2 ignora las filas sin los dos
     * jugadores (el nombre de la dupla sale de ellos si falta); con más jugadores, las
     * filas sin nombre de equipo.
     * @returns {Array<{row:HTMLElement, team:{name:string, p1:string, …, n1?:string, paid:Object<string, boolean>}}>}
     *   Se conserva la fila para guardar después sus fotos.
     */
    function collectTeamRows() {
        const modalityId = formModality();
        const pair = VP.modality.isPair(modalityId);
        const keys = VP.modality.playerKeys(modalityId);
        const jerseys = VP.modality.usesJerseys(modalityId);
        return qsa('.team-row', el.teamRows)
            .map((row) => {
                const value = (field) => qs(`[data-field="${field}"]`, row)?.value.trim() || '';
                const team = { name: '', paid: {} };
                keys.forEach((key, index) => {
                    team[key] = value(key);
                    const jersey = jerseys ? value(`n${index + 1}`) : '';
                    if (jersey) team[`n${index + 1}`] = jersey;
                    const rawAmount = qs(`[data-amount="${key}"]`, row)?.value.trim() ?? '';
                    const method = qs(`[data-method-key="${key}"]`, row)?.dataset.method || 'cash';
                    team.paid[key] = {
                        paid: Boolean(qs(`[data-paid="${key}"]`, row)?.checked),
                        club: Boolean(qs(`[data-club="${key}"]`, row)?.checked),
                        amount: rawAmount === '' ? null : Number(rawAmount),
                        method
                    };
                });
                const players = keys.map((key) => team[key]);
                team.name = value('name') || (pair ? players.join(' / ') : '');
                return { row, team, valid: pair ? players.every(Boolean) : Boolean(team.name) };
            })
            .filter((entry) => entry.valid)
            .map(({ row, team }) => ({ row, team }));
    }

    /** Guarda las fotos elegidas en cada fila con los nombres definitivos. */
    function commitRowPhotos(entries) {
        entries.forEach(({ row, team }) => {
            // Si la dupla no tiene nombre, la foto queda con el generado («Pedro / Juan»)
            picker.commit(qs('[data-field="name"]', row), team.name);
            qsa('.team-player__name', row).forEach((input) => picker.commit(input, team[input.dataset.field]));
        });
    }

    function handleCreateSubmit(event) {
        event.preventDefault();
        if (!el.formTournament.reportValidity()) return;

        const entries = collectTeamRows();
        const teams = entries.map((entry) => entry.team);
        const format = byId('t-format').value;

        const isKingOfCourt = format === TOURNAMENT_FORMAT.KING_OF_COURT;
        const isGroupsKnockout = format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT;
        const minTeams = isKingOfCourt ? KOTC_DEFAULTS.minTeams : isGroupsKnockout ? GROUPS_DEFAULTS.minTeams : MIN_TEAMS;
        if (teams.length < minTeams) {
            const why = isKingOfCourt ? ` ${t('kotc.minTeamsWhy')}` : isGroupsKnockout ? ` ${t('groupsForm.minTeamsWhy')}` : '';
            toast(`${t('tournamentForm.minTeams', { count: minTeams })}${why}`, { type: 'error' });
            return;
        }

        // El nombre de la dupla funciona como identificador: no puede repetirse
        const names = teams.map((team) => team.name.toLowerCase());
        const duplicated = teams.find((team, i) => names.indexOf(team.name.toLowerCase()) !== i);
        if (duplicated) {
            toast(t('tournamentForm.duplicated', { name: duplicated.name }), { type: 'error' });
            return;
        }
        if (teams.some((team) => team.name === SLOT.TBD || team.name === SLOT.BYE)) {
            toast(t('tournamentForm.reserved'), { type: 'error' });
            return;
        }

        const prizeForm = prizePanel.readCreateForm();
        if (prizeForm.error) {
            toast(prizeForm.error, { type: 'error' });
            return;
        }

        const tournament = engine.createTournament({
            modality: formModality(),
            name: byId('t-name').value.trim(),
            category: byId('t-category').value,
            gender: byId('t-gender').value,
            format,
            rules: {
                maxSets: toInt(byId('t-max-sets').value, VP.modality.defaultRules(formModality()).maxSets),
                ptsNormal: toInt(byId('t-pts-normal').value, VP.modality.defaultRules(formModality()).ptsNormal),
                ptsTiebreak: toInt(byId('t-pts-tiebreak').value, VP.modality.defaultRules(formModality()).ptsTiebreak),
                sideChangeEnabled: byId('t-side-change').checked
            },
            teams,
            groupSettings: {
                groupSize: toInt(byId('t-group-size').value, GROUPS_DEFAULTS.groupSize),
                advancePerGroup: toInt(byId('t-group-advance').value, GROUPS_DEFAULTS.advancePerGroup),
                repechage: byId('t-group-repechage').checked
            },
            kotc: {
                targetPoints: toInt(byId('t-kotc-target').value, KOTC_DEFAULTS.targetPoints),
                timeLimitMinutes: toInt(byId('t-kotc-minutes').value, 0)
            }
        });
        if (prizeForm.enabled) {
            const payments = Object.fromEntries(teams.map((team) => [team.name, team.paid]));
            prizeEngine.enablePrize(tournament, prizeForm.settings, payments);
        }

        storage.addTournament(tournament);
        commitRowPhotos(entries);
        closeModal(el.modalCreate);
        renderList();

        if (isKingOfCourt) {
            toast(t('kotc.created', { name: tournament.name, count: teams.length, target: tournament.kotc.settings.targetPoints }), { type: 'success' });
        } else if (format === TOURNAMENT_FORMAT.ROUND_ROBIN && teams.length < 3) {
            toast(t('tournamentForm.fewTeamsWarning'), { type: 'warning' });
        } else {
            toast(t('tournamentForm.created', { name: tournament.name, count: tournament.matches.length }), { type: 'success' });
        }
        openTournament(tournament.id);
    }

    // =====================================================================
    // DETALLE DE TORNEO
    // =====================================================================

    /** Torneo abierto en el detalle (siempre leído fresco de storage). */
    const getOpenTournament = () => storage.getTournament(context.tournamentId);

    /**
     * Abre el detalle de un torneo.
     * También "repara" torneos antiguos: aplica los pases por BYE que la
     * versión anterior mostraba pero nunca ejecutaba.
     * @param {string} tournamentId
     * @param {string} [tab='fixture'] Pestaña inicial.
     */
    function openDetail(tournamentId, tab = 'fixture') {
        context.tournamentId = tournamentId;
        context.stageFilter = 'all';
        const update = storage.updateTournament(tournamentId, (tour) => {
            engine.resolveByes(tour);
            engine.syncGroupKnockout(tour);
        });
        if (!update) {
            toast(t('tournaments.notFound'), { type: 'error' });
            return;
        }
        const { format } = update.tournament;
        const isKnockout = format === TOURNAMENT_FORMAT.KNOCKOUT;
        const isGroupsKo = format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT;
        // Mostrar sólo las pestañas que aplican al formato (Grupos + Eliminación muestra todas)
        qs('[data-tab="bracket"]', el.tabs).hidden = !isKnockout && !isGroupsKo;
        qs('[data-tab="standings"]', el.tabs).hidden = isKnockout;
        context.activeTab = qs(`[data-tab="${tab}"]`, el.tabs)?.hidden === false ? tab : 'fixture';

        renderDetail();
        openModal(el.modalDetail);
    }

    /** Repinta todo el contenido del detalle. */
    function renderDetail() {
        const tour = getOpenTournament();
        if (!tour) return;

        byId('detail-t-name').textContent = tour.name;
        byId('detail-t-info').textContent = [
            describeTournament(tour),
            i18n.formatLabel(tour.format),
            t('tournaments.matchCount', { count: tour.matches.length })
        ].join(' · ');

        const { done, total } = engine.getProgress(tour);
        byId('detail-t-progress-fill').style.width = `${total ? (done / total) * 100 : 0}%`;
        byId('detail-t-progress-label').textContent = t('tournaments.progress', { done, count: total });

        const champion = engine.getChampion(tour);
        const banner = byId('detail-t-champion');
        banner.hidden = !champion;
        banner.textContent = champion ? t('tournaments.champion', { name: champion }) : '';

        renderMatches(tour);
        renderTabs();
        if (context.activeTab === 'standings') renderStandings(tour);
        if (context.activeTab === 'bracket') renderBracket(tour);
        if (context.activeTab === 'prizes') prizePanel.render(tour.id, { onChange: renderList });
        if (el.modalBracketFull?.open) renderBracketFull(tour);
    }

    /** Activa la pestaña seleccionada y muestra su panel. */
    function renderTabs() {
        qsa('.nav-link', el.tabs).forEach((tab) => {
            const isActive = tab.dataset.tab === context.activeTab;
            tab.classList.toggle('active', isActive);
            tab.setAttribute('aria-selected', String(isActive));
        });
        Object.entries(TABS).forEach(([tab, panelId]) => {
            byId(panelId).hidden = context.activeTab !== tab;
        });
    }

    /** HTML de un hueco (dupla) dentro de la tarjeta de partido. */
    function teamSlotHtml(match, slot, { canEdit, isWinner, tourModality }) {
        const info = bracketTree.slotLabel(match, slot);
        const players = info.real ? VP.modality.teamPlayers(engine.getSlotTeam(match, slot), tourModality) : [];

        return `
            <div class="match-card__team ${isWinner ? 'match-card__team--winner' : ''}">
                ${!info.real
                    ? `<span aria-hidden="true">${info.seed ? '🎯' : '⏳'}</span>`
                    : `<img class="avatar avatar--md" src="${escapeHtml(VP.photos.teamSrc(info.text))}" alt="">`}
                <div class="match-card__team-info">
                    <span class="match-card__team-name ${!info.real ? 'match-card__team-name--placeholder' : ''}">
                        ${escapeHtml(info.text)}
                    </span>
                    ${players.some(Boolean) ? `<span class="match-card__players">👤 ${escapeHtml(players.map((p) => p || '?').join(' / '))}</span>` : ''}
                </div>
                ${canEdit
                    ? `<button type="button" class="btn btn-link btn-sm p-0 fw-bold text-uppercase small" data-action="edit-team"
                         data-match-id="${escapeHtml(match.id)}" data-slot="${slot}">${escapeHtml(t('common.edit'))}</button>`
                    : ''}
            </div>`;
    }

    /**
     * Id del partido de este torneo que está en curso en Marcador/Scout/Swipe (o null).
     * Mientras se juega no se le pone resultado a mano ni se cambian sus duplas:
     * al finalizarlo se pisaría o no cuadraría con lo anotado.
     */
    function getLiveMatchId(tour) {
        const state = VP.matchStore.getState();
        return VP.matchStore.hasMatch() && state.tournamentId === tour.id ? state.tournamentMatchId : null;
    }

    /** HTML de la zona de acciones según el estado del partido. */
    function matchActionsHtml(match, isLive) {
        const id = escapeHtml(match.id);
        if (isLive) {
            const won = VP.matchStore.getSetsWon();
            return `
                <span class="badge text-bg-danger">${escapeHtml(t('tournaments.live', { a: won.A, b: won.B }))}</span>
                <button type="button" class="btn btn-primary btn-sm" data-action="start-match" data-match-id="${id}">
                    ${escapeHtml(t('tournaments.resume'))}
                </button>`;
        }
        if (match.walkover) {
            return `<p class="match-card__status small fst-italic text-body-secondary">${escapeHtml(t('tournaments.walkover'))}</p>`;
        }
        if (match.status === MATCH_STATUS.FINISHED) {
            return `
                <span class="match-card__score">${escapeHtml(t('tournaments.result', { score: match.score }))}</span>
                <button type="button" class="btn btn-outline-primary btn-sm" data-action="manual-score" data-match-id="${id}">
                    ${escapeHtml(t('tournaments.editScore'))}
                </button>`;
        }
        if (!engine.isPlayable(match)) {
            return `<p class="match-card__status small fst-italic text-body-secondary">${escapeHtml(t('tournaments.waiting'))}</p>`;
        }
        return `
            <button type="button" class="btn btn-primary btn-sm" data-action="start-match" data-match-id="${id}">
                ${escapeHtml(t('tournaments.start'))}
            </button>
            <button type="button" class="btn btn-outline-primary btn-sm" data-action="manual-score" data-match-id="${id}">
                ${escapeHtml(t('tournaments.setScore'))}
            </button>`;
    }

    /** Lista de tarjetas de partido y barra de acciones (rotar cruces, filtro de fase y reordenar). */
    function renderMatches(tour) {
        const isGroupsKo = tour.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT;
        const hasKnockout = tour.format === TOURNAMENT_FORMAT.KNOCKOUT || isGroupsKo;
        const mainRounds = hasKnockout ? engine.getKnockoutRounds(tour, 'main') : null;
        const repRounds = isGroupsKo ? engine.getKnockoutRounds(tour, 'repechage') : null;
        const hasRep = Boolean(repRounds?.length);
        const groupIndexMap = new Map((tour.groups || []).map((g, i) => [g.id, (i % 8) + 1]));

        const stageBadgeOf = (match) => {
            if (isGroupsKo && match.stage === 'group') {
                const c = groupIndexMap.get(match.group) || 1;
                return `<span class="badge match-card__group-badge match-card__group-badge--c${c}">${escapeHtml(t('groups.groupName', { id: match.group }))}</span>`;
            }
            if (isGroupsKo && match.bracket === 'repechage' && repRounds) {
                const idx = repRounds.findIndex((r) => r.includes(match));
                if (idx >= 0) {
                    return `<span class="badge match-card__repechage-badge">${escapeHtml(t('groups.repechageRound', { round: i18n.roundLabel(idx, repRounds.length) }))}</span>`;
                }
            }
            if (mainRounds) {
                const idx = mainRounds.findIndex((r) => r.includes(match));
                if (idx >= 0) {
                    const hasPrelim = mainRounds.length > 1 && mainRounds[0].length < mainRounds[1].length;
                    const label = hasPrelim && idx === 0 ? t('groups.prelimRound') : i18n.roundLabel(idx, mainRounds.length);
                    return `<span class="match-card__round">${escapeHtml(label)}</span>`;
                }
            }
            return '';
        };

        const liveId = getLiveMatchId(tour);
        const canReshuffle = engine.canReshuffle(tour) && !liveId;
        const filter = isGroupsKo ? context.stageFilter : 'all';

        const visible = tour.matches
            .map((match, index) => ({ match, index }))
            .filter(({ match }) => {
                if (filter === 'all') return true;
                if (filter === 'group') return match.stage === 'group';
                if (filter === 'main') return match.stage === 'knockout' && (match.bracket || 'main') === 'main';
                if (filter === 'repechage') return match.stage === 'knockout' && match.bracket === 'repechage';
                return true;
            });

        const canReorder = visible.length > 1;

        const stageBtn = (key, label) => `
            <button type="button" class="btn ${filter === key ? 'btn-primary' : 'btn-outline-secondary'}"
                data-stage-filter="${key}" aria-pressed="${filter === key ? 'true' : 'false'}">
                ${escapeHtml(label)}
            </button>`;

        const stagePills = isGroupsKo
            ? `<div class="btn-group btn-group-sm" role="group" aria-label="${escapeHtml(t('groups.filterStage'))}">
                   ${stageBtn('all', t('groups.stageAll'))}
                   ${stageBtn('group', t('groups.stageGroups'))}
                   ${stageBtn('main', t('groups.stageMain'))}
                   ${hasRep ? stageBtn('repechage', t('groups.stageRepechage')) : ''}
               </div>`
            : '';

        el.fixtureToolbar.hidden = !canReshuffle && !canReorder && !isGroupsKo;
        el.fixtureToolbar.innerHTML = [
            canReshuffle
                ? `<button type="button" class="btn btn-outline-primary btn-sm" data-fixture-action="reshuffle">${escapeHtml(t(isGroupsKo ? 'groups.reshuffle' : 'tournaments.reshuffle'))}</button>`
                : '',
            stagePills,
            canReorder
                ? `<span class="fixture-toolbar__hint small text-body-secondary">${escapeHtml(t('tournaments.reorderHint'))}</span>`
                : ''
        ].join('');

        el.matches.innerHTML = visible
            .map(({ match, index }, vIdx) => {
                const winnerSlot = engine.getWinnerSlot(match);
                const isFinished = match.status === MATCH_STATUS.FINISHED;
                const isLive = !isFinished && match.id === liveId;
                const canEdit = !isFinished && !isLive;
                const modifier = isFinished ? 'match-card--finished' : engine.isPlayable(match) ? '' : 'match-card--waiting';
                const num = index + 1;
                const prevIdx = vIdx > 0 ? visible[vIdx - 1].index : index;
                const nextIdx = vIdx < visible.length - 1 ? visible[vIdx + 1].index : index;
                return `
                <article class="card match-card ${modifier}" data-match-index="${index}" data-visible-index="${vIdx}" data-match-card-id="${escapeHtml(match.id)}">
                    <div class="card-body vstack gap-3">
                        <header class="match-card__header">
                            <div class="match-card__head-left">
                                ${canReorder
                                    ? `<button type="button" class="match-card__drag" data-drag-handle
                                           title="${escapeHtml(t('tournaments.dragMatch'))}"
                                           aria-label="${escapeHtml(t('tournaments.dragMatchLabel', { number: num }))}">⋮⋮</button>`
                                    : ''}
                                <span class="match-card__label">${escapeHtml(t('tournaments.matchNumber', { number: num }))}</span>
                            </div>
                            <div class="match-card__head-right">
                                ${stageBadgeOf(match)}
                                ${canReorder
                                    ? `<div class="match-card__order">
                                           <button type="button" class="btn btn-outline-secondary btn-sm match-card__move"
                                               data-action="move-up" data-from="${index}" data-to="${prevIdx}" ${vIdx === 0 ? 'disabled' : ''}
                                               title="${escapeHtml(t('tournaments.moveUp'))}"
                                               aria-label="${escapeHtml(t('tournaments.moveUpLabel', { number: num }))}">↑</button>
                                           <button type="button" class="btn btn-outline-secondary btn-sm match-card__move"
                                               data-action="move-down" data-from="${index}" data-to="${nextIdx}" ${vIdx === visible.length - 1 ? 'disabled' : ''}
                                               title="${escapeHtml(t('tournaments.moveDown'))}"
                                               aria-label="${escapeHtml(t('tournaments.moveDownLabel', { number: num }))}">↓</button>
                                       </div>`
                                    : ''}
                            </div>
                        </header>
                        <div class="vstack gap-1">
                            ${teamSlotHtml(match, 'teamA', { canEdit, isWinner: winnerSlot === 'teamA', tourModality: tour })}
                            <div class="match-card__vs" aria-hidden="true">VS</div>
                            ${teamSlotHtml(match, 'teamB', { canEdit, isWinner: winnerSlot === 'teamB', tourModality: tour })}
                        </div>
                        <footer class="match-card__actions d-flex flex-wrap align-items-center justify-content-end gap-2 pt-2 border-top">
                            ${matchActionsHtml(match, isLive)}
                        </footer>
                    </div>
                </article>`;
            })
            .join('');
    }

    /** Rota aleatoriamente los cruces del torneo abierto (sólo antes de jugar partidos). */
    function handleReshuffle() {
        const tour = getOpenTournament();
        if (!tour) return;
        if (getLiveMatchId(tour)) {
            toast(t('errors.cannotReshuffle'), { type: 'error' });
            return;
        }
        const update = storage.updateTournament(tour.id, (tr) => engine.reshuffleMatches(tr));
        if (!update?.result?.ok) {
            toast(i18n.errorMessage(update?.result || { code: 'cannotReshuffle' }), { type: 'error' });
            return;
        }
        renderDetail();
        renderList();
        toast(t('tournaments.reshuffled'), { type: 'success' });
    }

    /** Mueve un partido de `fromIndex` a `toIndex` y actualiza la vista. */
    function moveMatch(fromIndex, toIndex) {
        const tour = getOpenTournament();
        if (!tour) return;
        const update = storage.updateTournament(tour.id, (tr) => engine.reorderMatch(tr, fromIndex, toIndex));
        if (!update?.result) return;
        renderDetail();
        toast(t('tournaments.matchMoved', { from: fromIndex + 1, to: toIndex + 1 }), { type: 'info' });
    }

    /**
     * Arrastre táctil y de ratón sobre el asa `⋮⋮` para reordenar partidos
     * (Pointer Events con `setPointerCapture` para que funcione igual en móvil).
     */
    function initMatchDrag() {
        let drag = null;

        function updateDropPosition(clientY) {
            if (!drag) return;
            const siblings = qsa('.match-card:not(.match-card--dragging)', el.matches);
            let insertBefore = null;
            let targetIndex = siblings.length;
            for (let i = 0; i < siblings.length; i++) {
                const box = siblings[i].getBoundingClientRect();
                if (clientY < box.top + box.height / 2) {
                    insertBefore = siblings[i];
                    targetIndex = i;
                    break;
                }
            }
            if (targetIndex !== drag.toVisible) {
                drag.toVisible = targetIndex;
                el.matches.insertBefore(drag.placeholder, insertBefore);
            }
        }

        function stepAutoScroll() {
            if (!drag) return;
            const panel = drag.scrollHost;
            const rect = panel.getBoundingClientRect();
            const edge = 64;
            let delta = 0;
            if (drag.lastY < rect.top + edge) delta = -10;
            else if (drag.lastY > rect.bottom - edge) delta = 10;
            if (delta !== 0) {
                panel.scrollTop += delta;
                updateDropPosition(drag.lastY);
            }
            drag.rafId = requestAnimationFrame(stepAutoScroll);
        }

        function finishDrag(commit) {
            if (!drag) return;
            const { handle, pointerId, card, placeholder, visibleIndices, fromVisible, toVisible, rafId } = drag;
            drag = null;
            cancelAnimationFrame(rafId);
            if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
            card.classList.remove('match-card--dragging');
            card.style.width = '';
            card.style.left = '';
            card.style.top = '';
            placeholder.remove();
            if (commit && toVisible !== fromVisible) {
                moveMatch(visibleIndices[fromVisible], visibleIndices[toVisible]);
            }
        }

        el.matches.addEventListener('pointerdown', (event) => {
            const handle = event.target.closest('[data-drag-handle]');
            if (!handle || (event.pointerType === 'mouse' && event.button !== 0)) return;
            const card = handle.closest('.match-card');
            if (!card) return;

            event.preventDefault();
            const visibleIndices = qsa('.match-card', el.matches).map((c) => Number(c.dataset.matchIndex));
            const fromVisible = Number(card.dataset.visibleIndex);
            const rect = card.getBoundingClientRect();
            const placeholder = document.createElement('div');
            placeholder.className = 'match-card-placeholder';
            placeholder.style.height = `${rect.height}px`;
            el.matches.insertBefore(placeholder, card);

            card.classList.add('match-card--dragging');
            card.style.width = `${rect.width}px`;
            card.style.left = `${rect.left}px`;
            card.style.top = `${rect.top}px`;
            handle.setPointerCapture?.(event.pointerId);

            drag = {
                pointerId: event.pointerId,
                handle,
                card,
                placeholder,
                visibleIndices,
                fromVisible,
                toVisible: fromVisible,
                startY: event.clientY,
                lastY: event.clientY,
                startTop: rect.top,
                scrollHost: qs('.app-dialog__panel', el.modalDetail) || el.modalDetail,
                rafId: 0
            };
            drag.rafId = requestAnimationFrame(stepAutoScroll);
        });

        el.matches.addEventListener('pointermove', (event) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            drag.lastY = event.clientY;
            drag.card.style.top = `${drag.startTop + (event.clientY - drag.startY)}px`;
            updateDropPosition(event.clientY);
        });

        el.matches.addEventListener('pointerup', (event) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            finishDrag(true);
        });

        el.matches.addEventListener('pointercancel', (event) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            finishDrag(false);
        });
    }

    /** Formatea un cociente FIVB (sets o puntos): '—' sin datos, '∞' sin recibidos, o 2 decimales. */
    function formatRatio(value, hasData) {
        if (!hasData) return '—';
        if (value === Infinity) return '∞';
        return i18n.number(value, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    }

    /** Tabla de clasificación (Round Robin o tarjetas visuales por grupo + ranking general en Grupos + Eliminación). */
    function renderStandings(tour) {
        const panel = byId('panel-standings');
        const th = (key) => `<th scope="col" title="${escapeHtml(t(`standings.${key}Hint`))}">${escapeHtml(t(`standings.${key}`))}</th>`;

        if (tour.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) {
            const groups = engine.computeGroupStandings(tour);
            const overall = engine.computeOverallGroupRanking(tour);
            const hasRep = engine.hasRepechage(tour);
            const advance = tour.groupSettings?.advancePerGroup ?? GROUPS_DEFAULTS.advancePerGroup;
            const canEditGroups = engine.canReshuffle(tour) && !getLiveMatchId(tour);
            const groupColorMap = new Map(groups.map((g, i) => [g.id, (i % 8) + 1]));
            const toolbar = canEditGroups
                ? `
                <div class="fixture-toolbar mb-3">
                    <button type="button" class="btn btn-outline-primary btn-sm" data-standings-action="reshuffle">
                        ${escapeHtml(t('groups.reshuffle'))}
                    </button>
                    <span class="fixture-toolbar__hint small text-body-secondary">${escapeHtml(t('groups.dragTeamsHint'))}</span>
                </div>`
                : '';

            const overallHtml = overall.length
                ? `
                <section class="vstack gap-2 mt-3" aria-labelledby="overall-ranking-title">
                    <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
                        <h3 id="overall-ranking-title" class="h6 fw-bold mb-0">${escapeHtml(t('groups.overallRankingTitle'))}</h3>
                        <span class="small text-body-secondary">${escapeHtml(t(overall[0].confirmed ? 'groups.overallFinal' : 'groups.overallProvisional'))}</span>
                    </div>
                    <div class="table-responsive">
                        <table class="table table-sm table-striped align-middle text-center mb-0">
                            <thead class="table-dark">
                                <tr>
                                    <th scope="col">#</th>
                                    <th scope="col" class="text-start">${escapeHtml(t('standings.team'))}</th>
                                    <th scope="col">${escapeHtml(t('groups.colGroup'))}</th>
                                    ${th('played')}${th('sets')}${th('setRatio')}${th('pointRatio')}${th('points')}
                                    <th scope="col">${escapeHtml(t('groups.colBracket'))}</th>
                                </tr>
                            </thead>
                            <tbody>
                                ${overall
                                    .map((r) => {
                                        const c = groupColorMap.get(r.group) || 1;
                                        const destBadge =
                                            r.bracket === 'main'
                                                ? `<span class="badge text-bg-success">${escapeHtml(t('groups.destMain'))}</span>`
                                                : hasRep
                                                    ? `<span class="badge text-bg-secondary">${escapeHtml(t('groups.destRepechage'))}</span>`
                                                    : `<span class="badge text-bg-light">${escapeHtml(t('groups.destEliminated'))}</span>`;
                                        return `
                                        <tr>
                                            <td><strong>${r.overallRank}.º</strong></td>
                                            <td class="text-start text-nowrap">
                                                <img class="avatar avatar--xs me-1" src="${escapeHtml(VP.photos.teamSrc(r.team))}" alt="">
                                                ${escapeHtml(r.team)}
                                            </td>
                                            <td><span class="badge match-card__group-badge match-card__group-badge--c${c}">${escapeHtml(r.group)} · ${r.groupRank}.º</span></td>
                                            <td>${r.played}</td>
                                            <td>${r.setsFor}-${r.setsAgainst}</td>
                                            <td>${escapeHtml(formatRatio(r.setRatio, r.setsFor + r.setsAgainst > 0))}</td>
                                            <td>${escapeHtml(formatRatio(r.pointRatio, r.pointsFor + r.pointsAgainst > 0))}</td>
                                            <td><strong>${r.points}</strong></td>
                                            <td>${destBadge}</td>
                                        </tr>`;
                                    })
                                    .join('')}
                            </tbody>
                        </table>
                    </div>
                </section>`
                : '';

            panel.innerHTML = `
                ${toolbar}
                <div class="group-cards">
                    ${groups
                        .map((g, idx) => {
                            const c = (idx % 8) + 1;
                            const badge = g.complete
                                ? `<span class="badge text-bg-success">${escapeHtml(t('groups.complete'))}</span>`
                                : `<span class="badge text-bg-light">${escapeHtml(t('groups.groupProgress', { done: g.done, total: g.total }))}</span>`;
                            return `
                            <section class="group-card group-card--c${c}" data-group-id="${escapeHtml(g.id)}">
                                <header class="group-card__header">
                                    <h3 class="group-card__title mb-0">${escapeHtml(t('groups.groupName', { id: g.id }))}</h3>
                                    ${badge}
                                </header>
                                <div class="table-responsive">
                                    <table class="table table-sm align-middle text-center mb-0">
                                        <thead class="table-dark">
                                            <tr>
                                                <th scope="col">#</th><th scope="col">${escapeHtml(t('standings.team'))}</th>
                                                ${th('played')}${th('won')}${th('lost')}${th('sets')}${th('setRatio')}${th('pointRatio')}${th('points')}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            ${g.rows
                                                .map(
                                                    (r, rowIdx) => `
                                                <tr class="${r.confirmed ? 'group-card__row--confirmed' : r.qualified ? 'group-card__row--qualified' : ''}"
                                                    data-group-row="${escapeHtml(g.id)}" data-team-name="${escapeHtml(r.team)}" data-team-index="${rowIdx}">
                                                    <td class="text-nowrap">
                                                        ${canEditGroups
                                                            ? `<button type="button" class="group-card__drag" data-group-drag
                                                                   title="${escapeHtml(t('groups.dragTeam'))}"
                                                                   aria-label="${escapeHtml(t('groups.dragTeamLabel', { team: r.team, group: g.id }))}">⋮⋮</button>`
                                                            : r.confirmed ? '✅' : r.rank}
                                                    </td>
                                                    <td class="text-start text-nowrap">
                                                        <img class="avatar avatar--xs me-1" src="${escapeHtml(VP.photos.teamSrc(r.team))}" alt="">
                                                        ${escapeHtml(r.team)}
                                                    </td>
                                                    <td>${r.played}</td><td>${r.won}</td><td>${r.lost}</td>
                                                    <td>${r.setsFor}-${r.setsAgainst}</td>
                                                    <td>${escapeHtml(formatRatio(r.setRatio, r.setsFor + r.setsAgainst > 0))}</td>
                                                    <td>${escapeHtml(formatRatio(r.pointRatio, r.pointsFor + r.pointsAgainst > 0))}</td>
                                                    <td><strong>${r.points}</strong></td>
                                                </tr>`
                                                )
                                                .join('')}
                                        </tbody>
                                    </table>
                                </div>
                            </section>`;
                        })
                        .join('')}
                </div>
                ${overallHtml}
                <p class="small text-body-secondary text-center mt-2 mb-0">
                    ${escapeHtml(t('groups.standingsLegend', { count: advance, win: STANDING_POINTS.win, loss: STANDING_POINTS.loss }))}
                </p>`;
            return;
        }

        const rows = engine.computeStandings(tour);
        if (!rows.length) {
            panel.innerHTML = `<p class="text-center text-body-secondary py-3">${escapeHtml(t('standings.empty'))}</p>`;
            return;
        }
        panel.innerHTML = `
            <div class="table-responsive">
                <table class="table table-sm table-striped align-middle text-center mb-0">
                    <thead class="table-dark">
                        <tr>
                            <th scope="col">#</th><th scope="col">${escapeHtml(t('standings.team'))}</th>
                            ${th('played')}${th('won')}${th('lost')}${th('sets')}${th('setRatio')}${th('pointRatio')}${th('points')}
                        </tr>
                    </thead>
                    <tbody>
                        ${rows
                            .map(
                                (r, i) => `
                            <tr class="${i === 0 && r.played ? 'table-warning fw-bold' : ''}">
                                <td>${i + 1}</td>
                                <td class="text-start text-nowrap">${pickTeamEmoji(r.team)} ${escapeHtml(r.team)}</td>
                                <td>${r.played}</td><td>${r.won}</td><td>${r.lost}</td>
                                <td>${r.setsFor}-${r.setsAgainst}</td>
                                <td>${escapeHtml(formatRatio(r.setRatio, r.setsFor + r.setsAgainst > 0))}</td>
                                <td>${escapeHtml(formatRatio(r.pointRatio, r.pointsFor + r.pointsAgainst > 0))}</td>
                                <td><strong>${r.points}</strong></td>
                            </tr>`
                            )
                            .join('')}
                    </tbody>
                </table>
            </div>
            <p class="small text-body-secondary text-center mt-2">
                ${escapeHtml(t('standings.legend', { win: STANDING_POINTS.win, loss: STANDING_POINTS.loss }))}
            </p>`;
    }

    /** Mueve (o intercambia) una dupla entre grupos o dentro del mismo grupo antes de jugar. */
    function moveGroupTeam(fromGroupId, teamName, toGroupId, toIndex) {
        const tour = getOpenTournament();
        if (!tour) return;
        const update = storage.updateTournament(tour.id, (tr) =>
            engine.moveTeamInGroups(tr, fromGroupId, teamName, toGroupId, toIndex)
        );
        if (!update?.result?.ok) {
            toast(i18n.errorMessage(update?.result || { code: 'cannotReshuffle' }), { type: 'error' });
            return;
        }
        renderDetail();
        renderList();
        if (update.result.swapped) {
            toast(t('groups.teamSwapped', { a: teamName, b: update.result.swappedWith }), { type: 'info' });
        } else if (fromGroupId !== toGroupId) {
            toast(t('groups.teamMovedGroup', { team: teamName, group: toGroupId }), { type: 'info' });
        } else {
            toast(t('groups.teamReordered', { group: toGroupId }), { type: 'info' });
        }
    }

    /**
     * Arrastre táctil y de ratón sobre `⋮⋮` en las tarjetas de grupo de «Clasificación»
     * para mover duplas entre grupos o reordenarlas antes de iniciar el torneo.
     */
    function initGroupDrag() {
        const panel = byId('panel-standings');
        let drag = null;

        function clearIndicators() {
            qsa('.group-card--drop-target', panel).forEach((el) => el.classList.remove('group-card--drop-target'));
            qsa('.group-card__row--drop-before, .group-card__row--drop-after', panel).forEach((el) => {
                el.classList.remove('group-card__row--drop-before', 'group-card__row--drop-after');
            });
        }

        function updateTarget(clientX, clientY) {
            if (!drag) return;
            clearIndicators();
            const cards = qsa('.group-card[data-group-id]', panel);
            let targetCard = cards.find((card) => {
                const r = card.getBoundingClientRect();
                return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
            });
            if (!targetCard) {
                // Si el dedo está entre tarjetas, elegir la más cercana por distancia al centro
                let bestDist = Infinity;
                cards.forEach((card) => {
                    const r = card.getBoundingClientRect();
                    const dx = Math.max(r.left - clientX, 0, clientX - r.right);
                    const dy = Math.max(r.top - clientY, 0, clientY - r.bottom);
                    const dist = dx * dx + dy * dy;
                    if (dist < bestDist) {
                        bestDist = dist;
                        targetCard = card;
                    }
                });
            }
            if (!targetCard) return;

            targetCard.classList.add('group-card--drop-target');
            const toGroupId = targetCard.dataset.groupId;
            const rows = qsa('tbody tr[data-team-name]', targetCard).filter((tr) => tr !== drag.row);
            let toIndex = rows.length;
            let markerRow = null;
            let placeAfter = false;

            for (let i = 0; i < rows.length; i++) {
                const box = rows[i].getBoundingClientRect();
                if (clientY < box.top + box.height / 2) {
                    toIndex = i;
                    markerRow = rows[i];
                    break;
                }
            }
            if (!markerRow && rows.length) {
                markerRow = rows[rows.length - 1];
                placeAfter = true;
            }
            if (markerRow) {
                markerRow.classList.add(placeAfter ? 'group-card__row--drop-after' : 'group-card__row--drop-before');
            }
            drag.toGroupId = toGroupId;
            drag.toIndex = toIndex;
        }

        function stepAutoScroll() {
            if (!drag) return;
            const host = drag.scrollHost;
            const rect = host.getBoundingClientRect();
            const edge = 64;
            let delta = 0;
            if (drag.lastY < rect.top + edge) delta = -10;
            else if (drag.lastY > rect.bottom - edge) delta = 10;
            if (delta !== 0) {
                host.scrollTop += delta;
                updateTarget(drag.lastX, drag.lastY);
            }
            drag.rafId = requestAnimationFrame(stepAutoScroll);
        }

        function finishDrag(commit) {
            if (!drag) return;
            const { handle, pointerId, row, ghost, fromGroupId, teamName, fromIndex, toGroupId, toIndex, rafId } = drag;
            drag = null;
            cancelAnimationFrame(rafId);
            clearIndicators();
            if (handle.hasPointerCapture?.(pointerId)) handle.releasePointerCapture(pointerId);
            row.classList.remove('group-card__row--dragging');
            ghost.remove();
            if (commit && toGroupId && (toGroupId !== fromGroupId || toIndex !== fromIndex)) {
                moveGroupTeam(fromGroupId, teamName, toGroupId, toIndex);
            }
        }

        panel.addEventListener('pointerdown', (event) => {
            const handle = event.target.closest('[data-group-drag]');
            if (!handle || (event.pointerType === 'mouse' && event.button !== 0)) return;
            const row = handle.closest('tr[data-team-name]');
            if (!row) return;

            event.preventDefault();
            const fromGroupId = row.dataset.groupRow;
            const teamName = row.dataset.teamName;
            const fromIndex = Number(row.dataset.teamIndex);
            const rect = row.getBoundingClientRect();

            const ghost = document.createElement('div');
            ghost.className = 'group-drag-ghost';
            ghost.innerHTML = `<span aria-hidden="true">⋮⋮</span><img class="avatar avatar--xs" src="${escapeHtml(VP.photos.teamSrc(teamName))}" alt=""><span class="text-truncate">${escapeHtml(teamName)}</span>`;
            ghost.style.width = `${Math.max(180, rect.width)}px`;
            ghost.style.left = `${rect.left}px`;
            ghost.style.top = `${rect.top}px`;
            el.modalDetail.appendChild(ghost);

            row.classList.add('group-card__row--dragging');
            handle.setPointerCapture?.(event.pointerId);

            drag = {
                pointerId: event.pointerId,
                handle,
                row,
                ghost,
                fromGroupId,
                teamName,
                fromIndex,
                toGroupId: fromGroupId,
                toIndex: fromIndex,
                startX: event.clientX,
                startY: event.clientY,
                lastX: event.clientX,
                lastY: event.clientY,
                startLeft: rect.left,
                startTop: rect.top,
                scrollHost: qs('.app-dialog__panel', el.modalDetail) || el.modalDetail,
                rafId: 0
            };
            updateTarget(event.clientX, event.clientY);
            drag.rafId = requestAnimationFrame(stepAutoScroll);
        });

        panel.addEventListener('pointermove', (event) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            drag.lastX = event.clientX;
            drag.lastY = event.clientY;
            drag.ghost.style.left = `${drag.startLeft + (event.clientX - drag.startX)}px`;
            drag.ghost.style.top = `${drag.startTop + (event.clientY - drag.startY)}px`;
            updateTarget(event.clientX, event.clientY);
        });

        panel.addEventListener('pointerup', (event) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            finishDrag(true);
        });

        panel.addEventListener('pointercancel', (event) => {
            if (!drag || event.pointerId !== drag.pointerId) return;
            finishDrag(false);
        });
    }

    /** Árbol visual SVG del cuadro de eliminación directa (y flujo desde los grupos). */
    function renderBracket(tour) {
        bracketTree.render(byId('panel-bracket'), tour, { showFullscreenButton: true, liveId: getLiveMatchId(tour) });
    }

    /** Pinta el árbol visual dentro del diálogo a pantalla completa. */
    function renderBracketFull(tour) {
        byId('bracket-full-title').textContent = tour.name;
        byId('bracket-full-subtitle').textContent = `${describeTournament(tour)} · ${i18n.formatLabel(tour.format)}`;
        bracketTree.render(byId('bracket-full-host'), tour, { showFullscreenButton: false, liveId: getLiveMatchId(tour) });
    }

    /** Abre el árbol visual del torneo a pantalla completa. */
    function openBracketFullscreen() {
        const tour = getOpenTournament();
        if (!tour) return;
        renderBracketFull(tour);
        openModal(el.modalBracketFull);
    }

    /** Al tocar un partido en el árbol visual: retoma si está en juego, edita si acabó o salta a su tarjeta. */
    function handleTreeMatchClick(matchId) {
        const tour = getOpenTournament();
        const match = tour && engine.findMatch(tour, matchId);
        if (!match || match.walkover) return;
        if (el.modalBracketFull?.open) closeModal(el.modalBracketFull);

        const liveId = getLiveMatchId(tour);
        if (match.status !== MATCH_STATUS.FINISHED && match.id === liveId) {
            startMatch(matchId);
            return;
        }
        if (match.status === MATCH_STATUS.FINISHED) {
            openManualScore(matchId);
            return;
        }
        context.activeTab = 'fixture';
        context.stageFilter = 'all';
        renderDetail();
        qs(`[data-match-card-id="${matchId}"]`, el.matches)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    async function deleteTournamentById(tournamentId) {
        const tour = storage.getTournament(tournamentId);
        if (!tour) return;
        const accepted = await confirm({
            title: t('tournaments.deleteTitle'),
            message: t('tournaments.deleteMessage', { name: tour.name }),
            confirmLabel: t('common.delete'),
            danger: true
        });
        if (!accepted) return;

        // Si el partido en curso pertenecía a este torneo, se desvincula
        if (VP.matchStore.getState().tournamentId === tour.id) VP.matchStore.discard();
        storage.deleteTournament(tour.id);
        if (context.tournamentId === tour.id && el.modalDetail.open) closeModal(el.modalDetail);
        renderList();
        toast(t('tournaments.deleted'), { type: 'success' });
    }

    function handleDeleteTournament() {
        return deleteTournamentById(context.tournamentId);
    }

    // =====================================================================
    // RESULTADO MANUAL
    // =====================================================================

    function openManualScore(matchId) {
        const tour = getOpenTournament();
        const match = tour && engine.findMatch(tour, matchId);
        if (!match) return;
        context.matchId = matchId;

        const { maxSets } = VP.rules.normalizeRules(tour.config_sets);
        byId('manual-score-match-info').textContent = t('manual.matchInfo', { teamA: match.teamA, teamB: match.teamB, count: maxSets });

        // Una fila por set posible
        const header = `
            <div class="manual-set">
                <span></span>
                <span class="manual-set__team">${escapeHtml(match.teamA)}</span>
                <span></span>
                <span class="manual-set__team">${escapeHtml(match.teamB)}</span>
            </div>`;
        const rows = Array.from({ length: maxSets }, (_, i) => {
            const saved = match.setScores?.[i];
            const valA = saved && Number.isFinite(saved.a) ? saved.a : '';
            const valB = saved && Number.isFinite(saved.b) ? saved.b : '';
            return `
            <div class="manual-set manual-set--body">
                <span class="small fw-bold">Set ${i + 1}</span>
                <input type="number" class="form-control manual-set__input" data-set="${i}" data-team="a" min="0" max="99"
                    value="${valA}" inputmode="numeric" aria-label="${escapeHtml(t('manual.pointsLabel', { set: i + 1, team: match.teamA }))}">
                <span class="text-center">-</span>
                <input type="number" class="form-control manual-set__input" data-set="${i}" data-team="b" min="0" max="99"
                    value="${valB}" inputmode="numeric" aria-label="${escapeHtml(t('manual.pointsLabel', { set: i + 1, team: match.teamB }))}">
            </div>`;
        }).join('');
        el.manualSets.innerHTML = header + rows;

        openModal(el.modalManual);
        qs('.manual-set__input', el.manualSets).focus();
    }

    function handleManualSubmit(event) {
        event.preventDefault();
        const tour = getOpenTournament();
        if (!tour) return;

        // Leer los inputs como [{a, b}, …] (null = vacío)
        const read = (input) => (input.value === '' ? null : toInt(input.value, null));
        const setScores = qsa('.manual-set--body', el.manualSets).map((row) => ({
            a: read(qs('[data-team="a"]', row)),
            b: read(qs('[data-team="b"]', row))
        }));

        const evaluation = VP.rules.evaluateManualResult(setScores, tour.config_sets);
        if (!evaluation.ok) {
            toast(i18n.errorMessage(evaluation), { type: 'error' });
            return;
        }

        const playedSets = setScores.filter((s) => s.a !== null && s.b !== null);
        const update = storage.updateTournament(tour.id, (tr) =>
            engine.recordResult(tr, context.matchId, evaluation.setsA, evaluation.setsB, playedSets)
        );
        if (!update.result.ok) {
            toast(i18n.errorMessage(update.result), { type: 'error' });
            return;
        }

        closeModal(el.modalManual);
        renderDetail();
        renderList();
        toast(t('manual.saved', { a: evaluation.setsA, b: evaluation.setsB }), { type: 'success' });
    }

    // =====================================================================
    // AGREGAR DUPLA A UN TORNEO YA CREADO O EN CURSO
    // =====================================================================

    /** Abre el diálogo para incorporar una nueva dupla a cualquier torneo sin perder datos. */
    function openAddTeamModal(tournamentId = context.tournamentId, onDone = null) {
        const tour = storage.getTournament(tournamentId);
        if (!tour) return;
        const targets = engine.getAddTeamTargets(tour);
        if (tour.format === TOURNAMENT_FORMAT.KNOCKOUT && !targets.length) {
            toast(t('errors.cannotAddTeam'), { type: 'warning' });
            return;
        }
        if (tour.kotc && VP.kotcEngine.isFinished(tour.kotc)) {
            toast(t('errors.kotcFinished'), { type: 'warning' });
            return;
        }

        context.addTeamTourId = tournamentId;
        context.addTeamOnDone = onDone;

        const targetBox = byId('add-team-target-box');
        const targetSelect = byId('add-team-target');
        if (targets.length) {
            targetBox.hidden = false;
            byId('add-team-target-label').textContent = t(
                tour.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT ? 'addTeam.groupTarget' : 'addTeam.branchTarget'
            );
            targetSelect.innerHTML = targets
                .map((target) => {
                    if (target.kind === 'group') {
                        return `<option value="group:${escapeHtml(target.groupId)}">${escapeHtml(t('addTeam.groupOption', { id: target.groupId, count: target.count }))}</option>`;
                    }
                    if (target.kind === 'bye') {
                        return `<option value="ko:${escapeHtml(target.matchId)}:${target.slot}">${escapeHtml(t('addTeam.byeOption', { opponent: target.opponent }))}</option>`;
                    }
                    if (target.kind === 'tbd') {
                        const label = target.opponent
                            ? t('addTeam.tbdVsOption', { opponent: target.opponent })
                            : t('addTeam.tbdOption');
                        return `<option value="ko:${escapeHtml(target.matchId)}:${target.slot}">${escapeHtml(label)}</option>`;
                    }
                    return `<option value="ko:${escapeHtml(target.matchId)}:${target.slot}">${escapeHtml(t('addTeam.playinOption', { opponent: target.opponent }))}</option>`;
                })
                .join('');
        } else {
            targetBox.hidden = true;
            targetSelect.innerHTML = '';
        }

        const modalityId = VP.modality.idOf(tour);
        const pair = VP.modality.isPair(modalityId);
        const nameInput = byId('add-team-name');
        nameInput.value = '';
        nameInput.required = !pair;
        picker.refresh(nameInput);
        buildTeamPlayers(el.addTeamPlayers, modalityId, { required: pair });
        labelTeamPlayers(el.addTeamPlayers, (number) => t('config.playerLabel', { number }));
        openModal(el.modalAddTeam);
        (pair ? qs('[data-field="p1"]', el.addTeamPlayers) : nameInput)?.focus();
    }

    function handleAddTeamSubmit(event) {
        event.preventDefault();
        if (!byId('form-add-tournament-team').reportValidity()) return;
        const tour = storage.getTournament(context.addTeamTourId);
        if (!tour) return;

        const modalityId = VP.modality.idOf(tour);
        const pair = VP.modality.isPair(modalityId);
        const keys = VP.modality.playerKeys(modalityId);
        const jerseys = VP.modality.usesJerseys(modalityId);
        const team = { name: byId('add-team-name').value.trim() };
        keys.forEach((key, idx) => {
            team[key] = qs(`[data-field="${key}"]`, el.addTeamPlayers)?.value.trim() || '';
            const jersey = jerseys ? qs(`[data-field="n${idx + 1}"]`, el.addTeamPlayers)?.value.trim() || '' : '';
            if (jersey) team[`n${idx + 1}`] = jersey;
        });
        const players = keys.map((k) => team[k]);
        if (!team.name && pair) team.name = players.join(' / ');

        const rawTarget = byId('add-team-target').value || '';
        const options = {};
        if (rawTarget.startsWith('group:')) options.groupId = rawTarget.slice(6);
        else if (rawTarget.startsWith('ko:')) {
            const [, matchId, slot] = rawTarget.split(':');
            options.matchId = matchId;
            options.slot = slot;
        }

        const update = storage.updateTournament(tour.id, (tr) => engine.addTeamToTournament(tr, team, options));
        if (!update?.result?.ok) {
            toast(i18n.errorMessage(update?.result || { code: 'cannotAddTeam' }), { type: 'error' });
            return;
        }

        picker.commit(byId('add-team-name'), team.name);
        qsa('.team-player__name', el.addTeamPlayers).forEach((input) => picker.commit(input, team[input.dataset.field]));
        closeModal(el.modalAddTeam);
        renderList();
        if (el.modalDetail.open && context.tournamentId === tour.id) renderDetail();
        context.addTeamOnDone?.();
        toast(t('addTeam.added', { name: team.name, count: update.result.addedMatches }), { type: 'success' });
    }

    // =====================================================================
    // RETIRAR / QUITAR DUPLA DE UN TORNEO
    // =====================================================================

    /** ¿El partido en curso de `matchStore` pertenece a `tour` e involucra a `teamName`? */
    function isLiveMatchOfTeam(tour, teamName) {
        if (!VP.matchStore.hasMatch()) return false;
        const live = VP.matchStore.getState();
        if (live.tournamentId !== tour.id) return false;
        if (live.config?.teamA === teamName || live.config?.teamB === teamName) return true;
        const match = live.tournamentMatchId && engine.findMatch(tour, live.tournamentMatchId);
        return Boolean(match && (match.teamA === teamName || match.teamB === teamName));
    }

    /** Devuelve las duplas que pueden retirarse del torneo respetando el mínimo del formato. */
    function getRemovableTeams(tour) {
        if (!tour) return { ok: false, code: 'cannotRemoveTeam' };
        if (tour.kotc) {
            if (VP.kotcEngine.isFinished(tour.kotc)) return { ok: false, code: 'kotcFinished' };
            if (tour.kotc.teams.length <= KOTC_DEFAULTS.minTeams) return { ok: false, code: 'cannotRemoveTeam' };
            return { ok: true, items: tour.kotc.teams.map((tm) => ({ name: tm.name, label: tm.name })) };
        }
        const teams = tour.teams || [];
        if (teams.length <= MIN_TEAMS) return { ok: false, code: 'cannotRemoveTeam' };
        if (tour.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT) {
            const items = [];
            (tour.groups || []).forEach((g) => {
                if (g.teams.length <= 1) return;
                g.teams.forEach((name) => {
                    items.push({ name, label: t('removeTeam.optionGroup', { name, id: g.id }) });
                });
            });
            return items.length ? { ok: true, items } : { ok: false, code: 'cannotRemoveTeam' };
        }
        return { ok: true, items: teams.map((name) => ({ name, label: name })) };
    }

    /** Calcula las líneas de impacto y avisos (partidos, partido en curso, pagos) antes de retirar. */
    function describeRemoveTeamImpact(tour, teamName) {
        const lines = [];
        const warnings = [];

        if (tour.kotc) {
            lines.push(t('removeTeam.impactKotc'));
        } else if (tour.format === TOURNAMENT_FORMAT.KNOCKOUT) {
            const pending = (tour.matches || []).filter((m) => {
                if (m.status === MATCH_STATUS.FINISHED && !m.walkover) return false;
                const next = m.nextMatchId ? engine.findMatch(tour, m.nextMatchId) : null;
                if (m.walkover && next && next.status === MATCH_STATUS.FINISHED && !next.walkover) return false;
                return m.teamA === teamName || m.teamB === teamName;
            }).length;
            lines.push(pending > 0 ? t('removeTeam.impactKnockout', { count: pending }) : t('removeTeam.impactKnockoutDone'));
        } else {
            const matches = (tour.matches || []).filter((m) => {
                if (tour.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT && m.stage !== 'group') return false;
                return m.teamA === teamName || m.teamB === teamName;
            });
            const played = matches.filter((m) => m.status === MATCH_STATUS.FINISHED && !m.walkover).length;
            lines.push(
                played > 0
                    ? t('removeTeam.impactMatchesPlayed', { count: matches.length, played })
                    : t('removeTeam.impactMatches', { count: matches.length })
            );
        }

        if (isLiveMatchOfTeam(tour, teamName)) {
            warnings.push(t('removeTeam.impactLive'));
        }
        const entry = prizeEngine.summarize(tour)?.entries?.find((e) => e.name === teamName);
        if (entry && entry.given > 0) {
            warnings.push(t('removeTeam.impactPaid', { amount: i18n.money(entry.given) }));
        }

        return { lines, warnings };
    }

    /** Actualiza el resumen de impacto del diálogo «Quitar dupla». */
    function renderRemoveTeamImpact() {
        const host = byId('remove-team-impact');
        const tour = storage.getTournament(context.removeTeamTourId);
        const teamName = byId('remove-team-select').value;
        if (!tour || !teamName) {
            host.innerHTML = '';
            return;
        }
        const { lines, warnings } = describeRemoveTeamImpact(tour, teamName);
        host.innerHTML = [
            ...lines.map((text) => `<p class="mb-0">${escapeHtml(text)}</p>`),
            ...warnings.map((text) => `<p class="mb-0 text-danger fw-semibold">${escapeHtml(text)}</p>`)
        ].join('');
    }

    /** Abre el diálogo para retirar una dupla de un torneo. */
    function openRemoveTeamModal(tournamentId = context.tournamentId, onDone = null) {
        const tour = storage.getTournament(tournamentId);
        if (!tour) return;
        const removable = getRemovableTeams(tour);
        if (!removable.ok) {
            toast(i18n.errorMessage(removable), { type: 'warning' });
            return;
        }

        context.removeTeamTourId = tournamentId;
        context.removeTeamOnDone = onDone;

        const select = byId('remove-team-select');
        select.innerHTML = removable.items
            .map((item) => `<option value="${escapeHtml(item.name)}">${escapeHtml(item.label)}</option>`)
            .join('');
        renderRemoveTeamImpact();
        openModal(el.modalRemoveTeam);
        select.focus();
    }

    async function handleRemoveTeamSubmit(event) {
        event.preventDefault();
        const tour = storage.getTournament(context.removeTeamTourId);
        const teamName = byId('remove-team-select').value;
        if (!tour || !teamName) return;

        const { warnings } = describeRemoveTeamImpact(tour, teamName);
        const message = [t('removeTeam.confirmMessage', { name: teamName }), ...warnings].join(' ');
        const accepted = await confirm({
            title: t('removeTeam.confirmTitle'),
            message,
            confirmLabel: t('removeTeam.confirm'),
            danger: true
        });
        if (!accepted) return;

        if (isLiveMatchOfTeam(tour, teamName)) VP.matchStore.discard();

        const update = storage.updateTournament(tour.id, (tr) => engine.removeTeamFromTournament(tr, teamName));
        if (!update?.result?.ok) {
            toast(i18n.errorMessage(update?.result || { code: 'cannotRemoveTeam' }), { type: 'error' });
            return;
        }

        closeModal(el.modalRemoveTeam);
        renderList();
        if (el.modalDetail.open && context.tournamentId === tour.id) renderDetail();
        context.removeTeamOnDone?.();
        toast(t('removeTeam.removed', { name: teamName }), { type: 'success' });
    }

    // =====================================================================
    // EDITAR DUPLA DE UN PARTIDO
    // =====================================================================

    function openEditTeam(matchId, slot) {
        const tour = getOpenTournament();
        const match = tour && engine.findMatch(tour, matchId);
        if (!match) return;
        context.matchId = matchId;
        context.slot = slot;

        const team = engine.getSlotTeam(match, slot, VP.modality.teamSize(tour));
        byId('edit-team-name').value = engine.isRealTeam(team.name) ? team.name : '';
        picker.refresh(byId('edit-team-name'));
        buildTeamPlayers(el.editTeamPlayers, VP.modality.idOf(tour), { values: team });
        labelTeamPlayers(el.editTeamPlayers, (number) => t('config.playerLabel', { number }));
        openModal(el.modalEditTeam);
        byId('edit-team-name').focus();
    }

    /** Guarda la dupla del hueco. `clear = true` la deja en "TBD". */
    function saveEditedTeam(clear) {
        const name = clear ? SLOT.TBD : byId('edit-team-name').value.trim() || SLOT.TBD;
        // Jugadores y dorsales (p1…, n1…); vaciar los quita todos
        const team = { name };
        if (!clear) {
            // Los dorsales ocultos (playa) no se guardan
            qsa('[data-field]', el.editTeamPlayers).forEach((input) => { if (!input.hidden) team[input.dataset.field] = input.value.trim(); });
            // «TBD» no es una dupla real: su foto no se guarda
            picker.commit(byId('edit-team-name'), engine.isRealTeam(name) ? name : '');
            qsa('.team-player__name', el.editTeamPlayers).forEach((input) => picker.commit(input, team[input.dataset.field]));
        }

        storage.updateTournament(context.tournamentId, (tour) => engine.setMatchTeam(tour, context.matchId, context.slot, team));
        closeModal(el.modalEditTeam);
        renderDetail();
    }

    // =====================================================================
    // INICIAR PARTIDO DEL TORNEO
    // =====================================================================

    /**
     * Lleva al usuario a Configuración con los datos del partido precargados.
     * Si ya hay otro partido en curso con puntos, pide confirmación para descartarlo.
     */
    async function startMatch(matchId) {
        const tour = getOpenTournament();
        const match = tour && engine.findMatch(tour, matchId);
        if (!match) return;

        const store = VP.matchStore;
        const current = store.getState();
        const isSameMatch = current.tournamentMatchId === matchId;

        if (store.hasMatch() && isSameMatch) {
            // Retomar el mismo partido
            closeModal(el.modalDetail);
            VP.router.go('vista-marcador-vivo');
            return;
        }
        if (store.hasPoints()) {
            const accepted = await confirm({
                title: t('tournaments.matchInProgressTitle'),
                message: t('tournaments.matchInProgressMessage', { teamA: store.getTeamName('A'), teamB: store.getTeamName('B') }),
                confirmLabel: t('tournaments.discardAndContinue'),
                danger: true
            });
            if (!accepted) return;
            store.discard();
        }

        closeModal(el.modalDetail);
        VP.views.config.prepareTournamentMatch(tour, match);
    }

    // =====================================================================
    // INICIALIZACIÓN
    // =====================================================================

    function init() {
        el = {
            list: byId('tournaments-list'),
            otherModalities: byId('tournaments-other-modalities'),
            modalCreate: byId('modal-tournament'),
            formTournament: byId('form-tournament'),
            teamRows: byId('t-dynamic-teams'),
            modalDetail: byId('modal-tournament-detail'),
            modalBracketFull: byId('modal-bracket-full'),
            tabs: byId('detail-tabs'),
            fixtureToolbar: byId('fixture-toolbar'),
            matches: byId('tournament-matches'),
            modalManual: byId('modal-manual-score'),
            manualSets: byId('manual-sets'),
            modalEditTeam: byId('modal-edit-team'),
            editTeamPlayers: byId('edit-team-players'),
            modalAddTeam: byId('modal-add-tournament-team'),
            addTeamPlayers: byId('add-team-players'),
            modalRemoveTeam: byId('modal-remove-tournament-team')
        };

        prizePanel.init();
        picker.attach(byId('edit-team-name'), PHOTO_KIND.TEAM);
        attachRandomName(byId('edit-team-name'), 'team');
        picker.attach(byId('add-team-name'), PHOTO_KIND.TEAM);
        attachRandomName(byId('add-team-name'), 'team');

        // Crear torneo
        byId('btn-create-tournament').addEventListener('click', openCreateModal);
        byId('btn-add-team').addEventListener('click', addTeamRow);
        byId('t-format').addEventListener('change', syncFormatPanels);
        byId('t-group-size').addEventListener('change', renderGroupPreview);
        byId('t-group-advance').addEventListener('change', renderGroupPreview);
        byId('t-group-repechage').addEventListener('change', renderGroupPreview);
        el.teamRows.addEventListener('input', renderGroupPreview);
        el.formTournament.addEventListener('submit', handleCreateSubmit);
        delegate(el.teamRows, 'click', '.team-row__remove', (_event, button) => {
            if (qsa('.team-row', el.teamRows).length <= MIN_TEAMS) {
                toast(t('tournamentForm.minTeamsRemove', { count: MIN_TEAMS }), { type: 'warning' });
                return;
            }
            button.closest('.team-row').remove();
            renumberTeamRows();
            prizePanel.renderCreatePreview();
            renderGroupPreview();
        });

        // Abrir o eliminar un torneo desde su tarjeta en el listado
        delegate(el.list, 'click', '.tournament-card__open', (_event, button) => openTournament(button.dataset.tournamentId));
        delegate(el.list, 'click', '[data-delete-tournament]', (_event, button) => deleteTournamentById(button.dataset.deleteTournament));

        // Pestañas del detalle
        delegate(el.tabs, 'click', '.nav-link', (_event, tab) => {
            context.activeTab = tab.dataset.tab;
            renderDetail();
        });

        // Barra de acciones del fixture (rotar cruces y filtro de fase)
        delegate(el.fixtureToolbar, 'click', '[data-fixture-action="reshuffle"]', handleReshuffle);
        delegate(el.fixtureToolbar, 'click', '[data-stage-filter]', (_event, button) => {
            context.stageFilter = button.dataset.stageFilter;
            renderMatches(getOpenTournament());
        });

        // Árbol visual (pestaña Llaves y visor a pantalla completa)
        [byId('panel-bracket'), byId('bracket-full-host')].forEach((host) => {
            delegate(host, 'click', '[data-bracket-fullscreen]', openBracketFullscreen);
            delegate(host, 'click', '[data-tree-match]', (_event, node) => handleTreeMatchClick(node.dataset.treeMatch));
            host.addEventListener('keydown', (event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;
                const node = event.target.closest('[data-tree-match]');
                if (!node) return;
                event.preventDefault();
                handleTreeMatchClick(node.dataset.treeMatch);
            });
        });

        // Acciones de las tarjetas de partido (delegación: un solo listener)
        delegate(el.matches, 'click', '[data-action]', (_event, button) => {
            const { action, matchId, slot, from, to } = button.dataset;
            if (action === 'start-match') startMatch(matchId);
            if (action === 'manual-score') openManualScore(matchId);
            if (action === 'edit-team') openEditTeam(matchId, slot);
            if (action === 'move-up' || action === 'move-down') moveMatch(Number(from), Number(to));
        });
        initMatchDrag();
        delegate(byId('panel-standings'), 'click', '[data-standings-action="reshuffle"]', handleReshuffle);
        initGroupDrag();

        byId('btn-add-tournament-team').addEventListener('click', () => openAddTeamModal());
        byId('form-add-tournament-team').addEventListener('submit', handleAddTeamSubmit);
        byId('btn-remove-tournament-team').addEventListener('click', () => openRemoveTeamModal());
        byId('remove-team-select').addEventListener('change', renderRemoveTeamImpact);
        byId('form-remove-tournament-team').addEventListener('submit', handleRemoveTeamSubmit);
        byId('btn-delete-tournament').addEventListener('click', handleDeleteTournament);
        // Estadísticas del torneo abierto (Stats en modo «Torneo»)
        byId('btn-tournament-stats').addEventListener('click', () => {
            const tour = getOpenTournament();
            if (!tour) return;
            closeModal(el.modalDetail);
            VP.views.stats.showTournament(tour.id);
        });
        byId('form-manual-score').addEventListener('submit', handleManualSubmit);
        byId('form-edit-team').addEventListener('submit', (event) => {
            event.preventDefault();
            saveEditedTeam(false);
        });
        byId('btn-clear-team').addEventListener('click', () => saveEditedTeam(true));

        // Cambio de idioma: repintar lo generado con JS
        i18n.onChange(() => {
            renderList();
            renumberTeamRows();
            if (el.modalCreate.open) renderModalityNote();
            if (el.modalEditTeam.open) labelTeamPlayers(el.editTeamPlayers, (number) => t('config.playerLabel', { number }));
            if (el.modalRemoveTeam.open) renderRemoveTeamImpact();
            if (el.modalDetail.open) renderDetail();
            if (el.modalManual.open && context.matchId) {
                // Conserva los puntos ya escritos
                const values = qsa('.manual-set__input', el.manualSets).map((input) => input.value);
                openManualScore(context.matchId);
                qsa('.manual-set__input', el.manualSets).forEach((input, i) => (input.value = values[i] ?? ''));
            }
        });

        VP.activeModality.onChange(renderList);
        VP.router.register('vista-torneos', { onEnter: renderList });
    }

    VP.views = VP.views || {};
    VP.views.tournaments = Object.freeze({ init, renderList, openDetail, openAddTeamModal, openRemoveTeamModal });
})(window);

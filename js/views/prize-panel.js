/**
 * @file prize-panel.js
 * @description Premios de un torneo en la interfaz:
 *  1. La sección «💰 Premios» del formulario de creación (interruptor,
 *     ajustes, casillas de pago por jugador y vista previa).
 *  2. La pestaña «Premios» del detalle (o el diálogo de premios de Queen &
 *     King of the Court): lo recaudado, la bolsa, el reparto por puestos y la
 *     lista de pagos de cada jugador.
 *
 * Los cálculos los hace `core/prize-engine.js`; aquí sólo se pinta y se
 * recogen eventos. Los ajustes (inscripción, % y reparto) son un mismo
 * componente clonado de `<template id="tpl-prize-settings">` en los dos sitios.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qs, qsa, delegate } = VP.dom;
    const { escapeHtml, pickTeamEmoji } = VP.utils;
    const { PRIZE_DEFAULTS, PRIZE_PRESETS, MAX_PRIZE_PLACES } = VP.constants;
    const prize = VP.prizeEngine;
    const storage = VP.storage;
    const i18n = VP.i18n;
    const { t } = i18n;
    const { toast, confirm } = VP.feedback;

    const MEDALS = ['🥇', '🥈', '🥉'];
    const medal = (rank) => MEDALS[rank - 1] || '🏅';
    const money = (amount) => escapeHtml(i18n.money(amount));
    const percent = (value) => i18n.number(value, { maximumFractionDigits: 2 });

    // =====================================================================
    // COMPONENTE DE AJUSTES (inscripción · % de bolsa · reparto)
    // =====================================================================

    /** Nombre del reparto predefinido que coincide con `distribution`, o 'custom'. */
    function presetOf(distribution) {
        const match = Object.entries(PRIZE_PRESETS).find(
            ([, preset]) => preset.length === distribution.length && preset.every((value, i) => value === distribution[i])
        );
        return match ? match[0] : 'custom';
    }

    /**
     * Monta el componente de ajustes dentro de `host`.
     * @param {HTMLElement} host
     * @param {{feePerPlayer:number, poolPercent:number, distribution:number[]}} initial
     * @param {string} prefix Prefijo de los `id` (debe ser único en la página).
     * @param {(settings:Object) => void} [onInput] Se llama con cada cambio.
     * @param {number} [teamSize=2] Jugadores por equipo (para la inscripción por equipo).
     * @returns {{read: () => Object, validate: () => Object}}
     */
    function mountSettings(host, initial, prefix, onInput, teamSize = 2) {
        const fragment = byId('tpl-prize-settings').content.cloneNode(true);
        VP.language.translate(fragment);
        qsa('[data-prize-field]', fragment).forEach((input) => (input.id = `${prefix}-${input.dataset.prizeField}`));
        qsa('[data-for]', fragment).forEach((label) => (label.htmlFor = `${prefix}-${label.dataset.for}`));
        host.replaceChildren(fragment);

        const panel = qs('.prize-settings', host);
        const field = (name) => qs(`[data-prize-field="${name}"]`, panel);
        const output = (name) => qs(`[data-prize-out="${name}"]`, panel);
        const placesBox = qs('[data-prize-places]', panel);
        let distribution = [...initial.distribution];

        field('fee').value = initial.feePerPlayer;
        field('club-fee').value = initial.clubFeePerPlayer ?? '';
        field('pool').value = initial.poolPercent;

        const read = () => ({
            feePerPlayer: field('fee').value === '' ? NaN : Number(field('fee').value),
            clubFeePerPlayer: field('club-fee').value === '' ? null : Number(field('club-fee').value),
            poolPercent: field('pool').value === '' ? NaN : Number(field('pool').value),
            distribution: [...distribution]
        });

        function renderPlaces() {
            placesBox.innerHTML = distribution
                .map((value, i) => {
                    const place = i18n.ordinal(i + 1);
                    return `
                    <div class="prize-place-input">
                        <label class="prize-place-input__label" for="${prefix}-place-${i}">
                            ${medal(i + 1)} ${escapeHtml(t('prize.placeLabel', { place }))}
                        </label>
                        <div class="input-group input-group-sm prize-place-input__field">
                            <input class="form-control" type="number" id="${prefix}-place-${i}" min="0" max="100"
                                step="any" inputmode="decimal" value="${Number.isFinite(value) ? value : ''}" data-place="${i}">
                            <span class="input-group-text">%</span>
                        </div>
                        <button type="button" class="btn btn-outline-danger btn-sm btn--icon" data-prize-action="remove-place"
                            data-place="${i}" aria-label="${escapeHtml(t('prize.removePlace', { place }))}"
                            ${distribution.length === 1 ? 'disabled' : ''}>&times;</button>
                    </div>`;
                })
                .join('');
            qs('[data-prize-action="add-place"]', panel).disabled = distribution.length >= MAX_PRIZE_PLACES;
            field('preset').value = presetOf(distribution);
        }

        function renderOutputs() {
            const { feePerPlayer, clubFeePerPlayer, poolPercent } = read();
            output('feePerTeam').textContent = feePerPlayer > 0 ? t('prize.feePerTeam', { amount: i18n.money(feePerPlayer * teamSize) }) : '';
            output('clubFeeHint').textContent =
                clubFeePerPlayer === null
                    ? t('prize.clubFeeHintEmpty')
                    : Number.isFinite(clubFeePerPlayer) && clubFeePerPlayer >= 0
                        ? t('prize.clubFeeHintActive', { amount: i18n.money(clubFeePerPlayer) })
                        : '';
            output('admin').textContent =
                poolPercent >= 0 && poolPercent <= 100 ? t('prize.adminPercent', { percent: percent(100 - poolPercent) }) : '';
            const sum = distribution.reduce((total, value) => total + (Number(value) || 0), 0);
            const ok = Math.abs(sum - 100) < 1e-9;
            output('sum').textContent = t(ok ? 'prize.sumOk' : 'prize.sumWrong', { sum: percent(sum) });
            output('sum').classList.toggle('prize-settings__sum--error', !ok);
        }

        const changed = () => {
            renderOutputs();
            onInput?.(read());
        };

        panel.addEventListener('input', (event) => {
            const { place } = event.target.dataset;
            if (place !== undefined) {
                distribution[Number(place)] = event.target.value === '' ? NaN : Number(event.target.value);
                field('preset').value = presetOf(distribution);
            }
            if (event.target !== field('preset')) changed();
        });
        field('preset').addEventListener('change', () => {
            const preset = PRIZE_PRESETS[field('preset').value];
            if (preset) {
                distribution = [...preset];
                renderPlaces();
            }
            changed();
        });
        delegate(panel, 'click', '[data-prize-action]', (_event, button) => {
            if (button.dataset.prizeAction === 'add-place' && distribution.length < MAX_PRIZE_PLACES) {
                const used = distribution.reduce((total, value) => total + (Number(value) || 0), 0);
                distribution.push(Math.max(0, 100 - used));
            } else if (button.dataset.prizeAction === 'remove-place' && distribution.length > 1) {
                distribution.splice(Number(button.dataset.place), 1);
            } else {
                return;
            }
            renderPlaces();
            changed();
        });

        renderPlaces();
        renderOutputs();
        return { read, validate: () => prize.validateSettings(read()) };
    }

    /** Toast con el error de validación de unos ajustes. */
    const settingsError = (result) => t(`errors.prize.${result.code}`, result.params);

    /** Lista de puestos «🥇 1.º $48.000 ($24.000 c/u)» de una proyección. */
    function placesListHtml(places, teamSize = 2) {
        return `
            <ul class="prize-preview__places list-unstyled mb-0">
                ${places
                    .map(
                        (amount, i) => `
                    <li>${medal(i + 1)} <strong>${escapeHtml(i18n.ordinal(i + 1))}</strong> ${money(amount)}
                        <small class="text-body-secondary">${escapeHtml(t('prize.eachPlayer', { amount: i18n.money(amount / teamSize) }))}</small></li>`
                    )
                    .join('')}
            </ul>`;
    }

    // =====================================================================
    // 1. FORMULARIO DE CREACIÓN
    // =====================================================================

    const createForm = { settings: null, host: null, preview: null };

    const isCreateEnabled = () => byId('t-prize-enabled').checked;

    /** Tarifa aplicable a una fila de pago del formulario de creación. */
    function createRowFee(settings, isClub) {
        if (prize.hasClubFee(settings) && isClub) return Math.max(0, Number(settings.clubFeePerPlayer) || 0);
        return Math.max(0, Number(settings.feePerPlayer) || 0);
    }

    /** Muestra u oculta los controles de pago y la casilla «Club» según los ajustes. */
    function syncTeamRowPayments() {
        const enabled = isCreateEnabled();
        const settings = createForm.settings ? createForm.settings.read() : PRIZE_DEFAULTS;
        const showClub = enabled && prize.hasClubFee(settings) && Number(settings.clubFeePerPlayer) >= 0;
        qsa('#t-dynamic-teams .team-row__payments').forEach((box) => (box.hidden = !enabled));
        qsa('#t-dynamic-teams .team-paid').forEach((item) => {
            const clubWrap = qs('.team-paid__club', item);
            const clubCheck = qs('[data-club]', item);
            const amountInput = qs('[data-amount]', item);
            if (clubWrap) clubWrap.hidden = !showClub;
            if (amountInput) {
                const fee = createRowFee(settings, showClub && Boolean(clubCheck?.checked));
                amountInput.placeholder = fee > 0 ? String(fee) : '0';
            }
        });
    }

    /** Sincroniza casilla de pago, marca de club y monto en una fila del formulario de creación. */
    function syncCreatePaymentControl(target) {
        if (!createForm.settings || !isCreateEnabled()) return;
        const item = target.closest('.team-paid');
        if (!item) return;
        const settings = createForm.settings.read();
        const showClub = prize.hasClubFee(settings) && Number(settings.clubFeePerPlayer) >= 0;
        const paidCheck = qs('[data-paid]', item);
        const clubCheck = qs('[data-club]', item);
        const amountInput = qs('[data-amount]', item);
        const isClub = showClub && Boolean(clubCheck?.checked);
        const fee = createRowFee(settings, isClub);

        if (target === paidCheck) {
            if (paidCheck.checked) {
                const current = amountInput.value.trim() === '' ? 0 : Number(amountInput.value);
                if (current < fee) amountInput.value = fee > 0 ? String(fee) : '';
            } else {
                amountInput.value = '';
            }
        } else if (target === clubCheck) {
            const prevFee = createRowFee(settings, !isClub);
            amountInput.placeholder = fee > 0 ? String(fee) : '0';
            const raw = amountInput.value.trim();
            if (paidCheck.checked && (raw === '' || Number(raw) === prevFee)) {
                amountInput.value = fee > 0 ? String(fee) : '';
            } else if (raw !== '') {
                paidCheck.checked = Number(raw) >= fee;
            }
        } else if (target === amountInput) {
            const raw = amountInput.value.trim();
            const val = raw === '' ? 0 : Number(raw);
            paidCheck.checked = raw !== '' && Number.isFinite(val) && val >= fee && (val > 0 || fee === 0);
        }
    }

    /** Vista previa: proyección si pagan todas las duplas y lo ya cobrado al inscribir. */
    function renderCreatePreview() {
        if (!createForm.settings || !isCreateEnabled()) return;
        const settings = createForm.settings.read();
        const rows = qsa('#t-dynamic-teams .team-row');
        // Equipos válidos como en tournaments-view: en 2×2 con sus dos jugadores; si no, con nombre
        const mode = VP.activeModality.get();
        const keys = VP.modality.playerKeys(mode.id);
        const filled = (row, field) => Boolean(qs(`[data-field="${field}"]`, row)?.value.trim());
        const validRows = rows.filter((row) =>
            mode.pair ? keys.every((key) => filled(row, key)) : filled(row, 'name'));
        const teamCount = validRows.length;

        if (!prize.validateSettings(settings).ok) {
            createForm.preview.innerHTML = `<p class="small text-body-secondary mb-0">${escapeHtml(t('prize.previewInvalid'))}</p>`;
            return;
        }

        const useClub = prize.hasClubFee(settings);
        let clubPlayers = 0;
        let paidPlayers = 0;
        let collected = 0;
        let changeOwed = 0;

        validRows.forEach((row) => {
            keys.forEach((key) => {
                const isClub = useClub && Boolean(qs(`[data-club="${key}"]`, row)?.checked);
                const fee = createRowFee(settings, isClub);
                const rawAmount = qs(`[data-amount="${key}"]`, row)?.value.trim() ?? '';
                const checked = Boolean(qs(`[data-paid="${key}"]`, row)?.checked);
                const given = rawAmount !== '' ? Math.max(0, Number(rawAmount) || 0) : checked ? fee : 0;
                if (isClub) clubPlayers++;
                if (given >= fee) paidPlayers++;
                collected += Math.min(given, fee);
                changeOwed += Math.max(0, given - fee);
            });
        });

        const projection = prize.project(teamCount, settings, mode.teamSize, clubPlayers);
        const totalLine = clubPlayers > 0
            ? t('prize.previewTotalMixed', {
                count: teamCount,
                club: clubPlayers,
                total: `<strong>${money(projection.total)}</strong>`
            })
            : t('prize.previewTotal', {
                count: teamCount,
                fee: money(settings.feePerPlayer * mode.teamSize),
                total: `<strong>${money(projection.total)}</strong>`
            });
        const changeNote = changeOwed > 0
            ? ` · 💸 ${escapeHtml(t('prize.previewChange', { amount: i18n.money(changeOwed) }))}`
            : '';

        createForm.preview.innerHTML = `
            <p class="prize-preview__line mb-1">${totalLine}</p>
            <p class="prize-preview__totals mb-2">
                🏆 ${escapeHtml(t('prize.pool'))} <strong>${money(projection.pool)}</strong> ·
                🧾 ${escapeHtml(t('prize.admin'))} <strong>${money(projection.admin)}</strong>
            </p>
            ${placesListHtml(projection.places, mode.teamSize)}
            <p class="small text-body-secondary mt-2 mb-0">${escapeHtml(
                t('prize.previewPaid', { count: paidPlayers, amount: i18n.money(collected) })
            )}${changeNote}</p>`;
    }

    /** Muestra u oculta los ajustes al pulsar el interruptor. */
    function syncCreateForm() {
        byId('t-prize-settings').hidden = !isCreateEnabled();
        syncTeamRowPayments();
        renderCreatePreview();
    }

    /** (Re)monta los ajustes del formulario. `initial` permite conservar lo escrito. */
    function mountCreateSettings(initial) {
        const box = byId('t-prize-settings');
        createForm.host = document.createElement('div');
        createForm.preview = document.createElement('div');
        createForm.preview.className = 'prize-preview';
        createForm.preview.setAttribute('aria-live', 'polite');
        box.replaceChildren(createForm.host, createForm.preview);
        createForm.settings = mountSettings(
            createForm.host,
            initial,
            't-prize',
            () => {
                syncTeamRowPayments();
                renderCreatePreview();
            },
            VP.activeModality.get().teamSize
        );
    }

    /** Deja la sección como nueva (se llama al abrir el formulario). */
    function resetCreateForm() {
        byId('t-prize-enabled').checked = false;
        mountCreateSettings(PRIZE_DEFAULTS);
        syncCreateForm();
    }

    /**
     * Lee la sección de premios del formulario.
     * @returns {{enabled:false} | {enabled:true, settings:Object} | {error:string}}
     */
    function readCreateForm() {
        if (!isCreateEnabled()) return { enabled: false };
        const settings = createForm.settings.read();
        const validation = prize.validateSettings(settings);
        return validation.ok ? { enabled: true, settings } : { error: settingsError(validation) };
    }

    // =====================================================================
    // 2. PESTAÑA «PREMIOS» DEL DETALLE
    // =====================================================================

    const MAX_UNDO = 30;
    const panelState = {
        tournamentId: null,
        editing: false,
        filter: 'all',
        batchMode: false,
        selected: new Set(),
        undoStack: [],
        editor: null,
        onChange: null,
        host: null
    };

    /** Prefijo de `id` del contenedor actual: evita ids repetidos entre la pestaña y el diálogo. */
    const idPrefix = () => panelState.host.id;

    const getTournament = () => storage.getTournament(panelState.tournamentId);

    /** Guarda un cambio en el torneo, repinta la pestaña y avisa a la vista de torneos. */
    function update(mutator, { recordUndo = false } = {}) {
        if (recordUndo) {
            const before = getTournament();
            if (before?.prize) {
                panelState.undoStack.push(prize.snapshotPayments(before));
                if (panelState.undoStack.length > MAX_UNDO) panelState.undoStack.shift();
            }
        }
        storage.updateTournament(panelState.tournamentId, mutator);
        renderPanel();
        panelState.onChange?.();
    }

    function kpiHtml(label, value, sub, modifier = '') {
        return `
            <div class="col-4">
                <div class="prize-kpi ${modifier}">
                    <span class="prize-kpi__label">${escapeHtml(label)}</span>
                    <strong class="prize-kpi__value">${value}</strong>
                    ${sub ? `<span class="prize-kpi__sub">${escapeHtml(sub)}</span>` : ''}
                </div>
            </div>`;
    }

    /** Fila de un premio: puesto, dupla(s) y monto. */
    function awardHtml(award) {
        const places = award.shared
            ? t('prize.sharedPlaces', { from: i18n.ordinal(award.rank), to: i18n.ordinal(award.rankTo) })
            : i18n.ordinal(award.rank);

        let teams;
        if (!award.teams.length) {
            teams = `<span class="prize-award__pending">${escapeHtml(t('prize.toBeDecided'))}</span>`;
        } else {
            const names = award.teams.map((name) => `${pickTeamEmoji(name)} ${escapeHtml(name)}`).join(' · ');
            const missing = award.slots - award.teams.length;
            teams = names;
            if (!award.decided && award.slots === 1) teams += ` <span class="badge text-bg-light">${escapeHtml(t('prize.provisional'))}</span>`;
            if (missing > 0) teams += ` <span class="prize-award__pending">· ${escapeHtml(t('prize.missingTeams', { count: missing }))}</span>`;
        }

        const detail = award.shared
            ? t('prize.perTeamAndPlayer', { team: i18n.money(award.perTeam), player: i18n.money(award.perPlayer) })
            : t('prize.eachPlayer', { amount: i18n.money(award.perPlayer) });

        return `
            <li class="prize-award ${award.decided && award.teams.length ? 'prize-award--decided' : ''}">
                <span class="prize-award__medal" aria-hidden="true">${medal(award.rank)}</span>
                <div class="prize-award__info">
                    <span class="prize-award__place">${escapeHtml(places)} · ${percent(award.percent)} %</span>
                    <span class="prize-award__teams">${teams}</span>
                </div>
                <div class="prize-award__money">
                    <strong>${money(award.amount)}</strong>
                    <small>${escapeHtml(detail)}</small>
                </div>
            </li>`;
    }

    /** Fila de pagos de un equipo: pago rápido, tarifa club (si existe), monto y vuelto. */
    function paymentHtml(entry, index, summary, keys) {
        const prefix = idPrefix();
        let status;
        if (entry.owed === 0 && entry.change === 0) {
            status = { modifier: 'paid', text: t('prize.statusPaid') };
        } else if (entry.owed === 0 && entry.change > 0) {
            status = { modifier: 'change', text: t('prize.statusChange', { amount: i18n.money(entry.change) }) };
        } else if (entry.owed > 0 && entry.change > 0) {
            status = {
                modifier: 'partial',
                text: t('prize.statusOwesAndChange', { owes: i18n.money(entry.owed), change: i18n.money(entry.change) })
            };
        } else if (entry.paidCount > 0 || entry.hasPartial) {
            status = { modifier: 'partial', text: t('prize.statusOwes', { amount: i18n.money(entry.owed) }) };
        } else {
            status = { modifier: 'unpaid', text: t('prize.statusOwes', { amount: i18n.money(entry.owed) }) };
        }

        const player = (key, fallback) => {
            const p = entry.players[key];
            const id = `${prefix}-pay-${index}-${key}`;
            const name = p.name || fallback;

            let state = 'unpaid';
            let balanceText = t('prize.statusOwes', { amount: i18n.money(p.owed) });
            if (p.change > 0) {
                state = 'change';
                balanceText = t('prize.playerChange', { amount: i18n.money(p.change) });
            } else if (p.paid) {
                state = 'paid';
                balanceText = p.fee === 0 ? t('prize.playerFree') : t('prize.playerPaid');
            } else if (p.partial) {
                state = 'partial';
                balanceText = t('prize.playerPartial', { amount: i18n.money(p.owed) });
            }

            const clubButton = summary.hasClubFee
                ? `
                <button type="button" class="btn btn-sm ${p.club ? 'btn-primary' : 'btn-outline-secondary'} payment-player__club"
                    id="${id}-club" data-club-toggle="${key}" data-entry="${index}" aria-pressed="${p.club ? 'true' : 'false'}"
                    title="${escapeHtml(t('prize.toggleClubTitle', { name }))}">
                    ${escapeHtml(p.club ? t('prize.rateClub', { amount: i18n.money(p.fee) }) : t('prize.rateGeneral', { amount: i18n.money(p.fee) }))}
                </button>`
                : '';

            const settleButton = p.change > 0
                ? `
                <button type="button" class="btn btn-sm btn-outline-primary payment-player__settle"
                    data-settle-change="${key}" data-entry="${index}"
                    title="${escapeHtml(t('prize.returnChangeTitle', { name, amount: i18n.money(p.change) }))}">
                    ${escapeHtml(t('prize.returnChange'))}
                </button>`
                : '';

            const hasRecordedPayment = p.given > 0 || (p.paid && p.fee > 0);
            const isTransfer = p.method === prize.PAYMENT_METHOD.TRANSFER;
            const methodButton = `
                <button type="button" class="btn btn-sm ${isTransfer ? 'btn-outline-primary' : 'btn-outline-secondary'} payment-player__method"
                    id="${id}-method" data-method-toggle="${key}" data-entry="${index}"
                    title="${escapeHtml(t('prize.toggleMethodTitle'))}">
                    ${escapeHtml(isTransfer ? t('prize.methodTransfer') : t('prize.methodCash'))}
                </button>`;

            const clearButton = hasRecordedPayment
                ? `
                <button type="button" class="btn btn-sm btn-outline-danger payment-player__clear"
                    data-clear-payment="${key}" data-entry="${index}"
                    title="${escapeHtml(t('prize.clearPlayerTitle', { name }))}"
                    aria-label="${escapeHtml(t('prize.clearPlayerTitle', { name }))}">✕</button>`
                : '';

            const batchKey = `${index}:${key}`;
            const batchCheck = panelState.batchMode && hasRecordedPayment
                ? `
                <input type="checkbox" class="form-check-input payment-player__batch-check"
                    data-batch-select="${batchKey}" ${panelState.selected.has(batchKey) ? 'checked' : ''}
                    aria-label="${escapeHtml(t('prize.selectPlayerClear', { name }))}">`
                : '';

            return `
                <div class="payment-player payment-player--${state}">
                    <div class="payment-player__top">
                        ${batchCheck}
                        <input type="checkbox" class="btn-check" id="${id}" data-pay="${key}" data-entry="${index}" autocomplete="off"
                            ${p.paid ? 'checked' : ''} ${p.fee === 0 && p.change === 0 ? 'disabled' : ''}>
                        <label class="btn btn-sm btn-outline-success payment-row__player" for="${id}"
                            title="${escapeHtml(t('prize.markPaid', { name, amount: i18n.money(p.fee) }))}">
                            <span class="payment-row__check" aria-hidden="true">${p.paid ? '✓' : '○'}</span>
                            <span class="text-truncate">${escapeHtml(name)}</span>
                        </label>
                        ${clubButton}
                        ${clearButton}
                    </div>
                    <div class="payment-player__bottom">
                        <div class="input-group input-group-sm payment-player__input">
                            <span class="input-group-text">$</span>
                            <input class="form-control" type="number" id="${id}-amount" min="0" step="1" inputmode="numeric"
                                data-pay-amount="${key}" data-entry="${index}"
                                value="${p.given > 0 ? p.given : ''}"
                                placeholder="${p.fee}"
                                aria-label="${escapeHtml(t('prize.amountLabel', { name }))}">
                            <button type="button" class="btn btn-outline-primary" data-apply-amount="${key}" data-entry="${index}"
                                title="${escapeHtml(t('prize.applyAmount'))}" aria-label="${escapeHtml(t('prize.applyAmount'))}">✓</button>
                        </div>
                        ${methodButton}
                        <span class="payment-player__balance payment-player__balance--${state}">${escapeHtml(balanceText)}</span>
                        ${settleButton}
                    </div>
                </div>`;
        };

        return `
            <li class="payment-row payment-row--${status.modifier}">
                <span class="payment-row__number" aria-hidden="true">${index + 1}</span>
                <span class="payment-row__team text-truncate">${escapeHtml(entry.name)}</span>
                <span class="badge payment-row__status">${escapeHtml(status.text)}</span>
                <div class="payment-row__players vstack gap-2">
                    ${keys.map((key) => player(key, t('config.playerLabel', { number: Number(key.slice(1)) }))).join('')}
                </div>
            </li>`;
    }

    /** Pestaña con los premios activos. */
    function summaryHtml(tour, summary) {
        const pendingTeamsCount = summary.teams - summary.paidTeams;
        const entries = summary.entries
            .map((entry, index) => ({ entry, index }))
            .filter(({ entry }) => {
                if (panelState.filter === 'pending') return entry.owed > 0;
                if (panelState.filter === 'change') return entry.change > 0;
                return true;
            });

        const emptyMsg = panelState.filter === 'change' ? t('prize.noChangeOwed') : t('prize.allPaid');
        const payments = entries.length
            ? entries.map(({ entry, index }) => paymentHtml(entry, index, summary, prize.playerKeysOf(tour))).join('')
            : `<li class="text-center text-body-secondary py-2">${escapeHtml(emptyMsg)}</li>`;

        const expectedSub = summary.hasClubFee
            ? t('prize.feeSummaryDual', { general: i18n.money(summary.feePerPlayer), club: i18n.money(summary.clubFeePerPlayer) })
            : t('prize.feeSummary', { amount: i18n.money(summary.feePerPlayer) });

        const changeBanner = summary.changeOwed > 0
            ? `
            <div class="prize-change-banner" role="status">
                <div class="prize-change-banner__info">
                    <strong>💸 ${escapeHtml(t('prize.changeBannerTitle', { amount: i18n.money(summary.changeOwed) }))}</strong>
                    <span class="small">${escapeHtml(t('prize.changeBannerSub', { count: summary.playersWithChange }))}</span>
                </div>
                <button type="button" class="btn btn-sm btn-outline-primary flex-shrink-0"
                    data-prize-filter="${panelState.filter === 'change' ? 'all' : 'change'}">
                    ${escapeHtml(panelState.filter === 'change' ? t('prize.filterAll') : t('prize.viewChange'))}
                </button>
            </div>`
            : '';

        const hint = summary.hasClubFee
            ? t('prize.paymentsHintDual', { general: i18n.money(summary.feePerPlayer), club: i18n.money(summary.clubFeePerPlayer) })
            : t('prize.paymentsHint', { amount: i18n.money(summary.feePerPlayer) });

        const filterBtn = (key, label) => `
            <button type="button" class="btn ${panelState.filter === key ? 'btn-primary' : 'btn-outline-secondary'}"
                data-prize-filter="${key}" aria-pressed="${panelState.filter === key ? 'true' : 'false'}">
                ${escapeHtml(label)}
            </button>`;

        const projection = summary.pending > 0
            ? `<p class="small text-body-secondary mb-0">${escapeHtml(t('prize.ifAllPay', { amount: i18n.money(summary.projectedPool) }))}</p>`
            : '';
        const unassigned = summary.unassigned > 0
            ? `<p class="small text-warning-emphasis mb-0">⚠️ ${escapeHtml(t('prize.unassigned', { amount: i18n.money(summary.unassigned) }))}</p>`
            : '';

        const methodsBar = summary.totalGiven > 0
            ? `
            <div class="prize-methods">
                <span>${escapeHtml(t('prize.summaryCash', { amount: i18n.money(summary.collectedCash), count: summary.cashPlayers }))}</span>
                <span>${escapeHtml(t('prize.summaryTransfer', { amount: i18n.money(summary.collectedTransfer), count: summary.transferPlayers }))}</span>
            </div>`
            : '';

        const batchBar = panelState.batchMode
            ? `
            <div class="prize-batch-bar">
                <span class="small fw-semibold">${escapeHtml(t('prize.batchHint'))}</span>
                <div class="d-flex flex-wrap gap-2">
                    <button type="button" class="btn btn-danger btn-sm" data-prize-action="clear-selected"
                        ${panelState.selected.size === 0 ? 'disabled' : ''}>
                        ${escapeHtml(t('prize.clearSelected', { count: panelState.selected.size }))}
                    </button>
                    <button type="button" class="btn btn-outline-danger btn-sm" data-prize-action="clear-all"
                        ${summary.totalGiven === 0 && summary.paidPlayers === 0 ? 'disabled' : ''}>
                        ${escapeHtml(t('prize.clearAll'))}
                    </button>
                    <button type="button" class="btn btn-outline-secondary btn-sm" data-prize-action="toggle-batch">
                        ${escapeHtml(t('prize.batchDone'))}
                    </button>
                </div>
            </div>`
            : '';

        return `
            <div class="row g-2">
                ${kpiHtml(t('prize.collected'), money(summary.collected), t('prize.playersPaid', { paid: summary.paidPlayers, total: summary.totalPlayers }), 'prize-kpi--accent')}
                ${kpiHtml(t('prize.expected'), money(summary.expected), expectedSub)}
                ${kpiHtml(t('prize.pending'), money(summary.pending), t('prize.teamsPending', { count: pendingTeamsCount }), summary.pending > 0 ? 'prize-kpi--warning' : '')}
            </div>

            ${methodsBar}
            ${changeBanner}

            <div class="prize-pool">
                <span>🏆 ${escapeHtml(t('prize.poolWithPercent', { percent: percent(summary.poolPercent) }))} <strong>${money(summary.pool)}</strong></span>
                <span>🧾 ${escapeHtml(t('prize.adminWithPercent', { percent: percent(summary.adminPercent) }))} <strong>${money(summary.admin)}</strong></span>
            </div>
            ${projection}

            <section class="vstack gap-2" aria-labelledby="prize-awards-title">
                <h3 id="prize-awards-title" class="prize-panel__title">${escapeHtml(t('prize.awardsTitle'))}</h3>
                <ul class="list-unstyled vstack gap-2 mb-0">${summary.awards.map(awardHtml).join('')}</ul>
                ${unassigned}
            </section>

            <section class="vstack gap-2" aria-labelledby="prize-payments-title">
                <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
                    <h3 id="prize-payments-title" class="prize-panel__title mb-0">
                        ${escapeHtml(t('prize.paymentsTitle', { paid: summary.paidTeams, total: summary.teams }))}
                    </h3>
                    <div class="btn-group btn-group-sm" role="group" aria-label="${escapeHtml(t('prize.filterLabel'))}">
                        ${filterBtn('all', t('prize.filterAll'))}
                        ${filterBtn('pending', t('prize.filterPending', { count: pendingTeamsCount }))}
                        ${summary.teamsWithChange > 0 || panelState.filter === 'change'
                            ? filterBtn('change', t('prize.filterChange', { count: summary.teamsWithChange }))
                            : ''}
                    </div>
                </div>
                <div class="d-flex flex-wrap align-items-center gap-2">
                    <button type="button" class="btn btn-outline-secondary btn-sm" data-prize-action="undo-payment"
                        ${panelState.undoStack.length === 0 ? 'disabled' : ''}>
                        ${escapeHtml(t('prize.undoPayment'))}
                    </button>
                    <button type="button" class="btn btn-sm ${panelState.batchMode ? 'btn-primary' : 'btn-outline-secondary'}"
                        data-prize-action="toggle-batch" aria-pressed="${panelState.batchMode ? 'true' : 'false'}">
                        ${escapeHtml(t('prize.batchClear'))}
                    </button>
                </div>
                ${batchBar}
                <p class="small text-body-secondary mb-0">${escapeHtml(hint)}</p>
                <ul class="list-unstyled vstack gap-2 mb-0">${payments}</ul>
            </section>

            <div class="d-flex flex-wrap gap-2">
                <button type="button" class="btn btn-primary btn-sm flex-fill" data-prize-action="copy">${escapeHtml(t('prize.copy'))}</button>
                <button type="button" class="btn btn-outline-primary btn-sm flex-fill" data-prize-action="edit">${escapeHtml(t('prize.edit'))}</button>
                <button type="button" class="btn btn-outline-danger btn-sm flex-fill" data-prize-action="disable">${escapeHtml(t('prize.disable'))}</button>
            </div>`;
    }

    /** Pintado de la pestaña según el estado (sin premios · editando · resumen). */
    function renderPanel() {
        const panel = panelState.host;
        const tour = getTournament();
        if (!tour) return;

        if (panelState.editing) {
            // Conserva lo escrito si se repinta (p. ej. al cambiar de idioma)
            const draft = panelState.editor?.read();
            const current = tour.prize?.distribution ? tour.prize : PRIZE_DEFAULTS;
            panel.innerHTML = `
                <h3 class="prize-panel__title">${escapeHtml(t(prize.isEnabled(tour) ? 'prize.editTitle' : 'prize.enableTitle'))}</h3>
                <div data-prize-editor></div>
                <div class="prize-preview" data-prize-edit-preview aria-live="polite"></div>
                <div class="d-flex gap-2">
                    <button type="button" class="btn btn-outline-primary flex-fill" data-prize-action="cancel">${escapeHtml(t('common.cancel'))}</button>
                    <button type="button" class="btn btn-primary flex-fill" data-prize-action="save">${escapeHtml(t('common.save'))}</button>
                </div>`;
            const preview = qs('[data-prize-edit-preview]', panel);
            const renderPreview = (settings) => {
                if (!prize.validateSettings(settings).ok) {
                    preview.innerHTML = `<p class="small text-body-secondary mb-0">${escapeHtml(t('prize.previewInvalid'))}</p>`;
                    return;
                }
                // Mismo torneo con los ajustes nuevos: así se ve el efecto sobre lo ya pagado
                const trial = { ...tour, prize: { ...(tour.prize || {}), ...settings, enabled: true, entries: tour.prize?.entries || [] } };
                if (!tour.prize?.entries) prize.syncEntries(trial);
                const s = prize.summarize(trial);
                preview.innerHTML = `
                    <p class="prize-preview__line mb-2">${escapeHtml(t('prize.previewCollected', { amount: i18n.money(s.collected) }))}
                        🏆 <strong>${money(s.pool)}</strong> · 🧾 <strong>${money(s.admin)}</strong></p>
                    ${placesListHtml(prize.splitExact(s.pool, settings.distribution), s.teamSize)}`;
            };
            panelState.editor = mountSettings(qs('[data-prize-editor]', panel), draft || current, `${idPrefix()}-edit`, renderPreview, VP.modality.teamSize(tour));
            renderPreview(panelState.editor.read());
            return;
        }
        panelState.editor = null;

        if (!prize.isEnabled(tour)) {
            panel.innerHTML = `
                <div class="text-center text-body-secondary py-3 vstack gap-3 align-items-center">
                    <div class="fs-1" aria-hidden="true">💰</div>
                    <p class="mb-0">${escapeHtml(t('prize.emptyState'))}</p>
                    <button type="button" class="btn btn-primary" data-prize-action="enable">${escapeHtml(t('prize.enable'))}</button>
                </div>`;
            return;
        }

        // Si cambió alguna dupla (nombre o jugadores), se alinea la lista de pagos
        if (prize.syncEntries(structuredClone(tour))) {
            storage.updateTournament(tour.id, (tr) => prize.syncEntries(tr));
            panelState.onChange?.();
        }
        const fresh = getTournament();
        panel.innerHTML = summaryHtml(fresh, prize.summarize(fresh));
    }

    /**
     * Pinta la pestaña «Premios» de un torneo.
     * @param {string} tournamentId
     * @param {Object} [options]
     * @param {() => void} [options.onChange] Se llama tras guardar (para repintar el listado).
     * @param {HTMLElement} [options.host] Dónde pintar; por defecto la pestaña del detalle.
     */
    function render(tournamentId, { onChange, host = byId('panel-prizes') } = {}) {
        if (panelState.tournamentId !== tournamentId || panelState.host !== host) {
            panelState.editing = false;
            panelState.filter = 'all';
            panelState.batchMode = false;
            panelState.selected = new Set();
            panelState.undoStack = [];
            panelState.editor = null;
        }
        // Vaciar el otro contenedor: así nunca hay dos copias del panel en la página
        if (panelState.host && panelState.host !== host) panelState.host.replaceChildren();
        panelState.tournamentId = tournamentId;
        panelState.host = host;
        panelState.onChange = onChange || null;
        renderPanel();
    }

    /** Texto para pegar en WhatsApp con la bolsa, medios de pago, reparto, pendientes y vueltos. */
    function buildSummaryText(tour, summary) {
        const lines = [
            `🏆 ${tour.name} · ${t('prize.sectionTitle').replace(/^💰\s*/, '')}`,
            t('prize.textCollected', { collected: i18n.money(summary.collected), expected: i18n.money(summary.expected), paid: summary.paidPlayers, total: summary.totalPlayers }),
            ...(summary.totalGiven > 0
                ? [
                    `${t('prize.summaryCash', { amount: i18n.money(summary.collectedCash), count: summary.cashPlayers })} · ${t('prize.summaryTransfer', { amount: i18n.money(summary.collectedTransfer), count: summary.transferPlayers })}`
                ]
                : []),
            t('prize.textPool', { percent: percent(summary.poolPercent), amount: i18n.money(summary.pool) }),
            ''
        ];
        summary.awards.forEach((award) => {
            const places = award.shared
                ? t('prize.sharedPlaces', { from: i18n.ordinal(award.rank), to: i18n.ordinal(award.rankTo) })
                : i18n.ordinal(award.rank);
            const teams = award.teams.length ? award.teams.join(' / ') : t('prize.toBeDecided');
            lines.push(`${medal(award.rank)} ${places} (${percent(award.percent)} %): ${i18n.money(award.amount)} — ${teams}`);
        });
        const keys = prize.playerKeysOf(tour);
        const labelOf = (entry, k) => entry[k] || t('config.playerLabel', { number: Number(k.slice(1)) });

        const pending = summary.entries.filter((e) => e.owed > 0);
        if (pending.length) {
            lines.push('', t('prize.textPending'));
            pending.forEach((e) => {
                const who = keys
                    .filter((k) => e.players[k].owed > 0)
                    .map((k) => `${labelOf(e, k)} (${i18n.money(e.players[k].owed)})`);
                lines.push(`• ${e.name}: ${who.join(', ')}`);
            });
        }
        const withChange = summary.entries.filter((e) => e.change > 0);
        if (withChange.length) {
            lines.push('', t('prize.textChange', { amount: i18n.money(summary.changeOwed) }));
            withChange.forEach((e) => {
                const who = keys
                    .filter((k) => e.players[k].change > 0)
                    .map((k) => `${labelOf(e, k)} (${i18n.money(e.players[k].change)})`);
                lines.push(`• ${e.name}: ${who.join(', ')}`);
            });
        }
        return lines.join('\n');
    }

    /** Copia al portapapeles, con respaldo para navegadores sin Clipboard API. */
    async function copyText(text) {
        try {
            await navigator.clipboard.writeText(text);
            return true;
        } catch {
            const area = document.createElement('textarea');
            area.value = text;
            area.setAttribute('readonly', '');
            area.className = 'visually-hidden';
            document.body.appendChild(area);
            area.select();
            const ok = document.execCommand('copy');
            area.remove();
            return ok;
        }
    }

    async function handlePanelAction(action) {
        const tour = getTournament();
        if (!tour) return;

        if (action === 'enable' || action === 'edit') {
            panelState.editing = true;
            panelState.editor = null;
            renderPanel();
            return;
        }
        if (action === 'cancel') {
            panelState.editing = false;
            renderPanel();
            return;
        }
        if (action === 'save') {
            const validation = panelState.editor.validate();
            if (!validation.ok) {
                toast(settingsError(validation), { type: 'error' });
                return;
            }
            const settings = panelState.editor.read();
            const wasEnabled = prize.isEnabled(tour);
            panelState.editing = false;
            update((tr) => prize.enablePrize(tr, settings));
            toast(t(wasEnabled ? 'prize.toastUpdated' : 'prize.toastEnabled'), { type: 'success' });
            return;
        }
        if (action === 'disable') {
            const accepted = await confirm({
                title: t('prize.disableTitle'),
                message: t('prize.disableMessage'),
                confirmLabel: t('prize.disable'),
                danger: true
            });
            if (!accepted) return;
            update((tr) => prize.disablePrize(tr));
            toast(t('prize.toastDisabled'), { type: 'info' });
            return;
        }
        if (action === 'undo-payment') {
            const snapshot = panelState.undoStack.pop();
            if (!snapshot) return;
            panelState.selected.clear();
            update((tr) => prize.restorePayments(tr, snapshot));
            toast(t('prize.toastUndone'), { type: 'info' });
            return;
        }
        if (action === 'toggle-batch') {
            panelState.batchMode = !panelState.batchMode;
            panelState.selected.clear();
            renderPanel();
            return;
        }
        if (action === 'clear-selected') {
            if (!panelState.selected.size) return;
            const targets = [...panelState.selected]
                .map((token) => {
                    const [idx, playerKey] = token.split(':');
                    const entry = tour.prize?.entries?.[Number(idx)];
                    return entry ? { teamName: entry.name, playerKey } : null;
                })
                .filter(Boolean);
            panelState.selected.clear();
            panelState.batchMode = false;
            update((tr) => prize.clearPayments(tr, targets), { recordUndo: true });
            toast(t('prize.toastClearedMany', { count: targets.length }), { type: 'info' });
            return;
        }
        if (action === 'clear-all') {
            const accepted = await confirm({
                title: t('prize.clearAllTitle'),
                message: t('prize.clearAllMessage'),
                confirmLabel: t('prize.clearAll'),
                danger: true
            });
            if (!accepted) return;
            panelState.selected.clear();
            panelState.batchMode = false;
            update((tr) => prize.clearPayments(tr, null), { recordUndo: true });
            toast(t('prize.toastClearedAll'), { type: 'info' });
            return;
        }
        if (action === 'copy') {
            const ok = await copyText(buildSummaryText(tour, prize.summarize(tour)));
            toast(t(ok ? 'prize.toastCopied' : 'prize.toastCopyFailed'), { type: ok ? 'success' : 'error' });
        }
    }

    // =====================================================================
    // INICIALIZACIÓN
    // =====================================================================

    function init() {
        // Formulario de creación
        byId('t-prize-enabled').addEventListener('change', syncCreateForm);
        const teamRows = byId('t-dynamic-teams');
        teamRows.addEventListener('input', (event) => {
            if (event.target.dataset.amount) syncCreatePaymentControl(event.target);
            renderCreatePreview();
        });
        teamRows.addEventListener('change', (event) => {
            if (event.target.dataset.paid || event.target.dataset.club || event.target.dataset.amount) {
                syncCreatePaymentControl(event.target);
            }
            renderCreatePreview();
        });
        delegate(teamRows, 'click', '[data-paid-method]', (_event, button) => {
            const next = button.dataset.method === 'transfer' ? 'cash' : 'transfer';
            button.dataset.method = next;
            button.textContent = next === 'transfer' ? '📲' : '💵';
            button.classList.toggle('btn-outline-primary', next === 'transfer');
            button.classList.toggle('btn-outline-secondary', next !== 'transfer');
        });

        // Pestaña del detalle y diálogo de premios (delegación: el contenido se repinta entero)
        [byId('panel-prizes'), byId('modal-prizes-panel')].forEach(bindHost);

        // Cambio de idioma: los textos generados con JS se vuelven a pintar
        i18n.onChange(() => {
            if (createForm.settings) {
                mountCreateSettings(createForm.settings.read());
                syncCreateForm();
            }
            if (byId('modal-prizes').open) renderPanel();
        });
    }

    /** Conecta los eventos de un contenedor del panel. */
    function bindHost(panel) {
        panel.addEventListener('change', (event) => {
            const input = event.target;
            if (input.dataset.batchSelect) {
                if (input.checked) panelState.selected.add(input.dataset.batchSelect);
                else panelState.selected.delete(input.dataset.batchSelect);
                renderPanel();
            } else if (input.dataset.pay) {
                const index = Number(input.dataset.entry);
                update((tr) => prize.setPayment(tr, tr.prize.entries[index].name, input.dataset.pay, input.checked), { recordUndo: true });
                // Repintar pierde el foco: se devuelve a la misma casilla para poder seguir con el teclado
                byId(input.id)?.focus();
            } else if (input.dataset.payAmount) {
                const index = Number(input.dataset.entry);
                update((tr) => prize.setPaymentAmount(tr, tr.prize.entries[index].name, input.dataset.payAmount, input.value), { recordUndo: true });
            }
        });
        panel.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' && event.target.dataset.payAmount) {
                event.preventDefault();
                event.target.blur();
            }
        });
        delegate(panel, 'click', 'button[data-prize-action]', (_event, button) => handlePanelAction(button.dataset.prizeAction));
        delegate(panel, 'click', 'button[data-apply-amount]', (_event, button) => {
            const index = Number(button.dataset.entry);
            const key = button.dataset.applyAmount;
            const input = qs(`[data-pay-amount="${key}"][data-entry="${index}"]`, panel);
            if (!input) return;
            update((tr) => prize.setPaymentAmount(tr, tr.prize.entries[index].name, key, input.value), { recordUndo: true });
            toast(t('prize.toastAmountSaved'), { type: 'success' });
        });
        delegate(panel, 'click', 'button[data-clear-payment]', (_event, button) => {
            const index = Number(button.dataset.entry);
            const key = button.dataset.clearPayment;
            const tour = getTournament();
            const entry = tour?.prize?.entries?.[index];
            if (!entry) return;
            const name = entry[key] || t('config.playerLabel', { number: Number(key.slice(1)) });
            update((tr) => prize.clearPayment(tr, tr.prize.entries[index].name, key), { recordUndo: true });
            toast(t('prize.toastPaymentCleared', { name }), { type: 'info' });
        });
        delegate(panel, 'click', 'button[data-method-toggle]', (_event, button) => {
            const index = Number(button.dataset.entry);
            const key = button.dataset.methodToggle;
            const id = button.id;
            update((tr) => {
                const entry = tr.prize.entries[index];
                const next = entry.methods?.[key] === prize.PAYMENT_METHOD.TRANSFER
                    ? prize.PAYMENT_METHOD.CASH
                    : prize.PAYMENT_METHOD.TRANSFER;
                prize.setPaymentMethod(tr, entry.name, key, next);
            }, { recordUndo: true });
            byId(id)?.focus();
        });
        delegate(panel, 'click', 'button[data-prize-filter]', (_event, button) => {
            panelState.filter = button.dataset.prizeFilter;
            renderPanel();
            if (button.closest('.prize-change-banner')) {
                qs('#prize-payments-title', panel)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
        });
        delegate(panel, 'click', 'button[data-club-toggle]', (_event, button) => {
            const index = Number(button.dataset.entry);
            const key = button.dataset.clubToggle;
            const id = button.id;
            update((tr) => {
                const entry = tr.prize.entries[index];
                prize.setClubMember(tr, entry.name, key, !entry.club?.[key]);
            }, { recordUndo: true });
            byId(id)?.focus();
        });
        delegate(panel, 'click', 'button[data-settle-change]', (_event, button) => {
            const index = Number(button.dataset.entry);
            const key = button.dataset.settleChange;
            const tour = getTournament();
            const entry = tour?.prize?.entries?.[index];
            if (!entry) return;
            const name = entry[key] || t('config.playerLabel', { number: Number(key.slice(1)) });
            update((tr) => prize.settleChange(tr, tr.prize.entries[index].name, key), { recordUndo: true });
            toast(t('prize.toastChangeReturned', { name }), { type: 'success' });
        });
    }

    VP.views = VP.views || {};
    VP.views.prizePanel = Object.freeze({
        init,
        render,
        resetCreateForm,
        readCreateForm,
        syncTeamRowPayments,
        renderCreatePreview
    });
})(window);

/**
 * @file stats-patterns.js
 * @description Tarjeta «🧩 Jugadas tipo» de Stats: cómo gana sus puntos cada equipo y cómo los
 * falla, agrupando sus jugadas por gesto y zona de caída (core/rally-patterns.js), con la jugada
 * promedio de cada patrón animada en el reproductor compartido (ui/play-player.js).
 *
 * La tarjeta sale de la plantilla #tpl-patterns y se monta dos veces:
 *  - Modo partido (#patterns-match): los dos equipos del partido, respetando los filtros de Stats.
 *  - Modo torneo (#patterns-tournament): cada equipo en todos sus partidos del torneo, girados
 *    como si atacara desde arriba (para estudiar a un rival antes de enfrentarlo).
 *
 * stats-view.js le pasa los datos en cada repintado (`update`); sólo se reconstruye la jugada
 * promedio cuando cambia.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qs, qsa, delegate } = VP.dom;
    const { escapeHtml } = VP.utils;
    const { t } = VP.i18n;
    const rallyPatterns = VP.rallyPatterns;
    const rallyReplay = VP.rallyReplay;
    const { drawCourtFor } = VP.courtSvg;
    const { SKILLS } = VP.constants;

    const geometry = VP.board.getGeometry(rallyReplay.MODALITY);
    const skillEmoji = (key) => SKILLS.find((skill) => skill.key === key)?.emoji || '';

    /** Zona de caída en el idioma activo: «fondo izquierda», «fuera», «no pasa la red». */
    function zoneLabel(zone) {
        if (zone === 'fuera') return t('patterns.out');
        if (zone === 'enSuCampo') return t('patterns.own');
        const [row, col] = zone.split('-');
        return t('patterns.zoneCell', { row: t(`patterns.rows.${row}`), col: t(`patterns.cols.${col}`) });
    }

    /** «🏐 Ataque → fondo izquierda · desde la derecha». */
    function patternLabel(pattern) {
        const base = t('patterns.item', { emoji: skillEmoji(pattern.skill), skill: VP.i18n.skill(pattern.skill), zone: zoneLabel(pattern.zone) });
        return pattern.side ? `${base} · ${t(`patterns.side.${pattern.side}`)}` : base;
    }

    /**
     * Monta una tarjeta de jugadas tipo.
     * @param {{host: HTMLElement, prefix: string, hintKey: string}} options
     */
    function create({ host, prefix, hintKey }) {
        const fragment = byId('tpl-patterns').content.cloneNode(true);
        qsa('[id], [for], [name]', fragment).forEach((node) => {
            ['id', 'for', 'name'].forEach((attr) => {
                const value = node.getAttribute(attr);
                if (value) node.setAttribute(attr, value.replace('__', prefix));
            });
        });
        VP.language.translate(fragment);
        host.append(fragment);

        const el = {
            hint: qs('[data-pattern="hint"]', host),
            team: qs('[data-pattern="team"]', host),
            kinds: qsa('[data-pattern="kind"]', host),
            empty: qs('[data-pattern="empty"]', host),
            list: qs('[data-pattern="list"]', host),
            note: qs('[data-pattern="note"]', host),
            view: qs('[data-pattern="view"]', host),
            surface: qs('[data-pattern="surface"]', host)
        };

        const state = {
            /** Equipos: { id, label, points, names: {A1: 'Ana'…}, labels: {A1: 'A'…} }. */
            teams: [],
            teamId: null,
            kind: 'won',
            message: null,
            patterns: [],
            selected: null,
            /** Clave de la jugada en pantalla (para no rehacerla si no cambió). */
            playKey: null
        };

        drawCourtFor(el.surface, geometry);
        el.surface.style.setProperty('--board-ratio', String(geometry.width / geometry.height));

        const currentTeam = () => state.teams.find((team) => team.id === state.teamId) || null;
        const nameOf = (id) => currentTeam()?.names?.[id] || id || '';

        const player = VP.playPlayer.create({
            controls: qs('[data-pattern="player"]', host),
            prefix,
            describe: (play, index) => VP.views.statsReplay.describeStep(play, index, nameOf),
            labelOf: (id) => currentTeam()?.labels?.[id] || id,
            titleOf: (item) => `${nameOf(item.id)} · ${t(`plays.roles.${item.role}`)}`,
            reveal: false
        });
        player.attach(el.surface, geometry);

        function renderTeams() {
            el.team.replaceChildren(
                ...state.teams.map((team) => {
                    const option = document.createElement('option');
                    option.value = team.id;
                    option.textContent = team.label;
                    option.selected = team.id === state.teamId;
                    return option;
                })
            );
            el.team.disabled = state.teams.length < 2;
        }

        /** Muestra la jugada promedio del patrón elegido (sólo la rehace si cambió). */
        function showSelected({ autoplay = false } = {}) {
            const pattern = state.patterns.find((item) => item.key === state.selected);
            el.view.hidden = !pattern;
            if (!pattern) {
                player.setPlay(null);
                state.playKey = null;
                return;
            }
            const { point, server } = rallyPatterns.representative(pattern);
            const key = JSON.stringify([state.teamId, point, server]);
            if (key === state.playKey && !autoplay) return;
            state.playKey = key;
            player.setPlay(rallyReplay.buildRally(point, { server }), { autoplay });
        }

        function renderList() {
            const team = currentTeam();
            const { patterns, total, hidden } = rallyPatterns.computePatterns(team?.points || [], { kind: state.kind });
            state.patterns = patterns;
            if (!patterns.some((item) => item.key === state.selected)) state.selected = patterns[0]?.key || null;

            let empty = state.message;
            if (!empty && !team?.points.length) empty = t('patterns.empty');
            else if (!empty && !patterns.length) empty = t(total ? 'patterns.none' : 'patterns.noneKind', { min: rallyPatterns.MIN_SAMPLE });
            el.empty.hidden = !empty;
            el.empty.textContent = empty || '';
            el.note.hidden = Boolean(empty) || !hidden;
            el.note.textContent = hidden ? t('patterns.hidden', { count: hidden, min: rallyPatterns.MIN_SAMPLE }) : '';

            el.list.innerHTML = empty
                ? ''
                : patterns
                      .map((pattern, i) => {
                          const label = patternLabel(pattern);
                          const share = VP.i18n.number(pattern.share, { style: 'percent', maximumFractionDigits: 0 });
                          const who = pattern.players.map((p) => t('patterns.playerCount', { name: nameOf(p.id) || p.name, count: p.count })).join(' · ');
                          const active = pattern.key === state.selected;
                          return `
                            <button type="button" class="patterns__item${active ? ' patterns__item--active' : ''}" role="listitem" data-pattern-key="${escapeHtml(pattern.key)}"
                                aria-pressed="${active}" aria-label="${escapeHtml(t('patterns.select', { label }))}">
                                <span class="patterns__rank" aria-hidden="true">${i + 1}</span>
                                <span class="patterns__label">${escapeHtml(label)}</span>
                                <span class="patterns__meta">${escapeHtml(t('patterns.count', { count: pattern.count, share }))} · ${escapeHtml(who)}</span>
                                <span class="patterns__bar" aria-hidden="true"><span class="patterns__fill" style="width:${Math.round(pattern.share * 100)}%"></span></span>
                            </button>`;
                      })
                      .join('');
            showSelected();
        }

        function render() {
            el.hint.textContent = t(hintKey);
            el.kinds.forEach((input) => {
                input.checked = input.value === state.kind;
            });
            renderTeams();
            renderList();
        }

        el.team.addEventListener('change', () => {
            state.teamId = el.team.value;
            state.selected = null;
            renderList();
        });
        el.kinds.forEach((input) => {
            input.addEventListener('change', () => {
                state.kind = input.value;
                state.selected = null;
                renderList();
            });
        });
        delegate(el.list, 'click', '[data-pattern-key]', (_event, button) => {
            state.selected = button.dataset.patternKey;
            qsa('[data-pattern-key]', el.list).forEach((item) => {
                const active = item === button;
                item.classList.toggle('patterns__item--active', active);
                item.setAttribute('aria-pressed', String(active));
            });
            showSelected({ autoplay: true });
        });

        return Object.freeze({
            /**
             * Pone al día la tarjeta.
             * @param {{teams?: Array, message?: string|null}} data Equipos con sus jugadas, o un aviso
             *        en lugar de la lista (p. ej. modalidad sin jugadas tipo).
             */
            update({ teams = [], message = null } = {}) {
                state.teams = teams;
                state.message = message;
                if (!teams.some((team) => team.id === state.teamId)) state.teamId = teams[0]?.id ?? null;
                render();
            },
            pause: () => player.pause(),
            refresh() {
                render();
                player.refresh();
            }
        });
    }

    // ---------------------------------------------------------------------
    // Las dos tarjetas: partido y torneo
    // ---------------------------------------------------------------------

    let matchCard = null;
    let tournamentCard = null;

    /** Nombres e iniciales de un partido (las de Swipe: «Ana» → «A»). */
    const rosterOf = (config) => ({
        names: Object.fromEntries(VP.modality.rosterIds(config).map((id) => [id, config[`p${id}`] || id])),
        labels: VP.swipeScout.playerLabels(config)
    });

    /**
     * Modo partido: los dos equipos con las jugadas que dejan ver los filtros.
     * @param {{config:Object, visible:Array}|null} data
     */
    function updateMatch(data) {
        if (!matchCard) return;
        if (!data?.config) {
            matchCard.update({ teams: [], message: t('patterns.empty') });
            return;
        }
        const { config, visible } = data;
        if (VP.modality.idOf(config) !== rallyReplay.MODALITY) {
            matchCard.update({ teams: [], message: t('patterns.onlyBeach') });
            return;
        }
        const roster = rosterOf(config);
        const usable = visible.filter((point) => rallyReplay.isReplayable(point));
        matchCard.update({
            teams: ['A', 'B'].map((id) => ({ id, label: id === 'A' ? config.teamA : config.teamB, points: usable.filter((p) => p.equipo === id), ...roster }))
        });
    }

    /**
     * Modo torneo: cada equipo en todos sus partidos, girados al campo A. Sin partidos con
     * jugadas anotadas (o en Queen & King, que no tiene partidos) la tarjeta no se ve.
     * @param {Object|null} tournament
     */
    function updateTournament(tournament) {
        if (!tournamentCard) return;
        const card = byId('patterns-tournament-card');
        if (!tournament || tournament.kotc) {
            card.hidden = true;
            tournamentCard.pause();
            return;
        }
        card.hidden = false;
        if (VP.modality.idOf(tournament) !== rallyReplay.MODALITY) {
            tournamentCard.update({ teams: [], message: t('patterns.onlyBeach') });
            return;
        }
        const teams = rallyPatterns.collectTournament(tournament, VP.storage.getHistory()).map((team) => {
            // El nombre más habitual de cada jugador (A1, A2) en sus jugadas; el rival, genérico
            const names = {};
            ['A1', 'A2'].forEach((id) => {
                const list = team.points.filter((point) => point.jugadorId === id).map((point) => point.playerName);
                names[id] = list.sort((a, b) => list.filter((n) => n === b).length - list.filter((n) => n === a).length)[0] || id;
            });
            names.B1 = t('patterns.rival', { number: 1 });
            names.B2 = t('patterns.rival', { number: 2 });
            // Iniciales sólo del equipo (el rival lleva su id): así «Bea» no choca con la B del rival
            const labels = VP.swipeScout.playerLabels({ pA1: names.A1, pA2: names.A2 }, ['A1', 'A2']);
            return { id: team.name, label: team.name, points: team.points, names, labels: { ...labels, B1: 'B1', B2: 'B2' } };
        });
        tournamentCard.update({ teams, message: teams.length ? null : t('patterns.emptyTournament') });
    }

    function init() {
        matchCard = create({ host: byId('patterns-match'), prefix: 'pattern', hintKey: 'patterns.hintMatch' });
        tournamentCard = create({ host: byId('patterns-tournament'), prefix: 'tpattern', hintKey: 'patterns.hintTournament' });
        VP.i18n.onChange(() => {
            matchCard.refresh();
            tournamentCard.refresh();
        });
    }

    VP.views = VP.views || {};
    VP.views.statsPatterns = Object.freeze({
        init,
        updateMatch,
        updateTournament,
        pause() {
            matchCard?.pause();
            tournamentCard?.pause();
        }
    });
})(window);

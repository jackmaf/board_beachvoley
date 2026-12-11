/**
 * @file roster.js
 * @description Botones de jugador y fila de recepción para cualquier modalidad (2 a 6
 * jugadores por equipo), compartidos por el Scout clásico y el Swipe.
 *
 *  - Jugadores: en 2×2 dos botones grandes por fila (como siempre); con más, tres por
 *    fila y más compactos (`player-btn--compact`), con el dorsal si lo hay.
 *  - Recepción: en 2×2 cada receptor con su 3·2·1·0 (un toque registra). Con más
 *    jugadores serían hasta 6 filas, así que primero se toca al receptor (chips) y
 *    debajo sale una sola fila 3·2·1·0 para él.
 *
 * Devuelve HTML (los textos del usuario van escapados); las vistas lo insertan y
 * escuchan los clics con `data-player` / `data-grade` / `data-receiver`.
 */
(function (root) {
    'use strict';

    const VP = root.VP;
    const { escapeHtml } = VP.utils;
    const { RECEPTION_GRADES } = VP.constants;
    const t = (key, params) => VP.i18n.t(key, params);

    /** Nombre de un jugador del partido (o su id si no tiene). */
    const nameOf = (config, id) => config[`p${id}`] || id;

    /** Dorsal de un jugador ('' si no tiene). */
    const jerseyOf = (config, id) => config[`n${id}`] || '';

    /** ¿Los botones van compactos? (más de 2 jugadores por equipo) */
    const isCompact = (config) => VP.modality.teamSize(config) > 2;

    /**
     * Botones de jugador de un equipo, cada uno en su columna de `.row`.
     * @param {Object} config Config del partido.
     * @param {'A'|'B'} team
     * @param {string} [extraClass] Clase extra del botón (p. ej. `swipe-sheet__player`).
     * @param {string} [avatarClass] Clase extra de la foto (p. ej. `swipe-sheet__avatar`).
     *        Las dos son para el tamaño normal: los botones compactos llevan las suyas.
     * @returns {string}
     */
    function playerButtons(config, team, extraClass = '', avatarClass = '') {
        const compact = isCompact(config);
        // 2 y 4 jugadores: dos por fila; 3, 5 y 6: tres por fila (sin botones sueltos en 4×4)
        const column = VP.modality.teamSize(config) % 2 === 0 && VP.modality.teamSize(config) <= 4 ? 'col-6' : 'col-4';
        const buttonClass = compact ? 'player-btn--compact' : extraClass;
        const imgClass = compact ? 'player-btn__avatar--sm' : avatarClass;
        return VP.modality
            .teamPlayerIds(team, config)
            .map((id) => {
                const name = nameOf(config, id);
                const jersey = jerseyOf(config, id);
                const label = jersey ? t('roster.playerWithJersey', { jersey, name }) : name;
                return `
                <div class="${column}">
                    <button type="button" class="player-btn player-btn--${team.toLowerCase()} ${buttonClass} w-100"
                        data-player="${id}" data-team="${team}" aria-label="${escapeHtml(label)}" title="${escapeHtml(label)}">
                        <img class="player-btn__avatar ${imgClass}" src="${escapeHtml(VP.photos.playerSrc(name))}" alt="">
                        ${jersey ? `<span class="player-btn__jersey">${escapeHtml(jersey)}</span>` : ''}
                        <span class="player-btn__name text-truncate mw-100">${escapeHtml(name)}</span>
                    </button>
                </div>`;
            })
            .join('');
    }

    /** Botones 3·2·1·0 de un receptor. */
    function gradeButtons(playerId, reception, small) {
        return RECEPTION_GRADES.map((g) => {
            const isActive = reception?.playerId === playerId && reception.grade === g.grade;
            return `<button type="button" class="reception__grade ${small ? 'reception__grade--sm' : ''} reception__grade--g${g.grade} ${isActive ? 'reception__grade--active' : ''}"
                data-player="${playerId}" data-grade="${g.grade}" aria-pressed="${isActive}"
                title="${escapeHtml(`${g.grade} · ${t(`reception.grade${g.grade}`)}: ${t(`reception.hint${g.grade}`)}`)}">${g.grade}</button>`;
        }).join('');
    }

    /**
     * Fila(s) de recepción del equipo que recibe.
     * @param {Object} options
     * @param {Object} options.config
     * @param {'A'|'B'} options.team Equipo que recibe.
     * @param {{playerId:string, grade:number}|null} options.reception Recepción elegida.
     * @param {string|null} [options.draft] Receptor tocado sin nota aún (3 o más jugadores).
     * @param {string} options.rowClass Clases de cada fila (cambian entre Scout y Swipe).
     * @param {boolean} [options.small] Botones pequeños (hoja de Swipe).
     * @returns {string}
     */
    function receptionRows({ config, team, reception, draft, rowClass, small = false }) {
        const ids = VP.modality.teamPlayerIds(team, config);
        const teamClass = `reception__row--${team.toLowerCase()}`;

        if (!isCompact(config)) {
            return ids
                .map((id) => {
                    const name = nameOf(config, id);
                    return `
                    <div class="${rowClass} reception__row ${teamClass}" role="group"
                        aria-label="${escapeHtml(t('scout.receptionQuality', { name }))}">
                        <span class="reception__player text-truncate">${escapeHtml(name)}</span>
                        <div class="d-flex gap-1">${gradeButtons(id, reception, small)}</div>
                    </div>`;
                })
                .join('');
        }

        // Con 3 o más: el receptor primero (el de la recepción elegida o el tocado) y su nota después
        const selected = draft || reception?.playerId || null;
        const chips = ids
            .map((id) => {
                const name = nameOf(config, id);
                const jersey = jerseyOf(config, id);
                const isActive = id === selected;
                return `<button type="button" class="btn btn-sm reception__receiver ${isActive ? 'reception__receiver--active' : ''}"
                    data-receiver="${id}" aria-pressed="${isActive}" title="${escapeHtml(name)}">${escapeHtml(jersey ? `${jersey} · ${name}` : name)}</button>`;
            })
            .join('');
        const grades = selected
            ? `<div class="${rowClass} reception__row ${teamClass}" role="group"
                    aria-label="${escapeHtml(t('scout.receptionQuality', { name: nameOf(config, selected) }))}">
                    <span class="reception__player text-truncate">${escapeHtml(nameOf(config, selected))}</span>
                    <div class="d-flex gap-1">${gradeButtons(selected, reception, small)}</div>
                </div>`
            : `<p class="reception__pick mb-0">${escapeHtml(t('roster.pickReceiver'))}</p>`;
        return `<div class="reception__receivers reception__receivers--${team.toLowerCase()}" role="group" aria-label="${escapeHtml(t('roster.receiver'))}">${chips}</div>${grades}`;
    }

    VP.roster = Object.freeze({ playerButtons, receptionRows, isCompact });
})(window);

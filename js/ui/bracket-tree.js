/**
 * @file bracket-tree.js
 * @description Árbol visual SVG para torneos con eliminación directa y
 * «Grupos + Eliminación directa».
 *
 * Pinta:
 *  1. En «Grupos + Eliminación directa», una franja visual con las tarjetas
 *     resumen de cada grupo (1.º y 2.º clasificados destacados) y el flujo
 *     hacia las llaves.
 *  2. El árbol de eliminación directa con coordenadas geométricas exactas,
 *     conectores SVG curvos entre rondas (resaltados en verde cuando avanza
 *     un ganador), avatares de cada dupla, etiquetas inteligentes («1.º Grupo A»)
 *     antes de cerrar los grupos y tarjeta final de «🏆 Campeón».
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { escapeHtml } = VP.utils;
    const { TOURNAMENT_FORMAT, MATCH_STATUS, SLOT } = VP.constants;
    const engine = VP.tournamentEngine;
    const i18n = VP.i18n;
    const { t } = i18n;

    /** Geometría del árbol (en px): cada ronda siguiente se centra entre sus dos partidos previos. */
    const LAYOUT = Object.freeze({
        cardW: 212,
        cardH: 84,
        champW: 168,
        champH: 84,
        colGap: 42,
        rowGap: 18,
        headH: 32,
        pad: 12
    });

    /** Etiqueta legible de un hueco del cuadro: nombre real, semilla de grupo («1.º Grupo A»), BYE o TBD. */
    function slotLabel(match, slot) {
        const name = match[slot];
        if (name === SLOT.BYE) return { text: t('tournaments.bye'), real: false, seed: false };
        if (engine.isRealTeam(name)) return { text: name, real: true, seed: false };
        const source = match[slot === 'teamA' ? 'sourceA' : 'sourceB'];
        if (source) {
            return {
                text: t('groups.seedLabel', { rank: i18n.ordinal(source.rank), group: source.group }),
                real: false,
                seed: true
            };
        }
        return { text: t('tournaments.tbd'), real: false, seed: false };
    }

    /** Tarjetas resumen de los grupos que alimentan el árbol (sólo en Grupos + Eliminación). */
    function groupsStripHtml(tour) {
        const groups = engine.computeGroupStandings(tour);
        if (!groups.length) return '';
        const cards = groups
            .map((g, idx) => {
                const colorIdx = (idx % 8) + 1;
                const badge = g.complete
                    ? `<span class="badge text-bg-success">${escapeHtml(t('groups.complete'))}</span>`
                    : `<span class="badge text-bg-light">${g.done}/${g.total}</span>`;
                const rows = g.rows
                    .map((row) => {
                        const mod = row.confirmed
                            ? 'tree-group__row--confirmed'
                            : row.qualified
                                ? 'tree-group__row--qualifying'
                                : '';
                        return `
                        <li class="tree-group__row ${mod}">
                            <span class="tree-group__rank">${row.rank}.º</span>
                            <img class="avatar avatar--xs" src="${escapeHtml(VP.photos.teamSrc(row.team))}" alt="">
                            <span class="tree-group__team text-truncate">${escapeHtml(row.team)}</span>
                            <span class="tree-group__pts">${row.points}</span>
                        </li>`;
                    })
                    .join('');
                return `
                <div class="tree-group tree-group--c${colorIdx}">
                    <div class="tree-group__head">
                        <span class="tree-group__title">${escapeHtml(t('groups.groupName', { id: g.id }))}</span>
                        ${badge}
                    </div>
                    <ol class="tree-group__list list-unstyled mb-0">${rows}</ol>
                </div>`;
            })
            .join('');

        return `
            <div class="tree-flow">
                <div class="tree-groups">${cards}</div>
                <div class="tree-flow__arrow" aria-hidden="true">
                    <span>↓ ${escapeHtml(t('groups.toKnockout'))}</span>
                </div>
            </div>`;
    }

    /** Calcula coordenadas (x, y) de cada nodo del árbol y el tamaño total del lienzo. */
    function computeGeometry(rounds) {
        const { cardW, cardH, champW, champH, colGap, rowGap, headH, pad } = LAYOUT;
        const positions = rounds.map(() => []);
        const hasAsymmetricPrelim = rounds.length > 1 && rounds[0].length < rounds[1].length;
        const baseRound = hasAsymmetricPrelim ? 1 : 0;

        // Ronda base: apilada uniformemente
        const baseCount = rounds[baseRound].length;
        for (let i = 0; i < baseCount; i++) {
            positions[baseRound].push({
                x: pad + baseRound * (cardW + colGap),
                y: pad + headH + i * (cardH + rowGap)
            });
        }

        // Rondas posteriores: cada partido centrado entre los partidos previos que lo alimentan
        for (let r = baseRound + 1; r < rounds.length; r++) {
            const x = pad + r * (cardW + colGap);
            rounds[r].forEach((match, i) => {
                const feeders = [];
                rounds[r - 1].forEach((prev, pIdx) => {
                    if (prev.nextMatchId === match.id) feeders.push(positions[r - 1][pIdx]);
                });
                let y;
                if (feeders.length) {
                    y = (Math.min(...feeders.map((f) => f.y)) + Math.max(...feeders.map((f) => f.y))) / 2;
                } else {
                    const top = positions[r - 1][i * 2] || positions[r - 1][0];
                    const bottom = positions[r - 1][i * 2 + 1] || top;
                    y = (top.y + bottom.y) / 2;
                }
                positions[r].push({ x, y });
            });
        }

        // Ronda previa asimétrica (play-in agregado en un torneo ya empezado): alinear con su padre
        if (hasAsymmetricPrelim) {
            const usedByParent = new Map();
            rounds[0].forEach((match, i) => {
                const parentIdx = rounds[1].findIndex((p) => p.id === match.nextMatchId);
                const parentPos = parentIdx >= 0 ? positions[1][parentIdx] : { y: pad + headH + i * (cardH + rowGap) };
                const count = usedByParent.get(parentIdx) || 0;
                usedByParent.set(parentIdx, count + 1);
                positions[0].push({
                    x: pad,
                    y: parentPos.y + count * (cardH + 8)
                });
            });
        }

        const finalPos = positions[rounds.length - 1][0];
        const champ = {
            x: pad + rounds.length * (cardW + colGap),
            y: finalPos.y + (cardH - champH) / 2
        };

        const allY = positions.flat().map((p) => p.y + cardH);
        const maxBottom = Math.max(champ.y + champH, ...allY);
        const width = champ.x + champW + pad;
        const height = Math.max(pad * 2 + headH + baseCount * cardH + Math.max(0, baseCount - 1) * rowGap, maxBottom + pad);
        return { positions, champ, width, height };
    }

    /** Curva SVG suave (Bezier cúbica horizontal) entre dos puntos. */
    function elbowPath(x1, y1, x2, y2) {
        const mid = (x1 + x2) / 2;
        return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
    }

    /** SVG con todas las líneas conectoras entre rondas y hacia el campeón. */
    function connectorsSvgHtml(rounds, geo, champion) {
        const { cardW, cardH, champH } = LAYOUT;
        const edges = [];

        for (let r = 0; r < rounds.length - 1; r++) {
            rounds[r].forEach((match, i) => {
                const from = geo.positions[r][i];
                const nextIdx = match.nextMatchId
                    ? rounds[r + 1].findIndex((p) => p.id === match.nextMatchId)
                    : Math.floor(i / 2);
                const to = nextIdx >= 0 ? geo.positions[r + 1][nextIdx] : null;
                if (!to) return;
                const active = match.status === MATCH_STATUS.FINISHED && Boolean(engine.getWinnerSlot(match));
                const d = elbowPath(from.x + cardW, from.y + cardH / 2, to.x, to.y + cardH / 2);
                edges.push(`<path class="tree-canvas__edge ${active ? 'tree-canvas__edge--active' : ''}" d="${d}"/>`);
            });
        }

        const finalPos = geo.positions[rounds.length - 1][0];
        const champEdge = elbowPath(
            finalPos.x + cardW,
            finalPos.y + cardH / 2,
            geo.champ.x,
            geo.champ.y + champH / 2
        );
        edges.push(
            `<path class="tree-canvas__edge ${champion ? 'tree-canvas__edge--champion' : ''}" d="${champEdge}"/>`
        );

        return `<svg class="tree-canvas__svg" width="${geo.width}" height="${geo.height}" viewBox="0 0 ${geo.width} ${geo.height}" aria-hidden="true">${edges.join('')}</svg>`;
    }

    /** Tarjeta de un partido dentro del árbol. */
    function matchNodeHtml(tour, match, pos, liveId) {
        const matchIndex = tour.matches.indexOf(match);
        const winnerSlot = engine.getWinnerSlot(match);
        const score = engine.parseScore(match.score);
        const isFinished = match.status === MATCH_STATUS.FINISHED;
        const isLive = !isFinished && match.id === liveId;
        const playable = engine.isPlayable(match);

        const rowHtml = (slot) => {
            const info = slotLabel(match, slot);
            let scoreText = '–';
            if (match.walkover) scoreText = winnerSlot === slot ? '✓' : '';
            else if (isFinished && score) scoreText = String(slot === 'teamA' ? score.a : score.b);
            const cls = [
                'tree-node__team',
                winnerSlot === slot ? 'tree-node__team--winner' : '',
                !info.real ? 'tree-node__team--placeholder' : '',
                info.seed ? 'tree-node__team--seed' : ''
            ]
                .filter(Boolean)
                .join(' ');
            return `
                <div class="${cls}">
                    ${info.real ? `<img class="avatar avatar--xs" src="${escapeHtml(VP.photos.teamSrc(info.text))}" alt="">` : ''}
                    <span class="tree-node__name text-truncate">${escapeHtml(info.text)}</span>
                    <span class="tree-node__score">${escapeHtml(scoreText)}</span>
                </div>`;
        };

        const mod = [
            match.walkover ? 'tree-node--walkover' : '',
            isFinished && !match.walkover ? 'tree-node--finished' : '',
            isLive ? 'tree-node--live' : '',
            playable ? 'tree-node--playable' : ''
        ]
            .filter(Boolean)
            .join(' ');

        const tag = isLive ? '🔴' : match.walkover ? 'BYE' : isFinished ? '✅' : `P${matchIndex + 1}`;
        const interactive = !match.walkover && (playable || isFinished || isLive);

        return `
            <div class="tree-node ${mod}" style="left:${pos.x}px;top:${pos.y}px;width:${LAYOUT.cardW}px;height:${LAYOUT.cardH}px"
                ${interactive ? `data-tree-match="${escapeHtml(match.id)}" role="button" tabindex="0"` : ''}>
                <div class="tree-node__meta">
                    <span>${escapeHtml(tag)}</span>
                    ${interactive ? `<span class="tree-node__cta">${escapeHtml(isFinished ? t('common.edit') : isLive ? '▶️' : '🏐')}</span>` : ''}
                </div>
                ${rowHtml('teamA')}
                ${rowHtml('teamB')}
            </div>`;
    }

    /** Tarjeta del campeón al final del árbol. */
    function championNodeHtml(champion, pos, label = t('groups.championLabel')) {
        return `
            <div class="tree-champion ${champion ? 'tree-champion--decided' : ''}"
                style="left:${pos.x}px;top:${pos.y}px;width:${LAYOUT.champW}px;height:${LAYOUT.champH}px">
                <span class="tree-champion__label">🏆 ${escapeHtml(label)}</span>
                ${champion
                    ? `<div class="tree-champion__winner">
                           <img class="avatar avatar--sm" src="${escapeHtml(VP.photos.teamSrc(champion))}" alt="">
                           <strong class="text-truncate">${escapeHtml(champion)}</strong>
                       </div>`
                    : `<span class="tree-champion__pending">${escapeHtml(t('tournaments.tbd'))}</span>`}
            </div>`;
    }

    /** Pinta un bloque de árbol SVG (Cuadro Principal o Cuadro de Repechaje). */
    function bracketSectionHtml(tour, rounds, { heading, champion, championLabel, liveId, modifier = '' }) {
        if (!rounds.length) return '';
        const geo = computeGeometry(rounds);
        const hasPrelim = rounds.length > 1 && rounds[0].length < rounds[1].length;
        const roundTitles = rounds
            .map((_, r) => {
                const x = LAYOUT.pad + r * (LAYOUT.cardW + LAYOUT.colGap);
                const label = hasPrelim && r === 0 ? t('groups.prelimRound') : i18n.roundLabel(r, rounds.length);
                return `<h4 class="tree-canvas__title" style="left:${x}px;top:${LAYOUT.pad}px;width:${LAYOUT.cardW}px">${escapeHtml(label)}</h4>`;
            })
            .join('');
        const nodes = rounds
            .flatMap((round, r) => round.map((match, i) => matchNodeHtml(tour, match, geo.positions[r][i], liveId)))
            .join('');

        return `
            <section class="tree-section ${modifier} vstack gap-2">
                ${heading ? `<h3 class="tree-section__title mb-0">${escapeHtml(heading)}</h3>` : ''}
                <div class="tree-scroll">
                    <div class="tree-canvas" style="width:${geo.width}px;height:${geo.height}px">
                        ${connectorsSvgHtml(rounds, geo, champion)}
                        ${roundTitles}
                        ${nodes}
                        ${championNodeHtml(champion, geo.champ, championLabel)}
                    </div>
                </div>
            </section>`;
    }

    /**
     * Pinta el árbol visual del torneo dentro de `host` (Cuadro Principal y, si existe, Repechaje).
     * @param {HTMLElement} host
     * @param {Object} tour
     * @param {{showFullscreenButton?:boolean, liveId?:string|null}} [options]
     */
    function render(host, tour, { showFullscreenButton = true, liveId = null } = {}) {
        const mainRounds = engine.getKnockoutRounds(tour, 'main');
        const repRounds = engine.getKnockoutRounds(tour, 'repechage');
        if (!mainRounds.length && !repRounds.length) {
            host.innerHTML = '';
            return;
        }
        const isGroupsKo = tour.format === TOURNAMENT_FORMAT.GROUPS_KNOCKOUT;
        const showHeadings = repRounds.length > 0;

        const toolbar = showFullscreenButton
            ? `
            <div class="tree-toolbar">
                <span class="small text-body-secondary">${escapeHtml(t('groups.treeHint'))}</span>
                <button type="button" class="btn btn-outline-primary btn-sm" data-bracket-fullscreen>
                    ⛶ ${escapeHtml(t('groups.fullscreenTree'))}
                </button>
            </div>`
            : '';

        host.innerHTML = `
            <div class="tree-view vstack gap-3">
                ${toolbar}
                ${isGroupsKo ? groupsStripHtml(tour) : ''}
                ${bracketSectionHtml(tour, mainRounds, {
                    heading: showHeadings ? t('groups.mainBracketTitle') : '',
                    champion: engine.getChampion(tour),
                    championLabel: t('groups.championLabel'),
                    liveId
                })}
                ${bracketSectionHtml(tour, repRounds, {
                    heading: t('groups.repechageBracketTitle'),
                    champion: engine.getRepechageChampion(tour),
                    championLabel: t('groups.repechageChampionLabel'),
                    liveId,
                    modifier: 'tree-section--repechage'
                })}
            </div>`;
    }

    VP.bracketTree = Object.freeze({
        render,
        slotLabel
    });
})(window);

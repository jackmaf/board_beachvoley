/**
 * @file board-plays.js
 * @description Modo «Jugadas» de la Pizarra: jugadas básicas animadas y explicadas paso a paso.
 *
 *  - Selector de jugada (las de la modalidad activa; por ahora sólo hay de playa 2×2).
 *  - Sobre la cancha de la pizarra: los jugadores se mueven mirando al balón y muestran su
 *    gesto (con el emoji y el color de SKILLS) cuando lo hacen; el balón vuela con su sombra en
 *    el suelo (cuanto más alto va, más se separa de ella); la trayectoria se pinta con el color
 *    del equipo que tocó cada tramo (o como estela, o nada); cada toque destella y una ✕
 *    marca dónde bota.
 *  - Debajo: el paso en curso con su explicación (se puede ocultar), el reproductor (volver al
 *    inicio, reproducir/pausar con Espacio, barra de tiempo, ← → para moverse, velocidad
 *    0,5× / 1× / 1,5×) y quién es quién. Al acabar se queda un momento quieta y vuelve a empezar.
 *
 * board-view.js decide cuándo se ve (activate / deactivate) y le presta su SVG: esta vista le
 * añade su propia capa y la quita al salir. Los datos y los cálculos están en core/plays.js.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qsa } = VP.dom;
    const { escapeHtml } = VP.utils;
    const { t } = VP.i18n;
    const playsCore = VP.plays;
    const boardCore = VP.board;
    const { svgEl } = VP.courtSvg;
    const { SKILLS, SKILL_COLOR_COUNT } = VP.constants;

    /** Modos de la trayectoria, en el orden en que los recorre su botón. */
    const TRAIL_MODES = Object.freeze(['line', 'trail', 'off']);
    const TRAIL_ICONS = Object.freeze({ line: '〰️', trail: '✨', off: '🚫' });

    /** Segundos que se queda en el final antes de volver a empezar. */
    const END_HOLD = 1.5;

    /** Segundos de vuelo que dibuja la estela y trozos en que se parte para difuminarla. */
    const TRAIL_SECONDS = 0.7;
    const TRAIL_PIECES = 6;

    /** Salto de ← / →, en segundos. */
    const SEEK_STEP = 0.5;

    /** Tiempo máximo por fotograma: al volver a la pestaña la jugada no da un salto. */
    const MAX_FRAME = 0.1;

    const state = {
        active: false,
        svg: null,
        geometry: null,
        list: [],
        play: null,
        time: 0,
        playing: false,
        hold: 0,
        speed: 1,
        trail: 'line',
        showText: true,
        size: 'm',
        compact: false,
        phase: null
    };

    /** Nodos de la capa SVG de la jugada en pantalla. */
    let layer = null;
    let frame = 0;
    let lastTick = 0;
    let el = {};

    const r2 = (n) => Math.round(n * 100) / 100;
    const reducedMotion = () => root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    /** Atributo `d` de una polilínea (en unidades de pizarra). */
    const polyline = (points) => points.map((p, i) => `${i ? 'L' : 'M'}${r2(p.x)} ${r2(p.y)}`).join('');

    /** Número con un decimal en el idioma activo («2,5» / «2.5»). */
    const oneDecimal = (value) => VP.i18n.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

    /** Clase de color de un gesto: la de su posición en SKILLS (como skill-chip--cN). */
    const skillColor = (key) => (SKILLS.findIndex((s) => s.key === key) % SKILL_COLOR_COUNT) + 1;
    const skillEmoji = (key) => SKILLS.find((s) => s.key === key)?.emoji || '';

    // ---------------------------------------------------------------------
    // Capa SVG
    // ---------------------------------------------------------------------

    /**
     * Crea la capa de la jugada encima de la cancha: trayectoria, bote, sombra, jugadores,
     * destello y balón (en ese orden de abajo arriba, para que el balón en el aire quede encima).
     */
    function buildLayer() {
        layer?.root.remove();
        layer = null;
        const { play } = state;
        if (!state.active || !play || !state.svg) return;

        const team = (id) => playsCore.teamOf(play, id).toLowerCase();
        const segments = play.ball.slice(0, -1).map((touch) => svgEl('path', {}, `plays__path plays__path--${team(touch.by)}`));
        const ground = svgEl('path', {}, 'plays__ground');
        const trail = Array.from({ length: TRAIL_PIECES }, () => svgEl('path', {}, 'plays__trail'));
        const landing = svgEl('path', { d: 'M-2.6 -2.6L2.6 2.6M-2.6 2.6L2.6 -2.6' }, 'plays__landing');
        const shadow = svgEl('ellipse', { rx: 3.2, ry: 2 }, 'plays__shadow');

        const players = play.players.map((player) => {
            const side = player.team.toLowerCase();
            const group = svgEl('g', {}, 'plays__player');
            const title = svgEl('title');
            title.textContent = `${player.id} · ${t(`plays.roles.${player.role}`)}`;
            const facing = svgEl('path', { d: 'M5 -2.7L8.8 0L5 2.7Z' }, `plays__facing plays__facing--${side}`);
            const label = svgEl('text', { y: 0.4, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, 'board__token-label');
            label.textContent = player.id;
            const badge = svgEl('g', { transform: 'translate(5.8 -5.8)' }, 'plays__skill');
            const emoji = svgEl('text', { y: 0.5, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, 'plays__skill-emoji');
            badge.append(svgEl('circle', { r: 4.2 }, 'plays__skill-dot'), emoji);
            badge.toggleAttribute('hidden', true);
            group.append(title, facing, svgEl('circle', { r: 6 }, `board__token-body board__token-body--${side}`), label, badge);
            return { id: player.id, group, facing, badge, emoji, skill: null };
        });

        const drop = svgEl('line', {}, 'plays__drop');
        const ring = svgEl('circle', { r: 3 }, 'plays__ring');
        const ball = svgEl('g', {}, 'plays__ball');
        ball.append(svgEl('circle', { r: 3.6 }, 'board__ball'), svgEl('path', { d: 'M-3.6 0Q0 -2 3.6 0M0 -3.6Q-1.6 0 0 3.6' }, 'board__ball-seam'));

        const rootNode = svgEl('g', { 'aria-hidden': 'true' }, 'plays__layer');
        rootNode.append(ground, ...segments, ...trail, landing, shadow, ...players.map((p) => p.group), drop, ring, ball);
        state.svg.append(rootNode);
        layer = { root: rootNode, segments, ground, trail, landing, shadow, players, drop, ring, ball };
    }

    /** Dibuja la jugada en el instante `state.time` (sólo cambia atributos: nada se recrea). */
    function draw() {
        if (!layer) return;
        const { play, time, geometry } = state;
        const scale = boardCore.SIZES[state.size];
        const toBoard = (point) => playsCore.toBoard(point, geometry);
        const inAir = (point) => playsCore.projectBall(point, geometry);

        const ballAt = playsCore.sampleBall(play, time);
        const ballGround = toBoard(ballAt);
        const ballAir = inAir(ballAt);

        // Jugadores: posición, hacia dónde miran (al balón) y su gesto si lo están haciendo
        layer.players.forEach((player) => {
            const at = toBoard(playsCore.samplePlayer(play, player.id, time));
            player.group.setAttribute('transform', `translate(${r2(at.x)} ${r2(at.y)})${scale === 1 ? '' : ` scale(${scale})`}`);
            const angle = (Math.atan2(ballGround.y - at.y, ballGround.x - at.x) * 180) / Math.PI;
            player.facing.setAttribute('transform', `rotate(${Math.round(angle)})`);
            const skill = playsCore.skillAt(play, player.id, time);
            if (skill !== player.skill) {
                player.skill = skill;
                player.badge.toggleAttribute('hidden', !skill);
                if (skill) {
                    player.badge.setAttribute('class', `plays__skill plays__skill--c${skillColor(skill)}`);
                    player.emoji.textContent = skillEmoji(skill);
                }
            }
        });

        // Balón: en el aire, con su sombra en el suelo y una línea que las une
        const high = ballAt.z * 0.08;
        layer.ball.setAttribute('transform', `translate(${r2(ballAir.x)} ${r2(ballAir.y)}) scale(${r2((1 + high) * scale)})`);
        layer.shadow.setAttribute('transform', `translate(${r2(ballGround.x)} ${r2(ballGround.y)}) scale(${r2(Math.max(0.55, 1 - high) * scale)})`);
        layer.drop.toggleAttribute('hidden', ballAt.z < 0.2);
        layer.drop.setAttribute('x1', r2(ballGround.x));
        layer.drop.setAttribute('y1', r2(ballGround.y));
        layer.drop.setAttribute('x2', r2(ballAir.x));
        layer.drop.setAttribute('y2', r2(ballAir.y));

        drawTrajectory();

        // Destello del último toque
        const contact = playsCore.contactAt(play, time);
        layer.ring.toggleAttribute('hidden', !contact);
        if (contact) {
            const [x, y, z] = contact.at;
            const at = inAir({ x, y, z });
            layer.ring.setAttribute('cx', r2(at.x));
            layer.ring.setAttribute('cy', r2(at.y));
            layer.ring.setAttribute('r', r2((3.6 + contact.progress * 6) * scale));
            layer.ring.setAttribute('stroke-opacity', r2((1 - contact.progress) ** 1.5));
        }

        // Dónde bota, desde que bota
        const landing = playsCore.landingOf(play);
        const landed = Boolean(landing) && time >= landing.t;
        layer.landing.toggleAttribute('hidden', !landed);
        if (landed) {
            const at = toBoard(landing);
            layer.landing.setAttribute('transform', `translate(${r2(at.x)} ${r2(at.y)}) scale(${scale})`);
        }

        renderTime();
        const phase = playsCore.phaseAt(play, time);
        if (phase !== state.phase) {
            state.phase = phase;
            renderCaption();
        }
    }

    /**
     * Trayectoria hasta el instante actual: cada tramo con el color del equipo que tocó y su
     * huella en el suelo («Línea»), sólo el último trozo de vuelo difuminado («Estela») o nada.
     */
    function drawTrajectory() {
        const { play, time, geometry, trail } = state;
        const inAir = (point) => playsCore.projectBall(point, geometry);
        const line = trail === 'line';
        layer.segments.forEach((path, i) => {
            const from = play.ball[i].t;
            const visible = line && time > from;
            path.toggleAttribute('hidden', !visible);
            if (visible) path.setAttribute('d', polyline(playsCore.ballPath(play, from, Math.min(time, play.ball[i + 1].t)).map(inAir)));
        });
        layer.ground.toggleAttribute('hidden', !line);
        if (line) layer.ground.setAttribute('d', polyline(playsCore.ballPath(play, 0, time, 0.1).map((p) => playsCore.toBoard(p, geometry))));

        const showTrail = trail === 'trail' && time > 0;
        layer.trail.forEach((piece) => piece.toggleAttribute('hidden', !showTrail));
        if (!showTrail) return;
        const points = playsCore.ballPath(play, time - TRAIL_SECONDS, time, 0.02).map(inAir);
        const size = Math.max(2, Math.ceil(points.length / TRAIL_PIECES));
        layer.trail.forEach((piece, i) => {
            const chunk = points.slice(i * size, (i + 1) * size + 1);
            piece.toggleAttribute('hidden', chunk.length < 2);
            piece.setAttribute('d', polyline(chunk));
            piece.setAttribute('stroke-opacity', r2(((i + 1) / TRAIL_PIECES) ** 1.6));
        });
    }

    // ---------------------------------------------------------------------
    // Textos y controles
    // ---------------------------------------------------------------------

    const itemKey = (key) => `plays.items.${state.play.id}.${key}`;

    /** Paso en curso y su explicación (la región es aria-live: sólo se toca al cambiar de paso). */
    function renderCaption() {
        el.caption.hidden = !state.showText || !state.play;
        if (!state.play) return;
        const index = Math.max(0, state.phase ?? 0);
        el.step.textContent = t('plays.step', { current: index + 1, total: state.play.phases.length });
        el.phase.textContent = t(itemKey(`phase${index + 1}`));
        el.text.textContent = t(itemKey(`caption${index + 1}`));
    }

    function renderTime() {
        const { time, play } = state;
        const text = t('plays.time', { current: oneDecimal(time), total: oneDecimal(play.duration) });
        el.scrubber.max = play.duration;
        el.scrubber.value = time;
        el.scrubber.setAttribute('aria-valuetext', text);
        el.time.textContent = text;
    }

    function renderToggle() {
        el.toggleIcon.textContent = state.playing ? '⏸️' : '▶️';
        el.toggleLabel.textContent = t(state.playing ? 'plays.pause' : 'plays.play');
        el.toggle.setAttribute('aria-label', t(state.playing ? 'plays.pause' : 'plays.play'));
    }

    function renderOptions() {
        qsa('input[name="playsSpeed"]', el.foot).forEach((input) => {
            const value = Number(input.value);
            const label = el.foot.querySelector(`label[for="${input.id}"]`);
            label.textContent = `${VP.i18n.number(value)}×`;
            label.setAttribute('aria-label', t('plays.speedValue', { value: VP.i18n.number(value) }));
            input.checked = value === state.speed;
        });
        el.textToggle.setAttribute('aria-pressed', String(state.showText));
        el.textToggle.classList.toggle('active', state.showText);
        const mode = t(`plays.trail.${state.trail}`);
        el.trailIcon.textContent = TRAIL_ICONS[state.trail];
        el.trailLabel.textContent = mode;
        el.trailButton.title = t('plays.trailHint', { mode });
        el.trailButton.setAttribute('aria-label', t('plays.trailHint', { mode }));
    }

    /** Selector de jugadas, resumen, quién es quién y explicación, en el idioma activo. */
    function renderTexts() {
        const hasPlays = state.list.length > 0;
        el.notice.hidden = hasPlays;
        el.select.hidden = !hasPlays;
        el.foot.hidden = !hasPlays;
        el.summary.hidden = !hasPlays || state.compact;
        renderOptions();
        if (!hasPlays) return;

        el.select.replaceChildren(
            ...state.list.map((play, i) => {
                const option = document.createElement('option');
                option.value = play.id;
                option.textContent = t('plays.option', { number: i + 1, name: t(`plays.items.${play.id}.name`) });
                option.selected = play === state.play;
                return option;
            })
        );
        el.summary.textContent = t(itemKey('summary'));
        el.legend.hidden = state.compact;
        el.legend.innerHTML = state.play.players
            .map((player) => `<span class="plays__who" role="listitem"><span class="plays__dot plays__dot--${player.team.toLowerCase()}" aria-hidden="true"></span><strong class="plays__id">${escapeHtml(player.id)}</strong> ${escapeHtml(t(`plays.roles.${player.role}`))}</span>`)
            .join('');
        renderToggle();
        renderCaption();
    }

    // ---------------------------------------------------------------------
    // Reproducción
    // ---------------------------------------------------------------------

    function tick(now) {
        frame = 0;
        if (!state.playing || !state.play) return;
        const dt = Math.min(MAX_FRAME, (now - lastTick) / 1000);
        lastTick = now;
        const { duration } = state.play;
        if (state.time >= duration) {
            // Se queda un momento en el final para ver dónde acabó y vuelve a empezar
            state.hold += dt;
            if (state.hold >= END_HOLD) {
                state.time = 0;
                state.hold = 0;
            }
        } else {
            state.time = Math.min(duration, state.time + dt * state.speed);
        }
        draw();
        frame = requestAnimationFrame(tick);
    }

    /**
     * Desplaza la página lo justo para ver juntos la cancha y el reproductor (en el móvil el
     * selector de jugada queda arriba y los controles, bajo la barra inferior fija). En
     * pantalla completa no hace falta: todo está a la vista.
     */
    function reveal() {
        if (state.compact || !state.svg) return;
        const stage = state.svg.closest('.court-stage') || state.svg;
        const top = stage.getBoundingClientRect().top;
        const bottom = el.controls.getBoundingClientRect().bottom;
        const limit = document.querySelector('.bottom-nav')?.getBoundingClientRect().top ?? root.innerHeight;
        const margin = 8;
        let delta = 0;
        if (bottom > limit - margin) delta = Math.min(bottom - limit + margin, top - margin);
        else if (top < 0) delta = top - margin;
        if (Math.abs(delta) > 1) root.scrollBy({ top: delta, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }

    function play() {
        if (!state.play || !state.active) return;
        if (state.time >= state.play.duration) state.time = 0;
        state.hold = 0;
        state.playing = true;
        lastTick = performance.now();
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(tick);
        renderToggle();
        reveal();
    }

    function pause() {
        state.playing = false;
        cancelAnimationFrame(frame);
        frame = 0;
        if (el.toggle) renderToggle();
    }

    const togglePlay = () => (state.playing ? pause() : play());

    /** Lleva la jugada a un instante (pausa, como al arrastrar la barra). */
    function seek(time) {
        if (!state.play) return;
        pause();
        state.time = Math.min(state.play.duration, Math.max(0, time));
        state.hold = 0;
        draw();
    }

    function restart() {
        if (!state.play) return;
        state.time = 0;
        state.hold = 0;
        draw();
    }

    /**
     * Muestra otra jugada desde el principio. Al elegirla a mano empieza sola (salvo con
     * «reducir movimiento» en el sistema).
     */
    function selectPlay(id, autoplay) {
        pause();
        state.play = state.list.find((item) => item.id === id) || state.list[0] || null;
        state.time = 0;
        state.hold = 0;
        state.phase = null;
        buildLayer();
        renderTexts();
        draw();
        if (autoplay && !reducedMotion()) play();
    }

    // ---------------------------------------------------------------------
    // API para board-view.js
    // ---------------------------------------------------------------------

    /**
     * Muestra el modo «Jugadas» sobre el SVG de la pizarra (al entrar en el modo y cada vez
     * que la pizarra rehace su superficie, p. ej. al cambiar de modalidad).
     * @param {{svg: SVGSVGElement, modalityId: string, size: string}} options
     */
    function activate({ svg, modalityId, size }) {
        state.active = true;
        state.svg = svg;
        state.size = boardCore.normalizeSize(size);
        state.geometry = boardCore.getGeometry(modalityId);
        state.list = playsCore.list(modalityId);
        selectPlay(state.play?.id, false);
    }

    /** Sale del modo: para la animación y quita su capa del SVG. */
    function deactivate() {
        pause();
        state.active = false;
        layer?.root.remove();
        layer = null;
    }

    /** Tamaño «A A A» de la pizarra: las fichas y el balón crecen igual que en el modo dibujo. */
    function setSize(size) {
        state.size = boardCore.normalizeSize(size);
        draw();
    }

    /** En pantalla completa se quitan el resumen y quién es quién: cada píxel es cancha. */
    function setCompact(compact) {
        state.compact = compact;
        if (state.active) renderTexts();
    }

    function init() {
        el = {
            head: byId('plays-head'),
            foot: byId('plays-foot'),
            select: byId('plays-select'),
            summary: byId('plays-summary'),
            notice: byId('plays-notice'),
            caption: byId('plays-caption'),
            step: byId('plays-step'),
            phase: byId('plays-phase'),
            text: byId('plays-text'),
            controls: byId('plays-foot').querySelector('.plays__controls'),
            restart: byId('plays-restart'),
            toggle: byId('plays-toggle'),
            toggleIcon: byId('plays-toggle-icon'),
            toggleLabel: byId('plays-toggle-label'),
            scrubber: byId('plays-scrubber'),
            time: byId('plays-time'),
            textToggle: byId('plays-text-toggle'),
            trailButton: byId('plays-trail'),
            trailIcon: byId('plays-trail-icon'),
            trailLabel: byId('plays-trail-label'),
            legend: byId('plays-legend')
        };

        el.select.addEventListener('change', () => selectPlay(el.select.value, true));
        el.toggle.addEventListener('click', togglePlay);
        el.restart.addEventListener('click', restart);
        el.scrubber.addEventListener('input', () => seek(Number(el.scrubber.value)));
        qsa('input[name="playsSpeed"]', el.foot).forEach((input) => {
            input.addEventListener('change', () => {
                state.speed = Number(input.value);
            });
        });
        el.textToggle.addEventListener('click', () => {
            state.showText = !state.showText;
            renderOptions();
            renderCaption();
        });
        el.trailButton.addEventListener('click', () => {
            state.trail = TRAIL_MODES[(TRAIL_MODES.indexOf(state.trail) + 1) % TRAIL_MODES.length];
            renderOptions();
            draw();
        });

        // Espacio reproduce o pausa; ← → se mueven medio segundo (fuera de botones y campos,
        // que ya usan esas teclas)
        document.addEventListener('keydown', (event) => {
            if (!state.active || !state.play || VP.router.getCurrent() !== 'vista-pizarra' || VP.dom.isAnyModalOpen()) return;
            if (event.target instanceof Element && event.target.closest('input, select, textarea, button, a, [contenteditable]')) return;
            if (event.key === ' ') {
                event.preventDefault();
                togglePlay();
            } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                seek(state.time + (event.key === 'ArrowRight' ? SEEK_STEP : -SEEK_STEP));
            }
        });

        VP.i18n.onChange(() => {
            if (!state.active) return;
            buildLayer(); // los títulos de los jugadores van en el SVG
            renderTexts();
            draw();
        });
        renderOptions();
        renderToggle();
    }

    VP.views = VP.views || {};
    VP.views.boardPlays = Object.freeze({ init, activate, deactivate, pause, setSize, setCompact });
})(window);

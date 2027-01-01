/**
 * @file play-player.js
 * @description Reproductor de jugadas animadas (formato de core/plays.js), compartido por la
 * Pizarra (jugadas básicas y propias) y Stats (repetir los puntos del partido).
 *
 *  - Capa SVG sobre una cancha en unidades de pizarra: jugadores que miran al balón y muestran
 *    su gesto (emoji y color de SKILLS), balón con su sombra (cuanto más alto, más se separan),
 *    trayectoria por tramos con el color del equipo que tocó (o estela, o nada), destello en
 *    cada toque y ✕ donde bota. Los tramos estimados (`touch.estimated`) se ven discontinuos.
 *  - Controles (plantilla #tpl-play-controls): paso y explicación, volver al inicio,
 *    reproducir/pausar, barra de tiempo, velocidad 0,5× / 1× / 1,5×, texto y trayectoria.
 *
 * Cada vista crea su reproductor con `VP.playPlayer.create()` y le dice qué jugada mostrar;
 * los textos de cada paso los pone la vista (`describe`).
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { qs, qsa } = VP.dom;
    const { t } = VP.i18n;
    const playsCore = VP.plays;
    const boardCore = VP.board;
    const { svgEl } = VP.courtSvg;
    const { SKILLS, SKILL_COLOR_COUNT } = VP.constants;

    /** Modos de la trayectoria, en el orden en que los recorre su botón. */
    const TRAIL_MODES = Object.freeze(['line', 'trail', 'off']);
    const TRAIL_ICONS = Object.freeze({ line: '〰️', trail: '✨', off: '🚫' });

    /** Segundos que se queda en el final antes de volver a empezar (o pasar a la siguiente). */
    const END_HOLD = 1.5;

    /** Segundos de vuelo que dibuja la estela y trozos en que se parte para difuminarla. */
    const TRAIL_SECONDS = 0.7;
    const TRAIL_PIECES = 6;

    /** Salto de ← / →, en segundos. */
    const SEEK_STEP = 0.5;

    /** Tiempo máximo por fotograma: al volver a la pestaña la jugada no da un salto. */
    const MAX_FRAME = 0.1;

    const r2 = (n) => Math.round(n * 100) / 100;
    const reducedMotion = () => Boolean(root.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    /** Atributo `d` de una polilínea (en unidades de pizarra). */
    const polyline = (points) => points.map((p, i) => `${i ? 'L' : 'M'}${r2(p.x)} ${r2(p.y)}`).join('');

    /** Número con un decimal en el idioma activo («2,5» / «2.5»). */
    const oneDecimal = (value) => VP.i18n.number(value, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

    /** Clase de color de un gesto: la de su posición en SKILLS (como skill-chip--cN). */
    const skillColor = (key) => (Math.max(0, SKILLS.findIndex((s) => s.key === key)) % SKILL_COLOR_COUNT) + 1;
    const skillEmoji = (key) => SKILLS.find((s) => s.key === key)?.emoji || '';

    const teamClass = (team) => (team === 'A' || team === 'B' ? team.toLowerCase() : 'n');

    /**
     * Clona los controles del reproductor dentro de `host`. Los id, for y name de la
     * plantilla llevan «__», que se cambia por `prefix` para que no se repitan en la página.
     * @param {HTMLElement} host
     * @param {string} prefix
     */
    function mountControls(host, prefix) {
        const fragment = VP.dom.byId('tpl-play-controls').content.cloneNode(true);
        qsa('[id], [for], [name]', fragment).forEach((node) => {
            ['id', 'for', 'name'].forEach((attr) => {
                const value = node.getAttribute(attr);
                if (value) node.setAttribute(attr, value.replace('__', prefix));
            });
        });
        VP.language.translate(fragment);
        host.append(fragment);
    }

    /**
     * Crea un reproductor.
     * @param {Object} options
     * @param {HTMLElement} options.controls Contenedor donde se montan los controles.
     * @param {string} options.prefix Prefijo único para los id de los controles.
     * @param {(play:Object, index:number) => {title:string, text:string}} options.describe Texto de cada paso.
     * @param {(id:string) => string} [options.labelOf] Texto dentro de cada ficha (por defecto su id).
     * @param {(player:Object) => string} [options.titleOf] Título (tooltip) de cada ficha.
     * @param {() => boolean} [options.onEnd] Al acabar la jugada; si devuelve true no vuelve a empezar.
     * @param {boolean} [options.reveal=true] Desplazar la página para ver cancha y controles al reproducir.
     */
    function create(options) {
        const { controls: host, prefix, describe } = options;
        const labelOf = options.labelOf || ((id) => id);
        const titleOf = options.titleOf || ((player) => player.id);
        mountControls(host, prefix);

        const el = {
            caption: qs('[data-play="caption"]', host),
            step: qs('[data-play="step"]', host),
            phase: qs('[data-play="phase"]', host),
            text: qs('[data-play="text"]', host),
            controls: qs('[data-play="controls"]', host),
            restart: qs('[data-play="restart"]', host),
            toggle: qs('[data-play="toggle"]', host),
            toggleIcon: qs('[data-play="toggle-icon"]', host),
            toggleLabel: qs('[data-play="toggle-label"]', host),
            scrubber: qs('[data-play="scrubber"]', host),
            time: qs('[data-play="time"]', host),
            speeds: qsa('[data-play="speed"]', host),
            textToggle: qs('[data-play="text-toggle"]', host),
            trail: qs('[data-play="trail"]', host),
            trailIcon: qs('[data-play="trail-icon"]', host),
            trailLabel: qs('[data-play="trail-label"]', host)
        };

        const state = {
            svg: null,
            geometry: null,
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
        let layer = null;
        let frame = 0;
        let lastTick = 0;

        // -----------------------------------------------------------------
        // Capa SVG
        // -----------------------------------------------------------------

        /**
         * Crea la capa de la jugada encima de la cancha: trayectoria, bote, sombra, jugadores,
         * destello y balón (de abajo arriba, para que el balón en el aire quede encima).
         */
        function buildLayer() {
            layer?.root.remove();
            layer = null;
            const { play, svg } = state;
            if (!play || !svg) return;

            const team = (id) => teamClass(playsCore.teamOf(play, id));
            const segments = play.ball.slice(0, -1).map((touch) => {
                const path = svgEl('path', {}, `plays__path plays__path--${team(touch.by)}`);
                if (touch.estimated) path.classList.add('plays__path--estimated');
                return path;
            });
            const ground = svgEl('path', {}, 'plays__ground');
            const trail = Array.from({ length: TRAIL_PIECES }, () => svgEl('path', {}, 'plays__trail'));
            const landing = svgEl('path', { d: 'M-2.6 -2.6L2.6 2.6M-2.6 2.6L2.6 -2.6' }, 'plays__landing');
            const shadow = svgEl('ellipse', { rx: 3.2, ry: 2 }, 'plays__shadow');

            const players = play.players.map((player) => {
                const side = teamClass(player.team);
                const group = svgEl('g', {}, 'plays__player');
                const title = svgEl('title');
                title.textContent = titleOf(player);
                const facing = svgEl('path', { d: 'M5 -2.7L8.8 0L5 2.7Z' }, `plays__facing plays__facing--${side}`);
                const label = svgEl('text', { y: 0.4, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, 'board__token-label');
                label.textContent = labelOf(player.id);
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
            svg.append(rootNode);
            layer = { root: rootNode, segments, ground, trail, landing, shadow, players, drop, ring, ball };
        }

        /** Dibuja la jugada en el instante `state.time` (sólo cambia atributos: nada se recrea). */
        function draw() {
            if (!layer) return;
            const { play, time, geometry } = state;
            const scale = boardCore.SIZES[state.size] || 1;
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

        // -----------------------------------------------------------------
        // Textos y controles
        // -----------------------------------------------------------------

        /** Paso en curso y su explicación (la región es aria-live: sólo se toca al cambiar de paso). */
        function renderCaption() {
            el.caption.hidden = !state.showText || !state.play;
            if (!state.play) return;
            const index = Math.max(0, state.phase ?? 0);
            const { title = '', text = '' } = describe(state.play, index) || {};
            el.step.textContent = t('plays.step', { current: index + 1, total: state.play.phases.length });
            el.phase.textContent = title;
            el.text.textContent = text;
            el.text.hidden = !text;
        }

        function renderTime() {
            const { time, play } = state;
            if (!play) return;
            const text = t('plays.time', { current: oneDecimal(time), total: oneDecimal(play.duration) });
            el.scrubber.max = play.duration;
            el.scrubber.value = time;
            el.scrubber.setAttribute('aria-valuetext', text);
            el.time.textContent = text;
        }

        function renderToggle() {
            const label = t(state.playing ? 'plays.pause' : 'plays.play');
            el.toggleIcon.textContent = state.playing ? '⏸️' : '▶️';
            el.toggleLabel.textContent = label;
            el.toggle.setAttribute('aria-label', label);
        }

        function renderOptions() {
            el.speeds.forEach((input) => {
                const value = Number(input.value);
                const label = qs(`label[for="${input.id}"]`, host);
                label.textContent = `${VP.i18n.number(value)}×`;
                label.setAttribute('aria-label', t('plays.speedValue', { value: VP.i18n.number(value) }));
                input.checked = value === state.speed;
            });
            el.textToggle.setAttribute('aria-pressed', String(state.showText));
            el.textToggle.classList.toggle('active', state.showText);
            const mode = t(`plays.trail.${state.trail}`);
            el.trailIcon.textContent = TRAIL_ICONS[state.trail];
            el.trailLabel.textContent = mode;
            el.trail.title = t('plays.trailHint', { mode });
            el.trail.setAttribute('aria-label', t('plays.trailHint', { mode }));
        }

        function renderControls() {
            renderOptions();
            renderToggle();
            renderTime();
            renderCaption();
        }

        // -----------------------------------------------------------------
        // Reproducción
        // -----------------------------------------------------------------

        function tick(now) {
            frame = 0;
            if (!state.playing || !state.play) return;
            const dt = Math.min(MAX_FRAME, (now - lastTick) / 1000);
            lastTick = now;
            const { duration } = state.play;
            if (state.time >= duration) {
                // Se queda un momento en el final para ver dónde acabó y vuelve a empezar (o la vista
                // pasa a la siguiente jugada)
                state.hold += dt;
                if (state.hold >= END_HOLD) {
                    state.hold = 0;
                    if (options.onEnd?.()) return;
                    state.time = 0;
                }
            } else {
                state.time = Math.min(duration, state.time + dt * state.speed);
            }
            draw();
            frame = requestAnimationFrame(tick);
        }

        /**
         * Desplaza la página lo justo para ver juntos la cancha y el reproductor (en el móvil los
         * controles pueden quedar bajo la barra inferior fija). En pantalla completa no hace falta.
         */
        function reveal() {
            if (options.reveal === false || state.compact || !state.svg) return;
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

        function play({ scroll = true } = {}) {
            if (!state.play || !layer) return;
            if (state.time >= state.play.duration) state.time = 0;
            state.hold = 0;
            state.playing = true;
            lastTick = performance.now();
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(tick);
            renderToggle();
            if (scroll) reveal();
        }

        function pause() {
            state.playing = false;
            cancelAnimationFrame(frame);
            frame = 0;
            renderToggle();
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
         * Muestra otra jugada desde el principio.
         * @param {Object|null} next Jugada (formato de core/plays.js).
         * @param {{autoplay?: boolean, keepPlaying?: boolean}} [opts] autoplay: empieza sola (salvo con
         *        «reducir movimiento»); keepPlaying: sigue reproduciendo si ya lo estaba (jugadas encadenadas).
         */
        function setPlay(next, { autoplay = false, keepPlaying = false } = {}) {
            const wasPlaying = state.playing;
            pause();
            state.play = next || null;
            state.time = 0;
            state.hold = 0;
            state.phase = null;
            buildLayer();
            renderControls();
            draw();
            if (!state.play) return;
            if (keepPlaying && wasPlaying) play({ scroll: false });
            else if (autoplay && !reducedMotion()) play();
        }

        /** Cancha donde se dibuja (al montar la vista o cuando se rehace su SVG). */
        function attach(svg, geometry) {
            state.svg = svg;
            state.geometry = geometry;
            buildLayer();
            draw();
        }

        /** Quita la capa del SVG y para la animación (sin olvidar la jugada). */
        function detach() {
            pause();
            layer?.root.remove();
            layer = null;
            state.svg = null;
        }

        /** Rehace capa y textos (p. ej. al cambiar de idioma: los títulos van en el SVG). */
        function refresh() {
            buildLayer();
            renderControls();
            state.phase = null;
            draw();
        }

        /**
         * Espacio reproduce o pausa; ← → se mueven medio segundo. La vista decide cuándo se
         * atienden las teclas. @returns {boolean} true si la tecla era del reproductor.
         */
        function handleKey(event) {
            if (!state.play) return false;
            if (event.target instanceof Element && event.target.closest('input, select, textarea, button, a, [contenteditable]')) return false;
            if (event.key === ' ') {
                event.preventDefault();
                togglePlay();
                return true;
            }
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                seek(state.time + (event.key === 'ArrowRight' ? SEEK_STEP : -SEEK_STEP));
                return true;
            }
            return false;
        }

        el.toggle.addEventListener('click', () => togglePlay());
        el.restart.addEventListener('click', restart);
        el.scrubber.addEventListener('input', () => seek(Number(el.scrubber.value)));
        el.speeds.forEach((input) => {
            input.addEventListener('change', () => {
                state.speed = Number(input.value);
            });
        });
        el.textToggle.addEventListener('click', () => {
            state.showText = !state.showText;
            renderOptions();
            renderCaption();
        });
        el.trail.addEventListener('click', () => {
            state.trail = TRAIL_MODES[(TRAIL_MODES.indexOf(state.trail) + 1) % TRAIL_MODES.length];
            renderOptions();
            draw();
        });
        renderControls();

        return Object.freeze({
            setPlay,
            attach,
            detach,
            refresh,
            play,
            pause,
            togglePlay,
            seek,
            restart,
            handleKey,
            /** Tamaño «A A A» de la pizarra: fichas y balón crecen igual que en el modo dibujo. */
            setSize(size) {
                state.size = boardCore.normalizeSize(size);
                draw();
            },
            /** En pantalla completa no se desplaza la página. */
            setCompact(compact) {
                state.compact = Boolean(compact);
            },
            getPlay: () => state.play,
            isPlaying: () => state.playing
        });
    }

    VP.playPlayer = Object.freeze({ create });
})(window);

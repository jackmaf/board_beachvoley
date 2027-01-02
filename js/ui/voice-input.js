/**
 * @file voice-input.js
 * @description Dictado por voz (Web Speech API) para rellenar nombres de
 * equipos, duplas y jugadores tanto en Config como en todos los torneos.
 *
 * Se acopla a cualquier `<input type="text">` clonando `#tpl-voice-name`
 * dentro de su `.photo-field` (junto al botón 🎲). `dictate()` es el dictado
 * largo (frases seguidas hasta pulsar «Parar») de la jugada por voz de la
 * Pizarra (js/views/board-voice.js). Funciona en el idioma
 * activo de la app (`es-CO` / `en-US`) y degrada con avisos claros si el
 * navegador no soporta reconocimiento de voz o se niega el micrófono.
 */
(function (root) {
    'use strict';

    const VP = (root.VP = root.VP || {});
    const { byId, qs } = VP.dom;
    const { toast } = VP.feedback;
    const { t } = VP.i18n;

    const SpeechRecognition = root.SpeechRecognition || root.webkitSpeechRecognition || null;
    const LOWER_WORDS = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'y', 'e', 'of', 'the', 'and']);

    let active = null;

    /** ¿El navegador soporta Web Speech API? */
    const isSupported = () => Boolean(SpeechRecognition);

    /**
     * Limpia el texto dictado: quita puntuación final que suelen añadir los
     * motores móviles, capitaliza nombres propios y respeta `maxLength`.
     * @param {string} raw
     * @param {number} [maxLength=40]
     * @returns {string}
     */
    function formatTranscript(raw, maxLength = 40) {
        const cleaned = String(raw || '')
            .trim()
            .replace(/[.。,!?;:]+$/g, '')
            .replace(/\s+/g, ' ');
        if (!cleaned) return '';
        const titled = cleaned
            .split(' ')
            .map((word, idx) => {
                const lower = word.toLowerCase();
                if (idx > 0 && LOWER_WORDS.has(lower)) return lower;
                return lower.charAt(0).toUpperCase() + lower.slice(1);
            })
            .join(' ');
        const limit = Number.isFinite(maxLength) && maxLength > 0 ? maxLength : 40;
        return titled.slice(0, limit).trim();
    }

    /** Detiene cualquier dictado en curso y limpia el estado visual del botón. */
    function stop() {
        if (!active) return;
        const { recognition, button, activeClass } = active;
        active = null;
        button.classList.remove(activeClass);
        button.setAttribute('aria-pressed', 'false');
        try {
            recognition.abort();
        } catch {
            // Ya detenido
        }
    }

    /** Arranca (o detiene si ya estaba activo) el dictado para `input`. */
    function toggle(input, button) {
        if (input.disabled || input.readOnly) return;
        if (active && active.button === button) {
            stop();
            return;
        }
        if (!isSupported()) {
            toast(t('voice.unsupported'), { type: 'warning' });
            return;
        }

        stop();
        const recognition = new SpeechRecognition();
        recognition.lang = VP.i18n.getLocale();
        recognition.interimResults = false;
        recognition.maxAlternatives = 1;
        recognition.continuous = false;

        active = { recognition, button, input, activeClass: 'voice-name--listening' };
        button.classList.add('voice-name--listening');
        button.setAttribute('aria-pressed', 'true');
        toast(t('voice.listening'), { type: 'info' });

        recognition.onresult = (event) => {
            const raw = event.results?.[0]?.[0]?.transcript || '';
            const formatted = formatTranscript(raw, input.maxLength > 0 ? input.maxLength : 40);
            if (!formatted) return;
            input.value = formatted;
            input.dispatchEvent(new Event('input', { bubbles: true }));
            toast(t('voice.filled', { text: formatted }), { type: 'success' });
        };

        recognition.onerror = (event) => reportError(recognition, event);

        recognition.onend = () => {
            if (active && active.recognition === recognition) {
                active = null;
            }
            button.classList.remove('voice-name--listening');
            button.setAttribute('aria-pressed', 'false');
        };

        try {
            recognition.start();
        } catch {
            stop();
            toast(t('voice.error'), { type: 'error' });
        }
    }

    /** Avisa de un error del reconocimiento en curso (abortarlo no es un error). */
    function reportError(recognition, event) {
        if (!active || active.recognition !== recognition) return;
        const err = event.error;
        if (err === 'aborted') return;
        if (err === 'not-allowed' || err === 'service-not-allowed') {
            toast(t('voice.denied'), { type: 'error' });
        } else if (err === 'no-speech') {
            toast(t('voice.noSpeech'), { type: 'warning' });
        } else {
            toast(t('voice.error'), { type: 'error' });
        }
    }

    /**
     * Junta los trozos finales del dictado. En Chrome para Android, con `continuous`, cada
     * resultado final puede repetir los anteriores («B1 saca», «B1 saca en diagonal»…): si un
     * trozo empieza por el anterior, lo sustituye en vez de sumarse.
     * @param {string[]} pieces
     * @returns {string}
     */
    function mergeFinals(pieces) {
        return pieces
            .reduce((merged, piece) => {
                const last = merged[merged.length - 1];
                if (last && piece.toLowerCase().startsWith(last.toLowerCase())) merged[merged.length - 1] = piece;
                else merged.push(piece);
                return merged;
            }, [])
            .join(' ');
    }

    /**
     * Dictado largo para un área de texto: escucha frases seguidas hasta que se pulsa otra vez
     * el botón (o el navegador lo corta tras un silencio largo). Pulsarlo mientras escucha lo para
     * sin perder lo último que se dijo.
     * @param {HTMLButtonElement} button Botón que lo arranca y lo para (`aria-pressed`).
     * @param {Object} options
     * @param {string} options.activeClass Clase del botón mientras escucha.
     * @param {(text:string, done:boolean) => void} options.onText Lo reconocido en esta escucha, a cada cambio
     *   (con lo provisional); `done` al terminar (ya sin lo provisional).
     * @param {boolean} [options.continuous=true] false: una sola frase, se para sola al callar (Scout por voz).
     * @returns {boolean} ¿Empezó a escuchar?
     */
    function dictate(button, { activeClass, onText, continuous = true }) {
        if (active && active.button === button) {
            try {
                active.recognition.stop();
            } catch {
                stop();
            }
            return false;
        }
        if (!isSupported()) {
            toast(t('voice.unsupported'), { type: 'warning' });
            return false;
        }

        stop();
        const recognition = new SpeechRecognition();
        recognition.lang = VP.i18n.getLocale();
        recognition.interimResults = true;
        recognition.maxAlternatives = 1;
        recognition.continuous = continuous;

        active = { recognition, button, activeClass };
        button.classList.add(activeClass);
        button.setAttribute('aria-pressed', 'true');
        let finalText = '';

        recognition.onresult = (event) => {
            const finals = [];
            let interim = '';
            for (let i = 0; i < event.results.length; i += 1) {
                const result = event.results[i];
                const piece = String(result[0]?.transcript || '').trim();
                if (!piece) continue;
                if (result.isFinal) finals.push(piece);
                else interim = `${interim} ${piece}`.trim();
            }
            finalText = mergeFinals(finals);
            onText([finalText, interim].filter(Boolean).join(' '), false);
        };
        recognition.onerror = (event) => reportError(recognition, event);
        recognition.onend = () => {
            if (active && active.recognition === recognition) active = null;
            button.classList.remove(activeClass);
            button.setAttribute('aria-pressed', 'false');
            onText(finalText, true);
        };

        try {
            recognition.start();
        } catch {
            stop();
            toast(t('voice.error'), { type: 'error' });
            return false;
        }
        return true;
    }

    /**
     * Inserta el botón 🎤 detrás de `input` (dentro de su `.photo-field`).
     * @param {HTMLInputElement} input
     * @returns {HTMLButtonElement}
     */
    function attach(input) {
        const fragment = byId('tpl-voice-name').content.cloneNode(true);
        VP.language.translate(fragment);
        const button = qs('.voice-name', fragment);
        button.addEventListener('click', () => toggle(input, button));
        input.after(button);
        return button;
    }

    VP.voiceInput = Object.freeze({
        isSupported,
        formatTranscript,
        attach,
        dictate,
        stop
    });
})(window);

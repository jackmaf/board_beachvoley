/**
 * @file voice-input.js
 * @description Dictado por voz (Web Speech API) para rellenar nombres de
 * equipos, duplas y jugadores tanto en Config como en todos los torneos.
 *
 * Se acopla a cualquier `<input type="text">` clonando `#tpl-voice-name`
 * dentro de su `.photo-field` (junto al botón 🎲). Funciona en el idioma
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
        const { recognition, button } = active;
        active = null;
        button.classList.remove('voice-name--listening');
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

        active = { recognition, button, input };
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

        recognition.onerror = (event) => {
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
        };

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
        stop
    });
})(window);

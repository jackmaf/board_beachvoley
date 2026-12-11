/**
 * @file modality-switch.js
 * @description Selector de modalidad de la cabecera (junto a «Voley Scout»).
 *
 * Cambia la modalidad activa (`VP.activeModality`): los partidos y torneos nuevos se
 * crean en ella y Torneos y Estadísticas sólo muestran los suyos.
 *
 * Con un partido en curso NO se cambia: el selector vuelve a su valor y un diálogo
 * ofrece guardar el partido en un archivo (para cargarlo después desde Config →
 * Copia de seguridad → Importar) y cambiar, o ir al partido para terminarlo.
 */
(function (root) {
    'use strict';

    const VP = root.VP;
    const { byId, openModal } = VP.dom;
    const { t } = VP.i18n;
    const store = VP.matchStore;
    const active = VP.activeModality;

    let select = null;

    /** Opciones del selector con el nombre de cada modalidad en el idioma activo. */
    function renderOptions() {
        select.innerHTML = VP.modality.IDS.map((id) => {
            const mode = VP.modality.get(id);
            return `<option class="app-header__modality-option" value="${id}">${mode.emoji} ${VP.utils.escapeHtml(VP.i18n.modalityLabel(id))}</option>`;
        }).join('');
        select.value = active.getId();
    }

    /** Vista del partido en curso (la misma que elige el arranque de la app). */
    const matchView = () => (store.isTournamentMatch() ? 'vista-marcador-vivo' : 'vista-registro');

    /**
     * Pregunta qué hacer con el partido en curso antes de cambiar de modalidad.
     * @param {string} target Modalidad elegida.
     */
    function askAboutMatch(target) {
        const dialog = byId('modality-lock-dialog');
        byId('modality-lock-message').textContent = t('modality.lockMessage', {
            teamA: store.getTeamName('A'),
            teamB: store.getTeamName('B'),
            current: VP.i18n.modalityLabel(store.getModality().id),
            target: VP.i18n.modalityLabel(target)
        });
        dialog.addEventListener(
            'close',
            () => {
                if (dialog.returnValue === 'save') saveMatchAndSwitch(target);
                else if (dialog.returnValue === 'match') VP.router.go(matchView());
            },
            { once: true }
        );
        dialog.returnValue = '';
        openModal(dialog);
    }

    /** Descarga el partido, lo cierra (sin pasarlo al historial) y cambia de modalidad. */
    function saveMatchAndSwitch(target) {
        if (!VP.exporters.exportCurrentMatch()) return;
        store.discard();
        switchTo(target);
        VP.feedback.toast(t('modality.matchSaved'), { type: 'success', duration: 6000 });
    }

    /** Cambia la modalidad activa (las vistas se repintan con su `onChange`) y lo avisa. */
    function switchTo(id) {
        if (!active.set(id)) return;
        select.value = id;
        VP.feedback.toast(t('modality.changed', { name: VP.i18n.modalityLabel(id) }), { type: 'info' });
    }

    function handleChange() {
        const target = select.value;
        select.value = active.getId(); // Hasta decidir, sigue la actual
        if (target === active.getId()) return;
        if (store.hasMatch() && store.getModality().id !== target) {
            askAboutMatch(target);
            return;
        }
        switchTo(target);
    }

    /**
     * Engancha el selector. Llamar después de `store.load()`: si hay un partido en
     * curso, la modalidad activa pasa a ser la suya (pudo cargarse de un archivo o
     * de una copia de seguridad hecha en otra modalidad).
     */
    function init() {
        select = byId('modality-select');
        if (store.hasMatch()) active.set(store.getModality().id);
        renderOptions();
        select.addEventListener('change', handleChange);
        VP.i18n.onChange(renderOptions);
        active.onChange(() => {
            select.value = active.getId();
        });
    }

    VP.modalitySwitch = Object.freeze({ init });
})(window);

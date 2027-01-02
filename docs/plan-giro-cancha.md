# ⇅ Girar la cancha y ver siempre dónde está cada equipo

> **Estado:** fases 1-3 implementadas (2 de enero de 2027). Decisiones: borde por dentro de las líneas, nombre del equipo
> detrás de cada línea de fondo, Stats se gira si el partido quedó girado, giro solo en cada cambio de lado sólo con «Avisar
> cambio de cancha» activado (si no, el botón ⇅, sólo icono), en el dictado los números se quedan fijos en la pantalla, el
> marcador de la cancha grande sigue A − B y la Pizarra queda fuera. Fase 4 (A1 y B1-B3 del plan del dictado) también
> implementada el 2 de enero de 2027: el aviso de «leí al revés» ofrece además «⇅ Girar la cancha».
> Sustituye las partes A2, A3 y A4 de `docs/plan-dictado-lado-y-resultado.md` (el giro sólo en el dictado). Lo demás de
> ese plan (A1, B1-B3: el jugador manda, palabras de punto/error y chip que se toca) es la fase 4.

---

## 1. El problema

- La app siempre dibuja al **equipo A arriba** y al **B abajo**. En la cancha real, los equipos **cambian de lado** cada
  7 puntos (5 en el tie-break).
- Al tocar la cancha en Scout, deslizar en Swipe o dictar zonas, el entrenador tiene que girar la cancha en la cabeza.
  Si se equivoca, un acierto queda guardado como error y la flecha queda dibujada al revés.
- Hoy nada deja claro qué mitad es de quién: cada mitad tiene un tinte rojo o azul al **6 %**, casi invisible. Además
  usa colores fijos en vez de los tokens de equipo, así que no cambia con el tema.

---

## 2. La idea en una imagen

```
   Normal (A arriba)                  Girada (⇅): B arriba
      🔴 Tiburones                        🔵 Delfines
  ┏━━━━━━━━━━━━━━━━━┓                ┏━━━━━━━━━━━━━━━━━┓
  ┃ rojo            ┃                ┃ azul            ┃
  ┃   campo A       ┃                ┃   campo B       ┃
  ┃                 ┃                ┃                 ┃
  ┣━━━━━━ red ━━━━━━┫                ┣━━━━━━ red ━━━━━━┫
  ┃ azul            ┃                ┃ rojo            ┃
  ┃   campo B       ┃                ┃   campo A       ┃
  ┃                 ┃                ┃                 ┃
  ┗━━━━━━━━━━━━━━━━━┛                ┗━━━━━━━━━━━━━━━━━┛
      🔵 Delfines                         🔴 Tiburones
```

- **Borde de color por mitad:** cada campo lleva por dentro de las líneas una banda del color de su equipo (rojo A, azul B)
  y un tinte más visible que el actual. Las líneas blancas de la cancha no se tocan, porque sirven para ver si el balón
  cayó dentro o fuera.
- **Nombre del equipo detrás de su línea de fondo**, en una etiqueta de su color (🔴 Tiburones / 🔵 Delfines). Así se
  sabe quién es quién sin depender sólo del color (daltonismo, pantalla al sol). La etiqueta no recoge toques: se puede
  seguir tocando o deslizando encima.
- **Al girar, borde, tinte y nombre se van con su equipo.** De un vistazo se ve que ahora A juega abajo.

---

## 3. Propuesta

### 3.1 Bordes y nombres en todas las canchas ⭐

| Pantalla | Cancha | Qué se ve |
|---|---|---|
| **Scout** | `#main-court` (también en ⛶ cancha grande) | Borde + nombre de cada equipo |
| **Swipe** | `#swipe-court` (también en ⛶) | Borde + nombre de cada equipo |
| **🎤 Dictar** (Scout y Swipe) | Mapa de 18 zonas (`zone-map`) | Borde por campo; los nombres ya están junto al mapa y se mueven con el giro |
| **Stats** | Mapa de puntos, trayectorias y su visor ⛶ | Borde + nombre (siempre con A arriba, ver 3.4) |
| **Stats** | Mapas de calor por zonas (`heat-grid`) | Borde por campo |
| **Dashboard del jugador** | Cancha pequeña | Sólo el borde (no hay sitio para nombres) |

Todo con los tokens `--color-team-a` / `--color-team-b`, que ya tienen su tono en los 3 temas (clásico, oscuro y alto
contraste). De paso se arregla el tinte actual, que usa colores fijos.

### 3.2 Botón «⇅ Girar cancha» en Scout y Swipe ⭐

- Va junto a ⛶ y 🎤. En la barra de la cancha grande es sólo el icono. Por debajo de 520 px también queda en icono, como
  los otros.
- **Es uno solo para el partido:** girarla en Scout también la gira en Swipe y en el mapa del dictado. Se guarda en el
  partido en curso, así que no se pierde al recargar la página.
- **Sólo cambia cómo se ve.** Los datos se siguen guardando con A arriba, así que Stats, trayectorias, mapas de calor,
  jugadas del partido, exportaciones e IA funcionan igual que hoy.
- **Cómo se hace (técnica):** se gira 180° la cancha entera con CSS (`court--flipped`), así que marcadores, flechas y
  líneas giran con ella sin tocar cómo se dibujan. Sólo hace falta:
  - convertir el toque o el gesto de pantalla a cancha (`x → 100 − x`, `y → 100 − y`) cuando está girada;
  - volver a poner derechos los textos que van dentro (iniciales de las flechas y nombres de equipo);
  - colocar la hoja de Swipe según la posición **en pantalla**, no en la cancha.
- **En el marcador** de la barra de cancha grande, el equipo de arriba va a la izquierda cuando está girada, para que cuadre
  con lo que se ve (a decidir, ver preguntas).

### 3.3 Girar sola en cada cambio de lado

- La app ya detecta cada cambio de lado (el aviso «🔄 ¡Cambio de lado!»). Con esta opción, la cancha se gira sola en ese
  momento y el aviso lo dice: «🔄 ¡Cambio de lado! La cancha se giró».
- El botón ⇅ sigue funcionando para corregirla cuando haga falta, por ejemplo al empezar un set, en un entrenamiento o si el
  árbitro lo hizo de otra forma.
- Requiere el interruptor «🔄 Avisar cambio de cancha» activado. Hoy viene apagado por defecto: se podría activar solo al
  girar la cancha por primera vez, o dejarlo como está.

### 3.4 Stats: siempre con A arriba

Stats muestra partidos ya jugados, donde los equipos estuvieron en los dos lados. Lo claro ahí es dejar **A siempre
arriba**, con el borde y el nombre de cada equipo para que no haya duda. Girar Stats podría ser una opción más adelante.

### 3.5 Dictado

- El mapa de 18 zonas sigue el giro del partido. Los números se quedan **en su sitio en la pantalla** (1-9 siempre arriba),
  así que se dice lo que se ve, y el borde de color indica de qué equipo es cada campo.
- Se mantiene A1 del otro plan: si se nombra a un jugador y la zona de salida es del otro equipo, la app lo corrige sola y
  lo dice («↻ Leí la cancha girada»), por si se olvidó girarla.

---

## 4. Fases sugeridas

| Fase | Qué | Esfuerzo | Resultado |
|---|---|---|---|
| 1 | Bordes + nombres en todas las canchas (3.1) | Pequeño | Siempre se ve de quién es cada campo |
| 2 | Botón ⇅ en Scout, Swipe, cancha grande y dictado (3.2 + 3.5) | Medio | La cancha de la app se ve como la real |
| 3 | Girar sola en cada cambio de lado (3.3) | Pequeño | No hace falta acordarse |
| 4 | Lo que queda del plan del dictado: el jugador manda, palabras de punto/error y chip que se toca | Pequeño-medio | El dictado no guarda aciertos como errores |

Recomendación: **fases 1 y 2 juntas**, luego la 4 y, al final, la 3, después de probar en la cancha cómo se siente.

---

## 5. Archivos que tocaría

| Archivo | Cambio |
|---|---|
| `css/court.css` | `court__half--a/b` con banda y tinte de tokens; `court__team` (etiqueta detrás del fondo); `court--flipped` (giro y textos derechos) |
| `css/voice.css` | Borde por campo en el mapa del dictado |
| `css/stats.css` | Borde en los mapas de calor por zonas (si no sale ya de `court-svg`) |
| `index.html` | Etiquetas de equipo en cada cancha; botón ⇅ en Scout y Swipe; textos |
| `js/ui/court-svg.js` · `js/ui/zone-map.js` · `js/ui/heat-grid.js` | Borde por campo; el mapa del dictado, girado |
| `js/ui/trajectory.js` | Iniciales derechas con la cancha girada |
| `js/ui/court-focus.js` · `#tpl-focus-bar` | Botón ⇅ en la barra de la cancha grande |
| `js/views/scout-view.js` · `js/views/swipe-view.js` | Toque y gesto de pantalla a cancha; nombres en las etiquetas; hoja de Swipe según la pantalla |
| `js/views/rally-voice.js` · `js/core/voice-scout.js` | Zonas en pantalla ↔ cancha (`19 − n`) cuando está girada (+ tests) |
| `js/state/match-store.js` | `courtFlipped` en el partido en curso, guardado y reparado al cargar; girar en cada cambio de lado (fase 3) |
| `js/views/match-actions.js` | Texto del aviso de cambio de lado (fase 3) |
| `js/views/stats-view.js` · `js/views/player-dashboard.js` | Nombres de equipo en sus canchas |
| `js/i18n/es.js` · `en.js` | Textos nuevos (girar, avisos) en los dos idiomas |
| `CLAUDE.md` | Secciones de Scout, Swipe y dictado |

---

## 6. Cómo lo probaría

- Tests del núcleo: conversión de zonas y coordenadas con la cancha girada, y que lo guardado sigue con A arriba.
- En el navegador, a 320, 360, 375 y 390 px, sin scroll horizontal y en los 3 temas:
  - Scout: tocar con la cancha girada y comprobar que en Stats el punto queda en el campo correcto.
  - Swipe: deslizar con la cancha girada y comprobar la propuesta de punto/error.
  - Cancha grande con ⇅.
  - Dictar con la cancha girada.
  - Recargar la página y que siga girada.
  - Girar sola en el cambio de lado.

---

## 7. Preguntas para decidir

1. **¿Borde por dentro de las líneas** (recomendado: las líneas blancas siguen limpias para juzgar dentro/fuera) **o por
   fuera**, como una franja alrededor de cada campo?
2. **¿Nombre del equipo detrás de cada línea de fondo?** Recomiendo que sí, porque no depende sólo del color.
3. **Stats:** ¿siempre con A arriba (recomendado) o también girado?
4. **Girar sola en cada cambio de lado (fase 3):** ¿sí? ¿Y activamos el aviso de cambio de cancha al girar la primera vez?
5. **Marcador de la cancha grande:** con la cancha girada, ¿el equipo de arriba pasa a la izquierda o el marcador se queda
   siempre A - B?
6. **¿También en la Pizarra?** Ya tiene fichas rojas y azules. Propongo dejarla fuera, porque no está ligada a un partido.

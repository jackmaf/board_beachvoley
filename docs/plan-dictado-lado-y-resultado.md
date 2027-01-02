# 🎤 Dictar un punto: lado de la cancha y punto/error

> **Estado:** implementado (2 de enero de 2027). A2, A3 y A4 (el giro) están en `docs/plan-giro-cancha.md`; A1 y B1-B3
> (leer al revés cuando el jugador no cuadra con el origen, palabras nuevas, chip de punto/error que se toca y aviso de lo
> dicho que no cuadra, con «↻ Leer las zonas al revés») se hicieron como fase 4 de ese plan. «Bien» y «mal» quedaron fuera.
> Afecta al diálogo «🎤 Dictar» de Scout y Swipe (`js/core/voice-scout.js` + `js/views/rally-voice.js`).

---

## 1. Qué pasa hoy

La app siempre dibuja la cancha con el **equipo A arriba** (zonas 1-9) y el **B abajo** (10-18). En la cancha real, los
equipos **cambian de lado cada 7 puntos** (5 en el tie-break). La app avisa del cambio, pero el mapa del dictado no se gira.

Cómo decide hoy el dictado:

1. **El equipo** sale del jugador nombrado («Ana» → A).
2. **Punto o error** sale de dónde cae el balón respecto a ese equipo: en el campo rival es punto; fuera o en su propio
   campo es error. Si se dice «punto» o «error», manda lo dicho.

Por eso, cuando el entrenador dicta las zonas tal como ve la cancha real después de un cambio de lado, **un acierto se
guarda como error**. Resultados reales del código actual (Ana es del equipo A):

| Frase | Lo que guarda hoy | Problema |
|---|---|---|
| «Ana ataque del 8 al 14» | ✔ Punto | Bien (A arriba) |
| «Ana ataque del 14 al 8» (cancha real girada) | ✖ **Error**, cayó en su propio campo | Era un acierto; sólo sale un aviso de que la zona 14 es del otro equipo |
| «Ana ataque del 14 al 8 **acierto**» | ✖ **Error** | No conoce la palabra «acierto» |
| «Ana ataque del 14 al 8 punto» | ✔ Punto | El resultado es el correcto, pero la flecha queda dibujada al revés (de campo B a campo A), así que las trayectorias y el mapa de calor de Stats quedan mal |
| «Ana ataque del 8 al 14 **mala**» | ✔ **Punto** | No conoce «mala» |
| «Ana ataque del 8 al 14 fuera, **tocó el bloqueo**» | ✖ **Error** | Un balón que toca el bloqueo y sale es punto del atacante |

En el diálogo, el chip «✔ Punto · cayó en campo rival» sólo informa: con «✔ Registrar» no hay forma de darle la vuelta sin
pasar por «✏️ Revisar».

---

## 2. Propuesta

Dos problemas distintos, con arreglos que se complementan:

- **A. El lado de la cancha:** que la app sepa que la cancha está girada.
- **B. Punto o error:** poder decirlo o cambiarlo con un toque aunque las zonas digan otra cosa.

### A1. Que mande el jugador: girar solo cuando es evidente ⭐

Un jugador **nunca golpea desde el campo rival**. Si el entrenador nombra a Ana (A) y el origen está en el campo de B, lo
más probable es que esté leyendo la cancha girada. En ese caso la app:

- gira las dos zonas 180° (zona *n* → *19 − n*: 14 → 5, 8 → 11), igual que ya hace Stats con las trayectorias del torneo;
  así se conservan la izquierda y la derecha de cada equipo;
- pone en «Lo entendido» una nota: «↻ Leí la cancha girada: Ana juega en el campo de Tiburones», con un botón
  «Dejarlo como lo dije»;
- calcula punto/error con las zonas ya giradas: «Ana ataque del 14 al 8» pasa a guardarse como punto (del 5 al 11).

Con **una sola zona** (sólo la caída) no se puede saber: una caída en su propio campo puede ser un error de verdad (balón
a la red, mala recepción). Para eso está A2.

### A2. Botón «⇅ Girar cancha» en el diálogo ⭐

- Junto al mapa, un botón que dibuja a **B arriba y A abajo**, como se ve la cancha real después del cambio de lado.
- **Los números se quedan en su sitio en la pantalla** (1-9 siempre arriba, 10-18 siempre abajo). El entrenador dice lo que
  ve; lo que cambia son los nombres de los equipos a cada lado del mapa.
- Por dentro se guarda todo como siempre, con A arriba (coordenadas giradas 180°), así que Stats, trayectorias, mapa de calor
  y jugadas del partido no cambian.
- La app recuerda el giro durante el partido. La frase guardada lleva una marca `flipped` para que sus números sigan
  cuadrando con lo que se dijo.

### A3. Seguir solos los cambios de lado

La app ya detecta cada cambio de lado (`outcome.sideChange`). Con el aviso de cambio de cancha activado, el mapa del dictado
se giraría solo en cada cambio, y el aviso lo diría: «🔄 ¡Cambio de lado! El mapa del dictado también se giró». Al empezar
cada set, el entrenador lo deja como lo ve con «⇅».

- Sólo funciona si el aviso de cambio de cancha está activado (viene desactivado por defecto).
- En 6×6 el cambio es entre sets y en el set decisivo al llegar a 8: habría que confirmar cómo lo quieres allí.

### A4. Girar también la cancha de Scout y Swipe (más grande, opcional)

El mismo problema existe al **tocar** la cancha en Scout o **deslizar** en Swipe: siempre está A arriba. Con A2 y A3
hechos, se podría aplicar el mismo giro a esas canchas (marcadores, flechas, cancha grande). Es el cambio más grande porque
toca todas las capas que dibujan sobre la cancha. Lo dejaría para después de probar A1-A3.

### B1. Más palabras para el resultado ⭐

| Idea | Palabras nuevas |
|---|---|
| Acierto | acierto, acertó, anota, anotó, buena, bueno, kill, good |
| Error | mala, malo, pierde, perdió, erró, se equivocó, bad, miss, missed |
| Toque de bloqueo (punto del atacante aunque caiga fuera) | «tocó / toca el bloqueo», «block out», «tapa y fuera» |

«Bien» y «mal» sueltas dan más dudas («bien al fondo», «mal colocada»). Propongo dejarlas fuera, salvo que quieras
incluirlas.

### B2. Cambiar punto/error con un toque ⭐

El chip «✔ Punto · cayó en campo rival» pasa a ser un **botón**: un toque lo cambia a «✖ Error (cambiado a mano)» y otro lo
devuelve. Con eso, «✔ Registrar» guarda lo que se ve, sin pasar por «Revisar».

### B3. Avisar cuando no cuadra

Si lo dicho y las zonas se contradicen (se dijo «punto» y la caída está en su propio campo), un aviso con acción: «Dijiste
punto, pero cae en el campo de Ana. ¿La cancha está girada? [⇅ Girar]».

---

## 3. Fases sugeridas

| Fase | Qué | Esfuerzo | Resuelve |
|---|---|---|---|
| 1 | A1 (girar cuando el origen está en el campo rival) + B1 (palabras) + B2 (chip que cambia punto/error) + B3 (aviso) | Pequeño-medio | Los 5 casos de la tabla, sin tocar nada fuera del dictado |
| 2 | A2: botón «⇅ Girar cancha» recordado durante el partido | Medio | Dictar sólo la caída con la cancha girada |
| 3 | A3: girar solo en cada cambio de lado | Pequeño | No tener que acordarse de girar |
| 4 | A4: girar también la cancha de Scout y Swipe | Grande | Tocar y deslizar con la cancha como se ve |

Recomendación: **fases 1 y 2 juntas**. Con ellas ya no se guarda un acierto como error, y se puede corregir todo desde el
propio diálogo.

---

## 4. Archivos que tocaría

| Archivo | Cambio |
|---|---|
| `js/core/voice-scout.js` | `mirrorZone(n)`; en `resolve`, girar si el origen está en el campo rival (y la opción `flipped`); palabras nuevas; razón `block-out`; código de aviso `resultMismatch`; `sanitizeVoice` con `flipped` |
| `tests/voice-scout.test.js` | Los casos de la tabla, el giro con y sin jugador, saque girado, fuera y red girados, palabras nuevas |
| `js/ui/zone-map.js` | Dibujar el mapa girado: mismos números en pantalla, equipos cambiados |
| `js/views/rally-voice.js` | Botón «⇅ Girar», chip de punto/error que se toca, nota «Leí la cancha girada» y «Dejarlo como lo dije» |
| `js/state/match-store.js` | Recordar el giro del partido (y girarlo en cada cambio de lado, fase 3) |
| `js/views/match-actions.js` | Texto del aviso de cambio de lado (fase 3) |
| `index.html`, `css/voice.css` | Botón y estado del chip (BEM, tokens, sin scroll a 320 px) |
| `js/i18n/es.js`, `en.js` | Textos nuevos en los dos idiomas |
| `CLAUDE.md` | Sección 6.1 bis / 6.1 ter |

---

## 5. Límites

- A1 sólo se activa con jugador (o equipo) nombrado **y** zona de origen. Con sólo la caída hace falta A2.
- Los puntos ya guardados no se corrigen solos. Se podría añadir más adelante un «girar este punto» en la bitácora.
- En la fase 3, si en un entrenamiento no se cambia de lado, hay que tener el aviso apagado (o girar a mano).

---

## 6. Preguntas para decidir

1. **¿Los números siguen a la pantalla o al equipo?** Recomiendo que sigan a la pantalla (arriba siempre 1-9), porque es lo
   que ves. La otra opción es que la zona 1 sea siempre el fondo de A, esté donde esté.
2. **¿El giro se recuerda en el partido** (sobrevive a recargar la página) **o sólo mientras la app está abierta?**
3. **¿Fase 3 (girar solo en cada cambio de lado)?** Necesita el aviso de cambio de cancha activado.
4. **¿Fase 4 (girar también la cancha de Scout y Swipe)** ahora o más adelante?
5. **¿Incluimos «bien» y «mal»** como palabras de acierto y error?

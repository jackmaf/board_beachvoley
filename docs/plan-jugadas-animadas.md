# 🏐 Plan: jugadas animadas en la Pizarra

> Análisis de la pizarra 3D de FELTRAINER (`pizarra3d.feltrainer.workers.dev`) y propuesta de qué integrar en Voley Scout.
> Fecha: 23-12-2026 · Estado: fases 1 a 3 hechas (01-01-2027, en 2D sobre la Pizarra). De la fase 5, hechas las jugadas
> propias (editor en la Pizarra) y la repetición de los rallies del partido en Stats (ver `docs/plan-simular-jugadas-stats.md`).
> Pendientes: fase 4, el resto de la 5 (glosario, IA, vídeo) y la 6.

---

## 1. Qué hace la página

Es un solo archivo HTML de FELTRAINER («Beach Volley 3D»), hecho con **Three.js r160** y **Tailwind**, los dos cargados por CDN.
Trae **5 jugadas fijas** en el código, de 7 segundos cada una:

| # | Jugada | Secuencia |
|---|---|---|
| 1 | Ataque K1 | Saque flotante → recepción → colocación → remate en diagonal |
| 2 | Defensa K2 | Remate rival → bloqueo y defensa → colocación → shot en diagonal corta |
| 3 | Saque y bloqueo directo | Saque entre los receptores → colocación → remate contra el bloqueo |
| 4 | Shot a la línea | Saque → recepción → colocación a la banda → shot bombeado paralelo a la línea |
| 5 | Salida de bloqueo (pull) | Saque → colocación → el bloqueador sale de la red → remate al fondo por el centro |

### Cómo está hecha cada jugada

- **Fotogramas clave:** en cada instante (0 s, 2 s, 4,1 s…), dónde está cada jugador, qué hace (pose) y dónde está el balón.
  Entre fotogramas la posición se interpola.
- **Tipo de arco del balón** en cada tramo: remate tenso, bombeado bajo, medio o alto, o recto. Si el tramo cruza la red,
  sube el arco lo necesario para pasarla.
- **Fases** («1. SAQUE FLOTANTE Y RECEPCIÓN», «2. COLOCACIÓN», «3. ATAQUE DIAGONAL») y **subtítulos** que explican lo que pasa,
  cada uno con su inicio y su fin.
- **Contactos:** un destello en cada toque del balón.

El resto es el reproductor y la escena 3D. **No guarda nada y no deja crear jugadas.**

### Funciones de la página

- Reproductor: play/pausa, barra para arrastrar, velocidad 0,5× / 1× / 1,5×, reiniciar y bucle.
- Botón «Texto» para ocultar fases y subtítulos.
- Trayectoria del balón en modo «Línea», «Estela» u «Off».
- Sombra del balón en el suelo y línea punteada que marca su altura.
- Cámaras: TV/Iso, Aérea 2D y Red. Rotar con 1 dedo, zoom y desplazar con 2.
- Muñecos articulados con 7 poses: listo, saque, recepción, colocación, remate, bloqueo y plancha. Miran siempre al balón.
- Mantener pulsado un jugador (300 ms) para moverlo; el balón ajusta sus toques a la nueva posición.
- Aviso de gestos y botones de cámara que se ocultan solos.

---

## 2. Elementos que podemos integrar

| # | Elemento | Cómo encaja en la app | Esfuerzo |
|---|---|---|---|
| 1 | **Biblioteca de jugadas básicas explicadas** | Modo «▶️ Jugadas» dentro de la Pizarra | Medio |
| 2 | Fases y subtítulos sincronizados, con botón para ocultarlos | Texto HTML sobre la cancha, en ES/EN y legible por lector de pantalla | Bajo |
| 3 | Reproductor: play/pausa, barra, velocidad 0,5×–1,5×, reiniciar, bucle | Como el «Play» de la línea de tiempo de Stats | Bajo |
| 4 | Balón con altura: arco según el golpe (remate tenso, colocación bombeada, recepción alta), que siempre pasa la red, con sombra en el suelo | Lógica pura en `core/`, con tests | Medio |
| 5 | Trayectoria en modo «Línea / Estela / Off» | Ya tenemos `ui/trajectory.js` | Bajo |
| 6 | Destello en cada contacto con el balón | Un anillo SVG | Bajo |
| 7 | Mover un jugador a mitad de jugada y que el balón se ajuste («¿y si el defensor estuviera aquí?») | Las fichas de la Pizarra ya se arrastran | Medio |
| 8 | Jugadores que miran al balón | Una flecha en la ficha | Bajo |
| 9 | Qué gesto hace cada jugador (saque, recepción, colocación, remate, bloqueo, plancha) | En 2D, el emoji y el color del gesto que ya usamos (`skill-chip`); en 3D, muñecos con poses | Bajo (2D) / Alto (3D) |
| 10 | Cámaras TV, aérea y red; muñecos articulados | Sólo si hacemos vista 3D | Alto |

### Ideas que salen de juntarlo con lo que ya tiene la app

La página no tiene ninguna de estas:

- **Glosario conectado a Stats:** junto a «Side-out %», un «▶️ ¿Qué es?» que abre la jugada K1; junto a «Break point %», la K2.
- **Modo pregunta:** la jugada se para antes del ataque, pide «toca dónde atacarías» y luego muestra la solución.
  Sirve para entrenar la lectura de juego.
- **Rallies reales en la pizarra:** los puntos anotados en Swipe ya guardan dónde se golpeó (`origen`) y dónde cayó
  (`coordenadas`); un botón «Ver en la pizarra» los animaría.
- **Jugadas propias:** en la Pizarra, «📸 Añadir paso» guarda dónde están las fichas como un fotograma y el reproductor
  anima de un paso a otro. Se guardan por modalidad y entran en la copia de seguridad.
- **La IA recomienda jugadas de la biblioteca** (por ejemplo «usa el shot a la línea») según las zonas de caída del rival.
- **Exportar la jugada como vídeo** (WebM) para mandarla por WhatsApp.

---

## 3. Decisión de fondo: primero 2D animado, el 3D después si hace falta

### Recomendación: animación 2D sobre la Pizarra

Con SVG y la misma cancha de `ui/court-svg.js`:

- Funciona abriendo el archivo directamente (`file://`), sin conexión y con los 3 temas, sin añadir dependencias.
- La altura del balón se nota con la sombra separada del balón y con su tamaño.
- Ofrece casi todo el valor para enseñar: fases, subtítulos, trayectorias y mover fichas.

### Costes del 3D

- Desde la versión r160, Three.js sólo se distribuye como módulo ES, y eso choca con la forma en que está hecha la app
  (módulos IIFE abiertos desde `file://`). Las salidas son cargarlo del CDN, que exige conexión, o quedarse en una versión vieja.
- Pesa más de 600 KB y gasta batería en el móvil.

### Cómo no cerrarse la puerta

Si guardamos las jugadas **en metros y con altura**, esos mismos datos sirven más adelante para un botón opcional «Ver en 3D».

### Licencia y marca

La página es de FELTRAINER y no muestra licencia. **No copiamos su código, sus textos ni su marca.** Las jugadas en sí
(K1, K2, pull, shot) son conocimiento común del deporte: las escribimos con nuestras coordenadas y nuestros textos.

---

## 4. Plan por fases

| Fase | Qué | Resultado |
|---|---|---|
| 1 | **Motor de jugadas** (`core/plays.js` + tests) | Formato de una jugada, animación de posiciones, arco del balón que pasa la red (2,24 m femenino / 2,43 m masculino) y qué fase y subtítulo tocan en cada instante |
| 2 | **Reproductor en la Pizarra** | Selector de jugadas, fichas y balón animados con sombra, trayectoria, destello, controles y subtítulos. Con la pantalla completa que ya existe, probado a 320 px |
| 3 | **Biblioteca inicial (playa 2×2)** | 8 jugadas en ES/EN: las 5 de la página, más diagonal corta (cut shot), señal de bloqueo línea/diagonal y saque a la zona de conflicto (entre los dos receptores) |
| 4 | **Interacción** | Mover fichas a mitad de jugada y modo pregunta |
| 5 | **Conexiones** | Glosario desde Stats, rallies de Swipe, jugadas propias, IA y vídeo |
| 6 | **Vista 3D (opcional)** | Cámaras y muñecos articulados |

**Con las fases 1 a 3 ya se tiene la explicación de jugadas básicas.** Las fases 4 a 6 se pueden decidir después.

### Archivos que tocaría (fases 1 a 3)

| Archivo | Cambio |
|---|---|
| `js/core/plays.js` (nuevo) | Biblioteca de jugadas e interpolación, sin DOM |
| `tests/plays.test.js` (nuevo) | Interpolación, paso de la red, fase y subtítulo activos, jugadas válidas |
| `js/views/board-view.js` | Modo «Jugadas» y reproductor |
| `css/board.css` | Controles, subtítulos, sombra, destello (BEM y tokens) |
| `index.html` | Marcado del modo «Jugadas» en `#vista-pizarra` |
| `js/i18n/es.js` · `en.js` | Nombres, fases y subtítulos de cada jugada |
| `CLAUDE.md` | Sección de la Pizarra y guía rápida |

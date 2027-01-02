# 🎤 Propuesta: dictar los puntos por voz en Swipe

> Fecha: 01-01-2027 · Estado: fase 1 hecha (01-01-2027). Cambio pedido por el usuario: el mapa numerado va en un
> **diálogo** («🎤 Dictar») y no encima de la cancha de Swipe, así que no hay botón 🔢. En el diálogo también se pueden tocar
> las zonas, y «✔ Registrar» apunta el punto sin pasar por la hoja. Decisiones: números del 1 al 18 seguidos, confirmar con
> un toque, 9 zonas por campo, el punto guarda la frase (`voice`). El buscador de jugadores es propio de
> `core/voice-scout.js`, que reconoce nombres por sonido; no se sacó de `ai-plays.js`. Pendientes: fases 2 a 5 (la
> bitácora de Stats aún no muestra el 🎤). Después, a petición del usuario, el mismo diálogo se abre también desde el
> **Scout clásico** (`views/rally-voice.js`, antes `swipe-voice.js`) y Config tiene su propio dictado para configurar el
> partido hablando (`core/voice-config.js`, ver CLAUDE.md 6.1 ter y 6.16).
> Sigue la línea de «🎤 Dictar con IA» de la Pizarra (commit `f7c5d8c`), pero sin pasar por la IA (ver 5).

**La idea:** en Swipe, pulsar 🎤 y decir quién hizo la jugada, desde dónde y hasta dónde fue, y con qué gesto:
«**Ana, ataque del 8 al 14**». Para no tener que hablar de coordenadas ni de «la izquierda de quién», al pulsar 🎤 la
cancha se llena de **números grandes por zonas**: se mira la cancha y se dicen dos números. La app dibuja la flecha y
abre la hoja de siempre con todo marcado. Un toque en ✔ registra el punto.

---

## 1. La cancha numerada

Cada campo se divide en **3 × 3 zonas** (en playa 2,67 m de lado; en piso 6×6 son 3 × 3 m). Son **números del 1 al 18
que bajan por la pantalla** como se lee: del 1 al 9 el campo de arriba (A) y del 10 al 18 el de abajo (B).

```
              Tiburones (A)
        ┌────────┬────────┬────────┐   ← fondo de A
        │   1    │   2    │   3    │
        ├────────┼────────┼────────┤
        │   4    │   5    │   6    │
        ├────────┼────────┼────────┤
        │   7    │   8    │   9    │
        ╞════════╪══ RED ═╪════════╡
        │  10    │  11    │  12    │
        ├────────┼────────┼────────┤
        │  13    │  14    │  15    │
        ├────────┼────────┼────────┤
        │  16    │  17    │  18    │
        └────────┴────────┴────────┘   ← fondo de B
               Delfines (B)
```

**Por qué así:**
- **Pocos números:** 18 se leen bien en la cancha normal de Swipe (150 px de ancho en un móvil de 375 px, zonas de 50 px).
  En «cancha grande» (⛶) las zonas miden casi 100 px.
- **Sin «izquierda o derecha de quién»:** en la cancha del móvil la izquierda de A es la derecha de B. Con números no
  importa: cada zona tiene un solo nombre.
- **Son las mismas zonas que ya usa la app:** «🧩 Jugadas tipo» y la IA de Config agrupan por red / medio / fondo ×
  izquierda / centro / derecha (`aiCoach.landingZone`), o sea, por estas mismas celdas. Lo dictado cae justo en ellas.
- **Fuera del campo no hacen falta más números**, bastan dos palabras (ver 2): «**fuera**» y «**red**». El saque se
  entiende solo: «saque del 17» sale de detrás del fondo de B, en la columna del 17.

**Cómo se ve:**
- Los números salen al pulsar 🎤 (semitransparentes, con borde para que se lean sobre la arena en los 3 temas).
- Un botón **🔢** los deja fijos, para aprenderlos o para dictar seguido.
- Al entender la frase, la zona de origen se tiñe de violeta y la de caída de verde azulado. Son los colores de «dónde se
  golpea / dónde cae» del mapa de calor de Stats (tokens `--heat-origin-*` / `--heat-landing-*`). Nunca rojo ni azul,
  que son los equipos.

---

## 2. Qué se puede decir

El orden de las palabras da igual. Lo que no se diga lo propone la app como hoy, con las reglas de `swipeScout.suggest`.

| Frase | Lo que entiende la app |
|---|---|
| «Ana, ataque del 8 al 14» | Ana · 💥 Ataque · de la zona 8 a la 14 · **punto** (cae en campo rival) |
| «Ana ataque 8 14» | Lo mismo: dos números seguidos son desde y hasta |
| «Saque de Juan del 17 al 5, ace» | Juan · 🏐 Saque · sale de detrás del fondo de B (columna del 17) · cae en el 5 · punto |
| «Pedro remata del 11 al 2 fuera» | Pedro · Ataque · **error**: la flecha del 11 al 2 se alarga hasta 1 m fuera de la cancha |
| «Ana, shot del 9 a la red» | Ana · Toque (shot) · **error**: cae en su lado, pegado a la red |
| «Luis levanta del 12 al 6» | Luis · Dedos (levante = colocación) · cae en campo rival → punto |
| «Lucía bloquea del 8 al 11» | Lucía · 🧱 Bloqueo · punto |
| «ataque del 8 al 14» (sin jugador) | La hoja se abre con todo y falta tocar al jugador, como hoy |
| «Ana, ataque al 14» (un solo número) | Se toma como dónde cayó. Queda sin origen, como un punto del Scout clásico |

**Palabras que reconoce** (en español y en inglés, sea cual sea el idioma de la app):
- **Jugador:**
  - el nombre completo, el nombre o el apellido;
  - «A1» / «a uno»;
  - en piso, «dorsal 7» o «número 7». El número solo se confundiría con una zona.
- **Gesto:** los sinónimos que ya entiende la Pizarra (`SKILL_ALIASES` de `ai-plays.js`):
  - saque / serve;
  - remate / ataque / spike;
  - levante / colocación / set;
  - recepción / pass;
  - shot / toque / finta;
  - cobra / garrita;
  - bloqueo / block.
- **Resultado:**
  - «punto», «error»;
  - «ace» (saque + punto);
  - «fuera» / «out» (error, cae fuera);
  - «red» / «net» (error, se queda en su campo).
- **Zonas:** «del 8 al 14», «desde el 8 hasta el 14», «de 8 a 14», «zona 8 … zona 14», «from 8 to 14».

**Correcciones automáticas**, porque el reconocimiento de voz se equivoca de forma previsible:
- **Números en letra:** «del ocho al catorce», «dieciséis», «diez y seis», «fourteen» → 8, 14, 16, 14.
- **«-teen» / «-ty» en inglés:** «sixty» → 16 y «fifty» → 15, porque no hay zonas por encima de 18.
- **Nombres parecidos:** se comparan sin tildes y por sonido (b/v, ll/y, c/z/s, h muda, j/g). Así «Yeison» encuentra a
  «Jeison» y «Balentina» a «Valentina». Si dos jugadores se parecen igual, se pregunta con la hoja.
- **Lo que no cuadra se avisa en la hoja y no se inventa:**
  - «la zona 14 es del campo de Delfines, pero Ana juega en Tiburones»;
  - «no hay zona 25».

---

## 3. Cómo se usa

```
┌─ Swipe ─────────────────────────────────────┐
│ Tiburones 12 🏐 · 9 Delfines    [🎤] [🔢] [⛶] │
│ 🎤 «Ana, ataque del 8 al 1…»   ← texto en vivo │
│                                             │
│        (cancha con los números 1-18,        │
│         flecha del 8 al 14)                 │
│                                             │
├─ 🎤 «Ana, ataque del 8 al 14» ──────────────┤
│ ✔ Punto  ✖ Error          Cae en campo rival │
│ 🏐 Saque  💥 Ataque ✓  🧱 Bloqueo  …          │
│ 📥 Recepción de Delfines: Luis 3·2·1·0 …     │
│ 👤 [ Ana ✓ ]  [ Lucía ]                      │
│ [ ✔ Registrar · Ana · Ataque · punto ]       │
└─────────────────────────────────────────────┘
```

1. **Pulsar 🎤** (también en la barra de «cancha grande»): salen los números y la app escucha una frase. Se para sola al
   callar o al pulsar otra vez. Reutiliza `voiceInput.dictate` de la Pizarra (texto provisional y arreglo de Android).
2. **Decir la jugada.** Arriba se ve lo que va oyendo.
3. **La app interpreta** la frase, dibuja la flecha y abre la hoja de Swipe con todo marcado. El jugador entendido lleva
   un aro y aparece un botón **«✔ Registrar · Ana · Ataque · punto»**. También se registra con Enter.
4. **Si algo está mal, se corrige con un toque**, igual que hoy: punto/error, gesto, «Fue el otro equipo», recepción.
   Tocar a otro jugador registra con ese jugador.
5. **Si falta un dato**, la hoja lo dice («Falta dónde cayó») y se completa:
   - tocando la cancha;
   - o pulsando 🎤 otra vez y diciendo sólo lo que falta («al 14 fuera»).

**Voz y dedo se complementan** (fase 2): se desliza la flecha con el dedo y se dice sólo «Ana, shot». La voz rellena la
hoja abierta y registra.

---

## 4. Qué se guarda

El punto es el mismo que hoy. Stats, trayectorias, mapas, jugadas del partido y jugadas tipo funcionan sin cambios.

| Dato | Valor |
|---|---|
| `coordenadas` (caída) | Centro de la zona. Con «fuera», 1 m fuera siguiendo la flecha. Con «red», 0,5 m antes de la red en su campo |
| `origen` | Centro de la zona. Si es un saque, detrás de la línea de fondo, en la columna de esa zona |
| `voice` (nuevo, opcional) | `{ text: "Ana, ataque del 8 al 14", from: 8, to: 14 }`: la bitácora de Stats muestra un 🎤 con la frase y se sabe que la posición es por zonas, no exacta |

---

## 5. Decisiones técnicas

- **Sin IA, interpretación local:**
  - En la Pizarra tiene sentido pasar por un asistente: una jugada entera es compleja y no hay prisa.
  - Aquí es una frase corta con pocas piezas (jugador, gesto, dos números, resultado), y en un partido hay que registrar
    en menos de un segundo, a veces en una playa sin cobertura.
  - Un intérprete propio, puro y con tests, lo hace al instante. Nada sale del dispositivo, salvo el audio que el navegador
    manda a su servicio de voz (igual que el 🎤 de los nombres).
- **Módulo puro nuevo `core/voice-scout.js`** (sin DOM, probado con Node):
  - `zones(modalidad)` devuelve las 18 zonas en % de la cancha (las dos canchas son 1:2, así que sirve para playa y piso);
  - `parse(texto, { config })` devuelve `{ playerId, skill, result, out, net, from, to, warnings }`;
  - `toCoords(...)` devuelve origen y caída en %, y lo demás sale de `swipeScout.suggest`, como si se hubiera deslizado.
- **Se reutiliza lo que ya existe:**
  - `SKILL_ALIASES` / `toSkill` de `ai-plays.js`;
  - el buscador de jugadores de `ai-plays.js` (ids, nombres, «a 1»), que pasaría a un módulo común para que lo usen los dos;
  - `voiceInput.dictate`, con un modo nuevo de «una frase» que se para solo;
  - la hoja, la capa de trayectorias y `registerAction` de Swipe.
- **Rejilla en su propia capa SVG** (`ui/zone-grid.js`), sobre la cancha y sin eventos, así que deslizar sigue
  funcionando con los números a la vista.

---

## 6. Limitaciones que hay que decir claramente

- **Navegadores:**
  - Dictar funciona en Chrome, Edge y Safari. En Firefox no: el botón no aparece, como pasa con los nombres.
  - En Chrome el reconocimiento de voz necesita conexión. Lo único local es la interpretación.
- **Ruido:** con viento o público el reconocimiento falla más. Se recomienda un manos libres o un micrófono de solapa, y
  «pulsar para hablar» en vez de escuchar todo el rato.
- **Precisión por zonas:** la posición es el centro de una zona de 2,67 m, no el punto exacto. En el mapa de calor por
  m² lo dictado se concentra en los centros de zona, y la bitácora lo marca con 🎤.
- **No siempre es más rápido que deslizar:** dictar lleva 2-3 s, y un usuario con práctica desliza en uno. Sirve para
  anotar sin mirar la pantalla, con el móvil en un trípode o cuando cuesta acertar con el dedo.
- **No se puede «enseñar» palabras al reconocedor** (Chrome ignora las gramáticas de la Web Speech API). Por eso las
  correcciones se hacen después: números en letra, «-teen/-ty» y nombres por sonido.
- **En inglés «two» y «to» suenan igual:** «from two to fourteen» puede llegar como «from to to 14». Se recomienda decir
  «zone 2 … zone 14».

---

## 7. Plan por fases

| Fase | Qué | Resultado | Esfuerzo |
|---|---|---|---|
| 1 | **Cancha numerada + intérprete + 🎤** | Pulsar, decir «Ana, ataque del 8 al 14», ver la flecha y registrar con ✔. También en «cancha grande» | Medio |
| 2 | **Voz y dedo juntos** | Deslizar y decir sólo quién y qué; recepción por voz («recibe Luis con 2»); completar lo que falte con otra frase; 🎤 en la bitácora de Stats | Bajo-medio |
| 3 | **Manos libres** (opcional) | Escucha continua: cada frase se registra tras 3 s con cuenta atrás visible; «cancelar» la anula; «deshacer» y «tiempo muerto Tiburones» también por voz | Medio |
| 4 | **Rejilla fina** (opcional) | 16 zonas por campo (2 × 2 m, números 1-32) para quien quiera más precisión en el mapa de calor | Bajo |
| 5 | **Dictar en lote** (opcional) | Después del partido, dictar o pegar varios puntos seguidos («siguiente…»); si el intérprete local no entiende alguno, pasarlo por la IA como en la Pizarra | Medio |

**Recomendación:** la fase 1 sola ya cubre lo pedido. La 2 es la que más tiempo ahorra en un partido real. La 3
conviene probarla antes en la playa: escuchar todo el rato gasta batería y capta conversaciones.

### Archivos que tocaría (fases 1 y 2)

| Archivo | Cambio |
|---|---|
| `js/core/voice-scout.js` (nuevo) | Zonas, números en letra, jugador (nombre, sonido, A1, dorsal), gesto, resultado, fuera/red/saque → coordenadas |
| `tests/voice-scout.test.js` (nuevo) | Frases en ES y EN, números en letra, «-teen/-ty», nombres parecidos, dorsales, fuera, red, ace, saque, datos que faltan, avisos, zonas en playa y piso |
| `js/core/ai-plays.js` | El buscador de jugadores pasa a un módulo común (sin cambios para la Pizarra) |
| `js/ui/voice-input.js` | Modo «una frase» (se para solo al callar) |
| `js/ui/zone-grid.js` (nuevo) | Capa SVG con los números; resaltar origen y caída |
| `js/views/swipe-voice.js` (nuevo) | Botones 🎤 y 🔢, texto en vivo, interpretar y pasar a la hoja |
| `js/views/swipe-view.js` | La hoja acepta lo dictado (jugador propuesto, «✔ Registrar», avisos); tocar la cancha completa la caída que falte |
| `js/state/match-store.js` | `registerAction` guarda `voice` |
| `js/ui/court-focus.js` · `index.html` | 🎤 en la barra de «cancha grande» y en la de Swipe; línea de texto en vivo; línea «lo entendido» en la hoja |
| `css/court.css` · `css/swipe.css` | Bloques `zone-grid` y `swipe-voice` (BEM y tokens, 3 temas, sin scroll horizontal a 320 px) |
| `js/i18n/es.js` · `en.js` | Textos `swipeVoice.*` |
| `js/views/stats-view.js` | 🎤 con la frase en la bitácora (fase 2) |
| `tests/load-core.js` · `CLAUDE.md` | Cargar el módulo nuevo; documentar la función |

---

## 8. Preguntas para decidir

1. **Numeración:** ¿1 a 18 seguida, que baja por la pantalla (recomendada), o la profesional de 1 a 9 en cada campo vista
   desde cada equipo? La profesional usa los mismos números en los dos campos, así que obliga a decir «del rival» o «de
   su campo».
2. **Confirmar:** ¿un toque en ✔ desde el principio (recomendado), o registrar solo tras 3 s ya en la fase 1?
3. **Tamaño de zona:** ¿bastan 9 zonas por campo o quieres la rejilla fina (16) desde el principio?
4. **Guardar la frase** dictada en el punto para verla en la bitácora: ¿sí (recomendado) o no?
5. **¿Llevarlo también al Scout clásico?** Allí sólo haría falta la caída: «Ana, ataque al 14».

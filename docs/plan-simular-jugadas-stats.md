# 🎬 Propuesta: simular en Stats las jugadas del partido

> Fecha: 01-01-2027 · Estado: fases 1, 2 y 4 hechas; de la 3, la repetición encadenada (01-01-2027). Pendientes: tocar una
> flecha de «Trayectorias» para abrir ese punto, el «Resumen» de destacados (fase 3) y las fases opcionales 5 y 6. Decisiones:
> el tramo estimado de un break point se dibuja discontinuo y translúcido; «¿quién sacó?» queda para la fase 6.
> Continúa [plan-jugadas-animadas.md](plan-jugadas-animadas.md) (fases 1 a 3 hechas: modo «🎬 Jugadas» de la Pizarra).

**La idea:** convertir los puntos anotados en Scout y Swipe en jugadas animadas, con el mismo reproductor de la Pizarra.
Se podría repetir cualquier punto, ver un set seguido como una repetición de TV y descubrir las **jugadas tipo** de cada
dupla: cómo gana sus puntos y dónde falla.

---

## 1. Qué sabemos de cada punto, y qué no

| Dato | Campo guardado | Scout | Swipe | Marcador Vivo |
|---|---|---|---|---|
| Quién terminó el rally | `equipo`, `jugadorId` | ✅ | ✅ | sólo el equipo |
| Punto o error | `tipoAccion` | ✅ | ✅ | sólo quién gana |
| Gesto final (ataque, shot, saque…) | `actionDetail` | ✅ | ✅ | ❌ |
| Dónde cayó el balón | `coordenadas` | ✅ | ✅ | ❌ |
| Desde dónde se golpeó | `origen` | ❌ | ✅ | ❌ |
| Qué equipo sacó | `servingTeam` | ✅ | ✅ | ✅ |
| Quién recibió y con qué nota (0-3) | `reception` | opcional | opcional | ❌ |
| Marcador, set y segundo | `marcadorMomento`, `setNumber`, `matchSecond` | ✅ | ✅ | ✅ |

**No se guarda:** qué jugador sacó, los toques intermedios (colocación, defensas), dónde estaba cada jugador ni cuántas
veces cruzó el balón la red.

Por eso no sería una repetición exacta, sino una **reconstrucción**:
- lo anotado se dibuja exacto: caída, origen, gesto, jugador y recepción;
- el resto se completa con lo típico del vóley playa;
- en pantalla siempre se distingue lo anotado de lo estimado.

**Calidad de cada punto** (se muestra como una insignia):

| | Cuándo | Qué es real |
|---|---|---|
| 🟢 Completa | Anotado en Swipe | Origen y caída de la acción final (más la recepción, si se anotó) |
| 🟡 Parcial | Anotado en Scout | Sólo dónde cayó: la dirección del golpe final se estima |
| ⚪ Sin jugada | Marcador Vivo y tiempos muertos | Nada que dibujar: sale en la lista, pero sin animación |

---

## 2. Cómo se reconstruye un rally

Un módulo puro nuevo, `core/rally-replay.js`, convierte un punto en una jugada **con el mismo formato que las de la
Pizarra**. Así se reutilizan el reproductor y `plays.validate()`: cada rally reconstruido es físicamente posible.

1. **Saque:** lo hace el equipo `servingTeam`, desde detrás de su línea de fondo.
   - En playa los dos compañeros sacan por turnos cada vez que su equipo recupera el saque, así que el sacador se deduce
     por alternancia. Es un dato estimado: en un set puede salir cambiado, porque no se anota quién sacó primero.
2. **Recepción:**
   - Si se anotó, el receptor y la nota son reales, y la nota decide dónde queda el pase:
     - 3 → a 1,5 m de la red, en el centro;
     - 2 → a unos 3 m;
     - 1 → lejos o pegado a la banda;
     - 0 → ace o balón que pasa directo al otro campo.
   - Si no se anotó, se usa lo típico en playa: **quien recibe es quien ataca** y su compañero coloca.
3. **Colocación:** la hace el compañero del receptor, cerca de la red (siempre estimada).
4. **Acción final:** va del `origen` a la caída (`coordenadas`) con el arco de su gesto (el mismo `SKILL_ARC` de la
   Pizarra).
   - Sin origen (Scout), se estima según el gesto:
     - saque → detrás de la línea de fondo;
     - ataque o shot → a 1 m de la red;
     - bloqueo → en la red, frente a la caída.
5. **Según cómo termina el rally:**

| Caso | Cómo se arma | Fidelidad |
|---|---|---|
| **Side-out** (gana el que recibe, con su acción) | saque → recepción → colocación → ataque final | Alta |
| **Ace** (saque + punto) | saque directo a la caída; el receptor se lanza (nota 0, si se anotó) | Alta |
| **Error de saque** | saque a la caída (fuera) o a la red (si cayó en su propio campo) | Alta |
| **Error tras recibir** | saque → recepción → colocación → ataque que cae fuera o en la red | Alta |
| **Break point** (gana el que sacó, con su acción) | saque → recepción → colocación → ataque rival (estimado) → defensa → colocación → acción final real | Media: el tramo del medio se ve translúcido, con la etiqueta «rally estimado» |
| **Bloqueo** | ataque rival (estimado) hacia la red → bloqueo real → caída real | Media |

6. **Los jugadores que no tocan el balón** se colocan en las posiciones típicas, las mismas que usan las jugadas de la
   Pizarra: el equipo que recibe, en recepción; el que saca, con el sacador entrando y su compañero en la red para
   bloquear.

**Cómo se distingue en pantalla:** lo anotado va sólido (✕ de la caída, origen y trayectoria final con el color del
equipo). Lo estimado va translúcido o discontinuo, con la insignia «estimado». Una leyenda fija lo recuerda:
«── anotado · ┄┄ estimado».

---

## 3. Qué verías en Stats

### 3.1 Tarjeta «🎬 Jugadas del partido»

```
┌ 🎬 Jugadas del partido ─────────────────── ⛶ ┐
│ Set 1 · 12-9 · Punto 21 de 38            🟢  │
│ Ana (A) · Ataque · punto en diagonal         │
│        ┌──────────────┐                      │
│        │   cancha     │                      │
│        │   animada    │                      │
│        └──────────────┘                      │
│ Paso 3 de 4 · Colocación de Luisa            │
│ ⏮️  ◀️  ▶️  ▶️⏭️   ────●─────   ×1          │
│ ☐ Encadenar   〰️ Trazo   ── anotado ┄┄ estimado │
└──────────────────────────────────────────────┘
```

- **◀️ / ▶️⏭️** van al punto anterior o al siguiente.
- **Respeta el set, la línea de tiempo y los filtros** de Stats (jugador, acción, gesto). Por ejemplo, «sólo los errores de
  saque de Juan» se convierte en una lista de jugadas para repasar con él.
- **Texto por pasos** con los nombres reales: «Saque de Pedro (estimado) → recepción de Ana, nota 2 → colocación de
  Luisa → ataque en diagonal: punto».
- **Accesos directos:** un botón ▶️ en cada fila de la bitácora y tocar una flecha de «Trayectorias» abren la tarjeta en
  ese punto.
- **⛶ En grande**, como el visor de trayectorias.

### 3.2 Repetición encadenada (modo TV)

- Con «☐ Encadenar» los puntos se reproducen seguidos: el marcador cambia, hay una pausa corta entre rallies y se avisa
  del cambio de lado y del fin de set.
- Opción **«Resumen»**: sólo aces, bloqueos, puntos de set y rachas de 3 o más (cerca de 1 minuto por set).

### 3.3 Jugadas tipo: lo que se simula a partir de los stats

Agrupa los puntos de cada dupla por **patrón**:
- gesto final;
- zona desde donde golpea;
- zona donde cae (la cuadrícula 3 × 3 que ya usa la IA: red / medio / fondo × izquierda / centro / derecha, vista desde
  quien golpea);
- resultado.

Ejemplo:

| # | Cómo gana sus puntos «Tiburones» | Veces | Punto | Error |
|---|---|---|---|---|
| 1 | Ataque desde la izquierda → fondo en diagonal | 9 | 6 | 1 |
| 2 | Shot (toque) → junto a la red, por la línea | 5 | 4 | 0 |
| 3 | Saque → medio-centro (entre los dos receptores) | 7 | 2 aces | 1 |

- **Una jugada animada por patrón:** se reconstruye la jugada «promedio», con la mediana de sus orígenes y caídas, y se
  ve junto a su frecuencia y eficacia.
- **Dos pestañas:**
  - «Así gana sus puntos»;
  - «Así falla».
- **Con el rival:** lo mismo te dice por dónde te está haciendo daño.
- **En modo Torneo:** los patrones de una dupla en todos sus partidos, girando los que jugó como B, como ya hacen las
  trayectorias del torneo. Sirve para estudiar a un rival antes de enfrentarlo.
- **Muestra mínima:** un patrón necesita al menos 3 jugadas; si no las tiene, se avisa.

### 3.4 (Opcional) Simulador «¿y si…?»

- **Simulación Monte Carlo:** con el side-out %, el break point % y la recepción de cada jugador, se juega 1.000 veces el
  resto del set (o un partido nuevo) y sale la probabilidad de ganar.
- **Preguntas que se pueden probar:**
  - «¿y si A2 recibiera como A1?»;
  - «¿y si sacamos siempre a B2?».

  Cada una muestra cómo cambia la probabilidad de ganar.
- **Partido simulado animado:** en cada rally se elige una jugada tipo (3.3) según su frecuencia.
- **Siempre rotulado como simulación.**
- **Por qué es opcional:** un partido de playa tiene de 70 a 100 rallies, así que las probabilidades bailan mucho. Habría
  que mostrar el margen de error.

---

## 4. Limitaciones que la app debe decir claramente

- **Es una reconstrucción, no un vídeo:** los toques intermedios y las posiciones se completan con lo más probable.
- **Puntos anotados en Scout clásico:** sin origen, la dirección del golpe final es estimada (no distingue con seguridad
  una diagonal de una línea). La tarjeta recomendaría usar Swipe para tener jugadas completas.
- **Sacador:** se deduce por alternancia.
- **Rallies largos:** se resumen en un solo intercambio estimado.
- **Marcador Vivo:** sus puntos no tienen jugada.
- **Modalidades:** al principio sólo playa 2×2, como la Pizarra. Después, 3×3 a 6×6, con más jugadores sin posición
  conocida. En piso falta además la rotación, que está pendiente en la Fase 8.

---

## 5. Decisiones técnicas

- **Sin datos nuevos:** la reconstrucción se calcula al vuelo desde `points[]`, así que funciona también con los partidos
  antiguos del historial.
- **Mismas coordenadas:** `coordenadas` y `origen` están en % de la cancha (pueden pasar de 0-100). En metros son
  x × 8 / 100 e y × 16 / 100, el mismo sistema de `core/plays.js` (A arriba). No hay conversiones raras.
- **Un solo reproductor:** se separa el reproductor de `views/board-plays.js` en `ui/play-player.js` (capa SVG, reloj y
  controles), que usarían la Pizarra y Stats. La Pizarra debe quedar igual que ahora.
- **Validado por tests:** `buildRally` devuelve una jugada más qué partes son estimadas y su calidad. Los tests la pasan
  por `plays.validate()` para cada rally de varios partidos de ejemplo y comprueban que lo anotado se respeta exacto.
- **Opcional, más adelante:** anotar en Scout y Swipe «¿quién sacó?» (un toque) mejoraría la reconstrucción.

---

## 6. Plan por fases

| Fase | Qué | Resultado | Esfuerzo |
|---|---|---|---|
| 1 | **Motor de reconstrucción** (`core/rally-replay.js` + tests) | Cada punto de Scout o Swipe se convierte en una jugada válida, con lo anotado exacto y lo estimado marcado | Medio |
| 2 | **Reproductor compartido + tarjeta «🎬 Jugadas del partido»** | Repetir cualquier punto, anterior y siguiente, filtros, ▶️ en la bitácora y en las trayectorias, ⛶ | Medio |
| 3 | **Repetición encadenada y Resumen** | Un set o el partido seguido, con marcador | Bajo |
| 4 | **Jugadas tipo** (partido y torneo) | Patrones de cada dupla con su jugada animada | Medio |
| 5 | **Simulador «¿y si…?»** (opcional) | Probabilidad de ganar y partido simulado | Alto |
| 6 | **Mejores datos** (opcional) | Anotar quién sacó en Scout y Swipe | Bajo |

**Recomendación:**
1. Empezar por las fases 1 y 2: ya se puede ver animado cualquier punto anotado.
2. Seguir con la fase 4, que es la de más valor para analizar.
3. La fase 3 cuesta poco una vez hecha la 2.
4. La fase 5 sólo si interesa el «¿y si…?».

### Archivos que tocaría (fases 1 a 4)

| Archivo | Cambio |
|---|---|
| `js/core/rally-replay.js` (nuevo) | Convierte un punto en jugada (saque, recepción, colocación, acción final), con su calidad y sus tramos estimados |
| `js/core/rally-patterns.js` (nuevo) | Agrupa los puntos en jugadas tipo y calcula su jugada promedio |
| `tests/rally-replay.test.js` · `tests/rally-patterns.test.js` (nuevos) | Cada rally válido, lo anotado intacto, casos side-out / break / ace / error / bloqueo, patrones y muestra mínima |
| `js/ui/play-player.js` (nuevo) | El reproductor, separado de `board-plays.js` |
| `js/views/board-plays.js` | Pasa a usar `play-player` (sin cambios visibles) |
| `js/views/stats-view.js` | Tarjeta de jugadas, ▶️ en bitácora y trayectorias, jugadas tipo |
| `index.html` | Marcado de la tarjeta y del visor en grande |
| `css/stats.css` | Bloque `replay` (BEM y tokens); el estilo de la capa ya existe en `plays__*` |
| `js/i18n/es.js` · `en.js` | Textos `replay.*` y `patterns.*` |
| `CLAUDE.md` | Secciones de Stats y guía rápida |

---

## 7. Preguntas para decidir

1. ¿Empezamos por repetir puntos (fases 1 y 2) o prefieres primero las jugadas tipo (fase 4)?
2. En un break point, el tramo del rally que no se anotó: ¿se muestra translúcido (recomendado) o se salta con un corte
   «⋯»?
3. ¿Añadimos en Scout y Swipe el dato opcional «¿quién sacó?» para que el sacador deje de ser estimado?

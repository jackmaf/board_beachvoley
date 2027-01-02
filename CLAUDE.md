# 🏐 Voley Scout — Guía de Arquitectura (v2)

> Referencia para entender **cómo está construido el proyecto**: módulos, flujo de datos, persistencia, reglas de juego, convenciones (BEM, comentarios) y cómo probarlo.
> Los diagramas están en **Mermaid** (se ven en GitHub y en VS Code con *Markdown Preview Mermaid Support*).

---

## 1. ¿Qué es?

Una **SPA 100 % frontend** para entrenadores y analistas de voleibol (antes «Voley Playa Scout», sólo 2 vs 2):

- **Modalidades** (selector junto al nombre de la app, arriba a la izquierda): playa **2×2, 3×3, 4×4, 5×5** y **piso 6×6**.
  Cada una es un espacio de trabajo: historial, torneos y pizarra se filtran por la activa, con un aviso de cuántos hay en
  otras. Con un partido en curso de otra modalidad no se cambia: se termina o se guarda en un archivo para retomarlo (ver 6.12).
- **Torneos**: Round Robin (con tabla de clasificación con cociente de sets y puntos), Eliminación Directa (llaves con pases automáticos por BYE), **Grupos + Eliminación directa** (fase de grupos de 3 o 4 duplas con cociente de sets/puntos, ranking general completo de todas las posiciones y pase automático a **Cuadro Principal** y **Cuadro de Repechaje/Consolación** en un **árbol visual SVG** interactivo y a pantalla completa) y **Queen & King of the Court** (una cancha con cola de duplas y pista en vivo). Incluye campeón, progreso, botón para **rotar cruces/grupos** o **arrastrar duplas entre grupos** antes de jugar, **agregar o retirar duplas incluso con el torneo empezado** sin perder partidos ni estadísticas del resto, **reordenar el orden de juego** (`⋮⋮` / `↑↓`) y eliminación directa desde el listado.
- **Premios** (opcional en cualquier formato): inscripción general y tarifa club opcional por jugador, montos exactos con abonos y control de **vueltos**, método de pago (**💵 efectivo / 📲 transferencia**), edición/borrado individual y en lote con **↩️ Deshacer**, bolsa calculada sobre lo **pagado**, % de administración y reparto por puestos.
- **Idiomas**: español / inglés con el selector ES · EN de la cabecera (i18next).
- **Scout táctico**: se toca la cancha donde cayó el balón y se elige jugador, punto/error y gesto técnico.
- **Scout por gesto («Swipe»)**: se desliza desde donde se golpeó hasta donde cayó; la app propone equipo, punto/error y
  gesto, y un toque en el jugador registra. Cada flecha lleva la inicial de quien golpeó.
- **Dictar un punto (🎤) en Scout y Swipe**: un diálogo con la cancha dividida en 18 zonas numeradas (1-9 campo de A, 10-18
  de B); se dice «Ana, ataque del 8 al 14» (o se escribe, o se tocan dos zonas), la app dibuja la flecha y registra, o abre el
  menú de Scout o la hoja de Swipe para revisarlo. La frase se interpreta en el dispositivo, sin IA. Si el jugador no puede
  golpear desde la zona dicha, lee la cancha al revés (y ofrece girarla); punto/error se cambia con un toque.
- **Configurar hablando (🎤, Config)**: «El equipo A es Tiburones con Ana y Lucía, el equipo B es Delfines con Juan y Sara, al
  mejor de 3 a 21, saca primero Delfines» rellena el formulario del partido (modalidad, equipos, jugadores y dorsales, sets,
  puntos, tie-break, saque y aviso de cambio de cancha) para revisarlo antes de empezar. También sin IA.
- **Carriles de scroll** a los lados de la cancha en Scout, Swipe y Pizarra: la página se desplaza sin tocar la cancha.
- **Cancha grande (⛶)** en Scout y Swipe: la cancha pasa a pantalla completa para acertar mejor dónde cayó el balón, con una
  barra mínima con los dos marcadores, quién saca, Deshacer y Salir.
- **Lados de la cancha y ⇅ Girar:** cada campo lleva un borde y un tinte del color de su equipo (rojo A, azul B) y su nombre
  detrás de la línea de fondo. Con ⇅ (Scout, Swipe y cancha grande) se ve con B arriba, como la cancha real tras un cambio de
  lado; con el aviso de cambio de cancha activado se gira sola. El dictado y Stats siguen el giro; los datos, siempre con A arriba.
- **Marcador Vivo**: marcador grande tipo TV, con atajos de teclado.
- **Estadísticas**: partido en curso o cualquiera del historial, **análisis por set**, filtros, línea de tiempo animada,
  heatmap de puntos, **mapa de calor por zonas de 1 m² (desde dónde se golpea / dónde cae)**, **trayectorias golpe → caída**,
  indicadores pro (side-out, break point, recepción), Salón de la Fama, bitácora y dashboard por jugador (radar + PDF/CSV/JSON;
  los archivos se llaman `VoleyScout_<EquipoA>_vs_<EquipoB>_<AAAA-MM-DD_HHhMM>_<Jugador>_<Set>`, con la hora de inicio del partido).
  Modo **Torneo**: clasificación, rendimiento por dupla/jugador y trayectorias de Swipe de todo el torneo y, en Queen & King, gráfica de evolución de puntos y destacados. Las trayectorias se pueden ver en grande (⛶).
- **Jugadas del partido** (Stats, playa 2×2): cada punto anotado en Scout o Swipe se reconstruye y se anima (saque,
  recepción, acción final; lo no anotado, discontinuo), con punto anterior/siguiente, «Encadenar», ⛶ y un 🎬 en cada fila de
  la bitácora. **Jugadas tipo**: los patrones con los que cada equipo gana o falla sus puntos (gesto + zona de caída), con
  su jugada promedio animada, en el partido y en todo el torneo.
- **Pizarra táctica** (botón 🖍️ de la cabecera): cancha limpia para que el entrenador dibuje jugadas a mano alzada,
  trace flechas, mueva fichas (A1, A2, B1, B2 y balón), deshaga, limpie y la descargue en PNG. Se guarda sola. Botón ⛶ de
  **pantalla completa** para dibujar con más espacio, selector del **tema de la app** sin salir de la pizarra y control
  **«A A A»** para agrandar botones y fichas (normal, grande, muy grande). Modo **«🎬 Jugadas»**: 8 jugadas básicas de
  playa 2×2 animadas (side-out, señales de bloqueo, saque a la costura, contraataque…) con explicación paso a paso,
  reproductor (pausa, barra de tiempo, velocidad) y trazo del balón. Con **«➕ Nueva»** el entrenador arma **su propia
  jugada** paso a paso (mueve fichas y balón; la app deduce quién toca y con qué gesto), la guarda y la reproduce igual que
  las básicas, en cualquier modalidad. Con **«🎤 Dictar con IA»** la cuenta por voz: la app arma las instrucciones para
  el asistente de IA que elija (Gemini, Claude, ChatGPT…), él pega la respuesta JSON y la jugada entra en el editor.
- **Nombres al azar y dictado por voz**: botones 🎲 (sin repetir y respetando la rama o el género del compañero) y 🎤 (Web Speech API en ES/EN) junto a cada nombre de dupla y jugador en Config, crear torneo, «Editar dupla» y «Agregar dupla».
- **Cambio de cancha configurable**: interruptor «🔄 Avisar cambio de cancha» en Config y al crear torneos (desactivado por defecto).
- **Móvil primero**: sin scroll horizontal desde 320 px (barra inferior de 6 accesos, cabecera y botoneras compactas).
- **Fotos y avatares**: cada jugador y dupla puede llevar una foto (cámara o galería del móvil) o un avatar de ejemplo; sin elección, uno por defecto. Todo se guarda en el dispositivo y funciona sin conexión.
- **Recomendaciones con IA** (Config): elige partido (en curso o del historial), dupla, tipo de análisis (**📖 completo**, ≈ 5 min
  de lectura, o **⚡ rápido**, 6 líneas para decidir en un tiempo muerto) y asistente (**Gemini, Claude, ChatGPT, DeepSeek o
  Grok**), y lo abre en otra pestaña con un
  prompt estructurado (resumen, 2 estrategias contra el rival, 2 debilidades con ejercicio, mapa 3×3 de ataque y plan de
  juego) y un resumen JSON del partido en la URL (`?q=`, como el botón de WhatsApp). El prompt también se copia; si la URL
  pasa de 8.000 caracteres (o el asistente no admite `?q=`, como DeepSeek) se abre sin texto para pegarlo. Con «🎤 Dictar con IA» de la Pizarra, es lo único que envía datos fuera del dispositivo (ver 6.11 y 6.14).
- **Datos**: `localStorage` con copia de seguridad (exportar/importar, incluye fotos y pizarra) y borrado total.

| Aspecto | Detalle |
|---|---|
| Stack | HTML5 + **Bootstrap 5.3.9** (sólo CSS) + CSS propio con BEM + JavaScript vanilla (ES2020), **sin build** |
| Externos | Bootstrap 5.3.9 (jsDelivr + SRI) · **i18next 23.16.8** (jsDelivr + SRI) · `html2pdf.js 0.10.1` (CDN) · Google Fonts *Outfit* · API **DiceBear** (sólo la URL de avatar del CSV exportado) · **Gemini** (`gemini.google.com/app?q=…`, sólo un enlace que abre el usuario; sin API ni clave) |
| Ejecutar | Abrir `index.html` en el navegador (funciona con `file://`) |
| Tests | `npm test` → `node --test` (Node ≥ 18, sin instalar nada) |

---

## 2. Estructura de archivos

```
voley playa/
├── index.html                 Vistas, modales (<dialog>), plantillas y carga de scripts
├── package.json               Sólo el script "test"
├── css/                       Se cargan DESPUÉS de bootstrap.min.css (el orden importa)
│   ├── tokens.css             Variables de diseño + temas (classic / dark / high-contrast)
│   ├── bootstrap-theme.css    Puente: tokens → variables --bs-* (btn, card, form, table, nav…)
│   ├── base.css               Fondo, márgenes de Reboot, accesibilidad, keyframes
│   ├── layout.css             app-header, app-main, view, bottom-nav
│   ├── components.css         Modificadores BEM de Bootstrap (btn--pulse, card--glass…) y
│   │                          bloques propios: app-dialog, avatar, kpi, zone-bar, toast-stack…
│   ├── court.css              court (borde, tinte y nombre de cada equipo, --flipped), court-zone, court-marker, heat-dot, legend,
│   │                          court-stage + scroll-rail (carriles de scroll compartidos),
│   │                          court-area--focus + focus-bar (modo «cancha grande»),
│   │                          trajectory (flechas golpe → caída), trajectory-key,
│   │                          court-svg (cancha SVG a escala), heat-grid / heat-scale / heat-map,
│   │                          zone-map (zonas numeradas del dictado de un punto)
│   ├── tournaments.css        tournament-card, team-row, match-card, bracket, manual-set
│   ├── kotc.css               kotc: pista Queen & King (trono, retador, cola, tabla, historial)
│   ├── match.css              team-form, sets-tracker, match-clock, scoreboard,
│   │                          action-menu, player-btn, timeout-btn, live-board
│   ├── stats.css              stats, summary, player-stat, fame-card, filters,
│   │                          timeline, player-dash, skill-tile, export-btn
│   ├── prizes.css             prize-settings, prize-preview, prize-kpi, prize-pool,
│   │                          prize-award, payment-row
│   ├── swipe.css              swipe-scout, swipe-score, swipe-zone, swipe-sheet
│   ├── voice.css              voice-panel (lo común a los diálogos de voz), rally-voice (dictar un punto),
│   │                          config-voice (configurar hablando)
│   └── board.css              board: pizarra táctica (herramientas, colores, trazos, fichas)
│                              + plays: reproductor y capa SVG de las jugadas animadas
├── js/
│   ├── core/                  ⚙️ PURO: sin DOM ni storage → testeable en Node
│   │   ├── constants.js       Reglas por defecto, claves de storage, gestos técnicos, MODALITIES…
│   │   ├── modality.js        Modalidad de un partido/torneo: jugadores por equipo, ids A1…An, cancha, reglas
│   │   ├── utils.js           escapeHtml, formatDuration, metros, nameKey, CSV…
│   │   ├── avatars.js         Avatares de ejemplo propios (SVG) y el asignado por defecto
│   │   ├── rules.js           Motor de reglas: sets, partido, cambio de lado, validación
│   │   ├── kotc-engine.js     Queen & King of the Court: rotación, puntos, tiempo, deshacer
│   │   ├── tournament-engine.js  Generación de llaves, BYE, resultados, clasificación
│   │   ├── prize-engine.js    Premios: pagos, bolsa, administración, reparto y puestos
│   │   ├── stats-engine.js    Filtros, marcador, totales, premios, perfil de jugador
│   │   ├── tournament-stats.js  Estadísticas por torneo: rallies de Q&K, agregados de partidos, trayectorias
│   │   ├── swipe-scout.js     Scout por gesto: propone equipo, punto/error y gesto desde origen → caída
│   │   ├── random-names.js    Nombres al azar de jugadores (mismo género que el compañero) y duplas (ES/EN)
│   │   ├── board.js           Pizarra: medidas (10 u = 1 m), simplificar trazos, goma, validar lo guardado
│   │   ├── plays.js           Jugadas animadas: biblioteca en metros, muestreo de jugadores y balón, validación
│   │   ├── custom-plays.js    Jugadas propias de la Pizarra: pasos, quién toca y con qué gesto, a jugada animada
│   │   ├── rally-replay.js    Un punto anotado → jugada animada (saque, recepción, acción final; lo estimado, marcado)
│   │   ├── rally-patterns.js  Jugadas tipo: patrones por gesto y zona de caída, jugada promedio, torneo girado al campo A
│   │   ├── ai-coach.js        Resumen compacto de un partido + enlace al asistente de IA con el prompt (?q=)
│   │   ├── ai-plays.js        Jugada dictada → prompt para la IA; su respuesta JSON → jugada propia (reparada)
│   │   ├── voice-scout.js     Dictar un punto (Scout y Swipe): 18 zonas numeradas y frase («Ana, ataque del 8 al 14») → rally
│   │   └── voice-config.js    Configurar hablando: frase («equipo A Tiburones con Ana y Lucía, al mejor de 3 a 21») → campos de Config
│   ├── i18n/                  🌐 Diccionarios (formato i18next): es.js (por defecto) · en.js
│   ├── services/
│   │   ├── storage.js         ÚNICO acceso a localStorage + backup (incluye fotos y pizarra)
│   │   ├── active-modality.js Modalidad activa (espacio de trabajo): voley-modality + data-modality en <body>
│   │   ├── i18n.js            t(), idioma activo, dinero COP, variantes «dupla»/«equipo», nombres de modalidad
│   │   ├── photos.js          Fotos de jugadores/duplas: biblioteca por nombre, compresión, URLs
│   │   └── exporters.js       Descargas PDF / CSV / JSON / backup · abrir el asistente de IA con el prompt
│   ├── state/
│   │   └── match-store.js     Store del partido en curso (patrón observador)
│   ├── ui/
│   │   ├── dom.js             Selectores, delegación de eventos, modales, flechas de los carriles de scroll
│   │   ├── feedback.js        toast, callout, confirm (Promise), spinner
│   │   ├── photo-picker.js    Selector 📷 que se engancha a un input de nombre
│   │   ├── voice-input.js     Dictado por voz 🎤 (Web Speech API) para nombres en Config y Torneos
│   │   ├── router.js          Navegación entre vistas
│   │   ├── line-chart.js      Gráfica SVG de líneas escalonadas (evolución de puntos)
│   │   ├── trajectory.js      Capa SVG de trayectorias golpe → caída con la inicial del jugador (Swipe y Stats)
│   │   ├── court-svg.js       Cancha a escala en SVG (viewBox 0 0 120 200), compartida por Pizarra y mapa de zonas; `drawSides`: borde de cada equipo
│   │   ├── heat-grid.js       Mapa de calor por zonas de 1 m² (celdas, <title>, toque → detalle)
│   │   ├── zone-map.js        Mapa de las 18 zonas numeradas del dictado de un punto (toque → zona, flecha)
│   │   ├── court-focus.js     Modo «cancha grande» de Scout y Swipe (pantalla completa + marcador mínimo)
│   │   ├── court-sides.js     Nombres de los equipos detrás de cada fondo y cancha girada (⇅): pantalla ↔ A arriba
│   │   ├── roster.js          Botones de jugador y filas de recepción para N jugadores (Scout y Swipe)
│   │   ├── bracket-tree.js    Árbol visual SVG de eliminación directa y flujo de grupos (también a pantalla completa)
│   │   ├── play-player.js     Reproductor de jugadas animadas (capa SVG + controles), compartido por Pizarra y Stats
│   │   ├── modality-switch.js Selector de modalidad de la cabecera y diálogo de bloqueo con partido en curso
│   │   └── language.js        Traduce el HTML (data-i18n*) y conecta el selector ES/EN
│   ├── views/                 Una por pantalla: sólo pintan y escuchan eventos
│   │   ├── match-actions.js   Deshacer / finalizar / anunciar (compartido Scout + Vivo)
│   │   ├── prize-panel.js     Sección de premios al crear + pestaña «Premios» del detalle
│   │   ├── tournaments-view.js
│   │   ├── kotc-view.js       Pista en vivo de Queen & King of the Court
│   │   ├── config-view.js     Formulario del partido (+ 🎲 nombres al azar), tema, backup, IA, borrado total
│   │   ├── config-voice.js    «🎤 Configurar hablando» de Config: dictado, lo entendido y rellenar el formulario
│   │   ├── scout-view.js
│   │   ├── swipe-view.js      Scout por gesto («Swipe»): deslizar golpe → caída + un toque
│   │   ├── rally-voice.js     «🎤 Dictar» de Scout y Swipe: diálogo con el mapa de zonas, dictado y lo entendido
│   │   ├── board-view.js      Pizarra táctica: dibujar, flechas, goma, fichas, deshacer, PNG · modos Dibujar/Jugadas
│   │   ├── board-plays.js     Modo «🎬 Jugadas» de la Pizarra: jugadas básicas y propias con el reproductor compartido
│   │   ├── board-editor.js    Editor de jugadas propias (pasos, fichas, quién toca, gesto, explicación, guardar)
│   │   ├── board-voice.js     «🎤 Dictar con IA» del editor: dictado, prompt al asistente y pegar su JSON
│   │   ├── live-view.js
│   │   ├── player-dashboard.js
│   │   ├── stats-replay.js    «🎬 Jugadas del partido» de Stats: cada punto reconstruido y animado
│   │   ├── stats-patterns.js  «🧩 Jugadas tipo» de Stats (partido y torneo)
│   │   └── stats-view.js
│   └── main.js                Arranque
└── tests/                     node:test sobre js/core/* + paridad de diccionarios i18n (load-core.js carga el núcleo)
```

```mermaid
pie showData title Líneas por capa (≈39.500)
    "Vistas JS" : 9868
    "Núcleo puro JS" : 8755
    "CSS (BEM)" : 7072
    "Store + servicios + UI JS" : 4735
    "Diccionarios i18n" : 3232
    "Tests" : 3416
    "index.html" : 2389
```

---

## 3. Arquitectura en capas

Regla de oro: **las dependencias sólo van hacia abajo**. El núcleo no sabe que existe el DOM; las vistas no tocan `localStorage`.

```mermaid
flowchart TB
    subgraph V["🖥️ Vistas (js/views) — pintan y escuchan eventos"]
        TV[tournaments-view]
        CV[config-view]
        CVV[config-voice]
        SV[scout-view]
        LV[live-view]
        SWV[swipe-view]
        SVV[rally-voice]
        KV[kotc-view]
        BV[board-view]
        PLV[board-plays]
        BEV[board-editor]
        BVV[board-voice]
        STV[stats-view]
        SRV[stats-replay]
        SPV[stats-patterns]
        PD[player-dashboard]
        PP[prize-panel]
        MA[match-actions]
    end

    subgraph UI["🧩 UI (js/ui)"]
        ROUTER[router]
        FB["feedback<br/>toast · confirm · callout"]
        DOM["dom<br/>delegate · modales · carriles"]
        SVG["trajectory · court-svg<br/>heat-grid · zone-map · line-chart"]
        PICK[photo-picker]
        PPL[play-player]
    end

    subgraph ST["📦 Estado (js/state)"]
        STORE[("match-store<br/>partido en curso")]
    end

    subgraph SVC["🔌 Servicios (js/services)"]
        STORAGE[storage]
        EXP[exporters]
        PH[photos]
    end

    subgraph CORE["⚙️ Núcleo puro (js/core) — testeado con Node"]
        RULES[rules]
        TE[tournament-engine]
        SE[stats-engine]
        PE[prize-engine]
        KE[kotc-engine]
        TS[tournament-stats]
        SW[swipe-scout]
        VSC[voice-scout]
        VCF[voice-config]
        BD[board]
        PL[plays]
        CPL[custom-plays]
        RR[rally-replay]
        RPT[rally-patterns]
        RN[random-names]
        AI[ai-coach]
        APL[ai-plays]
        AV[avatars]
        UT[utils]
        C[constants]
    end

    LS[("💾 localStorage")]
    EXT["☁️ DiceBear · html2pdf · asistentes de IA"]

    V --> UI
    SV & SWV & LV & MA --> STORE
    TV & CV & BV & KV --> STORAGE
    STV & PD --> SE
    STV --> TS
    SWV --> SW
    SWV & SV --> SVV --> VSC --> SW
    VSC --> APL
    CV --> CVV --> VCF
    BV --> BD & PLV
    PLV --> PL & BD
    PLV & BEV --> CPL --> PL
    BEV --> BVV --> APL --> CPL
    BVV --> EXP
    PLV & SRV & SPV --> PPL --> PL
    SRV --> RR --> PL
    SPV --> RPT --> RR
    CV --> RN & AI
    EXP --> AI
    AI --> SE & RULES
    KV --> KE
    TV & PP --> TE & PE
    SVG --> BD
    PICK --> PH --> AV
    V --> I18N["i18n + language<br/>(i18next)"]
    PD & CV --> EXP
    STORE --> RULES & STORAGE & TE
    STORAGE --> LS
    EXP --> EXT
    PE --> TE
    RULES & TE & SE & PE --> UT --> C
```

### Patrones aplicados

| Patrón / práctica | Dónde | Por qué |
|---|---|---|
| **Módulos IIFE + namespace `VP`** | Todos los `js/*` | Encapsulan; funcionan con `file://` (los ES Modules no). Los de `core/` además exportan `module.exports` para Node. |
| **Store + observador** | `match-store.js` | Única fuente de verdad; las vistas se suscriben a `'change'` / `'tick'` y se repintan. |
| **Funciones puras** | `core/*` | Lógica de dominio aislada y cubierta por tests (`npm test`). |
| **Repositorio** | `storage.js` | Un solo punto de lectura/escritura, tolerante a JSON corrupto. |
| **Delegación de eventos** | `dom.delegate` | Sustituye a los `onclick="fn('${nombre}')"` inline (rompían con apóstrofes y exigían globales). |
| **Escapado de HTML** | `utils.escapeHtml` | Todo texto del usuario pasa por aquí antes de `innerHTML` (anti-XSS). |
| **`<dialog>` nativo** | Todos los modales | Foco atrapado, Escape, backdrop y apilado gratis. |
| **Popover API** | toasts y callouts | Para pintarse **encima** de los `<dialog>` (top layer). |
| **Plantillas `<template>`** | Fila de dupla | Marcado declarativo en HTML, clonado con JS. |
| **Puente de tema** | `css/bootstrap-theme.css` | Bootstrap se personaliza reasignando sus variables `--bs-*` a nuestros tokens: sin Sass, sin tocar su CSS y con los 3 temas funcionando. |
| **Constantes centralizadas** | `constants.js` | Añadir un gesto técnico o cambiar una regla en un solo sitio. |
| **i18n con códigos** | `services/i18n.js` + `js/i18n/*` | El núcleo puro NO traduce: devuelve `{ code, params }` (y el texto en español como respaldo) y la vista usa `i18n.errorMessage()`. Los datos guardados (gestos `'Ataque'`, formatos) siguen en español y se traducen sólo al pintarlos. |
| **i18next con respaldo** | `services/i18n.js` | Si el CDN no carga, un traductor mínimo con los mismos diccionarios (plurales e interpolación) evita que la app se rompa. |

---

## 4. Vistas y navegación

```mermaid
stateDiagram-v2
    [*] --> Torneos: sin partido en curso
    [*] --> Scout: partido amistoso guardado
    [*] --> MarcadorVivo: partido de torneo guardado

    Torneos --> Configuracion: «Pitar» (prepareTournamentMatch)
    Configuracion --> Scout: Empezar (amistoso)
    Configuracion --> MarcadorVivo: Empezar (torneo)
    Scout --> Estadisticas: Finalizar (selecciona ese partido)
    MarcadorVivo --> Torneos: Finalizar (reabre el detalle)
    Estadisticas --> DashboardJugador: «Heptagrama»
    Torneos --> PistaQK: abrir torneo Queen & King
    Cualquiera --> Pizarra: botón 🖍️ de la cabecera
```

| Vista | `data-view` | Notas |
|---|---|---|
| Torneos | `vista-torneos` | Siempre disponible |
| Config | `vista-configuracion` | Partido (con 🎲 y «🎤 Configurar hablando»), tema, recomendaciones con IA, backup, borrado total |
| Marcador | `vista-marcador-vivo` | Habilitada sólo con partido en curso |
| Scout | `vista-registro` | Habilitada sólo con partido en curso |
| Swipe | `vista-swipe` | Scout por gesto (prueba, convive con el clásico). Habilitada sólo con partido en curso |
| Stats | `vista-estadisticas` | Siempre disponible (historial). También repite los puntos y muestra las jugadas tipo (ver 6.15) |
| Pista Q&K | `vista-kotc` | Fuera de la barra: se abre desde la tarjeta del torneo |
| Pizarra | `vista-pizarra` | Fuera de la barra (ya tiene 6 accesos): botón 🖍️ de la cabecera, siempre disponible. Dos modos: ✏️ Dibujar y 🎬 Jugadas, básicas y propias (ver 6.13 y 6.14) |

**Partido de torneo en Config:** «Pitar» deja un enlace pendiente (`pendingTournamentLink`) que se olvida al salir de Config
sin empezar (hook `onLeave` del router). Mientras el partido es de torneo (por empezar o en curso), los nombres de las duplas y
las reglas quedan bloqueados (los fija el torneo y de ellos dependen la clasificación y Stats del torneo); los jugadores sí se
corrigen. Volver a pulsar «Empezar» sin puntos conserva el enlace. En el detalle del torneo, el partido en juego muestra
«🔴 En juego» y «▶️ Retomar», sin «Colocar marcador» ni «Editar».

---

## 5. Datos y persistencia

### 5.1 Claves de `localStorage` (compatibles con la v1)

| Clave | Contenido |
|---|---|
| `voley-currentMatch` | Estado del `match-store` |
| `voley-lastMatch` | Último partido finalizado |
| `voley-history` | `Array` de partidos finalizados (lo lee el selector de Stats) |
| `voley-tournaments` | `Array` de torneos |
| `voley-theme` | `classic` · `dark` · `high-contrast` (texto plano) |
| `voley-language` | `es` · `en` (texto plano; sin valor → español) |
| `voley-modality` | Modalidad activa: `beach-2` (por defecto) · `beach-3` · `beach-4` · `beach-5` · `indoor-6` (texto plano) |
| `voley-board-size` | Tamaño de botones y fichas de la pizarra: `m` (por defecto) · `l` · `xl` (texto plano) |
| `voley-ai-depth` | Tipo de análisis de IA: `full` (por defecto) · `quick` (texto plano) |
| `voley-ai-assistant` | Asistente de IA elegido en Config o en «🎤 Dictar con IA» de la Pizarra: `gemini` · `claude` · `chatgpt` · `deepseek` · `grok` (texto plano; sin valor o desconocido → Gemini) |
| `voley-photos` | `{ players: {nombre→valor}, teams: {nombre→valor} }`; valor = data URL de la foto o `avatar:<id>` (ver 5.3) |
| `voley-board` | Pizarra táctica por modalidad: `{ byModality: { 'beach-2': { strokes: [{ tool, color, points: [[x,y]…] }], tokens: [{ id, team, x, y }] }, … } }`. El formato antiguo `{ strokes, tokens }` se lee como playa 2×2 (ver 6.9) |
| `voley-plays` | Jugadas propias de la Pizarra por modalidad: `{ byModality: { 'beach-2': [{ id, name, modality, createdAt, updatedAt, steps: [{ players: { A1: [x, y]… }, ball: [x, y], by, skill, text }] }] } }` en metros (ver 6.14). Máx. 40 por modalidad. Entra en la copia de seguridad y en el borrado total |

Los datos antiguos se **migran solos**: `match-store.load()` completa campos nuevos y `tournament-engine` deduce rondas y ganadores de torneos sin `round`/`winner`, y repara BYE atascados.

### 5.2 Modelo

```mermaid
erDiagram
    TOURNAMENT ||--|{ TMATCH : contiene
    TMATCH |o--o| TMATCH : "nextMatchId"
    TMATCH ||--o| MATCH : "se juega como"
    MATCH ||--|| CONFIG : tiene
    MATCH ||--|{ SET : tiene
    MATCH ||--o{ POINT : registra

    TOURNAMENT {
        string id
        string name
        string format "Round Robin | Eliminacion Directa | Queen & King of the Court"
        object kotc "sólo Queen & King: estado de la pista (ver 6.4)"
        object config_sets "maxSets, ptsNormal, ptsTiebreak"
        array teams
        number createdAt
        object prize "opcional (ver 6.6)"
    }
    TMATCH {
        string id
        int round "0 = primera ronda"
        string teamA "nombre | TBD | BYE"
        string teamA_p1
        string status "programado | finalizado"
        string score "sets A - B"
        string winner "teamA | teamB"
        bool walkover "pase por BYE"
        string nextMatchId
        string nextMatchSlot
    }
    MATCH {
        int currentSetIndex
        int matchTimeSeconds
        bool isTimerRunning
        number timerStartedAt "nuevo: cronómetro exacto"
        number timerBaseSeconds
        string tournamentId
        string tournamentMatchId
        number finishedAt
        bool courtFlipped "cancha vista con B arriba (⇅); Stats la muestra igual"
    }
    POINT {
        string equipo "quien EJECUTA"
        string jugadorId "A1..B2 | Eq.A | Fast_A"
        string tipoAccion "punto | error | timeout"
        string actionDetail
        string servingTeam "quién sacó el rally"
        object reception "playerId + grade 0-3 (opcional)"
        object coordenadas "% de la cancha (donde cayó)"
        object origen "% de la cancha, donde se golpeó (Swipe o 🎤)"
        object voice "frase dictada y zonas con A arriba: text, from, to, flipped (sólo 🎤 de Scout o Swipe)"
        bool courtFlip "este punto trajo un cambio de lado y giró la cancha (Deshacer la devuelve)"
        string marcadorMomento
        int setNumber
        int matchSecond
        int pointNumber
    }
```

**Regla clave:** `punto` suma al equipo del jugador; `error` suma al **rival** (`rules.getPointWinner`).

### 5.3 Fotos y avatares de jugadores y duplas

- Se eligen en los tres sitios donde se escriben nombres: formulario de Config, filas de dupla al
  crear un torneo y modal «Editar dupla». `photo-picker.js` pone un círculo delante del input
  (`<template id="tpl-photo-picker">`) que abre el diálogo `#photo-dialog`:
  - **📸 Tomar foto**: input con `capture="environment"` → abre la cámara directamente. Es necesario
    porque en Android reciente `accept="image/*"` a secas abre el selector de fotos del sistema, sin cámara.
  - **🖼️ Galería**: input sin `capture`.
  - **Avatares de ejemplo** (`core/avatars.js`): 12 caras de jugador y 10 escudos de dupla en SVG
    generado en código (sin internet). Se guarda sólo la referencia `avatar:<id>`.
  - **Quitar**: vuelve al avatar por defecto.
- **Avatar por defecto**: sin nada elegido, cada nombre recibe siempre el mismo avatar de ejemplo
  (`avatars.getDefaultId`, hash del nombre). El círculo lo muestra con un distintivo 📷. Ya no se usa
  DiceBear para pintar (sólo queda su URL en el CSV exportado).
- Van **por nombre** (`utils.nameKey`: sin mayúsculas ni espacios sobrantes) en una clave propia
  `voley-photos`, no dentro de partidos/torneos: no se duplican en el historial y, si la cuota se llena,
  sólo falla la foto. Las fotos se recortan en cuadrado a 256 px JPEG (~20 KB) en `photos.processFile`.
- Lo elegido queda pendiente hasta enviar el formulario (`photoPicker.commit`), con el nombre
  definitivo (incluidos «Equipo A» o «Pedro / Juan» generados).
- Para pintar: `VP.photos.playerSrc(name)` / `teamSrc(name)` devuelven una URL `blob:` corta de la
  foto, del avatar elegido o del de por defecto. El dashboard usa `photos.dataSrc` (data URL) para que
  la imagen salga en el PDF.
- Entran en la copia de seguridad (v2) y en el borrado total.

---

## 6. Flujos principales

### 6.1 Registrar un punto (Scout)

```mermaid
sequenceDiagram
    actor U as Usuario
    participant SV as scout-view
    participant ST as match-store
    participant R as rules
    participant LS as storage
    participant MA as match-actions

    U->>SV: toca la cancha
    SV->>SV: coords en % + marcador + menú
    U->>SV: tipo, gesto y jugador
    SV->>ST: registerAction({team, playerId, …})
    ST->>R: getPointWinner / getSetWinner / getMatchWinner / isSideChange
    ST->>ST: suma, anota POINT, abre set nuevo o para el reloj
    ST->>LS: saveCurrentMatch
    ST-->>SV: notify('change') → render()
    ST-->>SV: PointOutcome
    SV->>MA: announceOutcome → callout / toast
```

### 6.1 bis Scout por gesto («Swipe»)

Alternativa al Scout clásico, en su propia vista (`vista-swipe`), para registrar un rally con **gesto + un toque**:
se desliza desde donde se **golpeó** hasta donde **cayó** y `core/swipe-scout.js` → `suggest(start, end)` propone:

| Dato | Regla (A juega arriba, y < 50) |
|---|---|
| Equipo que ejecuta | Mitad donde empieza el gesto |
| Punto / error | Cae dentro del campo rival → punto · fuera → error · en su propio campo (red) → error |
| Gesto técnico | Empieza detrás de su línea de fondo → Saque · si no, Ataque |
| ¿Es gesto? | Menos de 0,75 m (`MIN_SWIPE_METERS`) es un toque y no registra nada |

- La hoja de confirmación sale con todo preseleccionado; se corrige con un toque (punto/error, gesto, «Fue el otro equipo») y
  **tocar al jugador registra**. Se coloca en la mitad contraria a la caída para no taparla.
- Guarda lo mismo que el Scout clásico (Stats funciona igual) más `origen` (`registerAction({ …, origin })`).
- **Gestos de colores (Swipe y Scout):** cada gesto técnico tiene su color con el bloque compartido `skill-chip` de
  `components.css` (`skill-chip--c1…c7` según su posición en `SKILLS`; `SKILL_COLOR_COUNT` en `constants.js`; con más de 7
  se repiten). Lo usan la hoja de Swipe (`swipe-sheet__skill`) y el menú de Scout (`action-menu__skill`), cada uno con su
  tamaño: borde y fondo teñidos sin marcar y relleno sólido con texto blanco al elegirlo.
  Los colores son `--color-skill-1…7` en `tokens.css` (sin rojo ni azul, que son los equipos), con pasos propios en tema
  oscuro: texto blanco ≥ 4,5:1 sobre el relleno y borde ≥ 3:1 sobre la superficie. Un gesto nuevo en `SKILLS` ya recibe color.
- **Recepción (opcional), en una línea:** antes de los jugadores, «📥 Recepción de {equipo que recibe}» con los dos receptores
  y `3·2·1·0` cada uno (`.reception` + `swipe-reception`, botones `reception__grade--sm`). Un toque guarda
  `reception: { playerId, grade }` (igual que el Scout clásico) y otro toque lo quita. Se oculta con «Saque + Error»
  (nadie recibió); un ace sí la muestra (recepción 0). Si no caben los dos receptores, cada uno baja a su línea.
  El equipo que recibe se propone como el contrario al que saca (`pending.receivingTeam`) y se corrige con
  **«⇄ Recibió el otro equipo»** (también en el menú de Scout), que borra la recepción elegida. Es independiente de
  «Fue el otro equipo», que cambia quién **golpeó**. Ver 6.5: la recepción fija el `servingTeam` del punto.
- La cancha se dimensiona con el alto de pantalla (`.court--fit`) para que quepa entera sin scroll; el gesto usa
  Pointer Events con `touch-action: none`, así que la página no se desplaza si se empieza el arrastre sobre la cancha.
- **Carriles de scroll:** a izquierda y derecha de la cancha (`.scroll-rail`, `touch-action: pan-y`) se arrastra con el dedo
  para desplazar la pantalla; sus flechas ▲▼ (`position: sticky`, siempre a la vista) lo hacen con un toque. La hoja de
  confirmación de Swipe y el menú de Scout se quedan **entre los carriles** (`--rail-width` / `--rail-inset` en `tokens.css`),
  así que con ellos abiertos se sigue pudiendo desplazar la pantalla. Son un bloque compartido (`court-stage` + `scroll-rail` en `court.css`,
  `.court-stage__zone` para la cancha) que también usan el Scout clásico y la Pizarra; las flechas las conecta una sola vez
  `VP.dom.initScrollRails()` (cualquier `[data-scroll="±1"]`).
- **Botonera en móvil:** por debajo de 420 px Deshacer y Finalizar se quedan en icono (el nombre sigue en `aria-label`/`title`),
  para que la fila no desborde ni ensanche la barra inferior fija.
- **Cancha grande (⛶, también en Scout):** `ui/court-focus.js` convierte `.court-area` (con su menú u hoja dentro) en una capa
  fija sobre cabecera y barra inferior (`court-area--focus`, z-index 2000, `touch-action: none`) y pide `requestFullscreen()`
  donde existe. Cada pieza lleva su modificador: `court-stage--fill`, `court-zone--fill` (`container-type: size`) y
  `court--fill` (`width: min(100cqw, 50cqh)`); en Swipe quita además `.court--fit` mientras dura. Oculta los carriles y lo
  marcado con `data-focus-hide`, y pone el modificador de `data-focus-mod` a lo que aprovecha el espacio: hoja de Swipe a
  todo el ancho (`swipe-sheet--wide`), gestos en varias filas y más grandes (`swipe-sheet__skills--wrap`, que fija
  `--skill-grow/-pad-y/-font` para `.swipe-sheet__skill`) y menú de Scout más ancho (`action-menu--wide`). Arriba, `.focus-bar` (de `#tpl-focus-bar`): ↩️ Deshacer, marcador «A 12 - 9 B» con 🏐 en
  quien saca, ⇅ Girar y 🎤 Dictar (si la vista los pide: `onFlip`, `onVoice`) y ✕; el marcador sigue siendo A − B aunque la
  cancha esté girada. El 🏐 se apaga con `focus-bar__serve--off` (`visibility`), no con `hidden`: así no se descoloca la rejilla.
  Se sale con ✕, Esc (si no hay menú u hoja abiertos encima), al salir de la pantalla completa o al volver a la vista. En
  375 × 740 la cancha pasa de 183 × 366 a 295 × 590 px en Scout y de 150 × 300 a 291 × 583 px en Swipe.
- **Quién hizo cada flecha:** cada trayectoria parte de un círculo con la inicial del jugador (`swipeScout.playerLabels`: «Ana» → «A»;
  si dos comparten inicial, todas pasan a 2 letras; con nombres idénticos se usa «A1»). Se dibujan las 6 últimas del set,
  atenuadas según su antigüedad (discontinuas = error). El dibujo es de `ui/trajectory.js`, compartido con Stats.
- **Dictar (🎤, junto a ⛶ y también en la barra de «cancha grande»; igual en el Scout clásico, ver 6.1 ter):** abre
  `#rally-voice-dialog` (`views/rally-voice.js`, uno solo para las dos vistas, cada una con su `onUse`)
  con la cancha a escala y **18 zonas numeradas** que bajan por la pantalla (`ui/zone-map.js`): 1-9 campo de A, 10-18 de B,
  3 × 3 por campo (las mismas celdas que `aiCoach.landingZone` y las jugadas tipo). Empieza a escuchar solo
  (`voiceInput.dictate` con `continuous: false`: una frase, se para al callar); sin reconocimiento de voz (Firefox) se escribe.
  - **Qué entiende** (`core/voice-scout.js`, puro, `tests/voice-scout.test.js`; español e inglés sea cual sea el idioma):
    jugador por nombre, apellido o parecido por sonido (b/v, ll/y, c/z/s, h muda; una letra de diferencia), por id («A1»,
    «B 2», «jugador a 1»; «a 2» en minúscula es «hacia la 2») o por dorsal («dorsal 7»); gesto con los sinónimos de
    `SKILL_ALIASES` más verbos (`SPOKEN_SKILLS`: «levanta» = Dedos); zonas «del 8 al 14», «8 14», «desde el punto 8…»
    («zona/punto N» señala una zona, no el resultado), en letra («del ocho al catorce», «diez y seis») y «sixty» → 16; un solo
    número es la caída (o el origen tras «desde/del»); «punto», «error», «ace», «fuera», «red». Acierto: «acierto»,
    «anota», «buena», «kill», «good»…; error: «mala», «pierde», «erró», «se equivocó», «bad», «missed»… (`POINT_WORDS` /
    `ERROR_WORDS`; «bien» y «mal» sueltas no, dan dudas). «tocó el bloqueo», «block out», «off the block» (`findBlockOut`):
    si sale es punto del que atacó (`reason: 'block-out'`; sin caída dicha, salió) y «bloqueo» no cuenta como el gesto.
  - **Cómo lo convierte** (`resolve`): origen y caída al centro de su zona; el saque sale 1 m detrás del fondo en la columna
    dicha; «fuera» alarga la flecha hasta 1 m pasada la línea; «red» cae 0,5 m antes de la red en su campo. Equipo y
    punto/error como `swipeScout.suggest`; lo dicho manda sobre las zonas y lo cambiado a mano (`manualResult`) sobre todo
    (`resultSource`: `zones` · `said` · `manual`). Avisa de lo que falta y de jugadores que se parecen, zonas que no existen o
    de más, zona en el campo del otro equipo y lo dicho que no cuadra con dónde cae (`resultMismatch`: «punto» en su propio
    campo o «error» en el rival; con «fuera» no, pudo tocar al rival).
  - **Nadie golpea desde el campo rival:** si el jugador (o el equipo) dicho no cuadra con la zona de origen, `resolve` lee
    las dos zonas al revés (`mirrorZone`, `turned` / `autoTurned`), como al dictar la cancha real tras un cambio de lado sin
    haberla girado con ⇅: «Ana ataque del 14 al 8» se guarda del 5 al 11, punto. `turn: false` lo deja como se dijo y
    `turn: true` lo lee al revés a mano. Con sólo la caída no se puede saber: lo resuelve el aviso de `resultMismatch`.
  - **El diálogo:** el mapa marca el origen en violeta y la caída en verde azulado (tonos del mapa de calor), con la flecha y
    la inicial (se acorta en las zonas para no tapar el número; los números van encima). Tocar zonas corrige: sin origen, es
    el origen; luego la caída; con las dos, vuelve a empezar (se parte de las zonas que se ven y lo tocado queda tal cual).
    «Lo entendido» en chips; el de punto/error es un botón (`rally-voice__chip--toggle`, «⇄»): un toque lo cambia
    («cambiado a mano») y otro lo devuelve a lo que salía solo. Si se leyó al revés, una nota «↻ Leí las zonas al revés…» con
    «Dejarlo como lo dije» y «⇅ Girar la cancha» (gira la cancha del partido sin cambiar la jugada: las mismas zonas, ya como
    se ven); los avisos de lado y de lo dicho llevan «↻ Leer las zonas al revés» (`voice-panel__note-action`). Fijos abajo, «✔ Registrar · Ana»
    (Enter) y «✏️ Revisar», que abre la hoja de Swipe con la frase arriba y un aro en el jugador nombrado. Las piezas comunes
    con «Configurar hablando» (frase, 🎤, «Lo entendido», avisos y botones fijos) son el bloque `voice-panel` de `voice.css`.
  - El punto guarda además `voice: { text, from, to }` (`registerAction({ …, voice })`, reparado con `sanitizeVoice`): la
    posición es el centro de una zona, no el punto exacto. `from`/`to` van con A arriba; `flipped: true` dice que los números
    de la frase son los del otro lado (se leyó al revés o la cancha estaba girada, no las dos).

### 6.1 ter Dictar un punto en el Scout clásico

El mismo diálogo (`#rally-voice-dialog`) se abre con el 🎤 junto a «⛶ Cancha grande» (`#scout-voice`) y desde la barra de la
cancha grande (`courtFocus.create({ …, onVoice })`). `scout-view.useVoice`:

- **«✔ Registrar»**: `registerAction` con la caída (`coords`), el origen (`origin`, así el punto sale en las trayectorias y el
  mapa «Dónde se golpea» de Stats) y la frase (`voice`), como si se hubiera tocado al jugador en el menú.
- **«✏️ Revisar»**: `openMenu(caída, dictado)` abre el menú de siempre con punto/error y gesto marcados, la frase bajo el
  título (`action-menu__voice`), un aro en el jugador nombrado (`player-btn--suggested`, con el foco) y, en la cancha, el
  círculo de la caída y otro violeta en el origen (`court-marker--origin`). Al tocar al jugador se guardan también origen y frase.
- Por debajo de 520 px «⛶ Cancha grande» y «🎤 Dictar» se quedan en icono (`scout__label`, con `aria-label`) para caber en
  la línea del set sin quitarle alto a la cancha; por debajo de 360 px el set usa una letra algo menor.

### 6.2 Motor de reglas

```mermaid
flowchart TD
    P[Punto] --> W[getPointWinner: error → rival]
    W --> T{"¿Último set y maxSets > 1?"}
    T -->|sí| TB[umbral = ptsTiebreak]
    T -->|no| NR[umbral = ptsNormal]
    TB & NR --> S{"≥ umbral y ventaja ≥ 2"}
    S -->|no| SC{"total % 7 (5 en TB) = 0"}
    SC -->|sí| SIDE[🔄 Cambio de lado]
    S -->|sí| M{"¿sets ganados ≥ ceil(maxSets/2)?"}
    M -->|no| NEW[Nuevo set]
    M -->|sí| END["🏆 Partido decidido<br/>reloj parado · no admite más puntos"]
```

### 6.3 Llaves de eliminación directa

Se usa el **orden estándar de cabezas de serie** (`bracketSeedOrder`): para 8 plazas `[1,8,4,5,2,7,3,6]`. Los BYE son las semillas más altas, así que **nunca hay BYE vs BYE** y los pases se resuelven solos (`resolveByes`).

```mermaid
flowchart LR
    subgraph R1["Cuartos"]
        A["D1 vs BYE ✓"]
        B["D4 vs D5"]
        C["D2 vs BYE ✓"]
        D["D3 vs BYE ✓"]
    end
    subgraph R2["Semis"]
        E["D1 vs ganador"]
        F["D2 vs D3"]
    end
    G["Final"]
    A --> E
    B --> E
    C --> F
    D --> F
    E --> G
    F --> G
```

### 6.4 Queen & King of the Court

Formato de una sola cancha: no genera partidos (`matches: []`), sino un estado de pista en
`tournament.kotc` gestionado por `core/kotc-engine.js` (funciones puras, 10 tests).

```mermaid
flowchart LR
    R[Rally] --> W{¿Quién gana?}
    W -->|Trono| T["Trono +1 punto<br/>retador → final de la cola<br/>entra el siguiente"]
    W -->|Retador| C["Retador sube al trono SIN punto<br/>destronado → final de la cola"]
    T & C --> V{"¿Alguien llega al objetivo?<br/>¿o se acabó el tiempo con líder único?"}
    V -->|Sí| K[🏆 Campeón]
    V -->|Empate al acabar el tiempo| G[⚡ Punto de oro]
```

- **Estado:** `{ settings, teams, throne, queue, points, stats, rallies, timeUp, winnerId, timer, history }`.
  `queue[0]` es el retador. El trono se llama «Reina», «Rey» o «Trono» según la rama (`kotc.throne.F|M|X` en los diccionarios).
- **Historial traducible:** cada jugada guarda `label` (texto en español, respaldo para datos antiguos) y
  `code` + `params` (`throneWin`, `dethrone`, `adjust`, `timeUp`), que la vista pinta en el idioma activo.
- **Deshacer:** cada acción (rally, corrección ±1, fin de tiempo) guarda antes una instantánea en
  `history` (máx. 300). Deshacer restaura la última: devuelve exactamente cola, trono, puntos y campeón.
  El reloj no retrocede, porque el tiempo jugado es real.
- **Reloj:** arranca con el primer rally y se puede pausar (`timer.elapsedMs + runningSince`).
  `kotc-view` comprueba cada segundo el límite y llama a `markTimeUp`.
- **Vista:** `vista-kotc` no está en la barra inferior; se abre desde la tarjeta del torneo
  (`tournaments-view.openTournament`). Atajos: T/← trono, R/→ retador, Z deshacer. El botón «💰 Premios» abre
  el panel de premios en un diálogo.

### 6.5 Indicadores profesionales (side-out, break point, recepción)

Cada rally guarda **quién sacó** (`servingTeam`, calculado por `rules.getServingTeam`: saca quien ganó el
rally anterior; el primer rally de cada set lo saca el equipo que toca por alternancia según
`config.firstServer`) y, opcionalmente, **la recepción** (`reception: { playerId, grade }`, escala 0-3).
Si el rally trae recepción, `match-store.registerAction` guarda como `servingTeam` el **contrario al receptor**: así,
cuando el usuario corrige el equipo receptor («⇄ Recibió el otro equipo»), side-out y break point siguen cuadrando. El
saque del rally siguiente no cambia: lo sigue decidiendo quién ganó este.

```mermaid
flowchart LR
    P["points[] completos"] --> W["withServingTeam<br/>(reconstruye el saque en partidos antiguos)"]
    W --> F[filtros: tiempo y set]
    F --> PRO["computeProIndicators"]
    PRO --> SO["Side-out % = ganados recibiendo / recibidos"]
    PRO --> BP["Break point % = ganados sacando / sacados"]
    PRO --> REC["Recepción: media, % 2-3, % 3,<br/>side-out por calidad, receptores"]
```

`withServingTeam` debe aplicarse a la bitácora **completa** antes de filtrar, porque la reconstrucción
necesita la secuencia entera. En partidos antiguos sin `firstServer` se asume que sacó primero el equipo A.

### 6.6 Pipeline de estadísticas

```mermaid
flowchart LR
    P["points[]"] --> S["① set (alcance)"] --> T["② línea de tiempo"]
    T --> SUM[Resumen] & PRO[Indicadores pro] & FAME[Salón de la Fama] & DASH[Dashboard]
    T --> F["③ sin timeouts ④ minutos ⑤ jugador ⑥ acción ⑦ gesto"]
    F --> HM[Heatmap] & TAB[Tabla jugadores] & LOG["Bitácora (+ timeouts sin filtros)"]
```

- **Análisis por set:** con 2+ sets jugados, la tarjeta superior de Stats muestra «Todo el partido | Set 1 · 21-18 | …»
  (`stats-view.renderSetPicker` + `statsEngine.summarizeSets`). Acota todas las secciones del partido; el set se
  aplica **antes** que la línea de tiempo para que el «Play» recorra sólo ese set. «Limpiar filtros» no lo quita.
- **Mapa de calor por zonas:** tarjeta con dos mapas a escala, «🏐 Dónde se golpea» (`origen`: Swipe o 🎤) y «🎯 Dónde cae»
  (`coordenadas` reales). `statsEngine.computeHeatGrid(visible, getCoord)` cuenta jugadas en celdas de 1 m sobre la cancha
  más 2 m de zona libre (12 × 20 celdas; lo que cae más lejos va al borde) con puntos/errores y 5 niveles por intervalos
  iguales sobre 1..máx. `ui/heat-grid.js` lo pinta sobre `ui/court-svg.js`: un tono por mapa (violeta = golpe, verde
  azulado = caída; nunca rojo/azul, que son los equipos), tokens `--heat-origin-1…5` / `--heat-landing-1…5` con pasos
  propios en tema oscuro y alto contraste (validados para daltonismo), celdas vacías sin pintar, leyenda «Menos ■■■■■ Más ·
  N jugadas · máx. M por m²», `<title>` por celda y, al tocarla, el detalle («Campo de X: 2 jugadas · ✔ 2 · ✖ 0») en un
  lector `aria-live` (en móvil no hay hover). Respeta set, línea de tiempo y filtros.
- **Trayectorias:** tarjeta «Trayectorias (golpe → caída)» tras el mapa de calor (`stats-view.renderTrajectories`): dibuja las flechas
  de las jugadas **visibles** (respeta set, jugador, gesto y minutos) con la inicial de quien golpeó y una leyenda
  «A Ana · 2 jugadas». Sólo las tienen los rallies anotados en Swipe o dictados con 🎤 (`origen`); sin ellos explica dónde se registran.
- **Trayectorias en grande (⛶):** el botón de la tarjeta (y el de la del torneo, ver 6.7) abre `#trajectory-dialog`
  (`app-dialog--full`: ocupa toda la pantalla) con las mismas flechas, título y leyenda (`stats-view.openTrajectoryViewer`).
  La cancha toma el mayor tamaño con proporción 1:2 (`trajectory-viewer`, `container-type: size`). Si cambian los filtros,
  el partido en vivo o el idioma con el visor abierto, se pone al día (`refreshViewer`).

### 6.7 Estadísticas por torneo

Stats tiene un selector **«🏐 Partido | 🏆 Torneo»**. En modo torneo se ocultan las tarjetas de partido
(`.stats__match-only`) y `stats-view.renderTournamentStats()` pinta `#stats-tournament-body` con
`core/tournament-stats.js`. También se llega con «📊 Ver estadísticas» desde la pista Q&K y desde el detalle
del torneo (`VP.views.stats.showTournament(id)`).

```mermaid
flowchart LR
    T{Formato} -->|Queen & King| K["tournament.kotc.history<br/>(instantáneas)"]
    K --> RP["replayKotcRallies<br/>trono · retador · ganador"] --> KA[computeKotcAnalytics]
    KA --> G["📈 Gráfica de evolución<br/>(ui/line-chart.js)"] & HL["🏅 Destacados"] & KT["Defensa % · Retos % · Racha"]
    T -->|Round Robin / Eliminación| H["voley-history<br/>partidos con tournamentId"]
    H --> MS[computeMatchStats] --> DT["Dupla: puntos, sets,<br/>side-out, break point"] & PT["Jugador: pts, errores,<br/>eficacia (sólo Scout)"] & AN["«Analizar» → modo partido"]
    H --> TR["collectTrajectories<br/>(sólo jugadas de Swipe)"] --> TT["🎯 Trayectorias por dupla o jugador<br/>(+ ⛶ en grande)"]
    T -->|Round Robin / Eliminación| CL["tournamentEngine.computeStandings<br/>(incluye resultados manuales)"]
```

- **Q&K:** cada entrada `rally` del historial guarda el estado ANTES de la jugada; el de después es la
  siguiente instantánea (o el estado actual). El historial guarda 300 jugadas: con más, se avisa de que
  la gráfica y los porcentajes son parciales. Los premios de porcentaje exigen una muestra mínima de 3.
- **Gráfica:** colores categóricos en orden fijo (`--chart-series-1…8` en `tokens.css`, con pasos propios
  en tema oscuro), asignados por la dupla y nunca por su puesto; leyenda siempre, etiquetas directas
  sólo con ≤ 4 series que no se pisen, cruceta + tooltip con ratón, dedo o flechas ← →. Máximo 8 series.
- **Partidos:** el Marcador Vivo sólo guarda quién gana el punto (`Fast_A/B`): la tabla de jugadores sólo
  aparece con partidos anotados en Scout. El selector de partidos agrupa con `<optgroup>` por torneo.
- **Trayectorias del torneo:** tarjeta «🎯 Trayectorias del torneo» con un selector (`<optgroup>` Duplas / Jugadores,
  de más a menos jugadas) y su cancha. `collectTrajectories` junta las jugadas con `origen` de todos los partidos del
  torneo y **gira 180° las que la dupla jugó como B**, para que todas se vean como si atacara desde arriba (su izquierda
  y derecha se conservan); por eso todas salen con el color del equipo A y se distinguen por la inicial. Sin partidos
  de Swipe explica dónde se registran. No existe en Queen & King (no tiene partidos).

---

### 6.8 Premios de torneo

`tournament.prize = { enabled, feePerPlayer, clubFeePerPlayer, poolPercent, distribution: [60, 30, 10], entries: [{ name, p1, p2, paid: { p1, p2 }, amounts?: { p1 }, club?: { p1 } }] }`

```mermaid
flowchart LR
    PAY["entries[].paid / amounts / club<br/>(tarifa general o club + monto entregado)"] --> COL["Recaudado = Σ min(entregado, tarifa)"]
    PAY --> CHG["Vueltos = Σ max(0, entregado − tarifa)"]
    COL --> SPLIT["splitExact (mayor resto)<br/>sin redondear a miles, sin perder pesos"]
    SPLIT --> POOL["Bolsa = poolPercent %"] & ADM["Administración = resto"]
    POOL --> PLACES["Reparto por puestos (distribution)"]
    GROUPS["getRankGroups<br/>RR: clasificación (provisional hasta terminar)<br/>KO: campeón · finalista · semis comparten 3.º-4.º…<br/>Q&K: tabla de puntos de trono"] --> PLACES
```

- **Tarifa club opcional (`clubFeePerPlayer`):** si se configura (p. ej. \$7.000 frente a \$15.000 general, o \$0), cada jugador puede marcarse como inscrito en el club tanto al crear el torneo como en la pestaña «Premios».
- **Montos entregados y vueltos (`amounts`):** además del toque rápido para marcar el pago exacto, se puede escribir el valor exacto que entregó cada jugador. Los abonos parciales suman a lo recaudado y muestran cuánto falta; si entregó de más, la bolsa sólo cuenta hasta su tarifa y el excedente se muestra como **vuelto por devolver** (con aviso arriba, filtro «💸 Vueltos», botón «✓ Vuelto dado» y resumen en WhatsApp).
- La bolsa se calcula sobre lo **pagado**; lo esperado y lo pendiente se muestran aparte.
- Se activa al crear el torneo o después desde la pestaña «Premios».
  Reconfigurar o desactivar **conserva los pagos, montos y marca de club**.
- Los pases por BYE no ocupan puesto. Si hay más puestos premiados que duplas, el sobrante se avisa (`unassigned`).
- *Queen & King of the Court*: los puestos salen de su tabla (`kotcEngine.computeStandings`) y los jugadores de
  `tournament.kotc.teams`. Como no tiene detalle con pestañas, la pista abre el mismo panel en el diálogo `#modal-prizes`
  (`prizePanel.render(id, { host })`).

### 6.9 Pizarra táctica

Vista `vista-pizarra` (botón 🖍️ de la cabecera; no ocupa sitio en la barra inferior). Una cancha limpia, sin partido
necesario, para explicar jugadas.

```mermaid
flowchart LR
    PD[pointerdown] --> Q{¿Sobre una ficha?}
    Q -->|sí| DRAG["Arrastrar ficha<br/>(con cualquier herramienta)"]
    Q -->|no| TOOL{Herramienta}
    TOOL -->|✏️ Lápiz / ↗️ Flecha| DRAW["Trazo a mano alzada → simplify (RDP)<br/>→ pathData (curvas suaves); la flecha lleva punta"]
    TOOL -->|🧽 Goma| ERASE["findStrokeAt: borra el trazo<br/>a ≤ 0,4 m del dedo (también arrastrando)"]
    DRAG & DRAW & ERASE --> SAVE["instantánea para Deshacer (máx. 100)<br/>+ storage.saveBoard"]
```

- **Coordenadas** (`core/board.js`): unidades de pizarra, 10 = 1 m. Superficie 12 × 20 m (cancha de 8 × 16 m + 2 m de zona
  libre) → `viewBox 0 0 120 200`, cancha de (20, 20) a (100, 180), red en y = 100, el equipo A arriba. El mapa de calor
  por zonas usa la misma rejilla (`ui/court-svg.js` dibuja la cancha para los dos).
- **Colores:** tinta, equipo A, equipo B y rotulador (grueso y translúcido). Son tokens, así que funcionan en los 3 temas.
- **Fichas:** A1, A2, B1, B2 y balón, en una posición de recepción de partida («🔄 Recolocar fichas»). Con un partido en
  curso llevan la inicial de cada jugador (`swipeScout.playerLabels`); si no, «A1»…
- **Una por modalidad:** cancha, fichas (2 a 6 por equipo, en 6×6 en sus zonas de rotación) y guardado propios; en piso la
  superficie es 13 × 22 m (`viewBox 0 0 120 200` pasa a `0 0 130 220`, con líneas de ataque) y el CSS toma la proporción de
  `--board-ratio`. `board.getGeometry(modalidad)` da las medidas.
- **Persistencia:** `voley-board` (sin depender de ningún partido); `sanitizeBoard` repara lo guardado. Entra en la copia de
  seguridad y en el borrado total. Máximo 200 trazos.
- **PNG:** se clona el SVG copiando en línea los estilos calculados (fuera de la página no existen las clases ni los `var()`)
  y se rasteriza en un canvas a 960 × 1600.
- **Pantalla completa (⛶):** `board--expanded` convierte el panel en una capa fija sobre cabecera y barra inferior
  (z-index 2000; diálogos y avisos siguen encima porque van en la top layer) y, donde existe, pide además
  `requestFullscreen()` para ocultar las barras del navegador (en iPhone no hay API: basta la capa). Como el CSS usa una sola
  clase por selector, `setExpanded()` pone un modificador a cada pieza: `court-stage--fill` (la fila crece), `board__zone--fill`
  (`container-type: size`) y `board__surface--fill` (`width: min(100cqw, 60cqh)`, lo más grande con la proporción 3:5);
  herramientas en `btn-group-sm`, acciones en una fila de iconos (`board__actions--compact`, los nombres siguen en
  `title`/`aria-label`) y título y carriles con `hidden`. Se sale con «✕ Salir», Esc o al salir de la pantalla completa del
  navegador (`fullscreenchange`). En 375 × 740 la cancha pasa de ≈ 233 × 388 a ≈ 338 × 563 px.
- **Tema desde la pizarra:** fila con 🏖️ 🌙 ☀️. Son radios `.theme-picker__input` (grupo `boardTheme`), igual que los de
  Config (`appTheme`): `config-view` engancha todos los `.theme-picker__input` y `applyTheme()` marca el valor activo en los
  dos grupos, así que cambiar el tema en un sitio se refleja en el otro y se guarda en `voley-theme`.
- **Tamaño «A A A»** (radios `boardSize`, se recuerda en `voley-board-size`): `VP.board.SIZES = { m: 1, l: 1.25, xl: 1.5 }`.
  El panel recibe `board--size-l` / `board--size-xl`, que fijan `--board-scale`; `.board__tool`, `.board__action`,
  `.board__swatch` y `.board__theme` multiplican por él sus `--bs-btn-*` y su tamaño. Las fichas y el balón se escalan en el SVG
  alrededor de su centro con `board.tokenTransform(token, size)` (también al arrastrarlas y en el PNG). En pantalla completa
  las herramientas sólo pasan a `btn-group-sm` con el tamaño normal: si se pidió uno mayor, manda el elegido.
- **Atajos:** Z deshace (sólo en Dibujar) y Esc sale de pantalla completa mientras la pizarra está a la vista.
- **Dos modos** (radios `boardMode`, sin guardar: siempre abre en Dibujar): «✏️ Dibujar» y «🎬 Jugadas» (ver 6.13). Lo que
  pertenece a un solo modo lleva `data-board-mode="draw|plays"` y `board-view.applyMode()` lo muestra u oculta con `hidden`;
  en Jugadas se ocultan además los trazos y las fichas (no se borran) y el dedo no dibuja. La frase de ayuda se oculta por
  debajo de 860 px de alto para dejar sitio a la cancha.

### 6.10 Nombres al azar (Config)

Botón 🎲 (`<template id="tpl-random-name">`) al final de cada input de nombre del formulario de Config, dentro de su
`.photo-field`. `core/random-names.js`: jugador = nombre + apellido, del mismo género que el compañero si su nombre está en
la lista; dupla = «Tiburones Dorados» (ES) / «Golden Sharks» (EN) según el idioma activo. Nunca repite un nombre del
formulario. Tras rellenar lanza `input` para que se actualicen la foto por defecto y el selector de saque.

### 6.11 Recomendaciones con IA (Gemini, Claude, ChatGPT, DeepSeek, Grok)

Tarjeta «✨ Recomendaciones con IA» de Config: selector de partido (el en curso, si tiene puntos, y el historial del más
reciente al más antiguo), selector «Analizar para» (dupla A o B), «Tipo de análisis», selector «Asistente de IA» y botón «✨ Pedir
recomendaciones a {asistente}». El asistente elegido se recuerda (`voley-ai-assistant`) y una nota bajo el botón dice si se
abrirá con el texto escrito o habrá que pegarlo.

| Asistente | URL | ¿Precarga `?q=`? |
|---|---|---|
| Gemini | `gemini.google.com/app` | sí (no documentado oficialmente: por eso también se copia) |
| Claude | `claude.ai/new` | sí |
| ChatGPT | `chatgpt.com/` | sí |
| DeepSeek | `chat.deepseek.com/` | no: se abre vacío y se pega |
| Grok | `grok.com/` | sí |

```mermaid
flowchart LR
    M["Partido elegido<br/>(en curso o historial)"] --> D["aiCoach.buildMatchDigest<br/>(puro, testeado)"]
    D --> J["JSON compacto: partido, sets,<br/>equipos, jugadores, zonasDeCaida"]
    J --> P["t('ai.prompt' | 'ai.promptQuick',<br/>{ myTeam, rival, data })"]
    P --> C["exporters.openAssistant:<br/>copia el prompt (síncrono)"]
    C --> U{"buildAssistantUrl(prompt, id)<br/>¿admite ?q= y URL ≤ 8.000?"}
    U -->|sí| G1["url?q=prompt<br/>(Gemini, Claude, ChatGPT, Grok)"]
    U -->|no| G2["url sin texto<br/>(pegar con Ctrl+V)"]
```

- **Por qué un resumen y no el JSON completo:** el prompt viaja en la URL y Google rechaza URLs muy largas. El resumen trae
  marcador y sets, por dupla puntos ganados/directos, errores propios, side-out %, break %, aces, errores de saque y
  recepción media; por jugador (sólo si el partido se anotó en Scout/Swipe) puntos, errores, eficacia y desglose por gesto.
  Un partido del Marcador Vivo no inventa jugadores ni zonas.
- **Zonas de caída:** cuadrícula 3 × 3 del campo rival por equipo (`landingZone`): filas red / medio / fondo y columnas
  izq / centro / der **vistas desde quien golpea** (para A, que juega arriba, su izquierda es la x alta), más «fuera» y
  «enSuCampo». Cada celda es el texto «puntos/errores» («3/1») para que el JSON ocupe la mitad.
- **Copiar:** `exporters.copyText` usa `textarea` + `execCommand('copy')` de forma síncrona, porque justo después se abre
  otra pestaña (la API asíncrona falla si el documento pierde el foco y no existe en contextos no seguros). Debe
  llamarse dentro del clic para que el navegador no bloquee la pestaña.
- **Privacidad:** es lo único que sale del dispositivo (junto con «🎤 Dictar con IA» de la Pizarra, ver 6.14): nombres de
  duplas y jugadores y estadísticas del partido, dentro de una URL del asistente que abre el propio usuario. No hay API,
  clave ni servidor propio.
- **Tipo de análisis** (radios `aiDepth`, se recuerda en `voley-ai-depth`): mismo resumen JSON, distinto prompt.

  | | 📖 Completo (`ai.prompt`) | ⚡ Rápido (`ai.promptQuick`) |
  |---|---|---|
  | Para | Preparar el próximo partido con calma | Tiempo muerto o cambio de set |
  | Extensión pedida | Informe de ≈ 5 min de lectura (900-1.100 palabras) con títulos y viñetas | Máx. 120 palabras, sin introducción |
  | Contenido | Resumen · 2+ estrategias · 2+ debilidades con ejercicio · mapa 3×3 de ataque (+ gráfico) · plan en 3 claves | 2 estrategias · 2 correcciones · zona a atacar · clave del próximo set (una línea cada una) |

  `tests/ai-coach.test.js` comprueba que los dos, en ES y EN, llevan todas las variables y el JSON al final.
- Textos y respuesta en el idioma activo (`ai.prompt` / `ai.promptQuick` en `es.js` / `en.js`).
- El resumen lleva `partido.modalidad` (`{ superficie: 'playa'|'piso', jugadoresPorEquipo }`) y el prompt la nombra (`{{modality}}`).

### 6.12 Modalidades (playa 2×2 … 5×5, piso 6×6)

`MODALITIES` en `constants.js` describe cada una: `{ id, surface, teamSize, emoji, court: { width, length }, attackLine,
rules, sideChange, timeoutsPerSet, jerseys, pair }`. `core/modality.js` lo consulta desde un id, una config, un partido o un
torneo (`VP.modality.get(source)`): **sin `modality` es `'beach-2'`**, así que los datos antiguos no se migran.

| | Playa 2×2 | Playa 3×3 · 4×4 · 5×5 | Piso 6×6 |
|---|---|---|---|
| Cancha | 8 × 16 m | 8 × 16 m | 9 × 18 m (líneas de ataque a 3 m) |
| Sets por defecto | 3 a 21, tie-break 15 | igual | 5 a 25, tie-break 15 |
| Cambio de lado | cada 7 (5 en tie-break) | igual | sólo en el set decisivo, cuando alguien llega a 8 |
| Tiempos muertos por set | 1 | 1 | 2 |
| Textos | «dupla» | «equipo» | «equipo» |
| Dorsales | no | no | opcionales (`nA1`… en el partido, `n1`… en el torneo) |

- **Datos:** jugadores `pA1…pAn` / `pB1…pBn` y `config.modality` en el partido; `tournament.modality` y equipos
  `{ name, p1…pN, n1…nN }` (en partidos de llave `teamA_p1…`) en el torneo; pagos `paid.p1…pN`. Las coordenadas siguen en %
  (las dos canchas son 1:2) y los metros salen de `modality.courtMeters`.
- **Espacio de trabajo:** `services/active-modality.js` guarda la activa (`voley-modality`) y pone `data-modality` en el
  `<body>` (el CSS muestra las líneas de ataque con `--court-attack-display`). Torneos, selector de Stats, partidos de la
  IA y pizarra sólo muestran los de la activa; `i18n.otherModalitiesNote` pinta «Hay N … en otras modalidades».
- **«Dupla» o «equipo»:** `t('clave')` usa `clave_team` (y `clave_team_one/_other`) si existe y la modalidad activa no es de
  parejas. `tests/i18n.test.js` exige variante en todo texto que diga «dupla»/«pair».
- **N jugadores en pantalla:** `ui/roster.js` pinta botones compactos (con dorsal) y, con 3+, la recepción en dos pasos
  (receptor y nota). Config pinta sus filas desde `#tpl-config-player`; torneos desde `#tpl-team-player` (en 2×2 los
  jugadores son obligatorios y el nombre opcional; con más, al revés y plegados en «👥 Jugadores»).
- **Partido en curso de otra modalidad:** `ui/modality-switch.js` no deja cambiar y ofrece ir al partido o guardarlo en un
  archivo (`storage.exportCurrentMatch` → `VoleyScout_Partido_<A>_vs_<B>_<fecha>.json`, `{ app, kind: 'match', version, match }`).
  Config → Importar lo reconoce (`isMatchFile`) y lo retoma sin tocar el resto de datos; al arrancar, la modalidad activa
  pasa a ser la del partido cargado.
- **Pendiente (Fase 8):** suplentes, líbero y rotación en piso 6×6.

### 6.13 Jugadas animadas (Pizarra → «🎬 Jugadas»)

Segundo modo de la Pizarra para **explicar jugadas básicas de playa 2×2**: se elige una del selector y se ve animada con su
explicación por pasos. Plan completo en `docs/plan-jugadas-animadas.md` (pendientes: interacción a mitad de jugada,
glosario/IA/vídeo y vista 3D). El mismo selector lista las jugadas propias del entrenador (ver 6.14).

```mermaid
flowchart LR
    DATA["PLAYS (core/plays.js)<br/>metros · recorridos · toques · fases"] --> V["validate<br/>(tests: las 8 son posibles)"]
    DATA --> S["samplePlayer · sampleBall<br/>phaseAt · contactAt · skillAt"]
    S --> P["toBoard / projectBall<br/>metros → unidades de la pizarra"]
    P --> L["board-plays: capa SVG<br/>(sólo cambia atributos en cada frame)"]
    RAF["requestAnimationFrame<br/>dt ≤ 0,1 s · × velocidad"] --> S
```

- **Datos** (`core/plays.js`, puro, `tests/plays.test.js`): cada jugada es `{ id, modality, duration, winner, players:
  [{ id, team, role, track: [[t, x, y]…] }], ball: [{ t, at: [x, y, z], by, skill, arc? }…, { t, at: [x, y, 0] }],
  phases: [[inicio, fin]…] }` en **metros** (x 0-8, y 0-16 desde el fondo de A, red en y = 8, z = altura), no en unidades de
  pizarra: así sirven igual para una futura vista 3D. El último punto del balón con z = 0 es el bote (no existe si la
  jugada acaba con el balón vivo). `winner` es `'A'`, `'B'` o `null`. Están congeladas (`deepFreeze`).
- **Biblioteca (8):** `k1Cross` (side-out en diagonal), `lineShot`, `cutShot`, `seamServe` (ace a la costura),
  `blockSignal` (señales de bloqueo, acaba con el balón vivo), `blockPoint` (punto de bloqueo), `pullBlock` (el bloqueador
  se retira a defender) y `k2Counter` (contraataque). Papeles en `ROLES` (receptor, colocador, sacador, bloqueador…).
- **Animación:** jugadores entre puntos del recorrido con *smoothstep* (arrancan y frenan sin tirones); el balón avanza recto
  en planta y su altura sigue una parábola con el arco del gesto (`SKILL_ARC` → `ARCS`, o `arc` en el toque). Con red de
  hombres (2,43 m) el arco siempre pasa 0,15 m por encima (`segmentApex`).
- **Validación** (`validate`, la exige el test de la biblioteca): jugadores por equipo según la modalidad, recorridos
  ordenados y dentro de la superficie, toques a ≤ 1 m del jugador, saque detrás de la línea de fondo y primero, bloqueo a
  ≤ 0,5 m de la red, nadie toca en campo rival ni dos veces seguidas (salvo tras su bloqueo), ≤ 3 toques por lado, fases
  contiguas de 0 a `duration` y `winner` igual a `rallyWinner`.
- **Dibujo 2D** (`ui/play-player.js`, el reproductor que comparten la Pizarra y Stats; capa `g.plays__layer` encima de la
  cancha, sin eventos): la altura se ve subiendo
  el balón `HEIGHT_LIFT` (0,32 m de pantalla por metro) con su sombra en el suelo, una línea de caída y un tamaño algo mayor.
  Cada jugador lleva una muesca hacia el balón y, mientras toca, un destello y una insignia con el emoji y el color de su gesto
  (`plays__skill--c1…c7`, los mismos de `skill-chip`). El botón de trazo alterna «〰️ recorrido» (un tramo por toque con el
  color del equipo que golpea y la huella en el suelo), «✨ estela» (los últimos 0,7 s) y «🚫 nada»; el bote se marca con ✕.
  No usa `ui/trajectory.js`: esa capa trabaja en % de la cancha, sin altura.
- **Reproductor:** ⏮️ reiniciar, ▶️/⏸️, barra de tiempo (`form-range`, se puede arrastrar), velocidad ×0,5 · ×1 · ×1,5,
  ocultar el texto y trazo. Texto: «Paso N de M», título de la fase y explicación (`aria-live`). Al acabar espera 1,5 s y
  repite. Elegir una jugada la reproduce sola, salvo con `prefers-reduced-motion`. Teclado: Espacio reproduce/pausa y ← →
  saltan 0,5 s (no con el foco en un control). Se pausa al salir de la vista (`onLeave`).
- **Tamaño:** en este modo la cancha reserva 16rem de alto para los controles (`board__surface--plays`) y, al reproducir,
  `reveal()` desplaza la página para que cancha y controles queden sobre la barra inferior. En 375 × 740 la cancha mide
  247 × 412 px; en pantalla completa (⛶) 250 × 417 con los controles debajo.
- **Selector:** dos grupos, «Jugadas básicas» y «Mis jugadas» (valores `basic:<id>` / `mine:<id>`); ✏️ Editar y 🗑️ Borrar
  sólo aparecen con una propia elegida. Los controles del reproductor salen de `#tpl-play-controls` (los monta
  `play-player`, cambiando «__» por su prefijo en id, for y name).
- **Básicas sólo en playa 2×2:** en otra modalidad, mientras no haya jugadas propias, se ve el aviso `plays.onlyBeach`, que
  invita a crear una con «➕ Nueva».
- **Textos:** `plays.items.<id>.name / summary / phase1-3 / caption1-3` y `plays.roles.<papel>` en `es.js` y `en.js`;
  `tests/i18n.test.js` exige todas las claves de cada jugada de `PLAYS`. Texto y datos son propios (no se copió el de
  ningún simulador externo).

### 6.14 Jugadas propias (Pizarra → «🎬 Jugadas» → «➕ Nueva»)

El entrenador arma una jugada paso a paso y luego la reproduce con el mismo reproductor que las básicas. Funciona en todas
las modalidades, con sus jugadores y su cancha.

- **Datos** (`core/custom-plays.js`, puro, `tests/custom-plays.test.js`): `{ id, name, modality, createdAt, updatedAt,
  steps: [{ players: { A1: [x, y]… }, ball: [x, y], by: 'auto'|'none'|'A1'…, skill: 'auto'|'Saque'…, text }] }` en metros,
  como `core/plays.js`. Se guardan en `voley-plays` por modalidad (máx. 40 jugadas y 24 pasos); `sanitizeList` repara lo
  guardado.
- **Quién toca y con qué gesto** (`resolveSteps`): sin elegir, el jugador más cercano al balón (≤ 1,5 m). El gesto sale del
  orden de toques: el primero desde detrás del fondo es saque; junto a la red (≤ 0,8 m) tras un toque rival, bloqueo; si no,
  el 1.º, 2.º y 3.º de cada lado son antebrazos, dedos y ataque. Si en el último paso nadie toca el balón, ahí bota.
- **A jugada animada** (`toPlay`): cada paso dura el vuelo del balón con su gesto (`plays.flightTime`) o lo que tarde en
  colocarse el jugador que más corre (4,5 m/s), como mínimo 0,7 s. El título de cada paso es «🏐 A1 · Ataque» y su texto, la
  explicación que escribió el entrenador.
- **Editor** (`views/board-editor.js`): capa `g.editor__layer` sobre la cancha con las fichas del paso (se arrastran),
  dónde estaban en el paso anterior (tenues, con una línea hasta donde van), el recorrido del balón, un aro con el emoji del
  gesto en quien toca y ✕ si bota. **Tocar la cancha** lleva el balón ahí; **tocar a un jugador** sin arrastrarlo le da el
  balón, medio metro hacia la red. Debajo: ◀️ «Paso N de M» ▶️, ➕ Paso (copia las posiciones), 🗑️, ↩️ (también Z), «Toca el
  balón» y «Gesto» (automático, diciendo qué sale, o a mano), la explicación y 💾 Guardar / Cancelar (pide confirmar si hay
  cambios). Una jugada nueva empieza con las fichas donde están en «Dibujar»; hacen falta 2 pasos para guardarla.
- **Pantalla completa:** el editor se compacta (sin título, nombre, ayuda, línea de quién toca ni explicación; las etiquetas
  quedan para lectores de pantalla y los botones pasan a `editor__btn--sm`). En 320 × 640 la cancha mide 206 × 343 px.
- Pasar por «Dibujar» conserva el borrador; cambiar de modalidad lo descarta.
- **«🎤 Dictar con IA»** (botón junto al título del editor; `views/board-voice.js` + `core/ai-plays.js`, puro,
  `tests/ai-plays.test.js`). Sin clave ni API: la app no llama a ninguna IA. Diálogo `#voice-play-dialog` en 3 pasos:
  1. **Contar la jugada** escribiéndola o con 🎤 (`voiceInput.dictate`: Web Speech API continua con texto provisional; en
     Chrome para Android cada resultado final repite los anteriores y `mergeFinals` los funde). Debajo, «Jugadores: A1 Ana · …»
     con los nombres del partido en curso si es de la misma modalidad.
  2. **Pedírsela a la IA**: mismo selector y preferencia (`voley-ai-assistant`) que la IA de Config; «✨ Abrir» usa
     `exporters.openAssistant` (`?q=` o pegar) y «📋 Copiar» `copyText`, con el textarea dentro del diálogo (lo de fuera de un
     `<dialog>` modal es inerte). «Ver las instrucciones» muestra el prompt. Prompt: `plays.voice.prompt` con la cancha en
     metros (A arriba, red en el medio, qué es derecha para cada equipo), el formato (`{ name, steps: [{ players, ball, by,
     skill, text }] }`, en el primer paso todos y luego sólo los que se mueven, último paso `"by": "none"` = bote), los datos
     (`buildContext`: jugadores con nombre, posiciones del primer paso del editor, gestos) y un ejemplo (`buildExample`, que
     el test comprueba que se carga sin avisos en todas las modalidades). En 2×2 la URL mide ≈ 5.100 caracteres.
  3. **Pegar la respuesta**: `extractJson` la encuentra aunque venga con texto o en un bloque ```json (arregla comillas
     tipográficas y comas sobrantes) y `fromAssistant` la convierte en jugada: jugadores por id, nombre o «a 1», gestos con
     sinónimos en ES/EN, `[x, y]` o `{ x, y }`, quien no aparece se queda donde estaba y quien toca se acerca al balón si la IA lo
     dejó a más de 1 m. Errores (`plays.voice.errors.*`) dentro del diálogo; avisos de lo corregido (`plays.voice.warnings.*`)
     en el toast. La jugada sustituye a la del editor (conserva id, fecha y nombre escrito) y ↩️ la recupera.
  Lo escrito se conserva mientras dure el editor. En pantalla completa el botón se oculta.

### 6.15 Jugadas del partido y jugadas tipo (Stats)

Dos tarjetas de Stats que animan lo anotado con el reproductor de la Pizarra (`ui/play-player.js`). Plan y pendientes en
`docs/plan-simular-jugadas-stats.md`. Por ahora sólo playa 2×2 (`replay.onlyBeach` / `patterns.onlyBeach`).

```mermaid
flowchart LR
    P["points[] + withServingTeam"] --> S["inferServers<br/>(orden de saque de playa)"]
    P --> F["filtros de Stats"] --> L["puntos que se pueden repetir<br/>(jugador real, gesto, caída)"]
    L & S --> B["rallyReplay.buildRally<br/>(sólo el que se ve)"] --> PP[play-player]
    F --> G["rallyPatterns.computePatterns<br/>gesto + zona 3×3"] --> R["representative<br/>(mediana)"] --> B
```

- **Reconstrucción** (`core/rally-replay.js`, puro; `tests/rally-replay.test.js` la prueba también con 3.000 puntos al
  azar): lo anotado (jugador, gesto, caída y, en Swipe, origen) se dibuja exacto; el resto es lo típico del vóley playa y se
  marca `estimated` (tramos discontinuos y translúcidos, `plays__path--estimated`). Tipos: ace, error de saque, side-out
  (con recepción anotada o sin ella), recepción que acaba el punto, segundo toque, bloqueo y transición (en un break point,
  el rally intermedio se resume en un intercambio estimado). Sin recepción anotada, recibe el que ataca. El sacador sale de
  `inferServers` (cada equipo empieza el set con su jugador 1 y alterna al recuperar el saque): es una estimación.
  `replay = { kind, result, server, steps: [{ code, params }], quality: 'full'|'partial', consistent }`. `result` dice cómo
  acaba según dónde cayó (punto, fuera, a la red, falta…); `consistent: false` avisa de que lo anotado no cuadra.
- **«🎬 Jugadas del partido»** (`views/stats-replay.js`): ◀️ «Punto N de M» ▶️ con set, marcador y acción; 🟢 completa
  (Swipe) o 🟡 parcial; «Encadenar» pasa solo al siguiente al acabar; ⛶ mueve el cuerpo de la tarjeta a `#replay-dialog` y lo
  devuelve al cerrar (ahí funcionan Espacio y ← →). Respeta set, línea de tiempo y filtros, y se queda en el mismo punto
  mientras siga a la vista (la línea de tiempo repinta sin parar). Cada fila de la bitácora que se puede repetir lleva un 🎬
  (`statsReplay.indexOf`). Los textos de cada paso son `replay.phase.*` y `replay.caption.*` con los nombres del partido.
- **«🧩 Jugadas tipo»** (`core/rally-patterns.js` + `views/stats-patterns.js`, de `#tpl-patterns`, montada dos veces): por
  equipo, «✔ Así gana sus puntos» (sus `punto`) o «✖ Así falla» (sus `error`), agrupados por gesto y zona de caída vista
  desde quien golpea (`aiCoach.landingZone`: red / medio / fondo × izquierda / centro / derecha, fuera, no pasa la red). Un
  patrón necesita 3 jugadas (`MIN_SAMPLE`); las demás se cuentan aparte. Con jugadas de Swipe dice desde qué lado golpea (si
  coinciden dos tercios). Tocar un patrón anima su jugada promedio (mediana de caídas y orígenes, jugador y recepción
  habituales). En modo torneo (`#patterns-tournament-card`, no en Queen & King) junta todos los partidos del torneo y gira al
  campo A las jugadas en las que el equipo era B, como las trayectorias del torneo.

### 6.16 Configurar el partido hablando (Config)

Botón «🎤 Configurar hablando» (`#btn-config-voice`) sobre el formulario de Config. Abre `#config-voice-dialog`
(`views/config-voice.js`), que escucha hasta «Parar» (`voiceInput.dictate` continuo, lo dicho se suma a lo escrito) o deja
escribir, y al pulsar «✔ Poner en el formulario» (o Ctrl + Enter) rellena los campos para revisarlos antes de «Empezar
partido». No llama a ninguna IA.

```mermaid
flowchart LR
    T["«equipo a es tiburones el jugador 1 es ana…<br/>a 21 puntos por set 3 sets el mejor de 2»"] --> F["fold: sin tildes ni mayúsculas<br/>(misma longitud que el original)"]
    F --> R["① readRules: sets, puntos, tie-break,<br/>cambio de cancha, modalidad, dorsales → se tachan"]
    R --> M["② MARKERS: equipo A · jugador 2 · A1 · con … y … ·<br/>contra · entre … y … · saca primero"]
    M --> N["valor = texto hasta la siguiente marca<br/>nombre recortado del ORIGINAL y capitalizado"]
    N --> P["parse → { modality, teamA/B, players, jerseys, maxSets,<br/>ptsNormal, ptsTiebreak, firstServer, sideChangeEnabled, notes, warnings }"]
    P --> A["config-view.applyDictation<br/>(lo no dicho y lo bloqueado no se tocan)"]
```

- **Qué entiende** (`core/voice-config.js`, puro, `tests/voice-config.test.js`; español e inglés sea cual sea el idioma):
  - *Equipos:* «el equipo A es…», «equipo uno / primer equipo / local…», «… y el B es…», «el otro equipo es…»,
    «Tiburones contra Delfines», «partido entre Brasil y España»; un nombre suelto delante de «con …» o «contra …».
  - *Jugadores:* «el jugador 1 es…», «la segunda jugadora…», «A1 es Ana» (con espacio, sólo con la letra en mayúscula),
    «con Ana y Lucía», «jugadores Ana, Lucía y Marta», «los jugadores del equipo B son…», «del equipo B» tras el número.
    Sin equipo dicho, «jugador 1» repetido pasa al B y en 2×2 «jugador 3» es el primero del B. Una lista sin comas cuyas
    palabras son justo los huecos libres va una por jugador («Ana Lucía Marta y Sofía» en 4×4). Dorsales: «dorsal 7»,
    «con el número 7», «camiseta 7» (del jugador que se acaba de nombrar).
  - *Reglas:* «al mejor de 3 / best of 3», «2 de 3 sets», «gana quien gane 2 sets / first to 2» y «el mejor de 2» (→ 3 sets,
    con una nota), «un solo set», «3 sets a 21», «21 puntos por set», «sets a 25», «a 21» a secas (desde 5), «tie-break /
    desempate / el tercero / el último a 15»; «con / sin aviso de cambio de cancha» («cada 7 puntos» no son los puntos del set);
    «saca primero X» / «X saca primero» / «el saque es para el equipo B» (por equipo, nombre de equipo o de jugador, también
    los que ya hay en el formulario); «4 por 4», «2x2», «voleibol de piso», «vóley playa» («Playa» o «Arena» sueltas pueden ser
    un nombre y no cambian la modalidad). Si algo se dice dos veces, manda lo último.
  - Los números, en cifras o en letra («veintiuno», «twenty-one»). Sets distintos de 1, 3 o 5, puntos fuera de 1-50,
    jugadores que no existen, nombres de más, quien saca sin reconocer y lo que sobra («No entendí «…»») vuelven como avisos.
- **El diálogo:** ejemplo con los jugadores de la modalidad, frase + 🎤 (debajo, a todo el ancho: `voice-panel__input--stack`),
  «Lo entendido» como lista campo → valor (`config-voice__summary`, raya del color de cada equipo) con notas y avisos, y los
  botones fijos abajo. Lo que no se va a poder poner se ve tachado (`config-voice__locked`).
- **Qué se toca** (`config-view.applyDictation`): con otra modalidad y sin partido en curso ni de torneo, primero
  `activeModality.set` (el formulario se vacía con la nueva); luego cada campo dicho, lanzando `input` en los nombres (foto por
  defecto y etiquetas del saque). En un partido de torneo no se tocan los nombres de las duplas ni las reglas (como
  `syncTournamentLock`); los jugadores y el saque sí.

### 6.17 Lados de la cancha y ⇅ Girar (Scout, Swipe, dictado y Stats)

Plan en `docs/plan-giro-cancha.md`. Los equipos cambian de lado cada 7 puntos (5 en el tie-break; en 6×6, en el set
decisivo): la app deja claro dónde juega cada uno y puede verse como la cancha real.

- **Bordes y nombres:** `court__half--a/b` llevan por dentro de las líneas un borde del color del equipo (3 lados, no junto a
  la red; grosor `--court-side`: 4 px, 3 en `court--mini`, 2 en `court--tiny`) y un tinte (`--color-team-a/b-tint`, con su
  valor en los 3 temas). Detrás de cada fondo, una etiqueta `court__team` (`[data-court-team="A|B"]`, sin toques) con el
  nombre: Scout, Swipe, la cancha pequeña y las trayectorias de Stats y su visor (`court-zone--labeled` da el margen). En
  los SVG (mapa del dictado y mapas de calor) el borde lo dibuja `courtSvg.drawSides(geometry, { flipped })`.
- **Girar (⇅):** botón `#scout-flip` / `#swipe-flip` (sólo icono) y `data-focus="flip"` en la barra de la cancha grande
  (`courtFocus.create({ …, onFlip })`); todos llaman a `matchActions.flipCourt` → `store.toggleCourtFlip()` y un aviso «⇅ Ahora
  {equipo} juega arriba». Se guarda en el partido (`courtFlipped`, sobrevive a recargar y pasa al historial).
- **Sólo cambia cómo se ve:** `courtSides.apply(court, { flipped, nameA, nameB })` pone `court--flipped` (giro CSS de 180°:
  campos, marcadores y flechas giran solos) y endereza los textos (`court__team--upright`, `heat-dot--upright`,
  `trajectory.setFlipped`, que gira cada inicial sobre sí misma). Lo tocado o deslizado pasa por `courtSides.view(punto,
  flipped)` (`utils.mirrorPoint`: x → 100 − x, y → 100 − y) antes de guardarse; la hoja de Swipe se coloca según la pantalla.
- **Solo en cada cambio de lado:** si `rules.isSideChange` da true (sólo con el aviso de cambio de cancha activado),
  `applyPoint` gira la cancha y marca el punto con `courtFlip: true`; `undo` la devuelve. El aviso añade «⇅ La cancha se
  giró sola: ahora {equipo} juega arriba». Sin aviso queda el botón.
- **Dictado:** el mapa también se gira, pero los números se quedan en su sitio de la pantalla (1-9 arriba): se dice lo que se
  ve. `rally-voice` pasa lo dicho y lo tocado a A arriba con `voiceScout.mirrorZone` (n → 19 − n) antes de `resolve`, pinta
  zonas y flecha en pantalla, cambia los nombres de arriba y abajo y guarda `voice.flipped`. Si se dicta la cancha real sin
  haberla girado, el jugador nombrado lo delata: se lee al revés y el aviso ofrece «⇅ Girar la cancha» (ver 6.1 bis).
- **Stats** lee `match.courtFlipped` del partido elegido: cancha pequeña, trayectorias y su visor, mapas de calor
  (`heatGrid.setFlipped`, giro CSS del SVG) y dashboard se ven igual de girados. Las trayectorias del torneo, no (van todas al
  campo A). Las jugadas animadas y la Pizarra no se giran.
- **Filas de botones:** bajo 520 px (Scout) y 420 px (Swipe) los botones pierden relleno y hueco, y en Swipe el set y el
  cronómetro van uno encima del otro: la fila sigue en una línea de 320 a 1200 px. La barra de la cancha grande se compacta
  bajo 400 px.

## 7. Convenciones de código

### CSS — Bootstrap 5.3 + BEM

**Regla:** si Bootstrap lo resuelve, se usa Bootstrap; lo que no cubre, se escribe con BEM.

| Necesidad | Se resuelve con |
|---|---|
| Rejilla, espaciado, flex, tipografía, visibilidad | Utilidades de Bootstrap: `row`, `col-*`, `g-*`, `vstack`, `gap-*`, `d-flex`, `text-body-secondary`, `d-none d-sm-table-cell`… |
| Botones, tarjetas, formularios, tablas, pestañas, barras, avisos, badges | Componentes de Bootstrap: `btn btn-primary`, `card`, `form-control`, `form-select`, `btn-check`, `table`, `nav-underline`, `progress`, `toast`, `badge`, `alert`, `btn-close`, `spinner-border` |
| Identidad visual (naranja, arena, radios, sombras) | `css/bootstrap-theme.css`: reasigna las variables `--bs-*` a nuestros tokens. **Nunca** editar `bootstrap.min.css` |
| Variante de un componente de Bootstrap | Modificador BEM sobre su bloque: `btn--pulse`, `btn--dashed`, `btn--team-a`, `card--glass`, `card--narrow`, `progress--thin`, `toast--success` |
| Piezas del dominio | Bloques BEM propios: `court`, `heat-dot`, `scoreboard`, `match-card`, `bracket`, `reception`, `versus`, `live-board`… |

```
.bloque              → componente propio                   .match-card
.bloque__elemento    → parte interna                       .match-card__team-name
.bloque--modificador → variante / estado                   .match-card--finished
```

- **Modales:** no se usa `.modal` de Bootstrap (requiere su JS). Los diálogos son `<dialog>` nativos con el
  bloque BEM `app-dialog`, que ya trae foco atrapado, Escape y apilado. Tampoco se carga `bootstrap.bundle.js`.
- **Tema oscuro:** `config-view.applyTheme()` pone `data-theme` (nuestros tokens) y `data-bs-theme`
  (modo de color nativo de Bootstrap) en el `<body>`.
- **Estados de JS:** se usan las clases de estado de Bootstrap (`.active`, `.show`) o modificadores BEM
  (`view--active`, `reception__grade--active`).
- **Ojo con `.vstack`:** además de `display:flex` fuerza `align-self: stretch`; un bloque que deba quedar
  centrado dentro de la vista necesita `align-self: center` en su CSS (ver `.scout`).
- Una sola clase por selector en el CSS propio (especificidad plana). Nada de `#id`.
- **Mix** permitido cuando un nodo es dos bloques: `class="card card--glass filters"`.
- Colores siempre con **tokens** (`var(--color-surface)`), nunca valores fijos en componentes → los 3 temas funcionan en toda la app.
- Mostrar/ocultar con el atributo HTML `hidden` (gana siempre gracias a `[hidden]{display:none!important}` en
  `base.css`: el de Reboot no basta, porque las utilidades `.d-flex`/`.vstack` se declaran después con `!important`).
- **Cero estilos inline** en el HTML. Sólo JS asigna `left/top/width` dinámicos.
- **SVG y `hidden`:** los elementos SVG no tienen la propiedad `.hidden`; se usa `node.toggleAttribute('hidden', bool)`.
  Las clases de SVG llevan sus grosores en unidades del `viewBox`, no en píxeles.
- **Móvil sin scroll horizontal:** todo hijo de un flex que pueda encogerse lleva `min-width: 0`; las etiquetas largas se
  recortan (`text-overflow: ellipsis`) o se quedan en icono bajo un ancho dado, manteniendo `aria-label`/`title`. Hay que
  comprobarlo a 320 px: un solo botón que desborde ensancha también la barra inferior fija.
- **Gestos con el dedo:** las superficies que dibujan o deslizan llevan `touch-action: none` y usan Pointer Events con
  `setPointerCapture`; para que la página siga pudiendo desplazarse se ponen carriles de scroll a los lados.

### JavaScript

- Cada archivo empieza con un bloque `@file` que explica su responsabilidad.
- Funciones públicas documentadas con **JSDoc** (`@param`, `@returns`, `@typedef`).
- Comentarios del **por qué**, no del qué.
- `'use strict'`, `const` por defecto, sin variables globales salvo `window.VP`.
- Todo texto del usuario → `escapeHtml()` antes de `innerHTML`, o `textContent`.

### Textos e idiomas (i18n)

- **Ningún texto visible escrito a mano** en vistas ni HTML sin clave: todo pasa por `VP.i18n.t('grupo.clave', params)`.
- HTML estático: `data-i18n="clave"` (texto), `data-i18n-html="clave"` (sólo textos propios con `<strong>`/`<kbd>`),
  `data-i18n-attr="placeholder:clave;title:clave"`. El español sigue escrito en el HTML como respaldo legible.
- Un elemento cuyo contenido pinta JS **no** lleva `data-i18n` (se pisaría): lo traduce su vista.
- `t()` **no escapa**: si el resultado va a `innerHTML` con datos del usuario, escapa esos datos antes de pasarlos.
- Plurales con `clave_one` / `clave_other` y `t('clave', { count })`. Dinero con `i18n.money()` (COP, sin decimales si es entero).
- Cada vista se repinta en `VP.i18n.onChange(...)`; las plantillas clonadas se traducen con `VP.language.translate(fragmento)`.

---

## 8. Cómo probar

```bash
npm test          # 213 tests (modalidades incluidas): js/core (reglas, saque, torneos, Queen & King, premios, estadísticas, mapa por zonas,
                  # Swipe y el dictado de un punto por zonas, configurar hablando, pizarra, jugadas animadas y propias, jugada por voz con IA, repetición de puntos, jugadas tipo, nombres al
                  # azar, resumen para la IA, avatares)
                  # + diccionarios i18n (paridad ES/EN y claves usadas)
```

Además, durante el desarrollo se usan pruebas end-to-end con Chrome headless (por CDP, fuera del repo): partidos completos,
deshacer entre sets, filtros, dashboard y radar, torneos con BYE, resultado manual, Marcador Vivo con teclado, tema oscuro,
migración de datos v1, backup y descargas; Swipe (gesto, propuesta, etiquetas, carriles); pizarra (dibujar, flecha, goma,
fichas, deshacer, guardado, PNG); jugadas animadas (las 8, reproductor, trazo, inglés, pantalla completa, aviso en otras
modalidades); editor de jugadas propias (crear, dar el balón tocando al jugador, deshacer, guardar, editar, borrar, 3×3,
pantalla completa); «🎤 Dictar con IA» (dictado con un reconocimiento de voz falso inyectado antes de cargar, prompt en la URL
del asistente, respuestas malas, carga y ↩️, nombres del partido, 3×3 y 6×6, inglés; copiar exige un clic real: un `.click()`
por CDP no cuenta como gesto del usuario); dictar en Swipe (reconocimiento falso, texto provisional, registrar y revisar en la
hoja, tocar zonas, saque, fuera, red, Enter, avisos, cancha grande, inglés, 6×6 con dorsal, sin reconocimiento de voz, tema
oscuro, 320 a 768 px); dictar en el Scout clásico (registrar con origen y frase, revisar con el menú marcado y el aro, sin
jugador, cancelar, cancha grande, fila del set en una línea de 320 a 1200 px); configurar hablando (dictado continuo con texto
provisional, «Lo entendido», rellenar el formulario, lo no dicho se conserva, cambiar a 4×4, 6×6 con dorsales, avisos, partido
en curso y de torneo con lo bloqueado tachado, inglés, sin reconocimiento de voz, tema oscuro, 320 a 768 px); lados de la cancha
y ⇅ (bordes y nombres, girar a mano y en la cancha grande, tocar y deslizar girada y lo guardado con A arriba, recargar, giro
solo en el cambio de lado y Deshacer, dictar con la cancha girada, Stats y dashboard girados, tema oscuro, filas en una línea de
320 a 1200 px); dictado con el lado y el resultado (leer al revés solo y a mano, «Dejarlo como lo dije», chip de punto/error
ida y vuelta, revisar con el resultado cambiado, aviso de lo dicho que no cuadra, «⇅ Girar la cancha» desde el aviso, tocar
zonas tras leer al revés, «tocó el bloqueo» en el diálogo y en la hoja de Swipe, inglés, tema oscuro, 320 a 768 px); jugadas del partido (tipos de punto, 🎬 de la bitácora, encadenar, ⛶, filtros); jugadas tipo (partido y
torneo); mapas por zonas (celdas, niveles, filtros, tema oscuro); 🎲; y **cada vista a 320, 360,
375 y 390 px sin scroll horizontal**. En Chrome headless `Input.synthesizeScrollGesture` no desplaza: para probar el scroll
táctil se usa `Input.dispatchTouchEvent`, siempre con un control positivo.

---

## 9. Guía rápida: dónde tocar para…

| Quiero… | Dónde |
|---|---|
| Añadir un gesto técnico | `SKILLS` en `js/core/constants.js` + su nombre en `skills.*` y `awards.*` de `js/i18n/es.js` y `en.js` (menú, filtros, premios, radar y CSV se generan solos) |
| Añadir o cambiar un texto | La clave en `js/i18n/es.js` **y** `en.js` (el test `tests/i18n.test.js` avisa si falta en alguno o si el HTML/JS usa una clave inexistente) |
| Añadir un idioma | Nuevo `js/i18n/xx.js` + entrada en `LANGUAGES` de `constants.js` + `<script>` en `index.html` + botón en `.lang-switch` |
| Repartos de premios predefinidos | `PRIZE_PRESETS` / `PRIZE_DEFAULTS` en `constants.js` (+ opción en `#tpl-prize-settings` y su texto) |
| Puestos premiados de un formato nuevo | `getRankGroups` en `core/prize-engine.js` (+ tests) |
| Cambiar reglas de set / cambio de lado | `DEFAULT_RULES`, `SIDE_CHANGE_EVERY` en `constants.js`; lógica en `core/rules.js` |
| Puntos de clasificación Round Robin | `STANDING_POINTS` en `constants.js` |
| Nuevo formato de torneo | `TOURNAMENT_FORMAT` en `constants.js`, `core/tournament-engine.js` (+ tests) y `views/tournaments-view.js`. Si no usa partidos, un motor propio como `core/kotc-engine.js` + su vista |
| Nueva estadística de torneo | `core/tournament-stats.js` (+ tests) → `renderTournamentStats` en `stats-view.js` + textos `tStats.*` |
| Nueva métrica del jugador | `computePlayerProfile` en `core/stats-engine.js` → `player-dashboard.js` → `exporters.js` |
| Nuevo tema | Bloque `[data-theme="…"]` en `css/tokens.css` + opción en el `theme-picker` de `index.html` y en `.board__themes` (pizarra); si es oscuro, `data-bs-theme="dark"` en `applyTheme()` |
| Nueva vista | `<section class="view">` + botón `bottom-nav__item[data-view]` + `VP.router.register()` en su archivo de vista. La barra ya tiene 6 accesos (el máximo cómodo a 320 px): una vista secundaria se abre desde la cabecera (como la Pizarra) o desde otra vista (como la pista Q&K) con `VP.router.go(id)` |
| Cambiar persistencia (p. ej. backend) | Sólo `js/services/storage.js` |
| Mostrar la foto de un jugador/dupla en otra pantalla | `VP.photos.playerSrc(name)` / `teamSrc(name)` (con avatar por defecto de respaldo) |
| Añadir o cambiar avatares de ejemplo | `PLAYER_PRESETS` / `TEAM_PRESETS` en `js/core/avatars.js` (+ `tests/avatars.test.js`) |
| Cambiar lo que propone el Scout por gesto | `suggest` en `js/core/swipe-scout.js` (+ `tests/swipe-scout.test.js`) |
| Cambiar lo que entiende el dictado de un punto (Scout y Swipe) | `parse` / `resolve` en `js/core/voice-scout.js` (+ `tests/voice-scout.test.js`): palabras en `NUMBER_WORDS`, `ZONE_MARKERS`, `SPOKEN_SKILLS`, `POINT_WORDS` / `ERROR_WORDS`, `TOUCH_WORDS` / `BLOCK_WORDS`…; cuándo se lee al revés, `autoTurned` en `resolve`; distancias en `BEHIND_BASELINE` / `OUT_BEYOND` / `NET_GAP`; textos `rallyVoice.*` |
| Cambiar lo que entiende «Configurar hablando» | `readRules` (sets, puntos, tie-break, cambio de cancha, modalidad, dorsales) y `MARKERS` (equipos, jugadores, listas, «contra», saque) en `js/core/voice-config.js` (+ `tests/voice-config.test.js`); qué se pone en cada campo, `applyDictation` de `config-view.js`; textos `configVoice.*` |
| Mostrar de quién es cada campo en otra cancha, o girarla | Etiquetas `<span class="court__team court__team--a" data-court-team="A" aria-hidden="true" hidden>` (y B) dentro del `.court` (+ `court-zone--labeled` si la zona es compacta) y `VP.courtSides.apply(court, { flipped, nameA, nameB })` en su `render()`; lo que se toque pasa por `VP.courtSides.view(punto, flipped)`; capas con texto: `trajectory.setFlipped`, `heat-dot--upright`. El borde y el tinte salen solos del CSS de `court__half` |
| Poner «cancha grande» en otra vista con cancha | `VP.courtFocus.create({ area, zone, court, toggle, onUndo })` (la barra sale de `#tpl-focus-bar`) y llamar a `update({ nameA, nameB, scoreA, scoreB, serving, canUndo })` en su `render()`; lo que deba ocultarse en ese modo lleva `data-focus-hide` |
| Poner carriles de scroll junto a otra superficie táctil | Envolverla en `.court-stage` con dos `.scroll-rail` (copiar el marcado de Swipe) y `court-stage__zone` en la superficie; las flechas ya funcionan |
| Cambiar el tamaño de celda o los niveles del mapa por zonas | `HEAT_GRID` en `js/core/stats-engine.js` (+ tests); colores en `--heat-origin-*` / `--heat-landing-*` de `tokens.css` (los 3 temas, validados) |
| Cambiar los tamaños «A A A» de la Pizarra | `SIZES` en `js/core/board.js` (+ test) y sus modificadores `board--size-*` en `board.css` |
| Añadir herramienta o color a la Pizarra | `TOOLS` / `COLORS` en `js/core/board.js`, radio en `#vista-pizarra`, estilo `board__stroke--*` / `board__head--*` en `board.css` y textos `board.*` |
| Añadir o cambiar una jugada animada | Entrada en `PLAYS` de `js/core/plays.js` (metros; `tests/plays.test.js` la valida con `validate` y comprueba el paso de la red) + textos `plays.items.<id>.*` en `es.js` y `en.js` (y `plays.roles.<papel>` si el papel es nuevo). El selector, la leyenda y los pasos se generan solos |
| Cambiar el arco del balón de un gesto | `SKILL_ARC` / `ARCS` en `js/core/plays.js` (o `arc` en un toque concreto); cuánto sube el balón en pantalla, `HEIGHT_LIFT` |
| Cambiar cómo se reconstruye un punto en Stats | `buildRally` en `js/core/rally-replay.js` (+ `tests/rally-replay.test.js`, que valida cada rally con `plays.validate`); textos `replay.*` |
| Cambiar cómo se agrupan las jugadas tipo | `computePatterns` / `MIN_SAMPLE` en `js/core/rally-patterns.js` (+ tests); textos `patterns.*` |
| Cambiar el prompt o cómo se lee la respuesta de «🎤 Dictar con IA» | Texto en `plays.voice.prompt` de `es.js` y `en.js` (el test exige sus variables y claves); datos, ejemplo y lectura en `buildContext` / `buildExample` / `extractJson` / `fromAssistant` de `js/core/ai-plays.js` (+ `tests/ai-plays.test.js`); sinónimos de gestos en `SKILL_ALIASES` |
| Cambiar las reglas del editor de jugadas propias | `resolveSteps` / `toPlay` en `js/core/custom-plays.js` (+ tests); la vista en `js/views/board-editor.js` |
| Reproducir jugadas en otra pantalla | `VP.playPlayer.create({ controls, prefix, describe })`, luego `attach(svg, geometry)` y `setPlay(play)` (los controles salen de `#tpl-play-controls`) |
| Cambiar las listas de nombres al azar | `FEMALE` / `MALE` / `SURNAMES` / `TEAM_WORDS` en `js/core/random-names.js` (+ tests) |
| Cambiar el prompt o los datos que se envían a la IA | Texto en `ai.prompt` (completo) y `ai.promptQuick` (rápido) de `js/i18n/es.js` y `en.js`; datos en `buildMatchDigest` de `js/core/ai-coach.js` (+ `tests/ai-coach.test.js`); asistentes (URL y parámetro) en `AI_ASSISTANTS` y límite en `AI_MAX_URL_LENGTH` de `constants.js` |
| Añadir o cambiar una modalidad | `MODALITIES` en `constants.js` (+ `modality.names/long.<id>` en `es.js`/`en.js`, posiciones de fichas en `LAYOUTS` de `core/board.js` y `tests/modality.test.js`); el selector de la cabecera se genera solo |
| Añadir otro asistente de IA | Una entrada en `AI_ASSISTANTS` de `constants.js` (`param: null` si no admite precargar el prompt) + su URL en el test de `tests/ai-coach.test.js`; el selector, el botón y la nota se generan solos |
| Añadir foto a otro input de nombre | `VP.photoPicker.attach(input, VP.photos.KIND.PLAYER)` + `commit(input, nombreFinal)` al enviar |

---

## 10. Cambios respecto a la v1 (marzo 2026)

**Bugs corregidos:** BYE que nunca avanzaban · bitácora sin metros · borrado total que no borraba torneos · cronómetro congelado tras recargar · XSS / nombres con apóstrofe · resultado manual fijo a 3 sets y sin validar · ganador del cuadro comparado como texto · partidos a 1 set jugados a 15 · se podía seguir anotando con el partido terminado · `finishMatch` aceptaba empates en torneo · radar que ignoraba el color (`var()` en canvas) · descargas CSV que se cortaban con `#` · tema oscuro con tarjetas blancas fijas · empezar un partido de torneo sobrescribía el partido en curso.

**Funcionalidades nuevas:** clasificación Round Robin · campeón y barra de progreso · nombres de ronda en las llaves · historial de partidos en Estadísticas · copia de seguridad · avisos no bloqueantes y diálogos accesibles · atajos de teclado en Marcador Vivo · indicador de saque en Scout · avisos de fin de set y cambio de lado también en Scout · cronómetro que arranca con el primer punto · timeouts visibles en la bitácora · filtros con nombres de jugadores · botón «Limpiar filtros» · jugadores de cada dupla guardados en el torneo.

**Deuda técnica pendiente:** suplentes, líbero y rotación en piso 6×6 (Fase 8) · el avatar por defecto se elige por hash del nombre, sin tener en cuenta el género · las vistas aún generan HTML con template strings (un micro-framework de componentes sería el siguiente paso) · no hay tests automáticos de UI dentro del repo · Bootstrap se carga por CDN: sin conexión la app pierde los estilos (para una PWA conviene copiarlo a `vendor/`).

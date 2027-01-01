# AGENTS.md — Projekt-Leitplanken `wimmelbuch-studio`

> **Status:** Verbindliche Projekt-Leitplanken, Architektur-Landkarte und Quality Gates (Stand nach Gesamt-Sanierung Pakete A–D, abgestimmt zwischen Owner & PO).

## 1. Projekt & Rollengrenzen

`wimmelbuch-studio` erzeugt aus denselben Buch-Konfigurationen (`books/<id>/book.config.json`) drei Zielsysteme:

1. **Lokaler Studio-Editor** — `src/server.mjs` (Express-freier Node-HTTP-Server für lokale Vorschau, Editor-API und PDF-Trigger).
2. **Statische GitHub-Pages-PWA** — `src/scripts/build-pages.mjs` → `dist/pages/` (Prod über `main`, Dev-Vorschau über `dev` via `.github/workflows/deploy-pages.yml`).
3. **Druck-Export** — A4-Querformat-PDF-Generator (`src/pdf/build-pdf.mjs`).

**Rollengrenze:** Produktentscheidungen, Features, Inhalte, Buchtexte, Badges und Suchziele liegen beim **PO**. Technische Aufgaben passen Code, Build oder Qualitätssicherung an — bestehende Produkttexte und Feature-Umfänge bleiben ohne ausdrückliche PO-Freigabe unverändert.

## 2. Architektur-Landkarte

### Web-App (`src/web/`)
- `index.html` — App-Shell inkl. frühem synchronem Boot-Guard (`room-door-boot` & `hub3d-direct-boot`), Start-Ladebildschirm (`#room-door-loader` & `#hub3d-loading`), Lazy-Laden des viewport-passenden `#room-door-poster` (`door-poster-mobile.webp` vs. `door-poster-desktop.webp`, 0 unnötige Poster-Requests bei `direct_shelf=1`, 2D-Fallback oder `prefers-reduced-motion`), Three.js-Importmap, `#hub3d-stage` (ohne Beta-Text/Exit; `#hub3d-perf` strikt `DEV-ONLY`), `#hub3d-collectibles-modal`, `#confirm-modal` und `#btn-toggle-hub3d`.
- `app.js` — Zentraler Einstiegspunkt, App-State, Buch-/Szenen-Orchestrierung, `mediaAssetUrl()`/`sceneAssetUrl()`-Versioning, früher Startup-Auto-Update-Hook, paralleler 3D-Hub-Start mit automatischem 2D-Fallback & View-Routing.
- `storage.js` — Zentraler, kanal-isolierter Speicher-Adapter (`dev:`-Key-Präfix für `localStorage` & `sessionStorage` im DEV-Kanal; `PROD` ignoriert `dev:*`, `WB1-`-Backup bleibt kanalflexibel unpräfixt).
- `confirm-modal.js` — Einheitliches In-App-Bestätigungs-Modal (`#confirm-modal`, über `overlay-manager.js`, Vollbild-/Escape-/Android-Back-sicher, ersetzt `window.confirm()`).
- `utils/html.js` — Zentrales `escapeHtml()`, `stripLeadingStars()`, sicheres `renderAllowedBoldHtml()` (ausschließlich literale `<b>...</b>`-Tags) und `sanitizeHexColor()` (Hex-Validierung für Inline-Farben).
- `audio.js` — **Einziger gemeinsamer `AudioContext`-Hub** (`getSharedAudioCtx`, `unlockStoryAudio`, `playShortTone`, `playChime`, `playCelebrationFanfare`, `vibrateFeedback`).
- `fullscreen.js` — Zentraler Vollbild-Controller (`isFullscreenSupported`, `isFullscreenActive`, `createFullscreenController` inkl. Respektierung manueller Vollbild-Ausstiege via `fullscreenchange`).
- `overlay-manager.js` — Zentraler Modal-/Popover-Stack auf Basis von `nav-history.js` (`openOverlay`, `closeOverlay`, `transitionOverlay` ohne Ghost-History, globales `Escape`, Fokus-Management, `suppressNextClick`).
- `settings-actions.js` — Gemeinsame Einstellungs-Action-Fabrik für 2D-Popover (`settings-backup-ui.js`) und 3D-Optionen-Bar (`hub3d-options-ui.js`).
- `settings-backup-ui.js` — Einstellungs-Popover (inkl. `3D-Wohnzimmer`-Umschalter, Raumfahrt-Optionen & Vollbild-Schalter), Backup-Modal (Replace-Import & v3-Auto-Backup-Wiederherstellung), Reset-Modal, Was-ist-neu-Panel, automatisches Startup-Update beim Laden (`runStartupAutoUpdate` mit Loop-Guard) und Waiting-SW-PWA-Update-Lifecycle (`initPwaUpdater`, `MEDIA_CACHE v2` bleibt erhalten).
- `hub3d-controller.js` — Dynamischer 3D-Hub-Orchestrator (`apartment-3d.js` strikt per `import()` geladen — 2D-Fallback parst kein Three.js), Splash-Fortschritt, Boot-Klassen, Station-/Pause-/Resume-Steuerung & automatische 2D-Fallbacks.
- `boss-controller.js` — Bosskampf-Orchestrierung (HUD, Phasenwechsel, Intro, Sieg-Zertifikat, Speicherzustand, `contentHash`-versionierte Boss-Kacheln & Media-Hashes für Boss-TTS).
- `boss-logic.js` / `boss-mode.js` — Pure Boss-Spiellogik sowie Black-Hole-Intro, Gegenangriffe & Sieg-Overlay.
- `bookshelf-ui.js` (~522 Z.) — Bücherregal-Rendering (2D-Fallback: Staffel-Ebenen, Sammelbild-Buchrücken inkl. schlanker `1:2,3`-Spines & Stahl-Buchstützen/Props, Cover-Lock-Layout, Boot-Controller).
- `book-reader-ui.js` (~523 Z.) — Extrahierter Hardcover-/Spread-/Single-Page-Buchreader (`343×570 px` auf Mobile Portrait, Seitenpunkte, Stammgäste-Steckbriefe, 3D-Umblättern).
- `room-tour.js` — Schlanker Wohnungstür-Poster-Controller (`createRoomDoorController`, `crossfadeOut`, `pendingAction`-Queue), WebGL-Erkennung (`detectWebGlSupport`), 3D/2D-Modus-Auflösung (`resolveHub3dMode`, `parseHub3dQueryOverride`) & Offline-GLB-Cache-Prüfung (`isHub3dCachedOffline`). *(Alle 6 früheren `room-tour-*.mp4` wurden in Etappe 3 abgelöst.)*
- `apartment-3d.js`, `apartment-3d-env.js`, `apartment-bookshelf-3d.js`, `apartment-collectibles-3d.js`, `trophy-inspector-3d.js`, `collectibles-ui.js`, `hub3d-options-ui.js` — Begehbarer Three.js-3D-Wohnzimmer-Hub (`prod` & `dev`, dynamisch geladen — 2D-Fallback parst kein Three.js) mit minimalem Three.js-Kern (`vendor/three/{three.core,three.module}.js`, `GLTFLoader.js`, `BufferGeometryUtils.js`, `SkeletonUtils.js`).
- `viewer.js` — Hochauflösender 2D-Kachel-Canvas-Viewer (Zoom/Pan/Ellipsen/Rotation/QA-Overlays).
- `intro-comic.js` — 4-Tafel-Story-Intro-Comic mit 2-Tip-Skip-Schutz & Sprachausgabe.
- `story-intro.js` — Gesprochene Welt-Briefings (`audioHash`-versionierte MP3s bzw. Lesetimer bei `devOnly`-Büchern) & WebAudio-Stimmen-FX (re-exportiert `getSharedAudioCtx`/`unlockStoryAudio` aus `audio.js`).
- `progression.js` — Kampagnen-Reihenfolge, Freischaltungen, Query-Flags & `v3`-Migration (inkl. automatischem `WB1-` Pre-Migration-Backup).
- `updates.js` — Snapshot-Diff, Szenen-Hash-Abgleich, `WB1-` Backup-Codec & Re-Export von `escapeHtml`.
- `nav-history.js` — History-API-Stack mit Android-Back- & Exit-Guard-Schutz.
- `season2-mechanics.js` — Staffel-2-Suchketten & Lootbox-Trophäen.
- `tutorial-coach.js` — Interaktiver Erststart-Tutorial-Coach.
- **Dynamisch / Kanal-isoliert (nie statisch in Prod importieren!):**
  - `editor.js` — Lokaler Studio-Editor (nur `studioMode`).
  - `qa-mode.js` — In-App-Prüf-Modus (nur `dev` & `studioMode`).
  - `viewer-3d.js` + `vendor/three/addons/{controls/OrbitControls,environments/RoomEnvironment}.js` — 3D-GLB-Viewer für das eingefrorene 3D-Archiv (nur `dev` & `studioMode`).

### CSS-Partials (`src/web/styles/`)
`src/web/styles.css` ist ein reines `@import`-Manifest für lokalen Dev-Betrieb (`src/server.mjs`). `src/scripts/build-pages.mjs` bündelt alle Partials beim Build in eine **einzige** `dist/pages/styles.css` (1 HTTP-Request, kein `dist/pages/styles/`-Ordner):
- `01-tokens.css` — Design-Tokens, Reset, Grundhilfen.
- `02-base-layout.css` — Topbar, Buttons, Views, gemeinsame Badges/Tags/Sterne, Toasts.
- `03-room-tour.css` — Wohnungstür-Startscreen, `html.room-door-boot`-/`.hub3d-direct-boot`-Blitzer-Schutz & nahtloses Poster-Crossfade.
- `04-bookshelf.css` — Urban-Jungle-Wohnraum, 2D-Fallback-Bücherregal, Buchrücken-Sammelbild, Boot-Animation.
- `05-book-reader.css` — Doppelseiten-Buchreader, Hardcover-Ansicht, Stammgäste, Seiten-Umblättern.
- `06-search-viewer.css` — Suchansicht, Canvas-Viewer, Auto-Fade-HUD, Boss-HUD, 3D-Viewer.
- `07-intro-story.css` — 4-Seiten-Comic-Intro, Tutorial-Coach, Welt-Briefings.
- `08-modals-settings.css` — Einstellungs-Popover, Backup-Dialog (inkl. Auto-Backup), Was-ist-neu, Reset-, Freischalt- & Loot-Modals.
- `09-editor-qa.css` — Studio-Editor & In-App-QA-Prüf-Modus (strikt `dev`/Studio, in `--channel prod` ausgeschlossen).
- `10-responsive.css` — Breakpoints inkl. Mobile Portrait (`390×844`), Mobile Landscape (`844×390`), `pointer: coarse` Touch-Targets & `prefers-reduced-motion`.
- `11-hub3d.css` — 3D-Wohnzimmer-Hub, 6-Slot-Dock, Optionen-Bar, 360°-Trophäen-Inspektor & Sammel-Archiv (`prod` & `dev`).

### Build-, QA- & Pipeline-Skripte (`src/scripts/`)
- `build-pages.mjs` — Multi-Book-PWA-Build (`--channel prod|dev`), CSS-Bundling (inkl. `11-hub3d.css`, exkl. `09-editor-qa.css` in `prod`), Asset-Optimierung, minimaler Three.js-Kern in `prod` (`PROD_VENDOR_THREE_FILES`), `DEV_ONLY_ROOM_HUB_FILES` (`trophies-s2.glb`), `mediaVersions`-Hashing (`?v=<hash>` für `room-hub`, `trophies` & `storyIntro`-MP3s + `contentHash` für Szenen-/Boss-Kacheln & GLB), synchrones `bootMediaVersions` in `index.html`, Static-Import-Precache-Prüfung, Waiting-Service-Worker (`GET_VERSION`/`SKIP_WAITING`, `SHELL_CACHE`, `MEDIA_CACHE v2` inkl. `?v=`-Pruning & On-Demand-Caching für `room-hub`).
- `discover-books.mjs`, `validate-all.mjs`, `validate-book.mjs`, `scene-hash.mjs` — Dynamische Buch-Erkennung (inkl. 6 Staffel-2-Welten in `herr-niemand-gaming-1`), Web/Full-Validierung inkl. nicht-blockierender Asset-Soft-Warnings (`> 6,5 MB` Kachel-Summe, `> 950 KB` Einzeltile, `> 400 KB` Roh-Avatar-/Speaker-PNG) & Content-Hashing.
- `qa-audit.mjs`, `verify-crops.mjs`, `analyze-diff.mjs`, `patch-blend.mjs`, `slice-viewer-tiles.mjs`, `tile-upscale.mjs`, `generate-story-audio.mjs` — Bild-, Kachel-, Naht-, Audio- & QA-Werkzeuge.
- `blender/` — Blender-Asset-, `room_tour`- (inkl. Plain-glTF-Export & `BVHTree`-Physics-Audit) & `trophies/`-Skripte (strikte Plattform- & PII-Freiheit).

## 3. Verbindliche technische Konventionen & Modul-Leitplanken

### Modul-Leitplanken (verbindlich ab Issue #9)
- **Weiches Größenlimit:** Neue oder refaktorierte Fachmodule unter `src/web/` bleiben deutlich unter **~500–600 Zeilen**; keine monolithische Rück-Expansion von `app.js` oder `styles.css`.
- **Zentrale Dienste nutzen:**
  - HTML-Escaping & sicheres Bold-Markup ausschließlich über `src/web/utils/html.js`.
  - Sämtliche WebAudio-SFX und Haptik ausschließlich über `src/web/audio.js` (keine separaten `new AudioContext()`-Instanzen in Feature-Modulen; stets `ctx.state === 'running'` prüfen).
  - Modals/Popovers über `src/web/overlay-manager.js` anbinden (`transitionOverlay` beim Übergang aus `#settings-popover`, globales `Escape`, Fokus-Rückführung, `suppressNextClick` gegen Click-Through).
  - Vollbild-Aufrufe ausschließlich über `src/web/fullscreen.js`.

### Koordinatenkonvention
- Suchziele verwenden normierte Koordinaten `x, y ∈ [0, 1]`.
- `radius` (bzw. `rx`, `ry`, optional `rot`) skaliert einheitlich gegen die **Bildhöhe `H`** (`rPx = radius * H`, gültiger Bereich `[0.005, 0.25]`).
- `src/web/viewer.js`, `src/pdf/build-pdf.mjs`, `src/scripts/verify-crops.mjs` und `src/scripts/validate-book.mjs` teilen diese Formel — Änderungen an der Geometrie immer über alle vier Stellen abgleichen.

### `.gitignore`-Grenze & Offline-PWA-Invariante
- Hochauflösende 23-MP-`scene.png`, `base.png`, `*-sheet.png`, `prompts.json`, `storyboard.json` und `assets-3d/**/*.blend` bleiben lokal außerhalb von Git; im Repo liegen `4×2`-WebP-Kacheln (`tiles/`) plus `thumb.webp`.
- Jede statisch importierte Datei unter `src/web/` (inkl. `utils/*.js`) muss in `PRECACHE_URLS` (`src/scripts/build-pages.mjs`) stehen; der Build bricht andernfalls mit Fehler ab.
- `editor.js`, `qa-mode.js`, `viewer-3d.js`, `vendor/three/addons/controls/OrbitControls.js`, `vendor/three/addons/environments/RoomEnvironment.js`, `assets/room-hub/trophies-s2.glb`, `assets/trophies/s2/`, `devOnly`-Bücher, `season2-spines.webp`, `#hub3d-perf` und `*.mp4` dürfen niemals im `--channel prod`-Artefakt landen.
- `version.json` bleibt im Service Worker und Client strikt `no-store` (Network-Only); `SHELL_CACHE` + `MEDIA_CACHE v2` inkl. `?v=`-Cache-Busting/Pruning und On-Demand-Caching für `assets/room-hub/` (nicht in `PRECACHE_URLS`) bleiben erhalten.

### Security & Plattform
- Dynamische Texte aus `book.config.json` stets über `escapeHtml()` (oder `renderAllowedBoldHtml()` im Web bzw. `renderAllowedPdfHtml()` für `<b>`/`<strong>`/`<em>`/`<br>` im PDF) ausgeben; Theme- & Marker-Farben einheitlich per Hex-Regex `/^#[0-9a-fA-F]{3,8}$/` (`sanitizeHexColor`) validieren.
- Dateisystem-Zugriffe im lokalen Server (`src/server.mjs`, inkl. `/icons/icon-192.png`-Fallback mit 0 × 404) und PDF-Server (`src/pdf/build-pdf.mjs`) immer über `resolveInside()` via `path.relative` gegen Path-Traversal absichern; mutierende lokale API-Routen (`PUT`/`POST`) prüfen `Origin` (nur `localhost`/`127.0.0.1`) und `Content-Type`.
- Keine Windows-only-Pfade ohne Linux/macOS-Fallback und keinerlei persönliche Pfade/Session-IDs in Skripten.

## 4. Quality Gates & Pflicht-Checks

Vor jedem Commit/PR alle Gates ausführen und echte Ausgaben prüfen:

1. **Lint & Syntax:**
   - `npm run lint` (Biome Korrektheitsregeln inkl. `noUndeclaredVariables`, `noUnusedImports`, `noUnusedVariables`)
   - `find src tests -type f \( -name '*.js' -o -name '*.mjs' \) -print0 | xargs -0 -n1 node --check`
   - Python-Syntax-Check (in CI automatisch aktiv): `python3 -B -c "import pathlib, py_compile, tempfile; ..."` ohne `.pyc`-Dateien im Worktree
2. **Buch- & Asset-Validierung:**
   - `npm test` (`validate-all.mjs --web` inkl. nicht-blockierender Soft-Warnings für große Kacheln/Roh-Avatar-PNGs, Exit 0)
3. **Unit-Tests:**
   - `npm run test:unit` (Kernlogik, Geometrie, Progression, Migration, Audio/Overlay/Fullscreen, PWA-Cache-Invalidierung, dynamische `storyIntro`-Prüfung für Prod vs. `devOnly`, Security, Build-Isolierung)
4. **PWA-Build, Dual-Channel-CI & Headless-Browser-Smoke-Tests:**
   - `node src/scripts/build-pages.mjs --channel prod` + `node src/scripts/build-pages.mjs --channel dev` (auf `dev`-PRs/Pushes läuft in CI zusätzlich ein vollständiger PROD-Leak-Check + Prüfung aller 6 `herr-niemand-gaming-1`-Welten)
   - `npm run test:smoke` (prüft Desktop `1280×720` & Mobile Portrait `390×844` inkl. nahtlosem Tür-Poster-Boot → 3D-Hub, 3D↔2D-Schalter & automatischen 2D-Fallbacks, exakter `343×570 px`-Reader-Größe, `>= 40 px` Touch-Targets & Lazy-Door-Poster, Mobile Landscape `844×390` inkl. nicht-blockierender Info-Toasts, True-Offline `MEDIA_CACHE v2` für 3D-Hub & 8/8 Kacheln bei gestopptem Server, Staffel-2 WCAG-Kontrast `>= 4,5:1` auf `.target-name` & `.story-toggle-btn`, Boot-2-Tip-Skip, v2→v3 Auto-Backup-Migration, Escape-Verhalten & Studio-Server 0 × 404)
5. **3-Stufen-Bild- & Rahmen-Kontrolle (bei neuen oder geänderten Welten):**
   - `npm run qa:audit -- --book <id> --scene <sceneId>` (`targets-sheet.png`, `seams-top.png`, `interior-grid-1/2.jpg`).

## 5. Verbindliche Produkt- & Betriebsregeln (PO-abgestimmt)

- **Keine globalen Spielstand-Resets mehr ab Staffel 2 (PO-Entscheidung Issue #9):** Nach dem einmaligen `v3`-Neustart zu Staffel 1 (mit automatischem `WB1-` Pre-Migration-Backup unter `wimmelbuch_pre_v3_auto_backup` und 1-Klick-Wiederherstellung) werden ab Staffel 2 keine globalen Spielstand-Resets mehr durchgeführt.
- **Legacy-`previews/` entfernt:** Der historische `previews/`-Ordner ist endgültig gelöscht. Vorab-Vorschauen laufen über den isolierten `dev`-Kanal (`wimmelbuch-studio-dev`).
- **`books/herr-niemand-3d-prototyp/`:** Bleibt eingefrorenes `devOnly`-Archiv und wird nicht verändert.
- **Backup der lokalen 23-MP-Druck-Rohdaten:** Erfolgt regelmäßig extern durch den PO und bleibt außerhalb von GitHub.

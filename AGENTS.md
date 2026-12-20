# AGENTS.md — Projekt-Leitplanken `wimmelbuch-studio`

> **Entwurf:** Die 3 Quality Gates in Abschnitt 3 sind abgestimmt. Produktnahe Entscheidungen in Abschnitt 4 sind als `[OFFEN — PO-Abstimmung]` markiert — bitte dort direkt im PR kommentieren.

## 1. Projekt & Rollengrenzen

`wimmelbuch-studio` erzeugt aus denselben Buch-Konfigurationen (`books/<id>/book.config.json`) drei Zielsysteme:

1. **Lokaler Studio-Editor** — `src/server.mjs` (Express-freier Node-HTTP-Server für lokale Vorschau, Editor-API und PDF-Trigger).
2. **Statische GitHub-Pages-PWA** — `src/scripts/build-pages.mjs` → `dist/pages/` (deployt über `.github/workflows/deploy-pages.yml`).
3. **Export-Pipelines** — Druck-PDF (`src/pdf/build-pdf.mjs`) und Einzeldatei-Offline-HTML (`src/scripts/build-offline.mjs`).

**Rollengrenze:** Produktentscheidungen, Features, Inhalte, Buchtexte, Badges und Suchziele liegen beim **PO**. Technische Aufgaben passen Code, Build oder Qualitätssicherung an — bestehende Produkttexte und Feature-Umfänge bleiben ohne ausdrückliche PO-Freigabe unverändert.

## 2. Verbindliche technische Konventionen & Fallen (Ist-Stand)

### Koordinatenkonvention
- Suchziele verwenden normierte Koordinaten `x, y ∈ [0, 1]`.
- `radius` skaliert einheitlich gegen die **Bildhöhe `H`** (`rPx = radius * H`, gültiger Bereich `[0.005, 0.25]`).
- `src/web/viewer.js`, `src/pdf/build-pdf.mjs`, `src/scripts/verify-crops.mjs` und `src/scripts/validate-book.mjs` teilen diese Formel — Änderungen an der Geometrie immer über alle vier Stellen abgleichen.

### `.gitignore`-Grenze (Rohdaten vs. Web-Assets)
- Hochauflösende 23-MP-`scene.png` (gekachelter Szenen), `base.png` und `niemand-sheet.png` bleiben lokal außerhalb von Git; im Repo liegen `4×2`-WebP-Kacheln (`tiles/`) plus `thumb.webp`.
- Im frischen Clone stets `npm test` (`validate-all.mjs --web`) ausführen — `npm run validate:all` erwartet lokale Druck-Rohdaten und schlägt ohne sie fehl.

### Offline-PWA-Invariante
- Jede statisch importierte Datei unter `src/web/` muss in `PRECACHE_URLS` (`src/scripts/build-pages.mjs`) stehen, damit die installierte PWA vollständig offline startet.
- Studio-only-Code (wie `src/web/editor.js`) nur dynamisch im Studio-Modus laden.
- `version.json` bleibt im Service Worker und Client strikt `no-store` (Network-Only), damit Update-Prüfungen nie im Cache hängen bleiben.

### Security & Plattform
- Dynamische Texte aus `book.config.json` im Web-UI stets über `escapeHtml()` ausgeben (analog zu `src/web/editor.js` und `src/pdf/build-pdf.mjs` — auch bei Änderungen in `src/web/app.js` einhalten).
- Dateisystem-Zugriffe im lokalen Server immer über `path.relative` gegen Path-Traversal prüfen (`resolveInside()`-Muster in `src/server.mjs`).
- Keine neuen Windows-only-Pfade ohne Linux/macOS-Fallback einführen (vgl. `CHROME_PATH` in `src/pdf/build-pdf.mjs`).

### Buch-Erkennung & Editor-Integrität
- Keine neuen hartkodierten `BOOKS`-Arrays anlegen — neue Skripte entdecken Bücher dynamisch über `books/*/book.config.json` (wie `listBooks()` in `src/server.mjs`).
- Bei Änderungen in `src/web/editor.js` beim Szenenbild-Tausch `scene.tiles`/`scene.thumb` konsistent halten und beim Löschen von Figuren verwaiste `target.characterId`-Referenzen vermeiden.

## 3. Quality Gates (abgestimmt)

Vor jedem Commit/PR alle **aktiven** Gates ausführen und echte Ausgaben prüfen. Ziel-Gates erst als Pflicht voraussetzen, sobald die zugehörigen Skripte im Repo existieren.

### Gate 1 — Statische Validierung & Syntax `[AKTIV]`
- `npm test` (`src/scripts/validate-all.mjs --web`) läuft fehlerfrei durch.
- Syntax-Check (`node --check`) auf allen `.js`- und `.mjs`-Dateien unter `src/`:
  ```bash
  find src -type f \( -name '*.js' -o -name '*.mjs' \) -exec node --check {} +
  ```

### Gate 2 — PWA-Build & Artefakt-Prüfung `[AKTIV + AUSBAU GEPLANT]`
- **Sofort aktiv:** `npm run build` (`src/scripts/build-pages.mjs`) baut fehlerfrei nach `dist/pages/`.
- **Geplanter Ausbau (nach PO-Abstimmung):** Automatische Prüfung auf `dist/pages/`:
  - alle statischen ESM-Imports unter `src/web/` stehen in `sw.js` (`PRECACHE_URLS`),
  - keine `*-sheet.png` oder Entwurfs-Previews landen im Produktiv-Artefakt,
  - Einhaltung der mit dem PO abgestimmten Asset-Größenbudgets.

### Gate 3 — Automatisierte Kernlogik-Tests `[ZIEL-GATE — noch aufzubauen]`
- Leichtgewichtige, dependency-freie `node --test`-Suite für:
  - Build-Artefakt-Integrität (`dist/pages/` & `sw.js`-Precache),
  - `src/server.mjs`-API & Pfadsicherheit (`resolveInside()`),
  - `SceneViewer`-Koordinaten- und Trefferlogik (`x, y, radius * H`).

## 4. Offene Punkte zur Abstimmung mit dem PO (Entwurf)

> Bitte im PR-Diff direkt an den jeweiligen Punkten kommentieren. Abgestimmte Entscheidungen wandern anschließend als verbindliche Regeln in Abschnitt 2 oder 3.

### `[OFFEN — PO-Abstimmung]` Asset-Größenbudgets für Web-Bilder
- **Vorschlag:** Szenen im Web/Handy einheitlich als `4×2`-WebP-Kacheln statt >2-MB-PNGs ausliefern; Web-Cover als WebP `< 500 KB` (Druck-Cover bleibt lokal hochauflösend).
- **Zu klären:** Sollen auch die älteren großen Szenen-PNGs in `books/herr-niemand/` (derzeit 3–28 MB) auf WebP-Kacheln umgestellt werden, um Ladezeiten und Datenverbrauch am Handy zu senken?

### `[OFFEN — PO-Abstimmung]` Umgang mit Entwurfs-Previews
- **Vorschlag:** Entwurfs-Vorschauen (wie aktuell `src/web/preview/welt6/`) künftig in einen eigenen `previews/`-Ordner mit bewusstem Opt-in legen statt unter `src/web/preview/`, damit sie nicht automatisch im Live-Build landen — und nach Release der jeweiligen Welt aufräumen.

### `[OFFEN — PO-Abstimmung]` Release- & Git-Workflow
- **Vorschlag:** Automatische Vorab-Prüfung per `pull_request`-Trigger in `.github/workflows/deploy-pages.yml` ergänzen (Prüfung vor dem Live-Gang, Deploy weiterhin nur auf `main`).
- **Vorschlag:** `UPDATE-UND-HOCHLADEN.bat` gegen blindes `git add .` absichern, damit keine Arbeitsentwürfe oder temporären Dateien versehentlich hochgeladen werden.

### `[OFFEN — PO-Abstimmung]` Zukunft des lokalen Studio-Editors & dynamische Buch-Liste
- **Frage:** Wird der lokale Browser-Editor (`src/web/editor.js`) künftig aktiv genutzt und gepflegt, oder bleibt der Arbeitsablauf skript-/dateibasiert?
- **Vorschlag:** Buch-Listen in `build-pages.mjs` und `validate-all.mjs` dynamisch aus `books/` ermitteln statt über fest eingetragene `BOOKS`-Arrays.

### `[OFFEN — PO-Abstimmung]` Offene Produkt- & Betriebsfragen
- **`depthLayers` / „+ 3D“-Labels** (in `books/herr-niemand/book.config.json`, aktuell vom Viewer ungenutzt): Später als echtes Feature umsetzen oder ungenutzte Daten/Labels bereinigen?
- **Fortschrittsangaben („8 Welten“)** auf Cover/Badges (`herr-niemand-weltreise` hat aktuell 5 Welten, `wo-steckt-leo` 1 Welt): Als geplanter Zielstand so belassen oder an die tatsächlich spielbaren Welten koppeln?
- **Backup der lokalen 23-MP-Druck-Rohdaten:** `scene.png`, `base.png` und `niemand-sheet.png` liegen per `.gitignore` nicht in Git — wie und wo sind die Druck-Originale langfristig gesichert?
- **Sichtbarkeit von `storyboard.json`:** `books/herr-niemand-weltreise/storyboard.json` liegt im öffentlichen Repository (nicht in der Live-App, aber auf GitHub einsehbar) — soll das öffentlich bleiben oder privat/ausgeschlossen werden?

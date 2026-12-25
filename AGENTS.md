# AGENTS.md — Projekt-Leitplanken `wimmelbuch-studio`

> **Status:** Verbindliche Projekt-Leitplanken und Quality Gates (abgestimmt zwischen Owner & PO). Regeln mit dem Hinweis *(Zielbild / Umsetzung folgt)* sind verbindlich beschlossen, werden aber erst in Folge-PRs im Code umgesetzt — bis dahin nicht als bereits implementiert voraussetzen.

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
- Keine neuen hartkodierten `BOOKS`-Arrays anlegen — neue Skripte entdecken Bücher dynamisch über `books/*/book.config.json` (wie `listBooks()` in `src/server.mjs`, Standard-Buch `herr-niemand-weltreise`).
- Bei Fehlerbehebungen in `src/web/editor.js` beim Szenenbild-Tausch `scene.tiles`/`scene.thumb` konsistent halten und beim Löschen von Figuren verwaiste `target.characterId`-Referenzen vermeiden.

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
- **Geplanter Ausbau** *(Zielbild / Umsetzung folgt)*: Automatische Prüfung auf `dist/pages/`:
  - alle statischen ESM-Imports unter `src/web/` stehen in `sw.js` (`PRECACHE_URLS`),
  - keine `*-sheet.png` (inkl. `leo-sheet.png`, `niemand-sheet.png`), keine `storyboard.json` und keine ungefragten Entwurfs-Previews im Produktiv-Artefakt bzw. PWA-Cache,
  - Einhaltung der Asset-Größenbudgets aus Abschnitt 4.

### Gate 3 — Automatisierte Kernlogik-Tests `[AKTIV]`
- `npm run test:unit` (`node --test tests/*.test.mjs`) läuft fehlerfrei durch (inkl. Build-/Koordinaten-/Ellipsen-/Rotations-, Progression-, Update- und QA-Modus-Tests).

### Gate 4 — Verbindliche 3-Stufen-Bild- & Rahmen-Kontrolle (Bestand & ab Buch 4) `[AKTIV]`
- Vor jedem Release einer neuen oder geänderten Welt `npm run qa:audit -- --book <id> --scene <sceneId>` ausführen:
  1. **Ziel-Kontaktblatt (`targets-sheet.png`):** Alle Erkennungsrahmen (inkl. `rx`, `ry`, optional `rot`), Fadenkreuze, Warn-Badges (`OVERLAP`, `EDGE-CLIP`, `BIG-CIRCLE`, `LOW-CONTRAST`) **und** den exakten deutschen `hint`-Text direkt unter jedem Crop visuell gegenprüfen.
  2. **Naht-Anomalie-Scanner (`seams-top.png`):** Bei mehrteiligen Welten (`2×2`, `3×3`, `5×5`) die Top-8 Nahtstellen in 1:1-Vollauflösung prüfen; echte Übergänge per `patch-blend.mjs` chirurgisch heilen.
  3. **100-%-Innenflächen-Raster (`interior-grid-1.jpg`, `interior-grid-2.jpg`):** Vollflächen-Prüfung auf KI-Bildfehler, Anatomie-Glitches, Geisterobjekte und unerwünschten Kauderwelsch-Text.
- Nach dem Live-Deploy kann zusätzlich der geheime **In-App-Prüf-Modus** (5× Tippen auf die Versionszeile unten in `⚙️` oder `?qa=1`) genutzt werden, um Restpunkte punktgenau auf dem Handy zu pinnen und als Markdown/GitHub-Issue zu exportieren.

## 4. Verbindliche Produkt-, Asset- & Betriebsregeln (PO-abgestimmt)

### Asset-Größenbudgets (alle Bücher) *(Zielbild / Umsetzung folgt)*
- Web-/Handy-Szenen werden einheitlich als `4×2`-WebP-Kacheln (bzw. WebP) plus `thumb.webp` statt großer Einzel-PNGs ausgeliefert — auch die bestehenden Alt-PNGs in `books/herr-niemand/` (derzeit 3–28 MB) werden auf WebP/Kacheln umgestellt.
- Web-Cover werden als WebP `< 500 KB` ausgeliefert; hochauflösende Druck-Originale bleiben lokal für den PDF-Export erhalten.
- Keine `*-sheet.png` (inkl. `leo-sheet.png` und `niemand-sheet.png`) im Produktiv-Artefakt `dist/pages/`.

### Entwurfs-Previews *(Zielbild / Umsetzung folgt)*
- Entwurfs-Vorschauen liegen in einem eigenen Ordner `previews/` außerhalb von `src/web/` mit bewusstem Opt-in, sodass sie nie versehentlich im Live-Build landen (`src/web/preview/welt6/` ist seit `4068480` bereits entfernt).
- Das Opt-in ermöglicht gezielte Handy-Vorschauen (z. B. für Welt 7 & 8) über GitHub Pages — **strikt außerhalb des PWA-Offline-Caches (Service Worker)** und mit anschließendem Aufräumen nach Release der jeweiligen Welt.

### Release- & Git-Workflow *(Zielbild / Umsetzung folgt)*
- `.github/workflows/deploy-pages.yml` erhält eine automatische Vorab-Prüfung per `pull_request`-Trigger; das Live-Deploy bleibt ausschließlich auf `main` beschränkt.
- `UPDATE-UND-HOCHLADEN.bat` wird gegen blindes `git add .` abgesichert.

### Lokaler Studio-Editor & dynamische Buch-Liste
- Der Produktionsablauf bleibt skript-/dateibasiert; `src/web/editor.js` wird **nicht aktiv weiterentwickelt**, bleibt aber minimal lauffähig.
- `src/scripts/build-pages.mjs` und `src/scripts/validate-all.mjs` erkennen Bücher dynamisch aus `books/*/book.config.json` mit **`herr-niemand-weltreise`** als Standard-Buch — keine hartkodierten `BOOKS`-Listen *(Zielbild / Umsetzung folgt)*.

### Produkt- & Betriebsregeln
- **`depthLayers`, „+ 3D“- & „DIN-A0“-Labels (`books/herr-niemand/book.config.json`):** Der 3D-Effekt ist endgültig gestrichen; ungenutzte `depthLayers` sowie alte „+ 3D“- und „DIN-A0“-Labels werden vollständig bereinigt *(Zielbild / Umsetzung folgt)*.
- **Welten-Angaben auf Cover/Badges:** Bei `herr-niemand-weltreise` (aktuell 6 Welten live inkl. Welt 6 *Der Dinosaurier-Freizeitpark (TÜV abgelaufen)*) bleibt der Zielstand „8 Welten“ vorerst bestehen (Welten 7 & 8 folgen zeitnah); bei den abgeschlossenen älteren Büchern (`wo-steckt-leo` = 1 Welt, `herr-niemand` = 7 Welten) gilt der reale Ist-Stand *(Zielbild / Umsetzung folgt)*.
- **Backup der lokalen 23-MP-Druck-Rohdaten:** Erfolgt regelmäßig extern durch den PO (externe Festplatte / NAS / eigenes privates Archiv) und bleibt bewusst außerhalb von GitHub.
- **`storyboard.json` rein lokal:** Aus dem öffentlichen Repository entfernen und per `.gitignore` rein lokal halten (keine Spoiler kommender Welten/Gags; sicherstellen, dass es nie in `dist/pages/` landet) *(Zielbild / Umsetzung folgt)*.

# Wimmelbuch Studio

Modulares Wimmelbuch-Studio für hochauflösende Suchbilder, druckfertige A4-Querformat-PDFs und eine installierbare **GitHub-Pages-PWA** für Handy & Desktop.

## Enthaltene Bücher
- **Akte 00 — Herr Niemand – Flucht durchs Treppenhaus** (`herr-niemand-tutorial`, Staffel I · Prolog & Tutorial)
- **Akte 01 — Herr Niemand – Bademantel im Ausnahmezustand** (`herr-niemand`, Staffel I · 7 Welten)
- **Akte 02 — Herr Niemand – Durch Raum, Zeit & Bürokratie** (`herr-niemand-weltreise`, Staffel I · 8 Welten + geheimer Endboss)
- **Staffel II — Herr Niemand – Spieler Eins (Ohne Handbuch)** (`herr-niemand-gaming-1`, 2D Pixar-3D-Look, nur `dev`-Kanal)
- **Werkstatt — Herr Niemand – Die 3D-Werkstatt** (`herr-niemand-3d-prototyp`, eingefrorenes 3D-Archiv, nur `dev`-Kanal)

## Wichtige Befehle
- `npm run dev` – Lokales Studio inkl. Editor (`http://localhost:3000/?book=herr-niemand-weltreise`)
- `npm run lint` – Statische Korrektheitsprüfung mit Biome (`src/` & `tests/`)
- `npm test` – Web-Validierung aller Bücher (läuft auch in GitHub Actions)
- `npm run test:unit` – Unit-Tests für App-Logik, Audio/Overlay/Fullscreen, Migration, Security & Build-Isolierung
- `npm run test:smoke` – Headless-Browser-Smoke-Tests (`puppeteer-core`) auf `dist/pages/` (Desktop `1280×720`, Mobile Portrait `390×844`, Mobile Landscape `844×390`, Offline-PWA)
- `npm run validate:all` – Vollständige lokale Prüfung inkl. Druck-Rohdateien
- `npm run build` – Schlanker Multi-Book-PWA-Build (`--channel prod`) nach `dist/pages/`
- `node src/scripts/build-pages.mjs --channel dev` – DEV-Vorschau-Build (mit `devOnly`-Büchern, 3D-Archiv & QA-Tools)
- `npm run build:pdf -- --book herr-niemand-weltreise --preview` – Druckfertiges A4-PDF (nur reguläre Hauptwelten, ohne `secretBonus`)

## Sicherung großer Arbeitsdateien (Druck-Originale & Blender)
Folgende Dateien werden bewusst nicht in Git gespeichert (`.gitignore`), sollten aber regelmäßig extern gesichert werden (z. B. Google Drive oder externe Festplatte):
- `books/*/assets/scenes/*/scene.png` und `base.png` (hochauflösende Druck-Originale)
- `books/*/prompts.json` (interne Bildbeschreibungen / Prompt-Archive)
- `books/*/storyboard.json` (interne Storyboards)
- `assets-3d/**/*.blend` (editierbare Blender-Arbeitsdateien; `*.blend1` Backups sind verzichtbar)

# Wimmelbuch Studio

Modulares Wimmelbuch-Studio für hochauflösende Suchbilder, druckfertige A4-Querformat-PDFs und eine installierbare **GitHub-Pages-PWA** für Handy & Desktop.

## Enthaltene Bücher
- **Herr Niemand: Tag 1 (Tutorial)** (`herr-niemand-tutorial`, Staffel 1 · Buch 1)
- **Wo ist Herr Niemand?** (`herr-niemand`, Staffel 1 · Buch 2)
- **Herr Niemand 2.0: Durch Raum, Zeit & Bürokratie** (`herr-niemand-weltreise`, Staffel 1 · Buch 3 inkl. geheimem Endboss)
- **Herr Niemand: Spieler Eins** (`herr-niemand-gaming-1`, Staffel 2 · 2D Pixar-3D-Look, nur `dev`-Vorschau)
- **Herr Niemand 3D-Prototyp (Archiv)** (`herr-niemand-3d-prototyp`, eingefrorenes 3D-Experiment, nur `dev`-Vorschau)

## Wichtige Befehle
- `npm run dev` – Lokales Studio inkl. Editor (`http://localhost:3000/?book=herr-niemand-weltreise`)
- `npm test` – Web-Validierung aller Bücher (läuft auch in GitHub Actions)
- `npm run test:unit` – Unit-Tests für App-Logik, Build-Isolierung & Sicherheitsregeln
- `npm run validate:all` – Vollständige lokale Prüfung inkl. Druck-Rohdateien
- `npm run build` – Schlanker Multi-Book-PWA-Build nach `dist/pages/`
- `node src/scripts/build-pages.mjs --channel dev` – DEV-Vorschau-Build (mit `devOnly`-Büchern & QA-Tools)
- `npm run build:pdf -- --book herr-niemand-weltreise --preview` – Druckfertiges A4-PDF (nur reguläre Hauptwelten, ohne `secretBonus`)

## Sicherung großer Arbeitsdateien (Druck-Originale & Blender)
Folgende Dateien werden bewusst nicht in Git gespeichert (`.gitignore`), sollten aber regelmäßig extern gesichert werden (z. B. Google Drive oder externe Festplatte):
- `books/*/assets/scenes/*/scene.png` und `base.png` (hochauflösende Druck-Originale)
- `books/*/prompts.json` (interne Bildbeschreibungen / Prompt-Archive)
- `books/*/storyboard.json` (interne Storyboards)
- `assets-3d/**/*.blend` (editierbare Blender-Arbeitsdateien; `*.blend1` Backups sind verzichtbar)

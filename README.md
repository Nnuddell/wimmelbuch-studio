# Wimmelbuch Studio

Modulares Wimmelbuch-Studio für hochauflösende Suchbilder, druckfertige A4-Querformat-PDFs und eine installierbare **GitHub-Pages-PWA** für Handy & Desktop.

## Enthaltene Bücher
- **Herr Niemand 2.0: Durch Raum, Zeit & Bürokratie** (`herr-niemand-weltreise`, Standard auf GitHub Pages)
- **Wo ist Herr Niemand?** (`herr-niemand`)
- **Wo steckt Leo?** (`wo-steckt-leo`)

## Wichtige Befehle
- `npm run dev` – Lokales Studio inkl. Editor (`http://localhost:3000/?book=herr-niemand-weltreise`)
- `npm test` – Web-Validierung aller 3 Bücher (läuft auch in GitHub Actions)
- `npm run validate:all` – Vollständige lokale Prüfung inkl. Druck-Rohdateien
- `npm run build` – Schlanker Multi-Book-PWA-Build nach `dist/pages/`
- `npm run build:pdf -- --book herr-niemand-weltreise --preview` – Druckfertiges PDF erstellen
- `npm run build:offline -- --book herr-niemand-weltreise` – Einzeldatei-Offline-HTML bauen

Anleitung fürs Handy: siehe [ANLEITUNG-HANDY.md](./ANLEITUNG-HANDY.md).

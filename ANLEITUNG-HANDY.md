# Anleitung: Wimmelbuch Studio aufs Handy bringen (GitHub Pages)

Genau wie bei **VoltWissen** und **Brick Studio AI** wird die App automatisch über **GitHub Pages** veröffentlicht und lässt sich auf Android und iPhone als **Offline-App** auf dem Startbildschirm installieren.

---

## Was bereits fertig eingerichtet ist

- Lokales Git-Repository (`main`-Branch) mit erstem Commit.
- Schlanker Multi-Book-Build (`npm run build` → `dist/pages/`) mit allen 3 Büchern im Umschalter (Standard: **Herr Niemand 2.0**).
- Automatische Prüfung (`npm test`) aller 3 Bücher.
- **GitHub-Actions-Workflow** (`.github/workflows/deploy-pages.yml`).
- Doppelklick-Skripte: **`START-LOKAL.bat`** und **`UPDATE-UND-HOCHLADEN.bat`**.
- **Hinweis zur Größe:** Die großen Druck-Rohdateien (`base.png`, `scene.png` bei den Kachel-Szenen, PDFs in `output/`) bleiben lokal per `.gitignore` ausgeschlossen – im Repository liegen nur die schnellen Web-Kacheln & Assets.

---

## Einmalig auf GitHub verbinden

1. Öffne **https://github.com/new** (angemeldet als `Nnuddell`).
2. Lege ein neues Repository an:
   - **Repository name:** `wimmelbuch-studio`
   - **Visibility:** `Public` *(notwendig für kostenlose GitHub Pages)*
   - **Wichtig:** **Keinen** Haken bei *README*, *.gitignore* oder *license* setzen!
   - Klicke auf **Create repository**.
3. Schicke mir einfach die neue Repo-URL hier im Chat (z. B. `https://github.com/Nnuddell/wimmelbuch-studio.git`), dann verbinde und pushe ich direkt – **oder** führe selbst in PowerShell aus:
   ```powershell
   git remote add origin https://github.com/Nnuddell/wimmelbuch-studio.git
   git push -u origin main
   ```
4. Auf GitHub im neuen Repository:
   - **Settings → Pages → Build and deployment → Source:** auf **GitHub Actions** umstellen.
5. Im Tab **Actions** kurz (~1 Minute) warten, bis der grüne Haken erscheint.
6. Dauerhafte Handy-URL:
   `https://nnuddell.github.io/wimmelbuch-studio/`

*(Spätere Updates nach jeder neuen Welt: Doppelklick auf **`UPDATE-UND-HOCHLADEN.bat`** – oder direkt hier im Chat Bescheid geben.)*

---

## Auf dem Handy installieren (auch offline spielbar)

- **Android (Chrome):** URL öffnen → Menü (**⋮**) → **„App installieren“** / **„Zum Startbildschirm hinzufügen“**.
- **iPhone (Safari):** URL öffnen → **Teilen-Symbol** → **„Zum Home-Bildschirm“** → **„Hinzufügen“**.
- Einmal geöffnete Welten werden automatisch im Browser-Cache gesichert und funktionieren danach auch im Flugmodus flüssig.

---

## Installierte App aktualisieren

- **Automatisch:** Sobald eine neue Welt auf GitHub Pages veröffentlicht ist, prüft die App beim Öffnen, Zurückkehren aus dem Hintergrund oder bei wiederkehrendem Internet automatisch nach Updates und zeigt oben das Banner **„Neue Version verfügbar – Jetzt aktualisieren“**.
- **Manuell per 1 Klick:** Auf der Startseite auf **„🔄 App aktualisieren“** oder oben rechts auf das **🔄-Symbol** tippen.
- **Spielstand & Offline-Schutz:** Alle gefundenen Suchziele bleiben beim Aktualisieren vollständig erhalten (`localStorage`). Wenn du offline bist oder die Verbindung abbricht, wird der Offline-Cache niemals gelöscht.
- **Einmaliger Übergang für bereits installierte Geräte:** Falls auf deinem Handy noch eine ältere Version ohne Update-Button installiert ist, öffne die App einmalig mit Internetverbindung, schließe sie komplett und öffne sie erneut – ab dann greift der eingebaute Updater dauerhaft.

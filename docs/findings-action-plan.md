# Maßnahmenplan: Technische Erst-Analyse (`wimmelbuch-studio`)

> **Dokument-Status:** Entwurf zur PO-Abstimmung (Basis: `origin/main` @ `4068480`)  
> **Zweck:** Gemeinsame Entscheidungs- und Arbeitsgrundlage für den Product Owner (PO) und den anschließend umsetzenden Agenten.

---

## Kurzüberblick (für den PO)

Die App und die Buch-Produktion stehen auf einer sehr soliden Grundlage — alle aktuellen Bücher lassen sich stabil bauen und im Browser spielen. Die technische Erst-Analyse hat **10 konkrete Arbeitspakete in 3 Phasen** ergeben, um den Offline-Betrieb auf dem Handy zu reparieren, Ladezeiten deutlich zu verkürzen und den Veröffentlichungs-Ablauf abzusichern. Bei eindeutigen Fehlerbehebungen genügt Ihre kurze **Freigabe**, bei inhaltlichen oder ablaufbezogenen Punkten wählen Sie einfach per Häkchen oder Kommentar zwischen klaren **Optionen**.

---

## Entscheidungs- & Prioritäts-Übersicht

| AP | Thema | Priorität | PO-Entscheidung | Abhängigkeiten |
| :--- | :--- | :--- | :--- | :--- |
| **AP-01** | Offline-Start im Flugmodus reparieren | Kritisch | Freigabe | Keine |
| **AP-02** | Handy-Ladezeiten & Startpaket verkleinern | Hoch | Option wählen | Vor Entfernen alter Bild-Originale: **AP-09a** |
| **AP-03** | „3D-Tiefe“, Welten-Angaben & App-Name angleichen | Hoch | Option wählen (3a / 3b / 3c) | Keine |
| **AP-04** | Release- & Upload-Sicherheitsnetz ergänzen | Hoch | Option wählen | Keine |
| **AP-05** | Entwurfs-Vorschauen sauber vom Live-Paket trennen | Mittel | Option wählen | Keine |
| **AP-06** | Buch-Liste vereinheitlichen & lokalen Editor absichern | Mittel | Option wählen | Keine |
| **AP-07** | Automatische Kern-Tests & Build-Artefakt-Prüfung | Mittel | Freigabe | Baut auf **AP-01**, **AP-02**, **AP-06**, **AP-08** auf |
| **AP-08** | Sicherheits-Hygiene, Mac/Linux-Fähigkeit & Druck-PDF-Robustheit | Mittel | Freigabe + Option wählen (PDF-Fallback) | Keine |
| **AP-09** | Backup der Druck-Originale & öffentliche Sichtbarkeit der Drehbücher | Organisatorisch / Mittel | Option wählen (9a / 9b) | **AP-09a** ist Voraussetzung für PNG-Bereinigung in **AP-02** |
| **AP-10** | Aufräumen, Zugänglichkeit & Code-Stil | Niedrig | Freigabe + Option wählen (Stil-Tooling) | Nach **AP-06** und **AP-08** empfohlen |

---

## Ausführungsregeln (für den umsetzenden Agenten)

1. **Freigabe- und Optionspflicht:** Bearbeite ausschließlich Arbeitspakete, für die eine eindeutige PO-Freigabe bzw. gewählte Option (Checkbox im Dokument oder PR-Kommentar) vorliegt. Setze bei Mehr-Optionen-APs strikt nur die gewählte Option um.
2. **Reihenfolge & Abhängigkeiten einhalten:**
   - **AP-09a vor AP-02-Bereinigung:** Entferne oder gitignore bestehende ungekachelte `scene.png`-Originale in **AP-02** erst, wenn **AP-09a** (externes Backup bestätigt) abgeschlossen ist.
   - **AP-07 nach den Kern-Änderungen:** Schreibe und schärfe die automatische Test-Suite in **AP-07**, nachdem die betroffenen Teile aus **AP-01**, **AP-02**, **AP-06** und **AP-08** umgesetzt sind, damit alle neuen Invarianten und Budgets direkt abgesichert werden.
   - **AP-10 zum Schluss:** Führe Refactorings (`escapeHtml`, `renderStars`, `exists`, optionales Linting) nach **AP-06** und **AP-08** aus, um Merge-Konflikte und Doppelarbeit zu vermeiden.
3. **Schutz von Produkttexten & Feature-Umfang:** Ändere Buchtexte, Cover-Badges, Welten-Angaben, Suchziele und Funktionsumfänge ausschließlich dort, wo der PO dies im jeweiligen Arbeitspaket (insbesondere **AP-03**, **AP-06**, **AP-08**) ausdrücklich beschlossen hat.
4. **Verbindliche Quality Gates nach jedem Arbeitspaket:**
   - **Syntax-Check:** `node --check` auf allen geänderten `.js`- und `.mjs`-Dateien.
   - **Buch- & Asset-Validierung:** `npm test` (`node src/scripts/validate-all.mjs --web`).
   - **Produktions-Build:** `npm run build` (inkl. Prüfung der erzeugten Artefakte unter `dist/pages/`).
   - **Unit-/Integrations-Tests (ab AP-07):** `node --test` (bzw. das in `package.json` verdrahtete Test-Skript).
   - **Sauberer Arbeitsbaum:** Keine temporären Dateien, Test-Rückstände oder ungefragten Nebenänderungen committen (`git status --short` vor Abschluss prüfen).

---

## Phase 1 — Sofort-Fixes & Nutzererlebnis (Kritisch / Hoch)

### AP-01 · Offline-Start im Flugmodus reparieren *(Kritisch)*

#### Für den PO
- **Das Problem:** Wenn jemand die App auf dem Handy installiert hat und sie später im Flugmodus oder ohne Empfang neu öffnet, startet sie gar nicht. Der Grund: Die App lädt beim Start immer automatisch auch die Bearbeitungs-Werkzeuge für den heimischen Computer mit. Diese Werkzeuge liegen aber gar nicht im Offline-Speicher des Handys — der Start bricht deshalb sofort ab.
- **Praxisbeispiel:** Eine Leserin installiert *Herr Niemand 2.0* vor einem Urlaubsflug auf dem Smartphone. Im Flugzeug tippt sie im Flugmodus auf das App-Symbol — statt der Buch-Übersicht bleibt der Bildschirm hängen, obwohl die Bilder längst heruntergeladen waren.
- **Empfohlene Lösung:** Die Bearbeitungs-Werkzeuge werden künftig nur noch dann nachgeladen, wenn die App tatsächlich lokal am eigenen Computer im Bearbeitungs-Modus geöffnet wird. Auf dem Handy bleibt die App beim Start schlank und vollständig offline-fähig.

**Entscheidung / Freigabe:**
- [ ] **Freigegeben** *(Empfohlen — eindeutiger Bugfix ohne Auswirkung auf Inhalte)*

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine.
- **Verifizierte Stellen (`origin/main` @ `4068480`):**
  - `src/web/app.js:2`: statischer Top-Level-Import `import { StudioEditor } from './editor.js';`.
  - `src/web/app.js:700-715`: `StudioEditor` wird ausschließlich im Block `if (state.studioMode ...)` innerhalb von `init()` verwendet.
  - `src/scripts/build-pages.mjs:70-77`: kopiert derzeit alle Dateien aus `src/web/` (inkl. `editor.js`) nach `dist/pages/`.
  - `src/scripts/build-pages.mjs:82-92`: `precacheUrls` listet `./app.js` und `./viewer.js`, jedoch nicht `./editor.js`.
- **Schritte:**
  1. In `src/web/app.js:2` den statischen Import `import { StudioEditor } from './editor.js';` entfernen.
  2. In `src/web/app.js` innerhalb von `init()` im `if (state.studioMode)`-Zweig (ab Z. 700) den Editor erst bei Bedarf per dynamischem Import laden:
     ```js
     const { StudioEditor } = await import('./editor.js');
     ```
     (Sicherstellen, dass `src/scripts/build-offline.mjs:23-26` mit `stripModuleSyntax` weiterhin sauber funktioniert — im Offline-Bundle ist `state.studioMode` stets `false`, sodass der dynamische `import()`-Ausdruck nie ausgeführt wird; prüfen, dass kein Syntax-Problem im Classic-Script-Kontext entsteht oder den dynamischen Import nur außerhalb des Offline-Bundle-Kontexts/über Hilfsfunktion ausführen, falls nötig — Hinweis: in modernem JS ist dynamisches `import()` auch in Classic Scripts gültig, trotzdem per `node --check` und `npm run build:offline` verifizieren!)
  3. In `src/scripts/build-pages.mjs`:
     - Optional `editor.js` beim Kopieren nach `dist/pages/` weglassen (da es im statischen Pages-Modus nie geladen wird) und keinesfalls in `PRECACHE_URLS` voraussetzen.
     - Beim Build eine automatische Plausibilitätsprüfung ergänzen (oder im Build-Log ausgeben), dass jeder statische relative `import ... from './...'` in den kopierten `src/web/*.js`-Dateien in `PRECACHE_URLS` enthalten ist.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] `src/web/app.js` enthält keinen Top-Level-Import von `./editor.js`.
  - [ ] Lokaler Studio-Modus (`npm run dev`) öffnet den Tab „Bearbeiten“ weiterhin fehlerfrei.
  - [ ] In `dist/pages/sw.js` enthält `PRECACHE_URLS` alle statischen relativen ESM-Imports aus `dist/pages/app.js` und `dist/pages/viewer.js` (ohne `editor.js`).
  - [ ] Prüfkommandos laufen fehlerfrei durch:
    ```bash
    node --check src/web/app.js src/web/viewer.js src/scripts/build-pages.mjs
    npm test
    npm run build
    npm run build:offline -- --book herr-niemand-weltreise
    ```
    und Kurzprüfung der statischen Imports gegen `dist/pages/sw.js`:
    ```bash
    node -e "const fs=require('node:fs'); const sw=fs.readFileSync('dist/pages/sw.js','utf8'); const app=fs.readFileSync('dist/pages/app.js','utf8'); const imports=[...app.matchAll(/from\\s+['\"](\\.\\/[^'\"]+)['\"]/g)].map(m=>m[1]); console.log({imports}); if(imports.some(i=>!sw.includes(i))) process.exit(1);"
    ```

---

### AP-02 · Handy-Ladezeiten & Startpaket verkleinern *(Hoch · `[PO-Entscheidung]`)*

#### Für den PO
- **Das Problem:** Beim allerersten Öffnen der App auf dem Handy werden derzeit über **21 MB** an Daten im Hintergrund vorgeladen — allein die 3 Buchcover machen davon rund **10 MB** aus (das größte Cover fast 6 MB). Zusätzlich sind in *Wo ist Herr Niemand?* die älteren Szenen noch als einzelne riesige Bilddateien abgelegt: Die „Mittelalter-Messe“ ist **12,5 MB** groß, die „Piraten-Steueroase“ sogar **27,4 MB**. Außerdem rutscht bei *Wo steckt Leo?* eine interne Figuren-Übersichtskarte (über **1 MB**) mit ins Web-Paket, obwohl Spieler sie nirgends sehen.
- **Praxisbeispiel:** Jemand öffnet den App-Link unterwegs im Mobilfunknetz. Erst dauert der Start spürbar lange, und beim Aufrufen der Piraten-Szene lädt das Handy fast 28 MB am Stück — bei schwachem Empfang wirkt die App eingefroren oder verbraucht unnötig viel Datenvolumen.
- **Mögliche Wege:**
  - **Option A *(Empfohlen)*:** Alle bisher ungekachelten Alt-Szenen (Szenen 1–6 in *Wo ist Herr Niemand?* sowie Szene 1 in *Wo steckt Leo?*) werden wie die neuen Welten in kompakte, schnell ladende Bildkacheln plus kleines Vorschaubild umgewandelt. Die Buchcover werden für das Handy stark komprimiert (unter 0,5 MB pro Cover), während die großen Druck-Originale lokal unverändert bleiben. Interne Figuren-Übersichtskarten werden grundsätzlich aus Web-Paketen ausgeschlossen.
  - **Option B (Minimal):** Nur die beiden größten Ausreißer (*Mittelalter-Messe* mit 12,5 MB und *Piraten-Steueroase* mit 27,4 MB) werden gekachelt; zusätzlich werden die Web-Cover optimiert und interne Figuren-Übersichtskarten ausgeschlossen.
  - **Option C (Status quo):** Nur die unnötige interne Figuren-Übersichtskarte wird aus dem Web-Paket entfernt; alle Szenen- und Cover-Größen bleiben vorerst wie sie sind.

**Entscheidung (bitte genau eine Option wählen):**
- [ ] **Option A *(Empfohlen)*:** Alle Alt-Szenen kacheln + Web-Cover komprimieren + Figuren-Übersichtskarten ausschließen
- [ ] **Option B (Minimal):** Nur die 2 größten Szenen (12,5 MB & 27,4 MB) kacheln + Web-Cover komprimieren + Figuren-Übersichtskarten ausschließen
- [ ] **Option C (Status quo):** Nur Figuren-Übersichtskarten aus Web-Builds ausschließen

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** **Zwingend erst nach Bestätigung von AP-09a** dürfen bestehende, bisher getrackte `scene.png`-Dateien per `git rm --cached` entfernt und in `.gitignore` aufgenommen werden! Die Kachelerzeugung (`tiles/` + `thumb.webp`), WebP-Cover-Auslieferung und `*-sheet.png`-Filterung können technisch vorbereitet werden, aber das Löschen/Gitignoren der Alt-PNGs wartet auf AP-09a.
- **Verifizierte Stellen & Größen (`origin/main` @ `4068480`):**
  - Cover-PNGs (alle in `PRECACHE_URLS` via `src/scripts/build-pages.mjs:109`):
    - `books/herr-niemand-weltreise/assets/cover.png`: 5,76 MB (6.041.464 B, 2688×1512)
    - `books/wo-steckt-leo/assets/cover.png`: 2,21 MB (2.317.670 B, 1344×756)
    - `books/herr-niemand/assets/cover.png`: 2,05 MB (2.153.728 B, 1344×756)
  - Ungekachelte Alt-Szenen (alle glatt durch `4×2` teilbar, kompatibel mit `src/scripts/slice-viewer-tiles.mjs`):
    - `books/herr-niemand/assets/scenes/06-piraten-steueroase/scene.png`: 27,36 MB (28.693.340 B, 4032×2268)
    - `books/herr-niemand/assets/scenes/05-mittelalter-messe/scene.png`: 12,54 MB (13.145.485 B, 2688×1512)
    - `books/herr-niemand/assets/scenes/04-openair-festival/scene.png`: 2,90 MB (3.042.276 B, 1344×756)
    - `books/herr-niemand/assets/scenes/01-flohmarkt/scene.png`: 2,88 MB (3.024.701 B, 1344×756)
    - `books/herr-niemand/assets/scenes/02-bahnhof-delay/scene.png`: 2,84 MB (2.973.251 B, 1344×756)
    - `books/herr-niemand/assets/scenes/03-all-inclusive-strand/scene.png`: 2,84 MB (2.976.953 B, 1344×756)
    - `books/wo-steckt-leo/assets/scenes/01-stadtpark/scene.png`: 2,68 MB (2.805.346 B, 1344×756)
  - Ungefiltertes Referenz-Sheet:
    - `books/wo-steckt-leo/assets/characters/leo-sheet.png`: 1,06 MB (1.108.522 B).
    - `src/scripts/build-pages.mjs:37` prüft derzeit nur `entry.name === 'niemand-sheet.png'` statt `entry.name.endsWith('-sheet.png')`.
    - `.gitignore:7` listet nur `books/*/assets/characters/niemand-sheet.png`.
- **Schritte pro Option:**
  - **Gemeinsam für Option A, B und C (`*-sheet.png`-Ausschluss):**
    1. In `src/scripts/build-pages.mjs:37` den Filter von `entry.name === 'niemand-sheet.png'` auf `entry.name.endsWith('-sheet.png')` verallgemeinern (und denselben Filter in `src/scripts/build-web.mjs` anwenden).
    2. In `.gitignore:7` den Eintrag auf `books/*/assets/characters/*-sheet.png` erweitern (nach AP-09a-Klärung `leo-sheet.png` ggf. aus Git-Index entfernen, falls gewünscht).
  - **Zusätzlich für Option A & B (WebP-Cover im Pages-Build):**
    1. In `src/scripts/build-pages.mjs` beim Kopieren jedes Buchs aus `cfg.cover.image` eine Web-optimierte `assets/cover.webp` erzeugen (z. B. `sharp(coverSrc).resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 82, effort: 5 })`, Ziel < 500 KB), in der kopierten `dist/pages/books/<id>/book.config.json` `cover.image` auf `assets/cover.webp` umschreiben, die schwere `cover.png` in `dist/pages/` entfernen und `assets/cover.webp` statt `cover.png` in `precacheUrls` aufnehmen. Die Druck-Originale `books/*/assets/cover.png` bleiben im Repo und für `build-pdf.mjs` unverändert erhalten.
  - **Zusätzlich für Option A (alle Alt-Szenen kacheln):**
    1. `node src/scripts/slice-viewer-tiles.mjs --book herr-niemand --scene <id>` für `01-flohmarkt` bis `06-piraten-steueroase` sowie `--book wo-steckt-leo --scene 01-stadtpark` ausführen.
    2. Die ausgegebenen `thumb`- und `tiles`-Blöcke in `books/herr-niemand/book.config.json` und `books/wo-steckt-leo/book.config.json` eintragen.
    3. **Erst nach AP-09a-Freigabe:** die gekachelten `scene.png`-Pfade in `.gitignore` aufnehmen und per `git rm --cached` aus dem Repository-Index lösen (lokale Kopien bleiben als Druck-Originale erhalten).
  - **Zusätzlich für Option B (nur 2 größte Szenen kacheln):**
    1. Wie Option A, aber ausschließlich für `herr-niemand`: `05-mittelalter-messe` und `06-piraten-steueroase`.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Keine `*-sheet.png`-Datei existiert in `dist/pages/`.
  - [ ] Bei Option A/B: Jede Web-Cover-Datei in `dist/pages/books/*/assets/` ist `< 500 KB`.
  - [ ] Bei Option A: Keine einzelne Bilddatei in `dist/pages/books/` ist größer als `1,5 MB`; geschätztes Precache-Startpaket sinkt von ~21,4 MB deutlich (Ziel `< 12 MB`, ohne Avatare anzufassen).
  - [ ] Bei Option B: `05-mittelalter-messe` und `06-piraten-steueroase` liefern in `dist/pages/` nur `thumb.webp` + `tiles/*.webp` aus (keine 12,5-MB-/27,4-MB-`scene.png`).
  - [ ] Prüfkommandos:
    ```bash
    node --check src/scripts/build-pages.mjs src/scripts/build-web.mjs
    npm test
    npm run build
    find dist/pages -name '*-sheet.png'
    find dist/pages/books -type f -size +2M -ls
    ```

---

### AP-03 · „3D-Tiefe“, Welten-Angaben & App-Name angleichen *(Hoch · `[PO-Entscheidung]`)*

#### Für den PO
Hier gibt es drei kleine Unstimmigkeiten zwischen dem, was die App verspricht, und dem, was Nutzer tatsächlich sehen:
1. **Unwirksames „3D-Tiefe“-Versprechen (3a):** In *Wo ist Herr Niemand?* steht ab Szene 4 mehrfach „echte 3D-Tiefe“ bzw. „+ 3D“. Im Hintergrund werden dafür 8 zusätzliche Grafikdateien mitgeschleppt — die App zeigt sie aber gar nicht an. Es gibt aktuell keinen sichtbaren 3D-Effekt.
2. **Abweichende Welten- und Suchziel-Zahlen (3b):** Auf den Buchcovern und Infotexten stehen bereits die geplanten Endzahlen, obwohl noch nicht alle Kapitel fertig sind:
   - *Herr Niemand 2.0:* nennt **8 Welten / 106 Suchziele**, spielbar sind aktuell **6 Welten (75 Suchziele)**.
   - *Wo ist Herr Niemand?:* nennt **8 Welten**, spielbar sind aktuell **7 Welten (56 Suchziele)**.
   - *Wo steckt Leo?:* nennt **8 Welten**, spielbar ist aktuell **1 Welt (6 Suchziele)**.
3. **App-Name beim Installieren aufs Handy (3c):** Wenn Nutzer die App auf dem Startbildschirm installieren, heißt sie fest „Herr Niemand 2.0 – Wimmelbuch“ (Kurzname: „Herr Niemand“), obwohl die App eigentlich mehrere Bücher enthält — darunter auch das Kinderbuch *Wo steckt Leo?*.

- **Praxisbeispiel:** Eine Familie installiert die App für das Kinderbuch *Wo steckt Leo?*, sieht auf dem Homescreen aber „Herr Niemand“, öffnet ein Buch mit dem Hinweis „8 Welten“ und findet dann nur eine einzige Szene. Bei *Wo ist Herr Niemand?* sucht ein Spieler vergeblich nach dem angekündigten „3D-Effekt“.

**Entscheidung 3a — Umgang mit „3D-Tiefe“ (bitte wählen):**
- [ ] **Option A *(Empfohlen)*:** „3D“-Texte in *Wo ist Herr Niemand?* entfernen und die 8 ungenutzten Grafikdateien löschen
- [ ] **Option B:** Echten 3D-/Tiefen-Effekt (leichtes Mitbewegen von Vordergrund-Ebenen beim Schieben/Zoomen) im Bildbetrachter neu umsetzen

**Entscheidung 3b — Welten-Texte & unfertige Bücher (bitte wählen):**
- [ ] **Option A *(Empfohlen)*:** Texte an den realen Stand anpassen (z. B. „Aktuell 6 von 8 Welten – weitere folgen“); alle 3 Bücher bleiben im Umschalter sichtbar
- [ ] **Option B:** Zielzahl als Ausblick behalten, aber überall klar als „Im Aufbau“ kennzeichnen
- [ ] **Option C:** Noch unfertige Bücher (z. B. *Wo steckt Leo?*) vorerst aus dem öffentlichen Buch-Umschalter ausblenden, bis mehr Welten fertig sind

**Entscheidung 3c — App-Name beim Installieren auf dem Handy (bitte wählen):**
- [ ] **Option A:** Neutraler, buchübergreifender Name: **„Wimmelbuch Studio“** (Kurzname: „Wimmelbuch“)
- [ ] **Option B:** Hauptmarke **„Herr Niemand 2.0 – Wimmelbuch“** (Kurzname: „Herr Niemand“) beibehalten

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine (bei 3b Option C mit AP-06-Buchkatalog abstimmen, falls AP-06 parallel umgesetzt wird).
- **Verifizierte Stellen (`origin/main` @ `4068480`):**
  - **3a (`books/herr-niemand/book.config.json`):**
    - Z. 22 (`intro.rules`): „… Ab Szene 4 gibt’s digital sogar echte 3D-Tiefe!“
    - Z. 30 (`backCover.worlds[1].subtitle`): „Handtuchkrieg & Festival (3D)“
    - Z. 312, 401, 499, 615 (`difficultyLabel`): `"+ 3D"` in Szenen `04-openair-festival` bis `07-drachen-schwarzmarkt`.
    - Z. 316–327, 405–416, 503–514, 638–649: `depthLayers`-Arrays.
    - 8 ungenutzte SVG-Dateien: `books/herr-niemand/assets/scenes/{04-openair-festival,05-mittelalter-messe,06-piraten-steueroase,07-drachen-schwarzmarkt}/{fg-mid.svg,fg-near.svg}`.
    - Verifiziert: 0 Verwendungen von `depthLayers` in `src/`.
  - **3b (Welten-/Suchziel-Texte):**
    - `books/herr-niemand-weltreise/book.config.json`: real 6 Szenen / 75 Suchziele; Texte in Z. 5 (`meta.subtitle`), Z. 19 (`cover.badgeText`), Z. 22 (`cover.frontFooterRight`), Z. 35–36 (`backCover.heading`/`blurb`), Z. 37–46 (`backCover.worlds`), Z. 47 (`backCover.footerRight`).
    - `books/herr-niemand/book.config.json`: real 7 Szenen / 56 Suchziele; Texte in Z. 5 (`meta.subtitle`), Z. 32 (`backCover.worlds[3]`).
    - `books/wo-steckt-leo/book.config.json`: real 1 Szene / 6 Suchziele; Texte in Z. 5 (`meta.subtitle`), Z. 17 (`cover.badgeText`), Z. 56–61 (`backCover.worlds`).
  - **3c (`src/scripts/build-pages.mjs`):**
    - Z. 166–184 (`manifest.webmanifest`): `"name"` und `"short_name"` (sowie optional `iconSrc` in Z. 159, falls gewünscht).
- **Schritte pro Option:**
  - **3a Option A:** Alle `depthLayers`-Blöcke und „3D“-Hinweise in `books/herr-niemand/book.config.json` entfernen sowie die 8 `fg-mid.svg`/`fg-near.svg`-Dateien löschen.
  - **3a Option B:** In `src/web/app.js:490-499` `scene.depthLayers` an `state.viewer.setScene(...)` weiterreichen, in `src/web/viewer.js` laden, im `_render()`-Pass mit Parallax-Faktor `(layer.depth - 1)` um die Viewport-Mitte versetzt zeichnen und in `src/scripts/build-pages.mjs` / `build-offline.mjs` sicherstellen, dass SVG-Layer erhalten/precached bleiben.
  - **3b Option A:** Betroffene Texte in allen 3 `book.config.json` präzise auf den realen Stand (6/7/1 spielbare Welten + „weitere folgen“) aktualisieren.
  - **3b Option B:** Zielzahlen belassen, aber in `cover.badgeText` und `meta.subtitle` klar als „Im Aufbau (aktuell X von 8 Welten spielbar)“ kennzeichnen.
  - **3b Option C:** Unfertige Bücher über Konfigurationsflag (z. B. `public: false` in `books/catalog.json` oder `BOOKS`-Filter in `src/scripts/build-pages.mjs`) aus dem öffentlichen Pages-Build ausnehmen; lokal (`src/server.mjs`) bleiben alle Bücher editierbar.
  - **3c Option A:** In `src/scripts/build-pages.mjs:169-170` `"name": "Wimmelbuch Studio"` und `"short_name": "Wimmelbuch"` setzen.
  - **3c Option B:** Manifest unverändert belassen.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Bei 3a Option A: `grep -rn "depthLayers\|+ 3D\|3D-Tiefe" books/ src/` liefert 0 Treffer; alle 8 `fg-*.svg` sind entfernt.
  - [ ] Bei 3a Option B: Parallax-Layer werden im Canvas sichtbar gezeichnet und im Offline-Bundle mit eingebettet.
  - [ ] Bei 3b: Alle sichtbaren Buchtexte (Overview, Cover-Badge, Back-Cover) entsprechen der gewählten PO-Option und enthalten keine widersprüchlichen Zahlen.
  - [ ] Bei 3c: `dist/pages/manifest.webmanifest` enthält die gewählten Werte für `name` und `short_name`.
  - [ ] Prüfkommandos:
    ```bash
    npm test
    npm run build
    ```

---

### AP-04 · Release- & Upload-Sicherheitsnetz ergänzen *(Hoch · `[PO-Entscheidung]`)*

#### Für den PO
- **Das Problem:** Aktuell greifen zwei Dinge ungünstig ineinander:
  1. Auf GitHub laufen die automatischen Prüfungen erst, **nachdem** eine Änderung schon direkt in die Live-Version übernommen wurde — bei vorbereitenden Änderungs-Vorschlägen (Pull Requests) prüft GitHub noch nichts vorab.
  2. Das Doppelklick-Programm zum Hochladen vom eigenen Computer sammelt automatisch **alle** veränderten Dateien im Ordner ohne Rückfrage ein, versieht sie pauschal mit dem Text „Wimmelbuch aktualisiert“ und schickt sie sofort in die Live-Version.
- **Praxisbeispiel:** Beim Ausprobieren einer neuen Szene bleibt versehentlich eine unfertige Testdatei oder eine kaputte Einstellung im Ordner liegen. Ein Doppelklick auf das Upload-Programm lädt sie ungefragt mit hoch — erst wenn die Live-Webseite bereits betroffen ist, meldet GitHub einen Fehler.
- **Mögliche Wege:**
  - **Option A *(Empfohlen)*:** GitHub prüft künftig jeden Änderungs-Vorschlag (Pull Request) automatisch vorab — **ohne** ihn schon live zu schalten. Gleichzeitig wird das Doppelklick-Upload-Programm abgesichert: Es zeigt vorher klar an, welche Dateien hochgeladen würden, lässt alle Prüfungen lokal laufen, fragt nach einer kurzen Beschreibung und wartet auf eine ausdrückliche Bestätigung (`J/N`), bevor etwas hochgeladen wird.
  - **Option B (Strenger):** Das direkte Hochladen in die Live-Version über das Doppelklick-Programm wird abgeschafft — alle Änderungen laufen künftig sauber geprüft über Pull Requests auf GitHub.
  - **Option C (Nur automatische GitHub-Prüfung):** Nur die automatische Vorab-Prüfung für Pull Requests auf GitHub wird ergänzt; das Doppelklick-Programm bleibt im gewohnten Ein-Klick-Ablauf (nur mit bestehendem lokalem Vorab-Check).

**Entscheidung (bitte genau eine Option wählen):**
- [ ] **Option A *(Empfohlen)*:** Pull-Request-Prüfung auf GitHub ergänzen **und** Doppelklick-Upload-Programm mit Dateiliste, Beschreibung & Bestätigung absichern
- [ ] **Option B (Strenger):** Pull-Request-Prüfung ergänzen und direktes Hochladen in die Live-Version über das Doppelklick-Programm abschaffen
- [ ] **Option C (Nur GitHub-Prüfung):** Nur Pull-Request-Prüfung auf GitHub ergänzen; Doppelklick-Programm im gewohnten Ablauf belassen

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine (wenn AP-07 später umgesetzt wird, wird `node --test` im selben Workflow ergänzt).
- **Verifizierte Stellen (`origin/main` @ `4068480`):**
  - `.github/workflows/deploy-pages.yml:3-6`: Trigger nur `push` (`branches: ['main']`) und `workflow_dispatch`.
  - `.github/workflows/deploy-pages.yml:17-56`: `build`-Job lädt sofort Pages-Artefakt hoch, `deploy`-Job läuft unkonditioniert nach `build`. Kein `node --check`-Schritt.
  - `UPDATE-UND-HOCHLADEN.bat:29-58`: führt `git add .` (Z. 29), hartkodierten Commit `git commit -m "Wimmelbuch aktualisiert"` (Z. 32) und direktes `git push` (Z. 53) ohne Anzeige von `git status`, Bestätigung oder Branch-Check aus.
- **Schritte pro Option:**
  - **GitHub Actions (alle Optionen A, B, C):**
    1. In `.github/workflows/deploy-pages.yml` `pull_request: { branches: ['main'] }` unter `on:` ergänzen.
    2. Im `build`-Job (bzw. eigenem `verify`-Job) einen Syntax-Check-Schritt für alle `.mjs`- und `.js`-Dateien unter `src/` per `node --check` vor `npm test` und `npm run build` ergänzen.
    3. `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3` und den `deploy`-Job strikt auf `if: github.event_name != 'pull_request'` beschränken (Permissions sauber auf Job-Ebene trennen: `verify`/`build` nur `contents: read`; `deploy` erhält `pages: write` und `id-token: write`).
  - **Option A (`UPDATE-UND-HOCHLADEN.bat` absichern):**
    1. Vor `git add` per `git status --short` die geänderten/neuen Dateien anzeigen.
    2. Syntax-Check (`node --check`) ergänzend zu `npm test` und `npm run build` laufen lassen.
    3. Per `set /p` eine kurze Commit-Beschreibung abfragen (mit sinnvollem Default nur bei leerer Eingabe nach Bestätigung) und eine explizite `J/N`-Bestätigung vor `git add`/`git commit`/`git push` einbauen.
    4. Bei aktiver Branch-Prüfung deutlich anzeigen, auf welchen Branch gepusht wird.
  - **Option B (kein direkter Push auf `main` über `.bat`):**
    1. `UPDATE-UND-HOCHLADEN.bat` entweder entfernen (inkl. Hinweis-Aktualisierung in `ANLEITUNG-HANDY.md` / `README.md`) oder so umbauen, dass es ausschließlich auf einen neuen Feature-Branch pusht und niemals direkt auf `main`.
  - **Option C:**
    1. `UPDATE-UND-HOCHLADEN.bat` bis auf einen optionalen lokalen Syntax-Check unverändert lassen.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] `.github/workflows/deploy-pages.yml` ist gültiges YAML, triggert auf `pull_request` (ohne Deploy) und auf `push` zu `main` (mit Deploy) und führt `node --check`, `npm test` und `npm run build` aus.
  - [ ] `UPDATE-UND-HOCHLADEN.bat` entspricht exakt der gewählten PO-Option (bei Option A: zeigt `git status --short`, fragt Commit-Nachricht und Bestätigung ab).
  - [ ] Prüfkommandos:
    ```bash
    node -e "const fs=require('node:fs'); const y=fs.readFileSync('.github/workflows/deploy-pages.yml','utf8'); const ok=y.includes('pull_request') && y.includes('node --check') && /if:.*pull_request/.test(y); console.log({ok}); if(!ok) process.exit(1);"
    npm test
    npm run build
    ```

---

## Phase 2 — Struktur, Qualitätssicherung & Zuverlässigkeit (Mittel)

### AP-05 · Entwurfs-Vorschauen sauber vom Live-Paket trennen *(Mittel · `[PO-Entscheidung]`)*

#### Für den PO
- **Das Problem:** Wenn neue Welten entstehen (wie gerade bei Welt 6, dem Dino-Freizeitpark), ist eine kleine Handy-Vorschauseite für Stil-Tests sehr praktisch. Bisher wurden solche Entwurfs-Seiten aber direkt im normalen App-Ordner abgelegt. Die Vorschau zu Welt 6 wurde zwar mit dem Release manuell wieder gelöscht, die Bau-Automatik kopiert aber weiterhin blind **alle** Unterordner des App-Ordners in jedes fertige Paket — auch in Einzelbuch-Exporte. Spätestens bei Welt 7 und Welt 8 passiert dasselbe wieder, und vergessene Entwürfe bleiben leicht dauerhaft online.
- **Praxisbeispiel:** Für Welt 7 (*Mondbasis*) wird eine 3 MB große Stil-Vorschau angelegt. Sie landet automatisch auch in einem Einzelbuch-Export von *Wo steckt Leo?* und bleibt nach dem Release leicht als „tote“ Entwurfs-Seite auf der Live-Adresse zurück.
- **Mögliche Wege:**
  - **Option A *(Empfohlen)*:** Entwürfe bekommen einen eigenen, sauber getrennten Entwurfs-Ordner außerhalb der eigentlichen App. Nur wenn man es bewusst einschaltet, werden aktive Entwürfe für die Handy-Vorschau auf der Online-Adresse mit veröffentlicht — Einzelbuch-Exporte bleiben immer sauber. Nach dem Release einer Welt gilt die klare Regel, den zugehörigen Entwurfs-Ordner wieder zu löschen.
  - **Option B (Keine Online-Previews):** Entwurfs-Vorschauen werden grundsätzlich nicht mehr über die öffentliche App-Adresse ausgeliefert, sondern nur noch lokal am eigenen Computer geprüft.
  - **Option C (Status quo):** Das bisherige Muster bleibt bestehen; Entwürfe werden weiter nach jedem Release von Hand entfernt.

**Entscheidung (bitte genau eine Option wählen):**
- [ ] **Option A *(Empfohlen)*:** Eigener Entwurfs-Ordner mit bewusstem Einschalten nur für die Online-Vorschau + Aufräum-Regel nach Release
- [ ] **Option B:** Entwurfs-Vorschauen gar nicht mehr über die öffentliche Online-Adresse ausliefern
- [ ] **Option C:** Bisheriges Muster beibehalten und Entwürfe weiter manuell löschen

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine.
- **Verifizierter Stand (`origin/main` @ `4068480`):**
  - `src/web/preview/welt6/` wurde in Commit `4068480` bereits manuell gelöscht.
  - `src/scripts/build-pages.mjs:69-77`: kopiert weiterhin **alle** Unterverzeichnisse unter `src/web/` ungefiltert nach `dist/pages/`.
  - `src/scripts/build-pages.mjs:246`: Service-Worker-Ausnahme `if (url.pathname.includes('/preview/')) return;` existiert noch als Relikt.
  - `src/scripts/build-web.mjs:38`: `await copyDir(webSrc, outDir);` kopiert ebenfalls ungefiltert alles unter `src/web/`.
- **Schritte pro Option:**
  - **Option A:**
    1. Konvention `previews/<slug>/` im Repo-Root definieren (inkl. kurzer `previews/README.md` oder Abschnitt in `AGENTS.md`/`README.md` mit Aufräum-Regel nach Release).
    2. In `src/scripts/build-pages.mjs`: Unterordner `preview`/`previews` unter `src/web/` nicht blind kopieren; stattdessen explizites Opt-in (z. B. CLI-Flag `--include-previews` oder Umgebungsvariable `INCLUDE_PREVIEWS=1`), das bei Vorhandensein von `previews/` gezielt nach `dist/pages/preview/` kopiert. Die SW-Ausnahme (`if (url.pathname.includes('/preview/')) return;`, Z. 246) nur beibehalten/dokumentieren, damit Previews nie im PWA-Cache landen.
    3. In `src/scripts/build-web.mjs`: sicherstellen, dass ausschließlich die eigentlichen App-Dateien (`index.html`, `styles.css`, `app.js`, `viewer.js`, `editor.js` — bzw. ohne `preview/`) kopiert werden.
  - **Option B:**
    1. In `src/scripts/build-pages.mjs` die `/preview/`-Ausnahme (Z. 246) entfernen und Kopierlogik in `build-pages.mjs` + `build-web.mjs` auf eine explizite Allowlist der App-Dateien begrenzen.
    2. Previews nur lokal über `src/server.mjs` (falls gewünscht) oder direkt im Browser öffnen.
  - **Option C:**
    1. Keine Code-Änderung an Build-Skripten; nur in der Projektdokumentation festhalten, dass Entwürfe nach Release zu entfernen sind.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Bei Option A: `npm run build` (Standard) liefert keine Preview-Dateien aus; `npm run build -- --include-previews` kopiert Test-Dateien aus `previews/` sauber nach `dist/pages/preview/`, während `npm run build:web` sie niemals enthält.
  - [ ] Bei Option B: Weder `dist/pages/` noch `dist/<bookId>/` enthalten jemals `preview/`-Unterordner.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/scripts/build-pages.mjs src/scripts/build-web.mjs
    npm test
    npm run build
    npm run build:web -- --book herr-niemand-weltreise
    ```

---

### AP-06 · Buch-Liste vereinheitlichen & lokalen Editor absichern *(Mittel · `[PO-Entscheidung]`)*

#### Für den PO
- **Das Problem:** Wenn Sie im lokalen Browser-Editor ein neues Buch anlegen (z. B. ein personalisiertes Geschenk-Buch klonen), kennt der Editor das Buch sofort — beim Veröffentlichen auf GitHub Pages wird es aber komplett übersehen, weil die Buchliste an mehreren Stellen von Hand doppelt gepflegt werden muss. Zudem stecken drei lästige Fehler im lokalen Browser-Editor:
  1. Tauscht man im Editor das Bild einer gekachelten Szene aus, bleibt trotzdem das alte Bild sichtbar.
  2. Löscht man im Editor eine Figur, bleiben kaputte Verweise bei den Suchzielen zurück — danach bricht die Buch-Prüfung mit einem Fehler ab.
  3. Beim Speichern prüft der lokale Server die Daten nur sehr grob und überschreibt die Buchdatei direkt; bei einem Abbruch mitten im Speichern könnte die Datei beschädigt werden.
- **Praxisbeispiel:** Sie klonen im Browser-Editor *Wo steckt Leo?* zu „Wo ist Max?“, passen Figuren an und laden die Änderungen hoch. Auf dem Handy taucht „Wo ist Max?“ aber gar nicht im Buch-Umschalter auf. Oder Sie löschen eine Nebenfigur und plötzlich lassen sich alle Bücher nicht mehr veröffentlichen.
- **Mögliche Wege:**
  - **Option A *(Empfohlen, wenn der Browser-Editor weiter genutzt wird)*:** Alle Programme und Builds nutzen eine einzige gemeinsame Buch-Erkennung (mit optionaler Reihenfolge- und Standardbuch-Einstellung) **und** alle drei Fehler im Browser-Editor und lokalen Server werden sauber behoben.
  - **Option B *(falls Bücher künftig nur noch über Skripte/KI-Workflow erstellt werden)*:** Nur die Buch-Erkennung wird überall vereinheitlicht; der Browser-Editor wird nicht weiter ausgebaut bzw. eingefroren/zurückgebaut.

**Entscheidung (bitte genau eine Option wählen):**
- [ ] **Option A *(Empfohlen bei weiterer Editor-Nutzung)*:** Buch-Liste vereinheitlichen **und** alle 3 Editor-/Server-Fehler beheben
- [ ] **Option B *(bei rein skript-/KI-basierter Produktion)*:** Nur Buch-Liste vereinheitlichen; Browser-Editor einfrieren / zurückbauen

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine (erleichtert **AP-07**, da Server-Validierung dort direkt mitgetestet wird).
- **Verifizierte Stellen (`origin/main` @ `4068480`):**
  - Doppelte Buch-Listen:
    - `src/scripts/validate-all.mjs:9`: hartkodiertes `const BOOKS = ['herr-niemand-weltreise', 'herr-niemand', 'wo-steckt-leo'];`.
    - `src/scripts/build-pages.mjs:10-11`: hartkodiertes `const BOOKS = [...]` und `const DEFAULT_BOOK = 'herr-niemand-weltreise';`.
    - `src/server.mjs:111-133`: `listBooks()` scannt `books/*/book.config.json` dynamisch.
    - `src/scripts/build-offline.mjs:10-14, 151-164`: `FRIENDLY_NAMES` + dynamisches Scannen bei `--all`.
  - Editor-/Server-Fehler:
    - `src/web/editor.js:433-443`: `#ed-s-img` `change`-Handler setzt `scene.image = assetPath;`, lässt aber `scene.tiles` und `scene.thumb` stehen (werden in `editor.js:114-118` und `app.js:490-495` bevorzugt geladen!).
    - `src/web/editor.js:338-344`: `[data-del-char]`-Handler führt `this.config.characters.splice(idx, 1)` aus, ohne `target.characterId` in `this.config.scenes` zu bereinigen (verstößt gegen `src/scripts/validate-book.mjs:256-258`).
    - `src/server.mjs:180-187`: `PUT /api/books/:id/config` prüft nur Top-Level-Felder (`meta.title`, `characters`, `scenes`) und schreibt direkt per `fs.writeFile(cfgPath, ...)` statt atomar.
- **Schritte pro Option:**
  - **Gemeinsam für Option A & B (zentrale Buch-Erkennung):**
    1. Neues gemeinsames Modul `src/scripts/books.mjs` anlegen (exportiert z. B. `discoverBooks(booksDir)`, `loadCatalog(booksDir)`): entdeckt alle gültigen `books/*/book.config.json` dynamisch und respektiert optional eine `books/catalog.json` für Reihenfolge, Standardbuch (`defaultBook`) und ggf. Sichtbarkeit (`public`, falls AP-03b Option C gewählt wurde).
    2. `src/scripts/validate-all.mjs`, `src/scripts/build-pages.mjs`, `src/server.mjs` (`listBooks`) und `src/scripts/build-offline.mjs` auf `src/scripts/books.mjs` umstellen (keine doppelten `BOOKS`-Arrays mehr).
  - **Zusätzlich für Option A (Editor- & Server-Fixes):**
    1. In `src/web/editor.js:433-443`: Beim Hochladen eines neuen Szenenbilds `delete scene.tiles;` und `delete scene.thumb;` ausführen, bevor `this.loadSceneCanvas()` aufgerufen wird.
    2. In `src/web/editor.js:338-344`: Beim Löschen einer Figur `const removed = this.config.characters.splice(idx, 1)[0];` merken und bei allen `scene.targets` mit `t.characterId === removed.id` das Feld `delete t.characterId` entfernen + Statushinweis anzeigen.
    3. In `src/server.mjs:180-187`:
       - Strukturvalidierung ausbauen (z. B. gemeinsame Pure-Validator-Funktion aus `validate-book.mjs` oder eigenem Modul: Pflichtfelder, eindeutige Figuren-/Szenen-/Ziel-IDs, `x`/`y ∈ [0, 1]`, `radius ∈ [0.005, 0.25]`, gültige `characterId`-Referenzen, `difficulty ∈ [1, 5]`).
       - Atomares Schreiben: zunächst in `${cfgPath}.${process.pid}.${Date.now()}.tmp` schreiben und per `fs.rename(tmpPath, cfgPath)` ersetzen.
  - **Zusätzlich für Option B (Editor einfrieren/zurückbauen):**
    1. Nach PO-Rücksprache Editor-Tab in `src/web/index.html` / `src/web/app.js` als read-only markieren oder Editor-Routen (`PUT /config`, `POST /upload`, `POST /duplicate`) deaktivieren und in `README.md` dokumentieren.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Nur noch eine zentrale Quelle (`src/scripts/books.mjs`) bestimmt die Buchliste für Validierung, Pages-Build, Offline-Build und lokalen Server.
  - [ ] Bei Option A: Szenenbild-Upload im Editor zeigt sofort das neue Bild (auch bei ehemals gekachelten Szenen); Löschen einer Figur erzeugt keine ungültige `book.config.json`; `PUT /api/books/:id/config` lehnt ungültige Koordinaten/Radien/verwaiste `characterId` mit HTTP `400` ab und schreibt atomar.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/scripts/books.mjs src/scripts/validate-all.mjs src/scripts/build-pages.mjs src/scripts/build-offline.mjs src/server.mjs src/web/editor.js
    npm test
    npm run build
    ```

---

### AP-07 · Automatische Kern-Tests & Build-Artefakt-Prüfung *(Mittel)*

#### Für den PO
- **Das Problem:** Bisher wird bei Änderungen vor allem geprüft, ob alle Buchbilder vorhanden und gültig sind. Ob der Offline-Start auf dem Handy wirklich noch klappt, ob versehentlich riesige Rohdateien ins Handy-Paket rutschen oder ob Antippen im Bild noch präzise die Suchziele trifft, wird bisher nur von Hand geprüft.
- **Praxisbeispiel:** Eine kleine Anpassung am Zoom verschiebt unbemerkt die Treffer-Erkennung auf Mobilgeräten, oder eine neue Datei landet versehentlich im Handy-Paket. Ohne automatische Schutztests fällt das erst nach dem Veröffentlichen auf.
- **Empfohlene Lösung:** Kleine, schnelle automatische Schutztests (ohne zusätzliche Fremdsoftware) prüfen künftig bei jeder Änderung drei kritische Bereiche: (1) das fertige Handy-Paket (Offline-Vollständigkeit & Dateigrößen-Grenzen), (2) den lokalen Bearbeitungs-Server (Speichern, Hochladen, Klonen & Zugriffsschutz) und (3) die Klick-/Treffer-Berechnung im Bildbetrachter. Die Tests laufen lokal und automatisch bei jedem GitHub-Check mit.

**Entscheidung / Freigabe:**
- [ ] **Freigegeben** *(Empfohlen — bereits als Quality Gate abgestimmt, ohne Einfluss auf Buchinhalte)*

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Nach **AP-01**, **AP-02**, **AP-06** und **AP-08** umsetzen (oder nach jedem dieser APs gezielt erweitern), damit die Tests direkt die endgültigen Invarianten prüfen.
- **Verifizierte Stellen (`origin/main` @ `4068480`):**
  - `package.json:6-18`: aktuell kein `node --test`-Skript, kein `test/`-Verzeichnis.
  - `src/server.mjs:148-310`: startet Server aktuell direkt auf Top-Level (für saubere Tests per `createStudioServer({ booksDir, webDir })` + `isDirectRun`-Guard exportierbar machen, analog zu `src/scripts/build-offline.mjs:147` und `src/pdf/build-pdf.mjs:639`).
  - `src/web/viewer.js:466-494, 853-905`: `_getClampedPan`, `_clientToNormalized` und Hit-Test-Formel `t.radius * this.naturalH * 1.15`.
- **Schritte:**
  1. Zero-Dependency-Testsuite mit `node:test` und `node:assert/strict` unter `test/` anlegen:
     - `test/build-pages.test.mjs`: prüft `dist/pages/` (erzeugt oder nutzt bestehenden Build):
       - Jeder statische relative ESM-Import in `dist/pages/app.js` / `viewer.js` steht in `PRECACHE_URLS` in `dist/pages/sw.js`.
       - Keine `*-sheet.png`, `base.png`, `*.tmp.png` in `dist/pages/`.
       - Dateigrößen- und Precache-Budget gemäß gewählter AP-02-Option eingehalten.
       - `manifest.webmanifest`, `static-mode.json` und `version.json` sind valides JSON mit konsistenten Buch-/Szenenzahlen.
     - `test/server.test.mjs`: startet `createStudioServer` auf Port `0` gegen ein temporäres `fs.mkdtemp`-Verzeichnis und testet:
       - `resolveInside`, `sanitizeId`, `sanitizeRelPath` (inkl. Path-Traversal-Versuche `../`).
       - `GET /api/health`, `GET /api/books`.
       - `PUT /api/books/:id/config` (gültig → `200`, ungültige Daten/Origin → `400`/`403`).
       - `POST /api/books/:id/upload` (gültiges PNG → `200`, ungültiger MIME/Traversal → `400`).
       - `POST /api/books/:id/duplicate` (Klonen → `200`, Duplikat-ID → `409`).
     - `test/viewer-math.test.mjs`: prüft Koordinaten-Umrechnung (`_clientToNormalized`), Pan-Begrenzung (`_getClampedPan`) und Hit-Testing (innerhalb `radius * H * 1.15`, knapp außerhalb, bereits gefundene Ziele ignoriert, dichtestes Ziel bei Überlappung gewinnt). Dazu ggf. reine Geometrie-Funktionen in ein browser- und Node-kompatibles Modul (z. B. `src/web/viewer-math.js`) auslagern — Achtung: dann auch `PRECACHE_URLS` in `build-pages.mjs` und Inlining in `build-offline.mjs` entsprechend ergänzen!
  2. In `package.json` Skripte sauber verdrahten (z. B. `"test:unit": "node --test"` und `test` bzw. CI-Workflow ruft sowohl `npm test` als auch `npm run test:unit` auf).
  3. In `.github/workflows/deploy-pages.yml` nach `npm run build` den Schritt `npm run test:unit` (bzw. `node --test`) ergänzen.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Keine neuen `dependencies` oder `devDependencies` für die Test-Suite.
  - [ ] Alle 3 Testdateien (`build-pages`, `server`, `viewer-math`) laufen grün durch und hinterlassen keine temporären Dateien im Repo.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/server.mjs src/web/viewer.js test/*.test.mjs
    npm test
    npm run build
    node --test
    ```

---

### AP-08 · Sicherheits-Hygiene, Mac/Linux-Fähigkeit & Druck-PDF-Robustheit *(Mittel · Freigabe + 1 `[PO-Entscheidung]`)*

#### Für den PO
Hier werden drei technische Sicherheits- und Alltagsthemen gebündelt:
1. **Sauberer Umgang mit Sonderzeichen & Schutz des lokalen Bearbeitungs-Servers (Basispaket):**
   - Wenn Buchtitel, Figurennamen oder Hinweise Sonderzeichen wie `<`, `>` oder `&` enthalten, könnten diese aktuell im Browser falsch dargestellt werden oder das Seitenlayout stören.
   - Solange der lokale Bearbeitungs-Server auf dem PC läuft, prüft er bisher nicht, ob eine Speicher-Anfrage wirklich von der eigenen App kommt oder heimlich von einem anderen geöffneten Browser-Tab ausgelöst wurde.
2. **Druck-PDF auch auf Mac & Linux nutzbar (Basispaket):** Der Druck-PDF-Generator sucht den Browser bisher ausschließlich an Windows-Standardorten. Auf einem Mac oder Linux-Rechner bricht er ab, obwohl Chrome installiert ist.
3. **Druck-PDF ohne lokale 23-MP-Druck-Originale (PO-Entscheidung):** Da die riesigen 23-MP-Druck-Originale nicht auf GitHub liegen, bricht der PDF-Export auf einem frisch eingerichteten Rechner aktuell einfach mit einer kryptischen Fehlermeldung ab.
- **Praxisbeispiel:** Ein Buchtitel lautet „Max & Moritz <Spezial>“ — die Darstellung in der Übersicht zerbricht. Oder Sie möchten auf einem Zweitgerät schnell ein Vorschau-PDF ansehen, ohne erst mehrere hundert Megabyte an Druck-Originalen kopieren zu müssen.

**Basispaket (Sonderzeichen-Schutz, lokaler Server-Schutz, Mac/Linux-Browser-Erkennung & Mindest-Systemversion):**
- [ ] **Freigegeben** *(Empfohlen — reine Sicherheits- und Stabilitätsverbesserungen)*

**Entscheidung — PDF-Export, wenn lokale Druck-Originale auf einem Rechner fehlen (bitte wählen):**
- [ ] **Option A *(Empfohlen)*:** Optionaler Vorschau-Fallback aus den vorhandenen Web-Bildkacheln (klar als „Vorschau – keine Druckqualität“ markiert); Standard-Druck-Export bleibt strikt bei den Originalen
- [ ] **Option B:** Strikter Abbruch ohne Fallback, aber mit klarer, verständlicher Fehlermeldung, welche Originaldateien fehlen

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine (wird durch **AP-07** mitgetestet).
- **Verifizierte Stellen (`origin/main` @ `4068480`):**
  - `src/web/app.js`: kein `escapeHtml()`; ungeschützte `innerHTML`-Interpolationen in:
    - Z. 387–396 (`renderOverview` — Figurenkarten)
    - Z. 411–430 (`renderOverview` — Szenenkarten)
    - Z. 533–543 (`renderTargetChecklist`)
    - Z. 661 & Z. 743 (`book-switcher` `<option>`)
  - `src/server.mjs:180-276`: `PUT`/`POST`-Routen prüfen weder `Origin`/`Referer` noch `Content-Type`.
  - `src/pdf/build-pdf.mjs:32-48`: `findBrowserExecutable()` listet nur Windows-Pfade neben `process.env.CHROME_PATH`.
  - `src/pdf/build-pdf.mjs:542-548`: `if (!filePath.startsWith(bookDir))` / `if (!filePath.startsWith(loupeDir))` (anfällig für Prefix-Match bei Geschwisterordnern).
  - `src/pdf/build-pdf.mjs:379-391`: liest hart `path.join(bookDir, scene.image)` ohne Existenzprüfung / Fallback.
  - `package.json:1-24`: kein `"engines"`-Feld.
- **Schritte (Basispaket):**
  1. In `src/web/app.js`: `escapeHtml()` ergänzen (in AP-10 dann mit `editor.js` geteilt) und auf **alle** dynamischen Werte in `innerHTML` (Z. 387–396, 411–430, 533–543, 661, 743) anwenden (inkl. Attributwerte wie `alt`, `value`, `style`-Farben).
  2. In `src/server.mjs`: Für alle mutierenden Routen (`PUT`, `POST`) eine Helper-Prüfung `assertLocalOrigin(req)` ergänzen:
     - Wenn `Origin`-Header vorhanden ist, nur `http://localhost:<PORT>` oder `http://127.0.0.1:<PORT>` zulassen (sonst HTTP `403`).
     - Für JSON-Routen (`PUT /config`, `POST /upload`, `POST /duplicate`) `Content-Type` beginnend mit `application/json` verlangen (sonst HTTP `415`), um einfache Cross-Origin-Form-POSTs abzuwehren.
  3. In `src/pdf/build-pdf.mjs`:
     - Z. 542–548 durch `resolveInside(baseDir, relPath)` mit `path.relative` (analog `src/server.mjs:58-63`) ersetzen.
     - `findBrowserExecutable()` (Z. 32–48) um gängige Linux-Pfade (`/usr/bin/google-chrome`, `/usr/bin/google-chrome-stable`, `/usr/bin/chromium`, `/usr/bin/chromium-browser`, `/snap/bin/chromium`) und macOS-Pfade (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`, `/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge`, `/Applications/Chromium.app/Contents/MacOS/Chromium`) erweitern.
  4. In `package.json` `"engines": { "node": ">=22" }` ergänzen.
- **Schritte pro Option (PDF ohne lokale Druck-Originale):**
  - **Option A:** Neues CLI-Flag `--allow-tile-fallback` (bzw. Option `{ allowTileFallback = false }` in `buildPdf()`): Wenn `scene.image` fehlt, aber `scene.tiles?.items` vollständig vorliegt und `allowTileFallback` aktiv ist, setzt `sharp` die `4×2`-Kacheln temporär im Speicher/Temp-Ordner zu einem Gesamtbild zusammen, erzeugt daraus PDF & Lupen und versieht das PDF (z. B. Cover-Hinweis / Dateiname `*-vorschau.pdf`) sichtbar mit einem Vorschau-Vermerk. Ohne das Flag bricht `buildPdf()` mit klarer Fehlermeldung und Hinweis auf `--allow-tile-fallback` ab.
  - **Option B:** Vor Beginn der Bildverarbeitung alle `scene.image`-Dateien prüfen; fehlen Originale, sofort mit klarer, deutschsprachiger Fehlermeldung und Auflistung der fehlenden Pfade abbrechen (kein stilles `ENOENT` mitten im Durchlauf).
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Keine ungeschützte Interpolation von `book.config.json`-Werten in `src/web/app.js` (Sonderzeichen `<script>` / `&` / `"` werden als Text gerendert).
  - [ ] `src/server.mjs` weist mutierende Requests mit fremdem `Origin` (`https://evil.example`) mit `403` ab.
  - [ ] `src/pdf/build-pdf.mjs` nutzt `path.relative` statt `startsWith` und kennt Windows-, Linux- und macOS-Browserpfade.
  - [ ] `package.json` enthält `"engines": { "node": ">=22" }`.
  - [ ] PDF-Verhalten ohne `scene.png` entspricht exakt Option A oder B.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/web/app.js src/server.mjs src/pdf/build-pdf.mjs
    npm test
    npm run build
    ```

---

## Phase 3 — Betrieb, Datenschutz & Code-Hygiene (Organisatorisch / Niedrig)

### AP-09 · Backup der Druck-Originale & öffentliche Sichtbarkeit der Drehbücher *(Organisatorisch / Mittel · `[PO-Entscheidung]`)*

#### Für den PO
Hier geht es nicht um Programm-Fehler, sondern um den Schutz Ihrer eigenen Arbeit und Inhalte:
1. **Sicherung der großen Druck-Originale (9a):** Die hochauflösenden Druck-Dateien der neuen Welten sind bewusst nicht auf GitHub gespeichert, weil sie zu groß sind. Sie liegen damit nach aktuellem Stand nur auf Ihrem lokalen Computer (bzw. ohne festgelegten Sicherungs-Ablauf). Geht die Festplatte kaputt, lassen sich die gedruckten Bücher nicht mehr in voller Druckqualität neu erzeugen. **Wichtig:** Diese Sicherung muss geklärt sein, bevor in AP-02 weitere ältere Originalbilder aus GitHub entfernt werden.
2. **Öffentliche Lesbarkeit der internen Drehbücher & Bildbeschreibungen (9b):** Damit die Handy-App kostenlos über GitHub Pages laufen kann, ist das Projekt-Repository öffentlich einsehbar. Dadurch kann aktuell jeder im Internet auch das komplette interne Drehbuch zu *Herr Niemand 2.0* (über 230 KB mit allen unveröffentlichten Szenen, Gags und expliziten Ab-18-Bildbeschreibungen) sowie die Bild-Beschreibungen der anderen Bücher im Klartext mitlesen.
- **Praxisbeispiel:** (9a) Ein Laptop-Defekt zerstört alle 6 hochauflösenden Druck-Originale von *Herr Niemand 2.0*. (9b) Ein neugieriger Besucher klickt auf GitHub ins Projekt und liest schon heute alle Pointen und unveröffentlichten Szenen der Welten 7 und 8 sowie interne Bildanweisungen mit.

**Entscheidung 9a — Sicherung der Druck-Originale *(Voraussetzung vor PNG-Bereinigung in AP-02)*:**
- [ ] **Option A *(Empfohlen)*:** Fester externer Backup-Ort (z. B. verschlüsselter Cloud-Ordner oder externe Festplatte + kurzer Prüf-Schritt nach jeder fertigen Welt) festlegen und in der Anleitung dokumentieren — *PO nennt Zielort im Kommentar*
- [ ] **Option B:** Backup existiert bereits extern und ist geprüft *(bitte im Kommentar kurz bestätigen, damit AP-02 freigegeben werden kann)*

**Entscheidung 9b — Öffentliche Sichtbarkeit der internen Drehbücher & Bildbeschreibungen (bitte wählen):**
- [ ] **Option A:** Öffentlich im Projekt belassen (kein Schutzbedarf)
- [ ] **Option B *(Empfohlen bei Schutzbedarf)*:** Interne Drehbücher und Bildbeschreibungen aus dem öffentlichen Projekt auslagern (z. B. in einen separaten privaten Ordner/Speicher) und künftig automatisch vom Hochladen ausschließen *(Hinweis: Bereits früher hochgeladene Fassungen bleiben in der Versions-Historie sichtbar, sofern diese nicht zusätzlich bereinigt wird)*

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** **AP-09a** muss abgeschlossen/bestätigt sein, bevor in **AP-02** bestehende `scene.png`-Dateien aus Git entfernt werden.
- **Verifizierte Stellen (`origin/main` @ `4068480`):**
  - `.gitignore:4-8`: schließt bereits `books/*/assets/scenes/*/base.png`, `books/herr-niemand-weltreise/assets/scenes/*/scene.png`, `books/herr-niemand/assets/scenes/07-drachen-schwarzmarkt/scene.png`, `books/*/assets/characters/niemand-sheet.png` und `gdrive-sync.json` aus.
  - Öffentlich getrackte Produktions-Dateien:
    - `books/herr-niemand-weltreise/storyboard.json` (240.930 B / 236 KB)
    - `books/herr-niemand/prompts.json` (5.001 B)
    - `books/wo-steckt-leo/prompts.json` (4.019 B)
- **Schritte pro Option:**
  - **9a Option A/B:**
    1. Dokumentierten Backup-Prozess (Ablageort-Platzhalter/Struktur, Checkliste „vor `git rm --cached` & nach jeder neuen Welt“) in `README.md` oder `docs/backup-workflow.md` festhalten.
    2. Sicherstellen, dass kein Druck-Original im Workspace gelöscht wird.
  - **9b Option A:** Keine Änderung an `storyboard.json` / `prompts.json`.
  - **9b Option B:**
    1. `books/*/storyboard.json` und `books/*/prompts.json` in `.gitignore` aufnehmen.
    2. Nach PO-Bestätigung, dass lokale/externe Kopien gesichert sind, die Dateien per `git rm --cached` aus dem öffentlichen Branch entfernen (lokale Dateien bleiben erhalten).
    3. Expliziten Hinweis an den PO übergeben: Durch `git rm --cached` sind die Dateien ab dem neuen Commit im aktuellen Stand weg, bleiben aber in älteren Git-Commits auf GitHub sichtbar — eine vollständige Entfernung erfordert bei Bedarf eine separate Historien-Bereinigung (`git filter-repo` + Force-Push) auf einem abgestimmten Wartungsfenster.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Für 9a: Backup-Status schriftlich bestätigt und Prozess dokumentiert.
  - [ ] Für 9b Option B: `git ls-files 'books/*/storyboard.json' 'books/*/prompts.json'` ist leer, `.gitignore` deckt beide Muster ab, `npm test` und `npm run build` laufen unverändert grün (keine App-/Build-Komponente liest `storyboard.json` oder `prompts.json` zur Laufzeit).
  - [ ] Prüfkommandos:
    ```bash
    git ls-files 'books/*/storyboard.json' 'books/*/prompts.json'
    npm test
    npm run build
    ```

---

### AP-10 · Aufräumen, Zugänglichkeit & Code-Stil *(Niedrig · Freigabe + 1 `[PO-Entscheidung]`)*

#### Für den PO
- **Das Problem:** Über die schnelle Entwicklung hinweg haben sich kleine Altlasten angesammelt:
  1. Einzelne Hilfsfunktionen sind zwei- bis dreifach an verschiedenen Stellen kopiert.
  2. In der Offline-Einzeldatei für den Versand per Mail/USB-Stick stecken kleine tote Verweise auf Dateien, die dort gar nicht existieren, sowie ungenutzter alter Code.
  3. **Lesbarkeit auf dem Handy:** Aktuell ist das normale Aufziehen mit zwei Fingern (Zoomen) auf der gesamten Webseite gesperrt — auch in der Buch-Übersicht und bei den Texten. Für Menschen mit kleiner Schrift-Einstellung oder Sehhilfe erschwert das das Lesen, obwohl die Zoom-Sperre eigentlich nur auf der Wimmelbild-Zeichenfläche nötig ist.
  4. Optional fehlt bisher eine automatische Stil- und Formatierungs-Prüfung, damit alle künftigen Änderungen einheitlich bleiben.
- **Praxisbeispiel:** Eine Leserin mit Sehschwäche möchte in der Buch-Übersicht die kurze Figuren-Beschreibung größer ziehen — das Handy blockiert die Geste komplett, obwohl sie noch gar nicht im Suchbild ist.

**Aufräum- & Zugänglichkeits-Basispaket (doppelten Code zusammenführen, tote Verweise in der Offline-Einzeldatei entfernen, Browser-Zoom in der Buch-Übersicht wieder erlauben, sauberes Aufräumen beim Wechseln des Bildbetrachters):**
- [ ] **Freigegeben** *(Empfohlen — saubere Pflege ohne sichtbare Änderung an Buchinhalten)*

**Entscheidung — Automatische Stil-Prüfung & Buch-Vorlagen-Prüfung (bitte wählen):**
- [ ] **Option A *(Empfohlen)*:** Automatische Stil- und Formatierungs-Prüfung sowie eine verbindliche Prüf-Vorlage für Buch-Dateien ergänzen
- [ ] **Option B:** Weiterhin bewusst ohne zusätzliche Entwicklungs-Werkzeuge auskommen

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Empfohlen nach **AP-06** und **AP-08**, um doppelte Edits an `app.js`, `editor.js` und `build-pdf.mjs` zu vermeiden.
- **Verifizierte Stellen (`origin/main` @ `4068480`):**
  - Doppelte Utilities:
    - `escapeHtml`: `src/web/editor.js:12` und `src/pdf/build-pdf.mjs:20` (plus nach AP-08 in `src/web/app.js`).
    - `renderStars`: `src/web/app.js:294` und `src/pdf/build-pdf.mjs:28`.
    - `exists`: `src/scripts/build-pages.mjs:13` und `src/scripts/validate-book.mjs:22`.
  - Toter Code & tote Links in `src/scripts/build-offline.mjs`:
    - Z. 80–91: `if (job.preserveTransparency)` (wird nirgendwo in Z. 46–73 gesetzt).
    - `src/web/index.html:9-11`: `<link rel="manifest" ...>`, `<link rel="icon" ...>`, `<link rel="apple-touch-icon" ...>` werden in `src/scripts/build-offline.mjs:103-133` nicht entfernt und zeigen bei `file://`-Nutzung ins Leere.
  - Fehlende `destroy()`-Methode in `src/web/viewer.js`:
    - `_bindEvents()` (Z. 924–1161) hängt anonyme Listener an `window`, `window.visualViewport` und `document` sowie `this._resizeObserver`, ohne sie wieder abmelden zu können.
  - Globale Zoom-Sperre in `src/web/index.html`:
    - Z. 5: `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">`.
    - Verifiziert: `.viewer-shell` (`src/web/styles.css:875`), `.viewer-canvas` (Z. 885) und `.viewer-surface` (Z. 900, 1460) setzen bereits `touch-action: none;`, und `src/web/viewer.js:931-933` blockiert iOS-`gesturestart`/`gesturechange` lokal am Viewer-Container.
- **Schritte (Basispaket):**
  1. Gemeinsame Browser-Utilities (`src/web/utils.js`: `escapeHtml`, `renderStars`) und Node-Utilities (`src/scripts/utils.mjs`: `exists`, `escapeHtml`, `renderStars`, `resolveInside`) anlegen und in `app.js`, `editor.js`, `build-pdf.mjs`, `build-pages.mjs`, `validate-book.mjs`, `server.mjs` verwenden.
     - **Wichtig:** Wenn `src/web/utils.js` neu hinzukommt, sowohl `PRECACHE_URLS` in `src/scripts/build-pages.mjs` als auch das Inlining in `src/scripts/build-offline.mjs` (inkl. `stripModuleSyntax`) entsprechend erweitern!
  2. In `src/scripts/build-offline.mjs`: toten `if (job.preserveTransparency)`-Zweig (Z. 80–91) entfernen und die drei toten `<link rel="manifest|icon|apple-touch-icon">`-Tags beim Erzeugen der Einzeldatei bereinigen (optional Icon als Data-URL einbetten).
  3. In `src/web/viewer.js`: alle in `_bindEvents()` registrierten Handler referenzierbar speichern (oder `AbortController` nutzen) und eine `destroy()`-Methode implementieren, die Listener, `ResizeObserver`, `requestAnimationFrame`, `_settleTimer` und `_disposeSceneResources()` sauber aufräumt.
  4. In `src/web/index.html:5`: `maximum-scale=1.0, user-scalable=no` entfernen → `<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">`. Verifizieren, dass Pinch-Zoom in `#view-overview` funktioniert, während das Suchbild in `#search-viewer` weiterhin sauber über `SceneViewer` gezoomt wird.
- **Schritte pro Option (Stil-Tooling & Schema):**
  - **Option A:** `@biomejs/biome` als `devDependency` + schlanke `biome.json` (passend zum bestehenden Code-Stil) und `"lint"`/`"format:check"`-Skripte in `package.json` + Schritt in `.github/workflows/deploy-pages.yml` ergänzen; außerdem ein JSON-Schema `docs/book.config.schema.json` (oder `schemas/book.config.schema.json`) für `books/*/book.config.json` bereitstellen.
  - **Option B:** Keine `devDependencies` hinzufügen; nur Basispaket umsetzen.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] `escapeHtml`, `renderStars` und `exists` sind nicht mehr mehrfach implementiert.
  - [ ] `src/scripts/build-offline.mjs` enthält keinen toten `preserveTransparency`-Zweig; erzeugte Offline-HTML-Dateien enthalten keine toten `./manifest.webmanifest`- oder `./icons/icon-192.png`-Links.
  - [ ] `SceneViewer.prototype.destroy` existiert und meldet alle Listener/Observer sauber ab.
  - [ ] `src/web/index.html:5` enthält weder `user-scalable=no` noch `maximum-scale=1.0`.
  - [ ] Bei Option A: `npm run lint` läuft grün; JSON-Schema validiert alle 3 bestehenden `book.config.json`-Dateien.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/web/*.js src/scripts/*.mjs src/pdf/build-pdf.mjs src/server.mjs
    npm test
    npm run build
    npm run build:offline -- --book herr-niemand-weltreise
    node --test
    ```

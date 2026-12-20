# Maßnahmenplan: Technische Erst-Analyse (`wimmelbuch-studio`)

> **Dokument-Status:** Finalisiert & vom PO freigegeben (PR #2 — alle 10 Arbeitspakete abgestimmt; Basis: `origin/main` @ `5403580`)  
> **Zweck:** Verbindliche Arbeitsgrundlage für den Product Owner (PO) und direkter, eindeutiger Ausführungsplan für den umsetzenden Agenten.

---

## Kurzüberblick (für den PO)

Alle **10 Arbeitspakete in 3 Phasen** sind vollständig abgestimmt und zur Umsetzung freigegeben. Der Plan behebt den Offline-Start im Flugmodus, verkleinert Ladezeiten und Startpaket auf dem Handy deutlich, bereinigt Texte und Entwurfs-Vorschauen, sichert den Upload- und Prüf-Ablauf ab und ergänzt automatische Schutztests. Einziger noch offener organisatorischer Schritt: Das Entfernen alter Bild-Originale aus GitHub (`AP-02`) wartet bewusst auf Ihre separate Bestätigung, dass Ihr externes Backup (`AP-09a`) eingerichtet ist.

---

## Entscheidungs- & Prioritäts-Übersicht

| AP | Thema | Priorität | Status / PO-Beschluss | Abhängigkeiten & Gates |
| :--- | :--- | :--- | :--- | :--- |
| **AP-01** | Offline-Start im Flugmodus reparieren | Kritisch | **Freigegeben** | Keine |
| **AP-02** | Handy-Ladezeiten & Startpaket verkleinern | Hoch | **Freigegeben (Option A)** | Kacheln, Web-Cover & Filter sofort; `git rm --cached` der Alt-PNGs **wartet auf Backup-Bestätigung (AP-09a)** |
| **AP-03** | „3D-Tiefe“, Welten-Angaben & App-Name angleichen | Hoch | **Freigegeben (3a: Option A · 3b: Angepasst · 3c: Option B)** | Keine |
| **AP-04** | Release- & Upload-Sicherheitsnetz ergänzen | Hoch | **Freigegeben (Option A)** | Keine |
| **AP-05** | Entwurfs-Vorschauen sauber vom Live-Paket trennen | Mittel | **Freigegeben (Option A)** | Grundstruktur auf `origin/main` (`5403580`) gestartet; Einzelbuch-Export & Aufräum-Regel ergänzen |
| **AP-06** | Buch-Liste vereinheitlichen & lokalen Editor absichern | Mittel | **Freigegeben (Option A — nur Bugfixes)** | Keine (explizit keine neuen Editor-Features ausbauen) |
| **AP-07** | Automatische Kern-Tests & Build-Artefakt-Prüfung | Mittel | **Freigegeben** | Nach **AP-01**, **AP-02**, **AP-06**, **AP-08** |
| **AP-08** | Sicherheits-Hygiene, Mac/Linux-Fähigkeit & Druck-PDF-Robustheit | Mittel | **Freigegeben (Basispaket + Option A)** | Keine |
| **AP-09** | Backup der Druck-Originale & öffentliche Sichtbarkeit der Drehbücher | Organisatorisch / Mittel | **Freigegeben (9a: Option A [Gate offen] · 9b: Option B)** | **9a** ist Voraussetzung für `git rm --cached` in **AP-02**; **9b** ohne Historien-Umschreibung |
| **AP-10** | Aufräumen, Zugänglichkeit & Code-Stil | Niedrig | **Freigegeben (Basispaket + Option A)** | Empfohlen nach **AP-06** und **AP-08** |

---

## Ausführungsregeln (für den umsetzenden Agenten)

1. **Verbindlicher Beschlussumfang:** Alle 10 Arbeitspakete sind vom PO entschieden und freigegeben. Setze pro Arbeitspaket ausschließlich den hier dokumentierten Beschluss um — keine ungefragten Erweiterungen (insbesondere in **AP-06** keine neuen Editor-Features, in **AP-09b** keine Git-Historien-Umschreibung / kein Force-Push).
2. **Reihenfolge & verbindliches Ausführungs-Gate (`AP-09a` → `AP-02`):**
   - **Empfohlene Abarbeitung:** Phase 1 (`AP-01` → `AP-02` [Teil 1] → `AP-03` → `AP-04`) → Phase 2 (`AP-05` → `AP-06` → `AP-08` → `AP-07`) → Phase 3 (`AP-09b` + Doku `AP-09a` → `AP-10`).
   - **Zwingendes Gate (`AP-09a`):** In **AP-02** dürfen Kachelerzeugung (`tiles/` + `thumb.webp`), WebP-Cover-Generierung und `*-sheet.png`-Ausschluss sofort umgesetzt werden. Das Entfernen bestehender getrackter Alt-`scene.png`-Dateien aus Git (`git rm --cached` + `.gitignore`) darf **erst nach ausdrücklicher separater Backup-Bestätigung durch `@Nnuddell`** erfolgen!
   - **AP-07 nach den Kern-Änderungen:** Schreibe und schärfe die `node:test`-Suite nach **AP-01**, **AP-02**, **AP-06** und **AP-08**, damit alle neuen Invarianten und Budgets unmittelbar abgesichert sind.
   - **AP-10 zum Schluss:** Führe gemeinsame Utilities, Refactorings und Biome/Schema nach **AP-06** und **AP-08** aus, um Doppelarbeit und Konflikte zu vermeiden.
3. **Schutz von Produkttexten & Feature-Umfang:** Ändere Buchtexte, Cover-Badges, Welten-Angaben und Labels ausschließlich wie in **AP-03** beschlossen (insbesondere bleibt *Herr Niemand 2.0* beim Zielstand „8 Welten“ und beim bestehenden App-Namen im Manifest).
4. **Verbindliche Quality Gates nach jedem Arbeitspaket:**
   - **Syntax-Check:** `node --check` auf allen geänderten `.js`- und `.mjs`-Dateien.
   - **Buch- & Asset-Validierung:** `npm test` (`node src/scripts/validate-all.mjs --web`).
   - **Produktions-Build:** `npm run build` (inkl. Prüfung der erzeugten Artefakte unter `dist/pages/`).
   - **Unit-/Integrations-Tests (ab AP-07):** `node --test` (bzw. `npm run test:unit`).
   - **Linting & Formatting (ab AP-10):** `npm run lint` / `npm run format:check`.
   - **Sauberer Arbeitsbaum:** Keine temporären Dateien oder ungefragten Nebenänderungen committen (`git status --short` prüfen).

---

## Phase 1 — Sofort-Fixes & Nutzererlebnis (Kritisch / Hoch)

### AP-01 · Offline-Start im Flugmodus reparieren *(Kritisch — Freigegeben)*

#### Für den PO
- **Das Problem:** Wenn jemand die App auf dem Handy installiert hat und sie später im Flugmodus oder ohne Empfang neu öffnet, startet sie gar nicht. Der Grund: Die App lädt beim Start immer automatisch auch die Bearbeitungs-Werkzeuge für den heimischen Computer mit. Diese Werkzeuge liegen aber gar nicht im Offline-Speicher des Handys — der Start bricht deshalb sofort ab.
- **Praxisbeispiel:** Eine Leserin installiert *Herr Niemand 2.0* vor einem Urlaubsflug auf dem Smartphone. Im Flugzeug tippt sie im Flugmodus auf das App-Symbol — statt der Buch-Übersicht bleibt der Bildschirm hängen, obwohl die Bilder längst heruntergeladen waren.
- **Beschlossene Lösung:** Die Bearbeitungs-Werkzeuge werden künftig nur noch dann nachgeladen, wenn die App tatsächlich lokal am eigenen Computer im Bearbeitungs-Modus geöffnet wird. Auf dem Handy bleibt die App beim Start schlank und vollständig offline-fähig.

- [x] **Beschlossen (Freigegeben):** Bearbeitungs-Werkzeuge nur noch lokal am Computer nachladen; Offline-Start auf dem Handy reparieren.

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine.
- **Verifizierte Stellen:**
  - `src/web/app.js:2`: statischer Top-Level-Import `import { StudioEditor } from './editor.js';`.
  - `src/web/app.js:700-715`: `StudioEditor` wird ausschließlich im Block `if (state.studioMode ...)` innerhalb von `init()` verwendet.
  - `src/scripts/build-pages.mjs` (Bereich `buildPages()`, ab ca. Z. 70): kopiert Dateien aus `src/web/` nach `dist/pages/`; `precacheUrls` listet `./app.js` und `./viewer.js`, jedoch nicht `./editor.js`.
- **Schritte:**
  1. In `src/web/app.js:2` den statischen Import `import { StudioEditor } from './editor.js';` entfernen.
  2. In `src/web/app.js` innerhalb von `init()` im `if (state.studioMode)`-Zweig (ab Z. 700) den Editor erst bei Bedarf dynamisch laden:
     ```js
     const { StudioEditor } = await import('./editor.js');
     ```
     Prüfen, dass `src/scripts/build-offline.mjs:23-26` (`stripModuleSyntax`) weiterhin gültiges Classic-JS für die Offline-Einzeldatei erzeugt (`npm run build:offline` testen).
  3. In `src/scripts/build-pages.mjs`:
     - `editor.js` beim Kopieren nach `dist/pages/` weglassen (oder explizit nicht für die statische PWA voraussetzen) und keinesfalls in `PRECACHE_URLS` verlangen.
     - Beim Build prüfen, dass jeder statische relative `import ... from './...'` aus den nach `dist/pages/` kopierten JS-Dateien in `PRECACHE_URLS` enthalten ist (bei Verletzung Build mit klarem Fehler abbrechen).
- **Akzeptanzkriterien & Verifikation:**
  - [ ] `src/web/app.js` enthält keinen Top-Level-Import von `./editor.js`.
  - [ ] Lokaler Studio-Modus (`npm run dev`) öffnet den Tab „Bearbeiten“ weiterhin fehlerfrei.
  - [ ] Alle statischen relativen ESM-Imports in `dist/pages/app.js` und `dist/pages/viewer.js` sind in `PRECACHE_URLS` in `dist/pages/sw.js` enthalten (`editor.js` wird nicht vorausgesetzt).
  - [ ] Prüfkommandos:
    ```bash
    node --check src/web/app.js src/web/viewer.js src/scripts/build-pages.mjs
    npm test
    npm run build
    npm run build:offline -- --book herr-niemand-weltreise
    node -e "const fs=require('node:fs'); const sw=fs.readFileSync('dist/pages/sw.js','utf8'); const app=fs.readFileSync('dist/pages/app.js','utf8'); const imports=[...app.matchAll(/from\\s+['\"](\\.\\/[^'\"]+)['\"]/g)].map(m=>m[1]); console.log({imports}); if(imports.some(i=>!sw.includes(i))) process.exit(1);"
    ```

---

### AP-02 · Handy-Ladezeiten & Startpaket verkleinern *(Hoch — Freigegeben: Option A)*

#### Für den PO
- **Das Problem:** Beim allerersten Öffnen der App auf dem Handy werden derzeit über **21 MB** an Daten im Hintergrund vorgeladen — allein die 3 Buchcover machen davon rund **10 MB** aus (das größte Cover fast 6 MB). Zusätzlich sind in *Wo ist Herr Niemand?* die älteren Szenen noch als einzelne riesige Bilddateien abgelegt (bis zu **27,4 MB** pro Bild). Außerdem rutscht bei *Wo steckt Leo?* eine interne Figuren-Übersichtskarte (über **1 MB**) mit ins Web-Paket, obwohl Spieler sie nirgends sehen.
- **Praxisbeispiel:** Jemand öffnet den App-Link unterwegs im Mobilfunknetz. Erst dauert der Start spürbar lange, und beim Aufrufen der Piraten-Szene lädt das Handy fast 28 MB am Stück — bei schwachem Empfang wirkt die App eingefroren oder verbraucht unnötig viel Datenvolumen.
- **Beschlossene Lösung:** Alle ungekachelten Alt-Szenen (Szenen 1–6 in *Wo ist Herr Niemand?* und Szene 1 in *Wo steckt Leo?*) werden in schnelle Bildkacheln plus Vorschaubild umgewandelt. Die Buchcover werden für das Handy stark komprimiert (unter 0,5 MB pro Cover), während die großen Druck-Originale lokal unverändert bleiben. Interne Figuren-Übersichtskarten werden grundsätzlich aus Web-Paketen ausgeschlossen.

- [x] **Beschlossen (Option A):** Alle Alt-Szenen kacheln + Web-Cover komprimieren (`< 0,5 MB`) + interne Figuren-Übersichtskarten aus Web-Paketen ausschließen.
- [ ] **Offenes Ausführungs-Gate (`AP-09a`):** Bestehende Alt-Bilddateien erst dann aus GitHub entfernen, wenn `@Nnuddell` das externe Backup separat bestätigt hat. *(Kacheln, Web-Cover und Filter werden bereits sofort umgesetzt.)*

#### Umsetzung (für den Agenten)
- **Abhängigkeiten & Gate:**
  - **Sofort umsetzbar:** Kachelerzeugung (`4×2`-WebP + `thumb.webp`), `book.config.json`-Einträge, WebP-Cover-Generierung in `build-pages.mjs`, `*-sheet.png`-Ausschluss in `build-pages.mjs` und `build-web.mjs`.
  - **Blockiert bis PO-Backup-Bestätigung (`AP-09a`):** `git rm --cached` und `.gitignore`-Eintrag für die bisher getrackten Alt-`scene.png`-Dateien (sowie optional `leo-sheet.png`) dürfen **nicht** vor ausdrücklicher separater Bestätigung durch `@Nnuddell` ausgeführt werden! Hinweis: `copyDirFiltered` in `src/scripts/build-pages.mjs:40` überspringt `scene.png` automatisch, sobald ein `tiles/`-Ordner existiert — die Web-PWA profitiert also sofort voll, auch solange die Alt-PNGs bis zur Backup-Bestätigung noch im Repo bleiben.
- **Verifizierte Stellen & Größen:**
  - Cover-PNGs:
    - `books/herr-niemand-weltreise/assets/cover.png`: 5,76 MB (6.041.464 B, 2688×1512)
    - `books/wo-steckt-leo/assets/cover.png`: 2,21 MB (2.317.670 B, 1344×756)
    - `books/herr-niemand/assets/cover.png`: 2,05 MB (2.153.728 B, 1344×756)
  - Ungekachelte Alt-Szenen (alle glatt durch `4×2` teilbar für `src/scripts/slice-viewer-tiles.mjs`):
    - `books/herr-niemand`: `01-flohmarkt` (2,88 MB, 1344×756), `02-bahnhof-delay` (2,84 MB, 1344×756), `03-all-inclusive-strand` (2,84 MB, 1344×756), `04-openair-festival` (2,90 MB, 1344×756), `05-mittelalter-messe` (12,54 MB, 2688×1512), `06-piraten-steueroase` (27,36 MB, 4032×2268).
    - `books/wo-steckt-leo`: `01-stadtpark` (2,68 MB, 1344×756).
  - Ungefiltertes Referenz-Sheet: `books/wo-steckt-leo/assets/characters/leo-sheet.png` (1,06 MB); Filter in `src/scripts/build-pages.mjs:37` prüft derzeit nur `niemand-sheet.png`; `src/scripts/build-web.mjs` filtert aktuell gar nicht.
- **Schritte:**
  1. **Filter für `*-sheet.png`:**
     - In `src/scripts/build-pages.mjs:37` die Bedingung `entry.name === 'niemand-sheet.png'` auf `entry.name.endsWith('-sheet.png')` verallgemeinern.
     - Denselben Ausschluss (`base.png`, `*-sheet.png`, `*.tmp.png`, sowie `scene.png` bei vorhandenem `tiles/`-Ordner) in `src/scripts/build-web.mjs` übernehmen.
  2. **WebP-Cover im Pages-Build (`< 500 KB`):**
     - In `src/scripts/build-pages.mjs` beim Bauen jedes Buchs aus `cfg.cover.image` per `sharp` eine Web-optimierte `assets/cover.webp` erzeugen (z. B. `resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 82, effort: 5, smartSubsample: true })`; sicherstellen, dass Ergebnis `< 500 KB` ist, ggf. Qualität leicht anpassen).
     - In der kopierten `dist/pages/books/<id>/book.config.json` `cover.image` auf `assets/cover.webp` umschreiben, die kopierte `cover.png` in `dist/pages/` entfernen und `assets/cover.webp` in `precacheUrls` aufnehmen. Die Druck-Originale `books/*/assets/cover.png` bleiben unverändert für `build-pdf.mjs`.
  3. **Alt-Szenen kacheln (Option A):**
     - `node src/scripts/slice-viewer-tiles.mjs --book herr-niemand --scene <id>` für `01-flohmarkt`, `02-bahnhof-delay`, `03-all-inclusive-strand`, `04-openair-festival`, `05-mittelalter-messe`, `06-piraten-steueroase` ausführen.
     - `node src/scripts/slice-viewer-tiles.mjs --book wo-steckt-leo --scene 01-stadtpark` ausführen.
     - Die erzeugten `thumb`- und `tiles`-Blöcke vollständig in `books/herr-niemand/book.config.json` und `books/wo-steckt-leo/book.config.json` eintragen.
  4. **Nur nach expliziter separater Backup-Bestätigung durch `@Nnuddell` (`AP-09a`):**
     - Gekachelte Alt-`scene.png`-Pfade und `books/*/assets/characters/*-sheet.png` in `.gitignore` aufnehmen und per `git rm --cached` aus dem Git-Index lösen (lokale Dateien auf der Platte bleiben als Druck-Originale erhalten).
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Keine `*-sheet.png`-Datei existiert in `dist/pages/` oder `dist/<bookId>/`.
  - [ ] Jede Cover-Datei in `dist/pages/books/*/assets/` ist WebP und `< 500 KB`; lokale `books/*/assets/cover.png` bleiben unangetastet.
  - [ ] Alle 7 Alt-Szenen (`herr-niemand` 1–6, `wo-steckt-leo` 1) besitzen `thumb.webp` + `tiles/t-{0..1}-{0..3}.webp` und sind in `book.config.json` verdrahtet.
  - [ ] Keine einzelne Bilddatei in `dist/pages/books/` ist größer als `1,5 MB`; das gesamte Precache-Startpaket sinkt deutlich (von ~21,4 MB auf `< 12 MB`).
  - [ ] Solange `AP-09a` nicht separat bestätigt ist, wurde kein `git rm --cached` auf bestehende `scene.png`-Dateien ausgeführt.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/scripts/build-pages.mjs src/scripts/build-web.mjs
    npm test
    npm run build
    find dist/pages -name '*-sheet.png'
    find dist/pages/books -type f -size +1500k -ls
    ```

---

### AP-03 · „3D-Tiefe“, Welten-Angaben & App-Name angleichen *(Hoch — Freigegeben: 3a Option A · 3b Angepasst · 3c Option B)*

#### Für den PO
Hier wurden drei Unstimmigkeiten zwischen Texten/Versprechen und dem realen Stand geklärt:
1. **Unwirksame „3D-Tiefe“- & alte „DIN-A0“-Hinweise (3a):** In *Wo ist Herr Niemand?* werden ab Szene 4 „echte 3D-Tiefe“, „+ 3D“ und alte „A0“-/„DIN-A0“-Angaben angezeigt sowie 8 ungenutzte Grafikdateien mitgeschleppt, obwohl es keinen 3D-Effekt gibt.
2. **Welten-Angaben in den 3 Büchern (3b):** Alle 3 Bücher bleiben im öffentlichen Buch-Umschalter sichtbar. Bei *Herr Niemand 2.0* bleibt vorerst der Zielstand „8 Welten“, da die Welten 7 und 8 zeitnah folgen. Bei *Wo ist Herr Niemand?* und *Wo steckt Leo?* werden die Texte auf den realen Stand korrigiert (**7 Welten** bzw. **1 Welt**).
3. **App-Name beim Installieren aufs Handy (3c):** Der bestehende Name **„Herr Niemand 2.0 – Wimmelbuch“** (Kurzname: **„Herr Niemand“**) bleibt als Hauptmarke unverändert.

- **Praxisbeispiel:** Spieler in *Wo ist Herr Niemand?* suchen nicht mehr vergeblich nach einem nicht vorhandenen „3D-Effekt“ oder veralteten „DIN-A0“-Labels, und bei *Wo steckt Leo?* verspricht das Cover ehrlich den aktuellen Einstieg mit 1 Welt statt 8.

- [x] **Beschlossen 3a (Option A):** Alle „3D“- und alten „A0“-/„DIN-A0“-Hinweise in *Wo ist Herr Niemand?* bereinigen und die 8 ungenutzten Grafikdateien löschen.
- [x] **Beschlossen 3b (Angepasst):** Alle 3 Bücher bleiben sichtbar; *Herr Niemand 2.0* bleibt beim Zielstand „8 Welten“; *Wo ist Herr Niemand?* auf **7 Welten** und *Wo steckt Leo?* auf **1 Welt** korrigieren.
- [x] **Beschlossen 3c (Option B):** App-Name **„Herr Niemand 2.0 – Wimmelbuch“** (Kurzname: **„Herr Niemand“**) beibehalten.

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine.
- **Verifizierte Stellen:**
  - **3a (`books/herr-niemand/book.config.json`):**
    - Z. 22 (`intro.rules`): „… Ab Szene 4 gibt’s digital sogar echte 3D-Tiefe!“ → Satz zur 3D-Tiefe entfernen.
    - Z. 30 (`backCover.worlds[1].subtitle`): `"Handtuchkrieg & Festival (3D)"` → `"(3D)"` entfernen.
    - Z. 312 (`04-openair-festival.difficultyLabel`): `"Wimmel-Chaos + 3D"` → `"Wimmel-Chaos"`.
    - Z. 401 (`05-mittelalter-messe.difficultyLabel`): `"Meister-Vorstufe + 3D"` → `"Meister-Vorstufe"`.
    - Z. 497 (`06-piraten-steueroase.style`): `"A0-auf-A4 Mega-Detail-Tusche (4K)"` → `A0-auf-A4 ` entfernen (z. B. `"Mega-Detail-Tusche (4K)"`).
    - Z. 499 (`06-piraten-steueroase.difficultyLabel`): `"A0-Wimmel-Wahnsinn + 3D"` → `"Wimmel-Wahnsinn"`.
    - Z. 613 (`07-drachen-schwarzmarkt.style`): `"DIN-A0-auf-A4 Mega-Wimmelbild (23 MP)"` → `DIN-A0-auf-A4 ` entfernen (z. B. `"Mega-Wimmelbild (23 MP)"`).
    - Z. 615 (`07-drachen-schwarzmarkt.difficultyLabel`): `"DIN-A0-Wimmel-Extrem + 3D"` → `"Wimmel-Extrem"`.
    - Z. 316–327, 405–416, 503–514, 638–649: alle vier `depthLayers`-Arrays vollständig entfernen.
    - 8 ungenutzte SVG-Dateien löschen:
      - `books/herr-niemand/assets/scenes/04-openair-festival/{fg-mid.svg,fg-near.svg}`
      - `books/herr-niemand/assets/scenes/05-mittelalter-messe/{fg-mid.svg,fg-near.svg}`
      - `books/herr-niemand/assets/scenes/06-piraten-steueroase/{fg-mid.svg,fg-near.svg}`
      - `books/herr-niemand/assets/scenes/07-drachen-schwarzmarkt/{fg-mid.svg,fg-near.svg}`
  - **3b (Welten-Texte):**
    - `books/herr-niemand-weltreise/book.config.json`: **unverändert lassen** (bleibt vorerst bei „8 Welten“ / „106 Suchziele“, Welten 7 & 8 folgen zeitnah).
    - `books/herr-niemand/book.config.json`:
      - Z. 5 (`meta.subtitle`): `"8 satirische Wimmelwelten …"` → `"7 satirische Wimmelwelten zwischen Bademantel & Verschwörung"`.
      - Z. 32 (`backCover.worlds[3]`): `"Drachen-TÜV & Wartemarke B-42"` → auf real vorhandene 7. Welt korrigieren (z. B. `"Drachen-TÜV & Schwarzmarkt"`).
    - `books/wo-steckt-leo/book.config.json`:
      - Z. 5 (`meta.subtitle`): von „8 fantastische Welten“ auf den realen Stand **1 Welt** korrigieren (z. B. `"Das Wimmel-Abenteuer im Stadtpark"`).
      - Z. 17 (`cover.badgeText`): von `"8 Welten · Von leicht bis Meister-Level"` auf realen Stand korrigieren (z. B. `"1 Welt · Einstiegs-Ausgabe"`).
      - Z. 56–61 (`backCover.worlds`): auf die real enthaltene Welt (`Alltag & Stadt` / `Stadtpark & Mini-Zoo`) anpassen.
  - **3c (`src/scripts/build-pages.mjs`):**
    - `manifest.webmanifest` (`name: "Herr Niemand 2.0 – Wimmelbuch"`, `short_name: "Herr Niemand"`) **unverändert belassen**.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] `grep -rn "depthLayers\|+ 3D\|3D-Tiefe\|(3D)\|DIN-A0\|A0-" books/ src/` liefert 0 Treffer.
  - [ ] Alle 8 `fg-mid.svg`/`fg-near.svg`-Dateien unter `books/herr-niemand/assets/scenes/` sind gelöscht.
  - [ ] `books/herr-niemand-weltreise/book.config.json` bleibt unverändert; `books/herr-niemand/book.config.json` nennt 7 Welten; `books/wo-steckt-leo/book.config.json` nennt 1 Welt.
  - [ ] `dist/pages/manifest.webmanifest` behält `"Herr Niemand 2.0 – Wimmelbuch"` / `"Herr Niemand"`.
  - [ ] Prüfkommandos:
    ```bash
    grep -rn "depthLayers\|+ 3D\|3D-Tiefe\|(3D)\|DIN-A0\|A0-" books/ src/ || true
    npm test
    npm run build
    ```

---

### AP-04 · Release- & Upload-Sicherheitsnetz ergänzen *(Hoch — Freigegeben: Option A)*

#### Für den PO
- **Das Problem:** Auf GitHub laufen die automatischen Prüfungen bisher erst, **nachdem** eine Änderung schon direkt in die Live-Version übernommen wurde — bei Pull Requests prüft GitHub noch nichts vorab. Gleichzeitig sammelt das Doppelklick-Upload-Programm am eigenen Computer bisher blind **alle** geänderten Dateien ohne Rückfrage ein und lädt sie pauschal mit „Wimmelbuch aktualisiert“ hoch.
- **Praxisbeispiel:** Beim Ausprobieren einer neuen Szene bleibt versehentlich eine unfertige Testdatei liegen. Ein Doppelklick lädt sie ungefragt in die Live-Version hoch — erst danach meldet GitHub einen Fehler.
- **Beschlossene Lösung:** GitHub prüft künftig jeden Pull Request automatisch vorab, **ohne** ihn live zu schalten. Gleichzeitig wird das Doppelklick-Upload-Programm abgesichert: Es zeigt vorher klar an, welche Dateien hochgeladen würden, lässt alle Prüfungen lokal laufen, fragt nach einer kurzen Beschreibung und wartet auf eine ausdrückliche Bestätigung (`J/N`).

- [x] **Beschlossen (Option A):** Pull-Request-Prüfung auf GitHub ergänzen **und** Doppelklick-Upload-Programm mit Dateiliste, Beschreibung & `J/N`-Bestätigung absichern.

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine (in **AP-07** wird `node --test` und in **AP-10** `npm run lint` im selben Workflow ergänzt).
- **Verifizierte Stellen:**
  - `.github/workflows/deploy-pages.yml:3-6, 17-56`: triggert nur auf `push` (`main`) und `workflow_dispatch`; kein `node --check`; Deploy läuft ohne `pull_request`-Guard.
  - `UPDATE-UND-HOCHLADEN.bat:29-58`: `git add .` (Z. 29), hartkodierter Commit `"Wimmelbuch aktualisiert"` (Z. 32), direktes `git push` (Z. 53) ohne Dateiliste oder Bestätigung.
- **Schritte:**
  1. **`.github/workflows/deploy-pages.yml` erweitern:**
     - Unter `on:` `pull_request: { branches: ['main'] }` ergänzen.
     - Vor `npm test` einen Syntax-Check-Schritt ergänzen, der alle `.js`- und `.mjs`-Dateien unter `src/` mit `node --check` prüft.
     - Permissions sauber auf Job-Ebene trennen (`build`/`verify` benötigt nur `contents: read`; `deploy` erhält `pages: write` und `id-token: write`).
     - `actions/configure-pages@v5`, `actions/upload-pages-artifact@v3` und den `deploy`-Job strikt mit `if: github.event_name != 'pull_request'` versehen, sodass PRs nur prüfen/bauen und niemals deployen.
  2. **`UPDATE-UND-HOCHLADEN.bat` absichern:**
     - Vor `npm test` / `npm run build` zusätzlich einen lokalen Syntax-Check (`node --check`) über `src/` ausführen.
     - Aktuellen Branch (`git branch --show-current`) und alle geänderten/neuen Dateien (`git status --short`) klar anzeigen; bei leerem Status sauber beenden.
     - Per `set /p` eine kurze Commit-Beschreibung abfragen (bei leerer Eingabe abbrechen oder explizit bestätigten Standardtext nutzen).
     - Vor `git add` / `git commit` / `git push` eine explizite `J/N`-Bestätigung einbauen (`set /p CONFIRM=Jetzt committen und hochladen? (J/N): `) — alles außer `J`/`j` bricht sauber ab, ohne etwas zu stagen oder zu pushen.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] `.github/workflows/deploy-pages.yml` ist valides YAML, triggert auf `pull_request` (ohne Pages-Upload/Deploy) und auf `push` zu `main` (mit Deploy) und führt `node --check`, `npm test` und `npm run build` aus.
  - [ ] `UPDATE-UND-HOCHLADEN.bat` zeigt Branch & `git status --short`, fragt Commit-Beschreibung ab und verlangt eine explizite `J/N`-Bestätigung vor Commit & Push.
  - [ ] Prüfkommandos:
    ```bash
    node -e "const fs=require('node:fs'); const y=fs.readFileSync('.github/workflows/deploy-pages.yml','utf8'); const ok=y.includes('pull_request') && y.includes('node --check') && /if:.*pull_request/.test(y); console.log({ok}); if(!ok) process.exit(1);"
    npm test
    npm run build
    ```

---

## Phase 2 — Struktur, Qualitätssicherung & Zuverlässigkeit (Mittel)

### AP-05 · Entwurfs-Vorschauen sauber vom Live-Paket trennen *(Mittel — Freigegeben: Option A)*

#### Für den PO
- **Das Problem:** Stil-Vorschauen für neue Welten (wie gerade für Welt 7) sind auf dem Handy sehr hilfreich, dürfen aber nicht versehentlich in Einzelbuch-Exporte oder in den Offline-Speicher der App rutschen — und sollen nach dem Release der jeweiligen Welt zuverlässig wieder aufgeräumt werden.
- **Praxisbeispiel:** Während Welt 7 getestet wird, soll die Handy-Vorschau gezielt über die Online-Adresse erreichbar sein, ohne in einem Einzelbuch-Export von *Wo steckt Leo?* mitzulanden oder nach dem Release von Welt 7 dauerhaft als Altlast liegen zu bleiben.
- **Beschlossene Lösung:** Entwürfe liegen in einem eigenen, getrennten Entwurfs-Ordner außerhalb der eigentlichen App und werden nur per bewusstem Einschalten für die Online-Vorschau mit ausgeliefert (niemals im Offline-App-Speicher und niemals in Einzelbuch-Exporten). Nach dem Release einer Welt wird der zugehörige Entwurf konsequent wieder entfernt.

- [x] **Beschlossen (Option A):** Eigener Entwurfs-Ordner mit bewusstem Opt-in nur für die Online-Vorschau (strikt außerhalb des Offline-Speichers, nie im Einzelbuch-Export) + dokumentierte Aufräum-Regel nach Release.

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine.
- **Verifizierter Stand (`origin/main` @ `5403580`):**
  - Commit `5403580` hat die Basis in `src/scripts/build-pages.mjs` bereits angelegt: Unterordner `preview`/`previews` unter `src/web/` werden übersprungen; `previews/<slug>/` wird bei `--include-previews`, `INCLUDE_PREVIEWS=1` oder Existenz von `previews/PUBLISH` nach `dist/pages/preview/<slug>/` kopiert; im Service Worker verhindert `if (url.pathname.includes('/preview/')) return;` das Caching. Aktuell liegt `previews/welt7/` + `previews/PUBLISH` auf `origin/main`.
  - **Noch offen:** `src/scripts/build-web.mjs:38` (`await copyDir(webSrc, outDir);`) kopiert weiterhin ungefiltert **alle** Unterordner von `src/web/`; außerdem fehlt noch eine dokumentierte Aufräum-Regel.
- **Schritte:**
  1. In `src/scripts/build-pages.mjs` die Opt-in-Logik aus `5403580` prüfen und sicherstellen, dass:
     - niemals Dateien aus `previews/` in `PRECACHE_URLS` landen,
     - `previews/PUBLISH` selbst nicht nach `dist/pages/preview/` kopiert wird (derzeit kopiert die Schleife nur Verzeichnisse — sauber per Kommentar/Test absichern),
     - der Build im Konsolen-Log klar ausweist, wenn Previews mitgebaut wurden.
  2. In `src/scripts/build-web.mjs` sicherstellen, dass ausschließlich die eigentlichen App-Dateien (ohne `preview`/`previews`-Unterordner und ohne `previews/` aus dem Repo-Root) kopiert werden.
  3. Kurze `previews/README.md` anlegen, die den Ablauf verbindlich festhält: neue Vorschau unter `previews/<slug>/` anlegen, gezielt per `previews/PUBLISH` oder `--include-previews` / `INCLUDE_PREVIEWS=1` freischalten, und nach dem Release der Welt sowohl `previews/<slug>/` als auch `previews/PUBLISH` wieder entfernen (aktuelles `previews/welt7/` dabei noch **nicht** löschen, solange Welt 7 in Abstimmung ist).
- **Akzeptanzkriterien & Verifikation:**
  - [ ] `dist/pages/sw.js` enthält keinerlei `/preview/`-Einträge in `PRECACHE_URLS` und schließt `/preview/` im `fetch`-Handler aus.
  - [ ] `npm run build:web -- --book herr-niemand-weltreise` enthält niemals `preview/`-Ordner (selbst wenn testweise `src/web/preview/` existieren würde).
  - [ ] `previews/README.md` dokumentiert Opt-in und Aufräum-Regel nach Release.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/scripts/build-pages.mjs src/scripts/build-web.mjs
    npm test
    npm run build
    npm run build:web -- --book herr-niemand-weltreise
    ```

---

### AP-06 · Buch-Liste vereinheitlichen & lokalen Editor absichern *(Mittel — Freigegeben: Option A, nur Bugfixes)*

#### Für den PO
- **Das Problem:** Wenn lokal im Browser-Editor ein neues Buch geklont wird, übersieht der Veröffentlichungs-Ablauf es bisher, weil die Buchliste an mehreren Stellen doppelt von Hand gepflegt wird. Außerdem stecken drei Fehler im lokalen Browser-Editor:
  1. Beim Austauschen eines Szenenbilds bleibt bei gekachelten Szenen das alte Bild sichtbar.
  2. Beim Löschen einer Figur bleiben kaputte Verweise in den Suchzielen zurück, sodass die anschließende Buch-Prüfung fehlschlägt.
  3. Beim Speichern prüft der lokale Server die Daten nur oberflächlich und überschreibt die Buchdatei direkt (ohne Schutz vor einem Abbruch mitten im Speichern).
- **Praxisbeispiel:** Sie tauschen im Editor schnell ein Bild aus oder entfernen eine Nebenfigur — danach stimmt entweder die Vorschau nicht mehr, oder die Buch-Prüfung blockiert den nächsten Upload.
- **Beschlossene Lösung:** Alle Programme nutzen künftig eine einzige, gemeinsame automatische Buch-Erkennung (mit *Herr Niemand 2.0* als Standard-Buch), und genau die drei genannten Fehler im Browser-Editor und lokalen Server werden sauber behoben — **ohne** neue Editor-Funktionen auszubauen.

- [x] **Beschlossen (Option A — fokussiert auf Bugfixes):** Zentrale dynamische Buch-Erkennung einführen **und** die 3 bestehenden Fehler im Browser-Editor/Server beheben, damit der Editor sauber minimal lauffähig bleibt (keine neuen Editor-Features).

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine (wird durch **AP-07** mitgetestet).
- **Verifizierte Stellen:**
  - Doppelte Buch-Listen:
    - `src/scripts/validate-all.mjs:9`: hartkodiertes `BOOKS`-Array.
    - `src/scripts/build-pages.mjs:10-11`: hartkodiertes `BOOKS`-Array + `DEFAULT_BOOK = 'herr-niemand-weltreise'`.
    - `src/server.mjs:111-133`: `listBooks()` scannt `books/*/book.config.json` dynamisch.
    - `src/scripts/build-offline.mjs:10-14, 151-164`: `FRIENDLY_NAMES` + dynamisches Scannen bei `--all`.
  - Die 3 Editor-/Server-Bugs:
    - `src/web/editor.js:433-443`: `#ed-s-img`-Upload setzt `scene.image = assetPath;`, lässt aber `scene.tiles` und `scene.thumb` stehen.
    - `src/web/editor.js:338-344`: `[data-del-char]` löscht Figur aus `this.config.characters`, bereinigt aber keine `target.characterId`-Verweise in `this.config.scenes`.
    - `src/server.mjs:180-187`: `PUT /api/books/:id/config` validiert nur Top-Level-Felder und schreibt direkt per `fs.writeFile(cfgPath, ...)`.
- **Schritte (strikt ohne neue Editor-Features):**
  1. **Zentrale Buch-Erkennung (`src/scripts/books.mjs`):**
     - Neues Modul anlegen (z. B. `discoverBooks(booksDir)` und `getDefaultBookId(books)`): entdeckt alle gültigen `books/*/book.config.json` dynamisch, respektiert optional eine `books/catalog.json` (Reihenfolge, `defaultBook`), mit Fallback `defaultBook = 'herr-niemand-weltreise'` (bzw. erstem gefundenen Buch) und stabiler Sortierung.
     - `src/scripts/validate-all.mjs`, `src/scripts/build-pages.mjs`, `src/server.mjs` (`listBooks`) und `src/scripts/build-offline.mjs` auf `src/scripts/books.mjs` umstellen; hartkodierte `BOOKS`-Arrays entfernen.
  2. **Bugfix 1 (`src/web/editor.js:433-443`):** Beim Hochladen eines neuen Szenenbilds `delete scene.tiles;` und `delete scene.thumb;` setzen, bevor `this.loadSceneCanvas()` neu rendert.
  3. **Bugfix 2 (`src/web/editor.js:338-344`):** Beim Löschen einer Figur `const [removed] = this.config.characters.splice(idx, 1);` aus allen `scene.targets` die verwaiste `characterId` entfernen (`if (t.characterId === removed.id) delete t.characterId;`) und im Status melden, falls Ziele angepasst wurden.
  4. **Bugfix 3 (`src/server.mjs:180-187`):**
     - Gemeinsame reine Strukturvalidierung für `book.config.json` (z. B. exportierbare Funktion `validateBookConfigStructure(config)` in `src/scripts/validate-book.mjs` oder kleinem Shared-Modul): prüft Pflichtfelder, eindeutige Figuren-/Szenen-/Ziel-IDs, `difficulty ∈ [1, 5]`, `x`/`y ∈ [0, 1]`, `radius ∈ [0.005, 0.25]`, gültige `characterId`-Referenzen, gültiges `cover.layout`/`target.tier` → bei Fehler HTTP `400` mit klarer Fehlerliste.
     - Atomares Schreiben: zuerst in `${cfgPath}.${process.pid}.${Date.now()}.tmp` schreiben und per `fs.rename(tmpPath, cfgPath)` ersetzen (im Fehlerfall Temp-Datei bereinigen).
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Kein doppeltes hartkodiertes `BOOKS`-Array mehr in `src/scripts/validate-all.mjs` oder `src/scripts/build-pages.mjs`.
  - [ ] Szenenbild-Upload im Editor ersetzt auch bei ehemals gekachelten Szenen sofort das angezeigte Bild (`scene.tiles`/`scene.thumb` entfernt).
  - [ ] Löschen einer Figur im Editor hinterlässt keine ungültigen `characterId`-Referenzen.
  - [ ] `PUT /api/books/:id/config` lehnt ungültige Koordinaten, Radien, Duplikat-IDs und verwaiste `characterId` mit HTTP `400` ab und schreibt atomar.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/scripts/books.mjs src/scripts/validate-all.mjs src/scripts/build-pages.mjs src/scripts/build-offline.mjs src/server.mjs src/web/editor.js
    npm test
    npm run build
    ```

---

### AP-07 · Automatische Kern-Tests & Build-Artefakt-Prüfung *(Mittel — Freigegeben)*

#### Für den PO
- **Das Problem:** Bisher wird bei Änderungen vor allem geprüft, ob alle Buchbilder vorhanden und gültig sind. Ob der Offline-Start auf dem Handy wirklich noch klappt, ob versehentlich riesige Rohdateien ins Handy-Paket rutschen oder ob Antippen im Bild noch präzise die Suchziele trifft, wurde bisher nur von Hand geprüft.
- **Praxisbeispiel:** Eine kleine Anpassung am Zoom verschiebt unbemerkt die Treffer-Erkennung auf Mobilgeräten, oder eine zu große Datei landet versehentlich im Handy-Paket. Ohne automatische Schutztests fällt das erst nach dem Veröffentlichen auf.
- **Beschlossene Lösung:** Kleine, schnelle automatische Schutztests (ohne zusätzliche Fremdsoftware) prüfen künftig bei jeder Änderung das fertige Handy-Paket, den lokalen Bearbeitungs-Server und die Treffer-Berechnung im Bildbetrachter — lokal und automatisch bei jedem GitHub-Check.

- [x] **Beschlossen (Freigegeben):** Automatische Schutztests für Handy-Paket, lokalen Server und Treffer-Mathematik anlegen und in die GitHub-Prüfung einbinden.

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Nach **AP-01**, **AP-02**, **AP-06** und **AP-08** umsetzen.
- **Verifizierte Stellen:**
  - `package.json:6-18`: noch kein `test:unit`-Skript; kein `test/`-Verzeichnis.
  - `src/server.mjs:148-310`: für isolierte Tests per `createStudioServer({ booksDir, webDir, port })` + `isDirectRun`-Guard exportierbar machen (analog `src/scripts/build-offline.mjs:147` und `src/pdf/build-pdf.mjs:639`).
  - `src/web/viewer.js:466-494, 853-905`: `_getClampedPan`, `_clientToNormalized` und Hit-Test-Formel `t.radius * this.naturalH * 1.15`.
- **Schritte:**
  1. Zero-Dependency-Testsuite mit `node:test` und `node:assert/strict` unter `test/` anlegen:
     - `test/build-pages.test.mjs`: prüft `dist/pages/`:
       - Jeder statische relative ESM-Import aus den JS-Dateien unter `dist/pages/` ist in `PRECACHE_URLS` in `dist/pages/sw.js` enthalten (`editor.js` wird nicht benötigt).
       - Keine `*-sheet.png`, `base.png`, `*.tmp.png` in `dist/pages/`.
       - Jedes Cover unter `dist/pages/books/*/assets/` ist WebP `< 500 KB`; keine Bilddatei unter `dist/pages/books/` überschreitet `1,5 MB`.
       - Keine `/preview/`-URLs in `PRECACHE_URLS`.
       - `manifest.webmanifest`, `static-mode.json` und `version.json` sind valides JSON mit konsistenten Buch-/Szenenzahlen.
     - `test/server.test.mjs`: startet `createStudioServer` auf Port `0` gegen ein temporäres `fs.mkdtemp`-Verzeichnis und prüft:
       - `resolveInside`, `sanitizeId`, `sanitizeRelPath` (inkl. Path-Traversal `../` und Geschwisterordner-Prefix).
       - `GET /api/health`, `GET /api/books`.
       - `PUT /api/books/:id/config` (gültig → `200`, ungültige Koordinaten/verwaiste `characterId` → `400`, fremder `Origin` → `403`, falscher `Content-Type` → `415`).
       - `POST /api/books/:id/upload` (gültiges PNG → `200`, ungültiges Format/Traversal → `400`).
       - `POST /api/books/:id/duplicate` (Klonen → `200`, Duplikat-ID → `409`).
     - `test/viewer-math.test.mjs`: prüft Koordinaten-Umrechnung (`clientToNormalized`), Pan-Begrenzung (`getClampedPan`) und Hit-Testing (`findHitTarget` mit `radius * H * 1.15`, bereits gefundene Ziele ignoriert, dichtestes Ziel bei Überlappung gewinnt). Reine Geometrie-Funktionen dazu in `src/web/viewer-math.js` auslagern — und dabei `PRECACHE_URLS` in `src/scripts/build-pages.mjs` sowie das Inlining in `src/scripts/build-offline.mjs` um `viewer-math.js` ergänzen!
  2. In `package.json` `"test:unit": "node --test"` ergänzen.
  3. In `.github/workflows/deploy-pages.yml` direkt nach `npm run build` den Schritt `npm run test:unit` ausführen.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Keine neuen `dependencies` oder `devDependencies` für die Test-Suite.
  - [ ] Alle 3 Testdateien laufen lokal und nach einem frischen `npm run build` grün durch und hinterlassen keine temporären Dateien.
  - [ ] Wenn `src/web/viewer-math.js` angelegt wurde, funktioniert auch `npm run build:offline` fehlerfrei und `viewer-math.js` steht in `PRECACHE_URLS`.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/server.mjs src/web/viewer.js src/web/viewer-math.js test/*.test.mjs
    npm test
    npm run build
    npm run test:unit
    npm run build:offline -- --book herr-niemand-weltreise
    ```

---

### AP-08 · Sicherheits-Hygiene, Mac/Linux-Fähigkeit & Druck-PDF-Robustheit *(Mittel — Freigegeben: Basispaket + Option A)*

#### Für den PO
- **Das Problem:**
  1. Sonderzeichen wie `<`, `>` oder `&` in Buchtexten könnten die Darstellung im Browser stören.
  2. Der lokale Bearbeitungs-Server prüft bisher nicht, ob Speicher-Anfragen wirklich von der eigenen App kommen oder von einem anderen geöffneten Browser-Tab.
  3. Der Druck-PDF-Export findet den Browser bisher nur an Windows-Standardorten (auf Mac/Linux bricht er ab) und bricht ohne lokale 23-MP-Druck-Originale kryptisch ab.
- **Praxisbeispiel:** Ein Buchtitel enthält Sonderzeichen und bricht die Karten-Darstellung — oder Sie möchten auf einem Zweitgerät ohne die riesigen Druck-Originale kurz ein Vorschau-PDF ansehen.
- **Beschlossene Lösung:** Sonderzeichen-Schutz, lokaler Tab-Schutz und Mac/Linux-Browser-Erkennung werden ergänzt. Beim PDF-Export bleibt der normale Druck-Export streng bei den hochauflösenden Originalen (mit klarer Fehlermeldung, falls welche fehlen); zusätzlich gibt es einen optionalen Vorschau-Modus aus den Web-Bildkacheln, der sichtbar als Vorschau gekennzeichnet ist.

- [x] **Beschlossen (Basispaket):** Sonderzeichen-Schutz, Schutz des lokalen Servers gegen fremde Browser-Tabs, Mac/Linux-Browser-Erkennung & Mindest-Systemversion umsetzen.
- [x] **Beschlossen (PDF-Fallback — Option A):** Optionaler Vorschau-Fallback aus Web-Bildkacheln (klar als Vorschau markiert); Standard-Druck-Export bleibt strikt bei den 23-MP-Originalen.

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Keine (wird durch **AP-07** mitgetestet).
- **Verifizierte Stellen:**
  - `src/web/app.js`: kein `escapeHtml()`; ungeschützte `innerHTML`-Stellen in Z. 387–396, 411–430, 533–543, 661, 743.
  - `src/server.mjs:180-276`: mutierende Routen (`PUT`/`POST`) ohne `Origin`-/`Content-Type`-Prüfung.
  - `src/pdf/build-pdf.mjs:32-48` (`findBrowserExecutable()` nur Windows-Pfade), Z. 379–391 (hartes Lesen von `scene.image` ohne Prüfung/Fallback), Z. 542–548 (`startsWith` statt `path.relative`).
  - `package.json:1-24`: kein `"engines"`-Feld.
- **Schritte:**
  1. **`src/web/app.js`:** `escapeHtml()` ergänzen und auf **alle** dynamischen Werte aus `book.config.json` in `innerHTML` (Z. 387–396, 411–430, 533–543, 661, 743, inkl. Attribute `alt`, `value`, `style`) anwenden.
  2. **`src/server.mjs`:** Für alle mutierenden Routen (`PUT`, `POST`) `assertLocalOrigin(req, port)` prüfen:
     - Wenn ein `Origin`-Header gesendet wird, nur `http://localhost:<port>` oder `http://127.0.0.1:<port>` erlauben (sonst HTTP `403`).
     - Für JSON-Routen (`PUT /config`, `POST /upload`, `POST /duplicate`) `Content-Type` beginnend mit `application/json` verlangen (sonst HTTP `415`).
  3. **`src/pdf/build-pdf.mjs`:**
     - Z. 542–548: `startsWith`-Pfadprüfung durch `resolveInside(baseDir, relPath)` mit `path.relative` ersetzen.
     - Z. 32–48 (`findBrowserExecutable()`): Linux-Pfade (`/usr/bin/google-chrome`, `/usr/bin/google-chrome-stable`, `/usr/bin/chromium`, `/usr/bin/chromium-browser`, `/snap/bin/chromium`) und macOS-Pfade (`/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`, `/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge`, `/Applications/Chromium.app/Contents/MacOS/Chromium`) zusätzlich zu `process.env.CHROME_PATH` und Windows-Pfaden ergänzen.
     - **Option A (`--allow-tile-fallback`):** Neues CLI-Flag `--allow-tile-fallback` (und Parameter `{ allowTileFallback = false }` in `buildPdf()`):
       - Vor dem Rendern Existenz aller `scene.image`-Dateien prüfen.
       - Fehlen Originale und `allowTileFallback === false`: sofort mit klarer deutschsprachiger Fehlermeldung inkl. Liste der fehlenden Dateien und Hinweis auf `--allow-tile-fallback` abbrechen.
       - Fehlen Originale und `allowTileFallback === true` (bei vollständig vorhandenen `scene.tiles.items`): `4×2`-WebP-Kacheln per `sharp` in ein temporäres Composite-Bild unter `output/_fallback/` zusammensetzen, daraus PDF & Lupen erzeugen, Ausgabedatei als `<bookId>-vorschau.pdf` speichern, ein deutliches Vorschau-Banner/Wasserzeichen („Vorschau aus Web-Kacheln – keine Druckqualität“) einblenden und `_fallback/` im `finally`-Block wieder entfernen.
  4. **`package.json`:** `"engines": { "node": ">=22" }` ergänzen.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Sonderzeichen (`<`, `>`, `&`, `"`) in `book.config.json` werden in `src/web/app.js` sicher als Text gerendert.
  - [ ] `src/server.mjs` blockiert mutierende Requests mit fremdem `Origin` (`403`) bzw. falschem `Content-Type` (`415`).
  - [ ] `src/pdf/build-pdf.mjs` nutzt `path.relative`, kennt Windows-, Linux- und macOS-Browserpfade, bricht ohne Originale sauber mit Liste ab und erzeugt mit `--allow-tile-fallback` ein klar markiertes Vorschau-PDF.
  - [ ] `package.json` enthält `"engines": { "node": ">=22" }`.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/web/app.js src/server.mjs src/pdf/build-pdf.mjs
    npm test
    npm run build
    ```

---

## Phase 3 — Betrieb, Datenschutz & Code-Hygiene (Organisatorisch / Niedrig)

### AP-09 · Backup der Druck-Originale & öffentliche Sichtbarkeit der Drehbücher *(Organisatorisch / Mittel — Freigegeben: 9a Option A [Gate offen] · 9b Option B)*

#### Für den PO
1. **Sicherung der großen Druck-Originale (9a):** Die lokalen 23-MP-Druck-Originale liegen bewusst außerhalb von GitHub. Das externe Backup richtet `@Nnuddell` noch separat außerhalb von GitHub ein. Bis zu Ihrer ausdrücklichen Bestätigung bleiben die bisherigen Alt-Originalbilder aus `AP-02` sicherheitsbedingt im Projekt erhalten.
2. **Öffentliche Sichtbarkeit der internen Drehbücher & Bildbeschreibungen (9b):** Da das GitHub-Projekt für kostenlose GitHub Pages öffentlich ist, sind die internen Drehbücher (inkl. unveröffentlichter Welten und Ab-18-Bildbeschreibungen) und Bild-Anweisungen aktuell für jedermann lesbar. Sie werden künftig aus dem öffentlichen Stand entfernt und automatisch vom Hochladen ausgeschlossen — Ihre lokalen Dateien bleiben dabei vollständig erhalten (ohne riskantes Umschreiben der alten Versions-Historie).

- **Praxisbeispiel:** (9a) Ein PC-Defekt zerstört dank externem Backup keine fertige Druckdatei. (9b) Besucher auf GitHub können künftig weder die internen Drehbücher noch die Bild-Beschreibungen direkt im Projekt mitlesen.

- [x] **Beschlossen 9a (Option A):** Externen Backup-Ablauf dokumentieren; `@Nnuddell` legt das externe Backup separat an.
- [ ] **Offenes Ausführungs-Gate (`AP-09a`):** Wartet auf separate Backup-Bestätigung durch `@Nnuddell` — erst danach dürfen die bestehenden Alt-Bilddateien in **AP-02** aus GitHub entfernt werden.
- [x] **Beschlossen 9b (Option B):** Interne Drehbücher und Bildbeschreibungen aus dem aktuellen öffentlichen Projekt entfernen und vom künftigen Hochladen ausschließen (lokale Dateien bleiben erhalten; keine Historien-Umschreibung).

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** **9b** kann sofort umgesetzt werden; **9a** dokumentiert den Backup-Workflow sofort, hält aber das `git rm --cached`-Gate in **AP-02** strikt offen bis zur ausdrücklichen Backup-Bestätigung von `@Nnuddell`.
- **Verifizierte Stellen:**
  - `.gitignore:4-8`: schließt bereits lokale Druck-Originale und `gdrive-sync.json` aus.
  - Öffentlich getrackte Produktions-Dateien:
    - `books/herr-niemand-weltreise/storyboard.json` (240.930 B / 236 KB)
    - `books/herr-niemand/prompts.json` (5.001 B)
    - `books/wo-steckt-leo/prompts.json` (4.019 B)
- **Schritte:**
  1. **9a (Backup-Workflow dokumentieren):**
     - Kurze Checkliste in `docs/backup-workflow.md` (oder Abschnitt in `README.md`) anlegen: welche lokalen Dateien außerhalb von Git liegen (`scene.png`, `base.png`, `*-sheet.png`, `storyboard.json`, `prompts.json`), wann gesichert werden muss (nach jeder fertigen Welt und zwingend vor `git rm --cached` alter PNGs).
     - Keine lokalen Druck-Originale löschen!
  2. **9b (`storyboard.json` & `prompts.json` aus aktuellem Branch entfernen):**
     - In `.gitignore` ergänzen:
       ```gitignore
       books/*/storyboard.json
       books/*/prompts.json
       ```
     - Per `git rm --cached books/herr-niemand-weltreise/storyboard.json books/herr-niemand/prompts.json books/wo-steckt-leo/prompts.json` ausschließlich aus dem Git-Index entfernen (lokale Kopien bleiben erhalten).
     - **Strikt verboten:** Keine Git-Historien-Umschreibung (`git filter-repo`, BFG) und **kein Force-Push**!
- **Akzeptanzkriterien & Verifikation:**
  - [ ] Backup-Workflow ist dokumentiert; Gate für Alt-PNGs aus AP-02 bleibt bis zur separaten Bestätigung von `@Nnuddell` unverletzt.
  - [ ] `git ls-files 'books/*/storyboard.json' 'books/*/prompts.json'` liefert eine leere Ausgabe; `.gitignore` enthält beide Muster.
  - [ ] `npm test` und `npm run build` laufen unverändert grün (keine Laufzeit-/Build-Abhängigkeit auf `storyboard.json` oder `prompts.json`).
  - [ ] Prüfkommandos:
    ```bash
    git ls-files 'books/*/storyboard.json' 'books/*/prompts.json'
    npm test
    npm run build
    ```

---

### AP-10 · Aufräumen, Zugänglichkeit & Code-Stil *(Niedrig — Freigegeben: Basispaket + Option A)*

#### Für den PO
- **Das Problem:** Einzelne Hilfsfunktionen sind mehrfach kopiert, in der Offline-Einzeldatei liegen kleine tote Verweise, und auf dem Handy ist das normale Zoomen mit zwei Fingern derzeit auch in der Buch-Übersicht und bei Texten gesperrt (schlecht lesbar für Nutzer mit kleiner Schrift oder Sehhilfe). Außerdem fehlt bisher eine automatische Stil- und Buch-Vorlagen-Prüfung.
- **Praxisbeispiel:** Eine Leserin mit Sehschwäche möchte in der Buch-Übersicht die kurze Figuren-Beschreibung größer ziehen — das Handy erlaubt das Zoomen nun wieder, während das Wimmelbild selbst wie gewohnt flüssig steuerbar bleibt.
- **Beschlossene Lösung:** Doppelter Code und tote Verweise werden aufgeräumt, der Browser-Zoom in der Buch-Übersicht wieder freigegeben und eine automatische Stil-Prüfung sowie eine verbindliche Prüf-Vorlage für Buch-Dateien ergänzt.

- [x] **Beschlossen (Basispaket):** Doppelten Code zusammenführen, tote Verweise in der Offline-Einzeldatei entfernen, Browser-Zoom in der Buch-Übersicht wieder erlauben, sauberes Aufräumen im Bildbetrachter ergänzen.
- [x] **Beschlossen (Stil-Tooling & Schema — Option A):** Automatische Stil-/Formatierungs-Prüfung und Prüf-Vorlage für Buch-Konfigurationen ergänzen.

#### Umsetzung (für den Agenten)
- **Abhängigkeiten:** Empfohlen nach **AP-06** und **AP-08** (vermeidet doppelte Änderungen an `app.js`, `editor.js`, `build-pdf.mjs`).
- **Verifizierte Stellen:**
  - Doppelte Utilities: `escapeHtml` (`src/web/editor.js:12`, `src/pdf/build-pdf.mjs:20`, plus `src/web/app.js` nach AP-08), `renderStars` (`src/web/app.js:294`, `src/pdf/build-pdf.mjs:28`), `exists` (`src/scripts/build-pages.mjs:13`, `src/scripts/validate-book.mjs:22`), `resolveInside` (`src/server.mjs:58`, `src/pdf/build-pdf.mjs` nach AP-08).
  - `src/scripts/build-offline.mjs`: toter Zweig `if (job.preserveTransparency)` (Z. 80–91); tote `<link rel="manifest|icon|apple-touch-icon">`-Tags aus `src/web/index.html:9-11` werden in Z. 103–133 nicht entfernt.
  - `src/web/viewer.js:924-1161`: `_bindEvents()` hängt globale Listener an `window`, `window.visualViewport`, `document` und `ResizeObserver` ohne `destroy()`-Methode.
  - `src/web/index.html:5`: `<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover">` (obwohl `.viewer-shell`, `.viewer-canvas`, `.viewer-surface` in `src/web/styles.css:875,885,900,1460` bereits `touch-action: none` setzen und `viewer.js:931-933` `gesturestart`/`gesturechange` lokal abfängt).
- **Schritte:**
  1. **Gemeinsame Utilities:**
     - Browser-Modul `src/web/utils.js` (`escapeHtml`, `renderStars`) und Node-Modul `src/scripts/utils.mjs` (`exists`, `escapeHtml`, `renderStars`, `resolveInside`) anlegen und in `app.js`, `editor.js`, `build-pdf.mjs`, `build-pages.mjs`, `validate-book.mjs` und `server.mjs` verwenden.
     - **Wichtig:** `src/web/utils.js` in `PRECACHE_URLS` (`src/scripts/build-pages.mjs`) aufnehmen und beim Inlining in `src/scripts/build-offline.mjs` (vor `viewer.js` und `app.js`, inkl. `stripModuleSyntax`) mit einbetten!
  2. **`src/scripts/build-offline.mjs` bereinigen:**
     - Toten `if (job.preserveTransparency)`-Zweig (Z. 80–91) entfernen.
     - `<link rel="manifest" ...>`, `<link rel="icon" ...>` und `<link rel="apple-touch-icon" ...>` beim Erzeugen der Einzeldatei entfernen (oder Icon als Data-URL einbetten), damit keine toten relativen Pfade im `file://`-Modus verbleiben.
  3. **`src/web/viewer.js` (`destroy()`):**
     - Alle Listener in `_bindEvents()` über einen `AbortController` (`this._abortController = new AbortController()`, `{ signal }`) registrieren und eine `destroy()`-Methode implementieren, die `abort()`, `this._resizeObserver?.disconnect()`, `cancelAnimationFrame(this._rafId)`, `clearTimeout(this._settleTimer)` und `this._disposeSceneResources()` sauber ausführt.
  4. **Zugänglichkeit (`src/web/index.html:5`):**
     - `maximum-scale=1.0, user-scalable=no` entfernen → `<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">`.
  5. **Biome & JSON-Schema (Option A):**
     - `@biomejs/biome` als `devDependency` installieren und eine schlanke `biome.json` (passend zum bestehenden Code-Stil: 2 Spaces, Single Quotes, Semicolons, keine unnötigen Massen-Diffs) anlegen.
     - In `package.json` `"lint": "biome lint src test"` und `"format:check": "biome format src test"` ergänzen; beide Checks in `.github/workflows/deploy-pages.yml` aufnehmen.
     - JSON-Schema `schemas/book.config.schema.json` (JSON Schema Draft 2020-12) für alle Felder von `books/*/book.config.json` (Meta, Theme, Cover inkl. `spread-wrap`, Intro, BackCover, Characters, PDF, Scenes inkl. `thumb`/`tiles` & Targets mit `x`/`y ∈ [0,1]`, `radius ∈ [0.005,0.25]`, `tier`) anlegen und in einem Testfall unter `test/` (oder Validierungsskript) gegen alle 3 `book.config.json`-Dateien verifizieren.
- **Akzeptanzkriterien & Verifikation:**
  - [ ] `escapeHtml`, `renderStars`, `exists` und `resolveInside` sind nicht mehr mehrfach implementiert.
  - [ ] `src/scripts/build-offline.mjs` enthält keinen `preserveTransparency`-Zweig; erzeugte Offline-HTML-Dateien enthalten keine toten `./manifest.webmanifest`- oder `./icons/icon-192.png`-Links.
  - [ ] `SceneViewer.prototype.destroy` existiert und meldet alle Listener/Observer sauber ab.
  - [ ] `src/web/index.html:5` enthält weder `user-scalable=no` noch `maximum-scale=1.0`.
  - [ ] `npm run lint` und `npm run format:check` laufen grün; `schemas/book.config.schema.json` existiert und deckt alle 3 bestehenden `book.config.json`-Dateien ab.
  - [ ] Prüfkommandos:
    ```bash
    node --check src/web/*.js src/scripts/*.mjs src/pdf/build-pdf.mjs src/server.mjs
    npm test
    npm run build
    npm run build:offline -- --book herr-niemand-weltreise
    npm run test:unit
    npm run lint
    npm run format:check
    ```

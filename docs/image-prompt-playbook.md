# Wimmelbuch Studio — Image Prompt Playbook (Zero-Glitch Pipeline 2.0)

Verbindlicher Leitfaden für alle KI-generierten Wimmelbuch-Szenen (ab Staffel 2, `6400×3600` / `5×5`-Raster). Ziel: Alle 6 bekannten Fehlerklassen präventiv vermeiden und nachgelagert hart abfangen.

---

## Die 6 Pflicht-Regeln

### 1. Parodie- & Filter-Sicherheit (keine abgelehnten Kacheln!)
**NIEMALS** geschützte Markennamen, Charakternamen oder Sicherheits-Reizwörter in Bild-Prompts schreiben!

| Verboten (Trigger / IP) | Sicherer Ersatz (beschreibende Parodie) |
| --- | --- |
| `Mario`, `Luigi`, `Waluigi` | `red-capped cartoon plumber`, `tall green-capped mechanic`, `lanky purple-clad rival driver` |
| `Peach`, `Rosalina` | `royal woman in flowing pink ruffled gown`, `tall cosmic star maiden in pale teal gown` |
| `Bowser`, `Bowser Jr.` | `spiky horned turtle king in a flaming kart`, `tiny mischievous green turtle kid in a hover-copter` |
| `Donkey Kong`, `Diddy Kong` | `muscular brown cartoon gorilla driver in a red necktie`, `small joyful monkey sidekick in a red cap` |
| `Toad`, `Shy Guy`, `Koopa` | `cheerful mushroom-capped racer`, `shy hooded pit-crew helper in a white mask`, `green-shelled turtle traffic officer` |
| `Creeper`, `Minecraft` | `square-headed green blocky voxel guest` |
| `Pixar`, `Nintendo`, `Disney` | `theatrical 3D CGI animated movie rendering`, `polished toy-cinema lighting & tactile materials` |
| `bomb`, `Bob-omb`, `explosion`, `gun`, `weapon`, `blood`, `nude` | `glossy black spherical clockwork wind-up toy character with a brass winding key on its back`, `harmless comic puff of white steam`, `cartoon water-blaster` |

**Fallback-Regel bei Ablehnung:** Wenn ein enger Close-up dennoch abgelehnt wird (`no image generated in response`), **NIEMALS** stillschweigend überspringen oder weich lassen! Stattdessen:
1. Auslösende Begriffe entschärfen.
2. Ausschnitt um **20–30 %** vergrößern (mehr harmlose Umgebung im Crop, z. B. `760–920 px` statt `520 px`).
3. Erneut generieren und per `patch-blend.mjs compare` abnehmen.

### 2. „No-Text-by-Default“-Doktrin (kein Kauderwelsch-Text!)
- Alle Schilder, Banner, Fahnen, Trikots, Kisten und Preisschilder zeigen **ausschließlich klare Symbole, Icons, geometrische Formen oder einfache Zahlen** (z. B. `?`, `!`, `99%`, `404`, Zielflaggen-Muster).
- **Verboten:** Kleiner lesbarer Text, Marken-Logos, Fließtext auf Schildern, Zeitungen oder Tafeln.
- **Ausnahme:** Maximal 1–2 riesige, explizit buchstabierte Einzelwörter im gesamten Panorama (z. B. `"START"` in großen Blockbuchstaben auf einem Bogen).

### 3. Single-Instance-Sperre (keine doppelten Helden/Objekte!)
Jeder Kachel- und Patch-Prompt muss **explizit auflisten**, welche Unikat-Helden/Suchziele in diesem Ausschnitt **genau einmal** vorkommen — und alle anderen ausdrücklich verbieten:
- `UNIQUE HERO LOCK: Only include [exakte erlaubte Figuren]. DO NOT add a second Herr Niemand, a second yellow thermos flask, a second golden lootbox, a second cyan cloud drone, a second turtle king, or a second gorilla driver.`

### 4. Gesichter- & Hände-Mindestmaßstab (kein Schmelz-Matsch!)
- In `5×5`-Kacheln sind entfernte Köpfe oft nur `18–25 px` groß → Gesichter verschwimmen.
- Daher:
  - Im `base.png` keine übermäßig winzigen Massen-Nahaufnahmen wichtiger Suchziele anlegen.
  - Nach dem `5×5`-Stitch **verpflichtend** einen **HD-Charakter-/Gesichter-Pass** über alle wichtigen Figuren-Cluster per `patch-blend.mjs extract` (2×-Upscale-Crop) fahren.
  - Immer explizit fordern: `crisp expressive eyes with distinct glossy pupils and catchlights, clean eyebrows, smooth symmetrical mouths, clear 4-or-5-finger cartoon hands gripping props cleanly, zero melted or merged facial features`.

### 5. Naht- & Rand-Treue (keine Kachelnähte / abgeschnittenen Kanten!)
- In den äußeren **12 %** jeder Kachel und jedes Patches: **keine neuen Objekte, keine verschobenen Straßen-/Brücken-Linien, keine abgeschnittenen Karts/Körper**.
- Identische Kamerahöhe, Perspektive und Lichtrichtung von oben links beibehalten.
- Beim `patch-blend.mjs blend` großzügigen `--feather` (`24–32 px`) nutzen und **vorher** in `compare` den Wert `edgeDiff` kontrollieren!

### 6. Global Style Anchor (`style-bible.json`)
- Jedes Buch führt eine `books/<bookId>/style-bible.json` mit verbindlicher Render-Optik, Lichtquelle, Materialität, Farbpalette, verbotenen Begriffen und Unikat-Helden.
- Alle `base.png`, `5×5`-Kacheln und `patch-blend`-Prompts kopieren denselben Style-Anchor-Block wortgleich hinein.

---

## Copy-Paste Prompt-Vorlagen

### Vorlage A — Schritt 1: `base.png` Layout (`16:9` Gesamtkomposition)
```text
Create a richly detailed, hilarious panoramic hidden-object illustration (16:9 aspect ratio) in a vibrant theatrical 3D CGI animated movie rendering style.

STYLE ANCHOR:
<styleAnchor aus style-bible.json einfügen>

WORLD & CAMERA:
Elevated isometric-bird's-eye diorama view with clear winding lanes, layered terraces, crisp silhouettes, and generous breathing room between crowds so every character reads clearly. Warm afternoon sunlight from upper-left with consistent soft contact shadows.

ZONES (left-to-right, bottom-to-top):
- Foreground Left: ...
- Foreground Center: ...
- Foreground Right: ...
- Midground Left / Center / Right: ...
- Background: ...

UNIQUE SEARCH TARGETS (each appears EXACTLY ONCE — zero duplicates anywhere):
- ...

HARD CONSTRAINTS:
- NO random readable text, letters, gibberish signs, or logos — use icons, symbols, checker patterns, and bold numbers only (except explicit banner word: "<optional>").
- Every character has crisp readable proportions, distinct eyes, clean hands, and humorous pose.
- Zero melted crowds, zero floating disconnected limbs, zero merged karts.
```

### Vorlage B — Schritt 2: `5×5`-Kachel-Upscale (`1536×864` pro Kachel)
```text
Upscale and sharpen this exact illustration tile into crisp theatrical 3D CGI feature-film quality while preserving 100% of the layout, positions, colors, silhouettes, and camera angle from the input image.

STYLE ANCHOR:
<styleAnchor aus style-bible.json einfügen>

EDGE & SEAM LOCK (outer 12% border):
Keep EVERY road edge, railing, curb, wall, shadow, cloud, and partial character along all four borders in the EXACT same position, color, and luminance as the input image so this tile stitches seamlessly into its neighbors. DO NOT move, remove, resize, or invent objects touching any border.

UNIQUE HERO LOCK:
Keep only the exact characters already present in this crop. DO NOT duplicate any protagonist, thermos flask, golden chest, floating cloud drone, or main boss driver.

SHARPENING GOALS:
- Upgrade textures (fabric weave, painted metal, brushed brass, glossy enamel, cobblestone, grass blades, sparkling foam).
- Sharpen all visible eyes, pupils, eyebrows, mouths, and hands cleanly.
- NO text or gibberish lettering on signs, flags, stalls, or vehicles — replace any blurry marks with clean icons or solid color blocks.
- Keep warm upper-left sunlight and matching saturation across the entire tile.
```

### Vorlage C — Schritt 3: HD-Charakter-/Gesichter-Patch (`patch-blend.mjs`, `2×`-Crop mit 15–25 % Kontext-Rand)
```text
Enhance and re-render this zoomed-in region of an existing theatrical 3D CGI animated illustration to razor-sharp feature-film quality. Preserve the exact composition, background colors, ground lines, character placements, and poses from the input crop.

STYLE ANCHOR:
<styleAnchor aus style-bible.json einfügen>

FOCUS SUBJECTS IN THIS CROP:
<exakte parodie-sichere Beschreibung der Figuren, Kleidung, Ausdrücke und Requisiten — KEINE IP-Marken oder Trigger-Wörter!>

FACE, HAND & MATERIAL QUALITY:
- Crisp expressive eyes with distinct glossy pupils and warm catchlights.
- Clean symmetrical brows, noses, teeth/smiles, and expressive silhouettes.
- Distinct fingers gripping steering wheels, tools, mugs, or props cleanly.
- Tactile movie-grade materials: soft terrycloth, matte rubber, glossy molded plastic, brushed metal, subtle subsurface skin shading.

STRICT NEGATIVE LOCK:
- Keep the outer 15% border IDENTICAL in geometry, color, brightness, and road/grass lines so it blends invisibly back into the master panorama.
- DO NOT add any extra characters, mini-clones, second thermos flasks, second treasure chests, or extra vehicles.
- NO text, letters, gibberish words, or watermarks — icons/symbols/numbers only.
```

---

## Verbindliche Abnahme-Gates (Pipeline 2.0)

1. **Vor jedem `patch-blend blend` (Pflicht-Gate!):**
   ```powershell
   node src/scripts/patch-blend.mjs compare <scene.png> <editedPatch.png> <meta.json> <outCompare.png> --feather 28
   ```
   - `outCompare.png` **visuell** prüfen (`VORHER | NACHHER | DIFF-HEATMAP`):
     - Keine neuen/doppelten Figuren?
     - Keine Text-Halluzinationen?
     - Gesichter & Hände deutlich schärfer?
     - `edgeDiff` niedrig (kein harter Rand-Sprung)?
2. **Nach allen Patches — frisch slicen & streng prüfen:**
   ```powershell
   node src/scripts/slice-viewer-tiles.mjs --book <bookId> --scene <sceneId>
   node src/scripts/verify-crops.mjs --book <bookId> --scene <sceneId> --out scratch/verify-<sceneId>
   node src/scripts/qa-audit.mjs --book <bookId> --scene <sceneId> --out scratch/qa-<sceneId> --strict
   ```
   - **Pflicht-Dateien visuell prüfen:** `quality-heatmap.png` (`SOFT=0`, keine unerklärten `DRIFT`-Kacheln), `targets-sheet.png` (jeder Rahmen sitzt exakt auf dem Ziel), `seams-top.png` (keine auffälligen Naht-Sprünge).
   - Erst bei bestandenem `--strict`-Audit geht die Szene in den Build!

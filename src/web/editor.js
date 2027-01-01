import { SceneViewer } from './viewer.js';
import { escapeHtml, sanitizeHexColor } from './utils/html.js';

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function slugify(str) {
  return String(str || 'neu')
    .toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40) || 'item';
}

export class StudioEditor {
  constructor(callbacks) {
    this.callbacks = callbacks;
    this.bookId = null;
    this.config = null;
    this.activeTab = 'book';
    this.selectedSceneIdx = 0;
    this.selectedTargetId = null;
    this.addMode = false;

    this.tabContent = document.getElementById('editor-tab-content');
    this.statusEl = document.getElementById('editor-status');
    this.sceneLabelEl = document.getElementById('editor-scene-label');
    this.addModeBtn = document.getElementById('btn-editor-add-mode');

    this.viewer = new SceneViewer(document.getElementById('editor-viewer'), {
      editMode: true,
      onEditorClick: (nx, ny) => this._addTargetAt(nx, ny),
      onEditorSelect: (targetId) => {
        this.selectedTargetId = targetId;
        this.viewer.updateState({ selectedTargetId: targetId });
        if (this.activeTab === 'hotspots') this.renderTab();
      },
      onEditorDragEnd: (target) => {
        this._setStatus(`Ziel „${target.label}“ verschoben (${target.x.toFixed(3)}, ${target.y.toFixed(3)}) – speichern nicht vergessen.`);
        if (this.activeTab === 'hotspots') this.renderTab();
      }
    });

    this._bindChrome();
  }

  _bindChrome() {
    document.querySelectorAll('.editor-tabs .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeTab = btn.dataset.tab;
        document.querySelectorAll('.editor-tabs .tab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        this.renderTab();
      });
    });

    document.getElementById('btn-editor-save').addEventListener('click', () => this.saveConfig());
    document.getElementById('btn-editor-pdf').addEventListener('click', () => this.callbacks.onBuildPdf());
    document.getElementById('btn-editor-fit').addEventListener('click', () => this.viewer.fitToContainer());

    this.addModeBtn.addEventListener('click', () => {
      this.addMode = !this.addMode;
      this.addModeBtn.textContent = `＋ Neues Ziel setzen: ${this.addMode ? 'AN' : 'AUS'}`;
      this.addModeBtn.classList.toggle('active-tool', this.addMode);
      this.viewer.updateState({ addMode: this.addMode });
    });
  }

  _setStatus(msg) {
    this.statusEl.textContent = msg;
  }

  _assetUrl(rel) {
    return this.callbacks.assetUrl(rel);
  }

  _getColorForTarget(t) {
    if (t.markerColor) return sanitizeHexColor(t.markerColor, '#F97316');
    const ch = this.config.characters.find((c) => c.id === t.characterId);
    return sanitizeHexColor(ch?.markerColor, '#F97316');
  }

  load(bookId, config, initialSceneIdx = 0) {
    this.bookId = bookId;
    this.config = structuredClone(config);
    this.selectedSceneIdx = Math.min(initialSceneIdx, Math.max(0, this.config.scenes.length - 1));
    const scene = this.config.scenes[this.selectedSceneIdx];
    this.selectedTargetId = scene?.targets?.[0]?.id || null;
    this.renderTab();
    this.loadSceneCanvas();
  }

  async loadSceneCanvas() {
    const scene = this.config?.scenes?.[this.selectedSceneIdx];
    if (!scene) {
      this.sceneLabelEl.textContent = 'Keine Szene vorhanden';
      return;
    }
    this.sceneLabelEl.textContent = `Szene ${this.selectedSceneIdx + 1}: ${scene.title}`;
    const resolvedTiles = scene.tiles?.items?.length
      ? { ...scene.tiles, items: scene.tiles.items.map((p) => this._assetUrl(p)) }
      : null;
    try {
      await this.viewer.setScene(this._assetUrl(scene.thumb || scene.image), scene.targets || [], {
        getColor: (t) => this._getColorForTarget(t),
        tiles: resolvedTiles
      });
      this.viewer.updateState({
        selectedTargetId: this.selectedTargetId,
        addMode: this.addMode
      });
    } catch {
      this._setStatus('Bild konnte nicht geladen werden – bitte neues Szenenbild hochladen.');
    }
  }

  async _uploadImage(file, subdir) {
    const dataUrl = await fileToDataUrl(file);
    const res = await fetch(`/api/books/${encodeURIComponent(this.bookId)}/upload`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subdir, filename: file.name, dataUrl })
    });
    const json = await res.json();
    if (!res.ok || !json.ok) throw new Error(json.error || 'Upload fehlgeschlagen');
    return json.path;
  }

  async saveConfig() {
    try {
      this._setStatus('Speichere …');
      const res = await fetch(`/api/books/${encodeURIComponent(this.bookId)}/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.config)
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error || 'Speichern fehlgeschlagen');
      this._setStatus(`Gespeichert (${new Date().toLocaleTimeString('de-DE')})`);
      this.callbacks.onConfigSaved(structuredClone(this.config));
      this.callbacks.toast('Änderungen gespeichert!', 'success');
    } catch (err) {
      this._setStatus(`Fehler: ${err.message}`);
      this.callbacks.toast(err.message, 'error');
    }
  }

  _addTargetAt(nx, ny) {
    const scene = this.config.scenes[this.selectedSceneIdx];
    if (!scene) return;
    if (!Array.isArray(scene.targets)) scene.targets = [];
    const newId = `ziel-${Date.now().toString(36)}`;
    const firstChar = this.config.characters[0]?.id || '';
    const newTarget = {
      id: newId,
      characterId: firstChar,
      label: 'Neues Suchziel',
      hint: 'Schau hier noch einmal ganz genau hin!',
      x: Number(nx.toFixed(4)),
      y: Number(ny.toFixed(4)),
      radius: 0.045
    };
    scene.targets.push(newTarget);
    this.selectedTargetId = newId;
    this.addMode = false;
    this.addModeBtn.textContent = '＋ Neues Ziel setzen: AUS';
    this.addModeBtn.classList.remove('active-tool');
    this.viewer.updateState({ targets: scene.targets, selectedTargetId: newId, addMode: false });
    this._setStatus('Neues Ziel gesetzt – jetzt rechts anpassen & speichern.');
    this.activeTab = 'hotspots';
    document.querySelectorAll('.editor-tabs .tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === 'hotspots'));
    this.renderTab();
  }

  renderTab() {
    if (!this.config) return;
    if (this.activeTab === 'book') this._renderBookTab();
    else if (this.activeTab === 'characters') this._renderCharactersTab();
    else if (this.activeTab === 'scenes') this._renderScenesTab();
    else if (this.activeTab === 'hotspots') this._renderHotspotsTab();
  }

  _renderBookTab() {
    const m = this.config.meta = this.config.meta || {};
    const t = this.config.theme || { primaryColor: '#0F766E', accentColor: '#F97316', paperColor: '#FFFDF7' };
    this.tabContent.innerHTML = `
      <div class="form-card">
        <div class="field"><label>Buchtitel</label><input type="text" id="ed-title" value="${escapeHtml(m.title)}"></div>
        <div class="field"><label>Untertitel</label><input type="text" id="ed-subtitle" value="${escapeHtml(m.subtitle)}"></div>
        <div class="field"><label>Autor / Studio</label><input type="text" id="ed-author" value="${escapeHtml(m.author)}"></div>
        <div class="field"><label>Widmung</label><textarea id="ed-dedication">${escapeHtml(m.dedication)}</textarea></div>
        <div class="field"><label>Cover-Badge</label><input type="text" id="ed-badge" value="${escapeHtml(this.config.cover?.badgeText || '')}"></div>
      </div>

      <div class="form-card">
        <div class="field"><label>Cover-Bild austauschen</label>
          <div class="upload-row">
            <img class="upload-preview" src="${escapeHtml(this._assetUrl(this.config.cover?.image || ''))}" alt="Cover">
            <input type="file" id="ed-cover-file" accept="image/png,image/jpeg,image/webp">
          </div>
        </div>
      </div>

      <div class="form-card">
        <label style="font-size:11.5px;font-weight:800;color:var(--muted);text-transform:uppercase">Farbschema</label>
        <div class="color-row">
          <div class="field"><label>Hauptfarbe</label><input type="color" id="ed-c-primary" value="${escapeHtml(sanitizeHexColor(t.primaryColor, '#0F766E'))}"></div>
          <div class="field"><label>Akzent</label><input type="color" id="ed-c-accent" value="${escapeHtml(sanitizeHexColor(t.accentColor, '#F97316'))}"></div>
          <div class="field"><label>Papier</label><input type="color" id="ed-c-paper" value="${escapeHtml(sanitizeHexColor(t.paperColor, '#FFFDF7'))}"></div>
        </div>
      </div>

      <div class="form-card">
        <strong>Als Vorlage klonen</strong>
        <p style="margin:0;font-size:12px;color:var(--muted)">Erstelle eine Kopie dieses Buchs – ideal für personalisierte Geschenk-Ausgaben (z. B. „Wo ist Max?“).</p>
        <div class="field"><label>Neue Buch-ID</label><input type="text" id="ed-clone-id" placeholder="z.b. wo-ist-max"></div>
        <div class="field"><label>Neuer Titel</label><input type="text" id="ed-clone-title" placeholder="Wo ist Max?"></div>
        <button class="btn-secondary btn-sm" id="btn-clone-book">📋 Buch klonen</button>
      </div>
    `;

    this.tabContent.querySelector('#ed-title').addEventListener('input', (e) => { m.title = e.target.value; });
    this.tabContent.querySelector('#ed-subtitle').addEventListener('input', (e) => { m.subtitle = e.target.value; });
    this.tabContent.querySelector('#ed-author').addEventListener('input', (e) => { m.author = e.target.value; });
    this.tabContent.querySelector('#ed-dedication').addEventListener('input', (e) => { m.dedication = e.target.value; });
    this.tabContent.querySelector('#ed-badge').addEventListener('input', (e) => {
      if (!this.config.cover) this.config.cover = {};
      this.config.cover.badgeText = e.target.value;
    });
    this.tabContent.querySelector('#ed-c-primary').addEventListener('input', (e) => {
      this.config.theme = this.config.theme || {};
      this.config.theme.primaryColor = e.target.value;
    });
    this.tabContent.querySelector('#ed-c-accent').addEventListener('input', (e) => {
      this.config.theme = this.config.theme || {};
      this.config.theme.accentColor = e.target.value;
    });
    this.tabContent.querySelector('#ed-c-paper').addEventListener('input', (e) => {
      this.config.theme = this.config.theme || {};
      this.config.theme.paperColor = e.target.value;
    });

    this.tabContent.querySelector('#ed-cover-file').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const assetPath = await this._uploadImage(file, 'cover');
        if (!this.config.cover) this.config.cover = {};
        this.config.cover.image = assetPath;
        this._setStatus('Neues Cover hochgeladen – jetzt speichern.');
        this._renderBookTab();
      } catch (err) {
        this.callbacks.toast(err.message, 'error');
      }
    });

    this.tabContent.querySelector('#btn-clone-book').addEventListener('click', async () => {
      const newId = slugify(this.tabContent.querySelector('#ed-clone-id').value);
      const newTitle = this.tabContent.querySelector('#ed-clone-title').value.trim();
      if (!newId) return this.callbacks.toast('Bitte eine Buch-ID angeben.', 'error');
      try {
        const res = await fetch(`/api/books/${encodeURIComponent(this.bookId)}/duplicate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ newId, newTitle })
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || 'Klonen fehlgeschlagen');
        this.callbacks.toast(`Buch „${newTitle || newId}“ erstellt!`, 'success');
        this.callbacks.onBookCloned(json.id);
      } catch (err) {
        this.callbacks.toast(err.message, 'error');
      }
    });
  }

  _renderCharactersTab() {
    const cards = this.config.characters.map((ch, idx) => `
      <div class="form-card" data-char-idx="${idx}">
        <div class="form-card-head">
          <strong>${escapeHtml(ch.name)}</strong>
          ${this.config.characters.length > 1 ? `<button class="btn-danger btn-xs" data-del-char="${idx}">Löschen</button>` : ''}
        </div>
        <div class="upload-row">
          <img class="upload-preview" src="${escapeHtml(this._assetUrl(ch.avatar || ''))}" alt="${escapeHtml(ch.name)}">
          <div style="flex:1">
            <div class="field"><label>Avatar tauschen</label><input type="file" data-char-file="${idx}" accept="image/png,image/jpeg,image/webp"></div>
          </div>
        </div>
        <div class="field-row">
          <div class="field"><label>Name</label><input type="text" data-char-field="name" data-idx="${idx}" value="${escapeHtml(ch.name)}"></div>
          <div class="field"><label>Rolle</label><input type="text" data-char-field="shortLabel" data-idx="${idx}" value="${escapeHtml(ch.shortLabel || '')}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Farbe</label><input type="color" data-char-field="markerColor" data-idx="${idx}" value="${escapeHtml(sanitizeHexColor(ch.markerColor, '#F97316'))}"></div>
          <div class="field"><label>ID</label><input type="text" value="${escapeHtml(ch.id)}" disabled></div>
        </div>
        <div class="field"><label>Beschreibung</label><textarea data-char-field="description" data-idx="${idx}">${escapeHtml(ch.description || '')}</textarea></div>
      </div>
    `).join('');

    this.tabContent.innerHTML = `${cards}<button class="btn-secondary btn-sm w-full" id="btn-add-char">＋ Neue Figur hinzufügen</button>`;

    this.tabContent.querySelectorAll('[data-char-field]').forEach((el) => {
      el.addEventListener('input', () => {
        const idx = Number(el.dataset.idx);
        this.config.characters[idx][el.dataset.charField] = el.value;
        this.viewer.renderOverlays();
      });
    });

    this.tabContent.querySelectorAll('[data-char-file]').forEach((el) => {
      el.addEventListener('change', async (e) => {
        const idx = Number(el.dataset.charFile);
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const assetPath = await this._uploadImage(file, 'characters');
          this.config.characters[idx].avatar = assetPath;
          this._setStatus('Neues Avatar hochgeladen – jetzt speichern.');
          this._renderCharactersTab();
        } catch (err) {
          this.callbacks.toast(err.message, 'error');
        }
      });
    });

    this.tabContent.querySelectorAll('[data-del-char]').forEach((el) => {
      el.addEventListener('click', () => {
        const idx = Number(el.dataset.delChar);
        const removed = this.config.characters[idx];
        this.config.characters.splice(idx, 1);
        if (removed?.id) {
          for (const sc of this.config.scenes || []) {
            for (const t of sc.targets || []) {
              if (t.characterId === removed.id) {
                delete t.characterId;
              }
            }
          }
        }
        this.viewer.renderOverlays();
        this._renderCharactersTab();
      });
    });

    this.tabContent.querySelector('#btn-add-char').addEventListener('click', () => {
      this.config.characters.push({
        id: `figur-${Date.now().toString(36)}`,
        role: 'extra',
        name: 'Neue Figur',
        shortLabel: 'Bonus-Figur',
        description: 'Beschreibe, woran man sie erkennt.',
        avatar: this.config.characters[0]?.avatar || '',
        markerColor: '#8B5CF6'
      });
      this._renderCharactersTab();
    });
  }

  _renderScenesTab() {
    const selectorOpts = this.config.scenes.map((s, i) => `<option value="${i}" ${i === this.selectedSceneIdx ? 'selected' : ''}>${i + 1}. ${escapeHtml(s.title)}</option>`).join('');
    const scene = this.config.scenes[this.selectedSceneIdx];

    this.tabContent.innerHTML = `
      <div class="form-card">
        <div class="field"><label>Szene bearbeiten</label><select id="ed-scene-select">${selectorOpts}</select></div>
        <div class="nav-pair">
          <button class="btn-ghost btn-xs" id="btn-scene-up" ${this.selectedSceneIdx <= 0 ? 'disabled' : ''}>↑ Nach oben</button>
          <button class="btn-ghost btn-xs" id="btn-scene-down" ${this.selectedSceneIdx >= this.config.scenes.length - 1 ? 'disabled' : ''}>↓ Nach unten</button>
        </div>
      </div>

      ${scene ? `
      <div class="form-card">
        <div class="field"><label>Titel</label><input type="text" id="ed-s-title" value="${escapeHtml(scene.title)}"></div>
        <div class="field-row">
          <div class="field"><label>Themenwelt</label><input type="text" id="ed-s-world" value="${escapeHtml(scene.world || '')}"></div>
          <div class="field"><label>Stil</label><input type="text" id="ed-s-style" value="${escapeHtml(scene.style || '')}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>Schwierigkeit (1–5)</label><input type="number" id="ed-s-diff" min="1" max="5" step="0.5" value="${scene.difficulty || 1}"></div>
          <div class="field"><label>Label</label><input type="text" id="ed-s-difflabel" value="${escapeHtml(scene.difficultyLabel || '')}"></div>
        </div>
        <div class="field"><label>Kurzgeschichte</label><textarea id="ed-s-story">${escapeHtml(scene.story || '')}</textarea></div>
      </div>

      <div class="form-card">
        <div class="field"><label>Fertiges Suchbild (scene.png) ersetzen</label><input type="file" id="ed-s-img" accept="image/png,image/jpeg,image/webp"></div>
        <div class="field"><label>Basisbild ohne Figur (base.png) ersetzen</label><input type="file" id="ed-s-base" accept="image/png,image/jpeg,image/webp"></div>
        ${this.config.scenes.length > 1 ? `<button class="btn-danger btn-xs" id="btn-del-scene">Szene entfernen</button>` : ''}
      </div>
      ` : ''}

      <button class="btn-secondary btn-sm w-full" id="btn-add-scene">＋ Neue Szene anlegen</button>
    `;

    this.tabContent.querySelector('#ed-scene-select').addEventListener('change', (e) => {
      this.selectedSceneIdx = Number(e.target.value);
      this.selectedTargetId = this.config.scenes[this.selectedSceneIdx]?.targets?.[0]?.id || null;
      this.loadSceneCanvas();
      this._renderScenesTab();
    });

    this.tabContent.querySelector('#btn-scene-up').addEventListener('click', () => {
      if (this.selectedSceneIdx <= 0) return;
      const i = this.selectedSceneIdx;
      [this.config.scenes[i - 1], this.config.scenes[i]] = [this.config.scenes[i], this.config.scenes[i - 1]];
      this.config.scenes.forEach((s, idx) => { s.order = idx + 1; });
      this.selectedSceneIdx = i - 1;
      this._renderScenesTab();
    });

    this.tabContent.querySelector('#btn-scene-down').addEventListener('click', () => {
      if (this.selectedSceneIdx >= this.config.scenes.length - 1) return;
      const i = this.selectedSceneIdx;
      [this.config.scenes[i + 1], this.config.scenes[i]] = [this.config.scenes[i], this.config.scenes[i + 1]];
      this.config.scenes.forEach((s, idx) => { s.order = idx + 1; });
      this.selectedSceneIdx = i + 1;
      this._renderScenesTab();
    });

    if (scene) {
      this.tabContent.querySelector('#ed-s-title').addEventListener('input', (e) => {
        scene.title = e.target.value;
        this.sceneLabelEl.textContent = `Szene ${this.selectedSceneIdx + 1}: ${scene.title}`;
      });
      this.tabContent.querySelector('#ed-s-world').addEventListener('input', (e) => { scene.world = e.target.value; });
      this.tabContent.querySelector('#ed-s-style').addEventListener('input', (e) => { scene.style = e.target.value; });
      this.tabContent.querySelector('#ed-s-diff').addEventListener('input', (e) => { scene.difficulty = Number(e.target.value) || 1; });
      this.tabContent.querySelector('#ed-s-difflabel').addEventListener('input', (e) => { scene.difficultyLabel = e.target.value; });
      this.tabContent.querySelector('#ed-s-story').addEventListener('input', (e) => { scene.story = e.target.value; });

      this.tabContent.querySelector('#ed-s-img').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const assetPath = await this._uploadImage(file, `scenes/${scene.id}`);
          scene.image = assetPath;
          delete scene.tiles;
          delete scene.thumb;
          await this.loadSceneCanvas();
          this._setStatus('Neues Szenenbild hochgeladen – jetzt speichern.');
        } catch (err) {
          this.callbacks.toast(err.message, 'error');
        }
      });

      this.tabContent.querySelector('#ed-s-base').addEventListener('change', async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        try {
          const assetPath = await this._uploadImage(file, `scenes/${scene.id}`);
          scene.baseImage = assetPath;
          this._setStatus('Neues Basisbild hochgeladen – jetzt speichern.');
        } catch (err) {
          this.callbacks.toast(err.message, 'error');
        }
      });

      const delBtn = this.tabContent.querySelector('#btn-del-scene');
      if (delBtn) {
        delBtn.addEventListener('click', () => {
          this.config.scenes.splice(this.selectedSceneIdx, 1);
          this.config.scenes.forEach((s, idx) => { s.order = idx + 1; });
          this.selectedSceneIdx = Math.max(0, this.selectedSceneIdx - 1);
          this.selectedTargetId = this.config.scenes[this.selectedSceneIdx]?.targets?.[0]?.id || null;
          this.loadSceneCanvas();
          this._renderScenesTab();
        });
      }
    }

    this.tabContent.querySelector('#btn-add-scene').addEventListener('click', () => {
      const nextNum = this.config.scenes.length + 1;
      const newScene = {
        id: `${String(nextNum).padStart(2, '0')}-neue-szene`,
        order: nextNum,
        title: `Neue Szene ${nextNum}`,
        world: 'Eigene Welt',
        style: 'Eigener Stil',
        difficulty: 2,
        difficultyLabel: 'Mittel',
        story: 'Hier kannst du eine kleine Geschichte ergänzen.',
        image: this.config.scenes[0]?.image || this.config.cover?.image || '',
        targets: []
      };
      this.config.scenes.push(newScene);
      this.selectedSceneIdx = this.config.scenes.length - 1;
      this.selectedTargetId = null;
      this.loadSceneCanvas();
      this._renderScenesTab();
    });
  }

  _renderHotspotsTab() {
    const scene = this.config.scenes[this.selectedSceneIdx];
    if (!scene) {
      this.tabContent.innerHTML = '<p>Bitte zuerst eine Szene anlegen.</p>';
      return;
    }

    const clampR = (v) => Math.max(0.005, Math.min(0.25, v));
    const round4 = (v) => Number(v.toFixed(4));

    const targets = scene.targets || [];
    const selected = targets.find((t) => t.id === this.selectedTargetId) || targets[0] || null;
    if (selected) this.selectedTargetId = selected.id;

    const hasRx = selected && selected.rx !== undefined && selected.rx !== null && Number.isFinite(Number(selected.rx));
    const hasRy = selected && selected.ry !== undefined && selected.ry !== null && Number.isFinite(Number(selected.ry));
    const rawRadius = selected ? Number(selected.radius) : NaN;
    const safeR = selected
      ? clampR(
          Number.isFinite(rawRadius)
            ? rawRadius
            : hasRx && hasRy
              ? (Number(selected.rx) + Number(selected.ry)) / 2
              : Number(hasRx ? selected.rx : hasRy ? selected.ry : 0.045)
        )
      : 0.045;
    const safeRx = selected ? clampR(hasRx ? Number(selected.rx) : safeR) : 0.045;
    const safeRy = selected ? clampR(hasRy ? Number(selected.ry) : safeR) : 0.045;
    const safeRot = selected && Number.isFinite(Number(selected.rot))
      ? Math.max(-180, Math.min(180, Number(selected.rot)))
      : 0;

    const listHtml = targets.map((t, idx) => {
      const color = this._getColorForTarget(t);
      return `
        <div class="hotspot-list-item ${t.id === this.selectedTargetId ? 'selected' : ''}" data-select-target="${escapeHtml(t.id)}">
          <div style="display:flex;align-items:center;gap:8px">
            <span class="swatch" style="background:${escapeHtml(color)}"></span>
            <strong>${idx + 1}. ${escapeHtml(t.label)}</strong>
          </div>
          <span style="font-size:11px;color:var(--muted)">(${Number(t.x || 0).toFixed(2)}, ${Number(t.y || 0).toFixed(2)})</span>
        </div>
      `;
    }).join('');

    const charOpts = `<option value="">(Szenen-Extra ohne Figur)</option>` +
      this.config.characters.map((c) => `<option value="${escapeHtml(c.id)}" ${selected?.characterId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('');

    this.tabContent.innerHTML = `
      <p style="margin:0;font-size:12px;color:var(--muted)">Ziehe die Kreise direkt im Bild oder aktiviere oben <strong>„＋ Neues Ziel setzen“</strong>.</p>
      <div style="display:flex;flex-direction:column;gap:6px">${listHtml || '<p style="font-size:12.5px;color:var(--muted)">Noch keine Ziele gesetzt.</p>'}</div>

      ${selected ? `
      <div class="form-card">
        <div class="form-card-head">
          <strong>Ausgewähltes Ziel</strong>
          <button class="btn-danger btn-xs" id="btn-del-target">Löschen</button>
        </div>
        <div class="field"><label>Bezeichnung</label><input type="text" id="ed-t-label" value="${escapeHtml(selected.label)}"></div>
        <div class="field"><label>Zugeordnete Figur</label><select id="ed-t-char">${charOpts}</select></div>
        <div class="field"><label>Hinweis-Text (Tipp Stufe 1)</label><textarea id="ed-t-hint">${escapeHtml(selected.hint || '')}</textarea></div>
        <div class="field">
          <label>Treffer-Radius: <span id="ed-t-r-val">${safeR.toFixed(3)}</span></label>
          <input type="range" id="ed-t-radius" min="0.005" max="0.25" step="0.002" value="${safeR}">
        </div>
        <div class="field-row">
          <div class="field"><label>Ellipse rx</label><input type="number" id="ed-t-rx" min="0.005" max="0.25" step="0.002" value="${safeRx}"></div>
          <div class="field"><label>Ellipse ry</label><input type="number" id="ed-t-ry" min="0.005" max="0.25" step="0.002" value="${safeRy}"></div>
          <div class="field"><label>Rotation (°)</label><input type="number" id="ed-t-rot" min="-180" max="180" step="1" value="${safeRot}"></div>
        </div>
        <div class="field-row">
          <div class="field"><label>X (0–1)</label><input type="number" id="ed-t-x" min="0" max="1" step="0.002" value="${Number(selected.x || 0)}"></div>
          <div class="field"><label>Y (0–1)</label><input type="number" id="ed-t-y" min="0" max="1" step="0.002" value="${Number(selected.y || 0)}"></div>
        </div>
      </div>
      ` : ''}
    `;

    this.tabContent.querySelectorAll('[data-select-target]').forEach((el) => {
      el.addEventListener('click', () => {
        this.selectedTargetId = el.dataset.selectTarget;
        const t = targets.find((x) => x.id === this.selectedTargetId);
        this.viewer.updateState({ selectedTargetId: this.selectedTargetId });
        if (t) this.viewer.flyTo(t.x, t.y, 2.2);
        this._renderHotspotsTab();
      });
    });

    if (selected) {
      this.tabContent.querySelector('#ed-t-label').addEventListener('input', (e) => {
        selected.label = e.target.value;
      });
      this.tabContent.querySelector('#ed-t-char').addEventListener('change', (e) => {
        selected.characterId = e.target.value || undefined;
        this.viewer.renderOverlays();
      });
      this.tabContent.querySelector('#ed-t-hint').addEventListener('input', (e) => {
        selected.hint = e.target.value;
      });
      this.tabContent.querySelector('#ed-t-radius').addEventListener('input', (e) => {
        const nextR = clampR(Number(e.target.value) || safeR);
        const isEllipse = selected.rx !== undefined || selected.ry !== undefined;
        if (isEllipse) {
          const curRx = clampR(Number.isFinite(Number(selected.rx)) ? Number(selected.rx) : nextR);
          const curRy = clampR(Number.isFinite(Number(selected.ry)) ? Number(selected.ry) : nextR);
          const prevR = clampR(Number.isFinite(Number(selected.radius)) ? Number(selected.radius) : (curRx + curRy) / 2);
          const factor = prevR > 0 ? nextR / prevR : 1;
          selected.rx = round4(clampR(curRx * factor));
          selected.ry = round4(clampR(curRy * factor));
          const rxEl = this.tabContent.querySelector('#ed-t-rx');
          const ryEl = this.tabContent.querySelector('#ed-t-ry');
          if (rxEl) rxEl.value = String(selected.rx);
          if (ryEl) ryEl.value = String(selected.ry);
        }
        selected.radius = round4(nextR);
        this.tabContent.querySelector('#ed-t-r-val').textContent = selected.radius.toFixed(3);
        this.viewer.renderOverlays();
      });
      const syncEllipseAxis = (axis, rawVal) => {
        const val = round4(clampR(Number(rawVal) || safeR));
        const otherAxis = axis === 'rx' ? 'ry' : 'rx';
        if (!Number.isFinite(Number(selected[otherAxis]))) {
          selected[otherAxis] = round4(safeR);
        }
        selected[axis] = val;
        selected.radius = round4(clampR((Number(selected.rx) + Number(selected.ry)) / 2));
        const radEl = this.tabContent.querySelector('#ed-t-radius');
        const radValEl = this.tabContent.querySelector('#ed-t-r-val');
        if (radEl) radEl.value = String(selected.radius);
        if (radValEl) radValEl.textContent = selected.radius.toFixed(3);
        this.viewer.renderOverlays();
      };
      this.tabContent.querySelector('#ed-t-rx').addEventListener('input', (e) => syncEllipseAxis('rx', e.target.value));
      this.tabContent.querySelector('#ed-t-ry').addEventListener('input', (e) => syncEllipseAxis('ry', e.target.value));
      this.tabContent.querySelector('#ed-t-rot').addEventListener('input', (e) => {
        const raw = Number(e.target.value);
        const rotVal = Math.max(-180, Math.min(180, Number.isFinite(raw) ? raw : 0));
        if (rotVal === 0) delete selected.rot;
        else selected.rot = rotVal;
        this.viewer.renderOverlays();
      });
      this.tabContent.querySelector('#ed-t-x').addEventListener('input', (e) => {
        selected.x = Math.max(0, Math.min(1, Number(e.target.value) || 0));
        this.viewer.renderOverlays();
      });
      this.tabContent.querySelector('#ed-t-y').addEventListener('input', (e) => {
        selected.y = Math.max(0, Math.min(1, Number(e.target.value) || 0));
        this.viewer.renderOverlays();
      });
      this.tabContent.querySelector('#btn-del-target').addEventListener('click', () => {
        scene.targets = scene.targets.filter((t) => t.id !== selected.id);
        this.selectedTargetId = scene.targets[0]?.id || null;
        this.viewer.updateState({ targets: scene.targets, selectedTargetId: this.selectedTargetId });
        this._renderHotspotsTab();
      });
    }
  }
}

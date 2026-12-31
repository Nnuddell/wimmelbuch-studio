import * as THREE from 'three';

const DEFAULT_VITRINE_TIERS = [
  new THREE.Vector3(-1.52, 1.695, -0.255),
  new THREE.Vector3(-1.52, 1.275, -0.255),
  new THREE.Vector3(-1.52, 0.855, -0.255),
  new THREE.Vector3(-1.52, 0.435, -0.255)
];

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function makeAcrylicTex(item) {
  const cw = 180;
  const ch = 220;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, cw, ch);
  ctx.fillStyle = item.unlocked ? 'rgba(255, 248, 224, 0.14)' : 'rgba(24, 20, 18, 0.28)';
  roundRect(ctx, 4, 4, cw - 8, ch - 8, 16);
  ctx.fill();
  ctx.strokeStyle = item.unlocked ? 'rgba(236, 208, 142, 0.88)' : 'rgba(180, 162, 130, 0.35)';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = item.unlocked ? '700 84px sans-serif' : '800 76px Georgia, serif';
  ctx.fillStyle = item.unlocked ? '#fff9eb' : 'rgba(220, 206, 180, 0.56)';
  ctx.fillText(item.unlocked ? (item.emoji || '🏆') : (item.isBoss ? '🔒' : '?'), cw / 2, ch * 0.44);

  const label = item.unlocked ? String(item.title || '').slice(0, 16) : (item.isBoss ? '???' : 'Versteckt');
  ctx.font = '700 17px Georgia, serif';
  ctx.fillStyle = item.unlocked ? '#f4e3b8' : 'rgba(220, 206, 180, 0.48)';
  ctx.fillText(label, cw / 2, ch - 34);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

function makeEngravedPlaqueTex(text, unlocked) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 48;
  const ctx = c.getContext('2d');
  ctx.fillStyle = unlocked ? '#c99b42' : '#3a322b';
  ctx.fillRect(0, 0, 256, 48);
  ctx.strokeStyle = unlocked ? '#523813' : '#1b1612';
  ctx.lineWidth = 3;
  ctx.strokeRect(1.5, 1.5, 253, 45);
  ctx.fillStyle = unlocked ? '#241608' : '#b8aa95';
  ctx.font = '800 18px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(text || '').slice(0, 18), 128, 25);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeTrophyStand3D(item) {
  const g = new THREE.Group();
  g.name = `Trophy3D_${item.id}`;
  g.rotation.y = Math.PI; // Vitrine opens toward -Z in Three.js!

  const brassMat = new THREE.MeshStandardMaterial({
    color: item.unlocked ? 0xd8b05b : 0x4b4238,
    metalness: item.unlocked ? 0.78 : 0.35,
    roughness: item.unlocked ? 0.28 : 0.62
  });
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.028, 0.095), brassMat);
  base.position.set(0, 0.014, 0);
  g.add(base);

  const plaqueTex = makeEngravedPlaqueTex(item.unlocked ? item.title : (item.isBoss ? '???' : 'Slot ?'), item.unlocked);
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.095, 0.018),
    new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.42, metalness: 0.3 })
  );
  plaque.position.set(0, 0.014, 0.0485);
  g.add(plaque);

  const acTex = makeAcrylicTex(item);
  const stele = new THREE.Mesh(
    new THREE.BoxGeometry(0.096, 0.145, 0.008),
    new THREE.MeshStandardMaterial({
      map: acTex,
      transparent: true,
      opacity: item.unlocked ? 0.96 : 0.72,
      roughness: 0.12,
      metalness: 0.06,
      emissive: new THREE.Color(item.unlocked ? 0xd9a84a : 0x000000),
      emissiveIntensity: item.unlocked ? 0.16 : 0
    })
  );
  stele.position.set(0, 0.100, 0);
  g.add(stele);

  return g;
}

function makeBossSculpture3D(item) {
  const g = new THREE.Group();
  g.name = 'Trophy3D_BossSculpture';
  g.rotation.y = Math.PI; // Faces -Z (living room)!

  const obsidian = new THREE.MeshStandardMaterial({ color: 0x201812, roughness: 0.42, metalness: 0.35 });
  const gold = new THREE.MeshStandardMaterial({
    color: item.unlocked ? 0xf2c650 : 0x3b3530,
    metalness: item.unlocked ? 0.88 : 0.25,
    roughness: item.unlocked ? 0.22 : 0.72,
    emissive: new THREE.Color(item.unlocked ? 0x6b4b12 : 0x000000),
    emissiveIntensity: item.unlocked ? 0.22 : 0
  });

  const plinth1 = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.030, 0.125), obsidian);
  plinth1.position.set(0, 0.015, 0);
  const plinth2 = new THREE.Mesh(new THREE.BoxGeometry(0.125, 0.024, 0.095), gold);
  plinth2.position.set(0, 0.042, 0);
  g.add(plinth1, plinth2);

  if (item.unlocked) {
    // Stylized golden Mecha-Taube 4700 mini-sculpture!
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 12), gold);
    body.scale.set(0.95, 1.05, 1.28);
    body.position.set(0, 0.118, 0.0);
    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.050, 0.042), gold);
    chest.position.set(0, 0.112, 0.022);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 10), gold);
    head.position.set(0, 0.172, 0.026);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.008, 0.026, 8), gold);
    beak.rotation.x = Math.PI / 2;
    beak.position.set(0, 0.170, 0.055);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0xff2244, emissive: 0xff1133, emissiveIntensity: 1.5, roughness: 0.1 });
    const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 8, 8), eyeMat);
    eyeL.position.set(-0.012, 0.178, 0.046);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.012;
    const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.014, 0.056), gold);
    wingL.position.set(-0.068, 0.132, -0.005);
    wingL.rotation.z = 0.36;
    const wingR = wingL.clone();
    wingR.position.x = 0.068;
    wingR.rotation.z = -0.36;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.010, 0.060), gold);
    tail.position.set(0, 0.098, -0.064);
    tail.rotation.x = -0.25;
    g.add(body, chest, head, beak, eyeL, eyeR, wingL, wingR, tail);
  } else {
    // Sealed spoiler-free mystery pedestal
    const tex = makeAcrylicTex(item);
    const veil = new THREE.Mesh(
      new THREE.BoxGeometry(0.105, 0.140, 0.012),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.86, roughness: 0.4 })
    );
    veil.position.set(0, 0.125, 0);
    g.add(veil);
  }

  const pTex = makeEngravedPlaqueTex(item.unlocked ? 'MECHA-TAUBE 4700' : '🔒 ???', item.unlocked);
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.135, 0.022),
    new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.42 })
  );
  plaque.position.set(0, 0.015, 0.0635);
  g.add(plaque);
  return g;
}

function makeMuralPinCard(mural, width, height, muralImg) {
  const cw = 480;
  const ch = Math.max(110, Math.round((height / width) * cw));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f8f0e0';
  ctx.fillRect(0, 0, cw, ch);
  ctx.strokeStyle = mural.unlocked ? '#c99b42' : '#7b6852';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, cw - 6, ch - 6);

  ctx.fillStyle = '#2c1e12';
  ctx.font = '800 18px Georgia, serif';
  ctx.textAlign = 'left';
  ctx.fillText(mural.title, 16, 26);
  ctx.textAlign = 'right';
  ctx.fillText(`${mural.doneCount}/${mural.totalSlots}`, cw - 16, 26);

  const slots = Math.max(1, mural.totalSlots || 3);
  const stripX = 14;
  const stripY = 36;
  const stripW = cw - 28;
  const stripH = ch - 48;
  const segW = stripW / slots;
  for (let i = 0; i < slots; i += 1) {
    const seg = mural.segments?.[i];
    const st = seg?.state || 'locked';
    const x = stripX + i * segW;
    if (muralImg && muralImg.naturalWidth > 0) {
      const sw = muralImg.naturalWidth / slots;
      ctx.drawImage(muralImg, i * sw, 0, sw, muralImg.naturalHeight, x + 1, stripY, segW - 2, stripH);
      if (st === 'locked') {
        ctx.fillStyle = 'rgba(20, 15, 11, 0.72)';
        ctx.fillRect(x + 1, stripY, segW - 2, stripH);
      } else if (st === 'in-progress') {
        ctx.fillStyle = 'rgba(20, 15, 11, 0.34)';
        ctx.fillRect(x + 1, stripY, segW - 2, stripH);
      }
    } else {
      ctx.fillStyle = st === 'done' ? '#3d6349' : st === 'in-progress' ? '#8c6628' : '#3a322a';
      ctx.fillRect(x + 2, stripY, segW - 4, stripH);
    }
    ctx.strokeStyle = '#efe6d5';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, stripY, segW - 2, stripH);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group();
  const card = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, 0.004),
    [
      new THREE.MeshStandardMaterial({ color: 0xefe4cf, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xefe4cf, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xefe4cf, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xefe4cf, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72 }),
      new THREE.MeshStandardMaterial({ color: 0xefe4cf, roughness: 0.9 })
    ]
  );
  g.add(card);
  const tack = new THREE.Mesh(
    new THREE.SphereGeometry(0.007, 10, 8),
    new THREE.MeshStandardMaterial({ color: mural.unlocked ? 0xd5ab59 : 0xb8362a, metalness: 0.4, roughness: 0.35 })
  );
  tack.position.set(0, height * 0.43, 0.006);
  g.add(tack);
  return g;
}

function makeCertPinCard(cert, width, height) {
  const c = document.createElement('canvas');
  c.width = 240;
  c.height = Math.round((height / width) * 240);
  const ctx = c.getContext('2d');
  ctx.fillStyle = cert.unlocked ? (cert.isBoss ? '#fbf0d0' : '#faf3e4') : '#dfd4c1';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.strokeStyle = cert.unlocked ? (cert.isBoss ? '#b8821c' : '#8d6e3a') : '#8f806c';
  ctx.lineWidth = cert.unlocked ? 6 : 4;
  if (!cert.unlocked) ctx.setLineDash([10, 8]);
  ctx.strokeRect(8, 8, c.width - 16, c.height - 16);
  ctx.setLineDash([]);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 54px sans-serif';
  ctx.fillStyle = cert.unlocked ? '#2a1d11' : 'rgba(60, 48, 36, 0.45)';
  ctx.fillText(cert.emoji || '📜', c.width / 2, c.height * 0.34);

  ctx.font = '800 20px Georgia, serif';
  ctx.fillStyle = '#24180d';
  const titleLines = String(cert.title || '').slice(0, 26);
  ctx.fillText(titleLines.length > 15 ? `${titleLines.slice(0, 14)}…` : titleLines, c.width / 2, c.height * 0.62);

  ctx.font = '700 16px sans-serif';
  ctx.fillStyle = '#624f3a';
  ctx.fillText(String(cert.subtitle || '').slice(0, 20), c.width / 2, c.height * 0.78);

  if (cert.unlocked) {
    ctx.fillStyle = cert.isBoss ? '#991b1b' : '#3d6349';
    ctx.beginPath();
    ctx.arc(c.width - 42, c.height - 38, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff9ee';
    ctx.font = '900 18px sans-serif';
    ctx.fillText('✓', c.width - 42, c.height - 37);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const g = new THREE.Group();
  const card = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, 0.004),
    [
      new THREE.MeshStandardMaterial({ color: 0xe6dac4, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xe6dac4, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xe6dac4, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xe6dac4, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.72 }),
      new THREE.MeshStandardMaterial({ color: 0xe6dac4, roughness: 0.9 })
    ]
  );
  g.add(card);
  const tack = new THREE.Mesh(
    new THREE.SphereGeometry(0.0068, 10, 8),
    new THREE.MeshStandardMaterial({ color: cert.isBoss ? 0xd5ab59 : 0xb8362a, metalness: 0.35, roughness: 0.35 })
  );
  tack.position.set(0, height * 0.43, 0.006);
  g.add(tack);
  return g;
}

export function createCollectibles3D({
  scene,
  getAnchorPos,
  onSelectItem = () => {}
} = {}) {
  const root = new THREE.Group();
  root.name = 'Hub3D_DynamicCollectibles';
  scene.add(root);

  const pickables = []; // { mesh, item, group, baseY }
  const muralCache = new Map();
  let latestModel = null;
  let hoveredItemId = '';
  let selectedItemId = '';
  let disposed = false;

  function loadMural(url) {
    if (!url || muralCache.has(url)) return muralCache.get(url) instanceof Image ? muralCache.get(url) : null;
    muralCache.set(url, 'loading');
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (disposed) return;
      muralCache.set(url, img);
      if (latestModel) rebuild(latestModel);
    };
    img.onerror = () => muralCache.delete(url);
    img.src = url;
    return null;
  }

  function clearGroup(group) {
    const seenGeo = new Set();
    const seenMat = new Set();
    const seenTex = new Set();
    group.traverse((obj) => {
      if (obj.geometry && !seenGeo.has(obj.geometry)) {
        seenGeo.add(obj.geometry);
        obj.geometry.dispose?.();
      }
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      for (const m of mats) {
        if (seenMat.has(m)) continue;
        seenMat.add(m);
        for (const k of ['map', 'emissiveMap']) {
          if (m[k] && !seenTex.has(m[k])) {
            seenTex.add(m[k]);
            m[k].dispose?.();
          }
        }
        m.dispose?.();
      }
    });
    group.clear();
  }

  function registerPickable(group, item, baseY) {
    group.traverse((child) => {
      if (child.isMesh) {
        child.userData.collectibleId = item.id;
        pickables.push({ mesh: child, item, group, baseY });
      }
    });
  }

  function rebuild(model) {
    latestModel = model;
    clearGroup(root);
    pickables.length = 0;
    if (!model) return;

    // 1) 3D Glass Vitrine shelves (front faces -Z in Three.js)
    const tiersMap = new Map();
    for (const t of model.trophies || []) {
      const k = Math.max(0, Math.min(3, Number(t.tier) || 0));
      if (!tiersMap.has(k)) tiersMap.set(k, []);
      tiersMap.get(k).push(t);
    }

    for (const [tierIdx, items] of tiersMap.entries()) {
      const anchor = getAnchorPos?.(`Anchor_Vitrine_Tier${tierIdx}`) || DEFAULT_VITRINE_TIERS[tierIdx];
      const count = items.length;
      if (!count) continue;

      if (tierIdx === 0) {
        // Place book trophies cleanly flanked with boss sculpture on center-right honor spot
        const bossItem = items.find((x) => x.isBoss) || null;
        const others = items.filter((x) => !x.isBoss);
        const arranged = bossItem
          ? [...others.slice(0, 2), bossItem, ...others.slice(2)]
          : others;
        const span = Math.min(0.82, Math.max(0.24, (arranged.length - 1) * 0.205));
        arranged.forEach((item, idx) => {
          const obj = item.isBoss ? makeBossSculpture3D(item) : makeTrophyStand3D(item);
          const x = arranged.length === 1 ? anchor.x : (anchor.x + span / 2 - (idx / (arranged.length - 1)) * span);
          obj.position.set(x, anchor.y, anchor.z);
          root.add(obj);
          registerPickable(obj, item, anchor.y);
        });
      } else {
        const cols = Math.min(count, 6);
        const rows = Math.ceil(count / cols);
        const spanX = Math.min(0.82, Math.max(0.18, (cols - 1) * 0.142));
        items.forEach((item, idx) => {
          const row = Math.floor(idx / cols);
          const col = idx % cols;
          const obj = makeTrophyStand3D(item);
          const rowCount = Math.min(cols, count - row * cols);
          const rowSpan = Math.min(spanX, Math.max(0, (rowCount - 1) * 0.142));
          const x = rowCount === 1 ? anchor.x : (anchor.x + rowSpan / 2 - (col / (rowCount - 1)) * rowSpan);
          const z = anchor.z + (rows > 1 ? (row === 0 ? 0.068 : -0.058) : 0.0);
          obj.position.set(x, anchor.y, z);
          root.add(obj);
          registerPickable(obj, item, anchor.y);
        });
      }
    }

    // 2) 3D Cork Pinboard cards (x = 2.808, faces -X into room; Pin_Wartemarke sits at z=-3.64, y=1.56!)
    const pinX = 2.808;
    const murals = model.pinboard?.murals || [];
    murals.forEach((m, idx) => {
      if (idx > 1) return;
      const img = loadMural(m.image);
      const card = makeMuralPinCard(m, 0.41, idx === 0 ? 0.142 : 0.122, img);
      card.rotation.order = 'YXZ';
      card.rotation.y = -Math.PI / 2;
      card.rotation.z = idx === 0 ? -0.024 : 0.02;
      card.position.set(pinX, idx === 0 ? 1.58 : 1.425, -4.045);
      root.add(card);
      registerPickable(card, m, card.position.y);
    });

    const certs = model.pinboard?.certificates || [];
    const bossCert = certs.find((c) => c.isBoss) || null;
    const bookCerts = certs.filter((c) => !c.isBoss);
    if (bossCert) {
      const bc = makeCertPinCard(bossCert, 0.165, 0.185);
      bc.rotation.order = 'YXZ';
      bc.rotation.y = -Math.PI / 2;
      bc.rotation.z = 0.032;
      bc.position.set(pinX, 1.34, -3.65);
      root.add(bc);
      registerPickable(bc, bossCert, bc.position.y);
    }

    bookCerts.slice(0, 4).forEach((c, idx) => {
      const cc = makeCertPinCard(c, 0.098, 0.124);
      cc.rotation.order = 'YXZ';
      cc.rotation.y = -Math.PI / 2;
      cc.rotation.z = (idx % 2 === 0 ? -1 : 1) * (0.025 + idx * 0.006);
      const zStart = -4.22;
      const zStep = bookCerts.length > 1 ? Math.min(0.115, 0.36 / (Math.min(bookCerts.length, 4) - 1)) : 0;
      cc.position.set(pinX, 1.268, zStart + idx * zStep);
      root.add(cc);
      registerPickable(cc, c, cc.position.y);
    });
  }

  function handlePointerMove(raycaster, activeStation) {
    const allowed = activeStation === 'vitrine' ? 'trophy' : activeStation === 'desk' ? 'pinboard' : '';
    if (!allowed) {
      hoveredItemId = '';
      return false;
    }
    const candidates = pickables.filter((p) => p.item.category === allowed).map((p) => p.mesh);
    const hits = raycaster.intersectObjects(candidates, false);
    hoveredItemId = hits.length > 0 ? hits[0].object.userData.collectibleId || '' : '';
    return Boolean(hoveredItemId);
  }

  function handlePointerTap(raycaster, activeStation) {
    const allowed = activeStation === 'vitrine' ? 'trophy' : activeStation === 'desk' ? 'pinboard' : '';
    if (!allowed) return false;
    const candidates = pickables.filter((p) => p.item.category === allowed).map((p) => p.mesh);
    const hits = raycaster.intersectObjects(candidates, false);
    if (!hits.length) {
      selectedItemId = '';
      return false;
    }
    const id = hits[0].object.userData.collectibleId;
    const hit = pickables.find((p) => p.item.id === id);
    if (!hit) return false;
    selectedItemId = id;
    onSelectItem(hit.item);
    return true;
  }

  function clearSelection() {
    selectedItemId = '';
    hoveredItemId = '';
  }

  function update(dt) {
    const seen = new Set();
    const k = 1 - Math.exp(-dt * 12);
    for (const p of pickables) {
      if (seen.has(p.group)) continue;
      seen.add(p.group);
      const isActive = p.item.id === selectedItemId || p.item.id === hoveredItemId;
      const lift = p.item.category === 'trophy' ? (isActive ? 0.016 : 0) : 0;
      p.group.position.y += (p.baseY + lift - p.group.position.y) * k;
      const targetScale = isActive ? 1.045 : 1.0;
      const s = p.group.scale.x + (targetScale - p.group.scale.x) * k;
      p.group.scale.setScalar(s);
    }
  }

  function dispose() {
    disposed = true;
    clearSelection();
    clearGroup(root);
    scene.remove(root);
    pickables.length = 0;
    muralCache.clear();
  }

  return {
    rebuild,
    handlePointerMove,
    handlePointerTap,
    clearSelection,
    update,
    dispose
  };
}

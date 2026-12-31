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

function makeAcrylicTex(item, maxAnisotropy = 4) {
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
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeEngravedPlaqueTex(text, unlocked, maxAnisotropy = 4) {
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
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function makeTrophyStand3D(item, maxAnisotropy = 4) {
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

  const plaqueTex = makeEngravedPlaqueTex(item.unlocked ? item.title : (item.isBoss ? '???' : 'Slot ?'), item.unlocked, maxAnisotropy);
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.095, 0.018),
    new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.42, metalness: 0.3 })
  );
  plaque.position.set(0, 0.014, 0.0485);
  g.add(plaque);

  const acTex = makeAcrylicTex(item, maxAnisotropy);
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

function makeBossSculpture3D(item, maxAnisotropy = 4) {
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
    const tex = makeAcrylicTex(item, maxAnisotropy);
    const veil = new THREE.Mesh(
      new THREE.BoxGeometry(0.105, 0.140, 0.012),
      new THREE.MeshStandardMaterial({ map: tex, transparent: true, opacity: 0.86, roughness: 0.4 })
    );
    veil.position.set(0, 0.125, 0);
    g.add(veil);
  }

  const pTex = makeEngravedPlaqueTex(item.unlocked ? 'MECHA-TAUBE 4700' : '🔒 ???', item.unlocked, maxAnisotropy);
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(0.135, 0.022),
    new THREE.MeshStandardMaterial({ map: pTex, roughness: 0.42 })
  );
  plaque.position.set(0, 0.015, 0.0635);
  g.add(plaque);
  return g;
}

function makeInvestigationStatusCard(status, width = 0.40, height = 0.36, maxAnisotropy = 4) {
  const cw = 1024;
  const ch = 920;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');

  // Warm slightly aged typewriter paper background
  const bg = ctx.createLinearGradient(0, 0, cw, ch);
  bg.addColorStop(0, '#fcf7ea');
  bg.addColorStop(0.5, '#f6eed9');
  bg.addColorStop(1, '#ede1c4');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, cw, ch);

  // Subtle ruled ledger lines
  ctx.strokeStyle = 'rgba(130, 108, 76, 0.16)';
  ctx.lineWidth = 2;
  for (let y = 190; y < ch - 70; y += 64) {
    ctx.beginPath();
    ctx.moveTo(56, y);
    ctx.lineTo(cw - 56, y);
    ctx.stroke();
  }

  // Crisp double border
  ctx.strokeStyle = '#5c462b';
  ctx.lineWidth = 6;
  ctx.strokeRect(20, 20, cw - 40, ch - 40);
  ctx.strokeStyle = 'rgba(92, 70, 43, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(32, 32, cw - 64, ch - 64);

  // Header (extra top margin so brass tack never touches eyebrow text)
  ctx.fillStyle = '#6f5534';
  ctx.font = '700 26px "Courier New", Courier, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.fillText('AMT FÜR UNERKLÄRLICHES · AKTE H. N.', cw / 2, 74);

  ctx.fillStyle = '#1f150c';
  ctx.font = '900 56px "Courier New", Courier, monospace';
  ctx.fillText('ERMITTLUNGSSTAND', cw / 2, 114);

  // Double horizontal rule
  ctx.fillStyle = '#2d1e10';
  ctx.fillRect(60, 178, cw - 120, 6);
  ctx.fillRect(60, 190, cw - 120, 2);

  // 3 big crisp metric rows
  const rows = [
    ['SUCHZIELE', `${status.foundTargets} / ${status.totalTargets}`],
    ['BÄNDE 100%', `${status.booksCompleted} / ${status.booksTotal}`],
    ['TROPHÄEN', `${status.trophiesCollected} / ${status.trophiesTotal}`]
  ];
  let rowY = 264;
  for (const [label, value] of rows) {
    ctx.fillStyle = '#4a3620';
    ctx.font = '700 44px "Courier New", Courier, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 68, rowY);

    ctx.fillStyle = '#1b1108';
    ctx.font = '900 54px Georgia, serif';
    ctx.textAlign = 'right';
    ctx.fillText(value, cw - 68, rowY);

    ctx.strokeStyle = 'rgba(74, 54, 32, 0.25)';
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(68, rowY + 48);
    ctx.lineTo(cw - 68, rowY + 48);
    ctx.stroke();
    ctx.setLineDash([]);
    rowY += 124;
  }

  // Big progress bar
  const barX = 68;
  const barY = 634;
  const barW = cw - 136;
  const barH = 52;
  ctx.fillStyle = 'rgba(92, 70, 43, 0.18)';
  roundRect(ctx, barX, barY, barW, barH, 26);
  ctx.fill();
  ctx.strokeStyle = '#4d371e';
  ctx.lineWidth = 4;
  ctx.stroke();

  const ratio = Math.max(0, Math.min(1, (status.pct || 0) / 100));
  if (ratio > 0) {
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, '#3d6349');
    grad.addColorStop(1, '#c99b42');
    ctx.fillStyle = grad;
    roundRect(ctx, barX + 4, barY + 4, Math.max(36, (barW - 8) * ratio), barH - 8, 22);
    ctx.fill();
  }
  ctx.fillStyle = ratio > 0.52 ? '#fffaf0' : '#24170c';
  ctx.font = '900 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${status.pct || 0} % AUFGEDECKT`, cw / 2, barY + barH / 2 + 1);

  // Small archive note bottom left
  ctx.fillStyle = '#5c462b';
  ctx.font = '700 28px "Courier New", Courier, monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`ARCHIV: ${status.archiveCollected}/${status.archiveTotal}`, 68, 792);

  // Rotated official stamp bottom right
  const stampColor = status.isAllComplete ? '#2d6a4f' : '#9e261c';
  const stampText = status.isAllComplete ? 'ERLEDIGT' : 'IN ARBEIT';
  ctx.save();
  ctx.translate(cw - 248, 792);
  ctx.rotate(-0.14);
  ctx.strokeStyle = stampColor;
  ctx.lineWidth = 10;
  roundRect(ctx, -172, -52, 344, 104, 14);
  ctx.stroke();
  ctx.strokeStyle = stampColor;
  ctx.lineWidth = 3;
  roundRect(ctx, -160, -40, 320, 80, 9);
  ctx.stroke();
  ctx.fillStyle = stampColor;
  ctx.font = '900 50px "Courier New", Courier, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(stampText, 0, 2);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxAnisotropy;

  const g = new THREE.Group();
  g.name = 'Pinboard_StatusCard';
  const paperEdge = new THREE.MeshStandardMaterial({ color: 0xe6dac0, roughness: 0.92 });
  const card = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, 0.005),
    [paperEdge, paperEdge, paperEdge, paperEdge, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.78 }), paperEdge]
  );
  g.add(card);

  // Brass top-center tack
  const topTack = new THREE.Mesh(
    new THREE.SphereGeometry(0.0085, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xd5ab59, metalness: 0.72, roughness: 0.28 })
  );
  topTack.position.set(0, height * 0.464, 0.007);
  g.add(topTack);

  // Red string-anchor pin top-right (faces Pin_Wartemarke on +X side of local card)
  const stringPin = new THREE.Mesh(
    new THREE.SphereGeometry(0.0078, 12, 10),
    new THREE.MeshStandardMaterial({ color: 0xb82d22, metalness: 0.25, roughness: 0.35 })
  );
  stringPin.position.set(0.16, 0.155, 0.007);
  g.add(stringPin);

  return g;
}

function makeBossDossierCard(cert, width = 0.30, height = 0.25, maxAnisotropy = 4) {
  const cw = 960;
  const ch = 800;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d');

  if (cert.unlocked) {
    // Prestigious gold-framed parchment EHREN-URKUNDE
    const bg = ctx.createLinearGradient(0, 0, cw, ch);
    bg.addColorStop(0, '#fff9e6');
    bg.addColorStop(0.5, '#f6e8be');
    bg.addColorStop(1, '#ead296');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    ctx.strokeStyle = '#9c6f1d';
    ctx.lineWidth = 18;
    ctx.strokeRect(20, 20, cw - 40, ch - 40);
    ctx.strokeStyle = '#4b3310';
    ctx.lineWidth = 4;
    ctx.strokeRect(42, 42, cw - 84, ch - 84);

    ctx.fillStyle = '#6f4c12';
    ctx.font = '800 32px "Courier New", Courier, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillText('AMTLICHE AUSZEICHNUNG · STAFFEL I', cw / 2, 74);

    ctx.fillStyle = '#241608';
    ctx.font = '900 72px Georgia, serif';
    ctx.fillText('EHREN-URKUNDE', cw / 2, 128);

    ctx.fillStyle = '#b8821c';
    ctx.fillRect(110, 226, cw - 220, 6);

    ctx.fillStyle = '#261708';
    ctx.font = '900 62px Georgia, serif';
    ctx.textBaseline = 'middle';
    ctx.fillText('MECHA-TAUBE 4700', cw / 2, 336);

    // Green BESIEGT ribbon
    ctx.fillStyle = '#2d6a4f';
    roundRect(ctx, 210, 408, cw - 420, 88, 18);
    ctx.fill();
    ctx.strokeStyle = '#f2d58f';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#fff9ee';
    ctx.font = '900 48px sans-serif';
    ctx.fillText('BESIEGT', cw / 2, 454);

    if (cert.bestText) {
      ctx.fillStyle = '#3a2610';
      ctx.font = '800 48px "Courier New", Courier, monospace';
      ctx.fillText(`Bestzeit ${cert.bestText}`, cw / 2, 578);
    }

    // Official red wax seal bottom right
    ctx.fillStyle = '#991b1b';
    ctx.beginPath();
    ctx.arc(cw - 150, 650, 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#f5d487';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.fillStyle = '#fff8eb';
    ctx.font = '900 68px sans-serif';
    ctx.fillText('✓', cw - 150, 654);

    ctx.fillStyle = '#5c3f18';
    ctx.font = '700 28px Georgia, serif';
    ctx.textAlign = 'left';
    ctx.fillText('Tippen für große Urkunde ›', 76, 654);
  } else {
    // Strictly spoiler-free kraft-paper VERTRAULICH dossier
    const bg = ctx.createLinearGradient(0, 0, cw, ch);
    bg.addColorStop(0, '#dfc79b');
    bg.addColorStop(0.5, '#d2b483');
    bg.addColorStop(1, '#c3a16e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, cw, ch);

    // Double dark archival border
    ctx.strokeStyle = '#3d2a18';
    ctx.lineWidth = 10;
    ctx.strokeRect(24, 24, cw - 48, ch - 48);
    ctx.strokeStyle = 'rgba(61, 42, 24, 0.55)';
    ctx.lineWidth = 4;
    ctx.setLineDash([16, 10]);
    ctx.strokeRect(46, 46, cw - 92, ch - 92);
    ctx.setLineDash([]);

    // Bold rotated crimson VERTRAULICH stamp
    ctx.save();
    ctx.translate(cw / 2, 186);
    ctx.rotate(-0.08);
    ctx.strokeStyle = '#911f1a';
    ctx.lineWidth = 14;
    roundRect(ctx, -310, -68, 620, 136, 16);
    ctx.stroke();
    ctx.strokeStyle = '#911f1a';
    ctx.lineWidth = 4;
    roundRect(ctx, -292, -52, 584, 104, 10);
    ctx.stroke();
    ctx.fillStyle = '#911f1a';
    ctx.font = '900 72px "Courier New", Courier, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('VERTRAULICH', 0, 4);
    ctx.restore();

    // Sealed lock badge
    ctx.fillStyle = '#2d1e12';
    ctx.beginPath();
    ctx.arc(cw / 2, 356, 56, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#d5ab59';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = '#f2cf7e';
    ctx.font = '700 58px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🔒', cw / 2, 358);

    ctx.fillStyle = '#22150a';
    ctx.font = '900 74px Georgia, serif';
    ctx.fillText('AKTE ???', cw / 2, 488);

    ctx.fillStyle = '#402c18';
    ctx.font = '800 38px "Courier New", Courier, monospace';
    ctx.fillText('Geheimes Finale · Staffel I', cw / 2, 578);

    ctx.fillStyle = 'rgba(64, 44, 24, 0.72)';
    ctx.fillRect(140, 636, cw - 280, 4);
    ctx.font = '700 28px Georgia, serif';
    ctx.fillText('Versiegelt bis zum Abschluss', cw / 2, 688);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = maxAnisotropy;

  const g = new THREE.Group();
  g.name = 'Pinboard_BossDossier';
  const kraftEdge = new THREE.MeshStandardMaterial({ color: cert.unlocked ? 0xd9c28a : 0xb39463, roughness: 0.9 });
  const card = new THREE.Mesh(
    new THREE.BoxGeometry(width, height, 0.005),
    [kraftEdge, kraftEdge, kraftEdge, kraftEdge, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.76 }), kraftEdge]
  );
  g.add(card);

  const tack = new THREE.Mesh(
    new THREE.SphereGeometry(0.0085, 12, 10),
    new THREE.MeshStandardMaterial({ color: cert.unlocked ? 0xd5ab59 : 0xb82d22, metalness: 0.4, roughness: 0.32 })
  );
  tack.position.set(0, height * 0.44, 0.007);
  g.add(tack);
  return g;
}

function makePinboardRedString() {
  const g = new THREE.Group();
  g.name = 'Pinboard_RedString';
  const mat = new THREE.MeshStandardMaterial({ color: 0x8f1d18, roughness: 0.78, metalness: 0.04 });

  // Two natural sagging crimson threads originating from Pin_Wartemarke tack (2.802, 1.608, -3.64)
  const paths = [
    [
      new THREE.Vector3(2.802, 1.608, -3.64),
      new THREE.Vector3(2.800, 1.514, -3.662),
      new THREE.Vector3(2.800, 1.445, -3.685)
    ],
    [
      new THREE.Vector3(2.802, 1.608, -3.64),
      new THREE.Vector3(2.799, 1.591, -3.78),
      new THREE.Vector3(2.800, 1.598, -3.92)
    ]
  ];

  for (const pts of paths) {
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 18, 0.0022, 8, false), mat);
    g.add(tube);
  }
  return g;
}

export function createCollectibles3D({
  scene,
  getAnchorPos,
  maxAnisotropy = 4,
  onSelectItem = () => {}
} = {}) {
  const root = new THREE.Group();
  root.name = 'Hub3D_DynamicCollectibles';
  scene.add(root);

  const pickables = []; // { mesh, item, group, baseY }
  let disposed = false;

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

  let hoveredItemId = '';
  let selectedItemId = '';

  function rebuild(model) {
    if (disposed) return;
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
          const obj = item.isBoss ? makeBossSculpture3D(item, maxAnisotropy) : makeTrophyStand3D(item, maxAnisotropy);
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
          const obj = makeTrophyStand3D(item, maxAnisotropy);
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

    // 2) Investigation Cork Pinboard (x = 2.807, faces -X into room; GLB Pin_Wartemarke sits at z=-3.64, y=1.56)
    const pinX = 2.807;
    if (model.pinboard?.statusCard) {
      const statusCard = makeInvestigationStatusCard(model.pinboard.statusCard, 0.40, 0.36, maxAnisotropy);
      statusCard.rotation.order = 'YXZ';
      statusCard.rotation.y = -Math.PI / 2;
      statusCard.rotation.z = -0.018;
      statusCard.position.set(pinX, 1.445, -4.08);
      root.add(statusCard);
      registerPickable(statusCard, model.pinboard.statusCard, statusCard.position.y);
    }

    const certs = model.pinboard?.certificates || [];
    const bossCert = certs.find((c) => c.isBoss) || null;
    if (bossCert) {
      const bossCard = makeBossDossierCard(bossCert, 0.30, 0.25, maxAnisotropy);
      bossCard.rotation.order = 'YXZ';
      bossCard.rotation.y = -Math.PI / 2;
      bossCard.rotation.z = 0.024;
      bossCard.position.set(pinX, 1.335, -3.685);
      root.add(bossCard);
      registerPickable(bossCard, bossCert, bossCard.position.y);
    }

    if (model.pinboard?.statusCard || bossCert) {
      root.add(makePinboardRedString());
    }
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

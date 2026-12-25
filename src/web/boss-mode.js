import { escapeHtml } from './updates.js';
import { formatBossDuration } from './boss-logic.js';

let bossAudioCtx = null;

function getBossAudioCtx() {
  if (!bossAudioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) bossAudioCtx = new Ctx();
  }
  if (bossAudioCtx && bossAudioCtx.state === 'suspended') {
    bossAudioCtx.resume().catch(() => {});
  }
  return bossAudioCtx;
}

export function vibrateSafe(pattern) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Vibration optional
  }
}

export function playBossSfx(type, enabled = true) {
  if (!enabled) return;
  try {
    const ctx = getBossAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const tone = (freq0, freq1, start, dur, wave = 'triangle', vol = 0.14) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq0, start);
      if (freq1 !== freq0) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq1), start + dur);
      }
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(vol, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.02);
    };

    if (type === 'alarm') {
      tone(520, 440, now, 0.14, 'square', 0.05);
      tone(660, 560, now + 0.16, 0.14, 'square', 0.05);
    } else if (type === 'pop-boom') {
      tone(190, 520, now, 0.08, 'sine', 0.18);
      tone(150, 38, now + 0.07, 0.42, 'sawtooth', 0.22);
      tone(840, 220, now + 0.09, 0.35, 'triangle', 0.1);
    } else if (type === 'hit') {
      tone(280, 92, now, 0.14, 'sawtooth', 0.18);
      tone(760, 320, now, 0.09, 'square', 0.08);
    } else if (type === 'wipe') {
      tone(420, 980, now, 0.1, 'sine', 0.09);
    } else if (type === 'phase') {
      tone(220, 440, now, 0.16, 'triangle', 0.16);
      tone(330, 660, now + 0.12, 0.2, 'sawtooth', 0.14);
      tone(440, 880, now + 0.25, 0.28, 'triangle', 0.16);
    } else if (type === 'victory') {
      tone(523.25, 523.25, now, 0.14, 'triangle', 0.15);
      tone(659.25, 659.25, now + 0.12, 0.14, 'triangle', 0.15);
      tone(783.99, 783.99, now + 0.24, 0.16, 'triangle', 0.16);
      tone(1046.5, 1046.5, now + 0.38, 0.45, 'triangle', 0.18);
    }
  } catch {
    // WebAudio optional
  }
}

export function createPrototypeBossArenaDataUrl(bossScene) {
  const W = 2560;
  const H = 1440;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const ink = '#1e293b';
  const strokePoly = (fill, lw = 6) => {
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = ink;
    ctx.lineWidth = lw;
    ctx.lineJoin = 'round';
    ctx.stroke();
  };

  // 1) Outer violet rim (max 10%) -> bright gold-turquoise-cream Thermos funnel center (0% dark mud!)
  const bgGrad = ctx.createRadialGradient(W * 0.5, H * 0.48, H * 0.1, W * 0.5, H * 0.5, W * 0.6);
  bgGrad.addColorStop(0.0, '#fff7dc');
  bgGrad.addColorStop(0.32, '#fde68a');
  bgGrad.addColorStop(0.58, '#99f6e4');
  bgGrad.addColorStop(0.78, '#38bdf8');
  bgGrad.addColorStop(0.91, '#6d28d9');
  bgGrad.addColorStop(1.0, '#2e1065');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, W, H);

  // Subtle concentric dimensional rings (Thermos spiral lines)
  ctx.save();
  ctx.translate(W * 0.5, H * 0.49);
  for (let i = 1; i <= 9; i++) {
    ctx.beginPath();
    ctx.ellipse(0, 0, i * 135, i * 80, -0.06, 0, Math.PI * 2);
    ctx.strokeStyle = i % 2 === 0 ? 'rgba(255,255,255,0.45)' : 'rgba(15,23,42,0.12)';
    ctx.lineWidth = i % 2 === 0 ? 5 : 3;
    ctx.setLineDash(i % 3 === 0 ? [28, 18] : []);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // Thermos steel thread ring near outer border
  ctx.beginPath();
  ctx.ellipse(0, 0, W * 0.485, H * 0.47, 0, 0, Math.PI * 2);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 24;
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.restore();

  // Energy cables connecting epoch islands to central Mecha-Taube 4700
  const islands = [
    { x: 0.16, y: 0.28, color: '#fef3c7', rim: '#b45309', w: 185, h: 105 }, // Rom
    { x: 0.22, y: 0.48, color: '#fed7aa', rim: '#9a3412', w: 165, h: 95 },  // Wikinger
    { x: 0.27, y: 0.76, color: '#e9d5ff', rim: '#6b21a8', w: 185, h: 100 }, // Zauber
    { x: 0.38, y: 0.72, color: '#fde68a', rim: '#92400e', w: 150, h: 85 },  // Steampunk
    { x: 0.54, y: 0.80, color: '#e0f2fe', rim: '#0369a1', w: 195, h: 95 },  // Mond
    { x: 0.78, y: 0.30, color: '#dcfce7', rim: '#166534', w: 185, h: 105 }, // Dino
    { x: 0.82, y: 0.52, color: '#cffafe', rim: '#0e7490', w: 175, h: 95 },  // Cyberpunk
    { x: 0.84, y: 0.68, color: '#fce7f3', rim: '#be123c', w: 165, h: 90 }   // 80er/Cyber Cable
  ];
  for (const isl of islands) {
    ctx.beginPath();
    ctx.moveTo(isl.x * W, isl.y * H);
    ctx.quadraticCurveTo(W * 0.5, (isl.y * H + H * 0.48) * 0.5 + 40, W * 0.5, H * 0.49);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 14;
    ctx.stroke();
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.setLineDash([18, 14]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 2) Draw 8 floating Epoch Islands
  for (const isl of islands) {
    const ix = isl.x * W;
    const iy = isl.y * H;
    ctx.save();
    ctx.translate(ix, iy);
    // Floating rock underside
    ctx.beginPath();
    ctx.moveTo(-isl.w, 8);
    ctx.lineTo(isl.w, 8);
    ctx.lineTo(isl.w * 0.55, isl.h);
    ctx.lineTo(0, isl.h * 1.18);
    ctx.lineTo(-isl.w * 0.6, isl.h * 0.95);
    ctx.closePath();
    strokePoly('#64748b', 6);
    // Bright top slab
    ctx.beginPath();
    ctx.ellipse(0, 8, isl.w, isl.h * 0.52, 0, 0, Math.PI * 2);
    strokePoly(isl.color, 6);
    ctx.beginPath();
    ctx.ellipse(0, 8, isl.w * 0.82, isl.h * 0.36, 0, 0, Math.PI * 2);
    ctx.strokeStyle = isl.rim;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.restore();
  }

  // 3) Central Schrott-Frankenstein MECHA-TAUBE 4700
  ctx.save();
  ctx.translate(W * 0.5, H * 0.48);

  // Left shredder wing (80er neon + steel blades)
  ctx.beginPath();
  ctx.moveTo(-120, -80);
  ctx.lineTo(-560, -240);
  ctx.lineTo(-640, -70);
  ctx.lineTo(-500, 10);
  ctx.lineTo(-560, 110);
  ctx.lineTo(-140, 70);
  ctx.closePath();
  strokePoly('#64748b', 8);
  // 80s neon stripes on wing
  ctx.strokeStyle = '#ec4899';
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(-220, -60);
  ctx.lineTo(-510, -145);
  ctx.stroke();
  ctx.strokeStyle = '#06b6d4';
  ctx.beginPath();
  ctx.moveTo(-200, -10);
  ctx.lineTo(-470, -75);
  ctx.stroke();

  // Right shredder wing + cooling turbine
  ctx.beginPath();
  ctx.moveTo(120, -80);
  ctx.lineTo(560, -240);
  ctx.lineTo(640, -70);
  ctx.lineTo(500, 10);
  ctx.lineTo(560, 110);
  ctx.lineTo(140, 70);
  ctx.closePath();
  strokePoly('#475569', 8);
  // Cooling turbine ring + red jammed towel
  ctx.beginPath();
  ctx.arc(440, -45, 72, 0, Math.PI * 2);
  strokePoly('#e2e8f0', 7);
  ctx.beginPath();
  ctx.arc(440, -45, 44, 0, Math.PI * 2);
  strokePoly('#0f172a', 5);
  ctx.beginPath();
  ctx.moveTo(410, -82);
  ctx.quadraticCurveTo(495, -92, 520, -10);
  ctx.lineTo(485, 20);
  ctx.quadraticCurveTo(445, -30, 410, -45);
  ctx.closePath();
  strokePoly('#ef4444', 6);

  // Mechanical legs (Steampunk brass gears left, Vacuum toilet thruster right)
  ctx.beginPath();
  ctx.roundRect(-210, 175, 115, 200, 22);
  strokePoly('#b45309', 8);
  ctx.beginPath();
  ctx.arc(-215, 275, 58, 0, Math.PI * 2);
  strokePoly('#f59e0b', 7);
  ctx.beginPath();
  ctx.roundRect(95, 175, 115, 210, 22);
  strokePoly('#94a3b8', 8);

  // Vacuum toilet thruster jet below center
  ctx.beginPath();
  ctx.ellipse(95, 410, 90, 42, 0, 0, Math.PI * 2);
  strokePoly('#f8fafc', 7);
  ctx.beginPath();
  ctx.moveTo(45, 430);
  ctx.quadraticCurveTo(95, 560, 145, 430);
  strokePoly('#92400e', 5);

  // Armored Pigeon Torso (Colosseum chest shield)
  ctx.beginPath();
  ctx.ellipse(0, 20, 265, 225, 0, 0, Math.PI * 2);
  strokePoly('#94a3b8', 10);
  ctx.beginPath();
  ctx.ellipse(0, 40, 205, 165, 0, 0, Math.PI * 2);
  strokePoly('#fef3c7', 8);
  // Viking rivets along seam
  for (let a = 0; a < 10; a++) {
    const ang = (a / 10) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(Math.cos(ang) * 185, 40 + Math.sin(ang) * 145, 9, 0, Math.PI * 2);
    strokePoly('#475569', 3);
  }

  // Crumb Fusion Core (purple magic rune ring + golden glow)
  ctx.beginPath();
  ctx.arc(0, 20, 88, 0, Math.PI * 2);
  strokePoly('#581c87', 8);
  const coreGrad = ctx.createRadialGradient(0, 20, 12, 0, 20, 74);
  coreGrad.addColorStop(0, '#fef08a');
  coreGrad.addColorStop(0.55, '#f97316');
  coreGrad.addColorStop(1, '#7e22ce');
  ctx.beginPath();
  ctx.arc(0, 20, 72, 0, Math.PI * 2);
  strokePoly(coreGrad, 6);

  // Red emergency triangle switch on core
  ctx.beginPath();
  ctx.moveTo(0, -8);
  ctx.lineTo(28, 36);
  ctx.lineTo(-28, 36);
  ctx.closePath();
  strokePoly('#ef4444', 5);

  // Viking horns on shoulders
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dir * 185, -135);
    ctx.quadraticCurveTo(dir * 290, -255, dir * 245, -340);
    ctx.quadraticCurveTo(dir * 225, -230, dir * 135, -165);
    ctx.closePath();
    strokePoly('#fef9c3', 7);
  }

  // Mecha head + glass moon dome cockpit with grinning Taube 47 inside
  ctx.beginPath();
  ctx.arc(0, -270, 155, 0, Math.PI * 2);
  strokePoly('#64748b', 9);
  ctx.beginPath();
  ctx.arc(0, -345, 118, Math.PI, Math.PI * 2);
  ctx.closePath();
  strokePoly('rgba(186,230,253,0.72)', 7);
  // Plump Taube 47 inside cockpit
  ctx.beginPath();
  ctx.arc(0, -370, 56, 0, Math.PI * 2);
  strokePoly('#9ca3af', 6);
  ctx.beginPath();
  ctx.moveTo(25, -370);
  ctx.lineTo(58, -356);
  ctx.lineTo(25, -348);
  ctx.closePath();
  strokePoly('#f59e0b', 4);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-34, -390, 68, 22);
  // Cyberpunk laser sunglasses below dome
  ctx.beginPath();
  ctx.roundRect(-130, -280, 260, 68, 16);
  strokePoly('#0f172a', 7);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(-114, -262, 102, 32);
  ctx.fillStyle = '#f43f5e';
  ctx.fillRect(14, -262, 102, 32);
  // Crack in right lens
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(78, -262);
  ctx.lineTo(62, -244);
  ctx.lineTo(90, -230);
  ctx.stroke();

  // Giant laser beams pointing left & right (dramatic silhouette)
  ctx.save();
  ctx.globalAlpha = 0.25;
  ctx.fillStyle = '#ef4444';
  ctx.beginPath();
  ctx.moveTo(-114, -246);
  ctx.lineTo(-1050, -380);
  ctx.lineTo(-1050, -260);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // T-Rex claw arm reaching upper-right
  ctx.beginPath();
  ctx.moveTo(235, -145);
  ctx.lineTo(680, -260);
  ctx.lineTo(745, -210);
  ctx.lineTo(660, -185);
  ctx.lineTo(260, -75);
  ctx.closePath();
  strokePoly('#16a34a', 8);

  // Flying Herr Niemand silhouette with red bathrobe left of laser
  ctx.save();
  ctx.translate(-435, -170);
  ctx.rotate(-0.18);
  ctx.beginPath();
  ctx.roundRect(-36, -50, 72, 110, 22);
  strokePoly('#9f1239', 6);
  ctx.beginPath();
  ctx.arc(0, -76, 30, 0, Math.PI * 2);
  strokePoly('#fde68a', 6);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(-20, -86, 40, 14);
  // Giant red stamp
  ctx.beginPath();
  ctx.roundRect(30, -30, 62, 26, 8);
  strokePoly('#dc2626', 5);
  ctx.restore();

  // Floating steel Thermos lid top-right
  ctx.save();
  ctx.translate(358, -372);
  ctx.rotate(0.28);
  ctx.beginPath();
  ctx.roundRect(-50, -36, 100, 72, 16);
  strokePoly('#cbd5e1', 7);
  ctx.beginPath();
  ctx.ellipse(0, 32, 54, 16, 0, 0, Math.PI * 2);
  strokePoly('#64748b', 5);
  ctx.restore();

  ctx.restore(); // end center boss transform

  // 4) Draw crisp comic icon markers at every weakpoint coordinate (no text/digits!)
  const targets = Array.isArray(bossScene?.targets) ? bossScene.targets : [];
  for (const t of targets) {
    const cx = t.x * W;
    const cy = t.y * H;
    const r = t.radius * H * 0.72;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.88)';
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = t.markerColor || '#f97316';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.45, 0, Math.PI * 2);
    ctx.fillStyle = t.markerColor || '#f97316';
    ctx.fill();

    // Small crisp geometric hazard dot / bolt
    ctx.beginPath();
    ctx.arc(cx, cy, r * 0.18, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  try {
    const webp = canvas.toDataURL('image/webp', 0.86);
    if (webp.startsWith('data:image/webp')) return webp;
  } catch {
    // Fallback below
  }
  return canvas.toDataURL('image/png');
}

export function createBossDamageDrawer(bossScene, getDestroyedIds) {
  return (ctx, now, destSceneX, destSceneY, effScale, naturalW, naturalH, dpr) => {
    const destroyedIds = getDestroyedIds();
    if (!destroyedIds || destroyedIds.length === 0) return;
    const destroyedSet = new Set(destroyedIds);
    const targets = Array.isArray(bossScene?.targets) ? bossScene.targets : [];

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      if (!destroyedSet.has(t.id)) continue;
      const cx = t.x * naturalW * effScale + destSceneX;
      const cy = t.y * naturalH * effScale + destSceneY;
      const baseR = Math.max(20 * dpr, t.radius * naturalH * effScale);

      ctx.save();
      // Radiating cracks
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = Math.max(1.8 * dpr, baseR * 0.08);
      for (let c = 0; c < 6; c++) {
        const ang = (c / 6) * Math.PI * 2 + i * 0.4;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(ang) * baseR * 0.72, cy + Math.sin(ang) * baseR * 0.72);
        ctx.lineTo(cx + Math.cos(ang + 0.25) * baseR * 1.15, cy + Math.sin(ang + 0.25) * baseR * 1.15);
        ctx.stroke();
      }

      // Animated rising comic smoke puffs
      for (let p = 0; p < 3; p++) {
        const life = ((now * 0.001 + i * 0.37 + p * 0.33) % 1);
        const px = cx + Math.sin(life * 5 + p * 2) * baseR * 0.42;
        const py = cy - life * baseR * 1.55;
        const pr = baseR * (0.28 + life * 0.42);
        ctx.globalAlpha = Math.max(0, 0.72 * (1 - life));
        ctx.beginPath();
        ctx.arc(px, py, pr, 0, Math.PI * 2);
        ctx.fillStyle = p === 1 ? '#94a3b8' : '#cbd5e1';
        ctx.fill();
        ctx.strokeStyle = '#334155';
        ctx.lineWidth = Math.max(1 * dpr, 1.5 * dpr);
        ctx.stroke();
      }

      // Flickering cyan sparks
      ctx.globalAlpha = 0.92;
      const sparkPhase = Math.floor(now / 90 + i) % 3;
      ctx.strokeStyle = sparkPhase === 0 ? '#22d3ee' : '#facc15';
      ctx.lineWidth = Math.max(1.8 * dpr, baseR * 0.07);
      const sa = (sparkPhase * 1.9) + i;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(sa) * baseR * 0.65, cy + Math.sin(sa) * baseR * 0.65);
      ctx.lineTo(cx + Math.cos(sa + 0.5) * baseR * 0.98, cy + Math.sin(sa + 0.5) * baseR * 0.98);
      ctx.stroke();

      // Crisp angled red comic stamp
      ctx.translate(cx, cy);
      ctx.rotate(-0.18 + (i % 2 === 0 ? -0.06 : 0.08));
      const sw = baseR * 1.45;
      const sh = baseR * 0.48;
      ctx.fillStyle = 'rgba(220, 38, 38, 0.86)';
      ctx.strokeStyle = '#fef2f2';
      ctx.lineWidth = Math.max(1.5 * dpr, baseR * 0.06);
      ctx.beginPath();
      ctx.roundRect(-sw / 2, -sh / 2, sw, sh, Math.max(4 * dpr, sh * 0.22));
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = `900 ${Math.max(9 * dpr, Math.round(sh * 0.56))}px "Segoe UI", Arial, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(i % 2 === 0 ? 'KAPUTT!' : 'BÄM!', 0, 1 * dpr);
      ctx.restore();
    }
  };
}

export class BossCounterAttackLayer {
  constructor(layerEl, { soundEnabled = () => true, onWipe = null } = {}) {
    this.layerEl = layerEl;
    this.soundEnabled = soundEnabled;
    this.onWipe = onWipe;
    this.intervalId = 0;
    this.active = false;
  }

  start() {
    this.stop();
    if (!this.layerEl) return;
    this.active = true;
    this.layerEl.classList.remove('hidden');
    this.intervalId = window.setInterval(() => {
      if (this.active) this.spawnWave(3);
    }, 25000);
  }

  stop() {
    this.active = false;
    if (this.intervalId) {
      window.clearInterval(this.intervalId);
      this.intervalId = 0;
    }
    if (this.layerEl) {
      this.layerEl.innerHTML = '';
      this.layerEl.classList.add('hidden');
    }
  }

  spawnWave(count = 3) {
    if (!this.layerEl || !this.active) return;
    const total = Math.max(1, Math.min(4, count));
    for (let i = 0; i < total; i++) {
      const el = document.createElement('button');
      el.type = 'button';
      const isTicket = i % 2 === 1;
      el.className = `boss-splat ${isTicket ? 'is-ticket' : 'is-poop'}`;
      // Safe central band avoiding HUD top and zoom controls bottom-right
      const leftPct = 14 + Math.random() * 68;
      const topPct = 24 + Math.random() * 48;
      const rot = Math.round(-28 + Math.random() * 56);
      el.style.left = `${leftPct.toFixed(1)}%`;
      el.style.top = `${topPct.toFixed(1)}%`;
      el.style.transform = `translate(-50%, -50%) rotate(${rot}deg)`;
      el.setAttribute('aria-label', isTicket ? 'Wartemarke wegwischen' : 'Kleckse wegwischen');
      el.innerHTML = isTicket
        ? '<span class="splat-ticket-icon">∞</span><span class="splat-ticket-sub">WARTEN!</span>'
        : '<svg viewBox="0 0 80 80" aria-hidden="true"><path d="M40 8c14 0 18 14 26 20 10 8 10 24-2 31-9 5-16 14-27 13-11-1-17-9-26-16C2 49 4 31 15 24c8-5 11-16 25-16z" fill="#f8fafc" stroke="#475569" stroke-width="3"/><circle cx="28" cy="36" r="6" fill="#cbd5e1"/><circle cx="52" cy="48" r="8" fill="#e2e8f0"/></svg>';

      let removed = false;
      const removeSplat = (e) => {
        if (removed) return;
        removed = true;
        e.stopPropagation();
        playBossSfx('wipe', this.soundEnabled());
        vibrateSafe(18);
        const pop = document.createElement('span');
        pop.className = 'boss-wipe-pop';
        pop.textContent = 'WISCH!';
        pop.style.left = el.style.left;
        pop.style.top = el.style.top;
        this.layerEl.appendChild(pop);
        window.setTimeout(() => pop.remove(), 520);
        el.remove();
        if (typeof this.onWipe === 'function') this.onWipe();
      };

      el.addEventListener('pointerdown', removeSplat);
      el.addEventListener('pointerenter', (e) => {
        if (e.buttons > 0 || e.pointerType === 'touch') removeSplat(e);
      });

      this.layerEl.appendChild(el);
      window.setTimeout(() => {
        if (!removed) {
          el.classList.add('is-fading');
          window.setTimeout(() => el.remove(), 420);
        }
      }, 4000);
    }
  }
}

export function runBlackHoleIntro({ sourceCanvas = null, thermosImgUrl = '', soundEnabled = true, onStartBoss = null, onClose = null } = {}) {
  document.getElementById('boss-intro-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'boss-intro-overlay';
  overlay.className = 'boss-intro-overlay';
  overlay.innerHTML = `
    <canvas class="boss-intro-canvas" id="boss-intro-canvas"></canvas>
    <div class="boss-intro-stage" id="boss-intro-wait">
      <div class="boss-alarm-badge">! · NICHT ÖFFNEN!</div>
      <button type="button" class="boss-thermos-btn" id="boss-thermos-lid-btn" aria-label="Thermoskanne-Deckel antippen">
        ${thermosImgUrl ? `<img src="${escapeHtml(thermosImgUrl)}" alt="Geheime Thermoskanne">` : '<span class="boss-thermos-emoji">🟡</span>'}
        <span class="boss-lid-prompt">▲ AUF DEN DECKEL TIPPEN ▲</span>
      </button>
      <p class="boss-intro-warn-copy">Irgendetwas hämmert von innen gegen den Stahldeckel…</p>
      <button type="button" class="btn-ghost btn-xs boss-intro-skip" id="btn-boss-intro-close">Abbrechen</button>
    </div>
    <div class="boss-intro-reveal hidden" id="boss-intro-reveal">
      <span class="boss-reveal-eyebrow">⚡ PLOT-TWIST AUS DER THERMOSKANNE</span>
      <h1>MECHA-TAUBE 4700</h1>
      <p>Taube 47 hat aus Resten aller 8 Epochen den ultimativen Schrott-Koloss zusammengeschweißt. Knacke alle 15 Schwachstellen in 3 Phasen!</p>
      <div class="boss-reveal-actions">
        <button type="button" class="btn-primary btn-lg boss-launch-btn" id="btn-boss-launch-fight">⚔️ BOSSKAMPF STARTEN</button>
        <button type="button" class="btn-ghost btn-sm boss-intro-skip" id="btn-boss-reveal-close">Später</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const canvas = overlay.querySelector('#boss-intro-canvas');
  const ctx = canvas.getContext('2d');
  const waitStage = overlay.querySelector('#boss-intro-wait');
  const revealStage = overlay.querySelector('#boss-intro-reveal');
  const lidBtn = overlay.querySelector('#boss-thermos-lid-btn');

  let disposed = false;
  let rafId = 0;
  let alarmTimer = 0;

  const cleanup = () => {
    disposed = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (alarmTimer) clearInterval(alarmTimer);
    overlay.remove();
  };

  const resizeCanvas = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
    return dpr;
  };
  let dpr = resizeCanvas();
  window.addEventListener('resize', () => {
    if (!disposed) dpr = resizeCanvas();
  });

  // Rhythmic alarm pulse during WAIT stage
  vibrateSafe([40, 80, 40]);
  playBossSfx('alarm', soundEnabled);
  alarmTimer = window.setInterval(() => {
    if (!disposed && !waitStage.classList.contains('hidden')) {
      vibrateSafe([30, 70, 30]);
    }
  }, 2400);

  const captureSnapshot = () => {
    try {
      if (sourceCanvas && sourceCanvas.width > 0 && sourceCanvas.height > 0) {
        const snap = document.createElement('canvas');
        snap.width = 480;
        snap.height = 270;
        const sctx = snap.getContext('2d');
        sctx.drawImage(sourceCanvas, 0, 0, snap.width, snap.height);
        return snap;
      }
    } catch {
      // Fallback below
    }
    const snap = document.createElement('canvas');
    snap.width = 480;
    snap.height = 270;
    const sctx = snap.getContext('2d');
    const g = sctx.createLinearGradient(0, 0, 480, 270);
    g.addColorStop(0, '#0ea5e9');
    g.addColorStop(0.5, '#f59e0b');
    g.addColorStop(1, '#7c3aed');
    sctx.fillStyle = g;
    sctx.fillRect(0, 0, 480, 270);
    return snap;
  };

  const startVortex = () => {
    if (alarmTimer) {
      clearInterval(alarmTimer);
      alarmTimer = 0;
    }
    waitStage.classList.add('hidden');
    playBossSfx('pop-boom', soundEnabled);
    vibrateSafe([120, 40, 200]);

    const snapshot = captureSnapshot();
    const icons = ['🏛️', '🪓', '🏊', '🚂', '🧙', '🦖', '🌕', '🤖', '🩴', '☕', '🪶', '∞'];
    const particles = Array.from({ length: 36 }, (_, idx) => ({
      icon: icons[idx % icons.length],
      angle: (idx / 36) * Math.PI * 2,
      radius: 0.25 + (idx % 6) * 0.14,
      speed: 2.4 + (idx % 5) * 0.7,
      size: 20 + (idx % 4) * 8
    }));

    const tStart = performance.now();
    const TOTAL_MS = 4200;

    const frame = (now) => {
      if (disposed) return;
      const elapsed = now - tStart;
      const W = canvas.width;
      const H = canvas.height;
      const cx = W * 0.5;
      const cy = H * 0.5;
      const maxR = Math.hypot(W, H) * 0.55;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#0b0820';
      ctx.fillRect(0, 0, W, H);

      if (elapsed < 2400) {
        // Phase 1: Live snapshot spiral vortex suck-in
        const p = elapsed / 2400;
        const ease = p * p;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ease * Math.PI * 5.2);
        const s = Math.max(0.04, 1.05 - ease * 0.98);
        ctx.scale(s, s);
        ctx.globalAlpha = Math.max(0.08, 1 - ease * 0.85);
        ctx.drawImage(snapshot, -W * 0.5, -H * 0.5, W, H);
        ctx.restore();

        // Swirling epoch particles
        ctx.save();
        ctx.font = `bold ${Math.round(26 * dpr)}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const pt of particles) {
          const curR = Math.max(0, pt.radius * maxR * (1 - p * 0.92));
          const ang = pt.angle + p * pt.speed * Math.PI;
          ctx.globalAlpha = Math.max(0, 1 - p * 0.7);
          ctx.fillText(pt.icon, cx + Math.cos(ang) * curR, cy + Math.sin(ang) * curR);
        }
        ctx.restore();

        // Event horizon core
        const coreR = Math.max(12 * dpr, (22 + Math.sin(p * Math.PI) * 140) * dpr);
        const grad = ctx.createRadialGradient(cx, cy, coreR * 0.2, cx, cy, coreR * 2.1);
        grad.addColorStop(0, '#000000');
        grad.addColorStop(0.55, '#6d28d9');
        grad.addColorStop(0.8, '#22d3ee');
        grad.addColorStop(1, 'rgba(251,191,36,0)');
        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 2.1, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
      } else if (elapsed < 3500) {
        // Phase 2: Gold-violet-cyan accretion disk
        const p = (elapsed - 2400) / 1100;
        const grad = ctx.createRadialGradient(cx, cy, maxR * 0.05, cx, cy, maxR * (0.35 + p * 0.9));
        grad.addColorStop(0, '#fef08a');
        grad.addColorStop(0.32, '#f97316');
        grad.addColorStop(0.62, '#a855f7');
        grad.addColorStop(0.85, '#06b6d4');
        grad.addColorStop(1, '#0b0820');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(p * Math.PI * 3.5);
        for (let r = 0; r < 8; r++) {
          const ang = (r / 8) * Math.PI * 2;
          const dist = maxR * (0.15 + p * 0.35);
          ctx.beginPath();
          ctx.ellipse(Math.cos(ang) * dist, Math.sin(ang) * dist * 0.65, 34 * dpr, 20 * dpr, ang, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,253,247,0.82)';
          ctx.fill();
        }
        ctx.restore();
      } else {
        // Phase 3: Reveal burst flash
        const p = Math.min(1, (elapsed - 3500) / 700);
        const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, maxR);
        bg.addColorStop(0, '#fde68a');
        bg.addColorStop(0.45, '#581c87');
        bg.addColorStop(1, '#0f172a');
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);

        if (p < 0.45) {
          ctx.fillStyle = `rgba(255,255,255,${(1 - p / 0.45) * 0.9})`;
          ctx.fillRect(0, 0, W, H);
        }

        if (revealStage.classList.contains('hidden')) {
          revealStage.classList.remove('hidden');
          playBossSfx('phase', soundEnabled);
        }
      }

      if (elapsed < TOTAL_MS) {
        rafId = requestAnimationFrame(frame);
      }
    };

    rafId = requestAnimationFrame(frame);
  };

  lidBtn?.addEventListener('click', startVortex, { once: true });
  overlay.querySelector('#btn-boss-intro-close')?.addEventListener('click', () => {
    cleanup();
    if (typeof onClose === 'function') onClose();
  });
  overlay.querySelector('#btn-boss-reveal-close')?.addEventListener('click', () => {
    cleanup();
    if (typeof onClose === 'function') onClose();
  });
  overlay.querySelector('#btn-boss-launch-fight')?.addEventListener('click', () => {
    cleanup();
    if (typeof onStartBoss === 'function') onStartBoss();
  });
  return { close: cleanup };
}

export function showBossVictoryOverlay({
  elapsedMs = 0,
  bestMs = 0,
  isNewRecord = false,
  totalMainTargets = 106,
  soundEnabled = true,
  onReplayFight = null,
  onReplayIntro = null,
  onBackOverview = null
} = {}) {
  document.getElementById('boss-victory-modal')?.remove();
  playBossSfx('victory', soundEnabled);
  vibrateSafe([80, 60, 120, 60, 220]);

  const modal = document.createElement('div');
  modal.id = 'boss-victory-modal';
  modal.className = 'boss-victory-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.innerHTML = `
    <canvas class="boss-victory-confetti" id="boss-victory-confetti"></canvas>
    <div class="boss-certificate-card">
      <div class="cert-stamp">ENDLICH<br>GENEHMIGT</div>
      <span class="cert-eyebrow">Amt für Über-Bürokratie · Akte 4700</span>
      <h2>OFFIZIELLE BÜROKRATIE-ABSCHLUSS-URKUNDE</h2>
      <p class="cert-main-line">
        <strong>${escapeHtml(String(totalMainTargets))} / ${escapeHtml(String(totalMainTargets))} Suchziele</strong>
        + <strong>MECHA-TAUBE 4700 BEZWUNGEN</strong>
      </p>
      <p class="cert-sub">Der Deckel ist mit einem zufriedenen <em>PLOPP!</em> zurück auf der Thermoskanne.</p>
      <div class="cert-times">
        <div>
          <span>Kampfzeit</span>
          <strong>${escapeHtml(formatBossDuration(elapsedMs))}</strong>
        </div>
        <div>
          <span>Bestzeit ${isNewRecord ? '🏆 NEUER REKORD!' : ''}</span>
          <strong>${escapeHtml(formatBossDuration(bestMs))}</strong>
        </div>
      </div>
      <div class="cert-signature">
        <span class="cert-sig-script">Herr Niemand</span>
        <span class="cert-sig-line">Gez. mit Badelatschen &amp; Kaffee</span>
      </div>
      <div class="cert-actions">
        <button type="button" class="btn-primary btn-sm" id="btn-cert-replay">🔄 Nochmal kämpfen</button>
        <button type="button" class="btn-secondary btn-sm" id="btn-cert-intro">🌀 Intro nochmal abspielen</button>
        <button type="button" class="btn-ghost btn-sm" id="btn-cert-overview">← Zur Übersicht</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  // Brief celebratory feather/breadcrumb/confetti burst behind certificate
  const confCanvas = modal.querySelector('#boss-victory-confetti');
  const ctx = confCanvas.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  confCanvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
  confCanvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
  const pieces = Array.from({ length: 70 }, (_, i) => ({
    x: confCanvas.width * 0.5,
    y: confCanvas.height * 0.45,
    vx: (Math.random() - 0.5) * 18 * dpr,
    vy: (-12 - Math.random() * 14) * dpr,
    color: ['#f59e0b', '#e2e8f0', '#22d3ee', '#ef4444', '#a855f7'][i % 5],
    size: (6 + Math.random() * 8) * dpr,
    rot: Math.random() * Math.PI
  }));
  const start = performance.now();
  let raf = 0;
  const tick = (now) => {
    const dt = now - start;
    if (dt > 2400 || !modal.isConnected) {
      ctx.clearRect(0, 0, confCanvas.width, confCanvas.height);
      return;
    }
    ctx.clearRect(0, 0, confCanvas.width, confCanvas.height);
    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.35 * dpr;
      p.rot += 0.09;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - dt / 2400);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.65);
      ctx.restore();
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  const close = () => {
    if (raf) cancelAnimationFrame(raf);
    modal.remove();
  };
  modal.querySelector('#btn-cert-replay')?.addEventListener('click', () => {
    close();
    if (typeof onReplayFight === 'function') onReplayFight();
  });
  modal.querySelector('#btn-cert-intro')?.addEventListener('click', () => {
    close();
    if (typeof onReplayIntro === 'function') onReplayIntro();
  });
  modal.querySelector('#btn-cert-overview')?.addEventListener('click', () => {
    close();
    if (typeof onBackOverview === 'function') onBackOverview();
  });
  return { close };
}

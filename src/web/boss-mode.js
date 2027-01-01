import { escapeHtml } from './utils/html.js';
import { getSharedAudioCtx, unlockStoryAudio, vibrateFeedback } from './audio.js';
import { formatBossDuration } from './boss-logic.js';
import { createStoryVoicePlayer } from './story-intro.js';

let activeBossIntroCleanup = null;
let activeBossVictoryCleanup = null;

export function vibrateSafe(pattern, enabled = true) {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
    vibrateFeedback(pattern, { enabled });
  } catch {
    // Vibration optional
  }
}

export function playBossSfx(type, enabled = true) {
  if (!enabled) return;
  try {
    const ctx = unlockStoryAudio() || getSharedAudioCtx();
    if (!ctx || ctx.state !== 'running') return;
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
    } else if (type === 'crack') {
      tone(1420, 420, now, 0.055, 'triangle', 0.11);
      tone(2200, 760, now + 0.01, 0.04, 'square', 0.045);
    } else if (type === 'vortex-riser') {
      tone(62, 220, now, 2.8, 'sawtooth', 0.09);
      tone(110, 880, now + 0.3, 3.1, 'triangle', 0.08);
      tone(48, 36, now + 2.8, 0.9, 'sawtooth', 0.14);
      for (let i = 0; i < 6; i++) {
        const ts = now + 0.45 + i * 0.46;
        tone(680 + i * 160, 260 + i * 80, ts, 0.09, 'square', 0.032);
      }
    } else if (type === 'laser-charge') {
      tone(240, 1480, now, 0.95, 'sawtooth', 0.11);
      tone(180, 1120, now + 0.04, 0.92, 'triangle', 0.09);
      // Heavy sub-bass drop + twin laser zap
      tone(118, 32, now + 0.95, 0.72, 'sawtooth', 0.24);
      tone(92, 34, now + 0.95, 0.8, 'sine', 0.28);
      tone(1850, 240, now + 0.94, 0.28, 'square', 0.11);
    } else if (type === 'arena-dive') {
      tone(740, 95, now, 0.58, 'sawtooth', 0.16);
      tone(220, 660, now + 0.18, 0.46, 'triangle', 0.12);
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
        vibrateSafe(18, this.soundEnabled());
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

function preloadImageSafe(url) {
  return new Promise((resolve) => {
    if (!url) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

function generateGlassCrackPaths(count = 7) {
  const branches = [];
  for (let i = 0; i < count; i++) {
    const baseAngle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
    const pts = [{ x: 0, y: 0 }];
    let r = 0;
    let ang = baseAngle;
    const segs = 4 + (i % 3);
    for (let s = 0; s < segs; s++) {
      r += 0.11 + Math.random() * 0.14;
      ang += (Math.random() - 0.5) * 0.34;
      pts.push({ x: Math.cos(ang) * r, y: Math.sin(ang) * r });
    }
    branches.push(pts);
  }
  return branches;
}

export function runBlackHoleIntro({
  sourceCanvas = null,
  thermosImgUrl = '',
  worldThumbUrls = [],
  bossRevealImgUrl = '',
  bossArenaThumbUrl = '',
  revealEyes = { left: [0.453, 0.258], right: [0.547, 0.258] },
  storyIntro = null,
  resolveAsset = (u) => u,
  soundEnabled = true,
  onStartBoss = null,
  onClose = null
} = {}) {
  if (activeBossIntroCleanup) {
    activeBossIntroCleanup();
    activeBossIntroCleanup = null;
  }
  document.getElementById('boss-intro-overlay')?.remove();

  const reducedMotion = typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;
  const bossVoicePlayer = createStoryVoicePlayer({ resolveUrl: resolveAsset });
  const bossVoiceLines = Array.isArray(storyIntro?.lines) ? storyIntro.lines : [];
  let bossVoiceIdx = 0;
  let bossVoiceTimer = 0;

  const overlay = document.createElement('div');
  overlay.id = 'boss-intro-overlay';
  overlay.className = 'boss-intro-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Bosskampf-Intro: MECHA-TAUBE 4700');
  overlay.innerHTML = `
    <canvas class="boss-intro-canvas" id="boss-intro-canvas"></canvas>
    <button type="button" class="btn-ghost btn-xs boss-intro-skip-top hidden" id="btn-boss-cutscene-skip">Überspringen ⏭</button>
    <div class="boss-intro-stage" id="boss-intro-wait">
      <div class="boss-alarm-badge">⚠ GEFAHRENSTUFE 4700 · NICHT ÖFFNEN!</div>
      <button type="button" class="boss-thermos-btn" id="boss-thermos-lid-btn" aria-label="Thermoskanne-Deckel antippen">
        <span class="boss-steam-wisp is-1" aria-hidden="true"></span>
        <span class="boss-steam-wisp is-2" aria-hidden="true"></span>
        <span class="boss-steam-wisp is-3" aria-hidden="true"></span>
        ${thermosImgUrl ? `<img src="${escapeHtml(thermosImgUrl)}" alt="Geheime Thermoskanne">` : '<span class="boss-thermos-emoji">🟡</span>'}
        <span class="boss-lid-prompt">▲ DECKEL AUFSPERREN ▲</span>
      </button>
      <p class="boss-intro-warn-copy">Risse im Bildschirm… irgendetwas tobt hinter dem Stahldeckel!</p>
      <button type="button" class="btn-ghost btn-xs boss-intro-skip" id="btn-boss-intro-close">Abbrechen</button>
    </div>
    <div class="boss-intro-reveal hidden" id="boss-intro-reveal">
      <span class="boss-reveal-eyebrow">⚡ PLOT-TWIST AUS DER THERMOSKANNE</span>
      <div class="boss-reveal-art-wrap" id="boss-reveal-art-wrap">
        <canvas class="boss-reveal-fx-canvas" id="boss-reveal-fx-canvas"></canvas>
        ${bossRevealImgUrl ? `<img class="boss-reveal-art" id="boss-reveal-art" src="${escapeHtml(bossRevealImgUrl)}" alt="MECHA-TAUBE 4700">` : '<div class="boss-reveal-fallback">🤖</div>'}
        <div class="boss-stamp-overlay" id="boss-stamp-overlay" aria-hidden="true">
          <span>ANTRAG AUF ÜBERLEBEN:</span>
          <strong>ABGELEHNT!</strong>
        </div>
      </div>
      <h1>MECHA-TAUBE 4700</h1>
      <p>Taube 47 hat aus Resten aller 8 Epochen den ultimativen Schrott-Koloss zusammengeschweißt. Knacke alle 15 Schwachstellen in 3 Phasen!</p>
      <div class="boss-reveal-dialogue hidden" id="boss-reveal-dialogue" aria-live="polite">
        <img class="boss-reveal-speaker-img" id="boss-reveal-speaker-img" src="" alt="">
        <div class="boss-reveal-speaker-copy">
          <strong id="boss-reveal-speaker-name"></strong>
          <span id="boss-reveal-speaker-text"></span>
        </div>
      </div>
      <div class="boss-reveal-actions">
        <button type="button" class="btn-primary btn-lg boss-launch-btn" id="btn-boss-launch-fight">⚔️ BOSSKAMPF STARTEN</button>
        <button type="button" class="btn-ghost btn-sm boss-intro-skip" id="btn-boss-reveal-close">Später</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  const canvas = overlay.querySelector('#boss-intro-canvas');
  const ctx = canvas.getContext('2d');
  const fxCanvas = overlay.querySelector('#boss-reveal-fx-canvas');
  const fxCtx = fxCanvas ? fxCanvas.getContext('2d') : null;
  const artWrap = overlay.querySelector('#boss-reveal-art-wrap');
  const stampEl = overlay.querySelector('#boss-stamp-overlay');
  const waitStage = overlay.querySelector('#boss-intro-wait');
  const revealStage = overlay.querySelector('#boss-intro-reveal');
  const lidBtn = overlay.querySelector('#boss-thermos-lid-btn');
  const topSkipBtn = overlay.querySelector('#btn-boss-cutscene-skip');
  const launchBtn = overlay.querySelector('#btn-boss-launch-fight');

  let disposed = false;
  let act = 'wait'; // 'wait' | 'vortex' | 'reveal' | 'dive'
  let rafId = 0;
  let alarmTimer = 0;
  let crackTimer = 0;
  let revealStartMs = 0;
  let revealedCracks = 2;
  let laserTriggered = false;
  let stampSlammed = false;
  let stampBurned = false;
  const crackPaths = generateGlassCrackPaths(8);
  const preloadedWorlds = [];
  let arenaThumbImg = null;

  // Preload world thumbs & arena image silently during Act 1
  const uniqueThumbs = [...new Set((worldThumbUrls || []).filter(Boolean))].slice(0, 8);
  for (let i = 0; i < uniqueThumbs.length; i++) {
    preloadImageSafe(uniqueThumbs[i]).then((img) => {
      if (img && !disposed) preloadedWorlds[i] = img;
    });
  }
  if (bossArenaThumbUrl) {
    preloadImageSafe(bossArenaThumbUrl).then((img) => {
      if (img && !disposed) arenaThumbImg = img;
    });
  }

  const resizeCanvas = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(window.innerWidth * dpr));
    canvas.height = Math.max(1, Math.round(window.innerHeight * dpr));
    return dpr;
  };
  let dpr = resizeCanvas();
  const onResize = () => {
    if (!disposed) dpr = resizeCanvas();
  };
  window.addEventListener('resize', onResize);

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    if (activeBossIntroCleanup === cleanup) activeBossIntroCleanup = null;
    bossVoicePlayer.stop();
    if (bossVoiceTimer) {
      clearTimeout(bossVoiceTimer);
      bossVoiceTimer = 0;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (alarmTimer) {
      clearInterval(alarmTimer);
      alarmTimer = 0;
    }
    if (crackTimer) {
      clearInterval(crackTimer);
      crackTimer = 0;
    }
    window.removeEventListener('resize', onResize);
    document.removeEventListener('keydown', onKeyDown);
    overlay.remove();
  };
  activeBossIntroCleanup = cleanup;

  const playBossRevealDialogue = (idx = 0) => {
    if (disposed || !bossVoiceLines.length) return;
    const line = bossVoiceLines[idx];
    if (!line) return;
    bossVoiceIdx = idx;
    const box = overlay.querySelector('#boss-reveal-dialogue');
    const imgEl = overlay.querySelector('#boss-reveal-speaker-img');
    const nameEl = overlay.querySelector('#boss-reveal-speaker-name');
    const textEl = overlay.querySelector('#boss-reveal-speaker-text');
    if (box) box.classList.remove('hidden');
    if (imgEl && line.avatar) {
      imgEl.src = resolveAsset(line.avatar);
      imgEl.alt = line.speakerName || '';
    }
    if (nameEl) nameEl.textContent = line.speakerName || '';
    if (textEl) textEl.textContent = line.text || '';
    if (bossVoiceLines[idx + 1]?.audio) {
      bossVoicePlayer.preload(bossVoiceLines[idx + 1].audio, bossVoiceLines[idx + 1].audioHash || '');
    }
    const handle = bossVoicePlayer.playLine(line, { enabled: soundEnabled });
    handle.done.then((reason) => {
      if (disposed || reason !== 'ended') return;
      if (bossVoiceIdx + 1 < bossVoiceLines.length) {
        bossVoiceTimer = window.setTimeout(() => {
          playBossRevealDialogue(bossVoiceIdx + 1);
        }, 280);
      }
    });
  };

  const drawAct1Bg = (now) => {
    const W = canvas.width;
    const H = canvas.height;
    const cx = W * 0.5;
    const cy = H * 0.48;
    const maxR = Math.hypot(W, H) * 0.55;
    const pulse = 0.5 + 0.5 * Math.sin(now * 0.0085);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const bg = ctx.createRadialGradient(cx, cy, maxR * 0.05, cx, cy, maxR);
    bg.addColorStop(0, `rgba(124, 58, 237, ${0.42 + pulse * 0.16})`);
    bg.addColorStop(0.55, '#1e1038');
    bg.addColorStop(1, `rgba(153, 27, 27, ${0.58 + pulse * 0.25})`);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle warning beacon sweep
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(now * 0.0014);
    ctx.fillStyle = `rgba(239, 68, 68, ${0.09 + pulse * 0.08})`;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, maxR, -0.25, 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, maxR, Math.PI - 0.25, Math.PI + 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Growing procedural glass fracture cracks
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < Math.min(revealedCracks, crackPaths.length); i++) {
      const pts = crackPaths[i];
      ctx.beginPath();
      pts.forEach((p, idx) => {
        const px = p.x * maxR * 1.15;
        const py = p.y * maxR * 1.15;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.58)';
      ctx.lineWidth = Math.max(1.5, 2.5 * dpr);
      ctx.lineJoin = 'round';
      ctx.stroke();

      ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
      ctx.lineWidth = Math.max(0.8, 1.2 * dpr);
      ctx.stroke();
    }
    ctx.restore();
  };

  const act1Loop = (now) => {
    if (disposed || act !== 'wait') return;
    drawAct1Bg(now);
    rafId = requestAnimationFrame(act1Loop);
  };
  if (reducedMotion) {
    drawAct1Bg(performance.now());
  } else {
    rafId = requestAnimationFrame(act1Loop);
  }

  // Rhythmic alarm pulse & spreading cracks during Act 1
  vibrateSafe([40, 80, 40], soundEnabled);
  playBossSfx('alarm', soundEnabled);
  if (!reducedMotion) {
    alarmTimer = window.setInterval(() => {
      if (!disposed && act === 'wait') {
        vibrateSafe([30, 70, 30], soundEnabled);
      }
    }, 2400);
    crackTimer = window.setInterval(() => {
      if (!disposed && act === 'wait' && revealedCracks < crackPaths.length) {
        revealedCracks += 1;
        playBossSfx('crack', soundEnabled);
        vibrateSafe(18, soundEnabled);
      }
    }, 900);
  }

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

  const drawLightningBolt = (cx, cy, angle, length, color) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    const steps = 6;
    for (let s = 1; s <= steps; s++) {
      const dist = (s / steps) * length;
      const jitter = s === steps ? 0 : (Math.random() - 0.5) * 32 * dpr;
      ctx.lineTo(dist, jitter);
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 3 * dpr;
    ctx.shadowColor = color;
    ctx.shadowBlur = 14 * dpr;
    ctx.stroke();
    ctx.restore();
  };

  const startRevealFxLoop = () => {
    if (!fxCanvas || !fxCtx || !artWrap) return;
    if (reducedMotion) {
      if (stampEl) {
        stampSlammed = true;
        stampBurned = true;
        stampEl.classList.add('is-burned');
      }
      return;
    }
    const lx = Array.isArray(revealEyes?.left) ? revealEyes.left[0] : 0.45;
    const ly = Array.isArray(revealEyes?.left) ? revealEyes.left[1] : 0.36;
    const rx = Array.isArray(revealEyes?.right) ? revealEyes.right[0] : 0.55;
    const ry = Array.isArray(revealEyes?.right) ? revealEyes.right[1] : 0.36;

    const embers = [];
    const fxFrame = (now) => {
      if (disposed || act !== 'reveal') return;
      const rect = artWrap.getBoundingClientRect();
      const fw = Math.max(1, Math.round(rect.width * dpr));
      const fh = Math.max(1, Math.round(rect.height * dpr));
      if (fxCanvas.width !== fw || fxCanvas.height !== fh) {
        fxCanvas.width = fw;
        fxCanvas.height = fh;
      }

      const t = (now - revealStartMs) / 1000;
      fxCtx.clearRect(0, 0, fw, fh);

      // Sunglasses glint sweep (0.15s - 0.75s)
      if (t >= 0.12 && t <= 0.85) {
        const gp = (t - 0.12) / 0.73;
        const sx = fw * (0.2 + gp * 0.65);
        const sy = fh * ((ly + ry) * 0.5);
        const glint = fxCtx.createLinearGradient(sx - 28 * dpr, sy - 20 * dpr, sx + 28 * dpr, sy + 20 * dpr);
        glint.addColorStop(0, 'rgba(255,255,255,0)');
        glint.addColorStop(0.5, 'rgba(255,255,255,0.85)');
        glint.addColorStop(1, 'rgba(255,255,255,0)');
        fxCtx.fillStyle = glint;
        fxCtx.fillRect(0, Math.max(0, sy - 24 * dpr), fw, 48 * dpr);
      }

      // Red laser-eye charge & firing (0.55s+)
      if (t >= 0.55) {
        if (!laserTriggered) {
          laserTriggered = true;
          playBossSfx('laser-charge', soundEnabled);
          vibrateSafe([60, 30, 140], soundEnabled);
        }
        const charge = Math.min(1, (t - 0.55) / 0.95);
        const pulse = 0.85 + 0.25 * Math.sin(now * 0.032);
        const eyes = [[lx * fw, ly * fh], [rx * fw, ry * fh]];

        for (const [ex, ey] of eyes) {
          const glowR = (10 + charge * 26) * pulse * dpr;
          const g = fxCtx.createRadialGradient(ex, ey, 1, ex, ey, glowR);
          g.addColorStop(0, '#ffffff');
          g.addColorStop(0.28, '#ff4d4d');
          g.addColorStop(0.6, 'rgba(220,38,38,0.68)');
          g.addColorStop(1, 'rgba(220,38,38,0)');
          fxCtx.fillStyle = g;
          fxCtx.beginPath();
          fxCtx.arc(ex, ey, glowR, 0, Math.PI * 2);
          fxCtx.fill();

          // Lens flare streak
          fxCtx.strokeStyle = `rgba(254, 202, 202, ${0.45 + charge * 0.45})`;
          fxCtx.lineWidth = (1.5 + charge * 1.8) * dpr;
          fxCtx.beginPath();
          fxCtx.moveTo(ex - glowR * 1.65, ey);
          fxCtx.lineTo(ex + glowR * 1.65, ey);
          fxCtx.stroke();
        }

        // Laser beams slicing across the stamp (1.5s - 2.35s)
        if (t >= 1.5 && t <= 2.35) {
          const beamAlpha = t < 2.0 ? 0.95 : Math.max(0, 1 - (t - 2.0) / 0.35);
          const sweepX = fw * (0.2 + ((t - 1.5) / 0.85) * 0.6);
          const sweepY = fh * 0.68;
          for (const [ex, ey] of eyes) {
            fxCtx.save();
            fxCtx.strokeStyle = `rgba(255, 45, 45, ${beamAlpha})`;
            fxCtx.lineWidth = 8 * dpr;
            fxCtx.shadowColor = '#ef4444';
            fxCtx.shadowBlur = 18 * dpr;
            fxCtx.beginPath();
            fxCtx.moveTo(ex, ey);
            fxCtx.lineTo(sweepX, sweepY);
            fxCtx.stroke();
            fxCtx.strokeStyle = `rgba(255, 255, 255, ${beamAlpha})`;
            fxCtx.lineWidth = 2.6 * dpr;
            fxCtx.stroke();
            fxCtx.restore();
          }
          if (embers.length < 48) {
            for (let k = 0; k < 3; k++) {
              embers.push({
                x: sweepX + (Math.random() - 0.5) * 24 * dpr,
                y: sweepY + (Math.random() - 0.5) * 18 * dpr,
                vx: (Math.random() - 0.5) * 7 * dpr,
                vy: (-1.5 - Math.random() * 5) * dpr,
                life: 1,
                size: (2 + Math.random() * 4) * dpr
              });
            }
          }
        }
      }

      // Stamp slam & burn timeline
      if (stampEl) {
        if (t >= 1.0 && !stampSlammed) {
          stampSlammed = true;
          stampEl.classList.add('is-slammed');
          vibrateSafe(35, soundEnabled);
        }
        if (t >= 1.72 && !stampBurned) {
          stampBurned = true;
          stampEl.classList.add('is-burned');
        }
      }

      // Draw embers
      for (let i = embers.length - 1; i >= 0; i--) {
        const em = embers[i];
        em.x += em.vx;
        em.y += em.vy;
        em.vy += 0.14 * dpr;
        em.life -= 0.025;
        if (em.life <= 0) {
          embers.splice(i, 1);
          continue;
        }
        fxCtx.fillStyle = em.life > 0.5 ? `rgba(254, 240, 138, ${em.life})` : `rgba(249, 115, 22, ${em.life})`;
        fxCtx.fillRect(em.x, em.y, em.size, em.size);
      }

      if ((t >= 2.45 && embers.length === 0) || t >= 3.0) {
        fxCtx.clearRect(0, 0, fw, fh);
        rafId = 0;
        return;
      }

      rafId = requestAnimationFrame(fxFrame);
    };
    rafId = requestAnimationFrame(fxFrame);
  };

  const enterAct3Reveal = () => {
    if (disposed || act === 'reveal' || act === 'dive') return;
    act = 'reveal';
    if (alarmTimer) {
      clearInterval(alarmTimer);
      alarmTimer = 0;
    }
    if (crackTimer) {
      clearInterval(crackTimer);
      crackTimer = 0;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    waitStage.classList.add('hidden');
    topSkipBtn?.classList.add('hidden');
    revealStage.classList.remove('hidden');
    revealStartMs = performance.now();

    // Paint static dramatic backdrop behind reveal card
    const W = canvas.width;
    const H = canvas.height;
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.45, 20, W * 0.5, H * 0.5, Math.hypot(W, H) * 0.58);
    bg.addColorStop(0, '#7e22ce');
    bg.addColorStop(0.42, '#3b0764');
    bg.addColorStop(1, '#09061a');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    playBossSfx('phase', soundEnabled);
    startRevealFxLoop();
    if (bossVoiceLines.length) {
      bossVoiceTimer = window.setTimeout(() => {
        if (!disposed && act === 'reveal') playBossRevealDialogue(0);
      }, 1150);
    }
  };

  const startAct2Vortex = () => {
    if (act !== 'wait') return;
    if (reducedMotion) {
      enterAct3Reveal();
      return;
    }
    act = 'vortex';
    if (alarmTimer) {
      clearInterval(alarmTimer);
      alarmTimer = 0;
    }
    if (crackTimer) {
      clearInterval(crackTimer);
      crackTimer = 0;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }

    waitStage.classList.add('hidden');
    topSkipBtn?.classList.remove('hidden');
    playBossSfx('pop-boom', soundEnabled);
    playBossSfx('vortex-riser', soundEnabled);
    vibrateSafe([120, 40, 200], soundEnabled);

    const snapshot = captureSnapshot();
    const icons = ['🏛️', '🪓', '🏊', '🚂', '🧙', '🦖', '🌕', '🤖', '∞', '📄'];
    const particles = Array.from({ length: 24 }, (_, idx) => ({
      icon: icons[idx % icons.length],
      angle: (idx / 24) * Math.PI * 2,
      radius: 0.25 + (idx % 5) * 0.14,
      speed: 2.3 + (idx % 4) * 0.65
    }));
    const sheets = Array.from({ length: 14 }, (_, idx) => ({
      angle: (idx / 14) * Math.PI * 2 + 0.2,
      radius: 0.35 + (idx % 4) * 0.15,
      speed: 1.9 + (idx % 3) * 0.6,
      rot: Math.random() * Math.PI
    }));
    const worldOrbit = Array.from({ length: 8 }, (_, idx) => ({
      idx,
      angle: (idx / 8) * Math.PI * 2,
      startRadius: 0.62 + (idx % 2) * 0.14,
      spin: (idx % 2 === 0 ? 1 : -1) * 1.4
    }));

    const tStart = performance.now();
    const VORTEX_MS = 3800;

    const frame = (now) => {
      if (disposed || act !== 'vortex') return;
      const elapsed = now - tStart;
      const W = canvas.width;
      const H = canvas.height;
      const cx = W * 0.5;
      const cy = H * 0.5;
      const maxR = Math.hypot(W, H) * 0.55;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#09061a';
      ctx.fillRect(0, 0, W, H);

      if (elapsed < 2750) {
        const p = elapsed / 2750;
        const ease = p * p;

        // Spinning live snapshot sucked into black hole
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(ease * Math.PI * 4.8);
        const s = Math.max(0.04, 1.05 - ease * 0.98);
        ctx.scale(s, s);
        ctx.globalAlpha = Math.max(0.08, 1 - ease * 0.88);
        ctx.drawImage(snapshot, -W * 0.5, -H * 0.5, W, H);
        ctx.restore();

        // Event horizon core drawn BEHIND orbiting epoch cards so all 8 worlds stay vividly visible!
        const coreR = Math.max(16 * dpr, (26 + Math.sin(p * Math.PI) * 145) * dpr);
        const grad = ctx.createRadialGradient(cx, cy, coreR * 0.16, cx, cy, coreR * 2.15);
        grad.addColorStop(0, '#000000');
        grad.addColorStop(0.45, '#581c87');
        grad.addColorStop(0.72, 'rgba(34,211,238,0.8)');
        grad.addColorStop(1, 'rgba(251,191,36,0)');
        ctx.beginPath();
        ctx.arc(cx, cy, coreR * 2.15, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        // Swirling real 8-world thumbnails framed like comic cards
        for (const wItem of worldOrbit) {
          const img = preloadedWorlds[wItem.idx % Math.max(1, preloadedWorlds.length)];
          const curR = maxR * wItem.startRadius * Math.pow(1 - p * 0.72, 1.05);
          const ang = wItem.angle + p * Math.PI * (2.6 + (wItem.idx % 3) * 0.35);
          const wx = cx + Math.cos(ang) * curR;
          const wy = cy + Math.sin(ang) * curR * 0.72;
          const cardScale = Math.max(0.32, 1.12 - p * 0.56);
          const cw = Math.max(92 * dpr, Math.min(200 * dpr, W * 0.25)) * cardScale;
          const ch = cw * 0.5625;

          ctx.save();
          ctx.translate(wx, wy);
          ctx.rotate(ang + wItem.spin * p);
          ctx.globalAlpha = Math.max(0.28, Math.min(1, 1.05 - p * 0.32));
          ctx.fillStyle = '#faf6ec';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 2.5 * dpr;
          ctx.fillRect(-cw / 2 - 4 * dpr, -ch / 2 - 4 * dpr, cw + 8 * dpr, ch + 8 * dpr);
          ctx.strokeRect(-cw / 2 - 4 * dpr, -ch / 2 - 4 * dpr, cw + 8 * dpr, ch + 8 * dpr);
          if (img) {
            ctx.drawImage(img, -cw / 2, -ch / 2, cw, ch);
          } else {
            ctx.fillStyle = ['#b45309', '#9a3412', '#0284c7', '#7c2d12', '#6d28d9', '#15803d', '#0369a1', '#be123c'][wItem.idx % 8];
            ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
          }
          ctx.restore();
        }

        // Swirling white bureaucracy paper sheets
        ctx.save();
        for (const sh of sheets) {
          const curR = maxR * sh.radius * (1 - p * 0.85);
          const ang = sh.angle + p * sh.speed * Math.PI;
          ctx.save();
          ctx.translate(cx + Math.cos(ang) * curR, cy + Math.sin(ang) * curR);
          ctx.rotate(sh.rot + p * 6);
          ctx.globalAlpha = Math.max(0, 0.9 - p * 0.55);
          ctx.fillStyle = '#fffdf7';
          ctx.fillRect(-10 * dpr, -13 * dpr, 20 * dpr, 26 * dpr);
          ctx.restore();
        }
        ctx.restore();

        // Emoji accents
        ctx.save();
        ctx.font = `bold ${Math.round(22 * dpr)}px "Segoe UI Emoji", "Apple Color Emoji", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const pt of particles) {
          const curR = Math.max(0, pt.radius * maxR * (1 - p * 0.88));
          const ang = pt.angle + p * pt.speed * Math.PI;
          ctx.globalAlpha = Math.max(0, 0.95 - p * 0.65);
          ctx.fillText(pt.icon, cx + Math.cos(ang) * curR, cy + Math.sin(ang) * curR);
        }
        ctx.restore();

        // Crackling lightning bolts
        if (elapsed % 95 < 56) {
          const bolts = 2 + Math.floor(p * 3);
          for (let b = 0; b < bolts; b++) {
            drawLightningBolt(
              cx,
              cy,
              Math.random() * Math.PI * 2,
              coreR * (1.2 + Math.random() * 2.1),
              b % 2 === 0 ? '#22d3ee' : '#e879f9'
            );
          }
        }
      } else {
        // Accretion overload + white flash into Act 3
        const p = Math.min(1, (elapsed - 2750) / (VORTEX_MS - 2750));
        const grad = ctx.createRadialGradient(cx, cy, maxR * 0.04, cx, cy, maxR * (0.4 + p * 0.85));
        grad.addColorStop(0, '#fef08a');
        grad.addColorStop(0.32, '#f97316');
        grad.addColorStop(0.62, '#a855f7');
        grad.addColorStop(0.85, '#06b6d4');
        grad.addColorStop(1, '#09061a');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H);

        if (p > 0.45) {
          const flashA = Math.sin(((p - 0.45) / 0.55) * Math.PI);
          ctx.fillStyle = `rgba(255, 255, 255, ${flashA * 0.92})`;
          ctx.fillRect(0, 0, W, H);
        }
      }

      if (elapsed < VORTEX_MS) {
        rafId = requestAnimationFrame(frame);
      } else {
        enterAct3Reveal();
      }
    };

    rafId = requestAnimationFrame(frame);
  };

  const startAct4Dive = () => {
    if (disposed || act === 'dive') return;
    act = 'dive';
    bossVoicePlayer.stop();
    if (bossVoiceTimer) {
      clearTimeout(bossVoiceTimer);
      bossVoiceTimer = 0;
    }
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (reducedMotion) {
      cleanup();
      if (typeof onStartBoss === 'function') onStartBoss();
      return;
    }
    revealStage.classList.add('hidden');
    topSkipBtn?.classList.add('hidden');
    playBossSfx('arena-dive', soundEnabled);
    vibrateSafe([50, 30, 90], soundEnabled);

    const tStart = performance.now();
    const DIVE_MS = 760;

    const diveFrame = (now) => {
      if (disposed) return;
      const p = Math.min(1, (now - tStart) / DIVE_MS);
      const ease = p * p;
      const W = canvas.width;
      const H = canvas.height;
      const cx = W * 0.5;
      const cy = H * 0.5;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#09061a';
      ctx.fillRect(0, 0, W, H);

      if (arenaThumbImg) {
        const s = 0.85 + ease * 1.55;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.scale(s, s);
        ctx.drawImage(arenaThumbImg, -W * 0.5, -H * 0.5, W, H);
        ctx.restore();
      }

      // Comic speedlines rushing radially outward
      ctx.save();
      ctx.translate(cx, cy);
      const maxR = Math.hypot(W, H) * 0.65;
      ctx.strokeStyle = `rgba(254, 240, 138, ${0.45 + p * 0.4})`;
      ctx.lineWidth = 3 * dpr;
      for (let i = 0; i < 28; i++) {
        const ang = (i / 28) * Math.PI * 2 + p * 0.25;
        const inner = maxR * (0.2 + p * 0.35);
        ctx.beginPath();
        ctx.moveTo(Math.cos(ang) * inner, Math.sin(ang) * inner);
        ctx.lineTo(Math.cos(ang) * maxR, Math.sin(ang) * maxR);
        ctx.stroke();
      }
      ctx.restore();

      if (p > 0.72) {
        ctx.fillStyle = `rgba(255, 253, 247, ${((p - 0.72) / 0.28) * 0.9})`;
        ctx.fillRect(0, 0, W, H);
      }

      if (p < 1) {
        rafId = requestAnimationFrame(diveFrame);
      } else {
        cleanup();
        if (typeof onStartBoss === 'function') onStartBoss();
      }
    };

    rafId = requestAnimationFrame(diveFrame);
  };

  const onKeyDown = (e) => {
    if (disposed || e.defaultPrevented || e.key !== 'Escape') return;
    e.preventDefault();
    if (act === 'vortex') {
      enterAct3Reveal();
    } else {
      cleanup();
      if (typeof onClose === 'function') onClose();
    }
  };
  document.addEventListener('keydown', onKeyDown);

  lidBtn?.addEventListener('click', () => {
    unlockStoryAudio();
    startAct2Vortex();
  }, { once: true });
  topSkipBtn?.addEventListener('click', () => {
    if (act === 'vortex') enterAct3Reveal();
  });
  overlay.querySelector('#btn-boss-intro-close')?.addEventListener('click', () => {
    cleanup();
    if (typeof onClose === 'function') onClose();
  });
  overlay.querySelector('#btn-boss-reveal-close')?.addEventListener('click', () => {
    cleanup();
    if (typeof onClose === 'function') onClose();
  });
  launchBtn?.addEventListener('click', startAct4Dive, { once: true });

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
  if (activeBossVictoryCleanup) {
    activeBossVictoryCleanup();
    activeBossVictoryCleanup = null;
  }
  document.getElementById('boss-victory-modal')?.remove();
  playBossSfx('victory', soundEnabled);
  vibrateSafe([80, 60, 120, 60, 220], soundEnabled);

  const reducedMotion = typeof window !== 'undefined'
    && window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true;

  const modal = document.createElement('div');
  modal.id = 'boss-victory-modal';
  modal.className = 'boss-victory-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', 'Sieger-Urkunde: MECHA-TAUBE 4700');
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
  let raf = 0;
  let closed = false;
  if (!reducedMotion && ctx) {
    const start = performance.now();
    const tick = (now) => {
      const dt = now - start;
      if (closed || dt > 2400 || !modal.isConnected) {
        ctx.clearRect(0, 0, confCanvas.width, confCanvas.height);
        raf = 0;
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
  }

  const close = () => {
    if (closed) return;
    closed = true;
    if (activeBossVictoryCleanup === close) activeBossVictoryCleanup = null;
    if (raf) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
    document.removeEventListener('keydown', onKeyDown);
    modal.remove();
  };
  activeBossVictoryCleanup = close;

  const onKeyDown = (e) => {
    if (closed || e.defaultPrevented || e.key !== 'Escape') return;
    e.preventDefault();
    close();
    if (typeof onBackOverview === 'function') onBackOverview();
  };
  document.addEventListener('keydown', onKeyDown);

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

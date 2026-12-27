/**
 * Einziger gemeinsamer WebAudio- & Haptik-Hub für die gesamte Web-App.
 * story-intro.js, intro-comic.js, boss-mode.js und app.js teilen denselben AudioContext.
 */

let sharedAudioCtx = null;
let soundEnabledState = true;

export function isSoundEnabled() {
  return soundEnabledState;
}

export function setSoundEnabled(enabled) {
  soundEnabledState = Boolean(enabled);
  return soundEnabledState;
}

export function getSharedAudioCtx() {
  if (sharedAudioCtx) return sharedAudioCtx;
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (Ctx) sharedAudioCtx = new Ctx();
  return sharedAudioCtx;
}

export function resetSharedAudioCtxForTests(ctx = null) {
  sharedAudioCtx = ctx;
}

export function unlockStoryAudio() {
  try {
    const ctx = getSharedAudioCtx();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  } catch {
    return null;
  }
}

export function playShortTone(ctx, f0, f1, start, dur, wave = 'sine', vol = 0.08) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = wave;
  osc.frequency.setValueAtTime(f0, start);
  if (f1 !== f0) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), start + dur);
  }
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(vol, start + 0.014);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(start);
  osc.stop(start + dur + 0.03);
  return osc;
}

export function playChime({ enabled = soundEnabledState } = {}) {
  if (!enabled) return;
  try {
    const ctx = unlockStoryAudio() || getSharedAudioCtx();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const playTone = (freq, start, dur) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };
    playTone(587.33, now, 0.22);
    playTone(880.0, now + 0.11, 0.34);
  } catch {
    // Audio optional
  }
}

export function playCelebrationFanfare({ enabled = soundEnabledState } = {}) {
  if (!enabled) return;
  try {
    const ctx = unlockStoryAudio() || getSharedAudioCtx();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.09);
      gain.gain.setValueAtTime(0.0001, now + i * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.15, now + i * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.09 + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + i * 0.09);
      osc.stop(now + i * 0.09 + 0.36);
    });
  } catch {
    // Audio optional
  }
}

export function vibrateFeedback(pattern, { enabled = soundEnabledState } = {}) {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Vibration optional
  }
}

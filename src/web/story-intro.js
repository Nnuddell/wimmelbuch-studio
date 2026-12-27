import { escapeHtml } from './updates.js';

export const SEEN_INTROS_STORAGE_KEY = 'wimmelbuch-seen-intros-v1';

export const VOICE_FX_PRESETS = [
  'none',
  'pa-intercom',
  'outdoor-stage',
  'helmet',
  'hall',
  'megaphone',
  'magic-reverb',
  'walkie-talkie',
  'space-comms',
  'cyber-intercom',
  'mecha-robot'
];

export function getSeenIntroKey(bookId, sceneId) {
  return `${String(bookId || '')}:${String(sceneId || '')}`;
}

export function hasSeenWorldIntro(seenSet, bookId, sceneId) {
  if (!seenSet) return false;
  const key = getSeenIntroKey(bookId, sceneId);
  if (seenSet instanceof Set) return seenSet.has(key);
  if (Array.isArray(seenSet)) return seenSet.includes(key);
  return Boolean(seenSet[key]);
}

export function markWorldIntroSeen(seenSet, bookId, sceneId) {
  const key = getSeenIntroKey(bookId, sceneId);
  const next = seenSet instanceof Set
    ? new Set(seenSet)
    : Array.isArray(seenSet)
      ? new Set(seenSet)
      : new Set(Object.keys(seenSet || {}).filter((k) => seenSet[k]));
  next.add(key);
  return next;
}

export function estimateReadingDurationMs(text) {
  const len = String(text || '').trim().length;
  return Math.max(2200, Math.min(5200, 1400 + len * 42));
}

let sharedAudioCtx = null;

export function getSharedAudioCtx() {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) sharedAudioCtx = new Ctx();
  }
  return sharedAudioCtx;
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

function playShortTone(ctx, f0, f1, start, dur, wave = 'sine', vol = 0.08) {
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

export function playPigeonCooSfx(enabled = true) {
  if (!enabled) return [];
  try {
    const ctx = unlockStoryAudio();
    if (!ctx) return [];
    const now = ctx.currentTime;
    // Two-syllable playful pigeon "Gurr-guuu!"
    return [
      playShortTone(ctx, 410, 560, now, 0.14, 'sine', 0.11),
      playShortTone(ctx, 510, 390, now + 0.15, 0.18, 'sine', 0.10),
      playShortTone(ctx, 430, 520, now + 0.37, 0.13, 'triangle', 0.07),
      playShortTone(ctx, 490, 340, now + 0.49, 0.30, 'sine', 0.09)
    ];
  } catch {
    return [];
  }
}

function playPreCue(ctx, fx) {
  const now = ctx.currentTime;
  if (fx === 'pa-intercom') {
    // Classic German rail ding-dong-ding pre-chime
    return {
      delaySec: 0.62,
      oscs: [
        playShortTone(ctx, 587.33, 587.33, now, 0.22, 'triangle', 0.07),
        playShortTone(ctx, 493.88, 493.88, now + 0.20, 0.24, 'triangle', 0.065),
        playShortTone(ctx, 392.0, 392.0, now + 0.41, 0.34, 'sine', 0.06)
      ]
    };
  }
  if (fx === 'walkie-talkie') {
    return {
      delaySec: 0.14,
      oscs: [
        playShortTone(ctx, 1320, 980, now, 0.06, 'square', 0.045),
        playShortTone(ctx, 980, 1480, now + 0.06, 0.05, 'square', 0.035)
      ]
    };
  }
  if (fx === 'cyber-intercom') {
    return {
      delaySec: 0.12,
      oscs: [playShortTone(ctx, 660, 1320, now, 0.09, 'sine', 0.045)]
    };
  }
  return { delaySec: 0, oscs: [] };
}

const reverbBufferCache = new Map();

function getSoftReverbBuffer(ctx, durationSec = 0.55, decay = 2.6) {
  const key = `${ctx.sampleRate}:${durationSec}:${decay}`;
  if (reverbBufferCache.has(key)) return reverbBufferCache.get(key);
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  // Deterministic soft pink-ish decaying noise for smooth, non-metallic room tone
  let seed = Math.floor(durationSec * 10000) ^ Math.floor(decay * 1000);
  let last = 0;
  for (let i = 0; i < length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    last = last * 0.45 + white * 0.55;
    const t = i / length;
    const fadeIn = Math.min(1, i / Math.max(1, ctx.sampleRate * 0.008));
    data[i] = last * fadeIn * Math.pow(1 - t, decay);
  }
  reverbBufferCache.set(key, buffer);
  return buffer;
}

function buildVoiceFxChain(ctx, sourceNode, fx) {
  const cleanup = [];
  const trackedNodes = [];
  const track = (node) => {
    trackedNodes.push(node);
    return node;
  };

  const master = track(ctx.createGain());
  master.gain.value = 1.0;
  master.connect(ctx.destination);

  const addReverb = (input, durationSec, decay, lpFreq, wetAmt) => {
    const conv = track(ctx.createConvolver());
    conv.buffer = getSoftReverbBuffer(ctx, durationSec, decay);
    const lp = track(ctx.createBiquadFilter());
    lp.type = 'lowpass';
    lp.frequency.value = lpFreq;
    const wet = track(ctx.createGain());
    wet.gain.value = wetAmt;
    input.connect(conv);
    conv.connect(lp);
    lp.connect(wet);
    wet.connect(master);
  };

  const addFilter = (type, freq, q = 0.707, gain = 0) => {
    const f = track(ctx.createBiquadFilter());
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    f.gain.value = gain;
    return f;
  };

  if (fx === 'pa-intercom') {
    const hp = addFilter('highpass', 280);
    const lp = addFilter('lowpass', 3800);
    const peak = addFilter('peaking', 1800, 1.1, 2.5);
    const dry = track(ctx.createGain());
    dry.gain.value = 0.96;
    sourceNode.connect(hp);
    hp.connect(lp);
    lp.connect(peak);
    peak.connect(dry);
    dry.connect(master);
    addReverb(peak, 0.55, 2.8, 2200, 0.12);
    master.gain.value = 1.10;
  } else if (fx === 'megaphone') {
    const hp = addFilter('highpass', 420);
    const lp = addFilter('lowpass', 3200);
    const peak = addFilter('peaking', 1750, 1.3, 3.5);
    sourceNode.connect(hp);
    hp.connect(lp);
    lp.connect(peak);
    peak.connect(master);
    addReverb(peak, 0.35, 3.2, 2000, 0.07);
    master.gain.value = 1.10;
  } else if (fx === 'walkie-talkie') {
    const hp = addFilter('highpass', 420);
    const lp = addFilter('lowpass', 2900);
    const peak = addFilter('peaking', 1600, 1.2, 2.5);
    sourceNode.connect(hp);
    hp.connect(lp);
    lp.connect(peak);
    peak.connect(master);
    master.gain.value = 1.12;
  } else if (fx === 'space-comms') {
    const hp = addFilter('highpass', 260);
    const lp = addFilter('lowpass', 3800);
    const peak = addFilter('peaking', 2200, 1.0, 2.0);
    sourceNode.connect(hp);
    hp.connect(lp);
    lp.connect(peak);
    peak.connect(master);
    master.gain.value = 1.06;
  } else if (fx === 'outdoor-stage') {
    const dry = track(ctx.createGain());
    dry.gain.value = 0.94;
    sourceNode.connect(dry);
    dry.connect(master);
    addReverb(sourceNode, 0.45, 3.0, 1800, 0.09);
    master.gain.value = 1.02;
  } else if (fx === 'hall') {
    const dry = track(ctx.createGain());
    dry.gain.value = 0.90;
    sourceNode.connect(dry);
    dry.connect(master);
    addReverb(sourceNode, 0.75, 2.6, 2400, 0.16);
    master.gain.value = 1.02;
  } else if (fx === 'magic-reverb') {
    const dry = track(ctx.createGain());
    dry.gain.value = 0.88;
    sourceNode.connect(dry);
    dry.connect(master);
    addReverb(sourceNode, 1.15, 2.4, 3200, 0.20);
    master.gain.value = 1.02;
  } else if (fx === 'helmet') {
    const low = addFilter('lowshelf', 220, 0.7, 2.5);
    const peak = addFilter('peaking', 480, 1.4, 3.5);
    const lp = addFilter('lowpass', 3200);
    sourceNode.connect(low);
    low.connect(peak);
    peak.connect(lp);
    lp.connect(master);
    addReverb(lp, 0.18, 3.5, 1900, 0.10);
    master.gain.value = 1.08;
  } else if (fx === 'cyber-intercom') {
    const hp = addFilter('highpass', 240);
    const lp = addFilter('lowpass', 4200);
    const shelf = addFilter('highshelf', 3000, 0.7, 2.5);
    sourceNode.connect(hp);
    hp.connect(lp);
    lp.connect(shelf);
    shelf.connect(master);
    addReverb(shelf, 0.35, 2.8, 3400, 0.10);
    master.gain.value = 1.05;
  } else if (fx === 'mecha-robot') {
    const bass = addFilter('lowshelf', 150, 0.7, 5.0);
    const presence = addFilter('peaking', 2600, 1.1, 2.0);
    const dry = track(ctx.createGain());
    dry.gain.value = 0.92;
    // Feedback-free subtle 14 ms slap doubler for cinematic boss weight
    const doubler = track(ctx.createDelay(0.05));
    doubler.delayTime.value = 0.014;
    const doublerGain = track(ctx.createGain());
    doublerGain.gain.value = 0.12;
    sourceNode.connect(bass);
    bass.connect(presence);
    presence.connect(dry);
    dry.connect(master);
    presence.connect(doubler);
    doubler.connect(doublerGain);
    doublerGain.connect(master);
    addReverb(presence, 0.65, 2.5, 2100, 0.14);
    master.gain.value = 1.08;
  } else {
    sourceNode.connect(master);
  }

  cleanup.push(() => {
    for (const node of trackedNodes) {
      try {
        node.disconnect();
      } catch {}
    }
  });

  return () => {
    for (const fn of cleanup) fn();
  };
}

export function createStoryVoicePlayer({ resolveUrl = (u) => u } = {}) {
  const bufferCache = new Map();
  let activeToken = 0;
  let activeStopFn = null;

  function stop() {
    activeToken += 1;
    if (activeStopFn) {
      const fn = activeStopFn;
      activeStopFn = null;
      fn();
    }
  }

  async function loadBuffer(url) {
    const resolved = resolveUrl(url);
    if (!resolved) return null;
    if (bufferCache.has(resolved)) return bufferCache.get(resolved);
    const ctx = getSharedAudioCtx();
    if (!ctx) return null;
    const promise = fetch(resolved)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.arrayBuffer();
      })
      .then((arr) => ctx.decodeAudioData(arr))
      .catch((err) => {
        bufferCache.delete(resolved);
        throw err;
      });
    bufferCache.set(resolved, promise);
    return promise;
  }

  function preload(url) {
    if (!url) return;
    loadBuffer(url).catch(() => {});
  }

  function playLine(line, { enabled = true, onStart = null, onEnd = null } = {}) {
    stop();
    const myToken = activeToken;
    let settled = false;
    let timerId = 0;
    let sourceNode = null;
    let cleanupFx = null;
    let activeOscs = [];

    let resolveDone;
    const done = new Promise((resolve) => {
      resolveDone = resolve;
    });

    const finish = (reason) => {
      if (settled) return;
      settled = true;
      if (timerId) {
        window.clearTimeout(timerId);
        timerId = 0;
      }
      for (const osc of activeOscs) {
        try {
          osc.stop();
          osc.disconnect();
        } catch {}
      }
      activeOscs = [];
      if (sourceNode) {
        try {
          sourceNode.onended = null;
          sourceNode.stop();
          sourceNode.disconnect();
        } catch {}
        sourceNode = null;
      }
      if (cleanupFx) {
        cleanupFx();
        cleanupFx = null;
      }
      if (activeToken === myToken) activeStopFn = null;
      if (reason === 'ended' && typeof onEnd === 'function') onEnd();
      resolveDone(reason);
    };

    activeStopFn = () => finish('stopped');

    const fallbackTimer = (ms) => {
      if (typeof onStart === 'function') onStart(false);
      timerId = window.setTimeout(() => finish('ended'), ms);
    };

    if (!enabled) {
      fallbackTimer(estimateReadingDurationMs(line?.text));
      return { done, stop: () => finish('stopped') };
    }

    if (line?.sfx === 'pigeon-coo') {
      const ctxCoo = unlockStoryAudio();
      if (!ctxCoo) {
        fallbackTimer(estimateReadingDurationMs(line?.text));
        return { done, stop: () => finish('stopped') };
      }
      activeOscs = playPigeonCooSfx(true);
      if (typeof onStart === 'function') onStart(true);
      timerId = window.setTimeout(() => finish('ended'), 1750);
      return { done, stop: () => finish('stopped') };
    }

    const audioUrl = line?.audio;
    if (!audioUrl) {
      fallbackTimer(estimateReadingDurationMs(line?.text));
      return { done, stop: () => finish('stopped') };
    }

    const ctx = unlockStoryAudio();
    if (!ctx) {
      fallbackTimer(estimateReadingDurationMs(line?.text));
      return { done, stop: () => finish('stopped') };
    }

    loadBuffer(audioUrl)
      .then(async (audioBuf) => {
        if (settled || activeToken !== myToken) return;
        if (!audioBuf) {
          fallbackTimer(estimateReadingDurationMs(line?.text));
          return;
        }
        if (ctx.state === 'suspended') {
          await Promise.race([
            ctx.resume().catch(() => {}),
            new Promise((r) => window.setTimeout(r, 250))
          ]);
        }
        if (settled || activeToken !== myToken) return;
        if (ctx.state !== 'running') {
          fallbackTimer(estimateReadingDurationMs(line?.text));
          return;
        }
        const fx = line?.fx || 'none';
        const preCue = playPreCue(ctx, fx);
        const delaySec = preCue.delaySec;
        activeOscs.push(...preCue.oscs);
        sourceNode = ctx.createBufferSource();
        sourceNode.buffer = audioBuf;
        cleanupFx = buildVoiceFxChain(ctx, sourceNode, fx);
        sourceNode.onended = () => {
          if (settled || activeToken !== myToken) return;
          if (fx === 'walkie-talkie') {
            activeOscs.push(playShortTone(ctx, 1180, 620, ctx.currentTime, 0.06, 'square', 0.035));
          }
          finish('ended');
        };
        if (typeof onStart === 'function') onStart(true);
        sourceNode.start(ctx.currentTime + delaySec);
        const watchdogMs = Math.ceil((audioBuf.duration + delaySec + 1.5) * 1000);
        timerId = window.setTimeout(() => finish('ended'), watchdogMs);
      })
      .catch(() => {
        if (settled || activeToken !== myToken) return;
        fallbackTimer(estimateReadingDurationMs(line?.text));
      });

    return { done, stop: () => finish('stopped') };
  }

  return { playLine, preload, stop };
}

export function showWorldIntroBriefing({
  scene,
  bookId = '',
  resolveAsset = (u) => u,
  soundEnabled = true,
  onToggleSound = null,
  onFinish = null,
  onClose = null
} = {}) {
  document.getElementById('world-intro-overlay')?.remove();

  const lines = Array.isArray(scene?.storyIntro?.lines) ? scene.storyIntro.lines : [];
  if (!lines.length) {
    if (typeof onFinish === 'function') onFinish();
    return { close: () => {}, replay: () => {} };
  }

  const player = createStoryVoicePlayer({ resolveUrl: resolveAsset });
  let curSound = Boolean(soundEnabled);
  let curIdx = 0;
  let closed = false;
  let autoCountdownTimer = 0;
  let lineAdvanceTimer = 0;
  let finishedAllLines = false;

  const overlay = document.createElement('div');
  overlay.id = 'world-intro-overlay';
  overlay.className = 'world-intro-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', `Einleitung: ${scene.title || 'Welt'}`);
  overlay.dataset.bookId = String(bookId || '');
  overlay.dataset.sceneId = String(scene.id || '');

  const bgUrl = resolveAsset(scene.thumb || scene.image || '');
  overlay.innerHTML = `
    <div class="world-intro-bg" ${bgUrl ? `style="background-image:url('${escapeHtml(bgUrl)}')"` : ''}></div>
    <div class="world-intro-backdrop-shade"></div>
    <div class="world-intro-card">
      <div class="world-intro-topbar">
        <div class="world-intro-world-meta">
          <span class="world-intro-badge">${escapeHtml(scene.world || 'Wimmelwelt')}</span>
          <strong class="world-intro-scene-title">${escapeHtml(scene.title || '')}</strong>
        </div>
        <div class="world-intro-top-actions">
          <button type="button" class="world-intro-icon-btn" id="btn-wintro-sound" aria-label="Ton an/aus" aria-pressed="${curSound ? 'true' : 'false'}">${curSound ? '🔊' : '🔇'}</button>
          <button type="button" class="world-intro-skip-btn" id="btn-wintro-skip">Überspringen ✕</button>
        </div>
      </div>

      <div class="world-intro-stage" id="world-intro-stage">
        <div class="world-intro-prev-line hidden" id="world-intro-prev-line"></div>
        <div class="world-intro-active-row">
          <div class="world-intro-avatar-wrap" id="world-intro-avatar-wrap">
            <img class="world-intro-avatar" id="world-intro-avatar" src="" alt="">
            <div class="world-intro-eq" id="world-intro-eq" aria-hidden="true">
              <span></span><span></span><span></span><span></span>
            </div>
          </div>
          <div class="world-intro-bubble" id="world-intro-bubble">
            <div class="world-intro-speaker-head">
              <strong id="world-intro-speaker-name"></strong>
              <span class="world-intro-role-pill" id="world-intro-role-pill"></span>
            </div>
            <p id="world-intro-text"></p>
          </div>
        </div>
      </div>

      <div class="world-intro-footer">
        <div class="world-intro-dots" id="world-intro-dots">
          ${lines.map((_, i) => `<button type="button" class="world-intro-dot" data-idx="${i}" aria-label="Zeile ${i + 1}"></button>`).join('')}
        </div>
        <div class="world-intro-controls">
          <button type="button" class="btn-ghost btn-sm world-intro-replay-btn" id="btn-wintro-replay">↺ Nochmal</button>
          <button type="button" class="btn-primary btn-sm world-intro-next-btn" id="btn-wintro-next">
            <span id="wintro-next-label">Weiter →</span>
            <span class="world-intro-countdown-bar hidden" id="wintro-countdown-bar"></span>
          </button>
        </div>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  const prevEl = overlay.querySelector('#world-intro-prev-line');
  const avatarWrap = overlay.querySelector('#world-intro-avatar-wrap');
  const avatarImg = overlay.querySelector('#world-intro-avatar');
  const nameEl = overlay.querySelector('#world-intro-speaker-name');
  const roleEl = overlay.querySelector('#world-intro-role-pill');
  const textEl = overlay.querySelector('#world-intro-text');
  const soundBtn = overlay.querySelector('#btn-wintro-sound');
  const skipBtn = overlay.querySelector('#btn-wintro-skip');
  const replayBtn = overlay.querySelector('#btn-wintro-replay');
  const nextBtn = overlay.querySelector('#btn-wintro-next');
  const nextLabel = overlay.querySelector('#wintro-next-label');
  const countdownBar = overlay.querySelector('#wintro-countdown-bar');
  const stageEl = overlay.querySelector('#world-intro-stage');
  const dotBtns = [...overlay.querySelectorAll('.world-intro-dot')];

  const clearTimers = () => {
    if (autoCountdownTimer) {
      window.clearTimeout(autoCountdownTimer);
      autoCountdownTimer = 0;
    }
    if (lineAdvanceTimer) {
      window.clearTimeout(lineAdvanceTimer);
      lineAdvanceTimer = 0;
    }
    countdownBar?.classList.remove('is-running');
    countdownBar?.classList.add('hidden');
  };

  const setSpeaking = (active) => {
    avatarWrap?.classList.toggle('is-speaking', Boolean(active));
  };

  const updateNextButton = () => {
    const isLast = curIdx >= lines.length - 1;
    if (finishedAllLines || isLast) {
      nextLabel.textContent = '🔍 Auf die Suche!';
      nextBtn?.classList.add('is-start');
    } else {
      nextLabel.textContent = 'Weiter →';
      nextBtn?.classList.remove('is-start');
    }
  };

  const startAutoFinishCountdown = () => {
    clearTimers();
    finishedAllLines = true;
    updateNextButton();
    if (countdownBar) {
      countdownBar.classList.remove('hidden', 'is-running');
      void countdownBar.offsetWidth;
      countdownBar.classList.add('is-running');
    }
    autoCountdownTimer = window.setTimeout(() => {
      if (!closed) complete();
    }, 1600);
  };

  const showLine = (idx, autoPlay = true) => {
    if (closed) return;
    clearTimers();
    finishedAllLines = false;
    curIdx = Math.max(0, Math.min(lines.length - 1, idx));
    const line = lines[curIdx];
    const prev = curIdx > 0 ? lines[curIdx - 1] : null;

    if (prev && prevEl) {
      prevEl.classList.remove('hidden');
      prevEl.innerHTML = `<strong>${escapeHtml(prev.speakerName)}:</strong> ${escapeHtml(prev.text)}`;
    } else if (prevEl) {
      prevEl.classList.add('hidden');
      prevEl.innerHTML = '';
    }

    if (avatarImg) {
      avatarImg.src = line.avatar ? resolveAsset(line.avatar) : '';
      avatarImg.alt = line.speakerName || '';
    }
    if (nameEl) nameEl.textContent = line.speakerName || '';
    if (roleEl) {
      roleEl.textContent = line.role || '';
      roleEl.classList.toggle('hidden', !line.role);
    }
    if (textEl) textEl.textContent = line.text || '';
    avatarWrap?.classList.toggle('is-pigeon', line.sfx === 'pigeon-coo');
    avatarWrap?.classList.toggle('is-mecha', line.fx === 'mecha-robot');

    dotBtns.forEach((b, i) => {
      b.classList.toggle('is-active', i === curIdx);
      b.classList.toggle('is-done', i < curIdx);
    });
    updateNextButton();

    if (lines[curIdx + 1]?.audio) {
      player.preload(lines[curIdx + 1].audio);
    }

    if (!autoPlay) return;

    const handle = player.playLine(line, {
      enabled: curSound,
      onStart: (hasAudio) => setSpeaking(hasAudio || !curSound),
      onEnd: () => setSpeaking(false)
    });

    handle.done.then((reason) => {
      if (closed || reason !== 'ended') return;
      if (curIdx < lines.length - 1) {
        lineAdvanceTimer = window.setTimeout(() => {
          if (!closed) showLine(curIdx + 1, true);
        }, 260);
      } else {
        startAutoFinishCountdown();
      }
    });
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    clearTimers();
    player.stop();
    setSpeaking(false);
    document.removeEventListener('keydown', onKeyDown);
    overlay.classList.add('is-closing');
    window.setTimeout(() => overlay.remove(), 170);
  };

  const complete = () => {
    if (closed) return;
    cleanup();
    if (typeof onFinish === 'function') onFinish();
  };

  const dismiss = (fromHistory = false) => {
    if (closed) return;
    cleanup();
    if (typeof onClose === 'function') onClose({ fromHistory });
  };

  const onKeyDown = (e) => {
    if (closed) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      dismiss();
    } else if (e.key === 'ArrowRight' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (curIdx < lines.length - 1) showLine(curIdx + 1, true);
      else complete();
    }
  };

  soundBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (typeof onToggleSound === 'function') {
      curSound = Boolean(onToggleSound());
    } else {
      curSound = !curSound;
    }
    soundBtn.textContent = curSound ? '🔊' : '🔇';
    soundBtn.setAttribute('aria-pressed', curSound ? 'true' : 'false');
    showLine(curIdx, true);
  });

  skipBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    dismiss();
  });

  replayBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    showLine(0, true);
  });

  nextBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (curIdx < lines.length - 1) showLine(curIdx + 1, true);
    else complete();
  });

  dotBtns.forEach((b) => {
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(b.dataset.idx);
      if (Number.isFinite(idx)) showLine(idx, true);
    });
  });

  stageEl?.addEventListener('click', () => {
    if (curIdx < lines.length - 1) showLine(curIdx + 1, true);
    else complete();
  });

  document.addEventListener('keydown', onKeyDown);
  showLine(0, true);

  return {
    close: ({ silent = false, fromHistory = false } = {}) => {
      if (silent) cleanup();
      else dismiss(fromHistory);
    },
    replay: () => showLine(0, true)
  };
}

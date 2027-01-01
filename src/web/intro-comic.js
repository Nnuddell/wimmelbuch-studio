import { escapeHtml } from './utils/html.js';
import { getSharedAudioCtx, unlockStoryAudio } from './audio.js';
import { createStoryVoicePlayer, playPigeonCooSfx } from './story-intro.js';

export const INTRO_PAGES = [
  {
    id: 'doorstep',
    tag: 'PROLOG GESCHAFFT · HAUSTÜR',
    title: 'Endlich raus aus dem Chaos.',
    copy: 'Treppenhaus überlebt, Kehrwoche abgeschüttelt. Kaffee warm, Bademantel sitzt – jetzt noch ein ruhiger Montagmorgen.'
  },
  {
    id: 'thermos_hum',
    tag: 'GEHWEG · 08:06 UHR',
    title: 'Komplizin an Bord – und ein Problem.',
    copy: 'Taube 47 landet lässig neben mir. Sonnenbrille sitzt, Blick sagt alles – nur die gelbe Thermoskanne fängt plötzlich verdächtig an zu brummen.'
  },
  {
    id: 'rift',
    tag: 'WARNUNG · NIEMALS ÖFFNEN',
    title: 'Der Ausnahmezustand beginnt.',
    copy: 'Niemals öffnen, stand drauf. Tja – zu spät. Mitten auf der Straße reißt ein Zeitriss auf und zieht die halbe Welt durcheinander.'
  },
  {
    id: 'step_in',
    tag: 'AKTE 01 · FREIGESCHALTET',
    title: 'Bademantel im Ausnahmezustand.',
    copy: 'Na wunderbar. Noch ein letzter Schluck Kaffee, ein Nicken zu Taube 47 – und ab mitten rein ins Chaos. Akte 01 wartet im Regal.'
  }
];

export function createTwoTapSkipGuard({ windowMs = 2600, now = () => Date.now() } = {}) {
  let armedUntil = 0;
  return {
    tap() {
      const t = now();
      if (armedUntil > 0 && t <= armedUntil) {
        armedUntil = 0;
        return { confirmed: true, armed: false };
      }
      armedUntil = t + windowMs;
      return { confirmed: false, armed: true };
    },
    isArmed() {
      return armedUntil > 0 && now() <= armedUntil;
    },
    reset() {
      armedUntil = 0;
    }
  };
}

function playIntroSfx(kind, enabled = true) {
  if (!enabled) return;
  try {
    const ctx = unlockStoryAudio() || getSharedAudioCtx();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const tone = (f0, f1, start, dur, wave = 'triangle', vol = 0.1) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(f0, start);
      if (f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), start + dur);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(vol, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.03);
    };

    if (kind === 'flip') {
      tone(320, 620, now, 0.09, 'sine', 0.06);
      tone(480, 260, now + 0.05, 0.08, 'triangle', 0.04);
    } else if (kind === 'pigeon') {
      tone(460, 580, now, 0.1, 'sine', 0.08);
      tone(540, 420, now + 0.11, 0.13, 'sine', 0.08);
      tone(880, 1174, now + 0.18, 0.16, 'triangle', 0.06);
    } else if (kind === 'portal') {
      tone(180, 660, now, 0.28, 'sawtooth', 0.055);
      tone(280, 1100, now + 0.08, 0.32, 'triangle', 0.075);
      tone(523.25, 783.99, now + 0.2, 0.26, 'sine', 0.07);
    } else if (kind === 'start') {
      tone(523.25, 523.25, now, 0.12, 'triangle', 0.11);
      tone(659.25, 659.25, now + 0.1, 0.12, 'triangle', 0.11);
      tone(783.99, 783.99, now + 0.2, 0.22, 'triangle', 0.13);
    }
  } catch {
    // WebAudio optional
  }
}

let activeIntroComicCleanup = null;

export function showIntroComic({
  panelUrls = [],
  voiceUrls = [],
  soundEnabled = true,
  mode = 'replay',
  isFirstLaunch = false,
  onToggleSound = null,
  onFinish = null,
  onClose = null
} = {}) {
  if (activeIntroComicCleanup) {
    activeIntroComicCleanup();
    activeIntroComicCleanup = null;
  }
  document.getElementById('intro-comic-overlay')?.remove();

  const overlay = document.createElement('div');
  overlay.id = 'intro-comic-overlay';
  overlay.className = 'intro-comic-overlay';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Story-Intro: Herr Niemand');

  const voicePlayer = createStoryVoicePlayer();
  const effectiveMode = mode === 'post-tutorial' || isFirstLaunch ? 'post-tutorial' : 'replay';
  const skipWindowMs = 2600;
  const skipGuard = createTwoTapSkipGuard({ windowMs: skipWindowMs });
  let skipArmTimer = 0;
  let curSound = Boolean(soundEnabled);
  let currentIdx = 0;
  let closed = false;
  let pointerStartX = null;

  const getPanelSrc = (idx) => panelUrls[idx] || `./assets/intro/panel-${idx + 1}.webp`;
  const getVoiceSrc = (idx) => voiceUrls[idx] || `./assets/intro/voice-${idx + 1}.mp3`;

  overlay.innerHTML = `
    <div class="intro-comic-book">
      <div class="intro-comic-topbar">
        <span class="intro-comic-tag" id="intro-comic-tag"></span>
        <div class="intro-comic-top-actions">
          <button type="button" class="intro-comic-mini-btn" id="btn-intro-replay-voice" aria-label="Vorlesen wiederholen" title="Vorlesen wiederholen">↺</button>
          <button type="button" class="intro-comic-mini-btn" id="btn-intro-sound" aria-label="Ton an/aus" aria-pressed="${curSound ? 'true' : 'false'}">${curSound ? '🔊' : '🔇'}</button>
          <button type="button" class="intro-comic-skip" id="btn-intro-skip">Überspringen ✕</button>
        </div>
      </div>
      <div class="intro-comic-panel-wrap" id="intro-comic-panel-wrap">
        <img class="intro-comic-img" id="intro-comic-img" src="" alt="">
        <span class="intro-comic-page-badge" id="intro-comic-page-badge">1 / ${INTRO_PAGES.length}</span>
      </div>
      <div class="intro-comic-narration" id="intro-comic-narration">
        <h2 id="intro-comic-title"></h2>
        <p id="intro-comic-copy"></p>
      </div>
      <div class="intro-comic-nav">
        <button type="button" class="intro-nav-btn is-back" id="btn-intro-prev">← Zurück</button>
        <div class="intro-dots" id="intro-dots" role="tablist" aria-label="Comic-Seiten">
          ${INTRO_PAGES.map((_, i) => `<button type="button" class="intro-dot" data-idx="${i}" role="tab" aria-label="Seite ${i + 1}"></button>`).join('')}
        </div>
        <button type="button" class="intro-nav-btn is-next" id="btn-intro-next">Weiter →</button>
      </div>
    </div>
  `;

  document.body.appendChild(overlay);

  // Preload all 4 panels immediately
  for (let i = 0; i < INTRO_PAGES.length; i++) {
    const img = new Image();
    img.src = getPanelSrc(i);
  }

  const tagEl = overlay.querySelector('#intro-comic-tag');
  const imgEl = overlay.querySelector('#intro-comic-img');
  const wrapEl = overlay.querySelector('#intro-comic-panel-wrap');
  const badgeEl = overlay.querySelector('#intro-comic-page-badge');
  const titleEl = overlay.querySelector('#intro-comic-title');
  const copyEl = overlay.querySelector('#intro-comic-copy');
  const prevBtn = overlay.querySelector('#btn-intro-prev');
  const nextBtn = overlay.querySelector('#btn-intro-next');
  const skipBtn = overlay.querySelector('#btn-intro-skip');
  const replayVoiceBtn = overlay.querySelector('#btn-intro-replay-voice');
  const soundBtn = overlay.querySelector('#btn-intro-sound');
  const dotBtns = [...overlay.querySelectorAll('.intro-dot')];

  const disarmSkip = () => {
    if (skipArmTimer) {
      window.clearTimeout(skipArmTimer);
      skipArmTimer = 0;
    }
    skipGuard.reset();
    if (skipBtn) {
      skipBtn.classList.remove('is-armed');
      skipBtn.textContent = 'Überspringen ✕';
      skipBtn.setAttribute('aria-label', 'Überspringen');
    }
  };

  const handleSkipTap = () => {
    if (closed) return;
    const res = skipGuard.tap();
    if (res.confirmed) {
      disarmSkip();
      skip();
      return;
    }
    if (skipBtn) {
      skipBtn.classList.add('is-armed');
      skipBtn.textContent = 'Nochmal? ✕';
      skipBtn.setAttribute('aria-label', 'Nochmal tippen zum Überspringen');
    }
    if (skipArmTimer) window.clearTimeout(skipArmTimer);
    skipArmTimer = window.setTimeout(() => {
      disarmSkip();
    }, skipWindowMs);
  };

  const speakCurrentPage = () => {
    voicePlayer.stop();
    if (!curSound || closed) return;
    unlockStoryAudio();
    const idx = currentIdx;
    const handle = voicePlayer.playLine(
      { audio: getVoiceSrc(idx), fx: 'none', text: INTRO_PAGES[idx]?.copy || '' },
      { enabled: curSound }
    );
    if (idx + 1 < INTRO_PAGES.length) {
      voicePlayer.preload(getVoiceSrc(idx + 1));
    }
    if (idx === 1) {
      handle.done.then((reason) => {
        if (reason === 'ended' && !closed && curSound && currentIdx === 1) {
          playPigeonCooSfx(true);
        }
      });
    }
  };

  const renderPage = (idx, direction = 1, playSound = false) => {
    disarmSkip();
    currentIdx = Math.max(0, Math.min(INTRO_PAGES.length - 1, idx));
    const page = INTRO_PAGES[currentIdx];

    if (tagEl) tagEl.textContent = page.tag;
    if (titleEl) titleEl.textContent = page.title;
    if (copyEl) copyEl.textContent = page.copy;
    if (badgeEl) badgeEl.textContent = `${currentIdx + 1} / ${INTRO_PAGES.length}`;

    if (imgEl) {
      imgEl.classList.remove('is-enter-next', 'is-enter-prev');
      void imgEl.offsetWidth;
      imgEl.src = getPanelSrc(currentIdx);
      imgEl.alt = `${page.title} – Story-Tafel ${currentIdx + 1}`;
      imgEl.classList.add(direction >= 0 ? 'is-enter-next' : 'is-enter-prev');
    }

    if (prevBtn) {
      prevBtn.disabled = currentIdx === 0;
      prevBtn.style.visibility = currentIdx === 0 ? 'hidden' : 'visible';
    }
    if (nextBtn) {
      const isLast = currentIdx === INTRO_PAGES.length - 1;
      nextBtn.classList.toggle('is-final', isLast);
      nextBtn.innerHTML = isLast
        ? escapeHtml(effectiveMode === 'post-tutorial' ? '📚 Zurück ans Regal →' : '✓ Fertig')
        : 'Weiter →';
    }
    dotBtns.forEach((btn, i) => {
      const active = i === currentIdx;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });

    if (playSound) {
      if (currentIdx === 1) playIntroSfx('pigeon', curSound);
      else if (currentIdx === 2) playIntroSfx('portal', curSound);
      else playIntroSfx('flip', curSound);
    }
    speakCurrentPage();
  };

  const onKeyDown = (e) => {
    if (closed || e.defaultPrevented) return;
    if (e.key === 'ArrowRight' || e.key === ' ') {
      e.preventDefault();
      if (currentIdx < INTRO_PAGES.length - 1) renderPage(currentIdx + 1, 1, true);
      else finish();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (currentIdx > 0) renderPage(currentIdx - 1, -1, true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      handleSkipTap();
    }
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;
    if (activeIntroComicCleanup === cleanup) activeIntroComicCleanup = null;
    disarmSkip();
    voicePlayer.stop();
    document.removeEventListener('keydown', onKeyDown);
    overlay.classList.add('is-closing');
    window.setTimeout(() => overlay.remove(), 180);
  };
  activeIntroComicCleanup = cleanup;

  const finish = () => {
    if (closed) return;
    playIntroSfx('start', curSound);
    cleanup();
    if (typeof onFinish === 'function') onFinish();
  };

  const skip = () => {
    if (closed) return;
    cleanup();
    if (typeof onClose === 'function') onClose();
  };

  prevBtn?.addEventListener('click', () => {
    if (currentIdx > 0) renderPage(currentIdx - 1, -1, true);
  });

  nextBtn?.addEventListener('click', () => {
    if (currentIdx < INTRO_PAGES.length - 1) {
      renderPage(currentIdx + 1, 1, true);
    } else {
      finish();
    }
  });

  skipBtn?.addEventListener('click', handleSkipTap);

  replayVoiceBtn?.addEventListener('click', () => {
    if (!curSound) {
      curSound = typeof onToggleSound === 'function' ? Boolean(onToggleSound()) : true;
      if (soundBtn) {
        soundBtn.textContent = curSound ? '🔊' : '🔇';
        soundBtn.setAttribute('aria-pressed', curSound ? 'true' : 'false');
      }
    }
    speakCurrentPage();
  });

  soundBtn?.addEventListener('click', () => {
    curSound = typeof onToggleSound === 'function' ? Boolean(onToggleSound()) : !curSound;
    soundBtn.textContent = curSound ? '🔊' : '🔇';
    soundBtn.setAttribute('aria-pressed', curSound ? 'true' : 'false');
    if (curSound) speakCurrentPage();
    else voicePlayer.stop();
  });

  dotBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const targetIdx = Number(btn.dataset.idx);
      if (Number.isFinite(targetIdx) && targetIdx !== currentIdx) {
        renderPage(targetIdx, targetIdx > currentIdx ? 1 : -1, true);
      }
    });
  });

  wrapEl?.addEventListener('pointerdown', (e) => {
    pointerStartX = e.clientX;
  });
  wrapEl?.addEventListener('pointerup', (e) => {
    if (pointerStartX == null) return;
    const dx = e.clientX - pointerStartX;
    pointerStartX = null;
    if (dx <= -44 && currentIdx < INTRO_PAGES.length - 1) {
      renderPage(currentIdx + 1, 1, true);
    } else if (dx >= 44 && currentIdx > 0) {
      renderPage(currentIdx - 1, -1, true);
    } else if (Math.abs(dx) < 12) {
      // Tap advances nicely like a storybook!
      if (currentIdx < INTRO_PAGES.length - 1) renderPage(currentIdx + 1, 1, true);
      else finish();
    }
  });
  wrapEl?.addEventListener('pointercancel', () => {
    pointerStartX = null;
  });

  document.addEventListener('keydown', onKeyDown);
  renderPage(0, 1, false);

  return {
    close: cleanup,
    handleBackTap: () => {
      if (closed) return true;
      const res = skipGuard.tap();
      if (res.confirmed) {
        disarmSkip();
        cleanup();
        return true;
      }
      if (skipBtn) {
        skipBtn.classList.add('is-armed');
        skipBtn.textContent = 'Nochmal? ✕';
        skipBtn.setAttribute('aria-label', 'Nochmal tippen zum Überspringen');
      }
      if (skipArmTimer) window.clearTimeout(skipArmTimer);
      skipArmTimer = window.setTimeout(() => {
        disarmSkip();
      }, skipWindowMs);
      return false;
    },
    goTo: (i) => renderPage(i, i >= currentIdx ? 1 : -1, false)
  };
}

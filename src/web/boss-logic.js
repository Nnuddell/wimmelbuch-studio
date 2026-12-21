export const BOSS_UNLOCK_PREFIX = 'boss_unlocked_';
export const BOSS_BEST_TIME_PREFIX = 'boss_best_time_';
export const BOSS_VICTORY_PREFIX = 'boss_victory_';
export const BOSS_BURST_WORDS = ['KRACK!', 'ZAP!', 'BÄM!', 'SCHEPPER!', 'ABGELEHNT!'];

export function getBossStorageKey(prefix, bookId) {
  return `${prefix}${String(bookId || '').replace(/[^a-z0-9]/gi, '_')}`;
}

export function isMainScene(scene) {
  return !scene?.secretBonus;
}

export function computeMainProgress(scenes, foundByScene) {
  const mainScenes = (Array.isArray(scenes) ? scenes : []).filter(isMainScene);
  let total = 0;
  let found = 0;
  for (const s of mainScenes) {
    const targets = Array.isArray(s?.targets) ? s.targets : [];
    total += targets.length;
    const set = new Set(Array.isArray(foundByScene?.[s.id]) ? foundByScene[s.id] : []);
    found += targets.filter((t) => set.has(t.id)).length;
  }
  return { found, total, allFound: total > 0 && found >= total };
}

export function parseBossQueryFlags(searchStr = '') {
  const s = String(searchStr || '');
  return {
    unlockBoss: /[?&]unlockBoss=1(?:&|$)/.test(s),
    testBlackHole: /[?&]testBlackHole=1(?:&|$)/.test(s)
  };
}

export function getDefaultBossScene(bookId) {
  if (bookId !== 'herr-niemand-weltreise') return null;

  return {
    id: '09-mecha-taube-bosskampf',
    title: 'GEHEIME BONUS-WELT: MECHA-TAUBE 4700',
    subtitle: 'Plot-Twist aus der Thermoskanne · 3-Phasen-Bosskampf',
    world: 'Thermos-Dimension',
    style: 'Ab 18',
    variantTag: 'Geheimer Endboss',
    difficulty: 5,
    difficultyLabel: 'Geheimer Endboss',
    story: 'Plot-Twist! Seit Welt 1 beobachtete Taube 47 alles hinter ihrer Sonnenbrille – und schweißte im Inneren der Thermoskanne aus Teilen aller acht Welten den Schrott-Frankenstein-Koloss MECHA-TAUBE 4700 zusammen. Knacke alle 15 Schwachstellen in drei Phasen und drück den Deckel wieder drauf!',
    secretBonus: true,
    isPrototype: true,
    unlockRule: {
      type: 'all-main-targets',
      requiredMainScenes: 8,
      requiredMainTargets: 106
    },
    boss: {
      name: 'MECHA-TAUBE 4700',
      totalHp: 15,
      animation: 'thermos-black-hole',
      phases: [
        { phase: 1, name: 'Phase 1: Rüstung & Schilde knacken', hpRange: '15 → 10' },
        { phase: 2, name: 'Phase 2: Epochen-Waffen sabotieren', hpRange: '10 → 5' },
        { phase: 3, name: 'Phase 3: Finale — Cockpit & Kern knacken', hpRange: '5 → 0' }
      ]
    },
    targets: [
      {
        id: 'p1-schild-rom',
        phase: 1,
        tier: 'boss-weakpoint',
        label: 'Schildgenerator auf der Rom-Insel',
        hint: 'Links oben auf der Katapult-Insel: speist das Energiefeld mit einem gekaperten Seil.',
        markerColor: '#D97706',
        x: 0.16,
        y: 0.28,
        radius: 0.04
      },
      {
        id: 'p1-panzer-niet',
        phase: 1,
        tier: 'boss-weakpoint',
        label: 'Lockere Hauptniet am Brustpanzer',
        hint: 'Direkt an der linken Metallnaht unterhalb des leuchtenden Fusionskerns.',
        markerColor: '#E11D48',
        x: 0.46,
        y: 0.56,
        radius: 0.034
      },
      {
        id: 'p1-luefter-wing',
        phase: 1,
        tier: 'boss-weakpoint',
        label: 'Qualmender Flügel-Kühler',
        hint: 'Am rechten Schredder-Flügel blockiert ein rotes Handtuch die Turbine.',
        markerColor: '#0284C7',
        x: 0.68,
        y: 0.44,
        radius: 0.038
      },
      {
        id: 'p1-schraube-wikinger',
        phase: 1,
        tier: 'micro',
        label: 'Die fehlende Wikinger-Schraube',
        hint: 'Schwebt winzig links beim Drachenboot – hält in Wahrheit den gesamten Schildgürtel zusammen!',
        markerColor: '#CA8A04',
        x: 0.22,
        y: 0.48,
        radius: 0.024
      },
      {
        id: 'p1-sicherung-cyber',
        phase: 1,
        tier: 'micro',
        label: 'Durchgebrannte Cyan-Sicherung',
        hint: 'Funkt klein am hinteren Kabelbaum neben der Cyberpunk-Insel rechts unten.',
        markerColor: '#06B6D4',
        x: 0.84,
        y: 0.68,
        radius: 0.024
      },
      {
        id: 'p2-dampf-ventil',
        phase: 2,
        tier: 'boss-weakpoint',
        label: 'Überdruck-Ventil am Steampunk-Bein',
        hint: 'Zischt unten links neben den glühenden Messing-Zahnrädern.',
        markerColor: '#B45309',
        x: 0.38,
        y: 0.72,
        radius: 0.036
      },
      {
        id: 'p2-alraunen-kanone',
        phase: 2,
        tier: 'boss-weakpoint',
        label: 'Alraunen-Schallkanone',
        hint: 'Auf der lila Zauberschul-Insel links unten steckt die schreiende Wurzel im Rohr.',
        markerColor: '#7C3AED',
        x: 0.27,
        y: 0.76,
        radius: 0.038
      },
      {
        id: 'p2-dino-leine',
        phase: 2,
        tier: 'boss-weakpoint',
        label: 'Gerissene Dino-Greifklauen-Kette',
        hint: 'Rechts oben beißt sich der Mini-T-Rex selbst durch das Hauptkabel.',
        markerColor: '#16A34A',
        x: 0.78,
        y: 0.3,
        radius: 0.038
      },
      {
        id: 'p2-vakuum-duese',
        phase: 2,
        tier: 'boss-weakpoint',
        label: 'Falsch gepoltes Vakuum-Klo-Triebwerk',
        hint: 'Sprüht braunen Rückstoß quer durch den unteren Dimensionstrichter.',
        markerColor: '#92400E',
        x: 0.54,
        y: 0.8,
        radius: 0.038
      },
      {
        id: 'p2-stempel-blockade',
        phase: 2,
        tier: 'micro',
        label: 'Verkeilter Stempel im ∞-Geschütz',
        hint: 'Steckt schräg in der Cyberpunk-Mündung auf der rechten Seite.',
        markerColor: '#DC2626',
        x: 0.82,
        y: 0.52,
        radius: 0.024
      },
      {
        id: 'p3-niemand-stamp',
        phase: 3,
        tier: 'hero',
        label: 'Herr Niemand mit Mega-ABGELEHNT-Stempel',
        hint: 'Schwebt im Bademantel genau im toten Winkel hinter dem linken Laserstrahl!',
        markerColor: '#9F1239',
        x: 0.33,
        y: 0.36,
        radius: 0.034
      },
      {
        id: 'p3-thermos-deckel',
        phase: 3,
        tier: 'micro',
        label: 'Schwebender Stahldeckel der Thermoskanne',
        hint: 'Oben rechts neben dem Kopf-Cockpit – der einzige Korken für das Schwarze Loch!',
        markerColor: '#475569',
        x: 0.64,
        y: 0.22,
        radius: 0.026
      },
      {
        id: 'p3-kruemel-schalter',
        phase: 3,
        tier: 'micro',
        label: 'Not-Aus-Knopf am Krümel-Fusionskern',
        hint: 'Winziges rotes Dreieck genau im leuchtenden Zentrum des Brustkerns.',
        markerColor: '#DC2626',
        x: 0.5,
        y: 0.49,
        radius: 0.025
      },
      {
        id: 'p3-laser-riss',
        phase: 3,
        tier: 'boss-weakpoint',
        label: 'Angeknackstes rechtes Laser-Brillenglas',
        hint: 'Direkt an der riesigen Laser-Sonnenbrille – schon leicht gesprungen!',
        markerColor: '#EC4899',
        x: 0.55,
        y: 0.32,
        radius: 0.034
      },
      {
        id: 'p3-cockpit-taube',
        phase: 3,
        tier: 'final-blow',
        label: 'Taube 47 im Kopf-Cockpit (Gnadenstoß!)',
        hint: 'Ganz oben in der Mond-Glaskuppel – jetzt Deckel drauf!',
        markerColor: '#F59E0B',
        x: 0.5,
        y: 0.22,
        radius: 0.042
      }
    ]
  };
}

export function resolveBossScene(bookId, configScenes) {
  const fromConfig = (Array.isArray(configScenes) ? configScenes : []).find(
    (s) => s?.secretBonus === true && s?.boss
  );
  if (fromConfig) return fromConfig;
  return getDefaultBossScene(bookId);
}

export function shouldUnlockBoss(bookId, scenes, foundByScene, persistedUnlocked = false, searchStr = '') {
  const bossScene = resolveBossScene(bookId, scenes);
  if (!bossScene) return false;
  if (persistedUnlocked) return true;
  const flags = parseBossQueryFlags(searchStr);
  if (flags.unlockBoss || flags.testBlackHole) return true;
  return computeMainProgress(scenes, foundByScene).allFound;
}

export function createBossBattleState(bossScene) {
  const maxHp = Number(bossScene?.boss?.totalHp) || (Array.isArray(bossScene?.targets) ? bossScene.targets.length : 15);
  return {
    phase: 1,
    maxHp,
    hp: maxHp,
    destroyedIds: [],
    startedAtMs: null,
    finishedAtMs: null,
    elapsedMs: 0,
    isVictory: false
  };
}

export function getPhaseTargets(bossScene, phase) {
  const targets = Array.isArray(bossScene?.targets) ? bossScene.targets : [];
  return targets.filter((t) => (Number(t?.phase) || 1) === phase);
}

export function applyBossHit(bossScene, battleState, targetId, nowMs = Date.now()) {
  if (!bossScene || !battleState || battleState.isVictory) {
    return { state: battleState, hitApplied: false, burstText: '', phaseChanged: false, newPhase: battleState?.phase || 1, victory: Boolean(battleState?.isVictory) };
  }

  const destroyed = Array.isArray(battleState.destroyedIds) ? battleState.destroyedIds : [];
  if (destroyed.includes(targetId)) {
    return { state: battleState, hitApplied: false, burstText: '', phaseChanged: false, newPhase: battleState.phase, victory: false };
  }

  const target = (Array.isArray(bossScene.targets) ? bossScene.targets : []).find((t) => t.id === targetId);
  if (!target || (Number(target.phase) || 1) !== battleState.phase) {
    return { state: battleState, hitApplied: false, burstText: '', phaseChanged: false, newPhase: battleState.phase, victory: false };
  }

  const startedAtMs = battleState.startedAtMs ?? nowMs;
  const nextDestroyed = [...destroyed, targetId];
  const nextHp = Math.max(0, battleState.maxHp - nextDestroyed.length);
  const burstText = BOSS_BURST_WORDS[(nextDestroyed.length - 1) % BOSS_BURST_WORDS.length];

  const totalPhases = Array.isArray(bossScene.boss?.phases) && bossScene.boss.phases.length > 0
    ? bossScene.boss.phases.length
    : 3;
  const phaseTargets = getPhaseTargets(bossScene, battleState.phase);
  const destroyedSet = new Set(nextDestroyed);
  const phaseCleared = phaseTargets.length > 0 && phaseTargets.every((t) => destroyedSet.has(t.id));

  let nextPhase = battleState.phase;
  let phaseChanged = false;
  let isVictory = false;
  let finishedAtMs = null;
  let elapsedMs = Math.max(0, nowMs - startedAtMs);

  if (nextHp === 0) {
    isVictory = true;
    finishedAtMs = nowMs;
    elapsedMs = Math.max(0, nowMs - startedAtMs);
  } else if (phaseCleared && battleState.phase < totalPhases) {
    nextPhase = battleState.phase + 1;
    phaseChanged = true;
  }

  return {
    state: {
      ...battleState,
      phase: nextPhase,
      hp: nextHp,
      destroyedIds: nextDestroyed,
      startedAtMs,
      finishedAtMs,
      elapsedMs,
      isVictory
    },
    hitApplied: true,
    burstText,
    phaseChanged,
    newPhase: nextPhase,
    victory: isVictory
  };
}

export function updateBestTime(prevBestMs, elapsedMs) {
  const prev = Number(prevBestMs);
  const cur = Math.max(0, Math.round(Number(elapsedMs) || 0));
  if (!Number.isFinite(prev) || prev <= 0 || cur < prev) {
    return { bestMs: cur, isNewRecord: true };
  }
  return { bestMs: prev, isNewRecord: false };
}

export function formatBossDuration(ms) {
  const clamped = Math.max(0, Number(ms) || 0);
  const totalTenths = Math.floor(clamped / 100);
  const tenths = totalTenths % 10;
  const totalSec = Math.floor(totalTenths / 10);
  const sec = totalSec % 60;
  const min = Math.floor(totalSec / 60);
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${tenths}`;
}

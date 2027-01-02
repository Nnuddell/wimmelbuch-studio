import * as THREE from 'three';

const MAX_PITCH_RAD = THREE.MathUtils.degToRad(35);
const OPEN_DURATION_MS = 420;
const CLOSE_DURATION_MS = 360;
const AUTO_ROTATE_SPEED = 0.38;
const AUTO_ROTATE_RESUME_DELAY_S = 1.2;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function easeOutCubic(t) {
  return 1 - ((1 - t) ** 3);
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - ((-2 * t + 2) ** 3) / 2;
}

function createVignetteTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(128, 128, 14, 128, 128, 126);
  grad.addColorStop(0.0, 'rgba(26, 20, 15, 0.52)');
  grad.addColorStop(0.45, 'rgba(18, 13, 10, 0.72)');
  grad.addColorStop(1.0, 'rgba(12, 9, 7, 0.88)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTrophyInspector3D({
  scene,
  camera,
  stageEl = null,
  reducedMotion = false,
  onSetHiddenTrophy = () => {},
  onStateChange = () => {}
} = {}) {
  const backdropDomEl = stageEl?.querySelector?.('#hub3d-inspect-backdrop') || null;
  const hintDomEl = stageEl?.querySelector?.('#hub3d-inspect-hint') || null;

  const inspectGroup = new THREE.Group();
  inspectGroup.name = 'Hub3D_TrophyInspector';
  // Keep inspectGroup visible with zero-intensity lights when idle so opening
  // the 360° inspector never changes scene PointLight count / triggers shader recompile.
  inspectGroup.visible = true;
  scene.add(inspectGroup);

  const KEY_LIGHT_INTENSITY = 2.2;
  const RIM_LIGHT_INTENSITY = 1.15;
  const keyLight = new THREE.PointLight(0xfff4e0, 0, 2.6, 1.5);
  keyLight.position.set(-0.34, 0.28, 0.42);
  keyLight.castShadow = false;
  const rimLight = new THREE.PointLight(0xcfe8ff, 0, 2.6, 1.5);
  rimLight.position.set(0.36, 0.22, -0.34);
  rimLight.castShadow = false;
  inspectGroup.add(keyLight, rimLight);

  const vignetteTex = createVignetteTexture();
  const vignetteGeo = new THREE.PlaneGeometry(3.2, 3.2);
  const vignetteMat = new THREE.MeshBasicMaterial({
    map: vignetteTex,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    depthTest: true
  });
  const vignetteQuad = new THREE.Mesh(vignetteGeo, vignetteMat);
  vignetteQuad.renderOrder = -1;
  vignetteQuad.visible = false;
  inspectGroup.add(vignetteQuad);

  // Spin pivot sits in inspectGroup's camera-facing local frame (+Z points straight at camera)
  const spinPivot = new THREE.Group();
  spinPivot.rotation.order = 'YXZ';
  spinPivot.visible = false;
  inspectGroup.add(spinPivot);

  let phase = 'idle'; // 'idle' | 'opening' | 'open' | 'closing'
  let activeItemId = '';
  let cloneRoot = null;
  let ownedResources = [];
  let onCloseCallback = null;
  let animStartAt = 0;
  let stageDist = 0.48;
  let stageOffsetY = 0.06;
  let modelRadius = 0.12;
  let modelScale = 1.0;

  let yaw = 0;
  let pitch = 0.08;
  let targetYaw = 0;
  let targetPitch = 0.08;
  let idleAfterDragS = 0;

  // World-space flight endpoints
  const flyFromPos = new THREE.Vector3();
  const flyToPos = new THREE.Vector3();
  const flyFromQuat = new THREE.Quaternion();
  const flyToQuat = new THREE.Quaternion();
  const flyFromScale = new THREE.Vector3(1, 1, 1);
  const flyToScale = new THREE.Vector3(1, 1, 1);
  const originWorldPos = new THREE.Vector3();
  const originWorldQuat = new THREE.Quaternion();
  let originNearVitrine = false;
  const camForward = new THREE.Vector3();
  const camUp = new THREE.Vector3();
  const tmpCenter = new THREE.Vector3();
  const tmpSize = new THREE.Vector3();
  const tmpBox = new THREE.Box3();
  const tmpQuat = new THREE.Quaternion();
  const worldPivot = new THREE.Vector3();

  function setChromeVisible(active) {
    stageEl?.classList.toggle('is-inspecting-trophy', active);
    backdropDomEl?.classList.toggle('hidden', !active);
    hintDomEl?.classList.toggle('hidden', !active);
  }

  function clearClone() {
    if (cloneRoot) {
      spinPivot.remove(cloneRoot);
      cloneRoot = null;
    }
    for (const res of ownedResources) {
      res.dispose?.();
    }
    ownedResources = [];
    spinPivot.position.set(0, 0, 0);
    spinPivot.rotation.set(0, 0, 0);
    spinPivot.scale.setScalar(1);
  }

  function computeStagePlacement() {
    const isPortrait = camera.aspect < 0.85;
    const vFov = THREE.MathUtils.degToRad(camera.fov || 52);
    const desiredFill = isPortrait ? 0.34 : 0.44;
    const rawDist = (modelRadius * 2.0) / Math.max(0.18, 2.0 * Math.tan(vFov * 0.5) * desiredFill);
    stageDist = clamp(rawDist, 0.38, 0.58);
    // Shift slightly upward so the figurine clears the compact detail card at bottom
    stageOffsetY = isPortrait ? stageDist * 0.088 : stageDist * 0.068;

    camera.getWorldDirection(camForward);
    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
    flyToPos.copy(camera.position)
      .addScaledVector(camForward, stageDist)
      .addScaledVector(camUp, stageOffsetY);
    flyToQuat.copy(camera.quaternion);
    flyToScale.setScalar(modelScale);
    vignetteQuad.position.set(0, -stageOffsetY * 0.5, -(modelRadius + 0.06));
  }

  function applyInspectStageTransform() {
    inspectGroup.position.copy(flyToPos);
    inspectGroup.quaternion.copy(flyToQuat);
  }

  function open(sourceGroup, item, { onClose = null } = {}) {
    if (!sourceGroup || !item || !item.unlocked) return false;
    // Close any prior inspection immediately before switching
    if (phase !== 'idle') {
      close({ immediate: true });
    }
    clearClone();
    activeItemId = String(item.id || '');
    onCloseCallback = typeof onClose === 'function' ? onClose : null;

    // Clone visual hierarchy without mutating shared GLB resources; deep-clone dynamic plaque meshes
    // so subsequent collectibles3d.rebuild() calls never dispose active inspector plaques.
    const cloned = sourceGroup.clone(true);
    cloned.traverse((obj) => {
      if (!obj.isMesh || !obj.userData?.isDynamicSlotMesh) return;
      if (obj.geometry) {
        const gClone = obj.geometry.clone();
        obj.geometry = gClone;
        ownedResources.push(gClone);
      }
      const mats = Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : [];
      const nextMats = mats.map((m) => {
        if (!m) return m;
        const mClone = m.clone();
        if (m.map?.image && typeof HTMLCanvasElement !== 'undefined' && m.map.image instanceof HTMLCanvasElement) {
          const tClone = new THREE.CanvasTexture(m.map.image);
          tClone.colorSpace = m.map.colorSpace;
          tClone.anisotropy = m.map.anisotropy;
          tClone.needsUpdate = true;
          mClone.map = tClone;
          ownedResources.push(tClone);
        }
        ownedResources.push(mClone);
        return mClone;
      });
      obj.material = Array.isArray(obj.material) ? nextMats : nextMats[0];
    });
    cloned.visible = true;
    cloned.position.set(0, 0, 0);
    cloned.rotation.set(0, 0, 0);
    cloned.scale.set(1, 1, 1);
    cloned.updateMatrixWorld(true);

    tmpBox.setFromObject(cloned);
    if (!tmpBox.isEmpty()) {
      tmpBox.getCenter(tmpCenter);
      tmpBox.getSize(tmpSize);
      cloned.position.sub(tmpCenter);
      modelRadius = clamp(Math.max(tmpSize.x, tmpSize.y, tmpSize.z) * 0.5, 0.065, 0.16);
    } else {
      modelRadius = 0.10;
    }

    // Fit nicely inside clamped stageDist (0.38..0.58 m)
    modelScale = clamp(0.115 / Math.max(0.055, modelRadius), 0.72, 1.35);
    modelRadius *= modelScale;

    cloneRoot = new THREE.Group();
    cloneRoot.add(cloned);
    spinPivot.add(cloneRoot);

    yaw = 0.12;
    targetYaw = 0.12;
    pitch = 0.10;
    targetPitch = 0.10;
    idleAfterDragS = 0;

    // Determine starting world position for flight
    sourceGroup.updateWorldMatrix(true, false);
    sourceGroup.getWorldPosition(worldPivot);
    const camDist = worldPivot.distanceTo(camera.position);
    originWorldPos.copy(worldPivot);
    if (!tmpBox.isEmpty()) originWorldPos.y += tmpSize.y * 0.5;
    sourceGroup.getWorldQuaternion(originWorldQuat);
    originNearVitrine = camDist <= 2.8;
    computeStagePlacement();
    vignetteQuad.visible = true;
    spinPivot.visible = true;
    keyLight.intensity = KEY_LIGHT_INTENSITY;
    rimLight.intensity = RIM_LIGHT_INTENSITY;
    setChromeVisible(true);
    onSetHiddenTrophy(activeItemId);

    if (reducedMotion) {
      applyInspectStageTransform();
      spinPivot.position.set(0, 0, 0);
      spinPivot.scale.setScalar(modelScale);
      spinPivot.rotation.set(pitch, yaw, 0, 'YXZ');
      vignetteMat.opacity = 1.0;
      phase = 'open';
    } else {
      if (originNearVitrine) {
        flyFromPos.copy(originWorldPos);
        flyFromQuat.copy(originWorldQuat);
        flyFromScale.setScalar(1.0);
      } else {
        // Opening from archive modal far away: fly in gently from just below-front
        camera.getWorldDirection(camForward);
        flyFromPos.copy(flyToPos)
          .addScaledVector(camForward, stageDist * 0.35)
          .addScaledVector(camUp, -0.14);
        flyFromQuat.copy(flyToQuat);
        flyFromScale.setScalar(modelScale * 0.55);
      }
      inspectGroup.position.copy(flyFromPos);
      inspectGroup.quaternion.copy(flyFromQuat);
      spinPivot.scale.copy(flyFromScale);
      vignetteMat.opacity = 0.0;
      animStartAt = performance.now();
      phase = 'opening';
    }

    onStateChange({ active: true, phase, itemId: activeItemId });
    return true;
  }

  function finishClose() {
    const cb = onCloseCallback;
    onCloseCallback = null;
    clearClone();
    vignetteQuad.visible = false;
    spinPivot.visible = false;
    keyLight.intensity = 0;
    rimLight.intensity = 0;
    vignetteMat.opacity = 0.0;
    phase = 'idle';
    activeItemId = '';
    onSetHiddenTrophy('');
    setChromeVisible(false);
    onStateChange({ active: false, phase: 'idle', itemId: '' });
    cb?.();
  }

  function close({ immediate = false } = {}) {
    if (phase === 'idle') return false;
    if (immediate || reducedMotion || phase === 'closing') {
      finishClose();
      return true;
    }
    flyFromPos.copy(inspectGroup.position);
    flyFromQuat.copy(inspectGroup.quaternion);
    flyFromScale.copy(spinPivot.scale);
    if (originNearVitrine) {
      flyToPos.copy(originWorldPos);
      flyToQuat.copy(originWorldQuat);
      flyToScale.setScalar(1.0);
    } else {
      camUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
      flyToPos.copy(flyFromPos).addScaledVector(camUp, -0.14);
      flyToQuat.copy(flyFromQuat);
      flyToScale.setScalar(modelScale * 0.45);
    }
    animStartAt = performance.now();
    phase = 'closing';
    onStateChange({ active: false, phase, itemId: activeItemId });
    return true;
  }

  function rotateByDelta(dx, dy) {
    if (phase !== 'open' && phase !== 'opening') return false;
    targetYaw += dx * 0.0085;
    targetPitch = clamp(targetPitch + dy * 0.0065, -MAX_PITCH_RAD, MAX_PITCH_RAD);
    idleAfterDragS = AUTO_ROTATE_RESUME_DELAY_S;
    return true;
  }

  function update(dt) {
    if (phase === 'idle') return;
    const now = performance.now();
    if (phase === 'opening') {
      const u = clamp((now - animStartAt) / OPEN_DURATION_MS, 0, 1);
      const e = easeOutCubic(u);
      computeStagePlacement();
      inspectGroup.position.lerpVectors(flyFromPos, flyToPos, e);
      tmpQuat.slerpQuaternions(flyFromQuat, flyToQuat, e);
      inspectGroup.quaternion.copy(tmpQuat);
      spinPivot.scale.lerpVectors(flyFromScale, flyToScale, e);
      spinPivot.rotation.set(pitch * e, yaw * e, 0, 'YXZ');
      vignetteMat.opacity = e;
      if (u >= 1) {
        phase = 'open';
        onStateChange({ active: true, phase, itemId: activeItemId });
      }
      return;
    }

    if (phase === 'open') {
      computeStagePlacement();
      applyInspectStageTransform();
      vignetteMat.opacity = 1.0;
      if (!reducedMotion) {
        if (idleAfterDragS > 0) {
          idleAfterDragS = Math.max(0, idleAfterDragS - dt);
        } else {
          targetYaw += dt * AUTO_ROTATE_SPEED;
        }
      }
      const k = 1 - Math.exp(-dt * 12);
      yaw += (targetYaw - yaw) * k;
      pitch += (targetPitch - pitch) * k;
      spinPivot.scale.setScalar(modelScale);
      spinPivot.rotation.set(pitch, yaw, 0, 'YXZ');
      return;
    }

    if (phase === 'closing') {
      const u = clamp((now - animStartAt) / CLOSE_DURATION_MS, 0, 1);
      const e = easeInOutCubic(u);
      inspectGroup.position.lerpVectors(flyFromPos, flyToPos, e);
      tmpQuat.slerpQuaternions(flyFromQuat, flyToQuat, e);
      inspectGroup.quaternion.copy(tmpQuat);
      spinPivot.scale.lerpVectors(flyFromScale, flyToScale, e);
      spinPivot.rotation.set(pitch * (1 - e), yaw * (1 - e), 0, 'YXZ');
      vignetteMat.opacity = 1 - e;
      if (u >= 1) finishClose();
    }
  }

  function dispose() {
    clearClone();
    setChromeVisible(false);
    scene.remove(inspectGroup);
    vignetteGeo.dispose();
    vignetteMat.dispose();
    vignetteTex.dispose();
    keyLight.dispose?.();
    rimLight.dispose?.();
    activeItemId = '';
    phase = 'idle';
  }

  function shiftTimestamps(deltaMs) {
    const d = Number(deltaMs) || 0;
    if (d <= 0) return;
    if (phase === 'opening' || phase === 'closing') animStartAt += d;
  }

  return {
    open,
    close,
    rotateByDelta,
    shiftTimestamps,
    update,
    isActive: () => phase === 'opening' || phase === 'open',
    getActiveItemId: () => activeItemId,
    getState: () => ({
      active: phase === 'opening' || phase === 'open',
      phase,
      itemId: activeItemId,
      yawDeg: Number(THREE.MathUtils.radToDeg(yaw).toFixed(1)),
      pitchDeg: Number(THREE.MathUtils.radToDeg(pitch).toFixed(1)),
      stageDist: Number(stageDist.toFixed(3))
    }),
    dispose
  };
}

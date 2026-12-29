/**
 * Atmospheric Circulation Phase 2 (v40) — Mode 2 Lazy 3D PBR Dioramas
 *   2A (cities):  Urban Heat Island / 2-City Thermal Air Columns & Closed Loop
 *   2A (monsoon): Asian Continent vs Indian Ocean Cross-Section (closed water walls + >= 0.46 tree margin)
 *   2B:           3D Isobaric Pressure Surface (Basin L / Dome H / Tilted Geostrophic)
 *                 + 4-Force 3D Vector Arrows & Spiral Flow Particles (Single & Dual NH/SH)
 * Strict Guardrails:
 *   - Shares the single WebGL2 renderer owned by diorama-core.js (zero extra contexts)
 *   - Lazy singleton init on first 3D frame only
 *   - Zero internal rAF / setAnimationLoop
 *   - Zero ConeGeometry / CylinderGeometry / SphereGeometry
 *   - Night-safe PBR MeshStandardMaterial / MeshPhysicalMaterial + applySpriteDaylight
 *   - try/finally ACESFilmicToneMapping restoration
 */

import * as THREE from '../../share/vendor/three.module.min.js';
import {
  clamp,
  lerp,
  smoothstep,
  lerpColorHex,
  fbm2D,
  ridgeFbm2D,
  getCloudPuffTexture,
  getGlowDotTexture,
  getRainVeilTexture,
  getWaterRippleTexture,
  createSlenderVector,
  setSlenderVector,
  createFlowRibbon,
  updateFlowRibbon,
  buildHeightmapDiorama,
  positionOrbitCamera,
  projectWorldPt,
  getSharedWebGLRenderer,
  setSharedRendererSize,
  DIORAMA_TONE_MAPPING,
  DIORAMA_TONE_EXPOSURE,
  applyTimeOfDayAtmosphere,
  createInstancedForest,
  estimateTerrainSlope
} from '../../share/realworld/diorama-core.js?v=10';
import { sampleIsobarFieldVelocity } from '../core/physics-wind.js?v=41';

const _spriteColTmp = new THREE.Color();
const _spriteNightCol = new THREE.Color(0x334b70);
const _spriteTwiCol = new THREE.Color(0xfdba74);
function applySpriteDaylight(mat, baseHex, atmo, nightFloor = 0.40) {
  _spriteColTmp.setHex(baseHex);
  _spriteColTmp.multiplyScalar(lerp(nightFloor, 1.0, atmo.dayFactor));
  if (atmo.dayFactor < 0.72) {
    _spriteColTmp.lerp(_spriteNightCol, (1 - atmo.dayFactor) * 0.28);
  }
  if (atmo.twilight > 0.05) {
    _spriteColTmp.lerp(_spriteTwiCol, atmo.twilight * 0.24);
  }
  mat.color.copy(_spriteColTmp);
}

function disposeObjectTree(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose?.();
    if (obj.material) {
      if (Array.isArray(obj.material)) obj.material.forEach((m) => m?.dispose?.());
      else obj.material.dispose?.();
    }
  });
}

function buildUnderShadedCloudGroup(count, xSpread, yBase, zSpread) {
  const group = new THREE.Group();
  const tex = getCloudPuffTexture();
  const baseSprites = [];
  const topSprites = [];
  for (let i = 0; i < count; i += 1) {
    const u = i / Math.max(1, count - 1);
    const x = lerp(-xSpread, xSpread, u);
    const y = yBase + Math.sin(i * 2.1) * 0.07;
    const z = Math.cos(i * 2.9) * zSpread;
    const bSp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, color: 0x6b7f99, transparent: true, opacity: 0.46, depthWrite: false
    }));
    bSp.position.set(x, y - 0.08, z);
    bSp.scale.set(0.60, 0.24, 1);
    group.add(bSp);
    baseSprites.push(bSp);

    const tSp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, color: 0xf8fafc, transparent: true, opacity: 0.80, depthWrite: false
    }));
    tSp.position.set(x, y + 0.03, z);
    tSp.scale.set(0.56, 0.30, 1);
    group.add(tSp);
    topSprites.push(tSp);
  }
  return { group, baseSprites, topSprites };
}

// Strict block bounds & inset tree specs (>= 0.46 margin!)
const M2_BOUNDS = { x0: -3.0, x1: 3.0, z0: -1.25, z1: 1.25 };

function buildCityParkTrees() {
  const items = [];
  for (let i = 0; i < 40; i += 1) {
    const px = lerp(M2_BOUNDS.x0 + 0.48, M2_BOUNDS.x1 - 0.48, (i * 0.6180339887) % 1);
    const pz = lerp(M2_BOUNDS.z0 + 0.46, M2_BOUNDS.z1 - 0.46, (i * 0.7548776662) % 1);
    if (Math.abs(Math.abs(px) - 1.48) < 0.76 && Math.abs(pz) < 0.56) continue;
    items.push({ x: px, z: pz, scale: 0.32 + (i % 4) * 0.035, color: [0xd6eed0, 0xc2e2bc, 0xe2f0cc][i % 3] });
  }
  return items;
}

function buildMonsoonForestTrees() {
  const items = [];
  for (let i = 0; i < 44 && items.length < 22; i += 1) {
    const fx = lerp(M2_BOUNDS.x0 + 0.48, -0.52, (i * 0.6180339887) % 1);
    const fz = lerp(M2_BOUNDS.z0 + 0.46, M2_BOUNDS.z1 - 0.46, (i * 0.7548776662) % 1);
    items.push({ x: fx, z: fz, scale: 0.34 + (i % 4) * 0.035, color: 0xd4ecc8 });
  }
  return items;
}

export function getMode2TreeAuditSpecs() {
  return [
    { name: '2A-cities-park', bounds: M2_BOUNDS, items: buildCityParkTrees() },
    { name: '2A-monsoon-forest', bounds: M2_BOUNDS, items: buildMonsoonForestTrees() }
  ];
}

function buildCityCluster(cx, colorHex) {
  const grp = new THREE.Group();
  const specs = [
    [-0.42, -0.22, 0.24, 0.36, 0.24],
    [-0.12, -0.18, 0.26, 0.62, 0.26],
    [0.18, -0.24, 0.28, 0.48, 0.24],
    [0.44, -0.12, 0.22, 0.30, 0.22],
    [-0.26, 0.22, 0.24, 0.32, 0.22],
    [0.14, 0.24, 0.26, 0.42, 0.22]
  ];
  const mats = [];
  for (const [ox, oz, bw, bh, bd] of specs) {
    const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.72, metalness: 0.16 });
    mats.push(mat);
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh + 0.18, bd), mat);
    m.position.set(cx + ox, (bh - 0.18) * 0.5, oz);
    grp.add(m);
  }
  return { group: grp, mats };
}

// =========================================================================
// 1. MODE 2A (CITIES / URBAN HEAT ISLAND) — 3D DIORAMA
// =========================================================================
let citiesState = null;

function initCitiesScene() {
  if (citiesState) return citiesState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.05);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.5);
  sun.position.set(-4.0, 6.2, 4.6);
  const rim = new THREE.DirectionalLight(0x7dd3fc, 0.42);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const bedY = -0.78;
  const terrainH = (x, z) => 0.02 + (fbm2D(x * 0.8 + 1.1, z * 0.8 + 2.7, 3) - 0.5) * 0.05;
  const terrain = buildHeightmapDiorama(M2_BOUNDS.x0, M2_BOUNDS.x1, M2_BOUNDS.z0, M2_BOUNDS.z1, 56, 32, terrainH, bedY, (x, _y, _z, _s, out) => {
    const isCity = Math.abs(Math.abs(x) - 1.48) < 0.76;
    if (isCity) lerpColorHex([76, 86, 102], [58, 68, 82], 0.5, out);
    else lerpColorHex([44, 128, 68], [64, 148, 76], 0.5, out);
  });
  scene.add(terrain.group);

  const leftCity = buildCityCluster(-1.48, 0x475569);
  const rightCity = buildCityCluster(1.48, 0x64748b);
  scene.add(leftCity.group, rightCity.group);
  scene.add(createInstancedForest(buildCityParkTrees(), { biome: 'broadleaf', heightFn: terrainH }).group);

  const makeAirCol = (x, hex) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 1.0, 0.92),
      new THREE.MeshStandardMaterial({
        color: hex, emissive: hex, emissiveIntensity: 0.14,
        transparent: true, opacity: 0.22, roughness: 0.4, depthWrite: false, side: THREE.DoubleSide
      })
    );
    m.position.set(x, 0.6, 0);
    scene.add(m);
    return m;
  };
  const colL = makeAirCol(-1.48, 0x38bdf8);
  const colR = makeAirCol(1.48, 0xf97316);

  const cloudBank = buildUnderShadedCloudGroup(6, 0.52, 1.88, 0.24);
  scene.add(cloudBank.group);

  const surfRibbon = createFlowRibbon(0x0284c7, 0.028, 0.88);
  const aloftRibbon = createFlowRibbon(0xea580c, 0.028, 0.88);
  const riseRibbon = createFlowRibbon(0xdc2626, 0.026, 0.86);
  const sinkRibbon = createFlowRibbon(0x2563eb, 0.026, 0.86);
  scene.add(surfRibbon, aloftRibbon, riseRibbon, sinkRibbon);

  const pCount = 24;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  const pPts = new THREE.Points(pGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(), vertexColors: true, size: 0.16, sizeAttenuation: true,
    transparent: true, opacity: 0.92, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  scene.add(pPts);

  citiesState = {
    scene, camera, lights: { hemi, sun, rim },
    leftCity, rightCity, colL, colR, cloudBank,
    surfRibbon, aloftRibbon, riseRibbon, sinkRibbon,
    pPts, pGeo, pCount, lastLoopKey: ''
  };
  return citiesState;
}

export function renderThermalCitiesDiorama3D(ctx, rect, info = {}, cameraOpts = {}, timeSec = 0, renderOpts = {}) {
  if (typeof document === 'undefined') return { rendered: false };
  const renderer = getSharedWebGLRenderer();
  if (!renderer) return { rendered: false };

  const s = initCitiesScene();
  const isDark = renderOpts.isDark !== false;
  const dpr = Math.max(1, Math.min(2, renderOpts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));

  const tL = Number(info.leftTempC ?? 22);
  const tR = Number(info.rightTempC ?? 34);
  const neutral = info.surfaceFlowDir === 0;
  const goRight = (info.surfaceFlowDir ?? 1) > 0;
  const atmo = applyTimeOfDayAtmosphere(s.lights, neutral ? 15.0 : 13.5, isDark);

  const hL = clamp(0.85 + (tL - 18) * 0.032, 0.70, 1.48);
  const hR = clamp(0.85 + (tR - 18) * 0.032, 0.70, 1.48);
  s.colL.scale.y = hL; s.colL.position.y = hL * 0.5 + 0.02;
  s.colR.scale.y = hR; s.colR.position.y = hR * 0.5 + 0.02;

  const colLeftHex = neutral ? 0x94a3b8 : (tL > tR ? 0xf97316 : 0x38bdf8);
  const colRightHex = neutral ? 0x94a3b8 : (tR > tL ? 0xf97316 : 0x38bdf8);
  s.colL.material.color.setHex(colLeftHex); s.colL.material.emissive.setHex(colLeftHex);
  s.colR.material.color.setHex(colRightHex); s.colR.material.emissive.setHex(colRightHex);

  s.cloudBank.group.visible = !neutral;
  if (!neutral) {
    const warmX = goRight ? 1.48 : -1.48;
    const warmH = goRight ? hR : hL;
    s.cloudBank.group.position.set(warmX, warmH - 1.66 + 0.14, 0);
    for (let i = 0; i < s.cloudBank.topSprites.length; i += 1) {
      applySpriteDaylight(s.cloudBank.baseSprites[i].material, 0x6b7f99, atmo, 0.52);
      applySpriteDaylight(s.cloudBank.topSprites[i].material, 0xf8fafc, atmo, 0.55);
    }
  }

  s.leftCity.mats.forEach((m) => m.color.setHex(neutral ? 0x475569 : (tL > tR ? 0x7c4a32 : 0x3f546d)));
  s.rightCity.mats.forEach((m) => m.color.setHex(neutral ? 0x475569 : (tR > tL ? 0x7c4a32 : 0x3f546d)));

  const lKey = `${info.surfaceFlowDir}:${Math.round(hL * 20)}:${Math.round(hR * 20)}`;
  if (lKey !== s.lastLoopKey) {
    if (neutral) {
      s.surfRibbon.visible = s.aloftRibbon.visible = s.riseRibbon.visible = s.sinkRibbon.visible = false;
    } else {
      const topY = Math.max(hL, hR) + 0.22;
      const botY = 0.26;
      const xH = goRight ? -1.18 : 1.18;
      const xL = goRight ? 1.18 : -1.18;
      updateFlowRibbon(s.surfRibbon, [[xH, botY, 0.56], [0, botY, 0.56], [xL, botY, 0.56]], 0x0284c7, 0.16, 12);
      updateFlowRibbon(s.aloftRibbon, [[xL, topY, 0.56], [0, topY, 0.56], [xH, topY, 0.56]], 0xea580c, 0.16, 12);
      updateFlowRibbon(s.riseRibbon, [[goRight ? 1.48 : -1.48, botY + 0.12, 0.56], [goRight ? 1.48 : -1.48, topY - 0.14, 0.56]], 0xdc2626, 0.15, 10);
      updateFlowRibbon(s.sinkRibbon, [[goRight ? -1.48 : 1.48, topY - 0.14, 0.56], [goRight ? -1.48 : 1.48, botY + 0.12, 0.56]], 0x2563eb, 0.15, 10);
    }
    s.lastLoopKey = lKey;
  }

  s.pPts.visible = !neutral;
  if (!neutral) {
    const pos = s.pGeo.attributes.position.array;
    const col = s.pGeo.attributes.color.array;
    const topY = Math.max(hL, hR) + 0.22;
    const botY = 0.26;
    const spd = 0.12 + clamp(info.windSpeedMs ?? 4, 0, 14) * 0.012;
    for (let i = 0; i < s.pCount; i += 1) {
      const u = (((i / s.pCount) + timeSec * spd) % 1 + 1) % 1;
      let x = 0; let y = botY; let r = 0.25; let g = 0.78; let b = 1.0;
      if (u < 0.30) { const f = u / 0.30; x = lerp(-1.42, 1.42, f); y = botY; r = 0.25; g = 0.78; b = 1.0; }
      else if (u < 0.50) { const f = (u - 0.30) / 0.20; x = 1.42; y = lerp(botY, topY, f); r = 0.98; g = 0.42; b = 0.26; }
      else if (u < 0.80) { const f = (u - 0.50) / 0.30; x = lerp(1.42, -1.42, f); y = topY; r = 0.98; g = 0.62; b = 0.28; }
      else { const f = (u - 0.80) / 0.20; x = -1.42; y = lerp(topY, botY, f); r = 0.45; g = 0.70; b = 1.0; }
      if (!goRight) x = -x;
      pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = 0.56;
      col[i * 3] = r; col[i * 3 + 1] = g; col[i * 3 + 2] = b;
    }
    s.pGeo.attributes.position.needsUpdate = true;
    s.pGeo.attributes.color.needsUpdate = true;
  }

  const prevToneMapping = renderer.toneMapping;
  const prevExposure = renderer.toneMappingExposure;
  try {
    setSharedRendererSize(w, h, dpr);
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
    positionOrbitCamera(
      s.camera,
      cameraOpts.citiesYawDeg ?? cameraOpts.yawDeg ?? -12,
      cameraOpts.citiesPitchDeg ?? cameraOpts.pitchDeg ?? 19,
      cameraOpts.citiesZoom ?? cameraOpts.zoom ?? 1.0,
      { baseDist: 8.0, target: [0, 0.52, 0], aspect: w / h }
    );
    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);
  } finally {
    renderer.toneMapping = prevToneMapping;
    renderer.toneMappingExposure = prevExposure;
  }

  const tmp = new THREE.Vector3();
  return {
    rendered: true,
    anchors: {
      leftCity: projectWorldPt(-1.48, 0.08, 0.92, s.camera, rect, tmp),
      rightCity: projectWorldPt(1.48, 0.08, 0.92, s.camera, rect, tmp),
      leftTop: projectWorldPt(-1.48, hL + 0.34, 0.0, s.camera, rect, tmp),
      rightTop: projectWorldPt(1.48, hR + 0.34, 0.0, s.camera, rect, tmp),
      midSurface: projectWorldPt(0, 0.24, 0.65, s.camera, rect, tmp),
      midAloft: projectWorldPt(0, Math.max(hL, hR) + 0.42, 0.56, s.camera, rect, tmp)
    }
  };
}

// =========================================================================
// 2. MODE 2A (MONSOON) — 3D ASIAN CONTINENT VS INDIAN OCEAN CROSS-SECTION
// =========================================================================
let monsoonSecState = null;

function monsoonHeightFn(x, z) {
  if (x < 0.08) {
    const slope = smoothstep(0.08, -0.45, x);
    const him = smoothstep(-0.75, -2.55, x) * (0.28 + ridgeFbm2D(x * 1.4 + 2.1, z * 1.5 + 3.2, 4) * 0.44);
    return lerp(-0.22, 0.06 + him + (fbm2D(x * 0.9, z * 0.9, 3) - 0.5) * 0.06, slope);
  }
  return -0.58 + smoothstep(1.1, 0.08, x) * 0.30;
}

function initMonsoonSecScene() {
  if (monsoonSecState) return monsoonSecState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.05);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.5);
  sun.position.set(-4.0, 6.2, 4.5);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.45);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const bedY = -0.82;
  const terrain = buildHeightmapDiorama(M2_BOUNDS.x0, M2_BOUNDS.x1, M2_BOUNDS.z0, M2_BOUNDS.z1, 72, 36, monsoonHeightFn, bedY, (_x, y, _z, slope, out) => {
    if (y < -0.10) lerpColorHex([18, 42, 66], [96, 114, 108], smoothstep(-0.58, -0.10, y), out);
    else if (y > 0.56) lerpColorHex([158, 168, 180], [244, 248, 252], clamp((y - 0.56) * 4.0, 0, 1), out);
    else lerpColorHex([42, 126, 62], [118, 112, 92], clamp(slope * 1.6, 0, 1), out);
  });
  scene.add(terrain.group);

  const forestItems = buildMonsoonForestTrees().filter((pt) => monsoonHeightFn(pt.x, pt.z) <= 0.36 && estimateTerrainSlope(monsoonHeightFn, pt.x, pt.z) <= 0.46);
  const mForest = createInstancedForest(forestItems, { biome: 'broadleaf', heightFn: monsoonHeightFn });
  scene.add(mForest.group);

  const rippleTex = getWaterRippleTexture(3.4, 2.0);
  const oceanTop = new THREE.Mesh(
    new THREE.PlaneGeometry(3.04, 2.48, 32, 18),
    new THREE.MeshPhysicalMaterial({
      color: 0x0284c7, transparent: true, opacity: 0.84, roughness: 0.14, metalness: 0.08,
      bumpMap: rippleTex, bumpScale: 0.026, side: THREE.DoubleSide
    })
  );
  oceanTop.rotation.x = -Math.PI * 0.5;
  oceanTop.position.set(1.48, -0.02, 0);
  scene.add(oceanTop);
  const oceanVol = new THREE.Mesh(
    new THREE.BoxGeometry(2.98, 0.74, 2.44),
    new THREE.MeshStandardMaterial({ color: 0x0369a1, transparent: true, opacity: 0.32, depthWrite: false })
  );
  oceanVol.position.set(1.48, -0.41, 0);
  scene.add(oceanVol);

  const cloudBank = buildUnderShadedCloudGroup(7, 0.62, 1.50, 0.30);
  scene.add(cloudBank.group);

  const rainSprites = [];
  const rainTex = getRainVeilTexture();
  for (let i = 0; i < 6; i += 1) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: rainTex, color: 0x38bdf8, transparent: true, opacity: 0.46, depthWrite: false }));
    sp.position.set(lerp(-0.48, 0.48, i / 5), 0.74, Math.sin(i * 1.9) * 0.28);
    sp.scale.set(0.46, 1.24, 1);
    rainSprites.push(sp);
  }
  const rainGroup = new THREE.Group();
  rainSprites.forEach((sp) => rainGroup.add(sp));
  scene.add(rainGroup);

  const surfRibbon = createFlowRibbon(0x0284c7, 0.030, 0.88);
  const aloftRibbon = createFlowRibbon(0xea580c, 0.028, 0.86);
  scene.add(surfRibbon, aloftRibbon);

  monsoonSecState = {
    scene, camera, lights: { hemi, sun, rim },
    mForest, rippleTex, cloudBank, rainGroup, rainSprites,
    surfRibbon, aloftRibbon, lastKey: ''
  };
  return monsoonSecState;
}

export function renderMonsoonSectionDiorama3D(ctx, rect, info = {}, cameraOpts = {}, timeSec = 0, renderOpts = {}) {
  if (typeof document === 'undefined') return { rendered: false };
  const renderer = getSharedWebGLRenderer();
  if (!renderer) return { rendered: false };

  const s = initMonsoonSecScene();
  const isDark = renderOpts.isDark !== false;
  const dpr = Math.max(1, Math.min(2, renderOpts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));

  const isSummer = info.leftSurfacePressure === 'L';
  const isTrans = info.surfaceFlowDir === 0;
  const atmo = applyTimeOfDayAtmosphere(s.lights, isSummer ? 13.5 : 15.2, isDark);

  s.rippleTex.offset.x = (timeSec * (isSummer ? -0.04 : 0.04)) % 1;
  s.cloudBank.group.visible = !isTrans;
  s.rainGroup.visible = !isTrans;
  if (!isTrans) {
    const cx = isSummer ? -1.42 : 1.48;
    s.cloudBank.group.position.set(cx, 0, 0);
    s.rainGroup.position.set(cx, 0, 0);
    for (let i = 0; i < s.cloudBank.topSprites.length; i += 1) {
      applySpriteDaylight(s.cloudBank.baseSprites[i].material, 0x64748b, atmo, 0.52);
      applySpriteDaylight(s.cloudBank.topSprites[i].material, 0xdbeafe, atmo, 0.55);
    }
    for (const sp of s.rainSprites) {
      applySpriteDaylight(sp.material, isDark ? 0x7dd3fc : 0x0284c7, atmo, 0.50);
    }
  }

  const key = `${info.surfaceFlowDir}:${isSummer}`;
  if (key !== s.lastKey) {
    s.mForest.update(monsoonHeightFn, null, () => (isSummer ? 0xcbe8bc : 0xdcc68a));
    if (isTrans) { s.surfRibbon.visible = s.aloftRibbon.visible = false; }
    else if (isSummer) {
      updateFlowRibbon(s.surfRibbon, [[1.6, 0.28, 0.56], [0, 0.28, 0.56], [-1.35, 0.48, 0.56]], 0x0284c7, 0.17, 14);
      updateFlowRibbon(s.aloftRibbon, [[-1.35, 1.72, 0.56], [0, 1.76, 0.56], [1.55, 1.58, 0.56]], 0xea580c, 0.16, 14);
    } else {
      updateFlowRibbon(s.surfRibbon, [[-1.35, 0.48, 0.56], [0, 0.28, 0.56], [1.6, 0.28, 0.56]], 0x2563eb, 0.17, 14);
      updateFlowRibbon(s.aloftRibbon, [[1.55, 1.72, 0.56], [0, 1.76, 0.56], [-1.35, 1.56, 0.56]], 0xea580c, 0.16, 14);
    }
    s.lastKey = key;
  }

  const prevToneMapping = renderer.toneMapping;
  const prevExposure = renderer.toneMappingExposure;
  try {
    setSharedRendererSize(w, h, dpr);
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
    positionOrbitCamera(
      s.camera,
      cameraOpts.monsoonSecYawDeg ?? cameraOpts.yawDeg ?? -14,
      cameraOpts.monsoonSecPitchDeg ?? cameraOpts.pitchDeg ?? 20,
      cameraOpts.monsoonSecZoom ?? cameraOpts.zoom ?? 1.0,
      { baseDist: 8.0, target: [0, 0.42, 0], aspect: w / h }
    );
    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);
  } finally {
    renderer.toneMapping = prevToneMapping;
    renderer.toneMappingExposure = prevExposure;
  }

  const tmp = new THREE.Vector3();
  return {
    rendered: true,
    anchors: {
      land: projectWorldPt(-1.45, 0.28, 0.90, s.camera, rect, tmp),
      sea: projectWorldPt(1.50, 0.06, 0.90, s.camera, rect, tmp),
      landTop: projectWorldPt(-1.42, 1.76, 0.0, s.camera, rect, tmp),
      seaTop: projectWorldPt(1.48, 1.76, 0.0, s.camera, rect, tmp),
      midSurface: projectWorldPt(0, 0.36, 0.56, s.camera, rect, tmp)
    }
  };
}

// =========================================================================
// 3. MODE 2B — 3D ISOBARIC PRESSURE SURFACE & 4-FORCE BASIN
// =========================================================================
let isobarState = null;

/**
 * Pure Single-Source-of-Truth 3D force vector builder for Mode 2B.
 * Maps 2D computeWindForces() output directly into the 3D XZ horizontal plane
 * (+X East, -Z North, +Z South). Zero DOM/WebGL dependencies so unit tests and
 * Gate 13 can import and verify exact vector parity directly.
 */
export function computeIsobar3DVectors(fs) {
  const isLow = (fs?.pressureCenterType || 'L') === 'L';
  const isEq = Boolean(fs?.isEquatorial);
  const isUpper = fs?.altitudeMode === 'upper' || fs?.altitudeMode === 'geostrophic';
  const f = fs?.forces || {};
  const toVec3 = (d) => {
    const lx = d?.x ?? 0;
    const lz = d?.y ?? 0;
    const n = Math.hypot(lx, lz) || 1;
    return { x: lx / n, y: 0, z: lz / n };
  };

  const pgfMag = f.pgf?.mag ?? 0;
  const corMag = f.coriolis?.mag ?? 0;
  const fricMag = f.friction?.mag ?? 0;
  const centMag = f.centripetal?.mag ?? 0;
  const refMag = Math.max(pgfMag, corMag, 1e-6);

  const scaleForce = (m, minL = 0.44, maxL = 0.88) => clamp((m / refMag) * 0.72, minL, maxL);
  const windDir3 = toVec3(fs?.windDir || { x: isLow ? -1 : 1, y: 0 });
  const pgfDir3 = toVec3(f.pgf?.dir || { x: isLow ? -1 : 1, y: 0 });
  const hasCor = !isEq && corMag > 1e-7;
  const hasFric = !isUpper && fricMag > 1e-7;
  const hasCent = !fs?.isStraightIsobars && !isEq && centMag > 1e-7;

  // Cross-isobar angle measured directly from windDir3 relative to isobar tangent (0, 0, ±1)
  const crossIsobarAngleDeg = Number(
    (Math.asin(clamp(Math.abs(windDir3.x), 0, 1)) * (180 / Math.PI)).toFixed(2)
  );

  // In Three.js (+X right, +Y up, +Z toward viewer): increasing angle in (cos a, sin a)
  // rotates CW when viewed from +Y! So CCW requires -1 and CW requires +1.
  const particleTangSign = fs?.rotationSense === 'CCW' ? -1 : (fs?.rotationSense === 'CW' ? 1 : 0);

  return {
    pgf: { dir: pgfDir3, mag: pgfMag, length: scaleForce(pgfMag, 0.50, 0.88), colorHex: 0xdc2626 },
    coriolis: hasCor
      ? { dir: toVec3(f.coriolis.dir), mag: corMag, length: scaleForce(corMag, 0.48, 0.88), colorHex: 0x0284c7 }
      : null,
    friction: hasFric
      ? { dir: toVec3(f.friction.dir), mag: fricMag, length: scaleForce(fricMag, 0.42, 0.66), colorHex: 0xea580c }
      : null,
    wind: { dir: windDir3, mag: fs?.windSpeedMs ?? 0, length: 0.86, colorHex: 0x059669 },
    centripetal: hasCent
      ? { dir: toVec3(f.centripetal.dir), mag: centMag, length: scaleForce(centMag, 0.24, 0.46), colorHex: 0xd97706 }
      : null,
    crossIsobarAngleDeg,
    particleTangSign,
    isInwardToL: isLow ? windDir3.x < 0 : windDir3.x > 0
  };
}

function buildBasinRig() {
  const group = new THREE.Group();

  // Deep solid geological base slab (0.46 height closed on all sides)
  const baseSlab = buildHeightmapDiorama(-1.7, 1.7, -1.7, 1.7, 12, 12, () => -0.02, -0.48, (_x, _y, _z, _s, out) => {
    lerpColorHex([34, 48, 66], [24, 34, 48], 0.5, out);
  });
  group.add(baseSlab.group);

  // Translucent dynamic isobaric surface (funnel L, dome H, or tilted ramp)
  const surfGeo = new THREE.PlaneGeometry(3.2, 3.2, 32, 32);
  surfGeo.rotateX(-Math.PI * 0.5);
  surfGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(surfGeo.attributes.position.count * 3), 3));
  const surfMat = new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, opacity: 0.78, roughness: 0.30, metalness: 0.08, side: THREE.DoubleSide
  });
  group.add(new THREE.Mesh(surfGeo, surfMat));

  // 4 crisp isobar contour rings
  const contourGroup = new THREE.Group();
  const contourLines = [];
  for (let i = 0; i < 4; i += 1) {
    const pts = Array.from({ length: 61 }, () => new THREE.Vector3(0, 0.2, 0));
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.88 })
    );
    contourGroup.add(line);
    contourLines.push(line);
  }
  group.add(contourGroup);

  // 8 radial meridian depth ribs hugging the surface so L funnel / H dome reads immediately as 3D
  const ribGeo = new THREE.BufferGeometry();
  const ribSegs = 12;
  const ribVertCount = 8 * ribSegs * 2;
  ribGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ribVertCount * 3), 3));
  const ribMat = new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.34 });
  const depthRibs = new THREE.LineSegments(ribGeo, ribMat);
  group.add(depthRibs);

  // 4 corner vertical reference posts connecting base slab (y=0) to pressure surface corners
  const postGeo = new THREE.BufferGeometry();
  postGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 2 * 3), 3));
  const postMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.48 });
  const cornerPosts = new THREE.LineSegments(postGeo, postMat);
  group.add(cornerPosts);

  const parcel = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.072, 2),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x0284c7, emissiveIntensity: 0.42, roughness: 0.25 })
  );
  group.add(parcel);

  const vecPgf = createSlenderVector(0xdc2626, 0.028, 0.16);
  const vecCor = createSlenderVector(0x0284c7, 0.028, 0.16);
  const vecFric = createSlenderVector(0xea580c, 0.028, 0.16);
  const vecWind = createSlenderVector(0x059669, 0.032, 0.18);
  const vecCent = createSlenderVector(0xd97706, 0.022, 0.14);
  group.add(vecPgf, vecCor, vecFric, vecWind, vecCent);

  // Symmetric under-shaded storm clouds centered tightly over L
  const stormClouds = buildUnderShadedCloudGroup(7, 0.40, 1.18, 0.38);
  group.add(stormClouds.group);

  // Translucent blue-violet helical rising flow (L) / soft amber subsiding flow (H), separated from red PGF!
  const vertRibbon = createFlowRibbon(0x6366f1, 0.028, 0.72);
  group.add(vertRibbon);

  // 3D curved wind streaks (48 streaks x 6 segments = 576 vertices, zero per-frame allocations)
  const streakCount = 48;
  const streakSegs = 6;
  const sGeo = new THREE.BufferGeometry();
  const sVertCount = streakCount * streakSegs * 2;
  sGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sVertCount * 3), 3));
  sGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(sVertCount * 3), 3));
  const sMat = new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.96, depthWrite: false
  });
  const streakLines = new THREE.LineSegments(sGeo, sMat);
  group.add(streakLines);

  const seeds = new Float32Array(streakCount * 3);
  for (let i = 0; i < streakCount; i += 1) {
    seeds[i * 3] = (i * 2.3999632297) % (Math.PI * 2);
    seeds[i * 3 + 1] = 0.28 + Math.sqrt((i * 0.7548776662) % 1) * 1.14;
    seeds[i * 3 + 2] = (i * 0.371) % 1;
  }

  return {
    group, surfGeo, surfMat, contourGroup, contourLines, depthRibs, cornerPosts,
    parcel, vecPgf, vecCor, vecFric, vecWind, vecCent,
    stormClouds, vertRibbon, streakLines, sGeo, streakCount, streakSegs, seeds, lastSurfKey: ''
  };
}

function evalPressureSurfaceY(x, z, isLow, isStraight, gradNorm) {
  if (isStraight) {
    // Low pressure sits on -X when isLow (matching PGF=-X) and on +X when isHigh (matching PGF=+X)
    const slope = (isLow ? 0.36 : -0.36) * (0.78 + gradNorm * 0.22);
    return clamp(0.48 + (x / 1.6) * slope, 0.08, 0.88);
  }
  const r2 = x * x + z * z;
  const amp = 0.56 + gradNorm * 0.24;
  if (isLow) return Math.max(0.06, 0.84 - amp * Math.exp(-r2 / 0.88));
  return Math.min(0.92, 0.12 + amp * Math.exp(-r2 / 0.88));
}

function updateBasinRig(rig, fs, opts, timeSec, atmo, rect, camera) {
  const isLow = fs.pressureCenterType === 'L';
  const isStraight = Boolean(fs.isStraightIsobars);
  const gradHpa = fs.pressureGradHpaPer100Km ?? 1.5;
  const gradNorm = clamp((gradHpa - 0.5) / 3.5, 0, 1);

  const sKey = `${isLow}:${isStraight}:${Math.round(gradNorm * 25)}:${opts.showIso}:${opts.isDark}`;
  if (sKey !== rig.lastSurfKey) {
    const pos = rig.surfGeo.attributes.position;
    const col = rig.surfGeo.attributes.color;
    const cTmp = new THREE.Color();
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = evalPressureSurfaceY(x, z, isLow, isStraight, gradNorm);
      pos.setY(i, y);
      const t = clamp((y - 0.08) / 0.78, 0, 1);
      if (isLow) lerpColorHex([220, 62, 62], [59, 130, 214], t, cTmp);
      else lerpColorHex([37, 82, 148], [56, 189, 248], t, cTmp);
      col.setXYZ(i, cTmp.r, cTmp.g, cTmp.b);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    rig.surfGeo.computeVertexNormals();

    rig.contourGroup.visible = opts.showIso;
    if (opts.showIso) {
      for (let ci = 0; ci < rig.contourLines.length; ci += 1) {
        const line = rig.contourLines[ci];
        const lPos = line.geometry.attributes.position.array;
        const nSeg = lPos.length / 3 - 1;
        for (let k = 0; k <= nSeg; k += 1) {
          let x = 0; let z = 0;
          if (isStraight) { x = lerp(-1.15, 1.15, ci / 3); z = lerp(-1.54, 1.54, k / nSeg); }
          else { const rr = 0.36 + ci * 0.35; const ang = (k / nSeg) * Math.PI * 2; x = Math.cos(ang) * rr; z = Math.sin(ang) * rr; }
          lPos[k * 3] = x; lPos[k * 3 + 1] = evalPressureSurfaceY(x, z, isLow, isStraight, gradNorm) + 0.014; lPos[k * 3 + 2] = z;
        }
        line.geometry.attributes.position.needsUpdate = true;
        line.material.color.setHex(opts.isDark ? 0xe2e8f0 : 0x0f172a);
      }
    }

    // Radial / cross-slope depth ribs
    const rArr = rig.depthRibs.geometry.attributes.position.array;
    const rSegs = 12;
    let ptr = 0;
    for (let ri = 0; ri < 8; ri += 1) {
      for (let k = 0; k < rSegs; k += 1) {
        const t0 = k / rSegs;
        const t1 = (k + 1) / rSegs;
        let x0; let z0; let x1; let z1;
        if (isStraight) {
          const zc = lerp(-1.42, 1.42, ri / 7);
          x0 = lerp(-1.55, 1.55, t0); z0 = zc;
          x1 = lerp(-1.55, 1.55, t1); z1 = zc;
        } else {
          const ang = (ri / 8) * Math.PI * 2;
          const r0 = lerp(0.12, 1.50, t0);
          const r1 = lerp(0.12, 1.50, t1);
          x0 = Math.cos(ang) * r0; z0 = Math.sin(ang) * r0;
          x1 = Math.cos(ang) * r1; z1 = Math.sin(ang) * r1;
        }
        rArr[ptr++] = x0; rArr[ptr++] = evalPressureSurfaceY(x0, z0, isLow, isStraight, gradNorm) + 0.008; rArr[ptr++] = z0;
        rArr[ptr++] = x1; rArr[ptr++] = evalPressureSurfaceY(x1, z1, isLow, isStraight, gradNorm) + 0.008; rArr[ptr++] = z1;
      }
    }
    rig.depthRibs.geometry.attributes.position.needsUpdate = true;
    rig.depthRibs.material.color.setHex(opts.isDark ? 0xcbd5e1 : 0x1e293b);

    // 4 corner vertical reference posts from base slab up to surface corners
    const cArr = rig.cornerPosts.geometry.attributes.position.array;
    const corners = [[-1.58, -1.58], [1.58, -1.58], [1.58, 1.58], [-1.58, 1.58]];
    let cp = 0;
    for (const [cx, cz] of corners) {
      cArr[cp++] = cx; cArr[cp++] = -0.02; cArr[cp++] = cz;
      cArr[cp++] = cx; cArr[cp++] = evalPressureSurfaceY(cx, cz, isLow, isStraight, gradNorm); cArr[cp++] = cz;
    }
    rig.cornerPosts.geometry.attributes.position.needsUpdate = true;
    rig.cornerPosts.material.color.setHex(opts.isDark ? 0x94a3b8 : 0x334155);

    // Separate vertical motion ribbon well clear of red PGF!
    if (!isStraight) {
      if (isLow) {
        // Soft blue-violet rising helical spiral lifted above PGF vector tip
        updateFlowRibbon(
          rig.vertRibbon,
          [[-0.08, 0.44, 0.08], [0.08, 0.68, -0.06], [-0.06, 0.94, -0.08], [0.0, 1.24, 0.0]],
          0x6366f1, 0.16, 18
        );
      } else {
        // Soft amber subsiding column onto dome crest
        updateFlowRibbon(
          rig.vertRibbon,
          [[0.0, 1.26, 0.0], [0.06, 1.06, 0.06], [0.0, 0.88, 0.0]],
          0xf59e0b, 0.15, 12
        );
      }
      rig.vertRibbon.visible = true;
    } else {
      rig.vertRibbon.visible = false;
    }
    rig.lastSurfKey = sKey;
  }

  const showCloud = Boolean(opts.showStormClouds && isLow && !isStraight && !fs.isEquatorial);
  rig.stormClouds.group.visible = showCloud;
  if (showCloud) {
    rig.stormClouds.group.rotation.y = timeSec * 0.24 * (fs.rotationSense === 'CCW' ? 1 : -1);
    for (let i = 0; i < rig.stormClouds.topSprites.length; i += 1) {
      applySpriteDaylight(rig.stormClouds.baseSprites[i].material, 0x64748b, atmo, 0.56);
      applySpriteDaylight(rig.stormClouds.topSprites[i].material, 0xe2e8f0, atmo, 0.62);
    }
  }

  // Parcel placed inward enough so CF vector & label stay strictly inside the [-1.7..1.7] block
  const px = isStraight ? 0 : 0.72;
  const pz = 0;
  const py = evalPressureSurfaceY(px, pz, isLow, isStraight, gradNorm) + 0.09;
  rig.parcel.position.set(px, py, pz);

  const vecs = computeIsobar3DVectors(fs);
  const toTip = (v) => [px + v.dir.x * v.length, py, pz + v.dir.z * v.length];
  const pgfTip = toTip(vecs.pgf);
  const corTip = vecs.coriolis ? toTip(vecs.coriolis) : null;
  const fricTip = vecs.friction ? toTip(vecs.friction) : null;
  const windTip = toTip(vecs.wind);
  const centTip = vecs.centripetal ? toTip(vecs.centripetal) : null;

  if (opts.showForces) {
    setSlenderVector(rig.vecPgf, px, py, pz, pgfTip[0], pgfTip[1], pgfTip[2], vecs.pgf.colorHex);
    if (vecs.coriolis) setSlenderVector(rig.vecCor, px, py, pz, corTip[0], corTip[1], corTip[2], vecs.coriolis.colorHex);
    else rig.vecCor.visible = false;
    if (vecs.friction) setSlenderVector(rig.vecFric, px, py, pz, fricTip[0], fricTip[1], fricTip[2], vecs.friction.colorHex);
    else rig.vecFric.visible = false;
    setSlenderVector(rig.vecWind, px, py, pz, windTip[0], windTip[1], windTip[2], vecs.wind.colorHex);
    if (vecs.centripetal) setSlenderVector(rig.vecCent, px, py, pz, centTip[0], centTip[1], centTip[2], vecs.centripetal.colorHex);
    else rig.vecCent.visible = false;
  } else {
    rig.vecPgf.visible = rig.vecCor.visible = rig.vecFric.visible = rig.vecWind.visible = rig.vecCent.visible = false;
  }

  // 3D curved wind streaks following exact chirality & cross-isobar angle!
  const sPos = rig.sGeo.attributes.position.array;
  const sCol = rig.sGeo.attributes.color.array;
  const crossRad = vecs.crossIsobarAngleDeg * (Math.PI / 180);
  const baseRgb = opts.isDark
    ? (isLow ? [52, 211, 153] : [56, 189, 248])
    : (isLow ? [6, 95, 70] : [7, 89, 133]);
  const tailRgb = opts.isDark ? [15, 23, 42] : [226, 238, 250];
  let vp = 0;
  let cp = 0;
  const sampleStreakPt = (i, uFrac) => {
    if (isStraight) {
      const colLane = lerp(-1.12, 1.12, (i % 6) / 5);
      const rowPhase = Math.floor(i / 6) / 8;
      const u = ((rowPhase + timeSec * 0.22 - uFrac * 0.16) % 1 + 1) % 1;
      const zSign = vecs.wind.dir.z >= 0 ? 1 : -1;
      const xShift = vecs.wind.dir.x * (u - 0.5) * 0.55;
      const x = clamp(colLane + xShift, -1.46, 1.46);
      const z = lerp(-1.42, 1.42, zSign > 0 ? u : 1 - u);
      return [x, evalPressureSurfaceY(x, z, isLow, isStraight, gradNorm) + 0.055, z];
    }
    const baseAng = rig.seeds[i * 3];
    const baseRad = rig.seeds[i * 3 + 1];
    const uHead = ((rig.seeds[i * 3 + 2] + timeSec * 0.24) % 1 + 1) % 1;
    const arcSpan = 0.42;
    const u = uHead - uFrac * arcSpan;
    const ang = baseAng + vecs.particleTangSign * u * 2.15;
    const rad = clamp(baseRad + (isLow ? -1 : 1) * Math.sin(crossRad) * u * 0.56, 0.22, 1.46);
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    return [x, evalPressureSurfaceY(x, z, isLow, isStraight, gradNorm) + 0.055, z];
  };
  for (let i = 0; i < rig.streakCount; i += 1) {
    for (let s = 0; s < rig.streakSegs; s += 1) {
      const f0 = (s + 1) / rig.streakSegs;
      const f1 = s / rig.streakSegs;
      const p0 = sampleStreakPt(i, f0);
      const p1 = sampleStreakPt(i, f1);
      sPos[vp++] = p0[0]; sPos[vp++] = p0[1]; sPos[vp++] = p0[2];
      sPos[vp++] = p1[0]; sPos[vp++] = p1[1]; sPos[vp++] = p1[2];
      const w0 = Math.pow(1 - f0, 1.25);
      const w1 = Math.pow(1 - f1, 1.25);
      sCol[cp++] = lerp(tailRgb[0], baseRgb[0], w0) / 255;
      sCol[cp++] = lerp(tailRgb[1], baseRgb[1], w0) / 255;
      sCol[cp++] = lerp(tailRgb[2], baseRgb[2], w0) / 255;
      sCol[cp++] = lerp(tailRgb[0], baseRgb[0], w1) / 255;
      sCol[cp++] = lerp(tailRgb[1], baseRgb[1], w1) / 255;
      sCol[cp++] = lerp(tailRgb[2], baseRgb[2], w1) / 255;
    }
  }
  rig.sGeo.attributes.position.needsUpdate = true;
  rig.sGeo.attributes.color.needsUpdate = true;

  rig.group.updateMatrixWorld(true);
  const projLocal = (lx, ly, lz) => {
    const v = new THREE.Vector3(lx, ly, lz).applyMatrix4(rig.group.matrixWorld);
    return projectWorldPt(v.x, v.y, v.z, camera, rect, new THREE.Vector3());
  };

  // Compute tight projected screen bounding box of the 3D basin block
  const boundPts = [
    [-1.7, -0.48, -1.7], [1.7, -0.48, -1.7], [1.7, -0.48, 1.7], [-1.7, -0.48, 1.7],
    [-1.65, 0.92, -1.65], [1.65, 0.92, -1.65], [1.65, 0.92, 1.65], [-1.65, 0.92, 1.65]
  ].map(([bx, by, bz]) => projLocal(bx, by, bz));
  const basinBounds = {
    minX: Math.min(...boundPts.map((p) => p.sx)),
    maxX: Math.max(...boundPts.map((p) => p.sx)),
    minY: Math.min(...boundPts.map((p) => p.sy)),
    maxY: Math.max(...boundPts.map((p) => p.sy))
  };

  // Numeric hPa contour tick labels on the -X front-left quadrant (away from parcel vectors!)
  const stepHpa = Math.max(2, Math.round(gradHpa * 2));
  const isobarLabels = [];
  if (opts.showIso) {
    if (isStraight) {
      const baseP = 1004;
      for (let ci = 0; ci < 3; ci += 1) {
        const lx = lerp(-1.15, 1.15, ci / 2);
        const lz = 1.28;
        // Match evalPressureSurfaceY slope: Low (-X) for isLow, High (-X) for isHigh
        const pVal = isLow ? baseP + ci * stepHpa : baseP + (2 - ci) * stepHpa;
        isobarLabels.push({
          ...projLocal(lx, evalPressureSurfaceY(lx, lz, isLow, isStraight, gradNorm) + 0.04, lz),
          text: `${pVal} hPa`
        });
      }
    } else {
      const ringRadii = [0.36, 0.71, 1.41];
      ringRadii.forEach((rr, idx) => {
        const lx = -rr * 0.86;
        const lz = rr * 0.50;
        const pVal = isLow ? 1000 + idx * stepHpa : 1020 - idx * stepHpa;
        isobarLabels.push({
          ...projLocal(lx, evalPressureSurfaceY(lx, lz, isLow, isStraight, gradNorm) + 0.04, lz),
          text: `${pVal} hPa`
        });
      });
    }
  }

  return {
    center: projLocal(0, evalPressureSurfaceY(0, 0, isLow, isStraight, gradNorm) + 0.14, 0),
    parcel: projLocal(px, py, pz),
    pgfTip: projLocal(pgfTip[0] - vecs.pgf.dir.x * 0.18, py + 0.08, pgfTip[2] - vecs.pgf.dir.z * 0.18),
    corTip: corTip ? projLocal(corTip[0] * 0.86 + px * 0.14, py + 0.06, corTip[2] * 0.86 + pz * 0.14) : null,
    fricTip: fricTip ? projLocal(fricTip[0] * 0.90 + px * 0.10, py + 0.05, fricTip[2] * 0.90 + pz * 0.10) : null,
    windTip: projLocal(windTip[0] * 0.92 + px * 0.08, py + 0.06, windTip[2] * 0.92 + pz * 0.08),
    topWeather: projLocal(0, isLow ? 1.28 : 1.22, 0),
    isobarLabels,
    basinBounds
  };
}

function initIsobarScene() {
  if (isobarState) return isobarState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.05);
  const sun = new THREE.DirectionalLight(0xf8fafc, 1.45);
  sun.position.set(-4.0, 7.2, 5.0);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.45);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const basinA = buildBasinRig();
  const basinB = buildBasinRig();
  scene.add(basinA.group, basinB.group);

  isobarState = { scene, camera, lights: { hemi, sun, rim }, basinA, basinB };
  return isobarState;
}

export function renderIsobarForcesDiorama3D(ctx, rect, windData, state = {}, cameraOpts = {}, timeSec = 0, renderOpts = {}) {
  if (typeof document === 'undefined') return { rendered: false };
  const renderer = getSharedWebGLRenderer();
  if (!renderer) return { rendered: false };

  const s = initIsobarScene();
  const isDark = renderOpts.isDark !== false;
  const dpr = Math.max(1, Math.min(2, renderOpts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  const atmo = applyTimeOfDayAtmosphere(s.lights, 13.5, isDark);

  const opts = {
    isDark,
    showIso: state.layers?.showIsobars !== false,
    showForces: state.layers?.showForceVectors !== false,
    showStormClouds: state.layers?.showStormClouds !== false
  };

  const isDual = Boolean(windData?.isDual);
  const basinAnchors = [];
  if (isDual) {
    s.basinA.group.position.set(-1.82, 0, 0); s.basinA.group.scale.setScalar(0.62); s.basinA.group.visible = true;
    s.basinB.group.position.set(1.82, 0, 0); s.basinB.group.scale.setScalar(0.62); s.basinB.group.visible = true;
  } else {
    s.basinA.group.position.set(0, 0, 0); s.basinA.group.scale.setScalar(1.0); s.basinA.group.visible = true;
    s.basinB.group.visible = false;
  }

  const prevToneMapping = renderer.toneMapping;
  const prevExposure = renderer.toneMappingExposure;
  try {
    setSharedRendererSize(w, h, dpr);
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
    positionOrbitCamera(
      s.camera,
      cameraOpts.isobarYawDeg ?? cameraOpts.yawDeg ?? -18,
      cameraOpts.isobarPitchDeg ?? cameraOpts.pitchDeg ?? 35,
      cameraOpts.isobarZoom ?? cameraOpts.zoom ?? 1.0,
      { baseDist: isDual ? 8.2 : 6.4, target: [0, 0.28, 0], aspect: w / h }
    );
    basinAnchors.push(updateBasinRig(s.basinA, isDual ? windData.fsNH : windData.fs, opts, timeSec, atmo, rect, s.camera));
    if (isDual) basinAnchors.push(updateBasinRig(s.basinB, windData.fsSH, opts, timeSec, atmo, rect, s.camera));
    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);
  } finally {
    renderer.toneMapping = prevToneMapping;
    renderer.toneMappingExposure = prevExposure;
  }

  return { rendered: true, basins: basinAnchors };
}

export function disposeMode2Dioramas3D() {
  if (citiesState) { disposeObjectTree(citiesState.scene); citiesState = null; }
  if (monsoonSecState) { disposeObjectTree(monsoonSecState.scene); monsoonSecState.rippleTex?.dispose?.(); monsoonSecState = null; }
  if (isobarState) { disposeObjectTree(isobarState.scene); isobarState = null; }
}

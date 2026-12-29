/**
 * Atmospheric Circulation Phase 2 — Mode 2 Lazy 3D PBR Dioramas
 *   2A (cities):  Urban Heat Island / 2-City Thermal Air Columns & Closed Loop
 *   2A (monsoon): Asian Continent vs Indian Ocean Cross-Section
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
  getGlowDotTexture,
  getRainVeilTexture,
  getWaterRippleTexture,
  createSlenderVector,
  setSlenderVector,
  createFlowRibbon,
  updateFlowRibbon,
  buildHeightmapDiorama,
  createLayeredPuffBank,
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
import { sampleIsobarFieldVelocity } from '../core/physics-wind.js?v=39';

const _spriteColTmp = new THREE.Color();
const _spriteNightCol = new THREE.Color(0x334b70);
const _spriteTwiCol = new THREE.Color(0xfdba74);
function applySpriteDaylight(mat, baseHex, atmo, nightFloor = 0.34) {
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

function buildCityCluster(cx, colorHex) {
  const grp = new THREE.Group();
  const specs = [
    [-0.44, -0.22, 0.24, 0.36, 0.24],
    [-0.14, -0.18, 0.26, 0.62, 0.26],
    [0.16, -0.24, 0.28, 0.48, 0.24],
    [0.44, -0.12, 0.22, 0.30, 0.22],
    [-0.28, 0.24, 0.24, 0.32, 0.22],
    [0.12, 0.26, 0.26, 0.42, 0.22]
  ];
  const mats = [];
  for (const [ox, oz, bw, bh, bd] of specs) {
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.72,
      metalness: 0.16
    });
    mats.push(mat);
    const m = new THREE.Mesh(new THREE.BoxGeometry(bw, bh + 0.16, bd), mat);
    m.position.set(cx + ox, (bh - 0.16) * 0.5, oz);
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
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.0);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.5);
  sun.position.set(-4.0, 6.2, 4.6);
  const rim = new THREE.DirectionalLight(0x7dd3fc, 0.42);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const bedY = -0.56;
  const terrainH = (x, z) => 0.02 + (fbm2D(x * 0.8 + 1.1, z * 0.8 + 2.7, 3) - 0.5) * 0.05;
  const terrain = buildHeightmapDiorama(-3.0, 3.0, -1.25, 1.25, 56, 32, terrainH, bedY, (x, _y, _z, _s, out) => {
    const isCity = Math.abs(Math.abs(x) - 1.48) < 0.76;
    if (isCity) lerpColorHex([76, 86, 102], [58, 68, 82], 0.5, out);
    else lerpColorHex([44, 128, 68], [64, 148, 76], 0.5, out);
  });
  scene.add(terrain.group);

  const leftCity = buildCityCluster(-1.48, 0x475569);
  const rightCity = buildCityCluster(1.48, 0x64748b);
  scene.add(leftCity.group, rightCity.group);

  // Rural green park belt flanking & between cities
  const parkItems = [];
  for (let i = 0; i < 40; i += 1) {
    const px = lerp(-2.75, 2.75, (i * 0.6180339887) % 1);
    const pz = lerp(-1.05, 1.05, (i * 0.7548776662) % 1);
    if (Math.abs(Math.abs(px) - 1.48) < 0.78 && Math.abs(pz) < 0.58) continue;
    parkItems.push({ x: px, z: pz, scale: 0.34 + (i % 4) * 0.04, color: [0xd6eed0, 0xc2e2bc, 0xe2f0cc][i % 3] });
  }
  scene.add(createInstancedForest(parkItems, { biome: 'broadleaf', heightFn: terrainH }).group);

  // Translucent 3D expanding/contracting thermal air columns
  const makeAirCol = (x, hex) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 1.0, 0.92),
      new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: 0.14,
        transparent: true,
        opacity: 0.22,
        roughness: 0.4,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    m.position.set(x, 0.6, 0);
    scene.add(m);
    return m;
  };
  const colL = makeAirCol(-1.48, 0x38bdf8);
  const colR = makeAirCol(1.48, 0xf97316);

  // Cumulus bank over the warmer rising city
  const cloudBank = createLayeredPuffBank(12, (i) => ({
    x: lerp(-0.55, 0.55, i / 11),
    y: 2.02 + Math.sin(i * 2.1) * 0.08,
    z: Math.cos(i * 2.9) * 0.26,
    sx: 0.56,
    sy: 0.32,
    col: 0xf8fafc,
    op: 0.74
  }));
  scene.add(cloudBank.group);

  // Closed-loop circulation ribbons (surface H->L, rising, aloft return, sinking)
  const surfRibbon = createFlowRibbon(0x38bdf8, 0.028, 0.85);
  const aloftRibbon = createFlowRibbon(0xfb923c, 0.028, 0.85);
  const riseRibbon = createFlowRibbon(0xef4444, 0.026, 0.82);
  const sinkRibbon = createFlowRibbon(0x60a5fa, 0.026, 0.82);
  scene.add(surfRibbon, aloftRibbon, riseRibbon, sinkRibbon);

  // Animated parcel particles orbiting the thermal loop
  const pCount = 24;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  const pPts = new THREE.Points(pGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.16,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    blending: THREE.AdditiveBlending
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
  const goRight = (info.surfaceFlowDir ?? 1) > 0; // surface H -> L

  const atmo = applyTimeOfDayAtmosphere(s.lights, neutral ? 15.0 : 13.5, isDark);

  const hL = clamp(0.85 + (tL - 18) * 0.036, 0.72, 1.56);
  const hR = clamp(0.85 + (tR - 18) * 0.036, 0.72, 1.56);
  s.colL.scale.y = hL;
  s.colL.position.y = hL * 0.5 + 0.02;
  s.colR.scale.y = hR;
  s.colR.position.y = hR * 0.5 + 0.02;

  const colLeftHex = neutral ? 0x94a3b8 : (tL > tR ? 0xf97316 : 0x38bdf8);
  const colRightHex = neutral ? 0x94a3b8 : (tR > tL ? 0xf97316 : 0x38bdf8);
  s.colL.material.color.setHex(colLeftHex);
  s.colL.material.emissive.setHex(colLeftHex);
  s.colR.material.color.setHex(colRightHex);
  s.colR.material.emissive.setHex(colRightHex);

  // Cloud over warm rising city
  s.cloudBank.group.visible = !neutral;
  if (!neutral) {
    const warmX = goRight ? 1.48 : -1.48;
    const warmH = goRight ? hR : hL;
    s.cloudBank.group.position.set(warmX, warmH - 1.72 + 0.14, 0);
    for (const sp of s.cloudBank.sprites) {
      applySpriteDaylight(sp.material, 0xf8fafc, atmo, 0.45);
    }
  }

  // City roof hue warmth subtly reflects surface temperature
  const warmMatHex = 0x7c4a32;
  const coolMatHex = 0x3f546d;
  s.leftCity.mats.forEach((m) => m.color.setHex(neutral ? 0x475569 : (tL > tR ? warmMatHex : coolMatHex)));
  s.rightCity.mats.forEach((m) => m.color.setHex(neutral ? 0x475569 : (tR > tL ? warmMatHex : coolMatHex)));

  // Closed loop ribbons
  const lKey = `${info.surfaceFlowDir}:${Math.round(hL * 20)}:${Math.round(hR * 20)}`;
  if (lKey !== s.lastLoopKey) {
    if (neutral) {
      s.surfRibbon.visible = false;
      s.aloftRibbon.visible = false;
      s.riseRibbon.visible = false;
      s.sinkRibbon.visible = false;
    } else {
      const topY = Math.max(hL, hR) + 0.24;
      const botY = 0.26;
      const xH = goRight ? -1.18 : 1.18;
      const xL = goRight ? 1.18 : -1.18;
      updateFlowRibbon(s.surfRibbon, [[xH, botY, 0.56], [0, botY, 0.56], [xL, botY, 0.56]], 0x38bdf8, 0.16, 12);
      updateFlowRibbon(s.aloftRibbon, [[xL, topY, 0.56], [0, topY, 0.56], [xH, topY, 0.56]], 0xfb923c, 0.16, 12);
      updateFlowRibbon(s.riseRibbon, [[goRight ? 1.48 : -1.48, botY + 0.12, 0.56], [goRight ? 1.48 : -1.48, topY - 0.14, 0.56]], 0xef4444, 0.15, 10);
      updateFlowRibbon(s.sinkRibbon, [[goRight ? -1.48 : 1.48, topY - 0.14, 0.56], [goRight ? -1.48 : 1.48, botY + 0.12, 0.56]], 0x60a5fa, 0.15, 10);
    }
    s.lastLoopKey = lKey;
  }

  // Animate circulation parcels
  s.pPts.visible = !neutral;
  if (!neutral) {
    const pos = s.pGeo.attributes.position.array;
    const col = s.pGeo.attributes.color.array;
    const topY = Math.max(hL, hR) + 0.24;
    const botY = 0.26;
    const spd = 0.12 + clamp(info.windSpeedMs ?? 4, 0, 14) * 0.012;
    for (let i = 0; i < s.pCount; i += 1) {
      const u = (((i / s.pCount) + timeSec * spd) % 1 + 1) % 1;
      let x = 0; let y = botY; let r = 0.25; let g = 0.78; let b = 1.0;
      if (u < 0.30) {
        const f = u / 0.30;
        x = lerp(-1.42, 1.42, f); y = botY; r = 0.25; g = 0.78; b = 1.0;
      } else if (u < 0.50) {
        const f = (u - 0.30) / 0.20;
        x = 1.42; y = lerp(botY, topY, f); r = 0.98; g = 0.42; b = 0.26;
      } else if (u < 0.80) {
        const f = (u - 0.50) / 0.30;
        x = lerp(1.42, -1.42, f); y = topY; r = 0.98; g = 0.62; b = 0.28;
      } else {
        const f = (u - 0.80) / 0.20;
        x = -1.42; y = lerp(topY, botY, f); r = 0.45; g = 0.70; b = 1.0;
      }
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
      { baseDist: 7.5, target: [0, 0.55, 0], aspect: w / h }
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
      leftCity: projectWorldPt(-1.48, 0.14, 0.85, s.camera, rect, tmp),
      rightCity: projectWorldPt(1.48, 0.14, 0.85, s.camera, rect, tmp),
      leftTop: projectWorldPt(-1.48, hL + 0.32, 0.0, s.camera, rect, tmp),
      rightTop: projectWorldPt(1.48, hR + 0.32, 0.0, s.camera, rect, tmp),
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
    const him = smoothstep(-0.75, -2.55, x) * (0.28 + ridgeFbm2D(x * 1.4 + 2.1, z * 1.5 + 3.2, 4) * 0.46);
    return lerp(-0.22, 0.06 + him + (fbm2D(x * 0.9, z * 0.9, 3) - 0.5) * 0.06, slope);
  }
  return -0.58 + smoothstep(1.1, 0.08, x) * 0.30;
}

function initMonsoonSecScene() {
  if (monsoonSecState) return monsoonSecState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.0);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.5);
  sun.position.set(-4.0, 6.2, 4.5);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.45);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const bedY = -0.82;
  const terrain = buildHeightmapDiorama(-3.0, 3.0, -1.25, 1.25, 72, 36, monsoonHeightFn, bedY, (_x, y, _z, slope, out) => {
    if (y < -0.10) lerpColorHex([18, 42, 66], [96, 114, 108], smoothstep(-0.58, -0.10, y), out);
    else if (y > 0.56) lerpColorHex([158, 168, 180], [244, 248, 252], clamp((y - 0.56) * 4.0, 0, 1), out);
    else lerpColorHex([42, 126, 62], [118, 112, 92], clamp(slope * 1.6, 0, 1), out);
  });
  scene.add(terrain.group);

  const forestItems = [];
  for (let i = 0; i < 42 && forestItems.length < 24; i += 1) {
    const fx = lerp(-2.7, -0.35, (i * 0.6180339887) % 1);
    const fz = lerp(-1.05, 1.05, (i * 0.7548776662) % 1);
    if (monsoonHeightFn(fx, fz) > 0.38 || estimateTerrainSlope(monsoonHeightFn, fx, fz) > 0.46) continue;
    forestItems.push({ x: fx, z: fz, scale: 0.36 + (i % 4) * 0.04, color: 0xd4ecc8 });
  }
  const mForest = createInstancedForest(forestItems, { biome: 'broadleaf', heightFn: monsoonHeightFn });
  scene.add(mForest.group);

  const rippleTex = getWaterRippleTexture(3.4, 2.0);
  const oceanTop = new THREE.Mesh(
    new THREE.PlaneGeometry(3.04, 2.48, 32, 18),
    new THREE.MeshPhysicalMaterial({
      color: 0x0284c7, transparent: true, opacity: 0.82, roughness: 0.14, metalness: 0.08,
      bumpMap: rippleTex, bumpScale: 0.026, side: THREE.DoubleSide
    })
  );
  oceanTop.rotation.x = -Math.PI * 0.5;
  oceanTop.position.set(1.48, -0.02, 0);
  scene.add(oceanTop);
  const oceanVol = new THREE.Mesh(
    new THREE.BoxGeometry(2.98, 0.74, 2.44),
    new THREE.MeshStandardMaterial({ color: 0x0369a1, transparent: true, opacity: 0.30, depthWrite: false })
  );
  oceanVol.position.set(1.48, -0.41, 0);
  scene.add(oceanVol);

  const cloudBank = createLayeredPuffBank(14, (i) => ({
    x: lerp(-0.68, 0.68, i / 13),
    y: 1.56 + Math.sin(i * 2.2) * 0.10,
    z: Math.cos(i * 3.1) * 0.34,
    sx: 0.66, sy: 0.38, col: 0xdbeafe, op: 0.74
  }));
  scene.add(cloudBank.group);

  const rainSprites = [];
  const rainTex = getRainVeilTexture();
  for (let i = 0; i < 6; i += 1) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: rainTex, color: 0x7dd3fc, transparent: true, opacity: 0.44, depthWrite: false }));
    sp.position.set(lerp(-0.48, 0.48, i / 5), 0.78, Math.sin(i * 1.9) * 0.28);
    sp.scale.set(0.46, 1.32, 1);
    rainSprites.push(sp);
  }
  const rainGroup = new THREE.Group();
  rainSprites.forEach((sp) => rainGroup.add(sp));
  scene.add(rainGroup);

  const surfRibbon = createFlowRibbon(0x38bdf8, 0.030, 0.86);
  const aloftRibbon = createFlowRibbon(0xfb923c, 0.028, 0.84);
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
    for (const sp of s.cloudBank.sprites) {
      applySpriteDaylight(sp.material, 0xdbeafe, atmo, 0.42);
    }
    for (const sp of s.rainSprites) {
      applySpriteDaylight(sp.material, 0x7dd3fc, atmo, 0.40);
    }
  }

  const key = `${info.surfaceFlowDir}:${isSummer}`;
  if (key !== s.lastKey) {
    s.mForest.update(monsoonHeightFn, null, () => (isSummer ? 0xcbe8bc : 0xdcc68a));
    if (isTrans) {
      s.surfRibbon.visible = false;
      s.aloftRibbon.visible = false;
    } else if (isSummer) {
      updateFlowRibbon(s.surfRibbon, [[1.6, 0.28, 0.56], [0, 0.28, 0.56], [-1.35, 0.48, 0.56]], 0x38bdf8, 0.17, 14);
      updateFlowRibbon(s.aloftRibbon, [[-1.35, 1.82, 0.56], [0, 1.86, 0.56], [1.55, 1.65, 0.56]], 0xfb923c, 0.16, 14);
    } else {
      updateFlowRibbon(s.surfRibbon, [[-1.35, 0.48, 0.56], [0, 0.28, 0.56], [1.6, 0.28, 0.56]], 0x93c5fd, 0.17, 14);
      updateFlowRibbon(s.aloftRibbon, [[1.55, 1.80, 0.56], [0, 1.84, 0.56], [-1.35, 1.62, 0.56]], 0xfb923c, 0.16, 14);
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
      { baseDist: 7.5, target: [0, 0.45, 0], aspect: w / h }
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
      land: projectWorldPt(-1.45, 0.36, 0.85, s.camera, rect, tmp),
      sea: projectWorldPt(1.50, 0.08, 0.85, s.camera, rect, tmp),
      landTop: projectWorldPt(-1.42, 1.86, 0.0, s.camera, rect, tmp),
      seaTop: projectWorldPt(1.48, 1.86, 0.0, s.camera, rect, tmp),
      midSurface: projectWorldPt(0, 0.36, 0.56, s.camera, rect, tmp)
    }
  };
}

// =========================================================================
// 3. MODE 2B — 3D ISOBARIC PRESSURE SURFACE & 4-FORCE BASIN
// =========================================================================
let isobarState = null;

function buildBasinRig() {
  const group = new THREE.Group();

  // Muted PBR ground/ocean slab
  const baseSlab = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 0.24, 3.4),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.90, metalness: 0.06 })
  );
  baseSlab.position.set(0, -0.14, 0);
  group.add(baseSlab);

  // Translucent dynamic isobaric surface (funnel L, dome H, or tilted ramp)
  const surfGeo = new THREE.PlaneGeometry(3.2, 3.2, 28, 28);
  surfGeo.rotateX(-Math.PI * 0.5);
  surfGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(surfGeo.attributes.position.count * 3), 3));
  const surfMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.62,
    roughness: 0.36,
    metalness: 0.08,
    side: THREE.DoubleSide
  });
  const surfMesh = new THREE.Mesh(surfGeo, surfMat);
  group.add(surfMesh);

  // Contour ring lines (4 concentric rings or 4 parallel lines)
  const contourGroup = new THREE.Group();
  const contourLines = [];
  for (let i = 0; i < 4; i += 1) {
    const pts = [];
    for (let k = 0; k <= 48; k += 1) pts.push(new THREE.Vector3(0, 0.2, 0));
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(pts),
      new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.72 })
    );
    contourGroup.add(line);
    contourLines.push(line);
  }
  group.add(contourGroup);

  // Sample Air Parcel + 4/5 3D Force Vectors
  const parcel = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.085, 2),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x38bdf8, emissiveIntensity: 0.45, roughness: 0.25 })
  );
  group.add(parcel);

  const vecPgf = createSlenderVector(0xef4444, 0.026, 0.16);
  const vecCor = createSlenderVector(0x38bdf8, 0.026, 0.16);
  const vecFric = createSlenderVector(0xa78bfa, 0.024, 0.15);
  const vecWind = createSlenderVector(0x10b981, 0.030, 0.18);
  const vecCent = createSlenderVector(0xfbbf24, 0.022, 0.14);
  group.add(vecPgf, vecCor, vecFric, vecWind, vecCent);

  // Vertical weather cue (rising L cloud spiral vs subsiding H column)
  const stormClouds = createLayeredPuffBank(14, (i) => {
    const a = (i / 14) * Math.PI * 2;
    const r = 0.22 + (i % 3) * 0.22;
    return {
      x: Math.cos(a) * r,
      y: 0.92 + (i % 2) * 0.08,
      z: Math.sin(a) * r,
      sx: 0.48, sy: 0.26, col: 0xe2e8f0, op: 0.62
    };
  });
  group.add(stormClouds.group);

  const vertRibbon = createFlowRibbon(0xef4444, 0.028, 0.78);
  group.add(vertRibbon);

  // Animated 3D wind particles conforming to pressure surface
  const pCount = 72;
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  const pPts = new THREE.Points(pGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.11,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  group.add(pPts);

  const seeds = new Float32Array(pCount * 3);
  for (let i = 0; i < pCount; i += 1) {
    seeds[i * 3] = (i * 2.3999632297) % (Math.PI * 2);
    seeds[i * 3 + 1] = 0.24 + Math.sqrt((i * 0.7548776662) % 1) * 1.18;
    seeds[i * 3 + 2] = (i * 0.371) % 1;
  }

  return {
    group, surfGeo, surfMesh, contourGroup, contourLines,
    parcel, vecPgf, vecCor, vecFric, vecWind, vecCent,
    stormClouds, vertRibbon, pPts, pGeo, pCount, seeds,
    lastSurfKey: ''
  };
}

function evalPressureSurfaceY(x, z, isLow, isStraight, gradNorm) {
  if (isStraight) {
    const slope = (isLow ? -0.32 : 0.32) * (0.65 + gradNorm * 0.55);
    return clamp(0.42 + (x / 1.6) * slope, 0.06, 0.92);
  }
  const r2 = x * x + z * z;
  const amp = 0.34 + gradNorm * 0.26;
  if (isLow) return 0.62 - amp * Math.exp(-r2 / 0.82);
  return 0.18 + amp * Math.exp(-r2 / 0.82);
}

function updateBasinRig(rig, fs, opts, timeSec, atmo, rect, camera) {
  const isLow = fs.pressureCenterType === 'L';
  const isStraight = Boolean(fs.isStraightIsobars);
  const gradNorm = clamp(((fs.pressureGradHpaPer100Km ?? 1.5) - 0.5) / 3.5, 0, 1);

  // Update 3D pressure surface & contour lines when parameters change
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
      const t = clamp((y - 0.12) / 0.68, 0, 1);
      if (isLow) lerpColorHex([220, 68, 68], [56, 130, 200], t, cTmp);
      else lerpColorHex([64, 108, 168], [56, 189, 248], t, cTmp);
      col.setXYZ(i, cTmp.r, cTmp.g, cTmp.b);
    }
    pos.needsUpdate = true;
    col.needsUpdate = true;
    rig.surfGeo.computeVertexNormals();

    rig.contourGroup.visible = opts.showIso;
    if (opts.showIso) {
      for (let ci = 0; ci < rig.contourLines.length; ci += 1) {
        const line = rig.contourLines[ci];
        const lPos = line.geometry.attributes.position.array;
        const nSeg = lPos.length / 3 - 1;
        for (let k = 0; k <= nSeg; k += 1) {
          let x = 0; let z = 0;
          if (isStraight) {
            x = lerp(-1.15, 1.15, ci / 3);
            z = lerp(-1.52, 1.52, k / nSeg);
          } else {
            const rr = 0.38 + ci * 0.34;
            const ang = (k / nSeg) * Math.PI * 2;
            x = Math.cos(ang) * rr;
            z = Math.sin(ang) * rr;
          }
          const y = evalPressureSurfaceY(x, z, isLow, isStraight, gradNorm) + 0.015;
          lPos[k * 3] = x; lPos[k * 3 + 1] = y; lPos[k * 3 + 2] = z;
        }
        line.geometry.attributes.position.needsUpdate = true;
        line.material.color.setHex(opts.isDark ? 0xe2e8f0 : 0x334155);
      }
    }

    // Vertical rising / subsiding ribbon at center
    if (!isStraight) {
      if (isLow) updateFlowRibbon(rig.vertRibbon, [[0, 0.24, 0], [0, 1.05, 0]], 0xef4444, 0.16, 8);
      else updateFlowRibbon(rig.vertRibbon, [[0, 1.05, 0], [0, 0.62, 0]], 0x3b82f6, 0.16, 8);
      rig.vertRibbon.visible = true;
    } else {
      rig.vertRibbon.visible = false;
    }
    rig.lastSurfKey = sKey;
  }

  // Spiral storm clouds over L (gated by showStormClouds)
  const showCloud = Boolean(opts.showStormClouds && isLow && !isStraight && !fs.isEquatorial);
  rig.stormClouds.group.visible = showCloud;
  if (showCloud) {
    rig.stormClouds.group.rotation.y = timeSec * 0.24 * (fs.rotationSense === 'CCW' ? 1 : -1);
    for (const sp of rig.stormClouds.sprites) {
      applySpriteDaylight(sp.material, 0xe2e8f0, atmo, 0.46);
    }
  }

  // Sample air parcel & 4/5 3D Force Vectors (2D dir.x, dir.y -> 3D dir.x, 0, dir.y)
  const px = isStraight ? 0 : 0.94;
  const pz = 0;
  const py = evalPressureSurfaceY(px, pz, isLow, isStraight, gradNorm) + 0.10;
  rig.parcel.position.set(px, py, pz);

  const showF = opts.showForces;
  const f = fs.forces;
  const refMag = Math.max(f.pgf.mag, f.coriolis.mag, 1e-6);
  const vLen = (m) => clamp((m / refMag) * 0.68, 0.16, 0.85);
  const toTip = (dir, len) => [px + dir.x * len, py, pz + dir.y * len];

  const pgfTip = toTip(f.pgf.dir, vLen(f.pgf.mag));
  const corTip = toTip(f.coriolis.dir, vLen(f.coriolis.mag));
  const fricTip = toTip(f.friction.dir, vLen(f.friction.mag));
  const windTip = toTip(fs.windDir, 0.82);
  const centTip = toTip(f.centripetal.dir, vLen(f.centripetal.mag));

  if (showF) {
    setSlenderVector(rig.vecPgf, px, py, pz, pgfTip[0], pgfTip[1], pgfTip[2], 0xef4444);
    if (!fs.isEquatorial && f.coriolis.mag > 1e-7) {
      setSlenderVector(rig.vecCor, px, py, pz, corTip[0], corTip[1], corTip[2], 0x38bdf8);
    } else rig.vecCor.visible = false;
    if (f.friction.mag > 1e-7) {
      setSlenderVector(rig.vecFric, px, py, pz, fricTip[0], fricTip[1], fricTip[2], 0xa78bfa);
    } else rig.vecFric.visible = false;
    setSlenderVector(rig.vecWind, px, py, pz, windTip[0], windTip[1], windTip[2], 0x10b981);
    if (!isStraight && !fs.isEquatorial && f.centripetal.mag > 1e-7) {
      setSlenderVector(rig.vecCent, px, py, pz, centTip[0], centTip[1], centTip[2], 0xfbbf24);
    } else rig.vecCent.visible = false;
  } else {
    rig.vecPgf.visible = rig.vecCor.visible = rig.vecFric.visible = rig.vecWind.visible = rig.vecCent.visible = false;
  }

  // Animated 3D wind particles following pressure-surface field
  const posArr = rig.pGeo.attributes.position.array;
  const colArr = rig.pGeo.attributes.color.array;
  const tangSign = fs.rotationSense === 'CCW' ? 1 : (fs.rotationSense === 'CW' ? -1 : 0);
  const crossRad = (fs.crossIsobarDeg ?? 0) * (Math.PI / 180);
  for (let i = 0; i < rig.pCount; i += 1) {
    let x = 0; let z = 0;
    if (isStraight) {
      const colFrac = (i % 6) / 5;
      x = lerp(-1.12, 1.12, colFrac);
      const dirZ = fs.windDir.y >= 0 ? 1 : -1;
      const u = (((Math.floor(i / 6) / 12) + timeSec * 0.22) % 1 + 1) % 1;
      z = lerp(-1.42, 1.42, dirZ > 0 ? u : 1 - u);
    } else {
      const a0 = rig.seeds[i * 3];
      const r0 = rig.seeds[i * 3 + 1];
      const l0 = rig.seeds[i * 3 + 2];
      const u = ((l0 + timeSec * 0.26) % 1 + 1) % 1;
      const ang = a0 + tangSign * u * 1.65;
      const rad = clamp(r0 + (isLow ? -1 : 1) * Math.sin(crossRad) * u * 0.42, 0.20, 1.48);
      x = Math.cos(ang) * rad;
      z = Math.sin(ang) * rad;
    }
    const y = evalPressureSurfaceY(x, z, isLow, isStraight, gradNorm) + 0.06;
    posArr[i * 3] = x; posArr[i * 3 + 1] = y; posArr[i * 3 + 2] = z;
    if (isLow) { colArr[i * 3] = 0.43; colArr[i * 3 + 1] = 0.90; colArr[i * 3 + 2] = 0.72; }
    else { colArr[i * 3] = 0.49; colArr[i * 3 + 1] = 0.83; colArr[i * 3 + 2] = 0.99; }
  }
  rig.pGeo.attributes.position.needsUpdate = true;
  rig.pGeo.attributes.color.needsUpdate = true;

  // Project key anchors using basin's world transform
  rig.group.updateMatrixWorld(true);
  const projLocal = (lx, ly, lz) => {
    const v = new THREE.Vector3(lx, ly, lz).applyMatrix4(rig.group.matrixWorld);
    return projectWorldPt(v.x, v.y, v.z, camera, rect, new THREE.Vector3());
  };
  return {
    center: projLocal(0, evalPressureSurfaceY(0, 0, isLow, isStraight, gradNorm) + 0.14, 0),
    parcel: projLocal(px, py, pz),
    pgfTip: projLocal(pgfTip[0], pgfTip[1], pgfTip[2]),
    corTip: projLocal(corTip[0], corTip[1], corTip[2]),
    fricTip: projLocal(fricTip[0], fricTip[1], fricTip[2]),
    windTip: projLocal(windTip[0], windTip[1], windTip[2]),
    topWeather: projLocal(0, isLow ? 1.15 : 1.05, 0)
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
    s.basinA.group.position.set(-1.82, 0, 0);
    s.basinA.group.scale.setScalar(0.62);
    s.basinA.group.visible = true;
    s.basinB.group.position.set(1.82, 0, 0);
    s.basinB.group.scale.setScalar(0.62);
    s.basinB.group.visible = true;
  } else {
    s.basinA.group.position.set(0, 0, 0);
    s.basinA.group.scale.setScalar(1.0);
    s.basinA.group.visible = true;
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
      cameraOpts.isobarYawDeg ?? cameraOpts.yawDeg ?? -14,
      cameraOpts.isobarPitchDeg ?? cameraOpts.pitchDeg ?? 34,
      cameraOpts.isobarZoom ?? cameraOpts.zoom ?? 1.0,
      { baseDist: isDual ? 8.1 : 6.7, target: [0, 0.25, 0], aspect: w / h }
    );
    basinAnchors.push(updateBasinRig(s.basinA, isDual ? windData.fsNH : windData.fs, opts, timeSec, atmo, rect, s.camera));
    if (isDual) {
      basinAnchors.push(updateBasinRig(s.basinB, windData.fsSH, opts, timeSec, atmo, rect, s.camera));
    }
    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);
  } finally {
    renderer.toneMapping = prevToneMapping;
    renderer.toneMappingExposure = prevExposure;
  }

  return { rendered: true, basins: basinAnchors };
}

export function disposeMode2Dioramas3D() {
  if (citiesState) {
    disposeObjectTree(citiesState.scene);
    citiesState = null;
  }
  if (monsoonSecState) {
    disposeObjectTree(monsoonSecState.scene);
    monsoonSecState.rippleTex?.dispose?.();
    monsoonSecState = null;
  }
  if (isobarState) {
    disposeObjectTree(isobarState.scene);
    isobarState = null;
  }
}

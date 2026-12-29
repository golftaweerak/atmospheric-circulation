/**
 * Atmospheric Circulation Phase 2 — Mode 1 Lazy 3D PBR Dioramas
 *   1B: Surface Albedo & Energy Budget (snow, forest, desert, asphalt/urban, ocean)
 *   1C: Vertical Atmosphere Column (0–120 km) + 3D T(z) Ribbon + Altitude Probe Plane
 * Strict Guardrails:
 *   - Shares the single WebGL2 renderer owned by diorama-core.js (zero extra contexts)
 *   - Lazy singleton init on first 3D frame only (zero startup cost)
 *   - Zero internal rAF / setAnimationLoop (Zero-Idle-GPU)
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
  computeTimeOfDayAtmosphere,
  applyTimeOfDayAtmosphere,
  createInstancedForest,
  estimateTerrainSlope
} from '../../share/realworld/diorama-core.js?v=10';
import {
  HOMOSPHERE_TOP_KM,
  computeAtmosphereTemperatureC
} from '../core/physics-radiation.js?v=39';

const _spriteColTmp = new THREE.Color();
const _spriteNightCol = new THREE.Color(0x334b70);
const _spriteTwiCol = new THREE.Color(0xfdba74);
function applySpriteDaylight(mat, baseHex, atmo, nightFloor = 0.36) {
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

function makeAsphaltRoadTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#262d38';
  g.fillRect(0, 0, 512, 256);
  // Subtle aggregate grain
  for (let i = 0; i < 1400; i += 1) {
    const x = (i * 73) % 512;
    const y = (i * 137) % 256;
    g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    g.fillRect(x, y, 2, 2);
  }
  // Curb shoulders
  g.fillStyle = '#475569';
  g.fillRect(0, 0, 512, 24);
  g.fillRect(0, 232, 512, 24);
  // Center dashed lane line
  g.fillStyle = '#eab308';
  for (let x = 16; x < 512; x += 64) {
    g.fillRect(x, 124, 34, 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// =========================================================================
// 1. MODE 1B — 3D SURFACE ALBEDO & RADIATION BUDGET DIORAMA
// =========================================================================
let albedoState = null;

function initAlbedoScene() {
  if (albedoState) return albedoState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.0);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.55);
  sun.position.set(-4.5, 6.2, 4.0);
  const rim = new THREE.DirectionalLight(0x7dd3fc, 0.45);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const bedY = -0.52;
  const x0 = -2.6;
  const x1 = 2.6;
  const z0 = -1.45;
  const z1 = 1.45;
  const surfGroups = {};

  // --- SNOW ---
  const snowH = (x, z) => 0.04 + ridgeFbm2D(x * 0.85 + 3.2, z * 0.85 + 1.4, 4) * 0.24 * smoothstep(0.35, 1.8, Math.abs(x));
  const snowDio = buildHeightmapDiorama(x0, x1, z0, z1, 56, 36, snowH, bedY, (_x, y, _z, slope, out) => {
    lerpColorHex([198, 218, 240], [244, 248, 252], clamp((y - 0.02) * 3.0 + (1 - slope) * 0.4, 0, 1), out);
  });
  surfGroups.snow = snowDio.group;
  scene.add(snowDio.group);

  // --- FOREST / CROPLAND ---
  const forestH = (x, z) => {
    const hill = smoothstep(0.75, 2.2, Math.abs(x)) * (0.14 + fbm2D(x * 0.9 + 1.2, z * 0.9 + 2.6, 4) * 0.20);
    return 0.02 + hill + (fbm2D(x * 0.7, z * 0.7, 3) - 0.5) * 0.05;
  };
  const forestDio = buildHeightmapDiorama(x0, x1, z0, z1, 56, 36, forestH, bedY, (x, y, _z, _s, out) => {
    const clear = smoothstep(0.5, 1.5, Math.abs(x));
    lerpColorHex([56, 134, 62], [32, 108, 52], clamp(clear * 0.65 + y * 1.4, 0, 1), out);
  });
  const forestItems = [];
  for (let i = 0; i < 64 && forestItems.length < 34; i += 1) {
    const fx = lerp(-2.35, 2.35, (i * 0.6180339887) % 1);
    const fz = lerp(-1.22, 1.22, (i * 0.7548776662) % 1);
    if (Math.abs(fx) < 0.78 && Math.abs(fz) < 0.72) continue;
    if (estimateTerrainSlope(forestH, fx, fz) > 0.48) continue;
    forestItems.push({
      x: fx,
      z: fz,
      scale: 0.42 + (forestItems.length % 4) * 0.055,
      scaleYMult: 0.92 + (forestItems.length % 3) * 0.08,
      color: [0xdcefd4, 0xc8e4c4, 0xe6f0c8, 0xb6dab2][forestItems.length % 4]
    });
  }
  const fForest = createInstancedForest(forestItems, { biome: 'broadleaf', heightFn: forestH });
  forestDio.group.add(fForest.group);
  surfGroups.forest = forestDio.group;
  scene.add(forestDio.group);

  // --- DESERT ---
  const desertH = (x, z) => {
    const dune = Math.sin(x * 1.85 + z * 0.75) * 0.11 + ridgeFbm2D(x * 0.75 + 5.1, z * 0.8 + 2.3, 4) * 0.22;
    return 0.01 + dune * smoothstep(0.25, 1.5, Math.hypot(x, z));
  };
  const desertDio = buildHeightmapDiorama(x0, x1, z0, z1, 56, 36, desertH, bedY, (_x, y, _z, slope, out) => {
    lerpColorHex([218, 168, 92], [176, 118, 56], clamp(slope * 1.6 + (0.14 - y) * 1.8, 0, 1), out);
  });
  const scrubItems = [];
  for (let i = 0; i < 20 && scrubItems.length < 10; i += 1) {
    const sx = lerp(-2.25, 2.25, (i * 0.7548776662) % 1);
    const sz = lerp(-1.18, 1.18, (i * 0.6180339887) % 1);
    if (Math.abs(sx) < 0.85) continue;
    scrubItems.push({ x: sx, z: sz, scale: 0.34 + (i % 3) * 0.05, color: 0xbfd08c });
  }
  desertDio.group.add(createInstancedForest(scrubItems, { biome: 'scrub', heightFn: desertH }).group);
  surfGroups.desert = desertDio.group;
  scene.add(desertDio.group);

  // --- ASPHALT / URBAN ---
  const urbanGroup = new THREE.Group();
  const urbanSlab = new THREE.Mesh(
    new THREE.BoxGeometry(x1 - x0, Math.abs(bedY) + 0.02, z1 - z0),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.88, metalness: 0.08 })
  );
  urbanSlab.position.set(0, (bedY + 0.02) * 0.5, 0);
  urbanGroup.add(urbanSlab);
  const roadTex = makeAsphaltRoadTexture();
  const roadMat = new THREE.MeshStandardMaterial({
    color: roadTex ? 0xffffff : 0x1e293b,
    map: roadTex || null,
    roughness: 0.90,
    metalness: 0.06
  });
  const roadMesh = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 - 0.08, 1.32), roadMat);
  roadMesh.rotation.x = -Math.PI * 0.5;
  roadMesh.position.set(0, 0.026, 0);
  urbanGroup.add(roadMesh);
  // Grounded PBR buildings flanking the road corridor (embedded below terrain surface)
  const bldgSpecs = [
    [-2.05, -0.98, 0.52, 0.72, 0.44, 0x475569],
    [-1.42, -1.04, 0.44, 0.98, 0.42, 0x3b485b],
    [-0.86, -1.02, 0.46, 0.56, 0.40, 0x64748b],
    [1.12, -1.02, 0.50, 0.84, 0.42, 0x475569],
    [1.76, -1.00, 0.58, 1.12, 0.46, 0x334155],
    [2.26, -0.96, 0.38, 0.62, 0.38, 0x526072],
    [-1.88, 1.02, 0.54, 0.48, 0.38, 0x475569],
    [1.68, 1.02, 0.48, 0.54, 0.38, 0x475569]
  ];
  for (const [bx, bz, bw, bh, bd, col] of bldgSpecs) {
    const bm = new THREE.Mesh(
      new THREE.BoxGeometry(bw, bh + 0.14, bd),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.72, metalness: 0.18 })
    );
    bm.position.set(bx, (bh - 0.14) * 0.5, bz);
    urbanGroup.add(bm);
  }
  const streetTrees = createInstancedForest([
    { x: -1.32, z: 0.96, scale: 0.34, color: 0xcbe6c0 },
    { x: -0.90, z: 0.96, scale: 0.30, color: 0xd8eec8 },
    { x: 1.05, z: 0.96, scale: 0.32, color: 0xcbe6c0 }
  ], { biome: 'broadleaf', heightFn: () => 0.02 });
  urbanGroup.add(streetTrees.group);
  surfGroups.asphalt = urbanGroup;
  scene.add(urbanGroup);

  // --- OCEAN ---
  const oceanGroup = new THREE.Group();
  const seabed = buildHeightmapDiorama(x0, x1, z0, z1, 40, 28, (x, z) => -0.34 + fbm2D(x * 0.8, z * 0.8, 3) * 0.09, bedY, (_x, y, _z, _s, out) => {
    lerpColorHex([14, 34, 58], [32, 74, 102], clamp((y + 0.38) * 3.0, 0, 1), out);
  });
  oceanGroup.add(seabed.group);
  const rippleTex = getWaterRippleTexture(4.0, 2.4);
  const oceanTopMat = new THREE.MeshPhysicalMaterial({
    color: 0x0284c7,
    transparent: true,
    opacity: 0.84,
    roughness: 0.14,
    metalness: 0.10,
    clearcoat: 0.65,
    clearcoatRoughness: 0.12,
    bumpMap: rippleTex,
    bumpScale: 0.026,
    side: THREE.DoubleSide
  });
  const oceanTop = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 - 0.02, z1 - z0 - 0.02, 32, 20), oceanTopMat);
  oceanTop.rotation.x = -Math.PI * 0.5;
  oceanTop.position.set(0, 0.02, 0);
  oceanGroup.add(oceanTop);
  const oceanVol = new THREE.Mesh(
    new THREE.BoxGeometry(x1 - x0 - 0.06, 0.32, z1 - z0 - 0.06),
    new THREE.MeshStandardMaterial({ color: 0x0369a1, transparent: true, opacity: 0.34, depthWrite: false })
  );
  oceanVol.position.set(0, -0.15, 0);
  oceanGroup.add(oceanVol);
  surfGroups.ocean = oceanGroup;
  scene.add(oceanGroup);

  // --- Cloud Layer & Aerosol Haze ---
  const cloudBank = createLayeredPuffBank(22, (i, n) => {
    const u = i / Math.max(1, n - 1);
    return {
      x: lerp(-1.55, 1.55, u) + (Math.sin(i * 4.7) * 0.14),
      y: 1.72 + Math.sin(i * 2.9) * 0.12,
      z: (Math.cos(i * 3.1) * 0.42),
      sx: 0.68 + (i % 3) * 0.14,
      sy: 0.40 + (i % 2) * 0.10,
      col: 0xf1f5f9,
      op: 0.42
    };
  });
  scene.add(cloudBank.group);

  const aerosolGroup = new THREE.Group();
  const hazeTex = getCloudPuffTexture();
  const aerosolSprites = [];
  for (let i = 0; i < 10; i += 1) {
    const mat = new THREE.SpriteMaterial({
      map: hazeTex,
      color: 0xd6d3d1,
      transparent: true,
      opacity: 0.12,
      depthWrite: false
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(lerp(-2.0, 2.0, i / 9), 0.72 + (i % 2) * 0.22, Math.sin(i * 2.1) * 0.48);
    sp.scale.set(1.55, 0.48, 1);
    aerosolGroup.add(sp);
    aerosolSprites.push(sp);
  }
  scene.add(aerosolGroup);

  // --- Sun Sprite & Radiation Beams ---
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowDotTexture(),
    color: 0xfef08a,
    transparent: true,
    opacity: 0.96,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  sunSprite.scale.set(0.86, 0.86, 1);
  scene.add(sunSprite);

  const inBeam = createFlowRibbon(0xf59e0b, 0.042, 0.82);
  const refBeam = createFlowRibbon(0xe2e8f0, 0.032, 0.78);
  const cloudRefBeam = createFlowRibbon(0xcbd5e1, 0.025, 0.72);
  const absorbVec = createSlenderVector(0xef4444, 0.032, 0.20);
  scene.add(inBeam, refBeam, cloudRefBeam, absorbVec);

  // Glowing surface absorption patch scaled by (1 - alpha)
  const absorbPatch = new THREE.Mesh(
    new THREE.RingGeometry(0.06, 0.56, 32),
    new THREE.MeshBasicMaterial({
      color: 0xf97316,
      transparent: true,
      opacity: 0.35,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    })
  );
  absorbPatch.rotation.x = -Math.PI * 0.5;
  absorbPatch.position.set(0, 0.048, 0);
  scene.add(absorbPatch);

  // Animated photon pulse particles along incoming & reflected beams
  const photonCount = 16;
  const photonGeo = new THREE.BufferGeometry();
  photonGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(photonCount * 3), 3));
  photonGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(photonCount * 3), 3));
  const photonMat = new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.19,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const photonPts = new THREE.Points(photonGeo, photonMat);
  scene.add(photonPts);

  albedoState = {
    scene, camera, lights: { hemi, sun, rim },
    surfGroups, oceanTopMat, rippleTex,
    cloudBank, aerosolSprites, sunSprite,
    inBeam, refBeam, cloudRefBeam, absorbVec, absorbPatch,
    photonPts, photonGeo, photonCount,
    roadTex, lastSurfaceId: '', lastBeamKey: ''
  };
  return albedoState;
}

export function renderAlbedoDiorama3D(ctx, rect, bud, state = {}, cameraOpts = {}, timeSec = 0, renderOpts = {}) {
  if (typeof document === 'undefined') return { rendered: false };
  const renderer = getSharedWebGLRenderer();
  if (!renderer) return { rendered: false };

  const s = initAlbedoScene();
  const isDark = renderOpts.isDark !== false;
  const dpr = Math.max(1, Math.min(2, renderOpts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));
  const surfId = bud?.surface?.id && s.surfGroups[bud.surface.id] ? bud.surface.id : 'forest';

  // Toggle active surface group
  for (const [k, grp] of Object.entries(s.surfGroups)) {
    grp.visible = k === surfId;
  }

  // Solar geometry (exact specular θ_i = θ_r)
  const altDeg = clamp(bud?.solarAltDeg ?? 62, 5, 90);
  const altR = altDeg * (Math.PI / 180);
  const surfY = 0.04;
  const rayLen = 2.75;
  const inX = -Math.cos(altR) * rayLen;
  const inY = surfY + Math.sin(altR) * rayLen;
  const refLen = rayLen * clamp(0.32 + (bud?.surfaceAlbedo ?? 0.16) * 0.68, 0.32, 1.0);
  const refX = Math.cos(altR) * refLen;
  const refY = surfY + Math.sin(altR) * refLen;

  // Dynamic daylight tied loosely to solar elevation
  const pseudoHour = clamp(6.2 + (altDeg / 90) * 5.8, 6.2, 12.2);
  const atmo = applyTimeOfDayAtmosphere(s.lights, pseudoHour, isDark);
  s.sunSprite.position.set(inX, inY, 0);

  // Subtle ocean ripple animation + grazing specular response
  if (surfId === 'ocean') {
    s.rippleTex.offset.x = (timeSec * 0.03) % 1;
    s.rippleTex.offset.y = (timeSec * 0.018) % 1;
    s.oceanTopMat.roughness = lerp(0.06, 0.24, altDeg / 90);
  }

  // Cloud & aerosol layers
  const cloudCov = clamp(state.cloudCoverPct ?? 20, 0, 100) / 100;
  const aeroCov = clamp(state.aerosolPct ?? 10, 0, 100) / 100;
  s.cloudBank.group.visible = cloudCov > 0.04;
  for (let i = 0; i < s.cloudBank.sprites.length; i += 1) {
    const sp = s.cloudBank.sprites[i];
    const vis = i < Math.ceil(cloudCov * s.cloudBank.sprites.length);
    sp.visible = vis;
    if (vis) {
      sp.material.opacity = clamp(0.24 + cloudCov * 0.56, 0.2, 0.82);
      applySpriteDaylight(sp.material, cloudCov > 0.7 ? 0xcbd5e1 : 0xf8fafc, atmo, 0.42);
    }
  }
  for (const sp of s.aerosolSprites) {
    sp.visible = aeroCov > 0.03;
    sp.material.opacity = aeroCov * 0.30;
    applySpriteDaylight(sp.material, 0xd6d3d1, atmo, 0.35);
  }

  // Rebuild beams only when parameters change
  const beamKey = `${Math.round(altDeg)}:${Math.round((bud?.surfaceAlbedo ?? 0.16) * 100)}:${Math.round(cloudCov * 100)}:${Math.round(bud?.surfaceAbsorbPct ?? 50)}`;
  if (beamKey !== s.lastBeamKey) {
    const reachFrac = clamp(1 - (bud?.atmReflectPct ?? 0) / 100, 0.28, 1.0);
    updateFlowRibbon(
      s.inBeam,
      [[inX, inY, 0], [inX * 0.5, (inY + surfY) * 0.5, 0], [0, surfY + 0.02, 0]],
      0xf59e0b,
      0.20,
      14,
      0.028 + reachFrac * 0.026
    );
    s.inBeam.userData.mat.opacity = 0.42 + reachFrac * 0.46;

    const alpha = clamp(bud?.surfaceAlbedo ?? 0.16, 0.04, 0.92);
    updateFlowRibbon(
      s.refBeam,
      [[0.02, surfY + 0.02, 0], [refX * 0.5, (surfY + refY) * 0.5, 0], [refX, refY, 0]],
      isDark ? 0xe2e8f0 : 0x334155,
      0.16,
      14,
      0.018 + alpha * 0.036
    );
    s.refBeam.userData.mat.opacity = clamp(0.28 + alpha * 0.64, 0.28, 0.92);

    if (cloudCov > 0.06) {
      const cLen = 1.05 + clamp(bud?.atmReflectPct ?? 0, 0, 80) * 0.012;
      const cx0 = -0.15;
      const cy0 = 1.72;
      updateFlowRibbon(
        s.cloudRefBeam,
        [[cx0, cy0, 0], [cx0 + Math.cos(altR) * cLen * 0.5, cy0 + Math.sin(altR) * cLen * 0.5, 0], [cx0 + Math.cos(altR) * cLen, cy0 + Math.sin(altR) * cLen, 0]],
        isDark ? 0xe2e8f0 : 0x475569,
        0.13,
        10,
        0.016 + cloudCov * 0.018
      );
      s.cloudRefBeam.visible = true;
    } else {
      s.cloudRefBeam.visible = false;
    }
    const absFrac = clamp((bud?.surfaceAbsorbPct ?? 50) / 100, 0.05, 0.95);
    setSlenderVector(s.absorbVec, 0, surfY + 0.06, 0, 0, -0.44 - absFrac * 0.28, 0, 0xef4444);
    s.absorbPatch.scale.setScalar(0.55 + absFrac * 0.95);
    s.absorbPatch.material.opacity = 0.14 + absFrac * 0.42;
    s.lastBeamKey = beamKey;
  }

  // Animate photons along incoming (0..9) & reflected (10..15)
  const pArr = s.photonGeo.attributes.position.array;
  const cArr = s.photonGeo.attributes.color.array;
  const phase = (timeSec * 0.44) % 1;
  for (let i = 0; i < 10; i += 1) {
    const f = (phase + i / 10) % 1;
    pArr[i * 3] = lerp(inX, 0, f);
    pArr[i * 3 + 1] = lerp(inY, surfY, f);
    pArr[i * 3 + 2] = 0;
    cArr[i * 3] = 1.0; cArr[i * 3 + 1] = 0.86; cArr[i * 3 + 2] = 0.32;
  }
  const showRef = (bud?.surfaceAlbedo ?? 0.16) > 0.04;
  for (let i = 0; i < 6; i += 1) {
    const idx = 10 + i;
    const f = (phase + i / 6) % 1;
    pArr[idx * 3] = showRef ? lerp(0, refX, f) : 0;
    pArr[idx * 3 + 1] = showRef ? lerp(surfY, refY, f) : -99;
    pArr[idx * 3 + 2] = 0;
    cArr[idx * 3] = 0.92; cArr[idx * 3 + 1] = 0.96; cArr[idx * 3 + 2] = 1.0;
  }
  s.photonGeo.attributes.position.needsUpdate = true;
  s.photonGeo.attributes.color.needsUpdate = true;

  const prevToneMapping = renderer.toneMapping;
  const prevExposure = renderer.toneMappingExposure;
  try {
    setSharedRendererSize(w, h, dpr);
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
    positionOrbitCamera(
      s.camera,
      cameraOpts.albedoYawDeg ?? cameraOpts.yawDeg ?? -14,
      cameraOpts.albedoPitchDeg ?? cameraOpts.pitchDeg ?? 18,
      cameraOpts.albedoZoom ?? cameraOpts.zoom ?? 1.0,
      { baseDist: 7.1, target: [0, 0.72, 0], aspect: w / h }
    );
    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);
  } finally {
    renderer.toneMapping = prevToneMapping;
    renderer.toneMappingExposure = prevExposure;
  }

  const tmp = new THREE.Vector3();
  const cRefTip = [
    -0.15 + Math.cos(altR) * (1.05 + clamp(bud?.atmReflectPct ?? 0, 0, 80) * 0.012),
    1.72 + Math.sin(altR) * (1.05 + clamp(bud?.atmReflectPct ?? 0, 0, 80) * 0.012),
    0
  ];
  return {
    rendered: true,
    anchors: {
      hit: projectWorldPt(0.05, surfY - 0.16, 0.1, s.camera, rect, tmp),
      reflectedTip: projectWorldPt(refX, refY, 0, s.camera, rect, tmp),
      cloudRefTip: projectWorldPt(cRefTip[0], cRefTip[1], 0, s.camera, rect, tmp),
      incomingMid: projectWorldPt(inX * 0.52, (inY + surfY) * 0.52, 0, s.camera, rect, tmp),
      aerosolPos: projectWorldPt(-1.75, 0.78, 0.3, s.camera, rect, tmp)
    }
  };
}

// =========================================================================
// 2. MODE 1C — 3D VERTICAL ATMOSPHERE COLUMN (0–120 KM) + T(z) RIBBON
// =========================================================================
let atmoColState = null;

function yOfKm3D(km) {
  return -1.75 + (clamp(km, 0, 120) / 120) * 3.50;
}

function xOfTemp3D(tempC) {
  return 0.42 + ((clamp(tempC, -100, 200) + 100) / 300) * 1.72;
}

function initAtmoColScene() {
  if (atmoColState) return atmoColState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xc7d2fe, 0x0f172a, 1.05);
  const sun = new THREE.DirectionalLight(0xf8fafc, 1.35);
  sun.position.set(-4.0, 5.2, 5.0);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.55);
  rim.position.set(4.0, 2.0, -4.5);
  scene.add(hemi, sun, rim);

  // Base terrain plateau (0 km) with Everest-scale peak + foothills forest
  const colCx = -0.68;
  const baseY = yOfKm3D(0);
  const baseHeightFn = (x, z) => {
    const dPeak = Math.hypot((x - (colCx - 0.18)) * 1.6, (z + 0.08) * 1.8);
    const everest = Math.max(0, 1 - dPeak * 1.35) * 0.256; // 8.8 km proportional
    const rough = ridgeFbm2D(x * 2.4 + 1.1, z * 2.4 + 3.2, 3) * 0.05;
    return baseY + 0.015 + everest + rough * smoothstep(0.65, 0.1, dPeak);
  };
  const baseDio = buildHeightmapDiorama(colCx - 0.88, colCx + 0.88, -0.78, 0.78, 36, 30, baseHeightFn, baseY - 0.24, (_x, y, _z, slope, out) => {
    if (y > baseY + 0.18) lerpColorHex([168, 182, 198], [244, 248, 252], clamp((y - (baseY + 0.18)) * 12, 0, 1), out);
    else lerpColorHex([34, 114, 62], [116, 118, 112], clamp(slope * 1.8, 0, 1), out);
  });
  const baseTrees = [];
  for (let i = 0; i < 20; i += 1) {
    const tx = lerp(colCx - 0.72, colCx + 0.72, (i * 0.6180339887) % 1);
    const tz = lerp(-0.56, 0.56, (i * 0.7548776662) % 1);
    if (baseHeightFn(tx, tz) > baseY + 0.08) continue;
    baseTrees.push({ x: tx, z: tz, scale: 0.22 + (i % 3) * 0.03, color: 0xc8e6be });
  }
  baseDio.group.add(createInstancedForest(baseTrees, { biome: 'broadleaf', heightFn: baseHeightFn }).group);
  scene.add(baseDio.group);

  // Translucent atmospheric column shell (4 layered slabs)
  const colW = 1.48;
  const colD = 1.18;
  const makeBandBox = (colorHex, op) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(colW, 1, colD),
      new THREE.MeshStandardMaterial({
        color: colorHex,
        emissive: colorHex,
        emissiveIntensity: 0.10,
        transparent: true,
        opacity: op,
        roughness: 0.4,
        depthWrite: false,
        side: THREE.DoubleSide
      })
    );
    m.position.set(colCx, 0, 0);
    scene.add(m);
    return m;
  };
  const tropoBox = makeBandBox(0x38bdf8, 0.18);
  const stratoBox = makeBandBox(0x0ea5e9, 0.12);
  const mesoBox = makeBandBox(0x3b82f6, 0.10);
  const thermoBox = makeBandBox(0x312e81, 0.16);

  // Ozone layer slab (20–35 km)
  const ozoneBand = new THREE.Mesh(
    new THREE.BoxGeometry(colW + 0.04, yOfKm3D(35) - yOfKm3D(20), colD + 0.04),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.42,
      transparent: true,
      opacity: 0.28,
      depthWrite: false
    })
  );
  ozoneBand.position.set(colCx, (yOfKm3D(20) + yOfKm3D(35)) * 0.5, 0);
  scene.add(ozoneBand);

  // Mesopause band (80–85 km)
  const mesoPauseBand = new THREE.Mesh(
    new THREE.BoxGeometry(colW + 0.04, yOfKm3D(85) - yOfKm3D(80), colD + 0.04),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0ea5e9,
      emissiveIntensity: 0.28,
      transparent: true,
      opacity: 0.20,
      depthWrite: false
    })
  );
  mesoPauseBand.position.set(colCx, (yOfKm3D(80) + yOfKm3D(85)) * 0.5, 0);
  scene.add(mesoPauseBand);

  // Homopause / Turbopause border ring (~90 km)
  const homoLinePts = [
    new THREE.Vector3(colCx - colW * 0.52, yOfKm3D(HOMOSPHERE_TOP_KM), -colD * 0.52),
    new THREE.Vector3(colCx + colW * 0.52, yOfKm3D(HOMOSPHERE_TOP_KM), -colD * 0.52),
    new THREE.Vector3(colCx + colW * 0.52, yOfKm3D(HOMOSPHERE_TOP_KM), colD * 0.52),
    new THREE.Vector3(colCx - colW * 0.52, yOfKm3D(HOMOSPHERE_TOP_KM), colD * 0.52),
    new THREE.Vector3(colCx - colW * 0.52, yOfKm3D(HOMOSPHERE_TOP_KM), -colD * 0.52)
  ];
  const homoRing = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(homoLinePts),
    new THREE.LineDashedMaterial({ color: 0xfbbf24, dashSize: 0.10, gapSize: 0.06, transparent: true, opacity: 0.92 })
  );
  homoRing.computeLineDistances();
  scene.add(homoRing);

  // Troposphere flat-topped clouds capped at live tropopause
  const tropoClouds = createLayeredPuffBank(8, (i) => ({
    x: colCx + lerp(-0.46, 0.46, i / 7),
    y: yOfKm3D(8),
    z: Math.sin(i * 2.3) * 0.24,
    sx: 0.38,
    sy: 0.16,
    col: 0xf1f5f9,
    op: 0.72
  }));
  scene.add(tropoClouds.group);

  // Stratosphere weather balloon (IcosahedronGeometry + slender tether)
  const balloon = new THREE.Group();
  const bBody = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.085, 2),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.05 })
  );
  const bBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.04, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 })
  );
  bBox.position.set(0, -0.17, 0);
  const tether = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.07, 0), new THREE.Vector3(0, -0.16, 0)]),
    new THREE.LineBasicMaterial({ color: 0x94a3b8 })
  );
  balloon.add(bBody, bBox, tether);
  balloon.position.set(colCx + 0.32, yOfKm3D(26), 0.18);
  scene.add(balloon);

  // Mesosphere meteor streak (~80 km)
  const meteorGeo = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(colCx - 0.35, yOfKm3D(81), 0.20),
    new THREE.Vector3(colCx + 0.18, yOfKm3D(72), 0.20)
  ]);
  const meteorLine = new THREE.Line(meteorGeo, new THREE.LineBasicMaterial({ color: 0xfef08a, transparent: true, opacity: 0.85 }));
  const meteorHead = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowDotTexture(),
    color: 0xfef08a,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  meteorHead.scale.set(0.24, 0.24, 1);
  scene.add(meteorLine, meteorHead);

  // Thermosphere aurora curtains (96–116 km)
  const auroraGeo = new THREE.PlaneGeometry(1.18, 0.56, 20, 1);
  const auroraMat = new THREE.MeshBasicMaterial({
    color: 0x34d399,
    transparent: true,
    opacity: 0.38,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  });
  const auroraMesh = new THREE.Mesh(auroraGeo, auroraMat);
  auroraMesh.position.set(colCx, yOfKm3D(105), 0.06);
  scene.add(auroraMesh);
  const auroraBasePos = new Float32Array(auroraGeo.attributes.position.array);

  // 3D Temperature Profile Axes & Curves (right side x in [0.42, 2.14])
  const axisMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.55 });
  const axisPts = [
    new THREE.Vector3(0.42, yOfKm3D(120), 0),
    new THREE.Vector3(0.42, yOfKm3D(0), 0),
    new THREE.Vector3(2.14, yOfKm3D(0), 0)
  ];
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(axisPts), axisMat));

  // Faint standard atmosphere reference curve
  const stdPts = [];
  for (let km = 0; km <= 120; km += 3) {
    stdPts.push(new THREE.Vector3(xOfTemp3D(computeAtmosphereTemperatureC(km)), yOfKm3D(km), -0.02));
  }
  const stdCurve = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(stdPts),
    new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.08, gapSize: 0.06, transparent: true, opacity: 0.58 })
  );
  stdCurve.computeLineDistances();
  scene.add(stdCurve);

  // Live T(z) ribbon tube
  const liveCurveMesh = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({
      color: 0xfb7185,
      emissive: 0xe11d48,
      emissiveIntensity: 0.42,
      roughness: 0.28,
      metalness: 0.1
    })
  );
  scene.add(liveCurveMesh);

  // Interactive Altitude Probe Plane spanning column & T(z) curve
  const probePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3.68, 1.24),
    new THREE.MeshStandardMaterial({
      color: 0x10b981,
      emissive: 0x059669,
      emissiveIntensity: 0.26,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false
    })
  );
  probePlane.rotation.x = -Math.PI * 0.5;
  probePlane.position.set(0.32, yOfKm3D(28), 0);
  scene.add(probePlane);

  const probeDot = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.085, 2),
    new THREE.MeshStandardMaterial({ color: 0x34d399, emissive: 0x10b981, emissiveIntensity: 0.72, roughness: 0.2 })
  );
  scene.add(probeDot);

  atmoColState = {
    scene, camera, lights: { hemi, sun, rim },
    colCx, tropoBox, stratoBox, mesoBox, thermoBox,
    ozoneBand, mesoPauseBand, tropoClouds, balloon,
    meteorLine, meteorHead, auroraGeo, auroraBasePos, auroraMat,
    liveCurveMesh, probePlane, probeDot,
    lastCurveKey: ''
  };
  return atmoColState;
}

export function renderAtmoColumnDiorama3D(ctx, rect, atmoData = {}, cameraOpts = {}, timeSec = 0, renderOpts = {}) {
  if (typeof document === 'undefined') return { rendered: false };
  const renderer = getSharedWebGLRenderer();
  if (!renderer) return { rendered: false };

  const s = initAtmoColScene();
  const isDark = renderOpts.isDark !== false;
  const dpr = Math.max(1, Math.min(2, renderOpts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));

  const ozonePct = clamp(atmoData.ozonePct ?? 100, 0, 150);
  const latDeg = clamp(atmoData.atmoLatDeg ?? 45, 0, 90);
  const tropoH = clamp(16 - (latDeg / 90) * 8, 8, 16);
  const probeAltKm = clamp(atmoData.probeAltKm ?? 28, 0, 120);
  const atmoOpts = { ozonePct, latDeg };

  // Update layer heights dynamically for latitude-shifted tropopause
  const setBoxSpan = (box, loKm, hiKm) => {
    const y0 = yOfKm3D(loKm);
    const y1 = yOfKm3D(hiKm);
    box.scale.y = Math.max(0.05, y1 - y0);
    box.position.y = (y0 + y1) * 0.5;
  };
  setBoxSpan(s.tropoBox, 0, tropoH);
  setBoxSpan(s.stratoBox, tropoH, 50);
  setBoxSpan(s.mesoBox, 50, 85);
  setBoxSpan(s.thermoBox, 85, 120);

  const ozNorm = clamp(ozonePct / 100, 0, 1.5);
  s.ozoneBand.material.opacity = ozNorm * (0.18 + 0.04 * Math.sin(timeSec * 1.4));
  s.ozoneBand.visible = ozonePct > 1;

  // Flat-topped clouds strictly capped below tropopause
  for (let i = 0; i < s.tropoClouds.sprites.length; i += 1) {
    const sp = s.tropoClouds.sprites[i];
    sp.position.y = yOfKm3D(Math.max(4.5, tropoH - 3.2)) + (i % 2) * 0.03;
    sp.position.x = s.colCx + lerp(-0.46, 0.46, i / 7) + Math.sin(timeSec * 0.3 + i) * 0.04;
  }

  // Gentle weather balloon bob
  s.balloon.position.y = yOfKm3D(26) + Math.sin(timeSec * 1.1) * 0.06;

  // Meteor animated streak in Mesosphere (~80 km)
  const mp = (timeSec * 0.52) % 1;
  const mx0 = lerp(s.colCx - 0.52, s.colCx + 0.34, mp);
  const my0 = lerp(yOfKm3D(84), yOfKm3D(64), mp);
  const mPos = s.meteorLine.geometry.attributes.position.array;
  mPos[0] = mx0 - 0.20; mPos[1] = my0 + 0.14; mPos[2] = 0.26;
  mPos[3] = mx0;        mPos[4] = my0;        mPos[5] = 0.26;
  s.meteorLine.geometry.attributes.position.needsUpdate = true;
  s.meteorHead.position.set(mx0, my0, 0.26);

  // Undulating Aurora curtains in Thermosphere
  const aAttr = s.auroraGeo.attributes.position;
  for (let i = 0; i < aAttr.count; i += 1) {
    const bx = s.auroraBasePos[i * 3];
    aAttr.array[i * 3 + 2] = Math.sin(bx * 4.5 + timeSec * 1.6) * 0.14;
  }
  aAttr.needsUpdate = true;
  s.auroraMat.color.setHex(isDark ? 0x34d399 : 0x059669);
  s.auroraMat.opacity = isDark ? 0.38 : 0.28;

  // Rebuild live T(z) TubeGeometry only when ozone or latitude changes
  const cKey = `${Math.round(ozonePct)}:${Math.round(latDeg)}`;
  if (cKey !== s.lastCurveKey) {
    const pts = [];
    for (let km = 0; km <= 120; km += 3) {
      pts.push(new THREE.Vector3(xOfTemp3D(computeAtmosphereTemperatureC(km, atmoOpts)), yOfKm3D(km), 0));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    s.liveCurveMesh.geometry?.dispose?.();
    s.liveCurveMesh.geometry = new THREE.TubeGeometry(curve, 64, 0.032, 8, false);
    s.lastCurveKey = cKey;
  }

  // Altitude probe plane + curve marker dot
  const pTemp = computeAtmosphereTemperatureC(probeAltKm, atmoOpts);
  const py = yOfKm3D(probeAltKm);
  const px = xOfTemp3D(pTemp);
  s.probePlane.position.y = py;
  s.probeDot.position.set(px, py, 0);

  const atmoLight = computeTimeOfDayAtmosphere(isDark ? 19.5 : 12.5, isDark);
  s.lights.hemi.intensity = isDark ? 0.85 : 1.15;
  s.lights.sun.intensity = isDark ? 1.10 : 1.40;
  for (const sp of s.tropoClouds.sprites) {
    applySpriteDaylight(sp.material, 0xf1f5f9, atmoLight, 0.56);
  }

  const prevToneMapping = renderer.toneMapping;
  const prevExposure = renderer.toneMappingExposure;
  try {
    setSharedRendererSize(w, h, dpr);
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
    positionOrbitCamera(
      s.camera,
      cameraOpts.atmoColYawDeg ?? cameraOpts.yawDeg ?? -18,
      cameraOpts.atmoColPitchDeg ?? cameraOpts.pitchDeg ?? 14,
      cameraOpts.atmoColZoom ?? cameraOpts.zoom ?? 1.0,
      { baseDist: 7.4, target: [0.18, 0.02, 0], aspect: w / h }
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
      probe: projectWorldPt(px, py, 0.08, s.camera, rect, tmp),
      tropo: projectWorldPt(s.colCx - 0.78, yOfKm3D(tropoH * 0.5), 0.3, s.camera, rect, tmp),
      strato: projectWorldPt(s.colCx - 0.78, yOfKm3D(34), 0.3, s.camera, rect, tmp),
      meso: projectWorldPt(s.colCx - 0.78, yOfKm3D(68), 0.3, s.camera, rect, tmp),
      thermo: projectWorldPt(s.colCx - 0.78, yOfKm3D(104), 0.3, s.camera, rect, tmp),
      ozone: projectWorldPt(s.colCx + 0.25, yOfKm3D(27.5), 0.55, s.camera, rect, tmp),
      mesopause: projectWorldPt(s.colCx + 0.25, yOfKm3D(82.5), 0.55, s.camera, rect, tmp),
      homopause: projectWorldPt(s.colCx, yOfKm3D(HOMOSPHERE_TOP_KM), 0.62, s.camera, rect, tmp),
      axisTop: projectWorldPt(0.42, yOfKm3D(120), 0, s.camera, rect, tmp),
      axisBot: projectWorldPt(1.28, yOfKm3D(0), 0, s.camera, rect, tmp)
    }
  };
}

export function disposeMode1Dioramas3D() {
  if (albedoState) {
    disposeObjectTree(albedoState.scene);
    albedoState.rippleTex?.dispose?.();
    albedoState.roadTex?.dispose?.();
    albedoState = null;
  }
  if (atmoColState) {
    disposeObjectTree(atmoColState.scene);
    atmoColState = null;
  }
}

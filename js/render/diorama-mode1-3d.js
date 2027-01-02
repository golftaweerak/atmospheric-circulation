/**
 * Atmospheric Circulation Phase 2 (v40) — Mode 1 Lazy 3D PBR Dioramas
 *   1B: Solid Cutaway Surface Albedo & Energy Budget (snow, forest, desert, asphalt/urban, ocean)
 *       with >= 0.46 tree margin, 2-tier under-shaded clouds, visible Light-Mode aerosols & title-safe rays
 *   1C: Vertical Atmosphere Column (0–120 km) + Translucent T(z) Reference Backplane & Grid Ticks
 * Strict Guardrails:
 *   - Shares the single WebGL2 renderer owned by diorama-core.js (zero extra contexts)
 *   - Lazy singleton init on first 3D frame only (zero startup cost)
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
  getWaterRippleTexture,
  buildHeightmapDiorama,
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
} from '../../share/realworld/diorama-core.js?v=13';
import { createOrbitRibbon3D, updateOrbitRibbon3D } from '../../share/realworld/trajectory-ribbons-3d.js?v=13';
import {
  HOMOSPHERE_TOP_KM,
  computeAtmosphereTemperatureC
} from '../core/physics-radiation.js?v=65';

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

function makeAsphaltRoadTexture() {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#262d38';
  g.fillRect(0, 0, 512, 256);
  for (let i = 0; i < 1400; i += 1) {
    const x = (i * 73) % 512;
    const y = (i * 137) % 256;
    g.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    g.fillRect(x, y, 2, 2);
  }
  g.fillStyle = '#475569';
  g.fillRect(0, 0, 512, 24);
  g.fillRect(0, 232, 512, 24);
  g.fillStyle = '#eab308';
  for (let x = 16; x < 512; x += 64) {
    g.fillRect(x, 124, 34, 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Slim scientific radiation vector spec (zero rigid mushroom pipes!)
export const SLIM_VECTOR_SPEC_1B = Object.freeze({
  shaftRadius: 0.014,
  headRadius: 0.040,
  headLength: 0.15
});

const _rayUp = new THREE.Vector3(0, 1, 0);
const _rayDir = new THREE.Vector3();
const _rayQuat = new THREE.Quaternion();
let _rayShaftGeo = null;
let _rayHeadGeo = null;

function buildRayPrismGeo(rBot, rTop, height, sides = 8) {
  const pos = [];
  for (let i = 0; i < sides; i += 1) {
    const a0 = (i / sides) * Math.PI * 2;
    const a1 = ((i + 1) / sides) * Math.PI * 2;
    const c0 = Math.cos(a0); const s0 = Math.sin(a0);
    const c1 = Math.cos(a1); const s1 = Math.sin(a1);
    if (rTop > 1e-5) {
      pos.push(
        c0 * rBot, 0, s0 * rBot, c1 * rBot, 0, s1 * rBot, c1 * rTop, height, s1 * rTop,
        c0 * rBot, 0, s0 * rBot, c1 * rTop, height, s1 * rTop, c0 * rTop, height, s0 * rTop
      );
    } else {
      pos.push(c0 * rBot, 0, s0 * rBot, c1 * rBot, 0, s1 * rBot, 0, height, 0);
      pos.push(0, 0, 0, c1 * rBot, 0, s1 * rBot, c0 * rBot, 0, s0 * rBot);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function createSlimRayVector(colorHex, spec = SLIM_VECTOR_SPEC_1B) {
  if (!_rayShaftGeo) _rayShaftGeo = buildRayPrismGeo(spec.shaftRadius, spec.shaftRadius, 1.0, 8);
  if (!_rayHeadGeo) _rayHeadGeo = buildRayPrismGeo(spec.headRadius, 0, spec.headLength, 8);
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex, emissive: colorHex, emissiveIntensity: 0.28,
    roughness: 0.28, metalness: 0.12, transparent: true, opacity: 0.90
  });
  const shaft = new THREE.Mesh(_rayShaftGeo, mat);
  const head = new THREE.Mesh(_rayHeadGeo, mat);
  group.add(shaft, head);
  group.userData = { shaft, head, mat, spec };
  return group;
}

function setSlimRayVector(vecObj, ax, ay, az, bx, by, bz, colorHex = null, rMult = 1.0) {
  _rayDir.set(bx - ax, by - ay, bz - az);
  const len = _rayDir.length();
  if (len < 0.05) { vecObj.visible = false; return; }
  vecObj.visible = true;
  const { shaft, head, mat, spec } = vecObj.userData;
  const headScale = Math.min(1.0, (len * 0.34) / spec.headLength);
  const effHeadLen = spec.headLength * headScale;
  const shaftLen = Math.max(0.02, len - effHeadLen * 0.90);
  const rm = clamp(rMult, 0.72, 1.18);
  vecObj.position.set(ax, ay, az);
  _rayDir.normalize();
  _rayQuat.setFromUnitVectors(_rayUp, _rayDir);
  vecObj.quaternion.copy(_rayQuat);
  shaft.scale.set(rm, shaftLen, rm);
  head.position.set(0, shaftLen, 0);
  head.scale.set(headScale, headScale, headScale);
  if (colorHex !== null) {
    mat.color.setHex(colorHex);
    mat.emissive.setHex(colorHex);
  }
}

// Shared block bounds & strictly inset tree audit specs (margin >= 0.46!)
const ALB_BOUNDS = { x0: -2.6, x1: 2.6, z0: -1.45, z1: 1.45 };
const COL_CX = -0.72;
const COL_BASE_BOUNDS = { x0: COL_CX - 0.92, x1: COL_CX + 0.92, z0: -0.82, z1: 0.82 };

function buildForestItems1B() {
  const items = [];
  for (let i = 0; i < 64 && items.length < 28; i += 1) {
    const fx = lerp(ALB_BOUNDS.x0 + 0.48, ALB_BOUNDS.x1 - 0.48, (i * 0.6180339887) % 1);
    const fz = lerp(ALB_BOUNDS.z0 + 0.46, ALB_BOUNDS.z1 - 0.46, (i * 0.7548776662) % 1);
    if (Math.abs(fx) < 0.74 && Math.abs(fz) < 0.64) continue;
    items.push({
      x: fx, z: fz,
      scale: 0.36 + (items.length % 4) * 0.045,
      scaleYMult: 0.92 + (items.length % 3) * 0.08,
      color: [0xdcefd4, 0xc8e4c4, 0xe6f0c8, 0xb6dab2][items.length % 4]
    });
  }
  return items;
}

function buildScrubItems1B() {
  const items = [];
  for (let i = 0; i < 20 && items.length < 9; i += 1) {
    const sx = lerp(ALB_BOUNDS.x0 + 0.50, ALB_BOUNDS.x1 - 0.50, (i * 0.7548776662) % 1);
    const sz = lerp(ALB_BOUNDS.z0 + 0.48, ALB_BOUNDS.z1 - 0.48, (i * 0.6180339887) % 1);
    if (Math.abs(sx) < 0.85) continue;
    items.push({ x: sx, z: sz, scale: 0.30 + (i % 3) * 0.04, color: 0xbfd08c });
  }
  return items;
}

function buildStreetTrees1B() {
  return [
    { x: -1.42, z: 0.84, scale: 0.30, color: 0xcbe6c0 },
    { x: -0.92, z: 0.84, scale: 0.28, color: 0xd8eec8 },
    { x: 1.06, z: 0.84, scale: 0.30, color: 0xcbe6c0 }
  ];
}

function buildBaseTrees1C() {
  const items = [];
  for (let i = 0; i < 16; i += 1) {
    const tx = lerp(COL_BASE_BOUNDS.x0 + 0.44, COL_BASE_BOUNDS.x1 - 0.44, (i * 0.6180339887) % 1);
    const tz = lerp(COL_BASE_BOUNDS.z0 + 0.44, COL_BASE_BOUNDS.z1 - 0.44, (i * 0.7548776662) % 1);
    items.push({ x: tx, z: tz, scale: 0.20 + (i % 3) * 0.025, color: 0xc8e6be });
  }
  return items;
}

export function getMode1TreeAuditSpecs() {
  return [
    { name: '1B-forest', bounds: ALB_BOUNDS, items: buildForestItems1B() },
    { name: '1B-desert', bounds: ALB_BOUNDS, items: buildScrubItems1B() },
    { name: '1B-asphalt', bounds: ALB_BOUNDS, items: buildStreetTrees1B() },
    { name: '1C-base', bounds: COL_BASE_BOUNDS, items: buildBaseTrees1C() }
  ];
}

function buildUnderShadedCloudBank(count, xMin, xMax, yBase, zSpread) {
  const group = new THREE.Group();
  const tex = getCloudPuffTexture();
  const baseSprites = [];
  const topSprites = [];
  for (let i = 0; i < count; i += 1) {
    const u = i / Math.max(1, count - 1);
    const x = lerp(xMin, xMax, u) + Math.sin(i * 4.7) * 0.12;
    const y = yBase + Math.sin(i * 2.9) * 0.07;
    const z = Math.cos(i * 3.1) * zSpread;
    const sx = 0.62 + (i % 3) * 0.12;

    const bSp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, color: 0x6b7f99, transparent: true, opacity: 0.48, depthWrite: false
    }));
    bSp.position.set(x, y - 0.08, z);
    bSp.scale.set(sx * 1.06, 0.24, 1);
    group.add(bSp);
    baseSprites.push(bSp);

    const tSp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, color: 0xf8fafc, transparent: true, opacity: 0.80, depthWrite: false
    }));
    tSp.position.set(x, y + 0.03, z);
    tSp.scale.set(sx, 0.30, 1);
    group.add(tSp);
    topSprites.push(tSp);
  }
  return { group, baseSprites, topSprites };
}

// =========================================================================
// 1. MODE 1B — 3D SURFACE ALBEDO & RADIATION BUDGET (SOLID CUTAWAY BLOCKS)
// =========================================================================
let albedoState = null;

function initAlbedoScene() {
  if (albedoState) return albedoState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.05);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.55);
  sun.position.set(-4.5, 6.2, 4.0);
  const rim = new THREE.DirectionalLight(0x7dd3fc, 0.45);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const bedY = -0.78;
  const { x0, x1, z0, z1 } = ALB_BOUNDS;
  const surfGroups = {};

  // --- SNOW (Solid Cutaway Block) ---
  const snowH = (x, z) => 0.04 + ridgeFbm2D(x * 0.85 + 3.2, z * 0.85 + 1.4, 4) * 0.22 * smoothstep(0.35, 1.8, Math.abs(x));
  const snowDio = buildHeightmapDiorama(x0, x1, z0, z1, 56, 36, snowH, bedY, (_x, y, _z, slope, out) => {
    lerpColorHex([182, 206, 232], [244, 248, 252], clamp((y - 0.02) * 3.0 + (1 - slope) * 0.4, 0, 1), out);
  });
  surfGroups.snow = snowDio.group;
  scene.add(snowDio.group);

  // --- FOREST (Solid Cutaway Block, trees inset >= 0.46) ---
  const forestH = (x, z) => {
    const hill = smoothstep(0.75, 2.2, Math.abs(x)) * (0.14 + fbm2D(x * 0.9 + 1.2, z * 0.9 + 2.6, 4) * 0.18);
    return 0.02 + hill + (fbm2D(x * 0.7, z * 0.7, 3) - 0.5) * 0.04;
  };
  const forestDio = buildHeightmapDiorama(x0, x1, z0, z1, 56, 36, forestH, bedY, (x, y, _z, _s, out) => {
    const clear = smoothstep(0.5, 1.5, Math.abs(x));
    lerpColorHex([56, 134, 62], [32, 108, 52], clamp(clear * 0.65 + y * 1.4, 0, 1), out);
  });
  const forestItems = buildForestItems1B().filter((pt) => estimateTerrainSlope(forestH, pt.x, pt.z) <= 0.48);
  forestDio.group.add(createInstancedForest(forestItems, { biome: 'broadleaf', heightFn: forestH }).group);
  surfGroups.forest = forestDio.group;
  scene.add(forestDio.group);

  // --- DESERT (Solid Cutaway Block, scrub inset >= 0.48) ---
  const desertH = (x, z) => {
    const dune = Math.sin(x * 1.85 + z * 0.75) * 0.10 + ridgeFbm2D(x * 0.75 + 5.1, z * 0.8 + 2.3, 4) * 0.20;
    return 0.02 + dune * smoothstep(0.25, 1.5, Math.hypot(x, z));
  };
  const desertDio = buildHeightmapDiorama(x0, x1, z0, z1, 56, 36, desertH, bedY, (_x, y, _z, slope, out) => {
    lerpColorHex([218, 168, 92], [176, 118, 56], clamp(slope * 1.6 + (0.14 - y) * 1.8, 0, 1), out);
  });
  desertDio.group.add(createInstancedForest(buildScrubItems1B(), { biome: 'scrub', heightFn: desertH }).group);
  surfGroups.desert = desertDio.group;
  scene.add(desertDio.group);

  // --- ASPHALT / URBAN (Solid Geological Cutaway Block + inset buildings & trees) ---
  const urbanBase = buildHeightmapDiorama(x0, x1, z0, z1, 24, 16, () => 0.02, bedY, (_x, _y, _z, _s, out) => {
    lerpColorHex([64, 72, 86], [50, 58, 70], 0.5, out);
  });
  const urbanGroup = urbanBase.group;
  const roadTex = makeAsphaltRoadTexture();
  const roadMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(x1 - x0 - 0.14, 1.24),
    new THREE.MeshStandardMaterial({ color: roadTex ? 0xffffff : 0x1e293b, map: roadTex || null, roughness: 0.90, metalness: 0.06 })
  );
  roadMesh.rotation.x = -Math.PI * 0.5;
  roadMesh.position.set(0, 0.028, 0);
  urbanGroup.add(roadMesh);
  const bldgSpecs = [
    [-1.88, -0.78, 0.46, 0.62, 0.36, 0x475569],
    [-1.28, -0.82, 0.40, 0.84, 0.36, 0x3b485b],
    [-0.78, -0.80, 0.42, 0.50, 0.34, 0x64748b],
    [1.04, -0.80, 0.44, 0.72, 0.36, 0x475569],
    [1.62, -0.78, 0.50, 0.92, 0.38, 0x334155],
    [-1.76, 0.84, 0.44, 0.42, 0.34, 0x475569],
    [1.62, 0.84, 0.42, 0.48, 0.34, 0x475569]
  ];
  for (const [bx, bz, bw, bh, bd, col] of bldgSpecs) {
    const bm = new THREE.Mesh(
      new THREE.BoxGeometry(bw, bh + 0.16, bd),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.72, metalness: 0.18 })
    );
    bm.position.set(bx, (bh - 0.16) * 0.5 + 0.02, bz);
    urbanGroup.add(bm);
  }
  urbanGroup.add(createInstancedForest(buildStreetTrees1B(), { biome: 'broadleaf', heightFn: () => 0.02 }).group);
  surfGroups.asphalt = urbanGroup;
  scene.add(urbanGroup);

  // --- OCEAN (Deep Cutaway Seabed + Closed 4-Wall Ocean Volume) ---
  const oceanGroup = new THREE.Group();
  const seabed = buildHeightmapDiorama(x0, x1, z0, z1, 40, 28, (x, z) => -0.42 + fbm2D(x * 0.8, z * 0.8, 3) * 0.09, bedY, (_x, y, _z, _s, out) => {
    lerpColorHex([14, 34, 58], [32, 74, 102], clamp((y + 0.46) * 3.0, 0, 1), out);
  });
  oceanGroup.add(seabed.group);
  const rippleTex = getWaterRippleTexture(4.0, 2.4);
  const oceanTopMat = new THREE.MeshPhysicalMaterial({
    color: 0x0284c7, transparent: true, opacity: 0.86, roughness: 0.14, metalness: 0.10,
    clearcoat: 0.65, clearcoatRoughness: 0.12, bumpMap: rippleTex, bumpScale: 0.026, side: THREE.DoubleSide
  });
  const oceanTop = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 - 0.02, z1 - z0 - 0.02, 32, 20), oceanTopMat);
  oceanTop.rotation.x = -Math.PI * 0.5;
  oceanTop.position.set(0, 0.02, 0);
  oceanGroup.add(oceanTop);
  const oceanVol = new THREE.Mesh(
    new THREE.BoxGeometry(x1 - x0 - 0.04, 0.42, z1 - z0 - 0.04),
    new THREE.MeshStandardMaterial({ color: 0x0369a1, transparent: true, opacity: 0.36, depthWrite: false })
  );
  oceanVol.position.set(0, -0.20, 0);
  oceanGroup.add(oceanVol);
  surfGroups.ocean = oceanGroup;
  scene.add(oceanGroup);

  // --- Under-Shaded Cloud Layer (lower at y=1.28 for title clearance) & Aerosol Haze ---
  const cloudBank = buildUnderShadedCloudBank(10, -1.45, 1.45, 1.28, 0.34);
  scene.add(cloudBank.group);

  const hazeTex = getCloudPuffTexture();
  const aerosolSprites = [];
  for (let i = 0; i < 8; i += 1) {
    const mat = new THREE.SpriteMaterial({
      map: hazeTex, color: 0x94806c, transparent: true, opacity: 0.18, depthWrite: false
    });
    const sp = new THREE.Sprite(mat);
    sp.position.set(lerp(-1.85, 1.85, i / 7), 0.58 + (i % 2) * 0.18, Math.sin(i * 2.1) * 0.38);
    sp.scale.set(1.42, 0.42, 1);
    scene.add(sp);
    aerosolSprites.push(sp);
  }

  // --- Sun Sprite & Compact Title-Safe Radiation Beams ---
  const sunSprite = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowDotTexture(), color: 0xfef08a, transparent: true, opacity: 0.96,
    depthWrite: false, blending: THREE.AdditiveBlending
  }));
  sunSprite.scale.set(0.76, 0.76, 1);
  scene.add(sunSprite);

  const inBeam = createSlimRayVector(0xf59e0b);
  const refBeam = createSlimRayVector(0xe2e8f0);
  const cloudRefBeam = createSlimRayVector(0xcbd5e1);
  const absorbVec = createSlimRayVector(0xef4444);
  scene.add(inBeam, refBeam, cloudRefBeam, absorbVec);

  const absorbPatch = new THREE.Mesh(
    new THREE.RingGeometry(0.06, 0.52, 32),
    new THREE.MeshBasicMaterial({
      color: 0xf97316, transparent: true, opacity: 0.38,
      side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending
    })
  );
  absorbPatch.rotation.x = -Math.PI * 0.5;
  absorbPatch.position.set(0, 0.048, 0);
  scene.add(absorbPatch);

  const photonCount = 16;
  const photonGeo = new THREE.BufferGeometry();
  photonGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(photonCount * 3), 3));
  photonGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(photonCount * 3), 3));
  const photonPts = new THREE.Points(photonGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(), vertexColors: true, size: 0.17, sizeAttenuation: true,
    transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending
  }));
  scene.add(photonPts);

  albedoState = {
    scene, camera, lights: { hemi, sun, rim },
    surfGroups, oceanTopMat, rippleTex,
    cloudBank, aerosolSprites, sunSprite,
    inBeam, refBeam, cloudRefBeam, absorbVec, absorbPatch,
    photonPts, photonGeo, photonCount, roadTex, lastBeamKey: ''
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

  for (const [k, grp] of Object.entries(s.surfGroups)) grp.visible = k === surfId;

  // Compact rays so incoming, reflected & cloud-reflected beams NEVER hit top title!
  const altDeg = clamp(bud?.solarAltDeg ?? 62, 5, 90);
  const altR = altDeg * (Math.PI / 180);
  const surfY = 0.04;
  const rayLen = 2.08;
  const inX = -Math.cos(altR) * rayLen;
  const inY = surfY + Math.sin(altR) * rayLen;
  const refLen = Math.min(1.82, rayLen * clamp(0.32 + (bud?.surfaceAlbedo ?? 0.16) * 0.56, 0.32, 0.88));
  const refX = Math.cos(altR) * refLen;
  const refY = surfY + Math.sin(altR) * refLen;

  const pseudoHour = clamp(6.5 + (altDeg / 90) * 5.5, 6.5, 12.0);
  const atmo = applyTimeOfDayAtmosphere(s.lights, pseudoHour, isDark);
  s.sunSprite.position.set(inX, inY, 0);

  if (surfId === 'ocean') {
    s.rippleTex.offset.x = (timeSec * 0.03) % 1;
    s.rippleTex.offset.y = (timeSec * 0.018) % 1;
    s.oceanTopMat.roughness = lerp(0.06, 0.24, altDeg / 90);
  }

  const cloudCov = clamp(state.cloudCoverPct ?? 20, 0, 100) / 100;
  const aeroCov = clamp(state.aerosolPct ?? 10, 0, 100) / 100;
  const nClouds = s.cloudBank.topSprites.length;
  s.cloudBank.group.visible = cloudCov > 0.04;
  for (let i = 0; i < nClouds; i += 1) {
    const vis = i < Math.ceil(cloudCov * nClouds);
    s.cloudBank.baseSprites[i].visible = vis;
    s.cloudBank.topSprites[i].visible = vis;
    if (vis) {
      s.cloudBank.baseSprites[i].material.opacity = clamp(0.30 + cloudCov * 0.42, 0.26, 0.72);
      s.cloudBank.topSprites[i].material.opacity = clamp(0.42 + cloudCov * 0.46, 0.36, 0.88);
      applySpriteDaylight(s.cloudBank.baseSprites[i].material, isDark ? 0x64748b : 0x687c96, atmo, 0.46);
      applySpriteDaylight(s.cloudBank.topSprites[i].material, cloudCov > 0.72 ? 0xdbeafe : 0xf8fafc, atmo, 0.50);
    }
  }
  for (const sp of s.aerosolSprites) {
    sp.visible = aeroCov > 0.03;
    sp.material.opacity = aeroCov * (isDark ? 0.32 : 0.42);
    applySpriteDaylight(sp.material, isDark ? 0xd6d3d1 : 0x8a7560, atmo, 0.42);
  }

  const cRefLen = 0.58 + clamp(bud?.atmReflectPct ?? 0, 0, 80) * 0.0055;
  const cRefX0 = -0.18;
  const cRefY0 = 1.28;
  const cRefTip = [cRefX0 + Math.cos(altR) * cRefLen, Math.min(1.88, cRefY0 + Math.sin(altR) * cRefLen * 0.68), 0];

  const beamKey = `${Math.round(altDeg)}:${Math.round((bud?.surfaceAlbedo ?? 0.16) * 100)}:${Math.round(cloudCov * 100)}:${Math.round(bud?.surfaceAbsorbPct ?? 50)}:${isDark}`;
  if (beamKey !== s.lastBeamKey) {
    const reachFrac = clamp(1 - (bud?.atmReflectPct ?? 0) / 100, 0.28, 1.0);
    setSlimRayVector(s.inBeam, inX, inY, 0, 0, surfY + 0.02, 0, isDark ? 0xf59e0b : 0xd97706, 0.86 + reachFrac * 0.30);
    const alpha = clamp(bud?.surfaceAlbedo ?? 0.16, 0.04, 0.92);
    setSlimRayVector(s.refBeam, 0.02, surfY + 0.02, 0, refX, refY, 0, isDark ? 0xe2e8f0 : 0x334155, 0.76 + alpha * 0.38);
    if (cloudCov > 0.06) {
      setSlimRayVector(s.cloudRefBeam, cRefX0, cRefY0, 0, cRefTip[0], cRefTip[1], cRefTip[2], isDark ? 0xe2e8f0 : 0x475569, 0.76 + cloudCov * 0.26);
      s.cloudRefBeam.visible = true;
    } else s.cloudRefBeam.visible = false;

    const absFrac = clamp((bud?.surfaceAbsorbPct ?? 50) / 100, 0.05, 0.95);
    setSlimRayVector(s.absorbVec, 0, surfY + 0.06, 0, 0, -0.44 - absFrac * 0.24, 0, 0xef4444, 0.95);
    s.absorbPatch.scale.setScalar(0.55 + absFrac * 0.85);
    s.absorbPatch.material.opacity = 0.16 + absFrac * 0.42;
    s.lastBeamKey = beamKey;
  }

  const pArr = s.photonGeo.attributes.position.array;
  const cArr = s.photonGeo.attributes.color.array;
  const phase = (timeSec * 0.44) % 1;
  for (let i = 0; i < 10; i += 1) {
    const f = (phase + i / 10) % 1;
    pArr[i * 3] = lerp(inX, 0, f); pArr[i * 3 + 1] = lerp(inY, surfY, f); pArr[i * 3 + 2] = 0;
    cArr[i * 3] = 1.0; cArr[i * 3 + 1] = 0.86; cArr[i * 3 + 2] = 0.30;
  }
  const showRef = (bud?.surfaceAlbedo ?? 0.16) > 0.04;
  for (let i = 0; i < 6; i += 1) {
    const idx = 10 + i;
    const f = (phase + i / 6) % 1;
    pArr[idx * 3] = showRef ? lerp(0, refX, f) : 0;
    pArr[idx * 3 + 1] = showRef ? lerp(surfY, refY, f) : -99;
    pArr[idx * 3 + 2] = 0;
    cArr[idx * 3] = isDark ? 0.94 : 0.22; cArr[idx * 3 + 1] = isDark ? 0.96 : 0.32; cArr[idx * 3 + 2] = isDark ? 1.0 : 0.46;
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
      cameraOpts.albedoPitchDeg ?? cameraOpts.pitchDeg ?? 19,
      cameraOpts.albedoZoom ?? cameraOpts.zoom ?? 1.0,
      { baseDist: 8.1, target: [0, 0.48, 0], aspect: w / h }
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
      hit: projectWorldPt(0.05, surfY - 0.22, 0.14, s.camera, rect, tmp),
      reflectedTip: projectWorldPt(refX, refY, 0, s.camera, rect, tmp),
      cloudRefTip: projectWorldPt(cRefTip[0], cRefTip[1], 0, s.camera, rect, tmp),
      incomingMid: projectWorldPt(inX * 0.52, (inY + surfY) * 0.52, 0, s.camera, rect, tmp),
      aerosolPos: projectWorldPt(-1.75, 0.62, 0.3, s.camera, rect, tmp)
    }
  };
}

// =========================================================================
// 2. MODE 1C — 3D VERTICAL ATMOSPHERE COLUMN + T(z) REFERENCE BACKPLANE
// =========================================================================
let atmoColState = null;

function yOfKm3D(km) {
  return -1.66 + (clamp(km, 0, 120) / 120) * 3.04;
}

function xOfTemp3D(tempC) {
  return 0.44 + ((clamp(tempC, -100, 200) + 100) / 300) * 1.66;
}

function initAtmoColScene() {
  if (atmoColState) return atmoColState;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xc7d2fe, 0x0f172a, 1.05);
  const sun = new THREE.DirectionalLight(0xf8fafc, 1.38);
  sun.position.set(-4.0, 5.2, 5.0);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.55);
  rim.position.set(4.0, 2.0, -4.5);
  scene.add(hemi, sun, rim);

  const baseY = yOfKm3D(0);
  const baseHeightFn = (x, z) => {
    const dPeak = Math.hypot((x - (COL_CX - 0.18)) * 1.5, (z + 0.08) * 1.7);
    const everest = Math.max(0, 1 - dPeak * 1.35) * 0.24;
    const rough = ridgeFbm2D(x * 2.4 + 1.1, z * 2.4 + 3.2, 3) * 0.05;
    return baseY + 0.02 + everest + rough * smoothstep(0.65, 0.1, dPeak);
  };
  const baseDio = buildHeightmapDiorama(
    COL_BASE_BOUNDS.x0, COL_BASE_BOUNDS.x1, COL_BASE_BOUNDS.z0, COL_BASE_BOUNDS.z1,
    36, 30, baseHeightFn, baseY - 0.42,
    (_x, y, _z, slope, out) => {
      if (y > baseY + 0.16) lerpColorHex([168, 182, 198], [244, 248, 252], clamp((y - (baseY + 0.16)) * 12, 0, 1), out);
      else lerpColorHex([34, 114, 62], [116, 118, 112], clamp(slope * 1.8, 0, 1), out);
    }
  );
  const baseTrees = buildBaseTrees1C().filter((pt) => baseHeightFn(pt.x, pt.z) <= baseY + 0.08);
  baseDio.group.add(createInstancedForest(baseTrees, { biome: 'broadleaf', heightFn: baseHeightFn }).group);
  scene.add(baseDio.group);

  const colW = 1.48;
  const colD = 1.18;
  const makeBandBox = (colorHex, op) => {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(colW, 1, colD),
      new THREE.MeshStandardMaterial({
        color: colorHex, emissive: colorHex, emissiveIntensity: 0.10,
        transparent: true, opacity: op, roughness: 0.4, depthWrite: false, side: THREE.DoubleSide
      })
    );
    m.position.set(COL_CX, 0, 0);
    scene.add(m);
    return m;
  };
  const tropoBox = makeBandBox(0x38bdf8, 0.22);
  const stratoBox = makeBandBox(0x0ea5e9, 0.14);
  const mesoBox = makeBandBox(0x3b82f6, 0.12);
  const thermoBox = makeBandBox(0x312e81, 0.18);

  const ozoneBand = new THREE.Mesh(
    new THREE.BoxGeometry(colW + 0.04, yOfKm3D(35) - yOfKm3D(20), colD + 0.04),
    new THREE.MeshStandardMaterial({
      color: 0x0ea5e9, emissive: 0x0284c7, emissiveIntensity: 0.36,
      transparent: true, opacity: 0.28, depthWrite: false
    })
  );
  ozoneBand.position.set(COL_CX, (yOfKm3D(20) + yOfKm3D(35)) * 0.5, 0);
  scene.add(ozoneBand);

  const mesoPauseBand = new THREE.Mesh(
    new THREE.BoxGeometry(colW + 0.04, yOfKm3D(85) - yOfKm3D(80), colD + 0.04),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc, emissive: 0x0ea5e9, emissiveIntensity: 0.25,
      transparent: true, opacity: 0.20, depthWrite: false
    })
  );
  mesoPauseBand.position.set(COL_CX, (yOfKm3D(80) + yOfKm3D(85)) * 0.5, 0);
  scene.add(mesoPauseBand);

  // Homopause / Turbopause border ring (~90 km)
  const homoPts = [
    new THREE.Vector3(COL_CX - colW * 0.52, yOfKm3D(HOMOSPHERE_TOP_KM), -colD * 0.52),
    new THREE.Vector3(COL_CX + colW * 0.52, yOfKm3D(HOMOSPHERE_TOP_KM), -colD * 0.52),
    new THREE.Vector3(COL_CX + colW * 0.52, yOfKm3D(HOMOSPHERE_TOP_KM), colD * 0.52),
    new THREE.Vector3(COL_CX - colW * 0.52, yOfKm3D(HOMOSPHERE_TOP_KM), colD * 0.52),
    new THREE.Vector3(COL_CX - colW * 0.52, yOfKm3D(HOMOSPHERE_TOP_KM), -colD * 0.52)
  ];
  const homoRing = createOrbitRibbon3D(THREE, { maxPoints: 8, width: 0.022, color: 0xd97706, opacity: 0.92, closed: true });
  updateOrbitRibbon3D(homoRing, homoPts, { width: 0.022, color: 0xd97706, opacity: 0.92, closed: true });
  scene.add(homoRing);

  // Under-shaded flat-topped troposphere clouds capped at live tropopause
  const tropoClouds = buildUnderShadedCloudBank(6, COL_CX - 0.44, COL_CX + 0.44, yOfKm3D(7.5), 0.22);
  scene.add(tropoClouds.group);

  // Weather balloon in Stratosphere
  const balloon = new THREE.Group();
  const bBody = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.08, 2),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35, metalness: 0.05 })
  );
  const bBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.04, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.5 })
  );
  bBox.position.set(0, -0.16, 0);
  const tether = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.07, 0), new THREE.Vector3(0, -0.15, 0)]),
    new THREE.LineBasicMaterial({ color: 0x64748b })
  );
  balloon.add(bBody, bBox, tether);
  balloon.position.set(COL_CX + 0.32, yOfKm3D(26), 0.18);
  scene.add(balloon);

  // Meteor streak (~80 km)
  const meteorLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.90 })
  );
  const meteorHead = new THREE.Sprite(new THREE.SpriteMaterial({
    map: getGlowDotTexture(), color: 0xfef08a, transparent: true, opacity: 0.95,
    depthWrite: false, blending: THREE.AdditiveBlending
  }));
  meteorHead.scale.set(0.24, 0.24, 1);
  scene.add(meteorLine, meteorHead);

  // Dual green/violet Aurora curtains in Thermosphere
  const auroraGeo = new THREE.PlaneGeometry(1.18, 0.50, 20, 1);
  const auroraMat = new THREE.MeshBasicMaterial({
    color: 0x10b981, transparent: true, opacity: 0.42, side: THREE.DoubleSide,
    depthWrite: false, blending: THREE.NormalBlending
  });
  const auroraMesh = new THREE.Mesh(auroraGeo, auroraMat);
  auroraMesh.position.set(COL_CX, yOfKm3D(104), 0.06);
  scene.add(auroraMesh);
  const auroraBasePos = new Float32Array(auroraGeo.attributes.position.array);

  // === Translucent T(z) Reference Backplane & Gridlines ===
  const planeW = 1.78;
  const planeH = yOfKm3D(120) - yOfKm3D(0);
  const refBackMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b, transparent: true, opacity: 0.28, roughness: 0.85,
    depthWrite: false, side: THREE.DoubleSide
  });
  const refBackplane = new THREE.Mesh(new THREE.PlaneGeometry(planeW, planeH), refBackMat);
  refBackplane.position.set(0.44 + 1.66 * 0.5, (yOfKm3D(120) + yOfKm3D(0)) * 0.5, -0.06);
  scene.add(refBackplane);

  const axisMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.72 });
  const axisPts = [
    new THREE.Vector3(0.44, yOfKm3D(120), -0.04),
    new THREE.Vector3(0.44, yOfKm3D(0), -0.04),
    new THREE.Vector3(2.10, yOfKm3D(0), -0.04)
  ];
  scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(axisPts), axisMat));

  // Vertical temperature gridlines (-80, -40, 0, +20, +80, +160 °C)
  const vGridMat = new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.32 });
  for (const t of [-80, -40, 0, 20, 80, 160]) {
    const gx = xOfTemp3D(t);
    scene.add(new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(gx, yOfKm3D(0), -0.04), new THREE.Vector3(gx, yOfKm3D(120), -0.04)]),
      vGridMat
    ));
  }

  // Horizontal layer boundary gridlines spanning column + graph
  const makeHGrid = (km, col) => {
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(COL_CX - colW * 0.5, yOfKm3D(km), -0.03), new THREE.Vector3(2.10, yOfKm3D(km), -0.03)]),
      new THREE.LineDashedMaterial({ color: col, dashSize: 0.09, gapSize: 0.06, transparent: true, opacity: 0.65 })
    );
    line.computeLineDistances();
    scene.add(line);
    return line;
  };
  const hGridTropo = makeHGrid(12, 0x38bdf8);
  makeHGrid(50, 0x94a3b8);
  makeHGrid(85, 0x60a5fa);

  // Reference standard T(z) curve
  const stdPts = [];
  for (let km = 0; km <= 120; km += 3) {
    stdPts.push(new THREE.Vector3(xOfTemp3D(computeAtmosphereTemperatureC(km)), yOfKm3D(km), -0.02));
  }
  const stdCurve = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(stdPts),
    new THREE.LineDashedMaterial({ color: 0x64748b, dashSize: 0.07, gapSize: 0.05, transparent: true, opacity: 0.65 })
  );
  stdCurve.computeLineDistances();
  scene.add(stdCurve);

  // Live T(z) ribbon tube
  const liveCurveMesh = new THREE.Mesh(
    new THREE.BufferGeometry(),
    new THREE.MeshStandardMaterial({
      color: 0xe11d48, emissive: 0xbe123c, emissiveIntensity: 0.36, roughness: 0.28, metalness: 0.1
    })
  );
  scene.add(liveCurveMesh);

  // Interactive Altitude Probe Plane
  const probePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(3.62, 1.24),
    new THREE.MeshStandardMaterial({
      color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.24,
      transparent: true, opacity: 0.20, side: THREE.DoubleSide, depthWrite: false
    })
  );
  probePlane.rotation.x = -Math.PI * 0.5;
  probePlane.position.set(0.32, yOfKm3D(28), 0);
  scene.add(probePlane);

  const probeDot = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.085, 2),
    new THREE.MeshStandardMaterial({ color: 0x10b981, emissive: 0x059669, emissiveIntensity: 0.65, roughness: 0.2 })
  );
  scene.add(probeDot);

  atmoColState = {
    scene, camera, lights: { hemi, sun, rim },
    tropoBox, stratoBox, mesoBox, thermoBox,
    ozoneBand, mesoPauseBand, tropoClouds, hGridTropo,
    balloon, meteorLine, meteorHead, auroraGeo, auroraBasePos, auroraMat,
    refBackMat, liveCurveMesh, probePlane, probeDot, lastCurveKey: ''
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

  // Sync tropopause horizontal gridline
  const hgPos = s.hGridTropo.geometry.attributes.position.array;
  hgPos[1] = yOfKm3D(tropoH); hgPos[4] = yOfKm3D(tropoH);
  s.hGridTropo.geometry.attributes.position.needsUpdate = true;

  s.ozoneBand.material.opacity = clamp(ozonePct / 100, 0, 1.5) * (0.20 + 0.04 * Math.sin(timeSec * 1.4));
  s.ozoneBand.visible = ozonePct > 1;

  for (let i = 0; i < s.tropoClouds.topSprites.length; i += 1) {
    const cy = yOfKm3D(Math.max(4.0, tropoH - 3.0)) + (i % 2) * 0.025;
    const cx = COL_CX + lerp(-0.42, 0.42, i / (s.tropoClouds.topSprites.length - 1)) + Math.sin(timeSec * 0.3 + i) * 0.03;
    s.tropoClouds.baseSprites[i].position.set(cx, cy - 0.06, Math.sin(i * 2.3) * 0.20);
    s.tropoClouds.topSprites[i].position.set(cx, cy + 0.02, Math.sin(i * 2.3) * 0.20);
  }

  s.balloon.position.y = yOfKm3D(26) + Math.sin(timeSec * 1.1) * 0.05;

  const mp = (timeSec * 0.52) % 1;
  const mx0 = lerp(COL_CX - 0.48, COL_CX + 0.32, mp);
  const my0 = lerp(yOfKm3D(84), yOfKm3D(64), mp);
  const mPos = s.meteorLine.geometry.attributes.position.array;
  mPos[0] = mx0 - 0.18; mPos[1] = my0 + 0.12; mPos[2] = 0.26;
  mPos[3] = mx0;        mPos[4] = my0;        mPos[5] = 0.26;
  s.meteorLine.geometry.attributes.position.needsUpdate = true;
  s.meteorHead.position.set(mx0, my0, 0.26);

  const aAttr = s.auroraGeo.attributes.position;
  for (let i = 0; i < aAttr.count; i += 1) {
    const bx = s.auroraBasePos[i * 3];
    aAttr.array[i * 3 + 2] = Math.sin(bx * 4.5 + timeSec * 1.6) * 0.12;
  }
  aAttr.needsUpdate = true;
  s.auroraMat.color.setHex(isDark ? 0x34d399 : 0x059669);
  s.auroraMat.opacity = isDark ? 0.44 : 0.48;
  s.auroraMat.blending = isDark ? THREE.AdditiveBlending : THREE.NormalBlending;

  // Backplane contrast for Light vs Dark Mode
  s.refBackMat.color.setHex(isDark ? 0x1e293b : 0xcbd5e1);
  s.refBackMat.opacity = isDark ? 0.32 : 0.48;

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

  const pTemp = computeAtmosphereTemperatureC(probeAltKm, atmoOpts);
  const py = yOfKm3D(probeAltKm);
  const px = xOfTemp3D(pTemp);
  s.probePlane.position.y = py;
  s.probeDot.position.set(px, py, 0);

  const atmoLight = computeTimeOfDayAtmosphere(isDark ? 19.5 : 12.5, isDark);
  s.lights.hemi.intensity = isDark ? 0.88 : 1.15;
  s.lights.sun.intensity = isDark ? 1.12 : 1.42;
  for (let i = 0; i < s.tropoClouds.topSprites.length; i += 1) {
    applySpriteDaylight(s.tropoClouds.baseSprites[i].material, 0x6b7f99, atmoLight, 0.56);
    applySpriteDaylight(s.tropoClouds.topSprites[i].material, 0xf8fafc, atmoLight, 0.58);
  }

  const prevToneMapping = renderer.toneMapping;
  const prevExposure = renderer.toneMappingExposure;
  try {
    setSharedRendererSize(w, h, dpr);
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
    positionOrbitCamera(
      s.camera,
      cameraOpts.atmoColYawDeg ?? cameraOpts.yawDeg ?? -16,
      cameraOpts.atmoColPitchDeg ?? cameraOpts.pitchDeg ?? 13,
      cameraOpts.atmoColZoom ?? cameraOpts.zoom ?? 1.0,
      { baseDist: 8.0, target: [0.18, -0.06, 0], aspect: w / h }
    );
    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);
  } finally {
    renderer.toneMapping = prevToneMapping;
    renderer.toneMappingExposure = prevExposure;
  }

  const tmp = new THREE.Vector3();
  const tTicks = [-80, 0, 80].map((t) => ({
    label: `${t > 0 ? '+' : ''}${t}°C`,
    ...projectWorldPt(xOfTemp3D(t), yOfKm3D(0) - 0.08, -0.02, s.camera, rect, tmp)
  }));
  return {
    rendered: true,
    anchors: {
      probe: projectWorldPt(px, py, 0.08, s.camera, rect, tmp),
      tropo: projectWorldPt(COL_CX - 0.80, yOfKm3D(tropoH * 0.5), 0.3, s.camera, rect, tmp),
      strato: projectWorldPt(COL_CX - 0.80, yOfKm3D(34), 0.3, s.camera, rect, tmp),
      meso: projectWorldPt(COL_CX - 0.80, yOfKm3D(68), 0.3, s.camera, rect, tmp),
      thermo: projectWorldPt(COL_CX - 0.80, yOfKm3D(104), 0.3, s.camera, rect, tmp),
      ozone: projectWorldPt(COL_CX - 0.38, yOfKm3D(27.5), 0.58, s.camera, rect, tmp),
      homopause: projectWorldPt(COL_CX, yOfKm3D(HOMOSPHERE_TOP_KM), 0.62, s.camera, rect, tmp),
      tTicks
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

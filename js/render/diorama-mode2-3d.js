/**
 * Atmospheric Circulation Phase 2 (v42) — Mode 2 Lazy 3D PBR Dioramas
 *   2A (cities):  Urban Heat Island / 2-City Thermal Air Columns & Smooth Streamline Loop
 *   2A (monsoon): Asian Continent vs Indian Ocean Cross-Section & Smooth Streamline Loop
 *   2B:           3D Isobaric Pressure Surface (Basin L / Dome H / Tilted Geostrophic)
 *                 + Scientific Slim 4-Force Vector Arrows & Spiral Wind Streaks (Single & Dual NH/SH)
 * Strict Guardrails:
 *   - Shares the single WebGL2 renderer owned by diorama-core.js (zero extra contexts)
 *   - Lazy singleton init on first 3D frame only
 *   - Zero internal rAF / setAnimationLoop
 *   - Zero ConeGeometry / CylinderGeometry / SphereGeometry
 *   - Zero rigid pipe-and-cone circulation arrows (ZERO createFlowRibbon / updateFlowRibbon)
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
} from '../../share/realworld/diorama-core.js?v=13';

import { createOrbitRibbon3D, updateOrbitRibbon3D } from '../../share/realworld/trajectory-ribbons-3d.js?v=13';

export const SLIM_VECTOR_SPEC = Object.freeze({
  shaftRadius: 0.013,
  headRadius: 0.038,
  headLength: 0.145
});

const _vecUp = new THREE.Vector3(0, 1, 0);
const _vecDir = new THREE.Vector3();
const _vecQuat = new THREE.Quaternion();
let _slimShaftGeo = null;
let _slimHeadGeo = null;

function buildPrismGeo(rBot, rTop, height, sides = 8) {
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
      // Bottom cap so angled arrowheads look solid from below
      pos.push(0, 0, 0, c1 * rBot, 0, s1 * rBot, c0 * rBot, 0, s0 * rBot);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  return geo;
}

function getSlimShaftGeo() {
  if (!_slimShaftGeo) _slimShaftGeo = buildPrismGeo(SLIM_VECTOR_SPEC.shaftRadius, SLIM_VECTOR_SPEC.shaftRadius, 1.0, 8);
  return _slimShaftGeo;
}

function getSlimHeadGeo() {
  if (!_slimHeadGeo) _slimHeadGeo = buildPrismGeo(SLIM_VECTOR_SPEC.headRadius, 0, SLIM_VECTOR_SPEC.headLength, 8);
  return _slimHeadGeo;
}

function createSlimScientificVector(colorHex, spec = SLIM_VECTOR_SPEC) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.24,
    roughness: 0.30,
    metalness: 0.14
  });
  const shaft = new THREE.Mesh(getSlimShaftGeo(), mat);
  const head = new THREE.Mesh(getSlimHeadGeo(), mat);
  group.add(shaft, head);
  group.userData = { shaft, head, mat, spec };
  return group;
}

function setSlimScientificVector(vecObj, ax, ay, az, bx, by, bz, colorHex = null) {
  _vecDir.set(bx - ax, by - ay, bz - az);
  const len = _vecDir.length();
  if (len < 0.04) {
    vecObj.visible = false;
    return;
  }
  vecObj.visible = true;
  const { shaft, head, mat, spec } = vecObj.userData;
  const headScale = Math.min(1.0, (len * 0.36) / spec.headLength);
  const effHeadLen = spec.headLength * headScale;
  const shaftLen = Math.max(0.02, len - effHeadLen * 0.92);

  vecObj.position.set(ax, ay, az);
  _vecDir.normalize();
  _vecQuat.setFromUnitVectors(_vecUp, _vecDir);
  vecObj.quaternion.copy(_vecQuat);

  shaft.scale.set(1, shaftLen, 1);
  head.position.set(0, shaftLen, 0);
  head.scale.set(headScale, headScale, headScale);
  if (colorHex !== null) {
    mat.color.setHex(colorHex);
    mat.emissive.setHex(colorHex);
  }
}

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
    if (obj.geometry && obj.geometry !== _slimShaftGeo && obj.geometry !== _slimHeadGeo) {
      obj.geometry.dispose?.();
    }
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

/**
 * Smooth organic oval convection loop sampler (ZERO 90° rectangular corners!).
 * Walks CCW when goRight (bottom L->R, right rises, top R->L, left sinks).
 */
function sampleSmoothClosedLoop(ph, xL, xR, yT, yB, _rIn, goRight) {
  const cx = 0.5 * (xL + xR);
  const rx = 0.5 * Math.max(0.2, xR - xL);
  const cy = 0.5 * (yT + yB);
  const ry = 0.5 * Math.max(0.2, yT - yB);
  const p = ((ph % 1) + 1) % 1;
  // Soft super-ellipse (p=1.65 -> very smooth organic oval with zero sharp bends!)
  const ang = p * Math.PI * 2;
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const sx = Math.sign(ca) * Math.pow(Math.abs(ca), 0.82);
  const sy = Math.sign(sa) * Math.pow(Math.abs(sa), 0.82);
  let x = cx - sx * rx;
  const y = cy - sy * ry;
  // Classify thermodynamic leg smoothly
  let leg = 'surface';
  if (Math.abs(sa) >= Math.abs(ca)) {
    leg = sa > 0 ? 'surface' : 'aloft';
  } else {
    leg = ca < 0 ? 'rise' : 'sink';
  }
  if (!goRight) x = xL + xR - x;
  return { x, y, leg };
}

function getLoopLegColor(leg, isDark, out) {
  if (leg === 'surface') out.setHex(isDark ? 0x38bdf8 : 0x0284c7);
  else if (leg === 'rise') out.setHex(isDark ? 0xfb7185 : 0xdc2626);
  else if (leg === 'aloft') out.setHex(isDark ? 0xfb923c : 0xea580c);
  else out.setHex(isDark ? 0x60a5fa : 0x2563eb);
  return out;
}

function createLoopStreamlineSystem(streakCount = 36, streakSegs = 6, beadCount = 28) {
  const sGeo = new THREE.BufferGeometry();
  const sVerts = streakCount * streakSegs * 2;
  sGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sVerts * 3), 3));
  sGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(sVerts * 3), 3));
  const lines = new THREE.LineSegments(sGeo, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.94, depthWrite: false
  }));

  const bGeo = new THREE.BufferGeometry();
  bGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(beadCount * 3), 3));
  bGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(beadCount * 3), 3));
  const beads = new THREE.Points(bGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(), vertexColors: true, size: 0.14, sizeAttenuation: true,
    transparent: true, opacity: 0.92, depthWrite: false
  }));

  const group = new THREE.Group();
  group.add(lines, beads);
  return { group, lines, sGeo, beads, bGeo, streakCount, streakSegs, beadCount };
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
// 1. MODE 2A (CITIES / URBAN HEAT ISLAND) — 3D DIORAMA (STREAMLINE PARTICLES)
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
        transparent: true, opacity: 0.20, roughness: 0.4, depthWrite: false, side: THREE.DoubleSide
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

  // Smooth multi-lane 3D streamline streaks + parcel beads (ZERO rigid pipe arrows!)
  const loopStream = createLoopStreamlineSystem(36, 6, 28);
  scene.add(loopStream.group);

  citiesState = {
    scene, camera, lights: { hemi, sun, rim },
    leftCity, rightCity, colL, colR, cloudBank, loopStream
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
    s.cloudBank.group.position.set(warmX, warmH - 1.66 + 0.16, 0);
    for (let i = 0; i < s.cloudBank.topSprites.length; i += 1) {
      applySpriteDaylight(s.cloudBank.baseSprites[i].material, 0x6b7f99, atmo, 0.52);
      applySpriteDaylight(s.cloudBank.topSprites[i].material, 0xf8fafc, atmo, 0.55);
    }
  }

  s.leftCity.mats.forEach((m) => m.color.setHex(neutral ? 0x475569 : (tL > tR ? 0x7c4a32 : 0x3f546d)));
  s.rightCity.mats.forEach((m) => m.color.setHex(neutral ? 0x475569 : (tR > tL ? 0x7c4a32 : 0x3f546d)));

  // Streamline loop arches cleanly ABOVE rooftops (tallest building ~0.62 -> botY in front corridor, rising outside/above roofs)
  s.loopStream.group.visible = !neutral;
  if (!neutral) {
    const topY = Math.max(hL, hR) + 0.30;
    const botY = 0.28;
    const spd = 0.11 + clamp(info.windSpeedMs ?? 4, 0, 14) * 0.011;
    const sPos = s.loopStream.sGeo.attributes.position.array;
    const sCol = s.loopStream.sGeo.attributes.color.array;
    const cTmp = new THREE.Color();
    const tailCol = new THREE.Color(isDark ? 0x0f172a : 0xdbeafe);
    // Keep streamlines strictly in front of (z >= 0.58) or above (y >= 0.72) building clusters!
    const zLanes = [0.58, 0.72, 0.84];
    const sampleCityPt = (u, zLane, yOff) => {
      const p = sampleSmoothClosedLoop(u, -1.46, 1.46, topY, botY + yOff, 0.5, goRight);
      const nearCity = smoothstep(0.72, 1.25, Math.abs(p.x));
      const safeY = zLane < 0.50 ? Math.max(p.y, 0.72 * nearCity) : p.y;
      return { x: p.x, y: safeY, z: zLane, leg: p.leg };
    };
    let vp = 0; let cp = 0;
    for (let i = 0; i < s.loopStream.streakCount; i += 1) {
      const zLane = zLanes[i % zLanes.length];
      const yOff = (i % 3) * 0.10;
      const basePh = i / s.loopStream.streakCount + (i % 3) * 0.025;
      const uHead = (basePh + timeSec * spd) % 1;
      for (let seg = 0; seg < s.loopStream.streakSegs; seg += 1) {
        const f0 = (seg + 1) / s.loopStream.streakSegs;
        const f1 = seg / s.loopStream.streakSegs;
        const p0 = sampleCityPt(uHead - f0 * 0.09, zLane, yOff);
        const p1 = sampleCityPt(uHead - f1 * 0.09, zLane, yOff);
        sPos[vp++] = p0.x; sPos[vp++] = p0.y; sPos[vp++] = p0.z;
        sPos[vp++] = p1.x; sPos[vp++] = p1.y; sPos[vp++] = p1.z;
        getLoopLegColor(p0.leg, isDark, cTmp);
        const w0 = Math.pow(1 - f0, 1.15);
        sCol[cp++] = lerp(tailCol.r, cTmp.r, w0);
        sCol[cp++] = lerp(tailCol.g, cTmp.g, w0);
        sCol[cp++] = lerp(tailCol.b, cTmp.b, w0);
        getLoopLegColor(p1.leg, isDark, cTmp);
        const w1 = Math.pow(1 - f1, 1.15);
        sCol[cp++] = lerp(tailCol.r, cTmp.r, w1);
        sCol[cp++] = lerp(tailCol.g, cTmp.g, w1);
        sCol[cp++] = lerp(tailCol.b, cTmp.b, w1);
      }
    }
    s.loopStream.sGeo.attributes.position.needsUpdate = true;
    s.loopStream.sGeo.attributes.color.needsUpdate = true;

    const bPos = s.loopStream.bGeo.attributes.position.array;
    const bCol = s.loopStream.bGeo.attributes.color.array;
    for (let i = 0; i < s.loopStream.beadCount; i += 1) {
      const u = ((i / s.loopStream.beadCount) + timeSec * spd) % 1;
      const pt = sampleCityPt(u, zLanes[i % zLanes.length], (i % 3) * 0.10);
      bPos[i * 3] = pt.x; bPos[i * 3 + 1] = pt.y; bPos[i * 3 + 2] = pt.z;
      getLoopLegColor(pt.leg, isDark, cTmp);
      bCol[i * 3] = cTmp.r; bCol[i * 3 + 1] = cTmp.g; bCol[i * 3 + 2] = cTmp.b;
    }
    s.loopStream.bGeo.attributes.position.needsUpdate = true;
    s.loopStream.bGeo.attributes.color.needsUpdate = true;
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
// 2. MODE 2A (MONSOON) — 3D ASIAN CONTINENT VS INDIAN OCEAN (STREAMLINES)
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

  // Smooth closed land-sea monsoon streamline streaks + parcel beads (ZERO rigid pipe arrows!)
  const loopStream = createLoopStreamlineSystem(36, 6, 28);
  scene.add(loopStream.group);

  monsoonSecState = {
    scene, camera, lights: { hemi, sun, rim },
    mForest, rippleTex, cloudBank, rainGroup, rainSprites, loopStream, lastKey: ''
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
    s.lastKey = key;
  }

  s.loopStream.group.visible = !isTrans;
  if (!isTrans) {
    const goRight = !isSummer; // Winter: land (H) -> ocean (L) (+X)
    const spd = 0.12 + clamp(info.windSpeedMs ?? 6, 0, 16) * 0.01;
    const sPos = s.loopStream.sGeo.attributes.position.array;
    const sCol = s.loopStream.sGeo.attributes.color.array;
    const cTmp = new THREE.Color();
    const tailCol = new THREE.Color(isDark ? 0x0f172a : 0xdbeafe);
    const zLanes = [0.24, 0.48, 0.68];
    const sampleMonPt = (u, zLane) => {
      const p = sampleSmoothClosedLoop(u, -1.48, 1.56, 1.72, 0.38, 0.5, goRight);
      const surfFloor = Math.max(0.06, monsoonHeightFn(p.x, zLane)) + 0.24;
      return { x: p.x, y: Math.max(p.y, surfFloor), z: zLane, leg: p.leg };
    };
    let vp = 0; let cp = 0;
    for (let i = 0; i < s.loopStream.streakCount; i += 1) {
      const zLane = zLanes[i % zLanes.length] + (i % 2 === 0 ? 0.06 : -0.06);
      const uHead = ((i / s.loopStream.streakCount) + timeSec * spd) % 1;
      for (let seg = 0; seg < s.loopStream.streakSegs; seg += 1) {
        const f0 = (seg + 1) / s.loopStream.streakSegs;
        const f1 = seg / s.loopStream.streakSegs;
        const p0 = sampleMonPt(uHead - f0 * 0.075, zLane);
        const p1 = sampleMonPt(uHead - f1 * 0.075, zLane);
        sPos[vp++] = p0.x; sPos[vp++] = p0.y; sPos[vp++] = p0.z;
        sPos[vp++] = p1.x; sPos[vp++] = p1.y; sPos[vp++] = p1.z;
        getLoopLegColor(p0.leg, isDark, cTmp);
        const w0 = Math.pow(1 - f0, 1.15);
        sCol[cp++] = lerp(tailCol.r, cTmp.r, w0);
        sCol[cp++] = lerp(tailCol.g, cTmp.g, w0);
        sCol[cp++] = lerp(tailCol.b, cTmp.b, w0);
        getLoopLegColor(p1.leg, isDark, cTmp);
        const w1 = Math.pow(1 - f1, 1.15);
        sCol[cp++] = lerp(tailCol.r, cTmp.r, w1);
        sCol[cp++] = lerp(tailCol.g, cTmp.g, w1);
        sCol[cp++] = lerp(tailCol.b, cTmp.b, w1);
      }
    }
    s.loopStream.sGeo.attributes.position.needsUpdate = true;
    s.loopStream.sGeo.attributes.color.needsUpdate = true;

    const bPos = s.loopStream.bGeo.attributes.position.array;
    const bCol = s.loopStream.bGeo.attributes.color.array;
    for (let i = 0; i < s.loopStream.beadCount; i += 1) {
      const u = ((i / s.loopStream.beadCount) + timeSec * spd) % 1;
      const pt = sampleMonPt(u, zLanes[i % zLanes.length]);
      bPos[i * 3] = pt.x; bPos[i * 3 + 1] = pt.y; bPos[i * 3 + 2] = pt.z;
      getLoopLegColor(pt.leg, isDark, cTmp);
      bCol[i * 3] = cTmp.r; bCol[i * 3 + 1] = cTmp.g; bCol[i * 3 + 2] = cTmp.b;
    }
    s.loopStream.bGeo.attributes.position.needsUpdate = true;
    s.loopStream.bGeo.attributes.color.needsUpdate = true;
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
// 3. MODE 2B — 3D ISOBARIC PRESSURE SURFACE & SLIM 4-FORCE BASIN
// =========================================================================
let isobarState = null;

/**
 * Single-Source-of-Truth local pressure evaluator in hPa at 3D basin point (x, z).
 * GUARANTEES pressure ALWAYS decreases strictly in the direction of PGF (-∇P / ρ)
 * across every mode: curved L, curved H, straight surface, and PGF = CF (NH & SH).
 */
export function evalIsobar3DPressureHpa(x, z, fs) {
  const isLow = (fs?.pressureCenterType || 'L') === 'L';
  const isStraight = Boolean(fs?.isStraightIsobars);
  const gradHpa = fs?.pressureGradHpaPer100Km ?? 1.5;
  const stepHpa = Math.max(2, Math.round(gradHpa * 2));
  if (isStraight) {
    const pgfX = fs?.forces?.pgf?.dir?.x ?? (isLow ? -1 : 1);
    return 1007 - pgfX * (x / 1.15) * stepHpa;
  }
  const r2 = x * x + z * z;
  const span = stepHpa * 2;
  const fall = 1 - Math.exp(-r2 / 0.88);
  return isLow ? 1000 + span * fall : 1020 - span * fall;
}

/**
 * Pure Single-Source-of-Truth 3D force vector builder for Mode 2B.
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

  const crossIsobarAngleDeg = Number(
    (Math.asin(clamp(Math.abs(windDir3.x), 0, 1)) * (180 / Math.PI)).toFixed(2)
  );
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

  const baseSlab = buildHeightmapDiorama(-1.7, 1.7, -1.7, 1.7, 12, 12, () => -0.02, -0.48, (_x, _y, _z, _s, out) => {
    lerpColorHex([34, 48, 66], [24, 34, 48], 0.5, out);
  });
  group.add(baseSlab.group);

  const surfGeo = new THREE.PlaneGeometry(3.2, 3.2, 32, 32);
  surfGeo.rotateX(-Math.PI * 0.5);
  surfGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(surfGeo.attributes.position.count * 3), 3));
  const surfMat = new THREE.MeshStandardMaterial({
    vertexColors: true, transparent: true, opacity: 0.78, roughness: 0.30, metalness: 0.08, side: THREE.DoubleSide
  });
  group.add(new THREE.Mesh(surfGeo, surfMat));

  const contourGroup = new THREE.Group();
  const contourLines = [];
  for (let i = 0; i < 4; i += 1) {
    const ribbon = createOrbitRibbon3D(THREE, { maxPoints: 61, width: 0.022, color: 0xe2e8f0, opacity: 0.88, closed: false });
    ribbon.userData.ptsCache = Array.from({ length: 61 }, () => ({ x: 0, y: 0.2, z: 0 }));
    contourGroup.add(ribbon);
    contourLines.push(ribbon);
  }
  group.add(contourGroup);

  const ribGeo = new THREE.BufferGeometry();
  const ribSegs = 12;
  ribGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(8 * ribSegs * 2 * 3), 3));
  const depthRibs = new THREE.LineSegments(ribGeo, new THREE.LineBasicMaterial({ color: 0x334155, transparent: true, opacity: 0.34 }));
  group.add(depthRibs);

  const postGeo = new THREE.BufferGeometry();
  postGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(4 * 2 * 3), 3));
  const cornerPosts = new THREE.LineSegments(postGeo, new THREE.LineBasicMaterial({ color: 0x64748b, transparent: true, opacity: 0.48 }));
  group.add(cornerPosts);

  const parcel = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.052, 2),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x0284c7, emissiveIntensity: 0.40, roughness: 0.25 })
  );
  group.add(parcel);

  // Slim scientific FBD vector arrows (shaftRadius=0.022, headRadius=0.060, headLength=0.19)
  const vecPgf = createSlimScientificVector(0xdc2626);
  const vecCor = createSlimScientificVector(0x0284c7);
  const vecFric = createSlimScientificVector(0xea580c);
  const vecWind = createSlimScientificVector(0x059669);
  const vecCent = createSlimScientificVector(0xd97706);
  group.add(vecPgf, vecCor, vecFric, vecWind, vecCent);

  const stormClouds = buildUnderShadedCloudGroup(7, 0.40, 1.22, 0.38);
  group.add(stormClouds.group);

  // Soft helical vertical motion wisps (NO stubby vertical cone poking into H / L!)
  const wispCount = 36;
  const wGeo = new THREE.BufferGeometry();
  wGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(wispCount * 3), 3));
  wGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(wispCount * 3), 3));
  const vertWisps = new THREE.Points(wGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(), vertexColors: true, size: 0.11, sizeAttenuation: true,
    transparent: true, opacity: 0.72, depthWrite: false
  }));
  group.add(vertWisps);

  // 3D curved wind streaks (48 streaks x 6 segments = 576 vertices)
  const streakCount = 48;
  const streakSegs = 6;
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(streakCount * streakSegs * 2 * 3), 3));
  sGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(streakCount * streakSegs * 2 * 3), 3));
  const streakLines = new THREE.LineSegments(sGeo, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.96, depthWrite: false
  }));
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
    stormClouds, vertWisps, wGeo, wispCount, streakLines, sGeo, streakCount, streakSegs, seeds, lastSurfKey: ''
  };
}

function evalPressureSurfaceY(x, z, fs) {
  const gradHpa = fs?.pressureGradHpaPer100Km ?? 1.5;
  const stepHpa = Math.max(2, Math.round(gradHpa * 2));
  const p = evalIsobar3DPressureHpa(x, z, fs);
  if (fs?.isStraightIsobars) {
    const pMin = 1007 - (1.6 / 1.15) * stepHpa;
    const pMax = 1007 + (1.6 / 1.15) * stepHpa;
    return clamp(lerp(0.12, 0.84, (p - pMin) / Math.max(0.5, pMax - pMin)), 0.08, 0.88);
  }
  const isLow = (fs?.pressureCenterType || 'L') === 'L';
  const span = Math.max(1, stepHpa * 2);
  const t = isLow ? clamp((p - 1000) / span, 0, 1) : clamp((p - (1020 - span)) / span, 0, 1);
  return lerp(isLow ? 0.08 : 0.14, isLow ? 0.86 : 0.90, t);
}

function updateBasinRig(rig, fs, opts, timeSec, atmo, rect, camera) {
  const isLow = fs.pressureCenterType === 'L';
  const isStraight = Boolean(fs.isStraightIsobars);
  const gradHpa = fs.pressureGradHpaPer100Km ?? 1.5;
  const gradNorm = clamp((gradHpa - 0.5) / 3.5, 0, 1);
  const pgfX = fs.forces?.pgf?.dir?.x ?? (isLow ? -1 : 1);

  const sKey = `${isLow}:${isStraight}:${pgfX.toFixed(1)}:${Math.round(gradNorm * 25)}:${opts.showIso}:${opts.isDark}`;
  if (sKey !== rig.lastSurfKey) {
    const pos = rig.surfGeo.attributes.position;
    const col = rig.surfGeo.attributes.color;
    const cTmp = new THREE.Color();
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const y = evalPressureSurfaceY(x, z, fs);
      pos.setY(i, y);
      const t = clamp((y - 0.08) / 0.78, 0, 1);
      if (isLow || isStraight) lerpColorHex([220, 62, 62], [59, 130, 214], t, cTmp);
      else lerpColorHex([37, 82, 148], [56, 189, 248], t, cTmp);
      col.setXYZ(i, cTmp.r, cTmp.g, cTmp.b);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    rig.surfGeo.computeVertexNormals();

    rig.contourGroup.visible = opts.showIso;
    if (opts.showIso) {
      for (let ci = 0; ci < rig.contourLines.length; ci += 1) {
        const line = rig.contourLines[ci];
        const pts = line.userData.ptsCache;
        const nSeg = pts.length - 1;
        for (let k = 0; k <= nSeg; k += 1) {
          let x = 0; let z = 0;
          if (isStraight) { x = lerp(-1.15, 1.15, ci / 3); z = lerp(-1.54, 1.54, k / nSeg); }
          else { const rr = 0.36 + ci * 0.35; const ang = (k / nSeg) * Math.PI * 2; x = Math.cos(ang) * rr; z = Math.sin(ang) * rr; }
          pts[k].x = x; pts[k].y = evalPressureSurfaceY(x, z, fs) + 0.014; pts[k].z = z;
        }
        updateOrbitRibbon3D(line, pts, {
          width: 0.022,
          color: opts.isDark ? 0xe2e8f0 : 0x0f172a,
          opacity: 0.86,
          closed: !isStraight
        });
      }
    }

    const rArr = rig.depthRibs.geometry.attributes.position.array;
    const rSegs = 12;
    let ptr = 0;
    for (let ri = 0; ri < 8; ri += 1) {
      for (let k = 0; k < rSegs; k += 1) {
        const t0 = k / rSegs; const t1 = (k + 1) / rSegs;
        let x0; let z0; let x1; let z1;
        if (isStraight) {
          const zc = lerp(-1.42, 1.42, ri / 7);
          x0 = lerp(-1.55, 1.55, t0); z0 = zc;
          x1 = lerp(-1.55, 1.55, t1); z1 = zc;
        } else {
          const ang = (ri / 8) * Math.PI * 2;
          const r0 = lerp(0.12, 1.50, t0); const r1 = lerp(0.12, 1.50, t1);
          x0 = Math.cos(ang) * r0; z0 = Math.sin(ang) * r0;
          x1 = Math.cos(ang) * r1; z1 = Math.sin(ang) * r1;
        }
        rArr[ptr++] = x0; rArr[ptr++] = evalPressureSurfaceY(x0, z0, fs) + 0.008; rArr[ptr++] = z0;
        rArr[ptr++] = x1; rArr[ptr++] = evalPressureSurfaceY(x1, z1, fs) + 0.008; rArr[ptr++] = z1;
      }
    }
    rig.depthRibs.geometry.attributes.position.needsUpdate = true;
    rig.depthRibs.material.color.setHex(opts.isDark ? 0xcbd5e1 : 0x1e293b);

    const cArr = rig.cornerPosts.geometry.attributes.position.array;
    const corners = [[-1.58, -1.58], [1.58, -1.58], [1.58, 1.58], [-1.58, 1.58]];
    let cp = 0;
    for (const [cx, cz] of corners) {
      cArr[cp++] = cx; cArr[cp++] = -0.02; cArr[cp++] = cz;
      cArr[cp++] = cx; cArr[cp++] = evalPressureSurfaceY(cx, cz, fs); cArr[cp++] = cz;
    }
    rig.cornerPosts.geometry.attributes.position.needsUpdate = true;
    rig.cornerPosts.material.color.setHex(opts.isDark ? 0x94a3b8 : 0x334155);
    rig.lastSurfKey = sKey;
  }

  // Soft helical vertical particle wisps surrounding center (NO solid cone poking H/L!)
  rig.vertWisps.visible = !isStraight;
  if (!isStraight) {
    const wPos = rig.wGeo.attributes.position.array;
    const wCol = rig.wGeo.attributes.color.array;
    const tangSign = fs.rotationSense === 'CCW' ? -1 : (fs.rotationSense === 'CW' ? 1 : 0);
    for (let i = 0; i < rig.wispCount; i += 1) {
      const u = ((i / rig.wispCount) + timeSec * 0.22) % 1;
      const frac = isLow ? u : 1 - u;
      const rad = lerp(0.24, 0.36, Math.sin(frac * Math.PI));
      const ang = (i * 2.399963) + tangSign * u * 3.1;
      wPos[i * 3] = Math.cos(ang) * rad;
      wPos[i * 3 + 1] = lerp(isLow ? 0.32 : 0.88, 1.24, frac);
      wPos[i * 3 + 2] = Math.sin(ang) * rad;
      if (isLow) { wCol[i * 3] = 0.39; wCol[i * 3 + 1] = 0.40; wCol[i * 3 + 2] = 0.95; }
      else { wCol[i * 3] = 0.96; wCol[i * 3 + 1] = 0.62; wCol[i * 3 + 2] = 0.08; }
    }
    rig.wGeo.attributes.position.needsUpdate = true;
    rig.wGeo.attributes.color.needsUpdate = true;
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

  const px = isStraight ? 0 : 0.72;
  const pz = 0;
  const py = evalPressureSurfaceY(px, pz, fs) + 0.09;
  rig.parcel.position.set(px, py, pz);

  const vecs = computeIsobar3DVectors(fs);
  const toTip = (v) => [px + v.dir.x * v.length, py, pz + v.dir.z * v.length];
  const pgfTip = toTip(vecs.pgf);
  const corTip = vecs.coriolis ? toTip(vecs.coriolis) : null;
  const fricTip = vecs.friction ? toTip(vecs.friction) : null;
  const windTip = toTip(vecs.wind);
  const centTip = vecs.centripetal ? toTip(vecs.centripetal) : null;

  if (opts.showForces) {
    setSlimScientificVector(rig.vecPgf, px, py, pz, pgfTip[0], pgfTip[1], pgfTip[2], vecs.pgf.colorHex);
    if (vecs.coriolis) setSlimScientificVector(rig.vecCor, px, py, pz, corTip[0], corTip[1], corTip[2], vecs.coriolis.colorHex);
    else rig.vecCor.visible = false;
    if (vecs.friction) setSlimScientificVector(rig.vecFric, px, py, pz, fricTip[0], fricTip[1], fricTip[2], vecs.friction.colorHex);
    else rig.vecFric.visible = false;
    setSlimScientificVector(rig.vecWind, px, py, pz, windTip[0], windTip[1], windTip[2], vecs.wind.colorHex);
    if (vecs.centripetal) setSlimScientificVector(rig.vecCent, px, py, pz, centTip[0], centTip[1], centTip[2], vecs.centripetal.colorHex);
    else rig.vecCent.visible = false;
  } else {
    rig.vecPgf.visible = rig.vecCor.visible = rig.vecFric.visible = rig.vecWind.visible = rig.vecCent.visible = false;
  }

  const sPos = rig.sGeo.attributes.position.array;
  const sCol = rig.sGeo.attributes.color.array;
  const crossRad = vecs.crossIsobarAngleDeg * (Math.PI / 180);
  const baseRgb = opts.isDark
    ? (isLow ? [52, 211, 153] : [56, 189, 248])
    : (isLow ? [6, 95, 70] : [7, 89, 133]);
  const tailRgb = opts.isDark ? [15, 23, 42] : [226, 238, 250];
  let vp = 0; let cp = 0;
  const sampleStreakPt = (i, uFrac) => {
    if (isStraight) {
      const colLane = lerp(-1.12, 1.12, (i % 6) / 5);
      const rowPhase = Math.floor(i / 6) / 8;
      const u = ((rowPhase + timeSec * 0.22 - uFrac * 0.16) % 1 + 1) % 1;
      const zSign = vecs.wind.dir.z >= 0 ? 1 : -1;
      const xShift = vecs.wind.dir.x * (u - 0.5) * 0.55;
      const x = clamp(colLane + xShift, -1.46, 1.46);
      const z = lerp(-1.42, 1.42, zSign > 0 ? u : 1 - u);
      return [x, evalPressureSurfaceY(x, z, fs) + 0.055, z];
    }
    const baseAng = rig.seeds[i * 3];
    const baseRad = rig.seeds[i * 3 + 1];
    const uHead = ((rig.seeds[i * 3 + 2] + timeSec * 0.24) % 1 + 1) % 1;
    const u = uHead - uFrac * 0.42;
    const ang = baseAng + vecs.particleTangSign * u * 2.15;
    const rad = clamp(baseRad + (isLow ? -1 : 1) * Math.sin(crossRad) * u * 0.56, 0.22, 1.46);
    const x = Math.cos(ang) * rad;
    const z = Math.sin(ang) * rad;
    return [x, evalPressureSurfaceY(x, z, fs) + 0.055, z];
  };
  for (let i = 0; i < rig.streakCount; i += 1) {
    for (let s = 0; s < rig.streakSegs; s += 1) {
      const f0 = (s + 1) / rig.streakSegs;
      const f1 = s / rig.streakSegs;
      const p0 = sampleStreakPt(i, f0);
      const p1 = sampleStreakPt(i, f1);
      sPos[vp++] = p0[0]; sPos[vp++] = p0[1]; sPos[vp++] = p0[2];
      sPos[vp++] = p1[0]; sPos[vp++] = p1[1]; sPos[vp++] = p1[2];
      const w0 = Math.pow(1 - f0, 1.25); const w1 = Math.pow(1 - f1, 1.25);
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

  // Derive numeric hPa labels DIRECTLY from evalIsobar3DPressureHpa (100% locked to PGF & slope!)
  const isobarLabels = [];
  if (opts.showIso) {
    if (isStraight) {
      for (const lx of [-1.15, 0, 1.15]) {
        const lz = 1.28;
        const pVal = Math.round(evalIsobar3DPressureHpa(lx, lz, fs));
        isobarLabels.push({
          ...projLocal(lx, evalPressureSurfaceY(lx, lz, fs) + 0.04, lz),
          text: `${pVal} hPa`
        });
      }
    } else {
      for (const rr of [0.36, 0.71, 1.41]) {
        const lx = -rr * 0.86; const lz = rr * 0.50;
        const pVal = Math.round(evalIsobar3DPressureHpa(lx, lz, fs));
        isobarLabels.push({
          ...projLocal(lx, evalPressureSurfaceY(lx, lz, fs) + 0.04, lz),
          text: `${pVal} hPa`
        });
      }
    }
  }

  return {
    center: projLocal(0, evalPressureSurfaceY(0, 0, fs) + 0.14, 0),
    parcel: projLocal(px, py, pz),
    pgfTip: projLocal(pgfTip[0] - vecs.pgf.dir.x * 0.18, py + 0.08, pgfTip[2] - vecs.pgf.dir.z * 0.18),
    corTip: corTip ? projLocal(corTip[0] * 0.86 + px * 0.14, py + 0.06, corTip[2] * 0.86 + pz * 0.14) : null,
    fricTip: fricTip ? projLocal(fricTip[0] * 0.90 + px * 0.10, py + 0.05, fricTip[2] * 0.90 + pz * 0.10) : null,
    windTip: projLocal(windTip[0] * 0.92 + px * 0.08, py + 0.06, windTip[2] * 0.92 + pz * 0.08),
    topWeather: projLocal(0, isLow ? 1.28 : 1.22, 0),
    highEdge: isStraight ? projLocal(-pgfX * 1.18, evalPressureSurfaceY(-pgfX * 1.18, -1.08, fs) + 0.12, -1.08) : null,
    lowEdge: isStraight ? projLocal(pgfX * 1.18, evalPressureSurfaceY(pgfX * 1.18, -1.08, fs) + 0.12, -1.08) : null,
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

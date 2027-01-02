/**
 * Atmospheric Circulation Phase 2 (v40) — Mode 3B Lazy 3D PBR Diorama
 *   3B: Solid Skirted Asian–Thai Monsoon 3D Relief Block (Natural Earth 50m MultiPolygon + Thailand)
 *       Covering 65°E–125°E, -6°S–40°N: India, Bay of Bengal, Sri Lanka, Andaman Sea, Myanmar,
 *       Thailand, Laos, Cambodia, Vietnam, Malay Peninsula, Sumatra, South China, Himalayas & Tibet!
 * Strict Guardrails:
 *   - Shares the single WebGL2 renderer owned by diorama-core.js (zero extra contexts)
 *   - Lazy singleton init on first 3D frame only (zero startup cost)
 *   - Zero internal rAF / setAnimationLoop
 *   - Zero ConeGeometry / CylinderGeometry / SphereGeometry
 *   - Night-safe PBR MeshStandardMaterial / MeshPhysicalMaterial + applySpriteDaylight
 *   - try/finally ACESFilmicToneMapping restoration
 */

import * as THREE from '../../share/vendor/three.module.min.js';
import * as d3Geo from '../../share/vendor/d3-geo.min.js';
import {
  clamp,
  lerp,
  lerpColorHex,
  ridgeFbm2D,
  fbm2D,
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
  createInstancedForest
} from '../../share/realworld/diorama-core.js?v=13';
import { getGeoData } from '../../share/realworld/cartography-engine.js?v=13';
import { createOrbitRibbon3D, updateOrbitRibbon3D } from '../../share/realworld/trajectory-ribbons-3d.js?v=13';
import {
  computeAsiaMonsoonTroughLat,
  getAsiaMonsoonPressureCenters,
  sampleAsiaMonsoonWind
} from '../core/physics-circulation3d.js?v=66';

const LON_MIN = 65;
const LON_MAX = 125;
const LAT_MIN = -6;
const LAT_MAX = 40;
const X_MIN = -3.0;
const X_MAX = 3.0;
const Z_MIN = -2.4; // North (+40N)
const Z_MAX = 2.4;  // South (-6S)
const BED_Y = -0.58;
const TREE_INSET = 0.45;

export const ASIA_BLOCK_BOUNDS = { x0: X_MIN, x1: X_MAX, z0: Z_MIN, z1: Z_MAX };

const _spriteColTmp = new THREE.Color();
function applySpriteDaylight(mat, baseHex, atmo, nightFloor = 0.44) {
  _spriteColTmp.setHex(baseHex);
  _spriteColTmp.multiplyScalar(lerp(nightFloor, 1.0, atmo.dayFactor));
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

function lonLatToXZ(lon, lat) {
  const x = lerp(X_MIN, X_MAX, (lon - LON_MIN) / (LON_MAX - LON_MIN));
  const z = lerp(Z_MAX, Z_MIN, (lat - LAT_MIN) / (LAT_MAX - LAT_MIN));
  return [x, z];
}

function xzToLonLat(x, z) {
  const lon = lerp(LON_MIN, LON_MAX, (x - X_MIN) / (X_MAX - X_MIN));
  const lat = lerp(LAT_MAX, LAT_MIN, (z - Z_MIN) / (Z_MAX - Z_MIN));
  return [lon, lat];
}

/**
 * Pure elevation boost for major Asian physical mountain chains.
 */
function sampleRidgeBoost(lon, lat) {
  const gauss = (lo0, la0, sx, sy, amp) => {
    const dx = (lon - lo0) / sx;
    const dy = (lat - la0) / sy;
    return amp * Math.exp(-(dx * dx + dy * dy));
  };
  const him = gauss(85.5, 29.2, 11.5, 2.7, 0.86);
  const tibet = gauss(89.5, 33.8, 12.0, 4.6, 0.62);
  const pamir = gauss(74.0, 36.8, 5.2, 3.0, 0.56);
  const hengduan = gauss(99.5, 28.5, 3.5, 4.5, 0.42);
  const tenas = gauss(98.4, 14.5, 1.35, 4.2, 0.24);
  const annam = gauss(106.5, 16.0, 1.85, 3.8, 0.22);
  const ghats = gauss(74.2, 14.5, 1.4, 4.8, 0.16);
  return Math.max(him, tibet, pamir, hengduan, tenas, annam, ghats);
}

/**
 * Pure cartographic & elevation query exported for Gate 13 unit tests.
 * Requires no DOM/Canvas.
 */
export function sampleAsiaReliefAtLonLat(lon, lat, geoData = getGeoData()) {
  const isLand = Boolean(geoData?.asiaLand && d3Geo.geoContains(geoData.asiaLand, [lon, lat]));
  const isThailand = Boolean(geoData?.thailandFeature && d3Geo.geoContains(geoData.thailandFeature, [lon, lat]));
  if (!isLand) {
    return { isLand: false, isThailand: false, elevation: -0.26 };
  }
  const [x, z] = lonLatToXZ(lon, lat);
  const boost = sampleRidgeBoost(lon, lat);
  const r = ridgeFbm2D(x * 1.4 + 2.3, z * 1.4 + 1.1, 3);
  const f = fbm2D(x * 1.1, z * 1.1, 3);
  const elevation = 0.05 + boost * (0.76 + 0.34 * r) + f * 0.06;
  return { isLand: true, isThailand, elevation };
}

/**
 * Deterministic tree placement candidates strictly inset >= 0.45 from all 4 block edges.
 */
export function getAsiaTreeAuditSpecs() {
  const raw = [];
  for (let i = 0; i < 160 && raw.length < 44; i += 1) {
    const fx = lerp(X_MIN + TREE_INSET, X_MAX - TREE_INSET, (i * 0.6180339887) % 1);
    const fz = lerp(Z_MIN + TREE_INSET, Z_MAX - TREE_INSET, (i * 0.7548776662) % 1);
    raw.push({ x: fx, z: fz });
  }
  return [{ name: '3B-asia-forest', bounds: ASIA_BLOCK_BOUNDS, items: raw }];
}

function rasterizeLandMask() {
  const gw = 256;
  const gh = 200;
  const geo = getGeoData();
  const c = document.createElement('canvas');
  c.width = gw;
  c.height = gh;
  const g = c.getContext('2d');
  if (!g) return { data: null, gw, gh, geoReady: false };
  g.fillStyle = '#000000';
  g.fillRect(0, 0, gw, gh);

  // Handles bare GeoJSON Polygon/MultiPolygon (from topojson.merge!), Feature, AND FeatureCollection!
  const drawGeo = (obj, fill) => {
    if (!obj) return;
    g.fillStyle = fill;
    const polys = [];
    const pushGeom = (geom) => {
      if (!geom) return;
      if (geom.type === 'Polygon') polys.push(geom.coordinates);
      else if (geom.type === 'MultiPolygon') geom.coordinates.forEach((p) => polys.push(p));
    };
    if (obj.type === 'FeatureCollection') {
      (obj.features || []).forEach((f) => pushGeom(f.geometry));
    } else if (obj.type === 'Feature') {
      pushGeom(obj.geometry);
    } else {
      pushGeom(obj);
    }
    for (const rings of polys) {
      g.beginPath();
      rings.forEach((ring) => {
        ring.forEach(([lo, la], i) => {
          const px = ((lo - LON_MIN) / (LON_MAX - LON_MIN)) * gw;
          const py = ((LAT_MAX - la) / (LAT_MAX - LAT_MIN)) * gh;
          if (i === 0) g.moveTo(px, py);
          else g.lineTo(px, py);
        });
        g.closePath();
      });
      g.fill('evenodd');
    }
  };

  if (geo.ready && geo.asiaLand) {
    drawGeo(geo.asiaLand, '#ff0000');
    if (geo.thailandFeature) drawGeo(geo.thailandFeature, '#ffff00');
  } else {
    const drawPoly = (pts, fill) => {
      g.fillStyle = fill;
      g.beginPath();
      pts.forEach(([la, lo], i) => {
        const px = ((lo - LON_MIN) / (LON_MAX - LON_MIN)) * gw;
        const py = ((LAT_MAX - la) / (LAT_MAX - LAT_MIN)) * gh;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      });
      g.closePath();
      g.fill();
    };
    drawPoly([[40, 65], [40, 125], [22, 120], [18, 108], [10, 105], [1, 104], [10, 98], [22, 90], [8, 77], [24, 68]], '#ff0000');
    drawPoly([[20, 98], [19, 101], [14, 105], [12, 101], [6, 101], [10, 98]], '#ffff00');
  }

  return { data: g.getImageData(0, 0, gw, gh).data, gw, gh, geoReady: Boolean(geo.ready) };
}

function buildUnderShadedCloudBand(count) {
  const group = new THREE.Group();
  const tex = getCloudPuffTexture();
  const topSprites = [];
  const baseSprites = [];
  for (let i = 0; i < count; i += 1) {
    const baseMat = new THREE.SpriteMaterial({
      map: tex,
      color: 0x6f829c,
      transparent: true,
      opacity: 0.48,
      depthWrite: false
    });
    const bSp = new THREE.Sprite(baseMat);
    bSp.scale.set(0.68, 0.24, 1);
    group.add(bSp);
    baseSprites.push(bSp);

    const topMat = new THREE.SpriteMaterial({
      map: tex,
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.78,
      depthWrite: false
    });
    const tSp = new THREE.Sprite(topMat);
    tSp.scale.set(0.62, 0.28, 1);
    group.add(tSp);
    topSprites.push(tSp);
  }
  return { group, topSprites, baseSprites };
}

let asiaState = null;

function initAsiaScene() {
  const mask = rasterizeLandMask();
  const sampleMask = (lon, lat) => {
    if (!mask.data) return { land: false, thai: false };
    const ix = clamp(Math.floor(((lon - LON_MIN) / (LON_MAX - LON_MIN)) * (mask.gw - 1)), 0, mask.gw - 1);
    const iy = clamp(Math.floor(((LAT_MAX - lat) / (LAT_MAX - LAT_MIN)) * (mask.gh - 1)), 0, mask.gh - 1);
    const idx = (iy * mask.gw + ix) * 4;
    return { land: mask.data[idx] > 100, thai: mask.data[idx + 1] > 100 };
  };

  const heightFn = (x, z) => {
    const [lon, lat] = xzToLonLat(x, z);
    const m = sampleMask(lon, lat);
    if (!m.land) return -0.24;
    const boost = sampleRidgeBoost(lon, lat);
    const r = ridgeFbm2D(x * 1.4 + 2.3, z * 1.4 + 1.1, 3);
    const f = fbm2D(x * 1.1, z * 1.1, 3);
    return 0.05 + boost * (0.76 + 0.34 * r) + f * 0.06;
  };

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 50);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.05);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.52);
  sun.position.set(-4.2, 8.2, 4.8);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.44);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  // Solid skirted geological relief block (all 4 cutaway sides + floor closed!)
  const terrain = buildHeightmapDiorama(X_MIN, X_MAX, Z_MIN, Z_MAX, 88, 70, heightFn, BED_Y, (x, y, z, slope, out) => {
    const [lon, lat] = xzToLonLat(x, z);
    const m = sampleMask(lon, lat);
    if (!m.land) {
      lerpColorHex([14, 42, 72], [28, 86, 118], clamp((y + 0.28) * 3.5, 0, 1), out);
    } else if (y > 0.56) {
      lerpColorHex([174, 184, 196], [248, 250, 252], clamp((y - 0.56) * 3.4, 0, 1), out);
    } else if (y > 0.30) {
      lerpColorHex([126, 114, 92], [168, 154, 134], clamp((y - 0.30) * 3.2 + slope * 0.35, 0, 1), out);
    } else if (m.thai) {
      lerpColorHex([22, 154, 100], [44, 178, 116], clamp(y * 3.2, 0, 1), out);
    } else if (lon < 74 && lat > 23) {
      // Thar desert / dry NW India tint
      lerpColorHex([182, 158, 108], [136, 128, 88], clamp(slope * 1.4, 0, 1), out);
    } else {
      lerpColorHex([54, 124, 68], [112, 138, 84], clamp((lat - 10) / 30, 0, 1), out);
    }
  });
  scene.add(terrain.group);

  // Tropical forests strictly inset >= 0.45 from block edges AND buffered away from coastal cliffs!
  const candidates = getAsiaTreeAuditSpecs()[0].items;
  const forestItems = [];
  const isSolidInteriorLand = (px, pz) => {
    for (const [ox, oz] of [[0, 0], [-0.18, 0], [0.18, 0], [0, -0.18], [0, 0.18]]) {
      const [lo, la] = xzToLonLat(px + ox, pz + oz);
      if (!sampleMask(lo, la).land) return false;
    }
    return true;
  };
  for (const pt of candidates) {
    if (!isSolidInteriorLand(pt.x, pt.z)) continue;
    const [lo, la] = xzToLonLat(pt.x, pt.z);
    const m = sampleMask(lo, la);
    const hy = heightFn(pt.x, pt.z);
    if (hy > 0.22) continue;
    forestItems.push({ x: pt.x, z: pt.z, scale: m.thai ? 0.24 : 0.20, color: m.thai ? 0xb4efc8 : 0xc8e4bc });
  }
  scene.add(createInstancedForest(forestItems, { biome: 'broadleaf', heightFn }).group);

  // Rippled ocean surface + closed translucent subsurface water slab
  const rippleTex = getWaterRippleTexture(5.0, 4.0);
  const oceanTop = new THREE.Mesh(
    new THREE.PlaneGeometry(X_MAX - X_MIN - 0.02, Z_MAX - Z_MIN - 0.02, 32, 24),
    new THREE.MeshPhysicalMaterial({
      color: 0x0284c7, transparent: true, opacity: 0.78, roughness: 0.16, metalness: 0.08,
      bumpMap: rippleTex, bumpScale: 0.022, side: THREE.DoubleSide
    })
  );
  oceanTop.rotation.x = -Math.PI * 0.5;
  oceanTop.position.set(0, -0.02, 0);
  scene.add(oceanTop);

  const oceanVol = new THREE.Mesh(
    new THREE.BoxGeometry(X_MAX - X_MIN - 0.06, 0.24, Z_MAX - Z_MIN - 0.06),
    new THREE.MeshStandardMaterial({ color: 0x0369a1, transparent: true, opacity: 0.28, depthWrite: false })
  );
  oceanVol.position.set(0, -0.15, 0);
  scene.add(oceanVol);

  // Under-shaded ITCZ Cloud Trough Band + Golden Dashed Trough Line
  const itczClouds = buildUnderShadedCloudBand(16);
  scene.add(itczClouds.group);
  const itczLine = createOrbitRibbon3D(THREE, { maxPoints: 17, width: 0.055, color: 0xfbbf24, opacity: 0.92, closed: false });
  itczLine.userData.ptsCache = Array.from({ length: 17 }, () => ({ x: 0, y: 0, z: 0 }));
  scene.add(itczLine);

  // Rain Veil Sprites (SW Andaman vs NE Southern Gulf)
  const rainTex = getRainVeilTexture();
  const rainSW = new THREE.Sprite(new THREE.SpriteMaterial({ map: rainTex, color: 0x10b981, transparent: true, opacity: 0.56, depthWrite: false }));
  const [swX, swZ] = lonLatToXZ(97.4, 10.5);
  rainSW.position.set(swX, 0.30, swZ);
  rainSW.scale.set(0.64, 0.72, 1);
  const rainNE = new THREE.Sprite(new THREE.SpriteMaterial({ map: rainTex, color: 0x3b82f6, transparent: true, opacity: 0.56, depthWrite: false }));
  const [neX, neZ] = lonLatToXZ(101.2, 8.6);
  rainNE.position.set(neX, 0.30, neZ);
  rainNE.scale.set(0.64, 0.72, 1);
  scene.add(rainSW, rainNE);

  // H / L Pressure Beacon Rings seated smoothly above local terrain/ocean
  const makeBeacon = (col) => {
    const grp = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.24, 24),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.90, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI * 0.5;
    grp.add(ring);
    scene.add(grp);
    return grp;
  };
  const lowBeacon = makeBeacon(0xdc2626);
  const highBeacon = makeBeacon(0x2563eb);

  // Smooth curved 3D monsoon streamline streaks (84 RK2 curves x 6 segments — ZERO rigid pipe arrows!)
  const sCount = 84;
  const sSegs = 6;
  const sGeo = new THREE.BufferGeometry();
  sGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sCount * sSegs * 2 * 3), 3));
  sGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(sCount * sSegs * 2 * 3), 3));
  const streamLines = new THREE.LineSegments(sGeo, new THREE.LineBasicMaterial({
    vertexColors: true, transparent: true, opacity: 0.90, depthWrite: false
  }));
  scene.add(streamLines);

  const sSeeds = new Float32Array(sCount * 3);
  for (let i = 0; i < sCount; i += 1) {
    sSeeds[i * 3] = lerp(LON_MIN + 2, LON_MAX - 2, (i * 0.6180339887) % 1);
    sSeeds[i * 3 + 1] = lerp(LAT_MIN + 2, LAT_MAX - 2, (i * 0.7548776662) % 1);
    sSeeds[i * 3 + 2] = (i * 0.371) % 1;
  }

  // High-density GPU monsoon airflow particles
  const pCount = 340;
  const pBuf = new Float32Array(pCount * 3); // [lon, lat, life]
  for (let i = 0; i < pCount; i += 1) {
    pBuf[i * 3] = lerp(LON_MIN + 2, LON_MAX - 2, (i * 0.6180339887) % 1);
    pBuf[i * 3 + 1] = lerp(LAT_MIN + 2, LAT_MAX - 2, (i * 0.7548776662) % 1);
    pBuf[i * 3 + 2] = (i * 0.314159) % 1;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  const pMat = new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.12,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
    blending: THREE.NormalBlending
  });
  const pPts = new THREE.Points(pGeo, pMat);
  scene.add(pPts);

  asiaState = {
    scene, camera, lights: { hemi, sun, rim },
    geoReady: mask.geoReady, rippleTex, heightFn,
    itczClouds, itczLine, rainSW, rainNE, lowBeacon, highBeacon,
    streamLines, sGeo, sCount, sSegs, sSeeds,
    pPts, pGeo, pMat, pBuf, pCount, lastKey: '', lastTime: -1
  };
  return asiaState;
}

export function renderAsiaMonsoonDiorama3D(ctx, rect, mData = {}, cameraOpts = {}, timeSec = 0, renderOpts = {}) {
  if (typeof document === 'undefined') return { rendered: false };
  const renderer = getSharedWebGLRenderer();
  if (!renderer) return { rendered: false };

  if (asiaState && !asiaState.geoReady && getGeoData().ready) {
    disposeMode3Dioramas3D();
  }
  if (!asiaState) asiaState = initAsiaScene();

  const s = asiaState;
  const isDark = renderOpts.isDark !== false;
  const dpr = Math.max(1, Math.min(2, renderOpts.dpr || 1));
  const w = Math.max(64, Math.round(rect.w));
  const h = Math.max(64, Math.round(rect.h));

  const monthIdx = ((Number(mData.monthIndex ?? 5) % 12) + 12) % 12;
  const mStr = clamp(mData.monsoonStrength ?? 1.0, 0.3, 1.6);
  const centers = getAsiaMonsoonPressureCenters(monthIdx, mStr);
  const isSW = centers.regime === 'SW';
  const isNE = centers.regime === 'NE';
  const atmo = applyTimeOfDayAtmosphere(s.lights, isSW ? 13.5 : 15.0, isDark);

  s.rippleTex.offset.x = (timeSec * (isSW ? 0.025 : -0.025)) % 1;
  s.rippleTex.offset.y = (timeSec * (isSW ? -0.025 : 0.025)) % 1;
  s.pMat.blending = isDark ? THREE.AdditiveBlending : THREE.NormalBlending;

  s.rainSW.visible = isSW;
  s.rainNE.visible = isNE;
  if (isSW) applySpriteDaylight(s.rainSW.material, 0x059669, atmo, 0.55);
  if (isNE) applySpriteDaylight(s.rainNE.material, 0x2563eb, atmo, 0.55);

  const key = `${monthIdx}:${Math.round(mStr * 10)}:${isDark}`;
  if (key !== s.lastKey) {
    const itczPts = s.itczLine.userData.ptsCache;
    for (let i = 0; i <= 16; i += 1) {
      const lon = lerp(67, 123, i / 16);
      const lat = clamp(computeAsiaMonsoonTroughLat(lon, monthIdx), LAT_MIN + 2, LAT_MAX - 2);
      const [ix, iz] = lonLatToXZ(lon, lat);
      const hy = Math.max(0.06, s.heightFn(ix, iz));
      itczPts[i].x = ix; itczPts[i].y = hy + 0.14; itczPts[i].z = iz;
    }
    updateOrbitRibbon3D(s.itczLine, itczPts, {
      cameraPos: s.camera?.position,
      width: 0.055,
      color: isDark ? 0xfbbf24 : 0xb45309,
      opacity: 0.92
    });

    const nC = s.itczClouds.topSprites.length;
    for (let i = 0; i < nC; i += 1) {
      const lon = lerp(68, 122, i / (nC - 1));
      const lat = clamp(computeAsiaMonsoonTroughLat(lon, monthIdx), LAT_MIN + 2, LAT_MAX - 2);
      const [cx, cz] = lonLatToXZ(lon, lat);
      const hy = Math.max(0.06, s.heightFn(cx, cz));
      s.itczClouds.baseSprites[i].position.set(cx, hy + 0.28 + (i % 2) * 0.04, cz);
      s.itczClouds.topSprites[i].position.set(cx, hy + 0.36 + (i % 2) * 0.04, cz);
      applySpriteDaylight(s.itczClouds.baseSprites[i].material, isDark ? 0x64748b : 0x64748b, atmo, 0.55);
      applySpriteDaylight(s.itczClouds.topSprites[i].material, 0xf8fafc, atmo, 0.55);
    }

    if (centers.low) {
      const lLon = clamp(centers.low.lon, LON_MIN + 2, LON_MAX - 2);
      const lLat = clamp(centers.low.lat, LAT_MIN + 2, LAT_MAX - 2);
      const [lx, lz] = lonLatToXZ(lLon, lLat);
      s.lowBeacon.position.set(lx, Math.max(0.10, s.heightFn(lx, lz)) + 0.26, lz);
      s.lowBeacon.visible = true;
    } else s.lowBeacon.visible = false;
    if (centers.high) {
      const hLon = clamp(centers.high.lon, LON_MIN + 2, LON_MAX - 2);
      const hLat = clamp(centers.high.lat, LAT_MIN + 2, LAT_MAX - 2);
      const [hx, hz] = lonLatToXZ(hLon, hLat);
      s.highBeacon.position.set(hx, Math.max(0.10, s.heightFn(hx, hz)) + 0.26, hz);
      s.highBeacon.visible = true;
    } else s.highBeacon.visible = false;

    s.lastKey = key;
  }

  // Update 84 curved RK2 monsoon streamline streaks synchronously (ZERO rigid pipe arrows!)
  const sPos = s.sGeo.attributes.position.array;
  const sCol = s.sGeo.attributes.color.array;
  const headRgb = isSW
    ? (isDark ? [56, 189, 248] : [2, 132, 199])
    : (isNE ? (isDark ? [147, 197, 253] : [37, 99, 235]) : (isDark ? [251, 191, 36] : [180, 83, 9]));
  const tailRgb = isDark ? [15, 23, 42] : [214, 232, 248];
  let vp = 0; let cp = 0;
  for (let i = 0; i < s.sCount; i += 1) {
    const phase = (s.sSeeds[i * 3 + 2] + timeSec * 0.22) % 1;
    let lo = s.sSeeds[i * 3];
    let la = s.sSeeds[i * 3 + 1];
    // Pre-advect head smoothly by phase along wind field
    for (let k = 0; k < 4; k += 1) {
      const v = sampleAsiaMonsoonWind(la, lo, monthIdx, mStr);
      lo += v.u * phase * 2.2;
      la += v.v * phase * 2.2;
      if (lo < LON_MIN + 1 || lo > LON_MAX - 1 || la < LAT_MIN + 1 || la > LAT_MAX - 1) {
        lo = s.sSeeds[i * 3]; la = s.sSeeds[i * 3 + 1];
        break;
      }
    }
    const pts = [];
    for (let seg = 0; seg <= s.sSegs; seg += 1) {
      const cLo = clamp(lo, LON_MIN + 1, LON_MAX - 1);
      const cLa = clamp(la, LAT_MIN + 1, LAT_MAX - 1);
      const [rx, rz] = lonLatToXZ(cLo, cLa);
      pts.push([rx, Math.max(0.10, s.heightFn(rx, rz)) + 0.14, rz]);
      // Step backward along wind vector using RK2 midpoint so streak trails behind head
      const v1 = sampleAsiaMonsoonWind(cLa, cLo, monthIdx, mStr);
      const mLo = clamp(cLo - v1.u * 0.65, LON_MIN + 1, LON_MAX - 1);
      const mLa = clamp(cLa - v1.v * 0.65, LAT_MIN + 1, LAT_MAX - 1);
      const v2 = sampleAsiaMonsoonWind(mLa, mLo, monthIdx, mStr);
      const sp = Math.hypot(v2.u, v2.v) || 1;
      lo = cLo - (v2.u / sp) * 1.15;
      la = cLa - (v2.v / sp) * 1.15;
    }
    for (let seg = 0; seg < s.sSegs; seg += 1) {
      const p0 = pts[seg + 1]; const p1 = pts[seg];
      sPos[vp++] = p0[0]; sPos[vp++] = p0[1]; sPos[vp++] = p0[2];
      sPos[vp++] = p1[0]; sPos[vp++] = p1[1]; sPos[vp++] = p1[2];
      const w0 = Math.pow(1 - (seg + 1) / s.sSegs, 1.2);
      const w1 = Math.pow(1 - seg / s.sSegs, 1.2);
      sCol[cp++] = lerp(tailRgb[0], headRgb[0], w0) / 255;
      sCol[cp++] = lerp(tailRgb[1], headRgb[1], w0) / 255;
      sCol[cp++] = lerp(tailRgb[2], headRgb[2], w0) / 255;
      sCol[cp++] = lerp(tailRgb[0], headRgb[0], w1) / 255;
      sCol[cp++] = lerp(tailRgb[1], headRgb[1], w1) / 255;
      sCol[cp++] = lerp(tailRgb[2], headRgb[2], w1) / 255;
    }
  }
  s.sGeo.attributes.position.needsUpdate = true;
  s.sGeo.attributes.color.needsUpdate = true;

  // Advect GPU flow particles synchronously when time advances (zero internal rAF)
  const dt = s.lastTime >= 0 ? clamp(timeSec - s.lastTime, 0, 0.06) : 0;
  s.lastTime = timeSec;
  const pArr = s.pGeo.attributes.position.array;
  const cArr = s.pGeo.attributes.color.array;
  for (let i = 0; i < s.pCount; i += 1) {
    let lo = s.pBuf[i * 3];
    let la = s.pBuf[i * 3 + 1];
    let life = s.pBuf[i * 3 + 2];
    if (dt > 0) {
      const v = sampleAsiaMonsoonWind(la, lo, monthIdx, mStr);
      lo += v.u * dt * 5.2;
      la += v.v * dt * 5.2;
      life += dt * 0.25;
      if (life > 1 || lo < LON_MIN + 1 || lo > LON_MAX - 1 || la < LAT_MIN + 1 || la > LAT_MAX - 1) {
        lo = lerp(LON_MIN + 2, LON_MAX - 2, ((i * 0.6180339887 + timeSec * 0.13) % 1 + 1) % 1);
        la = lerp(LAT_MIN + 2, LAT_MAX - 2, ((i * 0.7548776662 + timeSec * 0.17) % 1 + 1) % 1);
        life = 0;
      }
      s.pBuf[i * 3] = lo; s.pBuf[i * 3 + 1] = la; s.pBuf[i * 3 + 2] = life;
    }
    const [px, pz] = lonLatToXZ(lo, la);
    pArr[i * 3] = px;
    pArr[i * 3 + 1] = Math.max(0.10, s.heightFn(px, pz)) + 0.12;
    pArr[i * 3 + 2] = pz;
    if (isSW) { cArr[i * 3] = isDark ? 0.22 : 0.02; cArr[i * 3 + 1] = isDark ? 0.85 : 0.52; cArr[i * 3 + 2] = isDark ? 0.98 : 0.78; }
    else if (isNE) { cArr[i * 3] = isDark ? 0.58 : 0.15; cArr[i * 3 + 1] = isDark ? 0.78 : 0.39; cArr[i * 3 + 2] = isDark ? 1.0 : 0.92; }
    else { cArr[i * 3] = isDark ? 0.98 : 0.78; cArr[i * 3 + 1] = isDark ? 0.75 : 0.45; cArr[i * 3 + 2] = 0.08; }
  }
  s.pGeo.attributes.position.needsUpdate = true;
  s.pGeo.attributes.color.needsUpdate = true;

  const prevToneMapping = renderer.toneMapping;
  const prevExposure = renderer.toneMappingExposure;
  try {
    setSharedRendererSize(w, h, dpr);
    renderer.toneMapping = DIORAMA_TONE_MAPPING;
    renderer.toneMappingExposure = DIORAMA_TONE_EXPOSURE;
    positionOrbitCamera(
      s.camera,
      cameraOpts.asiaMonsoonYawDeg ?? cameraOpts.yawDeg ?? 0,
      cameraOpts.asiaMonsoonPitchDeg ?? cameraOpts.pitchDeg ?? 42,
      cameraOpts.asiaMonsoonZoom ?? cameraOpts.zoom ?? 1.0,
      { baseDist: 8.2, target: [0, 0.12, 0.08], aspect: w / h }
    );
    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);
  } finally {
    renderer.toneMapping = prevToneMapping;
    renderer.toneMappingExposure = prevExposure;
  }

  const tmp = new THREE.Vector3();
  const clampAnchor = (p) => ({
    sx: clamp(p.sx, rect.x + 28, rect.x + rect.w - 28),
    sy: clamp(p.sy, rect.y + 44, rect.y + rect.h - 24),
    visible: p.visible
  });
  const projLonLat = (lo, la, yOffset = 0.22) => {
    const cLo = clamp(lo, LON_MIN + 1, LON_MAX - 1);
    const cLa = clamp(la, LAT_MIN + 1, LAT_MAX - 1);
    const [ax, az] = lonLatToXZ(cLo, cLa);
    const ay = Math.max(0.08, s.heightFn(ax, az)) + yOffset;
    return clampAnchor(projectWorldPt(ax, ay, az, s.camera, rect, tmp));
  };
  const midItczLat = computeAsiaMonsoonTroughLat(99, monthIdx);
  return {
    rendered: true,
    anchors: {
      thailand: projLonLat(103.6, 16.4, 0.34),
      himalaya: projLonLat(86.0, 29.8, 0.18),
      andaman: projLonLat(95.6, 10.2, 0.22),
      gulf: projLonLat(101.8, 8.2, 0.22),
      low: centers.low ? projLonLat(centers.low.lon, centers.low.lat, 0.36) : { visible: false },
      high: centers.high ? projLonLat(centers.high.lon, centers.high.lat, 0.36) : { visible: false },
      itczMid: projLonLat(81.5, midItczLat, 0.62)
    }
  };
}

export function disposeMode3Dioramas3D() {
  if (asiaState) {
    disposeObjectTree(asiaState.scene);
    asiaState.rippleTex?.dispose?.();
    asiaState = null;
  }
}

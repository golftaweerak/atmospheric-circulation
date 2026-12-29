/**
 * Atmospheric Circulation Phase 2 — Mode 3B Lazy 3D PBR Diorama
 *   3B: Asian–Thai Monsoon 3D Relief Terrain (Natural Earth rasterized land/Thailand + Himalayas/Tibet)
 *       + Migrating ITCZ Cloud Trough + SW/NE GPU Airflow Particles & Flow Ribbons + H/L Beacons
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
  lerpColorHex,
  ridgeFbm2D,
  fbm2D,
  getGlowDotTexture,
  getRainVeilTexture,
  getWaterRippleTexture,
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
  createInstancedForest
} from '../../share/realworld/diorama-core.js?v=10';
import { getGeoData } from '../../share/realworld/cartography-engine.js?v=10';
import {
  computeAsiaMonsoonTroughLat,
  getAsiaMonsoonPressureCenters,
  sampleAsiaMonsoonWind
} from '../core/physics-circulation3d.js?v=39';

const LON_MIN = 66;
const LON_MAX = 126;
const LAT_MIN = -10;
const LAT_MAX = 40;
const X_MIN = -3.0;
const X_MAX = 3.0;
const Z_MIN = -2.4; // North (+40N)
const Z_MAX = 2.4;  // South (-10S)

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

function rasterizeLandMask() {
  const gw = 144;
  const gh = 112;
  const geo = getGeoData();
  const c = document.createElement('canvas');
  c.width = gw;
  c.height = gh;
  const g = c.getContext('2d');
  if (!g) return { data: null, gw, gh, geoReady: false };
  g.fillStyle = '#000000';
  g.fillRect(0, 0, gw, gh);

  const drawGeo = (feature, fill) => {
    if (!feature) return;
    g.fillStyle = fill;
    const polys = [];
    if (feature.type === 'FeatureCollection') {
      feature.features.forEach((f) => {
        if (f.geometry?.type === 'Polygon') polys.push(f.geometry.coordinates);
        else if (f.geometry?.type === 'MultiPolygon') f.geometry.coordinates.forEach((p) => polys.push(p));
      });
    } else if (feature.geometry?.type === 'Polygon') {
      polys.push(feature.geometry.coordinates);
    } else if (feature.geometry?.type === 'MultiPolygon') {
      feature.geometry.coordinates.forEach((p) => polys.push(p));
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
    // Minimal rough fallback until TopoJSON finishes loading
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
    drawPoly([[40, 66], [40, 126], [22, 120], [18, 108], [10, 105], [1, 104], [10, 98], [22, 90], [8, 77], [24, 68]], '#ff0000');
    drawPoly([[20, 98], [19, 101], [14, 105], [12, 101], [6, 101], [10, 98]], '#ffff00');
  }

  return { data: g.getImageData(0, 0, gw, gh).data, gw, gh, geoReady: Boolean(geo.ready) };
}

function sampleRidgeBoost(lon, lat) {
  const gauss = (lo0, la0, sx, sy, amp) => {
    const dx = (lon - lo0) / sx;
    const dy = (lat - la0) / sy;
    return amp * Math.exp(-(dx * dx + dy * dy));
  };
  const him = gauss(86, 29.0, 11.5, 2.5, 0.72);
  const tibet = gauss(89, 33.5, 11.0, 4.4, 0.50);
  const tenas = gauss(98.5, 14.5, 1.3, 4.2, 0.20);
  const annam = gauss(106.5, 16.0, 1.8, 3.6, 0.18);
  return Math.max(him, tibet, tenas, annam);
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
    if (!m.land) return -0.26;
    const boost = sampleRidgeBoost(lon, lat);
    const r = ridgeFbm2D(x * 1.4 + 2.3, z * 1.4 + 1.1, 3);
    const f = fbm2D(x * 1.1, z * 1.1, 3);
    return 0.05 + boost * (0.72 + 0.36 * r) + f * 0.06;
  };

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1.5, 0.1, 45);
  const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.05);
  const sun = new THREE.DirectionalLight(0xfff7ed, 1.48);
  sun.position.set(-4.2, 7.6, 4.4);
  const rim = new THREE.DirectionalLight(0x38bdf8, 0.44);
  rim.position.set(4.5, 2.5, -4.5);
  scene.add(hemi, sun, rim);

  const terrain = buildHeightmapDiorama(X_MIN, X_MAX, Z_MIN, Z_MAX, 76, 60, heightFn, -0.44, (x, y, z, slope, out) => {
    const [lon, lat] = xzToLonLat(x, z);
    const m = sampleMask(lon, lat);
    if (!m.land) {
      lerpColorHex([14, 40, 68], [24, 68, 98], clamp((y + 0.28) * 4.0, 0, 1), out);
    } else if (y > 0.52) {
      lerpColorHex([168, 178, 190], [246, 249, 252], clamp((y - 0.52) * 3.8, 0, 1), out);
    } else if (y > 0.28) {
      lerpColorHex([122, 114, 92], [164, 152, 134], clamp((y - 0.28) * 3.5 + slope * 0.4, 0, 1), out);
    } else if (m.thai) {
      lerpColorHex([24, 156, 102], [44, 176, 116], clamp(y * 3.0, 0, 1), out);
    } else {
      lerpColorHex([56, 126, 72], [116, 138, 86], clamp((lat - 10) / 30, 0, 1), out);
    }
  });
  scene.add(terrain.group);

  // Tropical forests scattered across Thailand & Indochina lowlands
  const forestItems = [];
  for (let i = 0; i < 160 && forestItems.length < 44; i += 1) {
    const fx = lerp(X_MIN + 0.3, X_MAX - 0.3, (i * 0.6180339887) % 1);
    const fz = lerp(Z_MIN + 0.4, Z_MAX - 0.4, (i * 0.7548776662) % 1);
    const [lo, la] = xzToLonLat(fx, fz);
    const m = sampleMask(lo, la);
    if (!m.land) continue;
    const hy = heightFn(fx, fz);
    if (hy > 0.24) continue;
    forestItems.push({ x: fx, z: fz, scale: m.thai ? 0.28 : 0.24, color: m.thai ? 0xb4efc8 : 0xc8e4bc });
  }
  scene.add(createInstancedForest(forestItems, { biome: 'broadleaf', heightFn }).group);

  // Rippled Indian Ocean / Andaman / Gulf / SCS slab
  const rippleTex = getWaterRippleTexture(5.0, 4.0);
  const oceanTop = new THREE.Mesh(
    new THREE.PlaneGeometry(X_MAX - X_MIN - 0.02, Z_MAX - Z_MIN - 0.02, 32, 24),
    new THREE.MeshPhysicalMaterial({
      color: 0x0284c7, transparent: true, opacity: 0.76, roughness: 0.16, metalness: 0.08,
      bumpMap: rippleTex, bumpScale: 0.020, side: THREE.DoubleSide
    })
  );
  oceanTop.rotation.x = -Math.PI * 0.5;
  oceanTop.position.set(0, -0.02, 0);
  scene.add(oceanTop);

  // ITCZ Cloud Trough Band + Golden Tube Line
  const itczClouds = createLayeredPuffBank(18, (i) => ({
    x: lerp(-2.7, 2.7, i / 17), y: 0.46, z: 0, sx: 0.62, sy: 0.30, col: 0xf1f5f9, op: 0.60
  }));
  scene.add(itczClouds.group);
  const itczLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(Array.from({ length: 17 }, () => new THREE.Vector3())),
    new THREE.LineDashedMaterial({ color: 0xfbbf24, dashSize: 0.16, gapSize: 0.10, transparent: true, opacity: 0.94 })
  );
  scene.add(itczLine);

  // Rain Veil Sprites (SW Andaman vs NE Southern Gulf)
  const rainTex = getRainVeilTexture();
  const rainSW = new THREE.Sprite(new THREE.SpriteMaterial({ map: rainTex, color: 0x34d399, transparent: true, opacity: 0.55, depthWrite: false }));
  const [swX, swZ] = lonLatToXZ(97.4, 10.5);
  rainSW.position.set(swX, 0.32, swZ);
  rainSW.scale.set(0.68, 0.76, 1);
  const rainNE = new THREE.Sprite(new THREE.SpriteMaterial({ map: rainTex, color: 0x60a5fa, transparent: true, opacity: 0.55, depthWrite: false }));
  const [neX, neZ] = lonLatToXZ(101.2, 8.6);
  rainNE.position.set(neX, 0.32, neZ);
  rainNE.scale.set(0.68, 0.76, 1);
  scene.add(rainSW, rainNE);

  // H / L Pressure Beacon Rings
  const makeBeacon = (col) => {
    const grp = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.14, 0.24, 24),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.88, side: THREE.DoubleSide, depthWrite: false })
    );
    ring.rotation.x = -Math.PI * 0.5;
    grp.add(ring);
    scene.add(grp);
    return grp;
  };
  const lowBeacon = makeBeacon(0xef4444);
  const highBeacon = makeBeacon(0x3b82f6);

  // 3D Flow Ribbons (4 major seasonal monsoon trajectories)
  const ribbons = [0, 1, 2, 3].map(() => {
    const r = createFlowRibbon(0x38bdf8, 0.022, 0.84);
    scene.add(r);
    return r;
  });

  // High-density GPU monsoon airflow particles
  const pCount = 360;
  const pBuf = new Float32Array(pCount * 3); // [lon, lat, life]
  for (let i = 0; i < pCount; i += 1) {
    pBuf[i * 3] = lerp(LON_MIN + 2, LON_MAX - 2, (i * 0.6180339887) % 1);
    pBuf[i * 3 + 1] = lerp(LAT_MIN + 2, LAT_MAX - 2, (i * 0.7548776662) % 1);
    pBuf[i * 3 + 2] = (i * 0.314159) % 1;
  }
  const pGeo = new THREE.BufferGeometry();
  pGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  pGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pCount * 3), 3));
  const pPts = new THREE.Points(pGeo, new THREE.PointsMaterial({
    map: getGlowDotTexture(),
    vertexColors: true,
    size: 0.11,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.90,
    depthWrite: false,
    blending: THREE.AdditiveBlending
  }));
  scene.add(pPts);

  asiaState = {
    scene, camera, lights: { hemi, sun, rim },
    geoReady: mask.geoReady, rippleTex,
    itczClouds, itczLine, rainSW, rainNE, lowBeacon, highBeacon,
    ribbons, pPts, pGeo, pBuf, pCount, lastKey: '', lastTime: -1
  };
  return asiaState;
}

export function renderAsiaMonsoonDiorama3D(ctx, rect, mData = {}, cameraOpts = {}, timeSec = 0, renderOpts = {}) {
  if (typeof document === 'undefined') return { rendered: false };
  const renderer = getSharedWebGLRenderer();
  if (!renderer) return { rendered: false };

  // Rebuild once Natural Earth TopoJSON becomes ready if initially built with fallback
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

  s.rainSW.visible = isSW;
  s.rainNE.visible = isNE;
  if (isSW) applySpriteDaylight(s.rainSW.material, 0x34d399, atmo, 0.45);
  if (isNE) applySpriteDaylight(s.rainNE.material, 0x60a5fa, atmo, 0.45);

  const key = `${monthIdx}:${Math.round(mStr * 10)}`;
  if (key !== s.lastKey) {
    const itczPos = s.itczLine.geometry.attributes.position.array;
    for (let i = 0; i <= 16; i += 1) {
      const lon = lerp(68, 122, i / 16);
      const lat = computeAsiaMonsoonTroughLat(lon, monthIdx);
      const [ix, iz] = lonLatToXZ(lon, lat);
      itczPos[i * 3] = ix; itczPos[i * 3 + 1] = 0.24; itczPos[i * 3 + 2] = iz;
    }
    s.itczLine.geometry.attributes.position.needsUpdate = true;
    s.itczLine.computeLineDistances();

    for (let i = 0; i < s.itczClouds.sprites.length; i += 1) {
      const sp = s.itczClouds.sprites[i];
      const lon = lerp(70, 120, i / (s.itczClouds.sprites.length - 1));
      const lat = computeAsiaMonsoonTroughLat(lon, monthIdx);
      const [cx, cz] = lonLatToXZ(lon, lat);
      sp.position.set(cx, 0.40 + (i % 2) * 0.06, cz);
      applySpriteDaylight(sp.material, 0xf1f5f9, atmo, 0.50);
    }

    if (centers.low) {
      const [lx, lz] = lonLatToXZ(centers.low.lon, centers.low.lat);
      s.lowBeacon.position.set(lx, 0.42, lz);
      s.lowBeacon.visible = true;
    } else s.lowBeacon.visible = false;
    if (centers.high) {
      const [hx, hz] = lonLatToXZ(centers.high.lon, centers.high.lat);
      s.highBeacon.position.set(hx, 0.42, hz);
      s.highBeacon.visible = true;
    } else s.highBeacon.visible = false;

    // 4 representative curved flow ribbons seeded across ocean/Thailand corridor
    const seeds = isSW
      ? [[76, 4], [86, 6], [92, 8], [100, 3]]
      : (isNE ? [[114, 24], [108, 22], [103, 18], [98, 20]] : [[82, 10], [92, 12], [102, 12], [112, 14]]);
    const ribCol = isSW ? 0x38bdf8 : (isNE ? 0x93c5fd : 0xfbbf24);
    for (let ri = 0; ri < s.ribbons.length; ri += 1) {
      let [lo, la] = seeds[ri];
      const pts = [];
      for (let st = 0; st < 7; st += 1) {
        const [rx, rz] = lonLatToXZ(lo, la);
        pts.push([rx, 0.22, rz]);
        const v = sampleAsiaMonsoonWind(la, lo, monthIdx, mStr);
        const sp = Math.hypot(v.u, v.v) || 1;
        lo = clamp(lo + (v.u / sp) * 2.4, LON_MIN + 1, LON_MAX - 1);
        la = clamp(la + (v.v / sp) * 2.4, LAT_MIN + 1, LAT_MAX - 1);
      }
      updateFlowRibbon(s.ribbons[ri], pts, ribCol, 0.14, 18, 0.020);
    }
    s.lastKey = key;
  }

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
    pArr[i * 3] = px; pArr[i * 3 + 1] = 0.20; pArr[i * 3 + 2] = pz;
    if (isSW) { cArr[i * 3] = 0.22; cArr[i * 3 + 1] = 0.85; cArr[i * 3 + 2] = 0.98; }
    else if (isNE) { cArr[i * 3] = 0.58; cArr[i * 3 + 1] = 0.78; cArr[i * 3 + 2] = 1.0; }
    else { cArr[i * 3] = 0.98; cArr[i * 3 + 1] = 0.75; cArr[i * 3 + 2] = 0.18; }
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
      cameraOpts.asiaMonsoonPitchDeg ?? cameraOpts.pitchDeg ?? 40,
      cameraOpts.asiaMonsoonZoom ?? cameraOpts.zoom ?? 1.0,
      { baseDist: 7.4, target: [0, 0.08, 0.05], aspect: w / h }
    );
    renderer.render(s.scene, s.camera);
    ctx.drawImage(renderer.domElement, rect.x, rect.y, w, h);
  } finally {
    renderer.toneMapping = prevToneMapping;
    renderer.toneMappingExposure = prevExposure;
  }

  const tmp = new THREE.Vector3();
  const projLonLat = (lo, la, y = 0.34) => {
    const [ax, az] = lonLatToXZ(lo, la);
    return projectWorldPt(ax, y, az, s.camera, rect, tmp);
  };
  const midItczLat = computeAsiaMonsoonTroughLat(99, monthIdx);
  return {
    rendered: true,
    anchors: {
      thailand: projLonLat(100.8, 15.2, 0.24),
      himalaya: projLonLat(86, 30.0, 0.88),
      andaman: projLonLat(96.5, 10.5, 0.32),
      gulf: projLonLat(101.4, 8.6, 0.32),
      low: centers.low ? projLonLat(centers.low.lon, centers.low.lat, 0.56) : { visible: false },
      high: centers.high ? projLonLat(centers.high.lon, centers.high.lat, 0.56) : { visible: false },
      itczMid: projLonLat(82, midItczLat, 0.44)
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

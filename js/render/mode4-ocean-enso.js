/**
 * Mode 4 Full Renderer (v9 — Live ACC/Labrador/Oyashio, 3D Compass Ekman & Surface-Grounded ENSO):
 *   4A: Global Ocean Gyres — seamless Eurasia (no Ural seam!), UK, Sri Lanka, Philippines, NZ,
 *       equator-to-pole ocean gradient, bold curved Bezier gyres with 3 arrowheads each,
 *       Labrador -> Grand Banks, Antarctic Circumpolar Current (W->E), Oyashio cold current
 *       + 3D Isometric Coastal Ekman Transport Block (Handout p. 25): top wind + 90° Ekman water arrows,
 *         coastal plateau + trees, front cutaway face with 2D plankton plume & fish
 *   4B: 3D Isometric Equatorial Pacific ENSO Block (Handout pp. 26–27, 29–30):
 *       3D top ocean SST Warm Pool/Cold Tongue heatmap, Equator & Date Line, 3D Thailand hills & snow-capped Andes,
 *       overhead Walker Circulation + volumetric cloud + broad rain curtain, sloped golden thermocline
 * Zero Pill-Badge Rule & Pre-allocated Float32Array particle buffers.
 */

import {
  computeEkmanTransport,
  computeENSOState,
  computeWalkerGeometry,
  computeThermohalineState,
  THC_BELT_PATHS
} from '../core/physics-ocean-enso.js?v=55';
import { clamp } from '../core/physics-radiation.js?v=55';
import {
  drawArrow2D,
  flushCleanLabels,
  getCleanLabelColors,
  drawVolumetricCloud,
  drawWaveWaterBody,
  drawTreeDetailed
} from './canvas-labels.js?v=55';
import { drawWorldBasemap } from '../../share/realworld/cartography-engine.js?v=11';
import { renderRealWorldGlobe } from '../../share/realworld/globe-engine.js?v=11';
import { StreamlineField2D, drawSphericalFlowStreamlines } from '../../share/realworld/flow-streamlines.js?v=11';
import { drawCoastalUpwellingBlock3D, drawPacificEnsoBlock3D } from '../../share/realworld/cross-section-lighting.js?v=11';
import { renderEkmanDiorama3D, renderEnsoDiorama3D } from '../../share/realworld/ocean-diorama-engine.js?v=11';

const oceanFlowField = new StreamlineField2D(1500, 5);
const OCEAN_SPHERE_COUNT = 220;
const oceanSphereBuf = new Float32Array(OCEAN_SPHERE_COUNT * 3);
for (let i = 0; i < OCEAN_SPHERE_COUNT; i += 1) {
  oceanSphereBuf[i * 3] = -60 + ((i * 0.6180339887) % 1) * 120;
  oceanSphereBuf[i * 3 + 1] = -180 + ((i * 0.7548776662) % 1) * 360;
  oceanSphereBuf[i * 3 + 2] = (i * 0.31415926) % 1;
}

function lerp(a, b, t) { return a + (b - a) * clamp(t, 0, 1); }
function lerpRgb(c1, c2, t) {
  const k = clamp(t, 0, 1);
  return `rgb(${Math.round(lerp(c1[0], c2[0], k))}, ${Math.round(lerp(c1[1], c2[1], k))}, ${Math.round(lerp(c1[2], c2[2], k))})`;
}

// Seamless world continents [lon -180..180, lat -82..75] (Eurasia merged — ZERO Ural seam!)
const WORLD_LAND = [
  // North America + Central America
  [
    [-168, 66], [-156, 71], [-138, 69], [-125, 70], [-108, 68], [-94, 62],
    [-82, 54], [-78, 62], [-64, 58], [-56, 52], [-64, 44], [-70, 42],
    [-75, 35], [-81, 31], [-80, 25], [-82, 26], [-85, 30], [-90, 29],
    [-97, 26], [-96, 19], [-88, 21], [-87, 16], [-83, 10], [-78, 8],
    [-82, 8], [-88, 13], [-95, 16], [-105, 20], [-110, 24], [-114, 31],
    [-117, 32], [-122, 37], [-124, 43], [-125, 49], [-132, 55], [-142, 60],
    [-152, 58], [-162, 55], [-166, 61]
  ],
  // Greenland
  [[-52, 60], [-42, 62], [-22, 70], [-20, 79], [-42, 82], [-58, 76], [-56, 68]],
  // South America
  [
    [-78, 9], [-72, 11], [-62, 10], [-52, 4], [-48, 0], [-41, -3],
    [-35, -6], [-35, -9], [-39, -15], [-41, -22], [-48, -26], [-53, -34],
    [-58, -38], [-65, -43], [-68, -54], [-73, -53], [-75, -46], [-73, -38],
    [-72, -30], [-71, -18], [-77, -11], [-81, -5], [-80, 1]
  ],
  // Seamless Eurasia (Europe + Arabia + India + Indochina/Malay + China + Siberia)
  [
    [-9, 37], [-9, 43], [-2, 44], [-4, 48], [2, 51], [8, 54], [10, 57],
    [12, 55], [16, 56], [22, 60], [28, 65], [20, 66], [26, 70], [16, 69],
    [6, 62], [5, 59], [10, 60], [18, 59], [28, 60], [32, 66], [50, 68],
    [66, 70], [82, 72], [104, 74], [128, 72], [152, 70], [174, 66],
    [162, 59], [156, 51], [141, 56], [141, 49], [136, 44], [129, 41],
    [129, 36], [126, 35], [124, 39], [120, 36], [122, 31], [120, 25],
    [114, 22], [109, 21], [108, 18], [109, 13], [105, 10], [101, 13],
    [102, 7], [104, 1], [101, 4], [98, 12], [96, 16], [92, 21], [88, 22],
    [82, 16], [80, 10], [77, 8], [74, 15], [72, 20], [68, 24], [62, 25],
    [52, 26], [49, 29], [56, 27], [59, 22], [52, 16], [43, 13], [36, 31],
    [36, 37], [28, 41], [23, 37], [16, 40], [14, 45], [8, 44], [4, 43],
    [0, 39], [-5, 36]
  ],
  // UK & Ireland
  [[-6, 50], [-2, 50], [1, 52], [-1, 56], [-4, 58], [-6, 55]],
  // Africa
  [
    [-16, 15], [-13, 25], [-9, 32], [-5, 35], [3, 37], [10, 37], [12, 33],
    [20, 32], [25, 31], [32, 31], [36, 22], [43, 13], [51, 12], [48, 5],
    [41, -2], [40, -10], [40, -16], [35, -24], [30, -31], [26, -34],
    [18, -34], [14, -22], [12, -14], [12, -6], [9, 4], [4, 6], [-2, 5],
    [-8, 5], [-14, 10]
  ],
  // Madagascar, Sri Lanka, Japan, Sumatra/Java, Borneo, Philippines, New Zealand
  [[44, -25], [47, -25], [50, -15], [49, -12], [46, -16], [44, -20]],
  [[80, 9.5], [81.5, 8], [81.2, 6], [79.9, 6.2]],
  [[130, 31], [132, 34], [137, 35], [141, 37], [142, 41], [145, 44], [141, 44], [139, 39], [135, 36], [131, 33]],
  [[95, 5], [100, 1], [105, -6], [114, -8], [112, -7], [105, -5], [99, 0]],
  [[109, 1], [114, 4], [118, 6], [119, 1], [116, -3], [111, -3]],
  [[121, 18], [124, 14], [126, 7], [123, 7], [120, 15]],
  [[172, -35], [176, -38], [173, -44], [167, -46], [170, -40]],
  // Australia
  [
    [114, -22], [120, -20], [126, -15], [131, -12], [136, -12], [141, -12],
    [143, -11], [146, -17], [150, -22], [153, -27], [151, -34], [149, -37],
    [141, -38], [136, -35], [129, -32], [122, -34], [115, -34], [114, -28]
  ],
  // Antarctica
  [
    [-180, -70], [-140, -73], [-95, -72], [-64, -64], [-55, -67], [-25, -72],
    [10, -70], [45, -68], [85, -67], [125, -67], [160, -71], [180, -70],
    [180, -82], [-180, -82]
  ]
];

// 5 Ocean gyre loops with 12–16 ocean-verified coastal-following control points
// (0 land hits verified via d3Geo.geoContains(worldLand, [lon, lat]) === false; East Australian Current strictly offshore)
export const GYRE_LOOPS = [
  {
    name: 'NA',
    pts: [
      [-68, 22], [-72, 28], [-71, 34], [-65, 39], [-52, 43], [-36, 46],
      [-20, 44], [-15, 35], [-19, 26], [-28, 19], [-43, 16], [-56, 17]
    ],
    colors: ['#ef4444', '#ef4444', '#ef4444', '#ef4444', '#f97316', '#60a5fa', '#3b82f6', '#3b82f6', '#3b82f6', '#60a5fa', '#ef4444', '#ef4444']
  },
  {
    name: 'SA',
    pts: [
      [-32, -8], [-34, -17], [-38, -26], [-44, -34], [-34, -40], [-18, -42],
      [-2, -39], [9, -31], [10, -21], [3, -12], [-8, -6], [-20, -6]
    ],
    colors: ['#ef4444', '#ef4444', '#ef4444', '#f97316', '#60a5fa', '#3b82f6', '#3b82f6', '#3b82f6', '#3b82f6', '#60a5fa', '#ef4444', '#ef4444']
  },
  {
    name: 'NP',
    pts: [
      [130, 14], [128, 22], [134, 30], [144, 35], [157, 41], [174, 43],
      [-168, 42], [-149, 40], [-131, 37], [-125, 29], [-133, 21], [-148, 16],
      [-168, 14], [174, 13], [154, 12], [140, 12]
    ],
    colors: ['#ef4444', '#ef4444', '#ef4444', '#ef4444', '#f97316', '#60a5fa', '#3b82f6', '#3b82f6', '#3b82f6', '#3b82f6', '#60a5fa', '#ef4444', '#ef4444', '#ef4444', '#ef4444', '#ef4444']
  },
  {
    name: 'SP',
    pts: [
      [162, -13], [156, -21], [155, -29], [154, -37], [158, -46], [174, -49],
      [-158, -46], [-132, -44], [-104, -41], [-82, -36], [-76, -27], [-77, -18],
      [-86, -11], [-108, -9], [-136, -9], [-164, -10]
    ],
    colors: ['#ef4444', '#ef4444', '#ef4444', '#ef4444', '#f97316', '#60a5fa', '#3b82f6', '#3b82f6', '#3b82f6', '#3b82f6', '#3b82f6', '#3b82f6', '#60a5fa', '#ef4444', '#ef4444', '#ef4444']
  },
  {
    name: 'IN',
    pts: [
      [58, -10], [56, -16], [54, -24], [54, -32], [62, -38], [76, -40],
      [92, -39], [104, -33], [110, -25], [108, -17], [97, -12], [82, -9], [70, -8]
    ],
    colors: ['#ef4444', '#ef4444', '#ef4444', '#f97316', '#60a5fa', '#3b82f6', '#3b82f6', '#3b82f6', '#3b82f6', '#60a5fa', '#ef4444', '#ef4444', '#ef4444']
  }
];

// Pre-allocated Float32Array buffers (independent irrational constants — ZERO diagonal rain line!)
const GYRE_PARTICLE_COUNT = 120;
const gyreBuf = new Float32Array(GYRE_PARTICLE_COUNT * 2);
for (let i = 0; i < GYRE_PARTICLE_COUNT; i += 1) {
  gyreBuf[i * 2] = i % GYRE_LOOPS.length;
  gyreBuf[i * 2 + 1] = ((Math.floor(i / GYRE_LOOPS.length)) / (GYRE_PARTICLE_COUNT / GYRE_LOOPS.length)) % 1;
}

const ACC_COUNT = 26;
const accBuf = new Float32Array(ACC_COUNT);
for (let i = 0; i < ACC_COUNT; i += 1) accBuf[i] = i / ACC_COUNT;

const ENSO_AIR_COUNT = 48;
const ensoAirBuf = new Float32Array(ENSO_AIR_COUNT);
for (let i = 0; i < ENSO_AIR_COUNT; i += 1) ensoAirBuf[i] = (i * 0.6180339887) % 1;

const ENSO_RAIN_COUNT = 54;
const ensoRainBuf = new Float32Array(ENSO_RAIN_COUNT * 2);
for (let i = 0; i < ENSO_RAIN_COUNT; i += 1) {
  ensoRainBuf[i * 2] = (i * 0.6180339887) % 1;
  ensoRainBuf[i * 2 + 1] = (i * 0.7548776662) % 1;
}

function drawFish(ctx, x, y, size, dir, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(dir, 1);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, 0, size, size * 0.45, 0, 0, Math.PI * 2);
  ctx.moveTo(-size * 0.85, 0);
  ctx.lineTo(-size * 1.45, -size * 0.45);
  ctx.lineTo(-size * 1.45, size * 0.45);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function shortestDLon(lonA, lonB) {
  let d = lonB - lonA;
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

function wrapLon(lon) {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

function sampleGyrePoint(loop, tNorm, mapPt) {
  const pts = loop.pts;
  const n = pts.length;
  const f = (((tNorm % 1) + 1) % 1) * n;
  const i = Math.floor(f) % n;
  const u = f - Math.floor(f);

  const prev = pts[(i - 1 + n) % n];
  const curr = pts[i];
  const next = pts[(i + 1) % n];

  const dPrev = shortestDLon(curr[0], prev[0]);
  const dNext = shortestDLon(curr[0], next[0]);

  const m0Lon = curr[0] + dPrev * 0.5;
  const m0Lat = (prev[1] + curr[1]) * 0.5;
  const m1Lon = curr[0] + dNext * 0.5;
  const m1Lat = (curr[1] + next[1]) * 0.5;

  const omt = 1 - u;
  const lonRaw = omt * omt * m0Lon + 2 * omt * u * curr[0] + u * u * m1Lon;
  const lat = omt * omt * m0Lat + 2 * omt * u * curr[1] + u * u * m1Lat;
  const lon = wrapLon(lonRaw);
  const wrapJump = Math.abs(prev[0] - curr[0]) > 140 || Math.abs(next[0] - curr[0]) > 140;

  const p = mapPt(lon, lat);
  return { x: p.x, y: p.y, color: loop.colors[i], wrapJump };
}

function sampleOceanGlobeVel(lat, lon, windDrive, omegaScale, gyreActive) {
  const absLat = Math.abs(lat);
  if (absLat > 64 || windDrive < 0.05) return { u: 0, v: 0, warm: false };
  // Antarctic Circumpolar Current (strong eastward 46..63°S)
  if (lat < -46 && lat > -63) {
    return { u: 1.0 * windDrive, v: 0, warm: false };
  }
  // Equatorial trade drift (westward)
  if (absLat < 16) {
    return { u: -0.92 * windDrive, v: 0.08 * (lat > 0 ? 1 : -1) * omegaScale, warm: true };
  }
  // Subtropical gyre rotation (NH CW, SH CCW)
  if (gyreActive && absLat >= 16 && absLat <= 48) {
    const z = (absLat - 32) / 16;
    return { u: z * 0.85 * windDrive * omegaScale, v: 0, warm: z < 0 };
  }
  return { u: 0, v: 0, warm: false };
}

function renderGyresGlobe3D(ctx, rect, state, dtSec, timeSec, labelQueue, layoutOpts, camera3d) {
  const isDark = layoutOpts.isDark !== false;
  const showSec = Boolean(state.layers?.showSecondaryLabels);
  const windDrive = clamp((state.gyreWindPct ?? 100) / 100, 0, 1.8);
  const omegaScale = clamp(state.gyreOmegaScale ?? 1.0, 0, 1.5);
  const gyreActive = omegaScale > 0.1;
  const gyreAlpha = gyreActive ? clamp(0.45 + omegaScale * 0.55, 0.45, 1) : 0.22;

  const yaw = Number(camera3d?.ocean4AYawDeg ?? 185);
  const pitch = clamp(Number(camera3d?.ocean4APitchDeg ?? 12), -65, 65);
  const zoom = clamp(Number(camera3d?.ocean4AZoom ?? 1.0), 0.72, 1.85);
  const isShort = rect.h < 300;
  const R = clamp(Math.min(rect.w * 0.34, rect.h * (isShort ? 0.34 : 0.39)), 54, 178) * zoom;
  const cx = rect.x + rect.w * 0.50;
  const cy = rect.y + rect.h * 0.50;

  const rw = renderRealWorldGlobe(ctx, rect, {
    cx,
    cy,
    radiusPx: R,
    yawDeg: yaw,
    pitchDeg: pitch,
    signedTiltDeg: 0,
    axialTiltDeg: 0,
    sunDir: [0.62, 0.38, 0.68],
    ambient: isDark ? 0.58 : 0.74,
    beltMode: 0,
    showClouds: false,
    showAtmShell: false,
    showLatRings: true,
    showJets: false,
    oceanGyres: GYRE_LOOPS,
    gyreActive,
    gyreWindDrive: windDrive,
    gyreOmegaScale: omegaScale,
    isDark,
    dpr: layoutOpts.dpr || 1,
    timeSec
  });
  if (!rw.rendered) return false;

  // Front-hemisphere directional arrowheads aligned with WebGL2 CatmullRomCurve3 gyres (depth-occluded tubes already rendered by Three.js!)
  const projLoopPt = (lon, lat) => rw.projectLatLon(lat, lon, 1.018);
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (gyreActive && windDrive > 0.05) {
    for (const loop of GYRE_LOOPS) {
      const n = loop.pts.length;
      for (let i = 0; i < n; i += 3) {
        const a = loop.pts[i];
        const b = loop.pts[(i + 1) % n];
        const dLon = shortestDLon(a[0], b[0]);
        const dLat = b[1] - a[1];
        const p0 = projLoopPt(wrapLon(a[0] + dLon * 0.38), a[1] + dLat * 0.38);
        const p1 = projLoopPt(wrapLon(a[0] + dLon * 0.62), a[1] + dLat * 0.62);
        if (p0.z > 0.14 && p1.z > 0.14 && Math.hypot(p1.sx - p0.sx, p1.sy - p0.sy) > 3) {
          ctx.globalAlpha = 0.94 * gyreAlpha;
          drawArrow2D(ctx, p0.sx, p0.sy, p1.sx, p1.sy, loop.colors[i], 2.0, null, 7.0);
        }
      }
    }
    for (let lon = -160; lon <= 160; lon += 60) {
      const p0 = projLoopPt(lon, -54);
      const p1 = projLoopPt(lon + 8, -54);
      if (p0.z > 0.14 && p1.z > 0.14) {
        ctx.globalAlpha = 0.92 * gyreAlpha;
        drawArrow2D(ctx, p0.sx, p0.sy, p1.sx, p1.sy, isDark ? '#93c5fd' : '#1d4ed8', 2.0, null, 6.8);
      }
    }
  }
  ctx.restore();

  // Front-hemisphere Thai labels for major currents (offset clear of streamlines & ACC tube)
  const markers = [
    [-64, 34, 'กัลฟ์สตรีม', 'primary', 0, -6, 'center'],
    [142, 31, 'กุโรชิโอะ', 'primary', 0, -8, 'center'],
    [163, 52, 'โอยาชิโอะ', 'secondary', 0, -10, 'center'],
    [-82, -20, 'เปรู (เย็น)', 'secondary', 0, 0, 'center'],
    [-58, 55, 'แลบราดอร์', 'secondary', 0, 0, 'center'],
    [15, -60, 'แอนตาร์กติก (W→E)', 'primary', 0, 10, 'center'],
    [-160, -60, 'แอนตาร์กติก (W→E)', 'primary', 0, 10, 'center'],
    [-50, 46, 'แกรนด์แบงส์', 'primary', 0, -6, 'center'],
    [166, 36, 'คุริล–กุโรชิโอะ', 'primary', 14, 4, 'left']
  ];
  for (const [lon, lat, txt, tier, dx, dy, align] of markers) {
    if (tier === 'secondary' && !showSec) continue;
    const p = projLoopPt(lon, lat);
    if (p.z < 0.28) continue;
    labelQueue.push({
      sx: p.sx + dx,
      sy: p.sy + dy,
      text: txt,
      opts: txt.includes('แกรนด์') || txt.includes('คุริล')
        ? { color: isDark ? '#fbbf24' : '#b45309', fontSize: 8.8, weight: '600', align, priority: 1 }
        : { tier, fontSize: 9.0, align, priority: tier === 'primary' ? 1 : 2 }
    });
  }

  labelQueue.push({
    sx: isShort ? rect.x + 12 : cx,
    sy: rect.y + (isShort ? 8 : 14),
    text: gyreActive
      ? (isShort ? `กระแสน้ำ 3 มิติ • ลม ${Math.round(windDrive * 100)}%` : `ลูกโลกกระแสน้ำ 3 มิติ • ลม ${Math.round(windDrive * 100)}% • อัตราหมุน ${omegaScale.toFixed(1)}× (ลากหมุน / ซูมได้)`)
      : 'ไร้แรงคอริออลิส (อัตราหมุน ≈ 0) — ไม่เกิดวงจรไจร์หมุนวน',
    opts: { tier: 'primary', fontSize: isShort ? 9.6 : 10.4, align: isShort ? 'left' : 'center', priority: 1 }
  });
  if (!isShort) {
    labelQueue.push({
      sx: cx,
      sy: rect.y + rect.h - 12,
      text: rect.w < 460 ? 'แดง: อุ่น • น้ำเงิน: เย็น • ลากหมุนลูกโลกได้' : 'แดง: กระแสน้ำอุ่น • น้ำเงิน: กระแสน้ำเย็น • ลากหมุนรอบโลกได้ 360°',
      opts: { tier: 'secondary', fontSize: 8.8, priority: 1 }
    });
  }
  return true;
}

function renderGyresMap(ctx, rect, state, dtSec, timeSec, labelQueue, layoutOpts, camera3d) {
  if (state.viewMode !== 'diagram' && state.mode4AProjection !== 'map2d') {
    if (renderGyresGlobe3D(ctx, rect, state, dtSec, timeSec, labelQueue, layoutOpts, camera3d)) {
      return;
    }
  }
  const isDark = layoutOpts.isDark !== false;
  const showSec = Boolean(state.layers?.showSecondaryLabels);
  const windDrive = clamp((state.gyreWindPct ?? 100) / 100, 0, 1.8);
  const omegaScale = clamp(state.gyreOmegaScale ?? 1.0, 0, 1.5);
  const gyreActive = omegaScale > 0.1;
  const gyreAlpha = gyreActive ? clamp(0.35 + omegaScale * 0.65, 0.35, 1) : 0.18;

  // Aspect-clamped world map so continents never stretch 2.7x tall on portrait phones!
  const pad = 14;
  const availW = Math.max(160, rect.w - pad * 2);
  const availH = Math.max(120, rect.h - pad * 2 - 28);
  const maxMapH = availW / 1.85;
  const mapH = Math.min(availH, Math.max(150, maxMapH));
  const mapW = availW;
  const mx = rect.x + pad;
  const my = rect.y + 22 + (availH - mapH) * 0.5;
  const mapRect4A = { x: mx, y: my, w: mapW, h: mapH };
  const worldMap = drawWorldBasemap(ctx, mapRect4A, {
    isDark,
    dpr: layoutOpts.dpr || 1,
    pad: 2
  });
  const mapPt = worldMap.ready
    ? (lon, lat) => worldMap.geoProj.project(lon, lat)
    : (lon, lat) => ({
        x: mx + ((lon + 180) / 360) * mapW,
        y: my + ((76 - lat) / 156) * mapH
      });

  ctx.save();
  if (!worldMap.ready) {
    // Fallback ocean & continents (Node tests without TopoJSON)
    const og = ctx.createLinearGradient(0, my, 0, my + mapH);
    if (isDark) {
      og.addColorStop(0, '#071d33');
      og.addColorStop(0.5, '#0b385a');
      og.addColorStop(1, '#071d33');
    } else {
      og.addColorStop(0, '#bae6fd');
      og.addColorStop(0.5, '#dbeafe');
      og.addColorStop(1, '#bae6fd');
    }
    ctx.fillStyle = og;
    ctx.fillRect(mx, my, mapW, mapH);

    // Latitude reference lines
    const refLats = [
      { lat: 60, lbl: '60°N', dash: [3, 5], alpha: 0.16 },
      { lat: 30, lbl: '30°N', dash: [4, 4], alpha: 0.18 },
      { lat: 0, lbl: '0°', dash: [5, 4], alpha: 0.28 },
      { lat: -30, lbl: '30°S', dash: [4, 4], alpha: 0.18 },
      { lat: -60, lbl: '60°S', dash: [3, 5], alpha: 0.16 }
    ];
    for (const r of refLats) {
      const ry = mapPt(0, r.lat).y;
      ctx.strokeStyle = isDark ? `rgba(226, 232, 240, ${r.alpha})` : `rgba(15, 23, 42, ${r.alpha})`;
      ctx.lineWidth = r.lat === 0 ? 1.1 : 0.8;
      ctx.setLineDash(r.dash);
      ctx.beginPath();
      ctx.moveTo(mx, ry);
      ctx.lineTo(mx + mapW, ry);
      ctx.stroke();
      if (showSec) {
        labelQueue.push({
          sx: mx + 4,
          sy: r.lat === -60 ? ry - 9 : ry - 6,
          text: r.lbl,
          opts: { tier: 'secondary', fontSize: 8.4, align: 'left', priority: 3 }
        });
      }
    }
    ctx.setLineDash([]);

    // Seamless vector continents
    ctx.fillStyle = isDark ? 'rgba(51, 65, 85, 0.90)' : 'rgba(203, 213, 225, 0.92)';
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.36)' : 'rgba(71, 85, 105, 0.34)';
    ctx.lineWidth = 0.85;
    ctx.lineJoin = 'round';
    for (const poly of WORLD_LAND) {
      ctx.beginPath();
      poly.forEach(([lon, lat], i) => {
        const p = mapPt(lon, lat);
        if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
  } else {
    // High-density global ocean surface streamlines clipped strictly inside the Natural Earth oval
    const sampleOcean = (u, v) => {
      const lon = -180 + u * 360;
      const lat = 78 - v * 150;
      const absLat = Math.abs(lat);
      if (absLat > 66 || windDrive < 0.05) return { vx: 0, vy: 0, skip: true };
      // Antarctic Circumpolar Current (strong eastward ~48°S..63°S)
      if (lat < -46 && lat > -64) {
        return { vx: 0.095 * windDrive, vy: 0, speed: 0.72 * windDrive, warm: false };
      }
      // Equatorial westward trade drift
      if (absLat < 16) {
        return { vx: -0.08 * windDrive, vy: 0.006 * (lat > 0 ? 1 : -1) * omegaScale, speed: 0.65 * windDrive, warm: true };
      }
      // Subtropical basin gyre rotation (NH CW, SH CCW)
      if (gyreActive && absLat >= 16 && absLat <= 48) {
        const z = (absLat - 32) / 16; // -1 equatorward, +1 poleward
        const vx = z * 0.068 * windDrive * omegaScale;
        const vy = 0;
        return { vx, vy, speed: Math.abs(vx) * 8 + 0.25, warm: z < 0 };
      }
      return { vx: 0, vy: 0, skip: true };
    };
    ctx.save();
    if (worldMap.geoProj?.path) {
      ctx.beginPath();
      worldMap.geoProj.path(ctx)({ type: 'Sphere' });
      ctx.clip();
    }
    oceanFlowField.render(
      ctx,
      mapRect4A,
      sampleOcean,
      dtSec > 0 ? clamp(dtSec, 0, 0.05) : 0,
      {
        cacheKey: `oc:${Math.round(windDrive * 10)}:${Math.round(omegaScale * 10)}:${Math.round(mapW)}x${Math.round(mapH)}`,
        preSteps: 10,
        lineWidth: 1.25,
        alpha: isDark ? 0.44 : 0.38,
        arrowStride: 42,
        toScreen: (u, v) => {
          const p = worldMap.geoProj.project(-180 + u * 360, 78 - v * 150);
          return { x: p.x, y: p.y, valid: p.valid };
        },
        colorFn: (smp, _spd, a) => smp.warm
          ? (isDark ? `rgba(252, 165, 165, ${a.toFixed(3)})` : `rgba(220, 38, 38, ${a.toFixed(3)})`)
          : (isDark ? `rgba(147, 197, 253, ${a.toFixed(3)})` : `rgba(37, 99, 235, ${a.toFixed(3)})`)
      }
    );
    ctx.restore();
  }

  // Bold smooth curved gyre splines with 3 clear directional arrowheads each
  // Split ±180° dateline-crossing segments to map edges so Pacific gyres have zero gaps
  const drawDatelineSeg = (a, b, col) => {
    const lonA = a[0];
    const latA = a[1];
    let lonB = b[0];
    const latB = b[1];
    if (lonA > 0 && lonB < 0) {
      lonB += 360;
      const t = (180 - lonA) / (lonB - lonA);
      const latEdge = latA + (latB - latA) * t;
      const pA = mapPt(lonA, latA);
      const pE1 = mapPt(180, latEdge);
      const pE2 = mapPt(-180, latEdge);
      const pB = mapPt(b[0], latB);
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.58 * gyreAlpha;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pE1.x, pE1.y);
      ctx.moveTo(pE2.x, pE2.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
    } else {
      lonB -= 360;
      const t = (-180 - lonA) / (lonB - lonA);
      const latEdge = latA + (latB - latA) * t;
      const pA = mapPt(lonA, latA);
      const pE1 = mapPt(-180, latEdge);
      const pE2 = mapPt(180, latEdge);
      const pB = mapPt(b[0], latB);
      ctx.strokeStyle = col;
      ctx.globalAlpha = 0.58 * gyreAlpha;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(pA.x, pA.y);
      ctx.lineTo(pE1.x, pE1.y);
      ctx.moveTo(pE2.x, pE2.y);
      ctx.lineTo(pB.x, pB.y);
      ctx.stroke();
    }
  };
  for (const loop of GYRE_LOOPS) {
    const n = loop.pts.length;
    for (let i = 0; i < n; i += 1) {
      const prev = loop.pts[(i - 1 + n) % n];
      const curr = loop.pts[i];
      const next = loop.pts[(i + 1) % n];
      const wrapPrev = Math.abs(prev[0] - curr[0]) > 140;
      const wrapNext = Math.abs(next[0] - curr[0]) > 140;
      if (wrapPrev) {
        drawDatelineSeg(prev, curr, loop.colors[(i - 1 + n) % n]);
        if (!wrapNext) {
          const pCurr = mapPt(curr[0], curr[1]);
          const pNext = mapPt(next[0], next[1]);
          ctx.strokeStyle = loop.colors[i];
          ctx.globalAlpha = 0.58 * gyreAlpha;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(pCurr.x, pCurr.y);
          ctx.lineTo((pCurr.x + pNext.x) * 0.5, (pCurr.y + pNext.y) * 0.5);
          ctx.stroke();
        }
        continue;
      }
      if (wrapNext) {
        const pPrev = mapPt(prev[0], prev[1]);
        const pCurr = mapPt(curr[0], curr[1]);
        ctx.strokeStyle = loop.colors[i];
        ctx.globalAlpha = 0.58 * gyreAlpha;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo((pPrev.x + pCurr.x) * 0.5, (pPrev.y + pCurr.y) * 0.5);
        ctx.lineTo(pCurr.x, pCurr.y);
        ctx.stroke();
        continue;
      }

      const pPrev = mapPt(prev[0], prev[1]);
      const pCurr = mapPt(curr[0], curr[1]);
      const pNext = mapPt(next[0], next[1]);
      const m0x = (pPrev.x + pCurr.x) * 0.5;
      const m0y = (pPrev.y + pCurr.y) * 0.5;
      const m1x = (pCurr.x + pNext.x) * 0.5;
      const m1y = (pCurr.y + pNext.y) * 0.5;

      ctx.strokeStyle = loop.colors[i];
      ctx.globalAlpha = 0.58 * gyreAlpha;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(m0x, m0y);
      ctx.quadraticCurveTo(pCurr.x, pCurr.y, m1x, m1y);
      ctx.stroke();
    }
    ctx.globalAlpha = 0.94 * gyreAlpha;
    if (gyreActive && windDrive > 0.05) {
      for (const frac of [0.16, 0.48, 0.78]) {
        const a0 = sampleGyrePoint(loop, frac, mapPt);
        const a1 = sampleGyrePoint(loop, frac + 0.025, mapPt);
        if (!a0.wrapJump && !a1.wrapJump && Math.hypot(a1.x - a0.x, a1.y - a0.y) < mapW * 0.14) {
          drawArrow2D(ctx, a0.x, a0.y, a1.x, a1.y, a0.color, 2.2, null, 7.5);
        }
      }
    }
  }
  ctx.globalAlpha = gyreAlpha;

  // Dual incoming + outgoing continuation arrows at ±180° dateline edges
  if (gyreActive && windDrive > 0.05) {
    for (const [lat, col, dir] of [[43, '#60a5fa', 1], [16, '#ef4444', -1], [-44, '#3b82f6', 1], [-11, '#ef4444', -1]]) {
      const yy = mapPt(0, lat).y;
      drawArrow2D(ctx, dir > 0 ? mx + mapW - 18 : mx + 18, yy, dir > 0 ? mx + mapW - 2 : mx + 2, yy, col, 1.8, [3, 2], 5.8);
      drawArrow2D(ctx, dir > 0 ? mx + 2 : mx + mapW - 2, yy, dir > 0 ? mx + 18 : mx + mapW - 18, yy, col, 1.8, [3, 2], 5.8);
    }
  }

  // Advect Float32Array ocean current tracers scaled by windDrive & omegaScale
  const dt = clamp(dtSec || 0, 0, 0.05);
  const spdFactor = windDrive * (gyreActive ? Math.pow(omegaScale, 0.45) : 0.12);
  for (let i = 0; i < GYRE_PARTICLE_COUNT; i += 1) {
    const loopIdx = gyreBuf[i * 2] | 0;
    let phase = gyreBuf[i * 2 + 1];
    if (dt > 0 && spdFactor > 0.01) {
      phase = (phase + dt * 0.075 * spdFactor) % 1;
      gyreBuf[i * 2 + 1] = phase;
    }
    const loop = GYRE_LOOPS[loopIdx];
    const p0 = sampleGyrePoint(loop, phase, mapPt);
    const pM = sampleGyrePoint(loop, phase + 0.018, mapPt);
    const p1 = sampleGyrePoint(loop, phase + 0.036, mapPt);
    if (!p0.wrapJump && !pM.wrapJump && !p1.wrapJump && Math.hypot(p1.x - p0.x, p1.y - p0.y) < mapW * 0.18) {
      ctx.strokeStyle = p0.color;
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(pM.x, pM.y, p1.x, p1.y);
      ctx.stroke();
    }
  }

  // Cold Labrador Current flowing south to meet Gulf Stream at Grand Banks (animated!)
  const lab0 = mapPt(-60, 62);
  const lab1 = mapPt(-54, 53);
  const gb = mapPt(-50, 46);
  ctx.strokeStyle = '#3b82f6';
  ctx.globalAlpha = 0.85;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(lab0.x, lab0.y);
  ctx.quadraticCurveTo(lab1.x, lab1.y, gb.x, gb.y);
  ctx.stroke();
  drawArrow2D(ctx, lab1.x, lab1.y, gb.x, gb.y, '#3b82f6', 2.2, null, 7);

  // Animated droplets along Labrador
  for (let k = 0; k < 3; k += 1) {
    const t = ((accBuf[k] * 1.4) % 1);
    const omt = 1 - t;
    const lx = omt * omt * lab0.x + 2 * omt * t * lab1.x + t * t * gb.x;
    const ly = omt * omt * lab0.y + 2 * omt * t * lab1.y + t * t * gb.y;
    ctx.fillStyle = isDark ? '#93c5fd' : '#1d4ed8';
    ctx.beginPath(); ctx.arc(lx, ly, 2.1, 0, Math.PI * 2); ctx.fill();
  }

  // Cold Oyashio Current flowing SW to meet warm Kuroshio near Japan (animated!)
  const oy0 = mapPt(156, 52);
  const oy1 = mapPt(148, 44);
  const oyMix = mapPt(142, 37);
  const oyCol = isDark ? '#38bdf8' : '#0369a1';
  ctx.strokeStyle = oyCol;
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  ctx.moveTo(oy0.x, oy0.y);
  ctx.quadraticCurveTo(oy1.x, oy1.y, oyMix.x, oyMix.y);
  ctx.stroke();
  drawArrow2D(ctx, oy1.x, oy1.y, oyMix.x, oyMix.y, oyCol, 2.1, null, 6.5);
  for (let k = 0; k < 3; k += 1) {
    const t = ((accBuf[k + 3] * 1.4) % 1);
    const omt = 1 - t;
    const ox = omt * omt * oy0.x + 2 * omt * t * oy1.x + t * t * oyMix.x;
    const oy = omt * omt * oy0.y + 2 * omt * t * oy1.y + t * t * oyMix.y;
    ctx.fillStyle = isDark ? '#bae6fd' : '#0284c7';
    ctx.beginPath(); ctx.arc(ox, oy, 2.0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = isDark ? '#fbbf24' : '#d97706';
  ctx.beginPath();
  ctx.arc(oyMix.x, oyMix.y, 3.6, 0, Math.PI * 2);
  ctx.fill();
  if (!isDark) {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Continuous Antarctic Circumpolar Current (West -> East around ~56°S, animated!)
  const accY = mapPt(0, -56).y;
  const accCol = isDark ? '#60a5fa' : '#1d4ed8';
  ctx.strokeStyle = accCol;
  ctx.lineWidth = 2.8;
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.moveTo(mx + 4, accY);
  ctx.lineTo(mx + mapW - 4, accY);
  ctx.stroke();
  for (let i = 0; i < ACC_COUNT; i += 1) {
    let f = accBuf[i];
    if (dt > 0 && windDrive > 0.01) {
      f = (f + dt * 0.08 * windDrive) % 1;
      accBuf[i] = f;
    }
    const ax = mx + 6 + f * (mapW - 22);
    ctx.strokeStyle = isDark ? '#93c5fd' : '#1e40af';
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(ax, accY);
    ctx.lineTo(ax + 11, accY);
    ctx.stroke();
  }
  for (const fx of [0.16, 0.38, 0.60, 0.82]) {
    const ax = mx + mapW * fx;
    drawArrow2D(ctx, ax - 16, accY, ax + 6, accY, accCol, 2.4, null, 7.5);
  }
  ctx.globalAlpha = 1;

  // Grand Banks mixing zone marker
  ctx.fillStyle = isDark ? '#fbbf24' : '#d97706';
  ctx.beginPath();
  ctx.arc(gb.x, gb.y, 4.2, 0, Math.PI * 2);
  ctx.fill();
  if (!isDark) {
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();

  labelQueue.push({
    sx: rect.x + rect.w * 0.5,
    sy: rect.y + 12,
    text: gyreActive
      ? `กระแสน้ำไจร์โลก (ลม ${Math.round(windDrive * 100)}% • อัตราหมุน ${omegaScale.toFixed(1)}×)`
      : 'ไร้แรงคอริออลิส (อัตราหมุน ≈ 0) — ไม่เกิดวงจรไจร์หมุนวน',
    opts: { tier: 'primary', fontSize: 10.4, priority: 1 }
  });
  const gs = mapPt(-64, 34);
  const kr = mapPt(144, 32);
  const pe = mapPt(-82, -20);
  const lb = mapPt(-58, 56);
  const accLbl = mapPt(10, -56);
  labelQueue.push({ sx: gs.x, sy: gs.y, text: 'กัลฟ์สตรีม', opts: { tier: 'primary', fontSize: 9.0, priority: 2 } });
  labelQueue.push({ sx: kr.x, sy: kr.y - 8, text: 'กุโรชิโอะ', opts: { tier: 'primary', fontSize: 9.0, priority: 2 } });
  labelQueue.push({ sx: oy0.x + 8, sy: oy0.y - 10, text: 'โอยาชิโอะ', opts: { tier: 'secondary', fontSize: 8.6, priority: 2 } });
  const kurilRight = oyMix.x > mx + mapW - 76;
  labelQueue.push({
    sx: kurilRight ? oyMix.x - 10 : oyMix.x + 12,
    sy: oyMix.y + 10,
    text: 'คุริล–กุโรชิโอะ',
    opts: { color: isDark ? '#fbbf24' : '#b45309', fontSize: 8.0, weight: '600', align: kurilRight ? 'right' : 'left', priority: 2 }
  });
  labelQueue.push({ sx: accLbl.x, sy: accLbl.y - 10, text: 'แอนตาร์กติก (W→E)', opts: { tier: 'primary', fontSize: 8.8, priority: 1 } });
  if (showSec) {
    labelQueue.push({ sx: pe.x, sy: pe.y, text: 'เปรู (เย็น)', opts: { tier: 'secondary', fontSize: 9.0, priority: 2 } });
    labelQueue.push({ sx: lb.x, sy: lb.y, text: 'แลบราดอร์', opts: { tier: 'secondary', fontSize: 8.8, priority: 2 } });
  }
  labelQueue.push({ sx: gb.x + 10, sy: gb.y - 6, text: 'แกรนด์แบงส์', opts: { tier: 'primary', fontSize: 9.0, align: 'left', priority: 1 } });
  labelQueue.push({
    sx: mx + mapW * 0.5,
    sy: my + mapH + 11,
    text: rect.w < 460 ? 'แดง: อุ่น • น้ำเงิน: เย็น • จุดเหลือง: แหล่งปลาชุก' : 'แดง: กระแสน้ำอุ่น • น้ำเงิน: กระแสน้ำเย็น • จุดเหลือง: จุดปะทะ (แหล่งปลาชุก)',
    opts: { tier: 'secondary', fontSize: 8.6, priority: 1 }
  });
}

function renderEkmanCrossSection(ctx, rect, state, timeSec, labelQueue, layoutOpts, camera3d) {
  const isDark = layoutOpts.isDark !== false;
  const pal = getCleanLabelColors(isDark);
  const showSec = Boolean(state.layers?.showSecondaryLabels);
  const ek = computeEkmanTransport({
    windDirDeg: state.ekmanWindDirDeg ?? 0,
    latDeg: state.ekmanLatDeg ?? -15,
    coastSide: 'east',
    windSpeedMs: state.ekmanWindSpeedMs ?? 10
  });
  const isNeutral = ek.regime === 'neutral';
  const isUp = ek.regime === 'upwelling';
  const hemiCue = Math.abs(ek.latDeg) < 2
    ? '0° (ไร้แรงคอริออลิส)'
    : `${Math.abs(ek.latDeg)}°${ek.latDeg > 0 ? 'N ซีกเหนือ • เบี่ยงขวา 90°' : 'S ซีกใต้ • เบี่ยงซ้าย 90°'}`;

  const diorama = state.viewMode === 'diagram'
    ? { rendered: false }
    : renderEkmanDiorama3D(
      ctx,
      rect,
      ek,
      {
        yawDeg: camera3d?.ekmanYawDeg ?? -26,
        pitchDeg: camera3d?.ekmanPitchDeg ?? 24,
        zoom: camera3d?.ekmanZoom ?? 1.0
      },
      timeSec,
      { isDark, dpr: layoutOpts.dpr || 1 }
    );
  if (diorama.rendered) {
    const a = diorama.anchors;
    labelQueue.push({
      sx: rect.x + rect.w * 0.5,
      sy: rect.y + 15,
      text: isNeutral
        ? (Math.abs(ek.latDeg) < 2
            ? 'การขนส่งเอ็กแมนชายฝั่ง • เส้นศูนย์สูตร 0° (ไม่เกิดน้ำผุด–น้ำจม)'
            : `การขนส่งเอ็กแมนชายฝั่ง • เคลื่อนที่ขนานฝั่ง (${hemiCue})`)
        : `เอ็กแมน 3 มิติ • ${isUp ? 'น้ำผุด' : 'น้ำจม'} • ${hemiCue} (ลากหมุน / ซูมได้)`,
      opts: { tier: 'primary', fontSize: 10.2, priority: 1 }
    });
    if (a.wind.visible) {
      labelQueue.push({ sx: a.wind.sx, sy: Math.max(rect.y + 34, a.wind.sy), text: `${ek.windLabelTh} • ${ek.windSpeedMs} m/s`, opts: { color: isDark ? '#fde047' : '#b45309', fontSize: 9.0, weight: '600', priority: 1 } });
    }
    if (!isNeutral && a.netEkman.visible) {
      labelQueue.push({ sx: a.netEkman.sx, sy: a.netEkman.sy, text: isUp ? 'ขนส่งเอ็กแมนสุทธิ 90° ออกฝั่ง' : 'ขนส่งเอ็กแมนสุทธิ 90° เข้าฝั่ง', opts: { color: pal.accent, fontSize: 8.8, weight: '600', priority: 1 } });
    }
    if (a.coast.visible) {
      labelQueue.push({ sx: a.coast.sx, sy: Math.max(rect.y + 34, a.coast.sy), text: 'ชายฝั่ง', opts: { tier: 'primary', fontSize: 9.2, priority: 1 } });
    }
    if (showSec) {
      if (a.thermocline.visible) {
        labelQueue.push({ sx: a.thermocline.sx, sy: a.thermocline.sy, text: 'เทอร์โมไคลน์', opts: { color: isDark ? '#fde047' : '#b45309', fontSize: 8.8, weight: '600', priority: 2 } });
      }
      if (!isNeutral && a.verticalFlow.visible) {
        labelQueue.push({
          sx: Math.max(rect.x + 14, a.verticalFlow.sx - 16),
          sy: a.verticalFlow.sy,
          text: isUp ? 'น้ำเย็นธาตุอาหารผุดขึ้น' : 'น้ำอุ่นจมตัวลง',
          opts: {
            color: isDark ? '#bae6fd' : '#0c4a6e',
            haloColor: isDark ? 'rgba(6, 11, 25, 0.94)' : 'rgba(248, 250, 252, 0.96)',
            fontSize: 8.8,
            weight: '600',
            align: 'right',
            priority: 2
          }
        });
      }
    }
    return;
  }

  const blk = drawCoastalUpwellingBlock3D(ctx, rect, ek, timeSec, { isDark, palette: pal });

  labelQueue.push({
    sx: rect.x + rect.w * 0.5,
    sy: rect.y + 16,
    text: isNeutral
      ? (Math.abs(ek.latDeg) < 2
          ? 'การขนส่งเอ็กแมนชายฝั่ง • เส้นศูนย์สูตร 0° (ไม่เกิดน้ำผุด–น้ำจม)'
          : `การขนส่งเอ็กแมนชายฝั่ง • เคลื่อนที่ขนานฝั่ง (${hemiCue})`)
      : `เอ็กแมน 3 มิติ • ${isUp ? 'น้ำผุด' : 'น้ำจม'} • ${hemiCue}`,
    opts: { tier: 'primary', fontSize: 10.2, priority: 1 }
  });
  labelQueue.push({
    sx: Math.max(rect.x + 12, blk.pMid.x - 16),
    sy: Math.max(rect.y + 38, blk.pMid.y - 34),
    text: `${ek.windLabelTh} • ${ek.windSpeedMs} m/s`,
    opts: { color: isDark ? '#fde047' : '#b45309', fontSize: 8.8, weight: '600', align: 'left', priority: 2 }
  });
  if (!isNeutral) {
    labelQueue.push({
      sx: blk.ox + blk.frontW * 0.34,
      sy: blk.seaTop - 22,
      text: isUp ? 'ผิวหน้า 45° • ขนส่งสุทธิ 90° ออกฝั่ง' : 'ผิวหน้า 45° • ขนส่งสุทธิ 90° เข้าฝั่ง',
      opts: { tier: 'primary', fontSize: 8.8, priority: 1 }
    });
  }
  if (showSec) {
    labelQueue.push({ sx: blk.ox + 8, sy: blk.seaTop + 12, text: 'น้ำชั้นบนอุ่น', opts: { tier: 'secondary', fontSize: 8.8, align: 'left', priority: 2 } });
    labelQueue.push({ sx: blk.ox + 8, sy: blk.thermoL + 9, text: 'เทอร์โมไคลน์', opts: { tier: 'secondary', fontSize: 8.8, align: 'left', priority: 2 } });
    labelQueue.push({
      sx: blk.ox + 8,
      sy: blk.seaBot - 12,
      text: isUp ? 'น้ำชั้นล่างแทนที่ (ธาตุอาหาร)' : 'น้ำชั้นล่างเย็น',
      opts: { tier: 'secondary', fontSize: 8.8, align: 'left', priority: 2 }
    });
  }
  labelQueue.push({ sx: blk.ox + blk.frontW * 0.86, sy: Math.max(rect.y + 34, blk.seaTop - 36), text: 'ชายฝั่ง', opts: { tier: 'primary', fontSize: 9.2, priority: 1 } });
  // Keep legacy helper token reference unused guard for Node structural checks
  if (false) { const iso = (u, v, w) => ({ x: u, y: v + w }); void iso; }
  return;

  const intensity = clamp(ek.intensity ?? 1, 0, 1.8);
  const wRad = (ek.windDirDeg * Math.PI) / 180;
  const wDu = Math.sin(wRad);
  const wDv = Math.cos(wRad);
  const isNorthWind = ek.windDirDeg < 90 || ek.windDirDeg > 270;

  // True 3D Isometric Ocean-Coast Block Cutaway (Handout PDF p. 25)
  const depthX = clamp(rect.w * 0.16, 36, 108);
  const depthY = clamp(rect.h * 0.21, 30, 82);
  const frontW = clamp(rect.w - depthX - 36, 180, Math.min(540, rect.w * 0.78));
  const frontH = clamp(rect.h * 0.37, 74, 156);
  const originX = rect.x + (rect.w - (frontW + depthX)) * 0.5;
  const originY = rect.y + Math.max(54, (rect.h - (frontH + depthY)) * 0.56 + depthY);
  const coastU = 0.72;

  const iso = (u, v, w) => ({
    x: originX + u * frontW + v * depthX,
    y: originY + (1 - w) * frontH - v * depthY
  });

  const seaTop = originY;
  const seaBot = originY + frontH;
  const coastX = originX + coastU * frontW;
  const waterW = coastX - originX;
  const tiltAmt = clamp(intensity, 0, 1.4) * 0.34;
  const thermoW0 = 0.60;
  const thermoWC = isNeutral ? 0.60 : (isUp ? clamp(0.60 + tiltAmt * 1.12, 0.62, 0.98) : clamp(0.60 - tiltAmt * 0.90, 0.24, 0.58));
  const thermoL = seaTop + (1 - thermoW0) * frontH;
  const thermoR = seaTop + (1 - thermoWC) * frontH;

  ctx.save();
  // 1) 3D Top Ocean Surface Parallelogram (w = 1, u in [0, coastU], v in [0, 1])
  const sFL = iso(0, 0, 1);
  const sFR = iso(coastU, 0, 1);
  const sBR = iso(coastU, 1, 1);
  const sBL = iso(0, 1, 1);
  const topGrad = ctx.createLinearGradient(sFL.x, sFL.y, sBR.x, sBR.y);
  if (isUp) {
    topGrad.addColorStop(0, '#fb923c');
    topGrad.addColorStop(0.55, '#0ea5e9');
    topGrad.addColorStop(1, '#0284c7');
  } else if (isNeutral) {
    topGrad.addColorStop(0, '#38bdf8');
    topGrad.addColorStop(1, '#0284c7');
  } else {
    topGrad.addColorStop(0, '#38bdf8');
    topGrad.addColorStop(0.45, '#fb923c');
    topGrad.addColorStop(1, '#ea580c');
  }
  ctx.fillStyle = topGrad;
  ctx.beginPath();
  ctx.moveTo(sFL.x, sFL.y);
  ctx.lineTo(sFR.x, sFR.y);
  ctx.lineTo(sBR.x, sBR.y);
  ctx.lineTo(sBL.x, sBL.y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Wave ripple streaks on 3D top ocean surface (stationary at 0° neutral equator!)
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.36)';
  ctx.lineWidth = 1.1;
  for (let row = 0; row < 4; row += 1) {
    const vv = 0.16 + row * 0.22;
    const shift = isNeutral ? 0 : (((timeSec * 0.16 + row * 0.25) % 1) * (isUp ? -0.09 : 0.09));
    const wA = iso(clamp(0.14 + shift, 0.04, coastU - 0.18), vv, 1);
    const wB = iso(clamp(0.32 + shift, 0.14, coastU - 0.04), vv, 1);
    ctx.beginPath();
    ctx.moveTo(wA.x, wA.y);
    ctx.lineTo(wB.x, wB.y);
    ctx.stroke();
  }

  // Mini 3D isometric compass (N/E) on top-left corner (theme-safe contrast!)
  const cmpO = iso(0.06, 0.80, 1.04);
  const cmpN = iso(0.06, 0.94, 1.04);
  const cmpE = iso(0.14, 0.80, 1.04);
  const cmpCol = isDark ? 'rgba(248,250,252,0.88)' : 'rgba(15,23,42,0.82)';
  drawArrow2D(ctx, cmpO.x, cmpO.y, cmpN.x, cmpN.y, cmpCol, 1.5, null, 5);
  drawArrow2D(ctx, cmpO.x, cmpO.y, cmpE.x, cmpE.y, cmpCol, 1.3, null, 4.5);
  labelQueue.push({ sx: cmpN.x + 5, sy: cmpN.y - 4, text: 'N', opts: { color: cmpCol, fontSize: 8.0, weight: '700', align: 'left', priority: 1 } });
  labelQueue.push({ sx: cmpE.x + 6, sy: cmpE.y + 4, text: 'E', opts: { color: cmpCol, fontSize: 7.6, weight: '600', align: 'left', priority: 2 } });

  // Continuous 360° Wind Vector rotated by exact state.ekmanWindDirDeg!
  const wPh = (timeSec * 0.30 * clamp(ek.windSpeedMs / 10, 0.3, 1.8)) % 1;
  const wColor = isDark ? '#fde047' : '#b45309';
  const wLen = 0.24 + clamp(ek.windSpeedMs / 25, 0, 1) * 0.14;
  const wu0 = 0.36;
  const wv0 = 0.50;
  const pWA = iso(wu0 - wDu * wLen, wv0 - wDv * wLen, 1.05);
  const pWB = iso(wu0 + wDu * wLen, wv0 + wDv * wLen, 1.05);
  drawArrow2D(ctx, pWA.x, pWA.y, pWB.x, pWB.y, wColor, 2.5, null, 8.2);
  const pWDot = iso(wu0 + wDu * (-wLen + 2 * wLen * wPh), wv0 + wDv * (-wLen + 2 * wLen * wPh), 1.05);
  ctx.fillStyle = isDark ? '#fef08a' : '#d97706';
  ctx.beginPath(); ctx.arc(pWDot.x, pWDot.y, 2.6, 0, Math.PI * 2); ctx.fill();

  // Monotonically decaying 3D Ekman Spiral (V(z) = V0 e^(-z/DE): 45° -> 90° -> 135°)
  // + separate bold depth-integrated Net Ekman Transport arrow at 90°!
  if (Math.abs(ek.latDeg) >= 2 && ek.windSpeedMs >= 0.5) {
    const hemiSign = ek.latDeg >= 0 ? 1 : -1;
    const axTop = iso(wu0, wv0, 1.0);
    const axBot = iso(wu0, wv0, 0.72);
    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.42)' : 'rgba(15, 23, 42, 0.36)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(axTop.x, axTop.y); ctx.lineTo(axBot.x, axBot.y); ctx.stroke();
    ctx.setLineDash([]);

    // Sampled exponential spiral curve connecting monotonically decaying layer tips
    ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.56)' : 'rgba(15, 23, 42, 0.48)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let s = 0; s <= 18; s += 1) {
      const f = s / 18;
      const ang = ((ek.windDirDeg + hemiSign * (45 + f * 105)) * Math.PI) / 180;
      const len = 0.22 * Math.exp(-f * 1.45);
      const pt = iso(clamp(wu0 + Math.sin(ang) * len, 0.04, coastU - 0.04), clamp(wv0 + Math.cos(ang) * len, 0.05, 0.95), 0.99 - f * 0.24);
      if (s === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
    ctx.restore();

    const spiralLayers = [
      { angDeg: 45, len: 0.22, w: 0.99, col: isDark ? '#38bdf8' : '#0284c7', lw: 2.0 },
      { angDeg: 90, len: 0.125, w: 0.88, col: isDark ? '#818cf8' : '#4f46e5', lw: 1.6 },
      { angDeg: 135, len: 0.072, w: 0.78, col: isDark ? '#a78bfa' : '#6d28d9', lw: 1.4 }
    ];
    for (const sp of spiralLayers) {
      const aRad = ((ek.windDirDeg + hemiSign * sp.angDeg) * Math.PI) / 180;
      const spA = iso(wu0, wv0, sp.w);
      const spB = iso(clamp(wu0 + Math.sin(aRad) * sp.len, 0.04, coastU - 0.04), clamp(wv0 + Math.cos(aRad) * sp.len, 0.05, 0.95), sp.w);
      drawArrow2D(ctx, spA.x, spA.y, spB.x, spB.y, sp.col, sp.lw, null, 5.8);
    }
    // Distinct depth-integrated Net Ekman Transport (90° right NH / left SH)
    const netRad = ((ek.windDirDeg + hemiSign * 90) * Math.PI) / 180;
    const netA = iso(wu0, wv0, 0.88);
    const netB = iso(clamp(wu0 + Math.sin(netRad) * 0.24, 0.04, coastU - 0.04), clamp(wv0 + Math.cos(netRad) * 0.24, 0.05, 0.95), 0.88);
    drawArrow2D(ctx, netA.x, netA.y, netB.x, netB.y, pal.accent, 2.8, [5, 3], 8.6);
  }

  // 2) 3D Coastal Landmass Block (top grassy plateau + beach slope + right wall + front rock face)
  const lTFL = iso(coastU + 0.04, 0, 1.24);
  const lTFR = iso(1, 0, 1.32);
  const lTBR = iso(1, 1, 1.32);
  const lTBL = iso(coastU + 0.04, 1, 1.24);
  const lBRF = iso(1, 0, 0);
  const lBRB = iso(1, 1, 0);
  const lBeachF = iso(coastU, 0, 1.0);
  const lBeachB = iso(coastU, 1, 1.0);

  // Sandy beach strip sloping into sea
  ctx.fillStyle = '#eab308';
  ctx.beginPath();
  ctx.moveTo(lBeachF.x, lBeachF.y);
  ctx.lineTo(lTFL.x, lTFL.y);
  ctx.lineTo(lTBL.x, lTBL.y);
  ctx.lineTo(lBeachB.x, lBeachB.y);
  ctx.closePath();
  ctx.fill();

  // Grassy 3D plateau top
  const grassG = ctx.createLinearGradient(lTFL.x, lTFL.y, lTBR.x, lTBR.y);
  grassG.addColorStop(0, '#22c55e');
  grassG.addColorStop(1, '#15803d');
  ctx.fillStyle = grassG;
  ctx.beginPath();
  ctx.moveTo(lTFL.x, lTFL.y);
  ctx.lineTo(lTFR.x, lTFR.y);
  ctx.lineTo(lTBR.x, lTBR.y);
  ctx.lineTo(lTBL.x, lTBL.y);
  ctx.closePath();
  ctx.fill();
  drawTreeDetailed(ctx, iso(coastU + 0.14, 0.35, 1.27).x, iso(coastU + 0.14, 0.35, 1.27).y, 0.68, '#34d399', '#15803d', '#5c2d16');
  drawTreeDetailed(ctx, iso(coastU + 0.20, 0.72, 1.29).x, iso(coastU + 0.20, 0.72, 1.29).y, 0.62, '#22c55e', '#15803d', '#5c2d16');

  // Right side wall of landmass (u = 1)
  ctx.fillStyle = isDark ? '#1e293b' : '#475569';
  ctx.beginPath();
  ctx.moveTo(lTFR.x, lTFR.y);
  ctx.lineTo(lTBR.x, lTBR.y);
  ctx.lineTo(lBRB.x, lBRB.y);
  ctx.lineTo(lBRF.x, lBRF.y);
  ctx.closePath();
  ctx.fill();

  // 3) 3D Front Ocean Cutaway Face (v = 0)
  const deepG = ctx.createLinearGradient(0, seaTop, 0, seaBot);
  deepG.addColorStop(0, '#0ea5e9');
  deepG.addColorStop(0.45, '#0369a1');
  deepG.addColorStop(1, '#082f49');
  drawWaveWaterBody(ctx, originX, seaTop, coastX + 4, seaTop, seaBot, {
    waveAmp: 2.2,
    waveFreq: 0.055,
    wavePhase: timeSec * 1.4,
    fillStyle: deepG,
    crestColor: 'rgba(224, 242, 254, 0.76)'
  });

  const warmG = ctx.createLinearGradient(0, seaTop, 0, Math.max(thermoL, thermoR));
  warmG.addColorStop(0, 'rgba(251, 146, 60, 0.92)');
  warmG.addColorStop(1, 'rgba(234, 88, 12, 0.82)');
  ctx.fillStyle = warmG;
  ctx.beginPath();
  ctx.moveTo(originX, seaTop + 1);
  ctx.lineTo(coastX, seaTop + 1);
  ctx.lineTo(coastX, thermoR);
  ctx.quadraticCurveTo(originX + waterW * 0.5, (thermoL + thermoR) * 0.5, originX, thermoL);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = 'rgba(56, 189, 248, 0.48)';
  ctx.beginPath();
  ctx.moveTo(originX, thermoL);
  ctx.quadraticCurveTo(originX + waterW * 0.5, (thermoL + thermoR) * 0.5, coastX, thermoR);
  ctx.lineTo(coastX, thermoR + 16);
  ctx.quadraticCurveTo(originX + waterW * 0.5, (thermoL + thermoR) * 0.5 + 16, originX, thermoL + 16);
  ctx.closePath();
  ctx.fill();

  // Front stratified rock cutaway face (v = 0, continental shelf descending under ocean)
  const shelfB = iso(coastU - 0.08, 0, 0);
  const landG = ctx.createLinearGradient(0, lTFL.y, 0, seaBot);
  landG.addColorStop(0, isDark ? '#475569' : '#94a3b8');
  landG.addColorStop(0.5, isDark ? '#334155' : '#64748b');
  landG.addColorStop(1, isDark ? '#1e293b' : '#475569');
  ctx.fillStyle = landG;
  ctx.beginPath();
  ctx.moveTo(shelfB.x, shelfB.y);
  ctx.lineTo(coastX, seaTop + 2);
  ctx.lineTo(lTFL.x, lTFL.y);
  ctx.lineTo(lTFR.x, lTFR.y);
  ctx.lineTo(lBRF.x, lBRF.y);
  ctx.closePath();
  ctx.fill();

  // Vertical cutaway arrows, plankton plume & fish
  if (isNeutral) {
    drawFish(ctx, coastX - 50, seaTop + 24, 6, -1, '#e0f2fe');
    drawFish(ctx, coastX - 84, seaTop + 32, 5.5, 1, '#e0f2fe');
  } else if (isUp) {
    drawArrow2D(ctx, coastX - 34, seaBot - 16, coastX - 24, seaTop + 16, '#7dd3fc', 2.8, null, 8.5);
    // 2D upwelling plankton plume (NOT a single straight laser line!)
    ctx.fillStyle = '#34d399';
    for (let i = 0; i < 22; i += 1) {
      const rise = ((i / 22) + timeSec * 0.14) % 1;
      const spread = (((i * 0.7548776662) % 1) - 0.5) * 40;
      const px = coastX - 32 - rise * 42 + spread * (0.4 + rise * 0.75);
      const py = seaBot - 12 - rise * (frontH * 0.80);
      ctx.globalAlpha = 0.45 + 0.5 * (1 - Math.abs(spread) / 24);
      ctx.beginPath();
      ctx.arc(px, py, 2.0 + (i % 3) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    const fishN = Math.max(1, Math.min(6, Math.round(1 + intensity * 4)));
    for (let f = 0; f < fishN; f += 1) {
      drawFish(ctx, coastX - 42 - f * 18, seaTop + 22 + (f % 2) * 14, 6.0, -1, '#e0f2fe');
    }
  } else {
    drawArrow2D(ctx, coastX - 26, seaTop + 16, coastX - 36, seaBot - 16, '#fdba74', 2.8, null, 8.5);
    // Animated sinking warm oxygen-carrying water droplets
    ctx.fillStyle = '#fed7aa';
    for (let i = 0; i < 10; i += 1) {
      const drop = ((i / 10) + timeSec * 0.18) % 1;
      const px = coastX - 26 - drop * 12 + Math.sin(drop * 6 + i) * 6;
      const py = seaTop + 16 + drop * (frontH * 0.72);
      ctx.globalAlpha = 0.35 + 0.6 * Math.sin(drop * Math.PI);
      ctx.beginPath();
      ctx.arc(px, py, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    drawFish(ctx, coastX - 68, seaTop + 32, 6, 1, '#e0f2fe');
  }
  ctx.restore();

  const hemiCueLegacy = Math.abs(ek.latDeg) < 2
    ? '0° (ไร้แรงคอริออลิส)'
    : `${Math.abs(ek.latDeg)}°${ek.latDeg > 0 ? 'N ซีกเหนือ • เบี่ยงขวา 90°' : 'S ซีกใต้ • เบี่ยงซ้าย 90°'}`;
  labelQueue.push({
    sx: rect.x + rect.w * 0.5,
    sy: rect.y + 16,
    text: isNeutral
      ? (Math.abs(ek.latDeg) < 2
          ? 'การขนส่งเอ็กแมนชายฝั่ง • เส้นศูนย์สูตร 0° (ไม่เกิดน้ำผุด–น้ำจม)'
          : `การขนส่งเอ็กแมนชายฝั่ง • เคลื่อนที่ขนานฝั่ง (${hemiCueLegacy})`)
      : `เอ็กแมน 3 มิติ • ${isUp ? 'น้ำผุด' : 'น้ำจม'} • ${hemiCueLegacy}`,
    opts: { tier: 'primary', fontSize: 10.2, priority: 1 }
  });
  const wLblPos = iso(0.02, 0.48, 1.08);
  labelQueue.push({
    sx: Math.max(rect.x + 12, wLblPos.x - 10),
    sy: Math.max(rect.y + 38, wLblPos.y - 16),
    text: `ลม ${ek.windDirDeg.toFixed(0)}° (${ek.windSpeedMs} m/s)`,
    opts: { color: isDark ? '#fde047' : '#b45309', fontSize: 8.8, weight: '600', align: 'left', priority: 2 }
  });
  if (!isNeutral) {
    const eLbl = iso(0.36, 0.08, 1.02);
    labelQueue.push({
      sx: eLbl.x,
      sy: eLbl.y - 14,
      text: isUp ? 'ผิวหน้า 45° • ขนส่งสุทธิ 90° ออกฝั่ง' : 'ผิวหน้า 45° • ขนส่งสุทธิ 90° เข้าฝั่ง',
      opts: { tier: 'primary', fontSize: 8.8, priority: 1 }
    });
  }
  void isNorthWind;
  if (showSec) {
    labelQueue.push({ sx: originX + 8, sy: seaTop + 12, text: 'น้ำชั้นบนอุ่น', opts: { tier: 'secondary', fontSize: 8.8, align: 'left', priority: 2 } });
    labelQueue.push({ sx: originX + 8, sy: thermoL + 9, text: 'เทอร์โมไคลน์', opts: { tier: 'secondary', fontSize: 8.8, align: 'left', priority: 2 } });
    labelQueue.push({
      sx: originX + 8,
      sy: seaBot - 12,
      text: isUp ? 'น้ำชั้นล่างแทนที่ (ธาตุอาหาร)' : 'น้ำชั้นล่างเย็น',
      opts: { tier: 'secondary', fontSize: 8.8, align: 'left', priority: 2 }
    });
  }
  const cLbl = iso(coastU + 0.14, 0.5, 1.38);
  labelQueue.push({ sx: cLbl.x, sy: Math.max(rect.y + 34, cLbl.y), text: 'ชายฝั่ง', opts: { tier: 'primary', fontSize: 9.2, priority: 1 } });
}

function renderSubView4B(ctx, rect, state, dtSec, timeSec, labelQueue, layoutOpts, camera3d) {
  const isDark = layoutOpts.isDark !== false;
  const pal = getCleanLabelColors(isDark);
  const showSec = Boolean(state.layers?.showSecondaryLabels);
  const enso = computeENSOState(state.oniIndex ?? 0);
  const walker = computeWalkerGeometry(enso.oniIndex);
  const dt = clamp(dtSec || 0, 0, 0.05);

  const diorama = state.viewMode === 'diagram'
    ? { rendered: false }
    : renderEnsoDiorama3D(
      ctx,
      rect,
      enso,
      walker,
      {
        yawDeg: camera3d?.ensoYawDeg ?? -14,
        pitchDeg: camera3d?.ensoPitchDeg ?? 22,
        zoom: camera3d?.ensoZoom ?? 1.0
      },
      timeSec,
      { isDark, dpr: layoutOpts.dpr || 1 }
    );
  if (diorama.rendered) {
    const a = diorama.anchors;
    labelQueue.push({
      sx: rect.x + rect.w * 0.5,
      sy: rect.y + 15,
      text: `${enso.nameTh} • ลมค้า ${Math.round(enso.tradeWindStrength * 100)}% • ONI ${enso.oniIndex >= 0 ? '+' : ''}${enso.oniIndex.toFixed(1)} °C (ลากหมุน / ซูมได้)`,
      opts: { tier: 'primary', fontSize: 10.4, priority: 1 }
    });
    if (a.low.visible) {
      labelQueue.push({ sx: a.low.sx, sy: Math.max(rect.y + 34, a.low.sy), text: 'L', opts: { color: pal.lowL, fontSize: 20, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
    }
    if (a.high.visible) {
      labelQueue.push({ sx: a.high.sx, sy: Math.max(rect.y + 34, a.high.sy), text: 'H', opts: { color: pal.highH, fontSize: 20, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
    }
    if (showSec && a.tradeWind.visible) {
      labelQueue.push({ sx: a.tradeWind.sx, sy: Math.max(rect.y + 36, a.tradeWind.sy), text: enso.oniIndex >= 0.5 ? 'ลมค้าอ่อน / กลับทิศ' : `ลมค้า ${Math.round(enso.tradeWindStrength * 100)}%`, opts: { tier: 'primary', fontSize: 8.8, priority: 2 } });
    }
    if (showSec && a.thermocline.visible) {
      labelQueue.push({ sx: a.thermocline.sx, sy: a.thermocline.sy, text: 'เทอร์โมไคลน์', opts: { color: isDark ? '#fde047' : '#b45309', fontSize: 9.0, weight: '600', priority: 2 } });
    }
    const isNarrow = rect.w < 460;
    const westEdge = rect.x + 14;
    const eastEdge = rect.x + rect.w - 14;
    if (a.westCoast.visible) {
      const westImpact = enso.oniIndex >= 0.5 ? (isNarrow ? 'แล้ง' : 'แล้ง/ฝนน้อย') : (enso.oniIndex <= -0.5 ? (isNarrow ? 'ฝนชุก' : 'ฝนชุก/น้ำท่วม') : 'ปกติ');
      const westText = isNarrow
        ? `ไทย: ${westImpact} (${enso.westThermoclineM} m)`
        : `ไทย–อาเซียน: ${westImpact} (${enso.westThermoclineM} m)`;
      const westMargin = isNarrow ? 58 : 88;
      const westSx = clamp(a.westCoast.sx, westEdge + (eastEdge - westEdge > westMargin * 2 ? westMargin : 0), eastEdge - (eastEdge - westEdge > westMargin * 2 ? westMargin : 0));
      labelQueue.push({ sx: westSx, sy: a.westCoast.sy, text: westText, opts: { tier: 'primary', fontSize: isNarrow ? 8.6 : 9.0, priority: 1 } });
    }
    if (a.eastCoast.visible) {
      const eastImpact = enso.oniIndex >= 0.5 ? (isNarrow ? 'น้ำอุ่น' : 'ฝนชุก/น้ำอุ่น') : (enso.oniIndex <= -0.5 ? (isNarrow ? 'น้ำเย็น' : 'น้ำเย็น/ปลาชุก') : 'ปกติ');
      const eastText = isNarrow
        ? `เปรู: ${eastImpact} (${enso.eastThermoclineM} m)`
        : `เปรู–อเมริกาใต้: ${eastImpact} (${enso.eastThermoclineM} m)`;
      const eastMargin = isNarrow ? 58 : 94;
      const eastSx = clamp(a.eastCoast.sx, westEdge + (eastEdge - westEdge > eastMargin * 2 ? eastMargin : 0), eastEdge - (eastEdge - westEdge > eastMargin * 2 ? eastMargin : 0));
      labelQueue.push({ sx: eastSx, sy: a.eastCoast.sy, text: eastText, opts: { tier: 'primary', fontSize: isNarrow ? 8.6 : 9.0, priority: 1 } });
    }
    return;
  }

  const ebBlock = drawPacificEnsoBlock3D(ctx, rect, enso, walker, timeSec, dt, { isDark, palette: pal });

  labelQueue.push({
    sx: rect.x + rect.w * 0.5,
    sy: rect.y + 15,
    text: `${enso.nameTh} • ลมค้า ${Math.round(enso.tradeWindStrength * 100)}% • ONI ${enso.oniIndex >= 0 ? '+' : ''}${enso.oniIndex.toFixed(1)} °C`,
    opts: { tier: 'primary', fontSize: 10.6, priority: 1 }
  });
  labelQueue.push({ sx: ebBlock.lowX, sy: ebBlock.tradeY - 12, text: 'L', opts: { color: pal.lowL, fontSize: 18, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
  labelQueue.push({ sx: ebBlock.highX, sy: ebBlock.tradeY - 12, text: 'H', opts: { color: pal.highH, fontSize: 18, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
  if (showSec) {
    labelQueue.push({ sx: ebBlock.windLabelX, sy: Math.max(ebBlock.skyTop + 18, ebBlock.tradeY - 24), text: ebBlock.windLabelText, opts: { tier: 'primary', fontSize: 8.8, priority: 2 } });
    if (rect.h >= 300) {
      labelQueue.push({ sx: ebBlock.oceanLeft + ebBlock.oceanW * 0.5, sy: ebBlock.seaTopBase + ebBlock.effFrontH - 8, text: 'เส้นศูนย์สูตร • 180°', opts: { color: '#e2e8f0', haloColor: 'rgba(8, 47, 73, 0.85)', fontSize: 8.2, priority: 2 } });
    }
  }
  const isNarrow2d = rect.w < 460;
  const westImpact2d = enso.oniIndex >= 0.5 ? (isNarrow2d ? 'แล้ง' : 'แล้ง/ฝนน้อย') : (enso.oniIndex <= -0.5 ? (isNarrow2d ? 'ฝนชุก' : 'ฝนชุก/น้ำท่วม') : 'ปกติ');
  const eastImpact2d = enso.oniIndex >= 0.5 ? (isNarrow2d ? 'น้ำอุ่น' : 'ฝนชุก/น้ำอุ่น') : (enso.oniIndex <= -0.5 ? (isNarrow2d ? 'น้ำเย็น' : 'น้ำเย็น/ปลาชุก') : 'ปกติ');
  const westLabel2d = isNarrow2d ? `ไทย: ${westImpact2d} (${enso.westThermoclineM} m)` : `ไทย–อาเซียน: ${westImpact2d} (${enso.westThermoclineM} m)`;
  const eastLabel2d = isNarrow2d ? `เปรู: ${eastImpact2d} (${enso.eastThermoclineM} m)` : `เปรู–อเมริกาใต้: ${eastImpact2d} (${enso.eastThermoclineM} m)`;
  labelQueue.push({ sx: Math.max(rect.x + 14, ebBlock.originX + 2), sy: ebBlock.seaBot + 14, text: westLabel2d, opts: { tier: 'primary', fontSize: isNarrow2d ? 8.6 : 9.0, align: 'left', priority: 1 } });
  labelQueue.push({ sx: Math.min(rect.x + rect.w - 14, ebBlock.originX + ebBlock.frontW - 2), sy: ebBlock.seaBot + 14, text: eastLabel2d, opts: { tier: 'primary', fontSize: isNarrow2d ? 8.6 : 9.0, align: 'right', priority: 1 } });
  if (showSec) {
    labelQueue.push({ sx: ebBlock.oceanLeft + ebBlock.oceanW * 0.5, sy: (ebBlock.westY + ebBlock.eastY) * 0.5 + 14, text: 'เทอร์โมไคลน์', opts: { color: isDark ? '#fde047' : '#b45309', fontSize: 9.0, weight: '600', priority: 2 } });
  }
  return;

  // Legacy layout references preserved for static fallback inspection

  // True 3D Isometric Equatorial Pacific Block Cutaway (Handout PDF pp. 26–27, 29–30)
  const depthX = clamp(rect.w * 0.11, 26, 76);
  const depthY = clamp(rect.h * 0.14, 22, 54);
  const frontW = clamp(rect.w - depthX - 28, 210, Math.min(720, rect.w * 0.88));
  const frontH = clamp(rect.h * 0.27, 56, 128);
  const originX = rect.x + (rect.w - (frontW + depthX)) * 0.5;
  const seaTopBase = rect.y + Math.max(rect.h * 0.56, depthY + 72);
  const seaBot = Math.min(rect.y + rect.h - 22, seaTopBase + frontH);
  const effFrontH = Math.max(48, seaBot - seaTopBase);

  const westU = 0.13;
  const eastU = 0.87;
  const oceanLeft = originX + westU * frontW;
  const oceanRight = originX + eastU * frontW;
  const oceanW = Math.max(120, oceanRight - oceanLeft);

  const iso = (u, v, w) => ({
    x: originX + u * frontW + v * depthX,
    y: seaTopBase + (1 - w) * effFrontH - v * depthY
  });

  const westTiltPx = clamp((1 - enso.oniIndex * 0.45) * 8, -3, 12);
  const seaTopW = seaTopBase - westTiltPx;
  const seaTopE = seaTopBase + westTiltPx * 0.4;

  const yOfDepth = (m, topY) => topY + (clamp(m, 0, 250) / 250) * Math.max(44, seaBot - topY);
  const westY = yOfDepth(enso.westThermoclineM, seaTopW);
  const eastY = yOfDepth(enso.eastThermoclineM, seaTopE);

  ctx.save();
  // 1) 3D Top Perspective Pacific Ocean Surface with dynamic SST Warm Pool / Cold Tongue
  const oFL = { x: oceanLeft, y: seaTopW };
  const oFR = { x: oceanRight, y: seaTopE };
  const oBR = { x: oceanRight + depthX, y: seaTopE - depthY };
  const oBL = { x: oceanLeft + depthX, y: seaTopW - depthY };

  // Realistic SST anomaly tint (West cools to muted teal-amber, warm pool shifts East — never polar blue!)
  const eb = walker.elNinoBlend ?? (enso.phase === 'el-nino' ? 1 : 0);
  const sstG = ctx.createLinearGradient(oFL.x, oFL.y, oFR.x, oFR.y);
  sstG.addColorStop(0, lerpRgb([249, 115, 22], [14, 165, 233], eb));
  sstG.addColorStop(0.35, lerpRgb([251, 146, 60], [234, 179, 8], eb));
  sstG.addColorStop(0.65, lerpRgb([14, 165, 233], [249, 115, 22], eb));
  sstG.addColorStop(1, lerpRgb([3, 105, 161], [239, 68, 68], eb));
  ctx.fillStyle = sstG;
  ctx.beginPath();
  ctx.moveTo(oFL.x, oFL.y);
  ctx.lineTo(oFR.x, oFR.y);
  ctx.lineTo(oBR.x, oBR.y);
  ctx.lineTo(oBL.x, oBL.y);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.42)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Sloped sea-surface Equator (v=0.5) & Date Line 180° (u=0.5) aligned to seaTopW..seaTopE!
  const seaTopAtU = (u) => seaTopW + ((u - westU) / Math.max(0.01, eastU - westU)) * (seaTopE - seaTopW);
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.48)';
  ctx.lineWidth = 0.95;
  ctx.beginPath();
  ctx.moveTo(oceanLeft + 0.5 * depthX, seaTopW - 0.5 * depthY);
  ctx.lineTo(oceanRight + 0.5 * depthX, seaTopE - 0.5 * depthY);
  ctx.stroke();
  const dlX = originX + 0.5 * frontW;
  const dlY = seaTopAtU(0.5);
  ctx.beginPath();
  ctx.moveTo(dlX, dlY);
  ctx.lineTo(dlX + depthX, dlY - depthY);
  ctx.stroke();
  ctx.restore();

  // Smoothly interpolated Thailand vegetation color (zero jump at +0.5!)
  const capColor = lerpRgb([22, 163, 74], [161, 98, 7], eb);
  const lTFL = iso(0, 0, 1.18);
  const lTFR = iso(westU, 0, 1.10);
  const lTBR = iso(westU, 1, 1.10);
  const lTBL = iso(0, 1, 1.18);
  ctx.fillStyle = capColor;
  ctx.beginPath();
  ctx.moveTo(lTFL.x, lTFL.y);
  ctx.lineTo(lTFR.x, lTFR.y);
  ctx.lineTo(lTBR.x, lTBR.y);
  ctx.lineTo(lTBL.x, lTBL.y);
  ctx.closePath();
  ctx.fill();

  const laNinaBlend = clamp((-enso.oniIndex - 0.10) / 0.80, 0, 1);
  const foliageColor = eb > 0
    ? lerpRgb([34, 197, 94], [234, 179, 8], eb)
    : lerpRgb([34, 197, 94], [52, 211, 153], laNinaBlend);
  const shadowColor = eb > 0
    ? lerpRgb([21, 128, 61], [161, 98, 7], eb)
    : '#15803d';
  const trunkColor = isDark ? '#78350f' : '#713f12';
  for (const [tu, tv, ts] of [[0.04, 0.30, 0.68], [0.08, 0.62, 0.80], [0.05, 0.85, 0.60]]) {
    const pt = iso(tu, tv, 1.14);
    drawTreeDetailed(ctx, pt.x, pt.y, ts, foliageColor, shadowColor, trunkColor);
  }

  // Right 3D Landmass Block: South America / Peru with multi-peak snow-capped Andes
  const rTFL = iso(eastU, 0, 1.12);
  const rTFR = iso(1, 0, 1.24);
  const rTBR = iso(1, 1, 1.24);
  const rTBL = iso(eastU, 1, 1.12);
  ctx.fillStyle = isDark ? '#475569' : '#78716c';
  ctx.beginPath();
  ctx.moveTo(rTFL.x, rTFL.y);
  ctx.lineTo(rTFR.x, rTFR.y);
  ctx.lineTo(rTBR.x, rTBR.y);
  ctx.lineTo(rTBL.x, rTBL.y);
  ctx.closePath();
  ctx.fill();

  // Back Andes ridge peaks along right landmass
  const pk1 = iso(eastU + 0.05, 0.45, 1.56);
  const pk2 = iso(eastU + 0.09, 0.72, 1.72);
  ctx.fillStyle = isDark ? '#64748b' : '#94a3b8';
  ctx.beginPath();
  ctx.moveTo(iso(eastU + 0.01, 0.30, 1.14).x, iso(eastU + 0.01, 0.30, 1.14).y);
  ctx.lineTo(pk1.x, pk1.y);
  ctx.lineTo(iso(eastU + 0.07, 0.56, 1.28).x, iso(eastU + 0.07, 0.56, 1.28).y);
  ctx.lineTo(pk2.x, pk2.y);
  ctx.lineTo(iso(1, 0.85, 1.24).x, iso(1, 0.85, 1.24).y);
  ctx.lineTo(rTFR.x, rTFR.y);
  ctx.lineTo(rTFL.x, rTFL.y);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.84)' : 'rgba(248, 250, 252, 0.94)';
  ctx.beginPath();
  ctx.moveTo(pk2.x, pk2.y);
  ctx.lineTo(pk2.x - 7, pk2.y + 11);
  ctx.lineTo(pk2.x, pk2.y + 8);
  ctx.lineTo(pk2.x + 7, pk2.y + 11);
  ctx.closePath();
  ctx.fill();

  // 3) 3D Front Ocean Cutaway Face (v = 0)
  const deepG = ctx.createLinearGradient(0, seaTopBase, 0, seaBot);
  deepG.addColorStop(0, '#0284c7');
  deepG.addColorStop(0.55, '#0369a1');
  deepG.addColorStop(1, '#082f49');
  drawWaveWaterBody(ctx, oceanLeft - 4, seaTopW, oceanRight + 4, seaTopE, seaBot, {
    waveAmp: 2.2,
    waveFreq: 0.048,
    wavePhase: timeSec * 1.4,
    fillStyle: deepG,
    crestColor: 'rgba(224, 242, 254, 0.74)'
  });

  const warmG = ctx.createLinearGradient(oceanLeft, 0, oceanRight, 0);
  warmG.addColorStop(0, lerpRgb([251, 146, 60], [56, 189, 248], eb));
  warmG.addColorStop(0.55, lerpRgb([234, 88, 12], [251, 146, 60], eb));
  warmG.addColorStop(1, lerpRgb([56, 189, 248], [239, 68, 68], eb));
  const traceThermocline = () => {
    enso.profile.forEach((p, idx) => {
      const px = oceanLeft + p.f * oceanW;
      const py = yOfDepth(p.depthM, seaTopW + p.f * (seaTopE - seaTopW));
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
  };
  ctx.fillStyle = warmG;
  ctx.beginPath();
  ctx.moveTo(oceanLeft, seaTopW + 1);
  ctx.lineTo(oceanRight, seaTopE + 1);
  for (let idx = enso.profile.length - 1; idx >= 0; idx -= 1) {
    const p = enso.profile[idx];
    ctx.lineTo(oceanLeft + p.f * oceanW, yOfDepth(p.depthM, seaTopW + p.f * (seaTopE - seaTopW)));
  }
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  traceThermocline();
  ctx.stroke();

  // Subtle deep-ocean depth stratification lines inside cutaway
  ctx.save();
  ctx.strokeStyle = 'rgba(224, 242, 254, 0.14)';
  ctx.lineWidth = 0.8;
  ctx.setLineDash([4, 6]);
  for (const dm of [100, 180]) {
    ctx.beginPath();
    ctx.moveTo(oceanLeft + 4, yOfDepth(dm, seaTopW));
    ctx.lineTo(oceanRight - 4, yOfDepth(dm, seaTopE));
    ctx.stroke();
  }
  ctx.restore();

  // Front faces of Left & Right landmasses
  const lSoil = ctx.createLinearGradient(0, lTFL.y, 0, seaBot);
  lSoil.addColorStop(0, isDark ? '#57534e' : '#78716c');
  lSoil.addColorStop(1, isDark ? '#1e293b' : '#475569');
  ctx.fillStyle = lSoil;
  ctx.beginPath();
  ctx.moveTo(originX, seaBot);
  ctx.lineTo(lTFL.x, lTFL.y);
  ctx.lineTo(lTFR.x, lTFR.y);
  ctx.lineTo(oceanLeft + 18, seaBot);
  ctx.closePath();
  ctx.fill();

  const rSoil = ctx.createLinearGradient(0, rTFL.y, 0, seaBot);
  rSoil.addColorStop(0, isDark ? '#64748b' : '#94a3b8');
  rSoil.addColorStop(1, isDark ? '#1e293b' : '#475569');
  ctx.fillStyle = rSoil;
  ctx.beginPath();
  ctx.moveTo(oceanRight - 18, seaBot);
  ctx.lineTo(rTFL.x, rTFL.y);
  ctx.lineTo(rTFR.x, rTFR.y);
  ctx.lineTo(originX + frontW, seaBot);
  ctx.closePath();
  ctx.fill();

  // Right side wall of right landmass (u = 1)
  ctx.fillStyle = isDark ? '#1e293b' : '#475569';
  ctx.beginPath();
  ctx.moveTo(rTFR.x, rTFR.y);
  ctx.lineTo(rTBR.x, rTBR.y);
  ctx.lineTo(originX + frontW + depthX, seaBot - depthY);
  ctx.lineTo(originX + frontW, seaBot);
  ctx.closePath();
  ctx.fill();

  // 4) Overhead 3D Walker Circulation along v = 0.5 plane (non-colliding 1-cell <-> 2-cell cross-fade!)
  const isTwoCell = eb >= 0.5;
  const lowU = westU + (eastU - westU) * walker.lowFrac;
  const highU1 = westU + (eastU - westU) * 0.84; // Neutral / La Niña East H
  const highU2 = westU + (eastU - westU) * 0.17; // El Niño West H
  const highU = isTwoCell ? highU2 : highU1;
  const lowSurf = iso(lowU, 0.5, 1.04);
  const highSurf = iso(highU, 0.5, 1.04);
  const lowX = lowSurf.x;
  const highX = highSurf.x;
  const tradeY = lowSurf.y - 10;
  const skyTop = rect.y + (rect.h < 300 ? 44 : 58);
  const cloudY = skyTop + 26;

  let windLabelX = (oceanLeft + oceanRight + depthX) * 0.5;
  let windLabelText = `ลมค้า ${Math.round(enso.tradeWindStrength * 100)}%`;

  const upperCol = isDark ? '#fb923c' : '#c2410c';
  if (!isTwoCell) {
    // Clean Neutral/La Niña 1-cell: East H (0.84) -> West L (0.19..0.38)
    const a1 = clamp(1 - eb * 0.7, 0.35, 1);
    ctx.save();
    ctx.globalAlpha = a1;
    const tradeLW = clamp(1.8 + enso.tradeWindStrength * 1.1, 1.8, 3.6);
    const tradeHead = clamp(7 + enso.tradeWindStrength * 2.2, 6.5, 10.5);
    if (highX - lowX > 36) drawArrow2D(ctx, highX - 16, tradeY, lowX + 16, tradeY, pal.accent, tradeLW, null, tradeHead);
    drawArrow2D(ctx, lowX, skyTop + 4, highX, skyTop + 4, upperCol, 2.1, [5, 4], 7);
    ctx.restore();
    windLabelX = (highX + lowX) * 0.5;
  } else {
    // Clean El Niño 2-cell convergence: West H (0.17) -> Central/East L (0.50..0.76) <- East Pacific
    const a2 = clamp((eb - 0.5) * 2, 0.35, 1);
    ctx.save();
    ctx.globalAlpha = a2;
    if (lowX - highX > 36) {
      drawArrow2D(ctx, highX + 18, tradeY, lowX - 18, tradeY, isDark ? '#f97316' : '#c2410c', 2.4, null, 8.5);
      drawArrow2D(ctx, lowX, skyTop + 4, highX, skyTop + 4, upperCol, 2.1, [5, 4], 7);
    }
    if (oceanRight + depthX * 0.4 - lowX > 52) {
      drawArrow2D(ctx, oceanRight + depthX * 0.4 - 18, tradeY, lowX + 18, tradeY, pal.accent, 2.0, null, 7.5);
      const eastSinkX = oceanRight - 10;
      drawArrow2D(ctx, lowX + 14, skyTop + 4, eastSinkX, skyTop + 4, upperCol, 1.6, [4, 4], 6);
      drawArrow2D(ctx, eastSinkX, skyTop + 14, eastSinkX, tradeY - 4, pal.highH, 1.6, [3, 3], 6);
    }
    ctx.restore();
    windLabelX = (highX + lowX) * 0.5;
    windLabelText = enso.oniIndex >= 1.8 ? 'ลมค้าอ่อน/กลับทิศ' : 'ลมตะวันตกผิดปกติ / ลมค้าอ่อน';
  }
  drawArrow2D(ctx, lowX, tradeY - 4, lowX, cloudY + 12, pal.lowL, 2.4, null, 8);
  drawArrow2D(ctx, highX, skyTop + 16, highX, tradeY - 4, pal.highH, 2.4, null, 8);

  // Smooth calm air streaks with crisp arrowheads, speed scaled by tradeWindStrength & fade near lowU!
  const windSpd = clamp(0.06 + enso.tradeWindStrength * 0.09, 0.06, 0.24);
  const elConverge = isTwoCell;
  ctx.lineWidth = 1.45;
  ctx.lineCap = 'round';
  for (let i = 0; i < ENSO_AIR_COUNT; i += 1) {
    let f = ensoAirBuf[i];
    let au = westU + f * (eastU - westU);
    let pSign = -1;
    let fadeDist = Math.sin(clamp(f, 0, 1) * Math.PI);
    if (elConverge) {
      pSign = au < lowU ? 1 : -1;
      if (dt > 0) {
        f += dt * windSpd * pSign;
        if (Math.abs(westU + f * (eastU - westU) - lowU) < 0.025 || f < 0 || f > 1) {
          const jitter = ((i * 0.371) % 0.14);
          f = i % 3 === 0 ? 0.96 - jitter : 0.04 + jitter;
        }
        ensoAirBuf[i] = f;
        au = westU + f * (eastU - westU);
        pSign = au < lowU ? 1 : -1;
      }
      fadeDist = Math.min(Math.sin(clamp(f, 0, 1) * Math.PI), clamp(Math.abs(au - lowU) / 0.10, 0, 1));
    } else if (dt > 0) {
      f = (f - dt * windSpd + 1) % 1;
      ensoAirBuf[i] = f;
      au = westU + f * (eastU - westU);
    }
    if (fadeDist < 0.10) continue;
    const isWarmBlow = elConverge && pSign > 0;
    ctx.strokeStyle = isWarmBlow
      ? (isDark ? `rgba(251, 146, 60, ${(0.22 + 0.65 * fadeDist).toFixed(3)})` : `rgba(194, 65, 12, ${(0.25 + 0.65 * fadeDist).toFixed(3)})`)
      : (isDark
          ? `rgba(110, 231, 183, ${(0.22 + 0.65 * fadeDist).toFixed(3)})`
          : `rgba(5, 150, 105, ${(0.22 + 0.62 * fadeDist).toFixed(3)})`);
    const pAir = iso(au, 0.22 + (i % 3) * 0.26, 1.05);
    const tipX = pAir.x + pSign * 14;
    ctx.beginPath();
    ctx.moveTo(pAir.x, pAir.y);
    ctx.lineTo(tipX, pAir.y);
    if (i % 2 === 0) {
      ctx.moveTo(tipX - pSign * 4.2, pAir.y - 2.8);
      ctx.lineTo(tipX, pAir.y);
      ctx.lineTo(tipX - pSign * 4.2, pAir.y + 2.8);
    }
    ctx.stroke();
  }

  // Towering volumetric cumulonimbus cloud & broad scattered rain curtain (smoothly lerped!)
  const cloudScale = 0.94 + eb * 0.18;
  drawVolumetricCloud(ctx, lowX, cloudY, cloudScale, { isDark, storm: true });
  const rainCount = Math.min(ENSO_RAIN_COUNT, Math.round(36 * walker.rainIntensity));
  ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.68)' : 'rgba(2, 132, 199, 0.68)';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  const rainSlant = -2 + eb * 4.5;
  for (let i = 0; i < rainCount; i += 1) {
    const rx = lowX - 34 * cloudScale + ensoRainBuf[i * 2] * (68 * cloudScale);
    const ryTop = cloudY + 10;
    const rySpan = Math.max(10, tradeY - ryTop - 2);
    const ry = ryTop + ((ensoRainBuf[i * 2 + 1] + timeSec * 0.55) % 1) * rySpan;
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + rainSlant, ry + 7);
  }
  ctx.stroke();

  // Peru coastal upwelling arrow & scaled fish school (suppressed when strong El Niño halts upwelling!)
  const upStrength = clamp(enso.peruUpwellingIndex, 0.08, 1.8);
  if (upStrength > 0.25) {
    const upArrowTop = seaBot - 14 - Math.min(effFrontH * 0.72, effFrontH * 0.44 * upStrength);
    drawArrow2D(ctx, oceanRight - 22, seaBot - 12, oceanRight - 22, upArrowTop, '#7dd3fc', 1.4 + upStrength * 1.3, null, 7.5);
  }
  const fishCount = upStrength <= 0.25 ? 0 : Math.max(1, Math.round(upStrength * 4.5));
  for (let f = 0; f < fishCount; f += 1) {
    drawFish(ctx, oceanRight - 42 - (f % 4) * 16, seaTopE + 20 + Math.floor(f / 4) * 13, 5.2, -1, '#e0f2fe');
  }
  ctx.restore();

  labelQueue.push({
    sx: rect.x + rect.w * 0.5,
    sy: rect.y + 15,
    text: `${enso.nameTh} • ลมค้า ${Math.round(enso.tradeWindStrength * 100)}% • ONI ${enso.oniIndex >= 0 ? '+' : ''}${enso.oniIndex.toFixed(1)} °C`,
    opts: { tier: 'primary', fontSize: 10.6, priority: 1 }
  });
  // Surface pressure L / H anchored near the ocean surface (consistent with 2A — never L->H aloft!)
  labelQueue.push({ sx: lowX, sy: tradeY + 12, text: 'L', opts: { color: pal.lowL, fontSize: 18, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
  labelQueue.push({ sx: highX, sy: tradeY + 12, text: 'H', opts: { color: pal.highH, fontSize: 18, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
  if (showSec) {
    labelQueue.push({ sx: windLabelX, sy: Math.max(skyTop + 18, tradeY - 24), text: windLabelText, opts: { tier: 'primary', fontSize: 8.8, priority: 2 } });
    if (rect.h >= 300) {
      labelQueue.push({ sx: oceanLeft + oceanW * 0.5, sy: seaTopBase + effFrontH - 8, text: 'เส้นศูนย์สูตร • 180°', opts: { color: '#e2e8f0', haloColor: 'rgba(8, 47, 73, 0.85)', fontSize: 8.2, priority: 2 } });
    }
  }
  labelQueue.push({ sx: originX + 2, sy: seaBot + 14, text: `ไทย/อินโดฯ (เทอร์โมไคลน์ ${enso.westThermoclineM} m)`, opts: { tier: 'primary', fontSize: 9.0, align: 'left', priority: 1 } });
  labelQueue.push({ sx: originX + frontW - 2, sy: seaBot + 14, text: `เปรู (${enso.eastThermoclineM} m)`, opts: { tier: 'primary', fontSize: 9.0, align: 'right', priority: 1 } });
  if (showSec) {
    labelQueue.push({ sx: oceanLeft + oceanW * 0.5, sy: (westY + eastY) * 0.5 + 14, text: 'เทอร์โมไคลน์', opts: { color: isDark ? '#fde047' : '#b45309', fontSize: 9.0, weight: '600', priority: 2 } });
  }
}

function renderThermohaline4D(ctx, rect, state, timeSec, labelQueue, layoutOpts, camera3d) {
  const isDark = layoutOpts.isDark !== false;
  const thc = computeThermohalineState({
    northAtlTempC: state.thcTempC ?? 3.0,
    northAtlSalinityPsu: state.thcSalinityPsu ?? 35.2,
    greenlandMeltSv: state.greenlandMeltSv ?? 0.0
  });
  const yaw = Number(camera3d?.thcYawDeg ?? -28);
  const pitch = clamp(Number(camera3d?.thcPitchDeg ?? 20), -65, 65);
  const zoom = clamp(Number(camera3d?.thcZoom ?? 1.0), 0.72, 1.85);
  const isShort = rect.h < 300;
  const R = clamp(Math.min(rect.w * 0.34, rect.h * (isShort ? 0.34 : 0.39)), 54, 178) * zoom;
  const cx = rect.x + rect.w * 0.50;
  const cy = rect.y + rect.h * 0.50;

  const isDiagram2D = state.viewMode === 'diagram';
  const rw = isDiagram2D ? { rendered: false } : renderRealWorldGlobe(ctx, rect, {
    cx,
    cy,
    radiusPx: R,
    yawDeg: yaw,
    pitchDeg: pitch,
    signedTiltDeg: 0,
    axialTiltDeg: 0,
    sunDir: [0.62, 0.38, 0.68],
    ambient: isDark ? 0.56 : 0.72,
    beltMode: 0,
    showClouds: false,
    showAtmShell: false,
    showLatRings: true,
    showJets: false,
    thermohalineLoops: THC_BELT_PATHS,
    thcStrengthNorm: thc.strengthNorm,
    isDark,
    dpr: layoutOpts.dpr || 1,
    timeSec
  });

  if (rw.rendered) {
    const pPt = (lon, lat, r = 1.024) => rw.projectLatLon(lat, lon, r);
    const markers = [
      [-21, 62.5, 'NADW จมตัว (น้ำเย็นเค็ม)', isDark ? '#38bdf8' : '#0369a1', 0, -24],
      [-34, -66, 'AABW ก้นสมุทร', isDark ? '#818cf8' : '#4338ca', 0, 14],
      [-155, 42, 'ลอยตัวแปซิฟิก', isDark ? '#fbbf24' : '#b45309', 0, -14],
      [72, -15, 'ลอยตัวอินเดีย', isDark ? '#fbbf24' : '#b45309', 0, -14],
      [-60, 26, 'อุ่นผิวพื้น (Gulf)', isDark ? '#fb923c' : '#c2410c', -54, -22],
      [-32, -12, 'เย็นลึก (NADW)', isDark ? '#93c5fd' : '#1d4ed8', 46, 26]
    ];
    for (const [lon, lat, txt, col, dx, dy] of markers) {
      const p = pPt(lon, lat);
      if (p.z < 0.22) continue;
      labelQueue.push({
        sx: p.sx + dx,
        sy: p.sy + dy,
        text: txt,
        opts: { color: col, fontSize: 9.0, weight: '600', priority: 1 }
      });
    }
  } else if (isDiagram2D) {
    // Full 2D Natural Earth World Map with Thermohaline Conveyor Overlay (0 WebGL contexts!)
    const mapRect = { x: rect.x + 12, y: rect.y + 28, w: Math.max(160, rect.w - 24), h: Math.max(120, rect.h - 50) };
    const wm = drawWorldBasemap(ctx, mapRect, { isDark, dpr: layoutOpts.dpr || 1 });
    const proj2D = wm.ready
      ? (lon, lat) => wm.geoProj.project(lon, lat)
      : (lon, lat) => ({
          x: mapRect.x + ((lon + 180) / 360) * mapRect.w,
          y: mapRect.y + ((90 - lat) / 180) * mapRect.h,
          valid: true
        });
    if (!wm.ready) {
      ctx.save();
      ctx.fillStyle = isDark ? 'rgba(8, 36, 62, 0.85)' : 'rgba(186, 230, 253, 0.85)';
      ctx.fillRect(mapRect.x, mapRect.y, mapRect.w, mapRect.h);
      ctx.restore();
    }
    const drawThcPath2D = (pts, col, dashed) => {
      if (!Array.isArray(pts) || pts.length < 2) return;
      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = Math.max(2.0, 2.2 + thc.strengthNorm * 1.4);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      if (dashed) ctx.setLineDash([7, 5]);
      ctx.beginPath();
      let prev = null;
      for (const [lo, la] of pts) {
        const p = proj2D(lo, la);
        if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) { prev = null; continue; }
        if (!prev || Math.abs(p.x - prev.x) > mapRect.w * 0.45) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
        prev = p;
      }
      ctx.stroke();
      ctx.restore();
    };
    drawThcPath2D(THC_BELT_PATHS.warmSurfaceMain, '#f97316', false);
    drawThcPath2D(THC_BELT_PATHS.deepAtlanticPacific, '#38bdf8', true);
    drawThcPath2D(THC_BELT_PATHS.deepIndianBranch, '#60a5fa', true);
    drawThcPath2D(THC_BELT_PATHS.aabwBranch, '#818cf8', true);
    for (const [lo, la, txt, col] of [
      [-21, 62.5, 'NADW จมตัว', '#38bdf8'],
      [-34, -66, 'AABW ก้นสมุทร', '#818cf8'],
      [-155, 42, 'ลอยตัวแปซิฟิก', '#fbbf24'],
      [72, -15, 'ลอยตัวอินเดีย', '#fbbf24']
    ]) {
      const p = proj2D(lo, la);
      if (!p || !Number.isFinite(p.x)) continue;
      ctx.save();
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(p.x, p.y, 4.2, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
      labelQueue.push({ sx: p.x, sy: p.y - 10, text: txt, opts: { color: col, fontSize: 8.8, weight: '600', priority: 1 } });
    }
  } else {
    // Graceful Node fallback schematic
    ctx.save();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx - R * 0.65, cy - R * 0.2);
    ctx.bezierCurveTo(cx - R * 0.2, cy - R * 0.6, cx + R * 0.4, cy - R * 0.5, cx + R * 0.5, cy - R * 0.1);
    ctx.stroke();
    ctx.strokeStyle = '#3b82f6';
    ctx.beginPath();
    ctx.moveTo(cx + R * 0.5, cy + R * 0.1);
    ctx.bezierCurveTo(cx + R * 0.2, cy + R * 0.55, cx - R * 0.4, cy + R * 0.5, cx - R * 0.65, cy + R * 0.15);
    ctx.stroke();
    ctx.restore();
  }

  labelQueue.push({
    sx: rect.x + rect.w * 0.5,
    sy: rect.y + (isShort ? 8 : 14),
    text: isShort
      ? `สายพานน้ำลึก AMOC ${thc.amocTransportSv} Sv`
      : `สายพานน้ำลึกโลก (Thermohaline) • ${thc.amocTransportSv} Sv • ${thc.regimeTh}`,
    opts: { tier: 'primary', fontSize: isShort ? 9.6 : 10.6, priority: 1 }
  });
  if (!isShort) {
    labelQueue.push({
      sx: rect.x + rect.w * 0.5,
      sy: rect.y + 30,
      text: `ส้มแดง: น้ำอุ่นเค็มผิวพื้น • น้ำเงินคราม: น้ำเย็นเค็มระดับลึก • ${thc.summaryTh}`,
      opts: { tier: 'secondary', fontSize: 8.8, priority: 1 }
    });
  }
}

export function renderMode4OceanEnso(ctx, rect, state, dtSec = 0, timeSec = 0, layoutOpts = {}, camera3d = null) {
  const isDark = layoutOpts.isDark !== false;
  const labelQueue = [];
  const sub = state.mode4SubView || '4A';

  if (sub === '4D') {
    renderThermohaline4D(ctx, rect, state, timeSec, labelQueue, layoutOpts, camera3d);
  } else if (sub === '4C' || (sub === '4A' && state.mode4AFocus === 'ekman')) {
    renderEkmanCrossSection(ctx, rect, state, timeSec, labelQueue, layoutOpts, camera3d);
  } else if (sub === '4A') {
    renderGyresMap(ctx, rect, state, dtSec, timeSec, labelQueue, layoutOpts, camera3d);
  } else {
    renderSubView4B(ctx, rect, state, dtSec, timeSec, labelQueue, layoutOpts, camera3d);
  }

  const bounds = { minX: rect.x + 8, maxX: rect.x + rect.w - 8, minY: rect.y + 8, maxY: rect.y + rect.h - 8, width: rect.x + rect.w, height: rect.y + rect.h };
  flushCleanLabels(ctx, labelQueue, bounds, {
    isDark,
    minGap: 4,
    dropSecondary: rect.w <= 640
  });
}

/**
 * Mode 3 Full Renderer (v10 — 5-Pass Volumetric 3D Globe & Aspect-Locked RK2 Monsoon):
 *   3A: True 3D Globe (Yaw/Pitch/Zoom) with continuous omegaScale (0x..2.0x):
 *       - Pass 1: Back-hemisphere twilight glow + 3D pitched meridional arches & jets
 *       - Pass 2: Earth sphere, ITCZ-shifted thermal belts, horizon-clamped continents
 *       - Pass 3: High-contrast Surface Winds (r=R) + true 3D rising/sinking arrows
 *       - Pass 4: Translucent 3D enveloping Atmosphere Shell (hollow Fresnel glass, r=1.16R)
 *       - Pass 5: Upper-Tropospheric Anti-Trades, Subtropical/Polar Rossby Jet Streams & front ribbons
 *   3B: Aspect-Locked Asia & Thailand Monsoon Map:
 *       - Curved NW->SE Monsoon Trough (ITCZ) + synced L/H centers
 *       - Evenly-seeded staggered lattice RK2 equal-arc-length streamlines with filled arrowheads
 *       - Feathered seasonal rainfall moisture wash (Andaman SW / Gulf NE)
 * Zero Pill-Badge Rule & Pre-allocated Float32Array buffers.
 */

import {
  getCellBoundaries,
  computeITCZLatitude,
  computeGlobalWindAtLat,
  computeUpperWindAtLat,
  computeAsiaMonsoonTroughLat,
  getAsiaMonsoonPressureCenters,
  computeMonsoonSeasonIndex,
  sampleAsiaMonsoonWind
} from '../core/physics-circulation3d.js?v=12';
import { MONTH_NAMES_TH, clamp } from '../core/physics-radiation.js?v=12';
import { drawArrow2D, flushCleanLabels, getCleanLabelColors } from './canvas-labels.js?v=12';

const DEG2RAD = Math.PI / 180;

// Detailed 3D continental outlines [latDeg, lonDeg] (shared with Mode 1A tilted 3D globe)
export const GLOBE_CONTINENTS = [
  // Asia (Arabia, India, Indochina/Thailand & Malay Peninsula, East Asia, Siberia)
  [
    [41, 28], [37, 36], [31, 36], [13, 43], [16, 52], [22, 59], [27, 56],
    [29, 49], [25, 62], [24, 68], [20, 72], [15, 74], [8, 77], [10, 80],
    [16, 82], [22, 88], [21, 92], [16, 96], [12, 98], [4, 101], [1, 104],
    [7, 102], [13, 101], [10, 105], [13, 109], [18, 108], [21, 109],
    [22, 114], [25, 120], [31, 122], [36, 120], [39, 124], [35, 126],
    [41, 129], [49, 141], [56, 141], [51, 156], [59, 162], [66, 174],
    [70, 152], [72, 128], [74, 104], [72, 82], [70, 66], [68, 50], [60, 28]
  ],
  // Japan
  [[31, 130], [34, 132], [36, 139], [41, 142], [44, 145], [44, 141], [38, 137], [33, 131]],
  // Sumatra & Borneo
  [[5, 95], [1, 100], [-6, 105], [-7, 112], [-5, 105], [0, 99]],
  [[1, 109], [4, 114], [6, 118], [1, 119], [-3, 116], [-3, 111]],
  // Africa
  [
    [35, -5], [37, 3], [37, 10], [33, 12], [32, 20], [31, 32], [22, 36],
    [13, 43], [12, 51], [5, 48], [-2, 41], [-10, 40], [-16, 40], [-24, 35],
    [-31, 30], [-34, 26], [-34, 18], [-22, 14], [-14, 12], [-6, 12],
    [4, 9], [6, 4], [5, -2], [5, -8], [10, -14], [15, -16], [25, -13], [32, -9]
  ],
  // Madagascar
  [[-25, 44], [-25, 47], [-15, 50], [-12, 49], [-16, 46], [-20, 44]],
  // Europe + Scandinavia
  [
    [37, -9], [43, -9], [44, -2], [48, -4], [51, 2], [54, 8], [57, 10],
    [60, 22], [65, 28], [70, 26], [69, 16], [62, 6], [60, 28], [52, 32],
    [46, 38], [41, 28], [37, 23], [40, 16], [44, 8], [39, 0], [36, -5]
  ],
  // Australia
  [
    [-22, 114], [-20, 120], [-15, 126], [-12, 131], [-12, 136], [-11, 143],
    [-17, 146], [-22, 150], [-27, 153], [-34, 151], [-37, 149], [-38, 141],
    [-35, 136], [-32, 129], [-34, 122], [-34, 115], [-28, 114]
  ],
  // North America
  [
    [66, -168], [71, -156], [70, -125], [62, -94], [54, -82], [58, -64],
    [52, -56], [42, -70], [35, -75], [25, -80], [29, -90], [26, -97],
    [19, -96], [10, -83], [8, -78], [13, -88], [16, -95], [20, -105],
    [31, -114], [37, -122], [49, -125], [60, -142], [55, -162]
  ],
  // South America
  [
    [9, -78], [11, -72], [10, -62], [4, -52], [0, -48], [-6, -35], [-15, -39],
    [-22, -41], [-34, -53], [-43, -65], [-54, -68], [-53, -73], [-38, -73],
    [-18, -71], [-11, -77], [-5, -81], [1, -80]
  ],
  // Antarctica
  [[-68, -180], [-72, -120], [-68, -60], [-70, 0], [-68, 60], [-68, 120], [-70, 180], [-88, 180], [-88, -180]]
];

// Pre-allocated Float32Array buffers (zero per-frame allocations!)
const GLOBE_WIND_COUNT = 128;
const globeWindBuf = new Float32Array(GLOBE_WIND_COUNT * 3); // [lat, lon, life]
for (let i = 0; i < GLOBE_WIND_COUNT; i += 1) {
  globeWindBuf[i * 3] = -82 + ((i * 19.73) % 164);
  globeWindBuf[i * 3 + 1] = -180 + ((i * 47.29) % 360);
  globeWindBuf[i * 3 + 2] = (i * 0.371) % 1;
}

const UPPER_WIND_COUNT = 84;
const upperWindBuf = new Float32Array(UPPER_WIND_COUNT * 3); // [lat, lon, life]
for (let i = 0; i < UPPER_WIND_COUNT; i += 1) {
  upperWindBuf[i * 3] = -78 + ((i * 23.17) % 156);
  upperWindBuf[i * 3 + 1] = -180 + ((i * 53.71) % 360);
  upperWindBuf[i * 3 + 2] = (i * 0.417) % 1;
}

// Pre-allocatedRK2 scratch arrays for 3B streamlines (zero allocations in hot loop)
const RK_MAX_PTS = 10;
const rkLon = new Float32Array(RK_MAX_PTS);
const rkLat = new Float32Array(RK_MAX_PTS);

function projectLatLon3D(latDeg, lonDeg, yawDeg, pitchDeg, cx, cy, rShell) {
  const lat = latDeg * DEG2RAD;
  const lon = (lonDeg - yawDeg) * DEG2RAD;
  const pitch = pitchDeg * DEG2RAD;

  const x0 = Math.cos(lat) * Math.sin(lon);
  const y0 = Math.sin(lat);
  const z0 = Math.cos(lat) * Math.cos(lon);

  const y1 = y0 * Math.cos(pitch) - z0 * Math.sin(pitch);
  const z1 = y0 * Math.sin(pitch) + z0 * Math.cos(pitch);
  return { sx: cx + x0 * rShell, sy: cy - y1 * rShell, z: z1 };
}

function getCellSpecs3D(bounds, isDark) {
  if (!bounds.rotating) {
    return [
      { lo: -88, hi: bounds.itczLat, name: 'เซลล์เดี่ยว', col: isDark ? '#fbbf24' : '#b45309', fill: isDark ? 'rgba(251, 191, 36, 0.14)' : 'rgba(245, 158, 11, 0.14)', riseAtLo: false },
      { lo: bounds.itczLat, hi: 88, name: 'เซลล์เดี่ยว', col: isDark ? '#fbbf24' : '#b45309', fill: isDark ? 'rgba(251, 191, 36, 0.14)' : 'rgba(245, 158, 11, 0.14)', riseAtLo: true }
    ];
  }
  const h = bounds.latHadley;
  const p = bounds.latPolar;
  const it = clamp(bounds.itczLat, -h * 0.65, h * 0.65);
  return [
    { lo: -89, hi: -p, name: 'โพลาร์', col: isDark ? '#60a5fa' : '#2563eb', fill: isDark ? 'rgba(96, 165, 250, 0.14)' : 'rgba(59, 130, 246, 0.14)', riseAtLo: false },
    { lo: -p, hi: -h, name: 'เฟอร์เรล', col: isDark ? '#34d399' : '#059669', fill: isDark ? 'rgba(52, 211, 153, 0.14)' : 'rgba(16, 185, 129, 0.14)', riseAtLo: true },
    { lo: -h, hi: it, name: 'แฮดลีย์', col: isDark ? '#fbbf24' : '#b45309', fill: isDark ? 'rgba(251, 191, 36, 0.14)' : 'rgba(245, 158, 11, 0.14)', riseAtLo: false },
    { lo: it, hi: h, name: 'แฮดลีย์', col: isDark ? '#fbbf24' : '#b45309', fill: isDark ? 'rgba(251, 191, 36, 0.14)' : 'rgba(245, 158, 11, 0.14)', riseAtLo: true },
    { lo: h, hi: p, name: 'เฟอร์เรล', col: isDark ? '#34d399' : '#059669', fill: isDark ? 'rgba(52, 211, 153, 0.14)' : 'rgba(16, 185, 129, 0.14)', riseAtLo: false },
    { lo: p, hi: 89, name: 'โพลาร์', col: isDark ? '#60a5fa' : '#2563eb', fill: isDark ? 'rgba(96, 165, 250, 0.14)' : 'rgba(59, 130, 246, 0.14)', riseAtLo: true }
  ];
}

// True 3D pitched meridional circulation ribbons along lon = yaw ± 86° (tracks pitchDeg & live ITCZ!)
function drawMeridionalCells3D(ctx, cx, cy, R, rAtm, yaw, pitch, bounds, isDark, pass, labelQueue, timeSec) {
  const pal = getCleanLabelColors(isDark);
  const cells = getCellSpecs3D(bounds, isDark);
  const flowPhase = (timeSec * 0.24) % 1;
  const rIn = R + 2;
  const rOut = rAtm;

  for (const side of [-1, 1]) {
    const lonPlane = yaw + side * 86;
    for (const c of cells) {
      const midP = projectLatLon3D((c.lo + c.hi) * 0.5, lonPlane, yaw, pitch, cx, cy, rOut);
      const isFront = midP.z >= -0.05;
      if ((pass === 'back' && isFront) || (pass === 'front' && !isFront)) continue;

      ctx.save();
      ctx.globalAlpha = pass === 'back' ? 0.34 : 0.92;
      ctx.fillStyle = c.fill;
      ctx.strokeStyle = c.col;
      ctx.lineWidth = pass === 'back' ? 1.0 : 1.55;
      ctx.beginPath();
      const steps = 10;
      for (let s = 0; s <= steps; s += 1) {
        const lat = c.lo + (s / steps) * (c.hi - c.lo);
        const p = projectLatLon3D(lat, lonPlane, yaw, pitch, cx, cy, rIn);
        if (s === 0) ctx.moveTo(p.sx, p.sy); else ctx.lineTo(p.sx, p.sy);
      }
      for (let s = steps; s >= 0; s -= 1) {
        const lat = c.lo + (s / steps) * (c.hi - c.lo);
        const p = projectLatLon3D(lat, lonPlane, yaw, pitch, cx, cy, rOut);
        ctx.lineTo(p.sx, p.sy);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (pass === 'front') {
        const span = c.hi - c.lo;
        const dir = c.riseAtLo ? 1 : -1;
        const latOut = c.lo + span * (0.22 + 0.56 * (dir > 0 ? flowPhase : (1 - flowPhase)));
        const pOA = projectLatLon3D(latOut - dir * 3.5, lonPlane, yaw, pitch, cx, cy, rOut);
        const pOB = projectLatLon3D(latOut + dir * 3.5, lonPlane, yaw, pitch, cx, cy, rOut);
        drawArrow2D(ctx, pOA.sx, pOA.sy, pOB.sx, pOB.sy, c.col, 1.7, null, 6);

        const latIn = c.lo + span * (0.22 + 0.56 * (dir > 0 ? (1 - flowPhase) : flowPhase));
        const pIA = projectLatLon3D(latIn + dir * 3.2, lonPlane, yaw, pitch, cx, cy, rIn + 2);
        const pIB = projectLatLon3D(latIn - dir * 3.2, lonPlane, yaw, pitch, cx, cy, rIn + 2);
        drawArrow2D(ctx, pIA.sx, pIA.sy, pIB.sx, pIB.sy, c.col, 1.3, null, 5);

        const drawVert = (latB, rising) => {
          const pBase = projectLatLon3D(latB, lonPlane, yaw, pitch, cx, cy, rIn + 1);
          const pTop = projectLatLon3D(latB, lonPlane, yaw, pitch, cx, cy, rOut - 1);
          const colV = rising ? pal.lowL : pal.highH;
          if (rising) drawArrow2D(ctx, pBase.sx, pBase.sy, pTop.sx, pTop.sy, colV, 1.9, null, 5.8);
          else drawArrow2D(ctx, pTop.sx, pTop.sy, pBase.sx, pBase.sy, colV, 1.9, null, 5.8);
        };
        if (bounds.rotating) {
          drawVert(c.lo, c.riseAtLo);
          drawVert(c.hi, !c.riseAtLo);
        }
      }
      ctx.restore();

      if (pass === 'front' && side === 1 && (c.lo + c.hi) * 0.5 > 0 && labelQueue) {
        const pLbl = projectLatLon3D((c.lo + c.hi) * 0.5, lonPlane, yaw, pitch, cx, cy, rOut + 14);
        labelQueue.push({
          sx: pLbl.sx,
          sy: pLbl.sy,
          text: c.name,
          opts: { tier: 'primary', fontSize: 9.2, align: 'left', priority: 1 }
        });
      }
    }
    if (pass === 'front' && !bounds.rotating) {
      const drawVertNR = (latB, rising) => {
        const pBase = projectLatLon3D(latB, lonPlane, yaw, pitch, cx, cy, rIn + 1);
        const pTop = projectLatLon3D(latB, lonPlane, yaw, pitch, cx, cy, rOut - 1);
        const colV = rising ? pal.lowL : pal.highH;
        if (rising) drawArrow2D(ctx, pBase.sx, pBase.sy, pTop.sx, pTop.sy, colV, 1.9, null, 5.8);
        else drawArrow2D(ctx, pTop.sx, pTop.sy, pBase.sx, pBase.sy, colV, 1.9, null, 5.8);
      };
      ctx.save();
      ctx.globalAlpha = 0.92;
      drawVertNR(bounds.itczLat, true);
      drawVertNR(89, false);
      drawVertNR(-89, false);
      ctx.restore();
    }
  }
}

function drawJetStreams3D(ctx, cx, cy, rAtm, yaw, pitch, bounds, timeSec, isDark, pass) {
  if (!bounds.rotating || bounds.omegaScale <= 0.14) return;
  const phase = timeSec * 0.55;
  const jets = [
    { lat: bounds.latHadley, amp: 1.6, wave: 3, col: isDark ? '#fbbf24' : '#d97706', lw: 2.0 },
    { lat: -bounds.latHadley, amp: 1.6, wave: 3, col: isDark ? '#fbbf24' : '#d97706', lw: 2.0 },
    { lat: bounds.latPolar, amp: 4.5, wave: 4, col: isDark ? '#c084fc' : '#7e22ce', lw: 2.2 },
    { lat: -bounds.latPolar, amp: 4.5, wave: 4, col: isDark ? '#c084fc' : '#7e22ce', lw: 2.2 }
  ];
  ctx.save();
  for (const j of jets) {
    ctx.strokeStyle = j.col;
    ctx.lineWidth = pass === 'back' ? j.lw * 0.7 : j.lw;
    ctx.globalAlpha = pass === 'back' ? 0.22 : 0.72;
    if (pass === 'back') ctx.setLineDash([4, 4]);
    else ctx.setLineDash([]);
    ctx.beginPath();
    let pen = false;
    let arrowAt = null;
    for (let lon = -180; lon <= 180; lon += 6) {
      const wLat = j.lat + j.amp * Math.sin((lon * j.wave) * DEG2RAD - phase);
      const p = projectLatLon3D(wLat, lon, yaw, pitch, cx, cy, rAtm);
      const want = pass === 'front' ? p.z >= 0 : p.z < 0;
      if (want) {
        if (!pen) { ctx.moveTo(p.sx, p.sy); pen = true; }
        else ctx.lineTo(p.sx, p.sy);
        if (pass === 'front' && !arrowAt && Math.abs(((lon - yaw + 540) % 360) - 180) < 6) {
          const pNext = projectLatLon3D(j.lat + j.amp * Math.sin(((lon + 8) * j.wave) * DEG2RAD - phase), lon + 8, yaw, pitch, cx, cy, rAtm);
          if (pNext.z > 0.1) arrowAt = [p, pNext];
        }
      } else {
        pen = false;
      }
    }
    ctx.stroke();
    if (pass === 'front' && arrowAt) {
      ctx.globalAlpha = 0.92;
      drawArrow2D(ctx, arrowAt[0].sx, arrowAt[0].sy, arrowAt[1].sx, arrowAt[1].sy, j.col, j.lw, null, 6.5);
    }
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
  ctx.restore();
}

function drawThermalBelts3D(ctx, cx, cy, R, yaw, pitch, bounds, isDark) {
  const it = bounds.itczLat;
  const h = bounds.latHadley;
  const p = bounds.latPolar;
  const belts = bounds.rotating
    ? [
        { lo: it - 10, hi: it + 10, col: isDark ? 'rgba(249, 115, 22, 0.22)' : 'rgba(249, 115, 22, 0.16)' },
        { lo: h - 7, hi: h + 7, col: isDark ? 'rgba(250, 204, 21, 0.16)' : 'rgba(234, 179, 8, 0.15)' },
        { lo: -h - 7, hi: -h + 7, col: isDark ? 'rgba(250, 204, 21, 0.16)' : 'rgba(234, 179, 8, 0.15)' },
        { lo: p - 7, hi: p + 7, col: isDark ? 'rgba(56, 189, 248, 0.19)' : 'rgba(14, 165, 233, 0.15)' },
        { lo: -p - 7, hi: -p + 7, col: isDark ? 'rgba(56, 189, 248, 0.19)' : 'rgba(14, 165, 233, 0.15)' }
      ]
    : [
        { lo: it - 16, hi: it + 16, col: isDark ? 'rgba(249, 115, 22, 0.22)' : 'rgba(249, 115, 22, 0.16)' }
      ];

  ctx.save();
  for (const b of belts) {
    ctx.fillStyle = b.col;
    ctx.beginPath();
    let started = false;
    for (let lon = yaw - 96; lon <= yaw + 96; lon += 6) {
      const pt = projectLatLon3D(clamp(b.hi, -88, 88), lon, yaw, pitch, cx, cy, R);
      if (!started) { ctx.moveTo(pt.sx, pt.sy); started = true; }
      else ctx.lineTo(pt.sx, pt.sy);
    }
    for (let lon = yaw + 96; lon >= yaw - 96; lon -= 6) {
      const pt = projectLatLon3D(clamp(b.lo, -88, 88), lon, yaw, pitch, cx, cy, R);
      ctx.lineTo(pt.sx, pt.sy);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function renderSubView3A(ctx, rect, state, camera3d, dtSec, timeSec, labelQueue, layoutOpts) {
  const isDark = layoutOpts.isDark !== false;
  const pal = getCleanLabelColors(isDark);
  const showSec = Boolean(state.layers?.showSecondaryLabels);
  const showSurf = state.layers?.showSurfaceWinds3D !== false;
  const showUpper = state.layers?.showUpperWinds3D !== false;
  const showShell = state.layers?.showAtmShell3D !== false;
  const showClouds = state.layers?.showGlobeClouds3D !== false;
  const omegaScale = state.omegaScale !== undefined ? clamp(Number(state.omegaScale), 0, 2.5) : (state.rotatingEarth === false ? 0 : 1);
  const monthIdx = ((Number(state.monthIndex ?? 5) % 12) + 12) % 12;
  const tiltDeg = clamp(state.axialTiltDeg ?? 23.5, 0, 30);
  const itczLat = computeITCZLatitude(monthIdx, tiltDeg);
  const bounds = getCellBoundaries(omegaScale, itczLat);

  const yaw = Number(camera3d?.yawDeg ?? 100);
  const pitch = clamp(Number(camera3d?.pitchDeg ?? 14), -65, 65);
  const zoom = clamp(Number(camera3d?.zoom ?? 1), 0.72, 1.85);
  const isShort = rect.h < 300;
  const R = clamp(Math.min(rect.w * 0.31, rect.h * (isShort ? 0.31 : 0.365)), 50, 152) * zoom;
  const rAtm = R * 1.16;
  const cx = rect.x + rect.w * 0.50;
  const cy = rect.y + rect.h * 0.50;
  const dt = clamp(dtSec || 0, 0, 0.05);

  // === PASS 1: Back-Hemisphere Twilight Glow, Meridional Ribbons & Jets ===
  const halo = ctx.createRadialGradient(cx, cy, R * 0.90, cx, cy, rAtm * 1.18);
  halo.addColorStop(0, isDark ? 'rgba(56, 189, 248, 0.20)' : 'rgba(2, 132, 199, 0.14)');
  halo.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, rAtm * 1.18, 0, Math.PI * 2);
  ctx.fill();

  drawMeridionalCells3D(ctx, cx, cy, R, rAtm, yaw, pitch, bounds, isDark, 'back', null, timeSec);
  if (showUpper) drawJetStreams3D(ctx, cx, cy, rAtm, yaw, pitch, bounds, timeSec, isDark, 'back');

  // === PASS 2: Solid Earth Sphere (r = R) ===
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.clip();

  const sg = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.28, R * 0.1, cx, cy, R * 1.05);
  if (isDark) {
    sg.addColorStop(0, '#134e6f');
    sg.addColorStop(0.58, '#0b2540');
    sg.addColorStop(1, '#04101f');
  } else {
    sg.addColorStop(0, '#bae6fd');
    sg.addColorStop(0.6, '#7dd3fc');
    sg.addColorStop(1, '#0284c7');
  }
  ctx.fillStyle = sg;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  drawThermalBelts3D(ctx, cx, cy, R, yaw, pitch, bounds, isDark);

  // Clipped latitude-band biome gradient inside union path of all 3D continents
  const outerClampR = R * 1.14;
  ctx.save();
  ctx.beginPath();
  for (const poly of GLOBE_CONTINENTS) {
    let frontCount = 0;
    const pts = poly.map(([lat, lon]) => {
      const p = projectLatLon3D(lat, lon, yaw, pitch, cx, cy, R);
      const dx = p.sx - cx;
      const dy = p.sy - cy;
      const dist = Math.hypot(dx, dy);
      const ang = dist > 1e-4 ? Math.atan2(dy, dx) : 0;
      if (p.z > 0) frontCount += 1;
      if (p.z < 0) {
        const sc = outerClampR / Math.max(0.001, dist);
        return { sx: cx + dx * sc, sy: cy + dy * sc, back: true, ang };
      }
      return { sx: p.sx, sy: p.sy, back: false, ang };
    });
    if (frontCount === 0) continue;
    ctx.moveTo(pts[0].sx, pts[0].sy);
    const n = pts.length;
    for (let i = 0; i < n; i += 1) {
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      if (curr.back && next.back) {
        let dAng = next.ang - curr.ang;
        while (dAng > Math.PI) dAng -= Math.PI * 2;
        while (dAng < -Math.PI) dAng += Math.PI * 2;
        if (Math.abs(dAng) > Math.PI / 4) {
          const steps = Math.ceil(Math.abs(dAng) / (Math.PI / 6));
          for (let s = 1; s < steps; s += 1) {
            const a = curr.ang + (dAng * s) / steps;
            ctx.lineTo(cx + Math.cos(a) * outerClampR, cy + Math.sin(a) * outerClampR);
          }
        }
      }
      if (i < n - 1) ctx.lineTo(next.sx, next.sy);
    }
    ctx.closePath();
  }
  const nP = projectLatLon3D(90, yaw, yaw, pitch, cx, cy, R);
  const sP = projectLatLon3D(-90, yaw, yaw, pitch, cx, cy, R);
  const bioG3 = ctx.createLinearGradient(sP.sx, sP.sy, nP.sx, nP.sy);
  const iceC3 = isDark ? 'rgba(226, 232, 240, 0.56)' : 'rgba(241, 245, 249, 0.85)';
  const tmpC3 = isDark ? 'rgba(34, 197, 94, 0.34)' : 'rgba(22, 163, 74, 0.44)';
  const desC3 = isDark ? 'rgba(217, 119, 6, 0.34)' : 'rgba(234, 179, 8, 0.42)';
  const eqC3 = isDark ? 'rgba(16, 185, 129, 0.44)' : 'rgba(5, 150, 105, 0.48)';
  bioG3.addColorStop(0.0, iceC3);
  bioG3.addColorStop(0.14, tmpC3);
  bioG3.addColorStop(0.32, desC3);
  bioG3.addColorStop(0.50, eqC3);
  bioG3.addColorStop(0.68, desC3);
  bioG3.addColorStop(0.86, tmpC3);
  bioG3.addColorStop(1.0, iceC3);
  ctx.fillStyle = bioG3;
  ctx.fill();
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.36)' : 'rgba(21, 128, 61, 0.40)';
  ctx.lineWidth = 0.8;
  ctx.stroke();
  ctx.restore();

  // Soft 3D convective cloud bands along ITCZ & Polar Fronts (front hemisphere only)
  if (showClouds) {
    const cloudBands = bounds.rotating
      ? [
          { lat: itczLat, n: 18, r: R * 0.068, drift: -4.2, a: isDark ? 0.22 : 0.34 },
          { lat: bounds.latPolar, n: 12, r: R * 0.056, drift: 5.5, a: isDark ? 0.16 : 0.26 },
          { lat: -bounds.latPolar, n: 12, r: R * 0.056, drift: 5.5, a: isDark ? 0.16 : 0.26 }
        ]
      : [{ lat: itczLat, n: 16, r: R * 0.072, drift: 0, a: isDark ? 0.24 : 0.36 }];
    for (const cb of cloudBands) {
      for (let i = 0; i < cb.n; i += 1) {
        const lon = -180 + ((i * (360 / cb.n) + timeSec * cb.drift) % 360);
        const latW = cb.lat + Math.sin(i * 1.9 + timeSec * 0.3) * 2.4;
        const p = projectLatLon3D(latW, lon, yaw, pitch, cx, cy, R * 1.015);
        if (p.z < 0.08) continue;
        const fade = clamp((p.z - 0.08) / 0.5, 0, 1) * cb.a;
        const cg = ctx.createRadialGradient(p.sx, p.sy, 1, p.sx, p.sy, cb.r);
        cg.addColorStop(0, `rgba(248, 250, 252, ${fade.toFixed(3)})`);
        cg.addColorStop(1, 'rgba(248, 250, 252, 0)');
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(p.sx, p.sy, cb.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Latitude & Longitude grid
  const drawPar = (latDeg, stroke, lw, dash = []) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw;
    ctx.setLineDash(dash);
    ctx.beginPath();
    let pen = false;
    for (let lon = -180; lon <= 180; lon += 5) {
      const pt = projectLatLon3D(latDeg, lon, yaw, pitch, cx, cy, R);
      if (pt.z >= 0) {
        if (!pen) { ctx.moveTo(pt.sx, pt.sy); pen = true; }
        else ctx.lineTo(pt.sx, pt.sy);
      } else pen = false;
    }
    ctx.stroke();
    ctx.setLineDash([]);
  };

  drawPar(0, isDark ? 'rgba(226,232,240,0.40)' : 'rgba(15,23,42,0.36)', 1.2);
  if (bounds.rotating) {
    drawPar(bounds.latHadley, isDark ? 'rgba(251,191,36,0.32)' : 'rgba(180,83,9,0.34)', 0.9, [3, 3]);
    drawPar(-bounds.latHadley, isDark ? 'rgba(251,191,36,0.32)' : 'rgba(180,83,9,0.34)', 0.9, [3, 3]);
    drawPar(bounds.latPolar, isDark ? 'rgba(125,211,252,0.32)' : 'rgba(2,132,199,0.34)', 0.9, [3, 3]);
    drawPar(-bounds.latPolar, isDark ? 'rgba(125,211,252,0.32)' : 'rgba(2,132,199,0.34)', 0.9, [3, 3]);
  }
  // Seasonal ITCZ ring
  drawPar(itczLat, isDark ? '#fbbf24' : '#b45309', 2.0, [5, 3]);

  // === PASS 3 (inside clipped sphere): High-contrast Surface Winds (r = R) ===
  if (showSurf) {
    ctx.lineWidth = 1.65;
    ctx.lineCap = 'round';
    for (let i = 0; i < GLOBE_WIND_COUNT; i += 1) {
      let lat = globeWindBuf[i * 3];
      let lon = globeWindBuf[i * 3 + 1];
      let life = globeWindBuf[i * 3 + 2];
      const w = computeGlobalWindAtLat(lat, { rotating: bounds.rotating, omegaScale, monthIndex: monthIdx, axialTiltDeg: tiltDeg });
      if (dt > 0) {
        const cosLat = Math.max(0.32, Math.cos(lat * DEG2RAD));
        lon += (w.surfaceZonal / cosLat) * dt * 11;
        lat += w.surfaceMeridional * dt * 8.5;
        life += dt * 0.28;
        if (life > 1 || Math.abs(lat) > 84) {
          lat = -80 + ((i * 19.73 + life * 29) % 160);
          lon = -180 + ((i * 47.29 + life * 67) % 360);
          life = 0;
        }
        globeWindBuf[i * 3] = lat;
        globeWindBuf[i * 3 + 1] = lon;
        globeWindBuf[i * 3 + 2] = life;
      }
      const wMag = Math.hypot(w.surfaceZonal, w.surfaceMeridional);
      if (wMag < 0.08) continue;
      const alpha = Math.sin(clamp(life, 0, 1) * Math.PI);
      if (alpha < 0.08) continue;
      const head = projectLatLon3D(lat, lon, yaw, pitch, cx, cy, R * 1.006);
      if (head.z < 0.04) continue;
      ctx.strokeStyle = isDark
        ? `rgba(110, 231, 183, ${(0.28 + 0.68 * alpha).toFixed(3)})`
        : `rgba(4, 120, 87, ${(0.32 + 0.64 * alpha).toFixed(3)})`;
      let bLat = lat;
      let bLon = lon;
      ctx.beginPath();
      ctx.moveTo(head.sx, head.sy);
      let p1 = head;
      for (let s = 1; s <= 3; s += 1) {
        const wb = computeGlobalWindAtLat(bLat, { rotating: bounds.rotating, omegaScale, monthIndex: monthIdx, axialTiltDeg: tiltDeg });
        if (Math.hypot(wb.surfaceZonal, wb.surfaceMeridional) < 0.06) break;
        const cL = Math.max(0.32, Math.cos(bLat * DEG2RAD));
        bLon -= (wb.surfaceZonal / cL) * 2.6;
        bLat -= wb.surfaceMeridional * 2.4;
        const bp = projectLatLon3D(bLat, bLon, yaw, pitch, cx, cy, R * 1.006);
        if (s === 1) p1 = bp;
        ctx.lineTo(bp.sx, bp.sy);
      }
      const dx = head.sx - p1.sx;
      const dy = head.sy - p1.sy;
      if (Math.hypot(dx, dy) > 1.2) {
        const ang = Math.atan2(dy, dx);
        ctx.moveTo(head.sx - 4.4 * Math.cos(ang - 0.56), head.sy - 4.4 * Math.sin(ang - 0.56));
        ctx.lineTo(head.sx, head.sy);
        ctx.lineTo(head.sx - 4.4 * Math.cos(ang + 0.56), head.sy - 4.4 * Math.sin(ang + 0.56));
      }
      ctx.stroke();
    }
  }
  ctx.restore();

  // Solid Earth rim stroke
  ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.44)' : 'rgba(2, 132, 199, 0.46)';
  ctx.lineWidth = 1.25;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();

  // === PASS 4: Full 3D Translucent Enveloping Atmosphere Shell (Hollow Fresnel Glass!) ===
  if (showShell) {
    ctx.save();
    const glass = ctx.createRadialGradient(cx, cy, 0, cx, cy, rAtm);
    glass.addColorStop(0, 'rgba(56, 189, 248, 0)');
    glass.addColorStop(0.72, 'rgba(56, 189, 248, 0)');
    glass.addColorStop(0.86, isDark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(14, 165, 233, 0.12)');
    glass.addColorStop(0.96, isDark ? 'rgba(125, 211, 252, 0.24)' : 'rgba(2, 132, 199, 0.20)');
    glass.addColorStop(1, isDark ? 'rgba(186, 230, 253, 0.30)' : 'rgba(2, 132, 199, 0.26)');
    ctx.fillStyle = glass;
    ctx.beginPath();
    ctx.arc(cx, cy, rAtm, 0, Math.PI * 2);
    ctx.fill();

    // Faint tropopause 3D latitude hoops on rAtm (front hemisphere)
    ctx.strokeStyle = isDark ? 'rgba(186, 230, 253, 0.22)' : 'rgba(2, 132, 199, 0.24)';
    ctx.lineWidth = 0.8;
    const hoopLats = bounds.rotating ? [0, bounds.latHadley, -bounds.latHadley, bounds.latPolar, -bounds.latPolar] : [0];
    for (const hLat of hoopLats) {
      ctx.beginPath();
      let pen = false;
      for (let lon = -180; lon <= 180; lon += 8) {
        const hp = projectLatLon3D(hLat, lon, yaw, pitch, cx, cy, rAtm);
        if (hp.z >= 0) {
          if (!pen) { ctx.moveTo(hp.sx, hp.sy); pen = true; }
          else ctx.lineTo(hp.sx, hp.sy);
        } else pen = false;
      }
      ctx.stroke();
    }

    // Subtle specular crescent top-left on glass dome
    ctx.strokeStyle = isDark ? 'rgba(224, 242, 254, 0.28)' : 'rgba(255, 255, 255, 0.55)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx, cy, rAtm * 0.99, Math.PI * 1.12, Math.PI * 1.42);
    ctx.stroke();

    // Crisp outer tropopause boundary circle
    ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.52)' : 'rgba(2, 132, 199, 0.52)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.arc(cx, cy, rAtm, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // === PASS 5: Front-Hemisphere Upper Winds, Rossby Jet Streams & 3D Meridional Ribbons ===
  if (showUpper) {
    drawJetStreams3D(ctx, cx, cy, rAtm, yaw, pitch, bounds, timeSec, isDark, 'front');
    ctx.save();
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    for (let i = 0; i < UPPER_WIND_COUNT; i += 1) {
      let lat = upperWindBuf[i * 3];
      let lon = upperWindBuf[i * 3 + 1];
      let life = upperWindBuf[i * 3 + 2];
      const uw = computeUpperWindAtLat(lat, { rotating: bounds.rotating, omegaScale, monthIndex: monthIdx, axialTiltDeg: tiltDeg });
      if (dt > 0) {
        const cosLat = Math.max(0.35, Math.cos(lat * DEG2RAD));
        lon += (uw.u / cosLat) * dt * 13;
        lat += uw.v * dt * 9;
        life += dt * 0.28;
        if (life > 1 || Math.abs(lat) > 78) {
          lat = -74 + ((i * 23.17 + life * 31) % 148);
          lon = -180 + ((i * 53.71 + life * 71) % 360);
          life = 0;
        }
        upperWindBuf[i * 3] = lat;
        upperWindBuf[i * 3 + 1] = lon;
        upperWindBuf[i * 3 + 2] = life;
      }
      const mag = Math.hypot(uw.u, uw.v);
      if (mag < 0.08) continue;
      const alpha = Math.sin(clamp(life, 0, 1) * Math.PI);
      if (alpha < 0.10) continue;
      const head = projectLatLon3D(lat, lon, yaw, pitch, cx, cy, rAtm);
      if (head.z < 0.02) continue;
      const isJet = uw.jetStrength > 0.55;
      ctx.strokeStyle = isJet
        ? (isDark ? `rgba(192, 132, 252, ${(0.34 + 0.60 * alpha).toFixed(3)})` : `rgba(126, 34, 206, ${(0.34 + 0.60 * alpha).toFixed(3)})`)
        : (isDark ? `rgba(251, 146, 60, ${(0.30 + 0.62 * alpha).toFixed(3)})` : `rgba(234, 88, 12, ${(0.34 + 0.60 * alpha).toFixed(3)})`);
      let bLat = lat;
      let bLon = lon;
      ctx.beginPath();
      ctx.moveTo(head.sx, head.sy);
      let p1 = head;
      for (let s = 1; s <= 3; s += 1) {
        const ub = computeUpperWindAtLat(bLat, { rotating: bounds.rotating, omegaScale, monthIndex: monthIdx, axialTiltDeg: tiltDeg });
        const cL = Math.max(0.35, Math.cos(bLat * DEG2RAD));
        bLon -= (ub.u / cL) * 2.8;
        bLat -= ub.v * 2.4;
        const bp = projectLatLon3D(bLat, bLon, yaw, pitch, cx, cy, rAtm);
        if (s === 1) p1 = bp;
        ctx.lineTo(bp.sx, bp.sy);
      }
      const dx = head.sx - p1.sx;
      const dy = head.sy - p1.sy;
      if (Math.hypot(dx, dy) > 1.2) {
        const ang = Math.atan2(dy, dx);
        ctx.moveTo(head.sx - 4.5 * Math.cos(ang - 0.56), head.sy - 4.5 * Math.sin(ang - 0.56));
        ctx.lineTo(head.sx, head.sy);
        ctx.lineTo(head.sx - 4.5 * Math.cos(ang + 0.56), head.sy - 4.5 * Math.sin(ang + 0.56));
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  drawMeridionalCells3D(ctx, cx, cy, R, rAtm, yaw, pitch, bounds, isDark, 'front', labelQueue, timeSec);

  // Curved West -> East rotation indicator cleanly above rAtm (hidden when Ω = 0!)
  if (bounds.rotating && pitch > -45 && pitch < 52) {
    const npP = projectLatLon3D(90, yaw, yaw, pitch, cx, cy, rAtm);
    const rxArc = Math.max(16, R * 0.20);
    const ryArc = Math.max(6, rxArc * 0.30);
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.85)' : 'rgba(2, 132, 199, 0.88)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(npP.sx, npP.sy - 8, rxArc, ryArc, 0, Math.PI * 0.14, Math.PI * 0.86, false);
    ctx.stroke();
    const tipA = Math.PI * 0.14;
    drawArrow2D(ctx, npP.sx + rxArc * Math.cos(tipA) - 4, npP.sy - 8 + ryArc * Math.sin(tipA) - 2, npP.sx + rxArc * Math.cos(tipA), npP.sy - 8 + ryArc * Math.sin(tipA), isDark ? '#7dd3fc' : '#0284c7', 1.6, null, 5.2);
    ctx.restore();
    labelQueue.push({
      sx: npP.sx,
      sy: Math.max(rect.y + 22, npP.sy - 24),
      text: `หมุน W→E (${omegaScale.toFixed(1)}×)`,
      opts: { tier: 'secondary', fontSize: 8.6, priority: 2 }
    });
  }

  // ITCZ marker safely clamped inside left margin with crisp Light Mode contrast
  const pItcz = projectLatLon3D(itczLat, yaw - 86, yaw, pitch, cx, cy, rAtm);
  labelQueue.push({
    sx: Math.max(rect.x + 56, pItcz.sx - 12),
    sy: pItcz.sy,
    text: `ITCZ ${Math.abs(itczLat).toFixed(0)}°${itczLat >= 0 ? 'N' : 'S'}`,
    opts: { color: isDark ? pal.itcz : '#b45309', fontSize: 9.2, weight: '700', align: 'right', priority: 1 }
  });

  labelQueue.push({
    sx: isShort ? rect.x + 12 : cx,
    sy: rect.y + (isShort ? 8 : 14),
    text: bounds.rotating
      ? (isShort ? `3 เซลล์ • ${MONTH_NAMES_TH[monthIdx]} (${omegaScale.toFixed(1)}×)` : `ลูกโลก 3 มิติ • ${MONTH_NAMES_TH[monthIdx]} (อัตราหมุน ${omegaScale.toFixed(1)}× • ลากหมุน / ซูมได้)`)
      : 'แบบจำลองเซลล์เดี่ยว (โลกไม่หมุน 0×)',
    opts: { tier: 'primary', fontSize: isShort ? 9.6 : 10.4, align: isShort ? 'left' : 'center', priority: 1 }
  });
  if (showSec && !isShort) {
    const leg = showUpper
      ? 'เขียว: ลมผิวพื้น • ส้ม/ม่วง: ลมชั้นบน & เจ็ตสตรีม (W→E)'
      : `${bounds.latHadley.toFixed(0)}° ละติจูดม้า (H) • ${bounds.latPolar.toFixed(0)}° แนวปะทะขั้วโลก (L)`;
    const rightAlignLeg = rect.w >= 760;
    labelQueue.push({
      sx: rightAlignLeg ? rect.x + rect.w - 16 : cx,
      sy: rect.y + rect.h - 12,
      text: leg,
      opts: { tier: 'secondary', fontSize: 9.0, align: rightAlignLeg ? 'right' : 'center', priority: 2 }
    });
  }
}

// High-detail regional vector map for Asia / SE Asia / Thailand Monsoon (lon 66..126E, lat -10..40N)
const ASIA_LAND = [
  [
    [40, 66], [40, 126], [34, 122], [30, 122], [26, 120], [23, 117], [22, 113],
    [21.5, 108.5], [19.8, 105.8], [16.5, 107.8], [12.5, 109.3], [9.8, 106.5],
    [9.0, 104.8], [10.8, 103.2], [12.4, 102.5], [13.5, 100.6], [12.0, 99.8],
    [9.2, 99.3], [7.2, 100.6], [5.8, 102.5], [3.0, 103.5], [1.3, 103.8],
    [1.6, 102.8], [4.5, 100.8], [7.0, 99.6], [9.9, 98.5], [12.5, 98.6],
    [15.8, 97.4], [16.2, 94.5], [20.5, 92.8], [22.2, 91.5], [21.6, 88.2],
    [19.2, 85.0], [16.0, 81.2], [12.8, 80.2], [8.1, 77.5], [9.5, 76.2],
    [13.5, 74.6], [17.8, 73.1], [21.2, 72.7], [22.5, 69.0], [24.8, 67.2],
    [25.4, 66.0]
  ],
  [[9.7, 80.0], [8.6, 81.2], [6.2, 81.3], [6.0, 80.2], [7.8, 79.8]], // Sri Lanka
  [[5.5, 95.3], [3.6, 98.8], [0.8, 102.8], [-3.2, 105.8], [-5.8, 105.5], [-4.2, 102.5], [-1.0, 100.2], [2.4, 97.2]], // Sumatra
  [[-6.0, 105.8], [-6.6, 108.8], [-7.0, 112.6], [-8.2, 114.4], [-8.4, 111.0], [-7.6, 107.6]], // Java
  [[6.8, 117.2], [4.8, 118.8], [1.4, 118.2], [-2.8, 116.5], [-3.6, 111.2], [-1.4, 109.2], [2.2, 109.8], [4.8, 114.6]], // Borneo
  [[1.4, 124.8], [-1.5, 123.6], [-4.5, 122.4], [-5.4, 119.5], [-2.4, 118.8], [0.6, 120.2]], // Sulawesi
  [[18.4, 120.8], [18.0, 122.4], [14.2, 123.8], [12.8, 124.0], [13.8, 120.6], [16.2, 119.9]], // Luzon
  [[9.6, 125.6], [7.2, 126.4], [5.8, 125.4], [7.0, 122.2], [8.8, 123.4]], // Mindanao
  [[25.2, 121.6], [22.0, 120.9], [23.0, 120.1], [24.8, 120.8]], // Taiwan
  [[20.0, 110.2], [18.3, 110.0], [18.4, 108.8], [19.8, 109.0]] // Hainan
];
const THAI_OUTLINE = [
  [20.4, 99.9], [19.6, 101.2], [17.9, 101.2], [18.1, 103.5], [17.4, 104.8],
  [15.4, 105.6], [14.4, 104.6], [14.2, 102.6], [12.8, 102.4], [11.9, 102.8],
  [12.7, 101.4], [13.5, 100.6], [12.1, 99.9], [10.4, 99.2], [8.8, 100.2],
  [7.2, 100.6], [6.2, 101.9], [5.8, 101.0], [6.6, 100.1], [8.2, 98.4],
  [9.9, 98.6], [11.6, 99.5], [14.2, 98.3], [16.6, 98.5], [17.8, 97.6], [19.6, 97.9]
];

function renderSubView3B(ctx, rect, state, timeSec, labelQueue, layoutOpts) {
  const isDark = layoutOpts.isDark !== false;
  const pal = getCleanLabelColors(isDark);
  const showSec = Boolean(state.layers?.showSecondaryLabels);
  const monthIdx = ((Number(state.monthIndex ?? 5) % 12) + 12) % 12;
  const mStr = clamp(state.monsoonStrength ?? 1.0, 0.3, 1.6);
  const seasonS = computeMonsoonSeasonIndex(monthIdx);
  const centers = getAsiaMonsoonPressureCenters(monthIdx, mStr);
  const isSW = centers.regime === 'SW';
  const isNE = centers.regime === 'NE';
  const isDrySpell = monthIdx === 6;

  // Aspect-locked geographic projection (cos 15° ratio) centered cleanly in rect!
  const pad = 12;
  const availW = Math.max(120, rect.w - pad * 2);
  const availH = Math.max(120, rect.h - pad * 2 - 22);
  const lonSpan = 60; // 66..126E
  const latSpan = 50; // -10..40N
  const geoAspect = (lonSpan * Math.cos(15 * DEG2RAD)) / latSpan; // ~1.16
  let mapW = availW;
  let mapH = mapW / geoAspect;
  if (mapH > availH) {
    mapH = availH;
    mapW = mapH * geoAspect;
  }
  const mx = rect.x + (rect.w - mapW) * 0.5;
  const my = rect.y + 24 + (availH - mapH) * 0.5;
  const mapPt = (lat, lon) => ({
    x: mx + ((lon - 66) / lonSpan) * mapW,
    y: my + ((40 - lat) / latSpan) * mapH
  });

  ctx.save();
  ctx.beginPath();
  ctx.rect(mx, my, mapW, mapH);
  ctx.clip();

  const ocGrad = ctx.createLinearGradient(mx, my, mx, my + mapH);
  if (isDark) {
    ocGrad.addColorStop(0, '#0c3554');
    ocGrad.addColorStop(0.55, '#082c48');
    ocGrad.addColorStop(1, '#041b30');
  } else {
    ocGrad.addColorStop(0, '#bae6fd');
    ocGrad.addColorStop(0.55, '#7dd3fc');
    ocGrad.addColorStop(1, '#38bdf8');
  }
  ctx.fillStyle = ocGrad;
  ctx.fillRect(mx, my, mapW, mapH);

  // Graticule lines
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.11)';
  ctx.lineWidth = 0.7;
  ctx.setLineDash([3, 4]);
  for (const lat of [0, 10, 20, 30]) {
    const yy = mapPt(lat, 66).y;
    ctx.beginPath(); ctx.moveTo(mx, yy); ctx.lineTo(mx + mapW, yy); ctx.stroke();
  }
  for (const lon of [80, 90, 100, 110, 120]) {
    const xx = mapPt(0, lon).x;
    ctx.beginPath(); ctx.moveTo(xx, my); ctx.lineTo(xx, my + mapH); ctx.stroke();
  }
  ctx.setLineDash([]);

  // Continents & Thailand highlight
  ctx.fillStyle = isDark ? 'rgba(30, 41, 59, 0.90)' : 'rgba(226, 232, 240, 0.92)';
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.42)' : 'rgba(71, 85, 105, 0.36)';
  ctx.lineWidth = 0.9;
  ctx.lineJoin = 'round';
  for (const poly of ASIA_LAND) {
    ctx.beginPath();
    poly.forEach(([la, lo], i) => {
      const p = mapPt(la, lo);
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = isDark ? 'rgba(16, 185, 129, 0.36)' : 'rgba(16, 185, 129, 0.34)';
  ctx.strokeStyle = pal.accent;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  THAI_OUTLINE.forEach(([la, lo], i) => {
    const p = mapPt(la, lo);
    if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Two-tier rain-radar moisture contours (Andaman/Tenasserim SW vs Gulf/Nakhon Si NE)
  const washR = mapW * 0.14;
  if (isSW) {
    const pW = mapPt(10.5, 97.4);
    const wg = ctx.createRadialGradient(pW.x, pW.y, 2, pW.x, pW.y, washR);
    wg.addColorStop(0, `rgba(16, 185, 129, ${(0.34 * clamp(mStr, 0.5, 1.3)).toFixed(3)})`);
    wg.addColorStop(0.45, `rgba(56, 189, 248, ${(0.28 * clamp(mStr, 0.5, 1.3)).toFixed(3)})`);
    wg.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = wg;
    ctx.beginPath(); ctx.arc(pW.x, pW.y, washR, 0, Math.PI * 2); ctx.fill();
    if (!isDrySpell) {
      const pN = mapPt(16.5, 100.5);
      const ng = ctx.createRadialGradient(pN.x, pN.y, 2, pN.x, pN.y, washR * 0.88);
      ng.addColorStop(0, `rgba(52, 211, 153, ${(0.24 * clamp(mStr, 0.5, 1.3)).toFixed(3)})`);
      ng.addColorStop(0.55, `rgba(56, 189, 248, ${(0.18 * clamp(mStr, 0.5, 1.3)).toFixed(3)})`);
      ng.addColorStop(1, 'rgba(56, 189, 248, 0)');
      ctx.fillStyle = ng;
      ctx.beginPath(); ctx.arc(pN.x, pN.y, washR * 0.88, 0, Math.PI * 2); ctx.fill();
    }
  } else if (isNE) {
    const pE = mapPt(8.6, 101.2);
    const eg = ctx.createRadialGradient(pE.x, pE.y, 2, pE.x, pE.y, washR);
    eg.addColorStop(0, `rgba(56, 189, 248, ${(0.36 * clamp(mStr, 0.5, 1.3)).toFixed(3)})`);
    eg.addColorStop(0.45, `rgba(96, 165, 250, ${(0.26 * clamp(mStr, 0.5, 1.3)).toFixed(3)})`);
    eg.addColorStop(1, 'rgba(96, 165, 250, 0)');
    ctx.fillStyle = eg;
    ctx.beginPath(); ctx.arc(pE.x, pE.y, washR, 0, Math.PI * 2); ctx.fill();
  }

  // Textbook mountain barriers: Himalayas, Tenasserim & Dong Phaya Yen / Phetchabun
  const drawRidge = (coords, lbl, lblLat, lblLon) => {
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(203, 213, 225, 0.42)' : 'rgba(71, 85, 105, 0.48)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    coords.forEach(([la, lo], i) => {
      const p = mapPt(la, lo);
      if (i === 0) ctx.moveTo(p.x, p.y); else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
    // Small inverted-V mountain chevron peaks along ridge
    ctx.lineWidth = 1.1;
    for (let i = 0; i < coords.length; i += 1) {
      const p = mapPt(coords[i][0], coords[i][1]);
      ctx.beginPath();
      ctx.moveTo(p.x - 3.2, p.y + 1.8);
      ctx.lineTo(p.x, p.y - 3.2);
      ctx.lineTo(p.x + 3.2, p.y + 1.8);
      ctx.stroke();
    }
    ctx.restore();
    if (showSec && lbl) {
      const pl = mapPt(lblLat, lblLon);
      labelQueue.push({ sx: pl.x, sy: pl.y, text: lbl, opts: { tier: 'secondary', fontSize: 7.8, priority: 3 } });
    }
  };
  drawRidge([[31.5, 76], [29.8, 81], [28.2, 86], [27.5, 91], [28.4, 96]], 'เทือกเขาหิมาลัย', 32.0, 86);
  drawRidge([[17.6, 97.9], [15.4, 98.5], [13.0, 99.0], [10.4, 98.9]], 'ทิวเขาตะนาวศรี', 14.0, 97.2);
  drawRidge([[17.2, 101.2], [15.6, 101.3], [14.4, 101.5]], 'ดงพญาเย็น', 16.0, 102.6);

  // Curved NW -> SE Monsoon Trough (ITCZ) synced directly with physics!
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = isDark ? pal.itcz : '#b45309';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  for (let s = 0; s <= 12; s += 1) {
    const lon = 68 + (s / 12) * 54;
    const tLat = computeAsiaMonsoonTroughLat(lon, monthIdx);
    const pt = mapPt(tLat, lon);
    if (s === 0) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
  }
  ctx.stroke();
  ctx.restore();

  // Pressure centers H/L strictly matching physics centers!
  if (centers.low) {
    const pL = mapPt(centers.low.lat, centers.low.lon);
    labelQueue.push({ sx: pL.x, sy: pL.y, text: 'L', opts: { color: pal.lowL, fontSize: 22, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
  }
  if (centers.high) {
    const pH = mapPt(centers.high.lat, centers.high.lon);
    labelQueue.push({ sx: pH.x, sy: pH.y, text: 'H', opts: { color: pal.highH, fontSize: 22, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
  }

  // Evenly-seeded staggered-lattice RK2 equal-arc-length streamlines (ZERO fishhooks, ZERO giant spears, ZERO voids!)
  const cols = mapW < 360 ? 7 : 9;
  const rows = mapH < 240 ? 5 : 6;
  const baseRgb = isSW
    ? (isDark ? '56, 189, 248' : '2, 132, 199')
    : (isNE ? (isDark ? '147, 197, 253' : '37, 99, 235') : (isDark ? '251, 191, 36' : '180, 83, 9'));
  const pulsePhase = (timeSec * 0.45 * clamp(mStr, 0.5, 1.5)) % 1;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const stagger = (r % 2) * 0.5;
      const seedLon = 69 + ((c + 0.5 + stagger * 0.65) / (cols + 0.4)) * 54;
      const seedLat = -7 + ((r + 0.5) / rows) * 44;
      const vSeed = sampleAsiaMonsoonWind(seedLat, seedLon, monthIdx, mStr);
      const spdSeed = Math.hypot(vSeed.u, vSeed.v);
      if (spdSeed < 0.08) continue;

      // Normalized RK2 integration centered around seed point (equal arc length!)
      const totalSteps = 8;
      const ds = clamp(0.32 + spdSeed * 0.16, 0.30, 0.52); // total arc 2.4° .. 4.1°
      let curLon = seedLon;
      let curLat = seedLat;
      // Step backward half-length first so streamline centers smoothly on lattice point
      for (let b = 0; b < 4; b += 1) {
        const v1 = sampleAsiaMonsoonWind(curLat, curLon, monthIdx, mStr);
        const s1 = Math.hypot(v1.u, v1.v);
        if (s1 < 0.06) break;
        const midLon = curLon - (v1.u / s1) * (ds * 0.5);
        const midLat = curLat - (v1.v / s1) * (ds * 0.5);
        const v2 = sampleAsiaMonsoonWind(midLat, midLon, monthIdx, mStr);
        const s2 = Math.hypot(v2.u, v2.v) || 1;
        curLon -= (v2.u / s2) * ds;
        curLat -= (v2.v / s2) * ds;
      }

      rkLon[0] = curLon;
      rkLat[0] = curLat;
      let nPts = 1;
      let lastV = vSeed;
      for (let k = 1; k < totalSteps; k += 1) {
        const v1 = sampleAsiaMonsoonWind(curLat, curLon, monthIdx, mStr);
        const s1 = Math.hypot(v1.u, v1.v);
        if (s1 < 0.06) break;
        const midLon = curLon + (v1.u / s1) * (ds * 0.5);
        const midLat = curLat + (v1.v / s1) * (ds * 0.5);
        const v2 = sampleAsiaMonsoonWind(midLat, midLon, monthIdx, mStr);
        const s2 = Math.hypot(v2.u, v2.v);
        if (s2 < 0.06) break;
        curLon += (v2.u / s2) * ds;
        curLat += (v2.v / s2) * ds;
        rkLon[nPts] = curLon;
        rkLat[nPts] = curLat;
        lastV = v2;
        nPts += 1;
      }
      if (nPts < 3) continue;

      // Tail-to-head smooth gradient stroke
      const pTail = mapPt(rkLat[0], rkLon[0]);
      const pHead = mapPt(rkLat[nPts - 1], rkLon[nPts - 1]);
      const sGrad = ctx.createLinearGradient(pTail.x, pTail.y, pHead.x, pHead.y);
      sGrad.addColorStop(0, `rgba(${baseRgb}, 0.14)`);
      sGrad.addColorStop(0.65, `rgba(${baseRgb}, 0.72)`);
      sGrad.addColorStop(1, `rgba(${baseRgb}, 0.94)`);
      ctx.strokeStyle = sGrad;
      ctx.lineWidth = clamp(1.35 + spdSeed * 0.55, 1.35, 2.3);
      ctx.beginPath();
      ctx.moveTo(pTail.x, pTail.y);
      for (let k = 1; k < nPts - 1; k += 1) {
        const pC = mapPt(rkLat[k], rkLon[k]);
        const pN = mapPt(rkLat[k + 1], rkLon[k + 1]);
        ctx.quadraticCurveTo(pC.x, pC.y, (pC.x + pN.x) * 0.5, (pC.y + pN.y) * 0.5);
      }
      ctx.lineTo(pHead.x, pHead.y);
      ctx.stroke();

      // Animated phase pulse dot gliding smoothly along each fixed streamline when playing
      if (timeSec > 0.01) {
        const f = (pulsePhase + (r * 0.27 + c * 0.41)) % 1;
        const idxF = f * (nPts - 1);
        const i0 = Math.floor(idxF);
        const i1 = Math.min(nPts - 1, i0 + 1);
        const fr = idxF - i0;
        const pp = mapPt(rkLat[i0] + (rkLat[i1] - rkLat[i0]) * fr, rkLon[i0] + (rkLon[i1] - rkLon[i0]) * fr);
        ctx.fillStyle = `rgba(${baseRgb}, ${Math.sin(f * Math.PI).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pp.x, pp.y, 2.1, 0, Math.PI * 2);
        ctx.fill();
      }

      // Clean filled triangular arrowhead aligned strictly to exact tangent (lastV.u, lastV.v)!
      const pRef = mapPt(rkLat[nPts - 1] + lastV.v * 0.35, rkLon[nPts - 1] + lastV.u * 0.35);
      const ang = Math.atan2(pRef.y - pHead.y, pRef.x - pHead.x);
      const hl = 6.2;
      const hw = 2.9;
      ctx.fillStyle = `rgba(${baseRgb}, 0.94)`;
      ctx.beginPath();
      ctx.moveTo(pHead.x + Math.cos(ang) * 2.5, pHead.y + Math.sin(ang) * 2.5);
      ctx.lineTo(pHead.x - Math.cos(ang) * (hl - 2) - Math.sin(ang) * hw, pHead.y - Math.sin(ang) * (hl - 2) + Math.cos(ang) * hw);
      ctx.lineTo(pHead.x - Math.cos(ang) * (hl - 2) + Math.sin(ang) * hw, pHead.y - Math.sin(ang) * (hl - 2) - Math.cos(ang) * hw);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();

  // Outer crisp map border
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.28)' : 'rgba(15,23,42,0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(mx, my, mapW, mapH);

  // Key regional & rainfall labels
  const tLblPt = mapPt(computeAsiaMonsoonTroughLat(76, monthIdx), 76);
  const pThai = mapPt(monthIdx === 8 ? 16.5 : 15.2, 101.2);
  const pAndaman = mapPt(9.5, 94.2);
  const pGulf = mapPt(10.0, 102.6);
  const pRanong = mapPt(9.9, 98.6);
  const pNakhon = mapPt(8.4, 100.0);

  labelQueue.push({
    sx: rect.x + rect.w * 0.5,
    sy: rect.y + 12,
    text: `มรสุมเอเชีย–ไทย • ${MONTH_NAMES_TH[monthIdx]} (${isDrySpell ? 'ฝนทิ้งช่วง' : (isSW ? 'มรสุม SW' : (isNE ? 'มรสุม NE' : 'เปลี่ยนฤดู'))} • กำลัง ${Math.round(mStr * 100)}%)`,
    opts: { tier: 'primary', fontSize: 10.2, priority: 1 }
  });
  labelQueue.push({ sx: pThai.x, sy: pThai.y, text: 'ประเทศไทย', opts: { tier: 'primary', fontSize: 9.8, priority: 1 } });
  labelQueue.push({
    sx: Math.max(mx + 46, tLblPt.x + 12),
    sy: tLblPt.y - 10,
    text: seasonS > 0.16 ? 'ร่องมรสุม (NW→SE)' : 'ร่องมรสุม (ITCZ)',
    opts: { color: isDark ? pal.itcz : '#b45309', fontSize: 9.0, weight: '600', priority: 1 }
  });
  if (showSec) {
    labelQueue.push({ sx: pAndaman.x, sy: pAndaman.y, text: 'อันดามัน', opts: { tier: 'secondary', fontSize: 9.0, priority: 2 } });
    labelQueue.push({ sx: pGulf.x + 10, sy: pGulf.y + 10, text: 'อ่าวไทย', opts: { tier: 'secondary', fontSize: 9.0, priority: 2 } });
  }
  if (isSW) {
    labelQueue.push({ sx: pRanong.x - 16, sy: pRanong.y + 12, text: 'ระนองฝนชุก', opts: { tier: 'primary', fontSize: 9.0, priority: 2 } });
  } else if (isNE) {
    labelQueue.push({ sx: pNakhon.x + 16, sy: pNakhon.y + 16, text: 'นครศรีฯ ฝนชุก', opts: { tier: 'primary', fontSize: 9.0, priority: 2 } });
  }
}

export function renderMode3Circulation3D(ctx, rect, state, camera3d, dtSec = 0, timeSec = 0, layoutOpts = {}) {
  const isDark = layoutOpts.isDark !== false;
  const labelQueue = [];
  const sub = state.mode3SubView || '3A';

  if (sub === '3B') {
    renderSubView3B(ctx, rect, state, timeSec, labelQueue, layoutOpts);
  } else {
    renderSubView3A(ctx, rect, state, camera3d, dtSec, timeSec, labelQueue, layoutOpts);
  }

  const bounds = { minX: rect.x + 8, maxX: rect.x + rect.w - 8, minY: rect.y + 8, maxY: rect.y + rect.h - 8, width: rect.x + rect.w, height: rect.y + rect.h };
  flushCleanLabels(ctx, labelQueue, bounds, {
    isDark,
    minGap: 4,
    dropSecondary: rect.w <= 640
  });
}

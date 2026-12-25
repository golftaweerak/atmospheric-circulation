/**
 * Mode 1 Canvas Renderer (v11 — Full-Screen 1B Albedo, Full-Screen 1D Rain Shadow & Biomes):
 *   1A: True 3D projected tilted Earth sphere with latitude biome gradient & single limb glow
 *   1B: Full-screen Surface Albedo & Energy Budget (exact θ_i = θ_r, 4-term sum = 100%)
 *   1D: Full-screen Ocean Evaporation -> LCL Condensation -> Cloud/Rain -> Over-Ridge Foehn Airflow
 *   1C: Vertical Atmosphere Profile (0–120 km) with live pulsing ozone band, meteor & aurora
 * Zero Pill-Badge Rule & Pre-allocated Float32Array rain particles (independent scatter).
 */

import {
  DEG2RAD,
  MONTH_NAMES_TH,
  HOMOSPHERE_TOP_KM,
  ATMOSPHERE_LAYERS,
  computeSolarDeclinationDeg,
  computeInsolationAtLatitude,
  computeAtmosphereTemperatureC,
  computeAtmospherePressureHpa,
  getAtmosphereLayerAt,
  computeRadiationBudget,
  computeOrographicProfile,
  clamp
} from '../core/physics-radiation.js?v=12';
import { getLatitudeZones, KOPPEN_ZONES } from '../core/climate-data.js?v=12';
import {
  drawArrow2D,
  flushCleanLabels,
  getCleanLabelColors,
  drawVolumetricCloud,
  drawWaveWaterBody,
  drawTreeDetailed,
  drawSunDisc
} from './canvas-labels.js?v=12';
import { GLOBE_CONTINENTS } from './mode3-circulation3d.js?v=12';

// Pre-allocated particle buffers (zero per-frame allocations!)
const RAIN_COUNT = 68;
const rainBuf = new Float32Array(RAIN_COUNT * 2);
for (let i = 0; i < RAIN_COUNT; i += 1) {
  rainBuf[i * 2] = (i * 0.6180339887) % 1;
  rainBuf[i * 2 + 1] = (i * 0.7548776662) % 1;
}
const EVAP_COUNT = 22;
const evapBuf = new Float32Array(EVAP_COUNT * 3); // [u, phase, speed]
for (let i = 0; i < EVAP_COUNT; i += 1) {
  evapBuf[i * 3] = (i * 0.6180339887) % 1;
  evapBuf[i * 3 + 1] = (i * 0.3712345678) % 1;
  evapBuf[i * 3 + 2] = 0.24 + ((i * 0.419) % 0.16);
}
const ORO_FLOW_COUNT = 36;
const oroFlowBuf = new Float32Array(ORO_FLOW_COUNT * 3); // [frac, lane, seed]
for (let i = 0; i < ORO_FLOW_COUNT; i += 1) {
  oroFlowBuf[i * 3] = (i * 0.2718281828) % 1;
  oroFlowBuf[i * 3 + 1] = i % 3;
  oroFlowBuf[i * 3 + 2] = (i * 0.5772156649) % 1;
}

function projectTiltedEarth(latDeg, lonDeg, yawDeg, tiltRad, cx, cy, R) {
  const lat = latDeg * DEG2RAD;
  const lon = (lonDeg - yawDeg) * DEG2RAD;
  const xb = Math.cos(lat) * Math.sin(lon);
  const yb = Math.sin(lat);
  const zb = Math.cos(lat) * Math.cos(lon);
  // Rotate body around screen Z by +tiltRad so North Pole leans RIGHT toward Sun when decDeg > 0
  const xr = xb * Math.cos(tiltRad) + yb * Math.sin(tiltRad);
  const yr = -xb * Math.sin(tiltRad) + yb * Math.cos(tiltRad);
  return { sx: cx + xr * R, sy: cy - yr * R, z: zb };
}

function renderSubView1A(ctx, rect, state, timeSec, layoutOpts, labelQueue) {
  const isDark = layoutOpts.isDark !== false;
  const pal = getCleanLabelColors(isDark);
  const showSec = Boolean(state.layers?.showSecondaryLabels);
  const tiltDeg = clamp(state.axialTiltDeg ?? 23.5, 0, 30);
  const decDeg = computeSolarDeclinationDeg(state.monthIndex ?? 5, tiltDeg);
  const yaw1A = Number.isFinite(layoutOpts.earth1AYawDeg)
    ? layoutOpts.earth1AYawDeg
    : ((100 - timeSec * 22) % 360 + 360) % 360;

  const globeR = clamp(Math.min(rect.w * 0.25, rect.h * 0.34), 52, 146);
  const cx = rect.x + rect.w * (rect.w < 500 ? 0.42 : 0.40);
  const cy = rect.y + rect.h * 0.50;
  const tiltRad = (decDeg * Math.PI) / 180;

  // Rich warm right-hand solar corona glow
  const sunGlow = ctx.createRadialGradient(rect.x + rect.w * 1.06, cy, 12, rect.x + rect.w * 1.0, cy, rect.w * 0.56);
  sunGlow.addColorStop(0, isDark ? 'rgba(253, 224, 71, 0.26)' : 'rgba(251, 191, 36, 0.22)');
  sunGlow.addColorStop(0.45, isDark ? 'rgba(251, 191, 36, 0.11)' : 'rgba(245, 158, 11, 0.09)');
  sunGlow.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = sunGlow;
  ctx.fillRect(rect.x, rect.y, rect.w, rect.h);

  // Soft outer atmospheric scattering halo around Earth
  const atmGlow = ctx.createRadialGradient(cx, cy, globeR * 0.94, cx, cy, globeR * 1.16);
  atmGlow.addColorStop(0, isDark ? 'rgba(56, 189, 248, 0.34)' : 'rgba(14, 165, 233, 0.24)');
  atmGlow.addColorStop(0.55, isDark ? 'rgba(56, 189, 248, 0.10)' : 'rgba(14, 165, 233, 0.08)');
  atmGlow.addColorStop(1, 'rgba(56, 189, 248, 0)');
  ctx.fillStyle = atmGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, globeR * 1.16, 0, Math.PI * 2);
  ctx.fill();

  // Two equal-width solar beam ribbons comparing narrow perpendicular vs wide oblique footprint
  const rayStartX = Math.min(rect.x + rect.w - 14, cx + globeR * 2.15);
  const halfBeam = globeR * 0.085;
  const drawBeamRibbon = (yMid, fill) => {
    const yTop = yMid - halfBeam;
    const yBot = yMid + halfBeam;
    const dxTop = Math.sqrt(Math.max(0, globeR * globeR - Math.pow(yTop - cy, 2)));
    const dxBot = Math.sqrt(Math.max(0, globeR * globeR - Math.pow(yBot - cy, 2)));
    ctx.save();
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(rayStartX, yTop);
    ctx.lineTo(cx + dxTop, yTop);
    const aTop = Math.atan2(yTop - cy, dxTop);
    const aBot = Math.atan2(yBot - cy, dxBot);
    ctx.arc(cx, cy, globeR, aTop, aBot, false);
    ctx.lineTo(rayStartX, yBot);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 3.4;
    ctx.beginPath();
    ctx.arc(cx, cy, globeR, aTop, aBot, false);
    ctx.stroke();
    ctx.restore();
    return { hitTop: { x: cx + dxTop, y: yTop }, hitBot: { x: cx + dxBot, y: yBot } };
  };

  drawBeamRibbon(cy, isDark ? 'rgba(251, 191, 36, 0.25)' : 'rgba(245, 158, 11, 0.21)');
  const highY = cy - globeR * 0.72;
  const highHit = drawBeamRibbon(highY, isDark ? 'rgba(251, 191, 36, 0.16)' : 'rgba(245, 158, 11, 0.14)');

  const rayFracs = [-0.72, -0.36, 0, 0.36, 0.72];
  const photonPhase = (timeSec * 0.36) % 1;
  for (let ri = 0; ri < rayFracs.length; ri += 1) {
    const rf = rayFracs[ri];
    const ry = cy + rf * globeR;
    const hitDx = Math.sqrt(Math.max(0, 1 - rf * rf)) * globeR;
    const endX = cx + hitDx + 4;
    drawArrow2D(ctx, rayStartX, ry, endX, ry, isDark ? 'rgba(251, 191, 36, 0.68)' : 'rgba(217, 119, 6, 0.74)', rf === 0 ? 2.2 : 1.35, null, 6.5);
    // Traveling solar photon pulse along each incoming ray
    const span = rayStartX - endX;
    if (span > 18) {
      const f = (photonPhase + ri * 0.19) % 1;
      const px = rayStartX - f * span;
      ctx.save();
      ctx.fillStyle = isDark ? 'rgba(254, 240, 138, 0.90)' : 'rgba(217, 119, 6, 0.85)';
      ctx.beginPath();
      ctx.arc(px, ry, rf === 0 ? 3.2 : 2.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  labelQueue.push({
    sx: Math.min(rect.x + rect.w - 46, (highHit.hitTop.x + rayStartX) * 0.56),
    sy: highY - halfBeam - 14,
    text: 'ลำแสงกว้างเท่ากัน (เฉียง = พื้นที่กว้าง)',
    opts: { tier: 'secondary', fontSize: 9.5, priority: 2 }
  });
  labelQueue.push({
    sx: Math.min(rect.x + rect.w - 46, (cx + globeR + rayStartX) * 0.52),
    sy: cy - halfBeam - 12,
    text: 'ตั้งฉาก = เข้มมาก',
    opts: { tier: 'primary', fontSize: 9.5, priority: 1 }
  });

  // Earth circle with continents, climate zones, and soft twilight terminator
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, globeR, 0, Math.PI * 2);
  ctx.save();
  ctx.clip();

  // Deep ocean gradient
  const oceanGrad = ctx.createRadialGradient(cx + globeR * 0.30, cy - globeR * 0.22, globeR * 0.08, cx, cy, globeR * 1.15);
  if (isDark) {
    oceanGrad.addColorStop(0, '#1e5f8a');
    oceanGrad.addColorStop(0.55, '#0c3556');
    oceanGrad.addColorStop(1, '#061a2e');
  } else {
    oceanGrad.addColorStop(0, '#bae6fd');
    oceanGrad.addColorStop(0.6, '#38bdf8');
    oceanGrad.addColorStop(1, '#0369a1');
  }
  ctx.fillStyle = oceanGrad;
  ctx.fillRect(cx - globeR, cy - globeR, globeR * 2, globeR * 2);

  // True 3D spinning continents clipped with a latitude-aligned biome gradient (tropics/desert/ice!)
  const outerR = globeR * 1.15;
  ctx.save();
  ctx.beginPath();
  for (const poly of GLOBE_CONTINENTS) {
    let frontCount = 0;
    const pts = poly.map(([lat, lon]) => {
      const p = projectTiltedEarth(lat, lon, yaw1A, tiltRad, cx, cy, globeR);
      const dx = p.sx - cx;
      const dy = p.sy - cy;
      const dist = Math.hypot(dx, dy);
      const ang = dist > 1e-4 ? Math.atan2(dy, dx) : 0;
      if (p.z > 0) frontCount += 1;
      if (p.z < 0) {
        const sc = outerR / Math.max(0.001, dist);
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
            ctx.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
          }
        }
      }
      if (i < n - 1) ctx.lineTo(next.sx, next.sy);
    }
    ctx.closePath();
  }
  const poleX = Math.sin(tiltRad) * globeR;
  const poleY = -Math.cos(tiltRad) * globeR;
  const bioG = ctx.createLinearGradient(cx - poleX, cy - poleY, cx + poleX, cy + poleY);
  const iceC = isDark ? 'rgba(226, 232, 240, 0.56)' : 'rgba(241, 245, 249, 0.86)';
  const tmpC = isDark ? 'rgba(34, 197, 94, 0.34)' : 'rgba(22, 163, 74, 0.42)';
  const desC = isDark ? 'rgba(217, 119, 6, 0.36)' : 'rgba(234, 179, 8, 0.42)';
  const eqC = isDark ? 'rgba(16, 185, 129, 0.42)' : 'rgba(5, 150, 105, 0.48)';
  bioG.addColorStop(0.0, iceC);
  bioG.addColorStop(0.12, tmpC);
  bioG.addColorStop(0.30, desC);
  bioG.addColorStop(0.50, eqC);
  bioG.addColorStop(0.70, desC);
  bioG.addColorStop(0.88, tmpC);
  bioG.addColorStop(1.0, iceC);
  ctx.fillStyle = bioG;
  ctx.fill();
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.32)' : 'rgba(21, 128, 61, 0.36)';
  ctx.lineWidth = 0.75;
  ctx.stroke();
  ctx.restore();

  // Spinning 3D curved longitude meridians (rotate visibly with yaw1A!)
  ctx.strokeStyle = isDark ? 'rgba(226,232,240,0.14)' : 'rgba(15,23,42,0.12)';
  ctx.lineWidth = 0.75;
  for (let lon = -180; lon < 180; lon += 30) {
    ctx.beginPath();
    let pen = false;
    for (let lat = -85; lat <= 85; lat += 8) {
      const p = projectTiltedEarth(lat, lon, yaw1A, tiltRad, cx, cy, globeR);
      if (p.z >= 0) {
        if (!pen) { ctx.moveTo(p.sx, p.sy); pen = true; }
        else ctx.lineTo(p.sx, p.sy);
      } else pen = false;
    }
    ctx.stroke();
  }

  // Rotate inside Earth to draw latitude-aligned climate bands & parallels
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tiltRad);

  if (state.zoneOverlay === 'koppen') {
    const bands = [
      { min: 68, max: 90, color: 'rgba(14, 165, 233, 0.34)', code: 'E' },
      { min: 48, max: 68, color: 'rgba(99, 102, 241, 0.34)', code: 'D', northOnly: true },
      { min: 48, max: 68, color: 'rgba(14, 165, 233, 0.14)', code: '', southOnly: true },
      { min: 32, max: 48, color: 'rgba(132, 204, 22, 0.28)', code: 'C' },
      { min: 20, max: 32, color: 'rgba(217, 119, 6, 0.32)', code: 'B' },
      { min: 0, max: 20, color: 'rgba(5, 150, 105, 0.34)', code: 'A' }
    ];
    for (const b of bands) {
      const sides = b.northOnly ? [1] : (b.southOnly ? [-1] : [1, -1]);
      for (const sgn of sides) {
        const y1 = -sgn * globeR * Math.sin((b.max * Math.PI) / 180);
        const y2 = -sgn * globeR * Math.sin((b.min * Math.PI) / 180);
        ctx.fillStyle = b.color;
        ctx.fillRect(-globeR, Math.min(y1, y2), globeR * 2, Math.abs(y2 - y1));
      }
    }
  } else {
    const zones = getLatitudeZones(tiltDeg);
    for (const z of zones) {
      for (const sgn of [1, -1]) {
        const y1 = -sgn * globeR * Math.sin((z.maxAbsLat * Math.PI) / 180);
        const y2 = -sgn * globeR * Math.sin((z.minAbsLat * Math.PI) / 180);
        ctx.fillStyle = z.color;
        ctx.fillRect(-globeR, Math.min(y1, y2), globeR * 2, Math.abs(y2 - y1));
      }
    }
  }

  // Subtle polar ice caps
  ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.26)' : 'rgba(248, 250, 252, 0.55)';
  const capY = globeR * Math.sin((74 * Math.PI) / 180);
  ctx.fillRect(-globeR, -globeR, globeR * 2, globeR - capY);
  ctx.fillRect(-globeR, capY, globeR * 2, globeR - capY);

  // Equator & key parallels (Tropics & Polar circles move dynamically with axialTiltDeg)
  const keyLats = [
    { deg: 0, dash: null, color: isDark ? 'rgba(255,255,255,0.72)' : 'rgba(15,23,42,0.62)', w: 1.4 },
    { deg: tiltDeg, dash: [4, 3], color: isDark ? 'rgba(251,191,36,0.76)' : 'rgba(217,119,6,0.78)', w: 1.2 },
    { deg: -tiltDeg, dash: [4, 3], color: isDark ? 'rgba(251,191,36,0.76)' : 'rgba(217,119,6,0.78)', w: 1.2 },
    { deg: 90 - tiltDeg, dash: [3, 3], color: isDark ? 'rgba(125,211,252,0.74)' : 'rgba(2,132,199,0.76)', w: 1.1 },
    { deg: -(90 - tiltDeg), dash: [3, 3], color: isDark ? 'rgba(125,211,252,0.74)' : 'rgba(2,132,199,0.76)', w: 1.1 }
  ];
  for (const kl of keyLats) {
    if (Math.abs(kl.deg) < 0.1 && kl.dash) continue;
    const yy = -globeR * Math.sin((kl.deg * Math.PI) / 180);
    ctx.save();
    ctx.strokeStyle = kl.color;
    ctx.lineWidth = kl.w;
    if (kl.dash) ctx.setLineDash(kl.dash);
    ctx.beginPath();
    ctx.moveTo(-globeR, yy);
    ctx.lineTo(globeR, yy);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore(); // end tilt rotate

  // Soft twilight day/night terminator gradient (smooth transition instead of hard seam!)
  const termGrad = ctx.createLinearGradient(cx - globeR * 0.22, cy, cx + globeR * 0.16, cy);
  if (isDark) {
    termGrad.addColorStop(0, 'rgba(2, 6, 18, 0.72)');
    termGrad.addColorStop(0.55, 'rgba(2, 6, 18, 0.34)');
    termGrad.addColorStop(1, 'rgba(2, 6, 18, 0)');
  } else {
    termGrad.addColorStop(0, 'rgba(15, 23, 42, 0.42)');
    termGrad.addColorStop(0.55, 'rgba(15, 23, 42, 0.16)');
    termGrad.addColorStop(1, 'rgba(15, 23, 42, 0)');
  }
  ctx.fillStyle = termGrad;
  ctx.fillRect(cx - globeR, cy - globeR, globeR * 2, globeR * 2);

  // Subtle amber dawn/dusk sheen along terminator
  const duskGrad = ctx.createLinearGradient(cx - globeR * 0.06, cy, cx + globeR * 0.08, cy);
  duskGrad.addColorStop(0, 'rgba(251, 146, 60, 0)');
  duskGrad.addColorStop(0.5, isDark ? 'rgba(251, 146, 60, 0.12)' : 'rgba(251, 146, 60, 0.10)');
  duskGrad.addColorStop(1, 'rgba(251, 146, 60, 0)');
  ctx.fillStyle = duskGrad;
  ctx.fillRect(cx - globeR * 0.08, cy - globeR, globeR * 0.18, globeR * 2);

  // 3D spherical rim highlight on sunlit limb
  const sphereShade = ctx.createRadialGradient(cx + globeR * 0.46, cy - globeR * 0.18, globeR * 0.08, cx, cy, globeR * 1.05);
  sphereShade.addColorStop(0, 'rgba(255, 255, 255, 0.20)');
  sphereShade.addColorStop(0.55, 'rgba(15, 23, 42, 0.02)');
  sphereShade.addColorStop(1, isDark ? 'rgba(2, 6, 23, 0.40)' : 'rgba(15, 23, 42, 0.16)');
  ctx.fillStyle = sphereShade;
  ctx.fillRect(cx - globeR, cy - globeR, globeR * 2, globeR * 2);

  ctx.restore(); // end clip

  // Outer globe rim
  ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.56)' : 'rgba(2, 132, 199, 0.56)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, globeR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Tilted Earth rotation axis + West -> East spin arrow around North Pole
  const axLen = globeR * 1.24;
  const axDx = Math.sin(tiltRad) * axLen;
  const axDy = -Math.cos(tiltRad) * axLen;
  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.58)' : 'rgba(30, 41, 59, 0.55)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.moveTo(cx - axDx, cy - axDy);
  ctx.lineTo(cx + axDx, cy + axDy);
  ctx.stroke();
  ctx.setLineDash([]);

  // Curved W -> E rotation indicator around tilted North Pole (analytical ellipse tangent)
  const npX = cx + axDx * 0.90;
  const npY = cy + axDy * 0.90;
  ctx.translate(npX, npY);
  ctx.rotate(tiltRad);
  const rArcX = Math.max(14, globeR * 0.20);
  const rArcY = Math.max(5.5, rArcX * 0.32);
  ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.88)' : 'rgba(2, 132, 199, 0.90)';
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.ellipse(0, 0, rArcX, rArcY, 0, Math.PI * 0.14, Math.PI * 0.86, false);
  ctx.stroke();
  const aTip = Math.PI * 0.14;
  const tX = rArcX * Math.cos(aTip);
  const tY = rArcY * Math.sin(aTip);
  const tanX = rArcX * Math.sin(aTip);
  const tanY = -rArcY * Math.cos(aTip);
  const tanLen = Math.hypot(tanX, tanY) || 1;
  drawArrow2D(ctx, tX - (tanX / tanLen) * 6, tY - (tanY / tanLen) * 6, tX, tY, isDark ? '#7dd3fc' : '#0284c7', 1.65, null, 5.5);
  ctx.restore();

  // Subsolar point marker
  const subX = cx + globeR;
  const subY = cy;
  ctx.save();
  ctx.fillStyle = '#f59e0b';
  ctx.beginPath();
  ctx.arc(subX, subY, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Probe latitude point marker
  const probeLat = clamp(state.probeLatDeg ?? 15, -90, 90);
  const ins = computeInsolationAtLatitude(probeLat, decDeg);
  const pAng = (probeLat * Math.PI) / 180;
  const pxLocal = globeR * Math.cos(pAng);
  const pyLocal = -globeR * Math.sin(pAng);
  const pRotX = cx + pxLocal * Math.cos(tiltRad) - pyLocal * Math.sin(tiltRad);
  const pRotY = cy + pxLocal * Math.sin(tiltRad) + pyLocal * Math.cos(tiltRad);
  ctx.save();
  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  ctx.arc(pRotX, pRotY, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const tiltNote = tiltDeg < 0.3
    ? 'ไม่เอียงแกน'
    : (Math.abs(decDeg) < 0.1 ? 'วิษุวัต (เดคลิเนชัน 0°)' : (decDeg > 0 ? 'ขั้วเหนือรับแสง' : 'ขั้วใต้รับแสง'));
  labelQueue.push({
    sx: cx + axDx,
    sy: Math.max(rect.y + 12, cy + axDy - 18),
    text: `แกนเอียง ${tiltDeg.toFixed(1)}° (${tiltNote})`,
    opts: { tier: 'primary', fontSize: 10.0, priority: 1 }
  });
  const decTxt = Math.abs(decDeg) < 0.05 ? '0°' : (decDeg > 0 ? `${decDeg.toFixed(1)}°N` : `${Math.abs(decDeg).toFixed(1)}°S`);
  labelQueue.push({
    sx: subX + 18,
    sy: subY + 20,
    text: `จุดตั้งฉาก ${decTxt}`,
    opts: { tier: 'primary', fontSize: 10.0, priority: 1, align: 'left', leaderFrom: { sx: subX, sy: subY } }
  });
  // Place probeLat readout radially outward on sunlit right side (ZERO leader line crossing globe!)
  const pLatTxt = probeLat === 0 ? '0°' : `${Math.abs(probeLat).toFixed(0)}°${probeLat > 0 ? 'N' : 'S'}`;
  const probeReadout = ins.isPolarNight
    ? `${pLatTxt} • กลางคืนขั้วโลก (0 W/m²)`
    : `${pLatTxt} • ${ins.noonFluxWm2.toFixed(0)} W/m² • ${ins.daylightHours.toFixed(1)} ชม.`;
  const prOutX = pRotX >= cx ? Math.min(rect.x + rect.w - 14, pRotX + 24) : Math.max(rect.x + 14, pRotX - 20);
  const prAlign = pRotX >= cx ? 'left' : 'right';
  const prOutY = clamp(pRotY + (Math.abs(pRotY - subY) < 28 ? (probeLat >= 0 ? -24 : 26) : -6), rect.y + 34, rect.y + rect.h - 28);
  labelQueue.push({
    sx: prOutX,
    sy: prOutY,
    text: probeReadout,
    opts: { tier: 'primary', fontSize: 9.4, align: prAlign, priority: 1, leaderFrom: { sx: pRotX, sy: pRotY } }
  });

  // Dynamic beam-spreading inset (bottom-right on wider stages) reacting to probeLat solar altitude!
  if (rect.w >= 540 && rect.h >= 240) {
    const bw = 136;
    const bh = 66;
    const bx = rect.x + rect.w - bw - 14;
    const by = rect.y + rect.h - bh - 14;
    const gY = by + bh - 14;
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.34)' : 'rgba(15,23,42,0.28)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(bx + 12, gY);
    ctx.lineTo(bx + bw - 12, gY);
    ctx.stroke();
    if (!ins.isPolarNight && ins.solarAltDeg > 1) {
      const aRad = clamp(ins.solarAltDeg, 5, 90) * DEG2RAD;
      const footW = Math.min(bw - 34, 16 / Math.max(0.20, Math.sin(aRad)));
      const dxR = Math.cos(aRad) * 34;
      const dyR = Math.sin(aRad) * 34;
      const midX = bx + bw * 0.52;
      ctx.fillStyle = isDark ? 'rgba(251, 191, 36, 0.28)' : 'rgba(245, 158, 11, 0.24)';
      ctx.beginPath();
      ctx.moveTo(midX - footW * 0.5, gY);
      ctx.lineTo(midX + footW * 0.5, gY);
      ctx.lineTo(midX + footW * 0.5 + dxR, gY - dyR);
      ctx.lineTo(midX - footW * 0.5 + dxR, gY - dyR);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = isDark ? '#fbbf24' : '#d97706';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(midX - footW * 0.5, gY);
      ctx.lineTo(midX + footW * 0.5, gY);
      ctx.stroke();
      labelQueue.push({
        sx: bx + bw * 0.5,
        sy: by + 10,
        text: `มุม ${ins.solarAltDeg.toFixed(0)}° • กว้าง ${ins.beamWidthFactor ? ins.beamWidthFactor.toFixed(1) : '—'}×`,
        opts: { tier: 'secondary', fontSize: 8.6, priority: 2 }
      });
    } else {
      labelQueue.push({
        sx: bx + bw * 0.5,
        sy: by + 28,
        text: 'กลางคืนขั้วโลก (0°)',
        opts: { tier: 'secondary', fontSize: 8.6, priority: 2 }
      });
    }
    ctx.restore();
  }

  // Always show active climate zone names (hide Tropical/Polar when axial tilt = 0°!)
  if (state.zoneOverlay === 'koppen') {
    KOPPEN_ZONES.forEach((kz, i) => {
      if (kz.code === 'H') return;
      const latPos = kz.code === 'A' ? 10 : (kz.code === 'B' ? 26 : (kz.code === 'C' ? 40 : (kz.code === 'D' ? 57 : 76)));
      const yOff = -globeR * Math.sin((latPos * Math.PI) / 180);
      const rx = cx + globeR * 0.10 * Math.cos(tiltRad) - yOff * Math.sin(tiltRad);
      const ry = cy + globeR * 0.10 * Math.sin(tiltRad) + yOff * Math.cos(tiltRad);
      labelQueue.push({
        sx: rx - 18 - (i % 2) * 8,
        sy: ry + (kz.code === 'E' ? 8 : 0),
        text: kz.code === 'D' ? 'D หนาวทวีป' : `${kz.code} ${kz.nameTh.replace('เขต', '')}`,
        opts: { tier: 'primary', fontSize: 8.8, priority: 1 }
      });
    });
  } else {
    const zPos = tiltDeg < 0.5
      ? [{ lat: 20, txt: 'เขตอบอุ่น (ทั้งโลก)' }]
      : [
          { lat: 0, txt: 'เขตร้อน' },
          { lat: Math.min(54, tiltDeg + 18), txt: 'เขตอบอุ่น' },
          { lat: Math.min(76, 90 - Math.max(10, tiltDeg * 0.5)), txt: 'เขตหนาว' }
        ];
    for (const zp of zPos) {
      const yOff = -globeR * Math.sin((zp.lat * Math.PI) / 180);
      const rx = cx - globeR * 0.24 * Math.cos(tiltRad) - yOff * Math.sin(tiltRad);
      const ry = cy - globeR * 0.24 * Math.sin(tiltRad) + yOff * Math.cos(tiltRad);
      labelQueue.push({
        sx: rx,
        sy: zp.txt === 'เขตหนาว' ? ry - 12 : ry,
        text: zp.txt,
        opts: { tier: 'primary', fontSize: 9.0, priority: 1 }
      });
    }
  }

  if (showSec) {
    labelQueue.push({
      sx: cx,
      sy: Math.min(rect.y + rect.h - 14, cy + globeR + 28),
      text: `${MONTH_NAMES_TH[(state.monthIndex ?? 5) % 12]} • ${state.zoneOverlay === 'koppen' ? 'เคิปเปน (D พบเฉพาะซีกเหนือ)' : 'เขตภูมิอากาศตามละติจูด'} • ลากหมุนได้`,
      opts: { tier: 'secondary', fontSize: 10, priority: 2 }
    });
    if (state.zoneOverlay !== 'koppen') {
      labelQueue.push({
        sx: cx - globeR - 14,
        sy: cy,
        text: 'ซีกกลางคืน',
        opts: { tier: 'secondary', fontSize: 9.5, priority: 2, align: 'right' }
      });
    }
  }
}

function drawSurfaceMaterial1B(ctx, x, y, w, h, surfaceId, isDark, timeSec) {
  ctx.save();
  if (surfaceId === 'ocean') {
    const og = ctx.createLinearGradient(0, y, 0, y + h);
    og.addColorStop(0, isDark ? '#0ea5e9' : '#38bdf8');
    og.addColorStop(0.35, isDark ? '#0369a1' : '#0284c7');
    og.addColorStop(1, isDark ? '#082f49' : '#075985');
    drawWaveWaterBody(ctx, x, y + 2, x + w, y + 2, y + h, {
      waveAmp: 2.5,
      waveFreq: 0.06,
      wavePhase: timeSec * 1.4,
      fillStyle: og,
      crestColor: 'rgba(224, 242, 254, 0.55)'
    });
  } else if (surfaceId === 'snow') {
    // Gently rolling snowdrifts with soft ice-blue shadow contours
    const sg = ctx.createLinearGradient(0, y - 6, 0, y + h);
    sg.addColorStop(0, '#f8fafc');
    sg.addColorStop(0.5, '#e2e8f0');
    sg.addColorStop(1, '#cbd5e1');
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + 2);
    ctx.quadraticCurveTo(x + w * 0.25, y - 8, x + w * 0.52, y + 2);
    ctx.quadraticCurveTo(x + w * 0.78, y + 8, x + w, y - 2);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 8, y + 10);
    ctx.quadraticCurveTo(x + w * 0.35, y + 2, x + w * 0.65, y + 12);
    ctx.stroke();
  } else if (surfaceId === 'desert') {
    // Layered warm sand dunes with slip-face shadows
    const dg = ctx.createLinearGradient(0, y - 8, 0, y + h);
    dg.addColorStop(0, '#fcd34d');
    dg.addColorStop(0.5, '#f59e0b');
    dg.addColorStop(1, '#b45309');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + 4);
    ctx.quadraticCurveTo(x + w * 0.28, y - 10, x + w * 0.52, y + 2);
    ctx.quadraticCurveTo(x + w * 0.75, y - 12, x + w, y + 5);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(180, 83, 9, 0.28)';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.28, y - 3);
    ctx.quadraticCurveTo(x + w * 0.38, y + 6, x + w * 0.52, y + 2);
    ctx.lineTo(x + w * 0.40, y + 12);
    ctx.closePath();
    ctx.fill();
  } else if (surfaceId === 'asphalt') {
    // Urban road surface with curb & dashed lane markings
    ctx.fillStyle = isDark ? '#1e293b' : '#334155';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = isDark ? '#475569' : '#64748b';
    ctx.fillRect(x, y, w, 4);
    ctx.strokeStyle = 'rgba(250, 204, 21, 0.72)';
    ctx.lineWidth = 2;
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.moveTo(x + 10, y + Math.min(20, h * 0.48));
    ctx.lineTo(x + w - 10, y + Math.min(20, h * 0.48));
    ctx.stroke();
    ctx.setLineDash([]);
  } else {
    // Forest: dark soil base + rolling meadow crest + detailed trees
    const soil = ctx.createLinearGradient(0, y, 0, y + h);
    soil.addColorStop(0, isDark ? '#15803d' : '#16a34a');
    soil.addColorStop(0.26, isDark ? '#14532d' : '#15803d');
    soil.addColorStop(1, isDark ? '#3f2e21' : '#78350f');
    ctx.fillStyle = soil;
    ctx.fillRect(x, y, w, h);
    const treeCount = Math.max(3, Math.min(6, Math.round(w / 54)));
    for (let t = 0; t < treeCount; t += 1) {
      const tx = x + 22 + (t / Math.max(1, treeCount - 1)) * (w - 44);
      if (Math.abs(tx - (x + w * 0.5)) < 18) continue; // keep center clear for absorbed arrow
      drawTreeDetailed(ctx, tx, y + 3, 0.85 + (t % 2) * 0.16, '#22c55e', '#15803d', '#5c2d16');
    }
  }
  ctx.restore();
}

function renderSubView1B(ctx, rect, state, timeSec, layoutOpts, labelQueue) {
  const isDark = layoutOpts.isDark !== false;
  const pal = getCleanLabelColors(isDark);
  const showSec = Boolean(state.layers?.showSecondaryLabels);

  const bud = computeRadiationBudget({
    surfaceId: state.surfaceId || 'forest',
    solarAltDeg: state.solarAltDeg ?? 62,
    cloudCoverPct: state.cloudCoverPct ?? 20,
    aerosolPct: state.aerosolPct ?? 10,
    customAlbedo: state.customAlbedo ?? null
  });

  // Full-screen Albedo & Energy Budget canvas!
  const albedoBox = { x: rect.x + 14, y: rect.y + 12, w: Math.max(220, rect.w - 28), h: Math.max(160, rect.h - 24) };
  const groundY = albedoBox.y + albedoBox.h * 0.72;
  const groundH = Math.max(30, albedoBox.h * 0.14);
  drawSurfaceMaterial1B(ctx, albedoBox.x + 8, groundY, albedoBox.w - 16, groundH, bud.surface.id, isDark, timeSec);

  // Soft sky backdrop gradient behind diagram
  ctx.save();
  const aeroA = (clamp(state.aerosolPct ?? 10, 0, 100) / 100) * 0.36;
  if (aeroA > 0.01) {
    const hyTop = albedoBox.y + albedoBox.h * 0.36;
    const hyBot = groundY - 4;
    const hz = ctx.createLinearGradient(0, hyTop, 0, hyBot);
    const rgb = isDark ? '203, 213, 225' : '100, 116, 139';
    hz.addColorStop(0, `rgba(${rgb}, 0)`);
    hz.addColorStop(0.5, `rgba(${rgb}, ${aeroA.toFixed(3)})`);
    hz.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = hz;
    ctx.fillRect(albedoBox.x + 12, hyTop, albedoBox.w - 24, hyBot - hyTop);
  }
  ctx.restore();

  // Volumetric multi-layer cloud bank scaled by cloudCoverPct
  const cloudCov = clamp(state.cloudCoverPct ?? 20, 0, 100) / 100;
  const bankCx = albedoBox.x + albedoBox.w * 0.50;
  const bankCy = albedoBox.y + albedoBox.h * 0.30;
  if (cloudCov > 0.04) {
    const sc = clamp(0.95 + cloudCov * 0.90, 0.95, 1.8);
    drawVolumetricCloud(ctx, bankCx, bankCy, sc, { isDark, storm: cloudCov > 0.72 });
    if (cloudCov > 0.35) drawVolumetricCloud(ctx, bankCx - 66, bankCy + 8, sc * 0.72, { isDark, storm: cloudCov > 0.72 });
    if (cloudCov > 0.58) drawVolumetricCloud(ctx, bankCx + 70, bankCy + 7, sc * 0.68, { isDark, storm: cloudCov > 0.72 });
  }

  // Incoming ray starts cleanly from visible Sun disc high above the cloud deck!
  const hitX = albedoBox.x + albedoBox.w * 0.50;
  const highSun = bud.solarAltDeg > 82;
  const inHitX = highSun ? hitX - 6 : hitX;
  const refHitX = highSun ? hitX + 6 : hitX;
  const altR = (bud.solarAltDeg * Math.PI) / 180;
  const maxRayW = Math.max(50, (hitX - albedoBox.x - 44) / Math.max(0.15, Math.cos(altR)));
  const maxRayH = Math.max(84, (groundY - albedoBox.y - 36) / Math.max(0.15, Math.sin(altR)));
  const rayLen = Math.min(albedoBox.h * 0.66, maxRayW, maxRayH);
  const inX = inHitX - Math.cos(altR) * rayLen;
  // Exact specular law θ_i = θ_r (no artificial ceiling clamp at low sun angles!)
  const inY = groundY - Math.sin(altR) * rayLen;
  const refLen = Math.min(albedoBox.h * 0.60, maxRayW, maxRayH) * clamp(0.30 + bud.surfaceAlbedo * 0.70, 0.30, 1.0);
  const refX = refHitX + Math.cos(altR) * refLen;
  const refY = groundY - Math.sin(altR) * refLen;
  const reachFrac = clamp(1 - (bud.atmReflectPct || 0) / 100, 0.28, 1.0);

  // Integer rounding reconciled so all 4 energy-budget terms visibly sum to 100%
  const iAtmRef = Math.round(bud.atmReflectPct);
  const iSurfRef = Math.round(bud.surfaceReflectPct);
  const iSurfAbs = Math.round(bud.surfaceAbsorbPct);
  const iAtmAbs = Math.max(0, 100 - iAtmRef - iSurfRef - iSurfAbs);

  drawSunDisc(ctx, inX, inY, 15, isDark);
  drawArrow2D(ctx, inX + Math.cos(altR) * 12, inY + Math.sin(altR) * 12, inHitX, groundY, `rgba(245, 158, 11, ${(0.42 + 0.58 * reachFrac).toFixed(2)})`, 1.8 + 1.8 * reachFrac, null, 10);
  drawArrow2D(ctx, refHitX, groundY, refX, refY, isDark ? '#e2e8f0' : '#334155', Math.max(1.5, 1.2 + bud.surfaceAlbedo * 2.8), [5, 3], 9);
  drawArrow2D(ctx, hitX, groundY + 2, hitX, groundY + Math.min(groundH - 4, 14 + bud.surfaceAbsorbPct * 0.30), '#ef4444', 2.8, null, 8);

  // Symmetric cloud-top reflection arrow proportional to atmReflectPct
  if (cloudCov > 0.06) {
    const clRefLen = 28 + clamp(bud.atmReflectPct || 0, 0, 80) * 0.65;
    const clEx = bankCx + Math.cos(altR) * clRefLen;
    const clEy = Math.max(albedoBox.y + 30, bankCy - 18 - Math.sin(altR) * clRefLen * 0.58);
    drawArrow2D(ctx, bankCx - 6, bankCy - 16, clEx, clEy, isDark ? 'rgba(226,232,240,0.82)' : 'rgba(51,65,85,0.82)', 1.5 + cloudCov * 1.6, [4, 3], 7.5);
    labelQueue.push({
      sx: clEx + 8,
      sy: clEy - 2,
      text: `สะท้อนเมฆ/อากาศ ${iAtmRef}%`,
      opts: { tier: 'secondary', fontSize: 9.2, align: 'left', priority: 2 }
    });
  }

  // Animated photon pulses along incoming and reflected rays
  const p1B = (timeSec * 0.42) % 1;
  ctx.save();
  ctx.fillStyle = isDark ? '#fef08a' : '#b45309';
  for (let k = 0; k < 3; k += 1) {
    const f = (p1B + k / 3) % 1;
    ctx.beginPath();
    ctx.arc(inX + (inHitX - inX) * f, inY + (groundY - inY) * f, 3.0, 0, Math.PI * 2);
    ctx.fill();
  }
  if (bud.surfaceAlbedo > 0.05) {
    ctx.fillStyle = isDark ? 'rgba(241,245,249,0.90)' : 'rgba(51,65,85,0.85)';
    for (let k = 0; k < 2; k += 1) {
      const fR = (p1B + 0.25 + k * 0.5) % 1;
      ctx.beginPath();
      ctx.arc(refHitX + (refX - refHitX) * fR, groundY + (refY - groundY) * fR, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();

  labelQueue.push({
    sx: albedoBox.x + albedoBox.w * 0.5,
    sy: albedoBox.y + 14,
    text: `อัลบีโดและสมดุลรังสี • ${bud.surface.nameTh} (${(bud.surfaceAlbedo * 100).toFixed(0)}%)`,
    opts: { tier: 'primary', fontSize: 11.2, priority: 1 }
  });
  labelQueue.push({
    sx: hitX + 14,
    sy: groundY + Math.min(groundH * 0.65, 22),
    text: `ดูดกลืนผิว ${bud.absorbedWm2} W/m² (${iSurfAbs}%)`,
    opts: { tier: 'primary', fontSize: 9.8, align: 'left', priority: 1 }
  });
  labelQueue.push({
    sx: refX,
    sy: refY - 14,
    text: `สะท้อนผิว ${iSurfRef}%`,
    opts: { tier: 'primary', fontSize: 9.6, priority: 1 }
  });
  if (showSec) {
    labelQueue.push({
      sx: albedoBox.x + albedoBox.w * 0.22,
      sy: groundY - 22,
      text: `ละอองลอย ${state.aerosolPct ?? 10}% • ดูดกลืนอากาศ ${iAtmAbs}%`,
      opts: { tier: 'secondary', fontSize: 9.0, priority: 2 }
    });
  }
  // Right-aligned on >= 560px so narrow desktop / 50:50 split never overlaps bottom-left mech/mission cards!
  const wideFormula = rect.w >= 560;
  labelQueue.push({
    sx: wideFormula ? albedoBox.x + albedoBox.w - 8 : albedoBox.x + albedoBox.w * 0.50,
    sy: groundY + groundH + 14,
    text: `สมดุล 100%: สะท้อนอากาศ ${iAtmRef}% + ดูดกลืนอากาศ ${iAtmAbs}% + สะท้อนผิว ${iSurfRef}% + ดูดกลืนผิว ${iSurfAbs}%`,
    opts: { color: pal.accent, fontSize: rect.w < 460 ? 7.8 : 8.8, align: wideFormula ? 'right' : 'center', weight: '600', priority: 1 }
  });
}

// Dedicated Full-Screen 1D: Ocean Evaporation -> LCL Condensation -> Cloud/Rain -> Over-Ridge Foehn Airflow!
function renderSubView1D(ctx, rect, state, timeSec, layoutOpts, labelQueue) {
  const isDark = layoutOpts.isDark !== false;
  const pal = getCleanLabelColors(isDark);
  const showSec = Boolean(state.layers?.showSecondaryLabels);
  const oro = computeOrographicProfile({
    baseTempC: state.baseTempC ?? 30,
    baseRhPct: state.baseRhPct ?? 78,
    mountainHeightKm: state.mountainHeightKm ?? 2.5,
    windSpeedMs: state.windSpeedMs ?? 10
  });

  const padX = 14;
  const sceneX = rect.x + padX;
  const sceneW = Math.max(240, rect.w - padX * 2);
  const baseY = rect.y + rect.h * 0.78;
  const oceanEndX = sceneX + sceneW * 0.22;
  const mLeftX = oceanEndX + sceneW * 0.04;
  const mRightX = sceneX + sceneW * 0.88;
  const peakX = (mLeftX + mRightX) * 0.49;
  const maxMtnPx = Math.max(82, rect.h * 0.54);
  const mtnH = clamp((oro.mountainHeightKm / 5) * maxMtnPx, maxMtnPx * 0.22, maxMtnPx);
  const peakY = baseY - mtnH;

  // Smooth C^1 terrain elevation profile function across entire stage
  const terrainYAt = (x) => {
    if (x <= mLeftX || x >= mRightX) return baseY;
    if (x <= peakX) {
      const u = (x - mLeftX) / Math.max(1, peakX - mLeftX);
      const s = u * u * (3 - 2 * u);
      return baseY - s * mtnH;
    }
    const u = (x - peakX) / Math.max(1, mRightX - peakX);
    const s = 1 - u * u * (3 - 2 * u);
    return baseY - s * mtnH;
  };

  // 1) Left Windward Ocean + Rising Evaporation Water Vapor Droplets
  ctx.save();
  const seaG = ctx.createLinearGradient(0, baseY - 2, 0, baseY + 26);
  seaG.addColorStop(0, isDark ? '#0ea5e9' : '#38bdf8');
  seaG.addColorStop(1, isDark ? '#082f49' : '#0369a1');
  drawWaveWaterBody(ctx, sceneX, baseY + 1, oceanEndX + 8, baseY + 1, baseY + 24, {
    waveAmp: 2.2,
    waveFreq: 0.055,
    wavePhase: timeSec * 1.5,
    fillStyle: seaG,
    crestColor: 'rgba(224, 242, 254, 0.72)'
  });

  // Animated evaporation droplets drifting upward off the sea surface toward the slope
  const evapSpeed = clamp(oro.windSpeedMs / 12, 0.5, 1.8);
  const evapAlphaBase = clamp(oro.baseRhPct / 100, 0.35, 1.0);
  for (let i = 0; i < EVAP_COUNT; i += 1) {
    const u = evapBuf[i * 3];
    const ph = (evapBuf[i * 3 + 1] + timeSec * evapBuf[i * 3 + 2] * evapSpeed) % 1;
    const x0 = sceneX + 10 + u * Math.max(20, oceanEndX - sceneX - 14);
    const ex = x0 + ph * 28 + Math.sin(ph * Math.PI * 3 + i) * 4;
    const ey = baseY - 4 - ph * Math.min(82, mtnH * 0.62);
    const a = Math.sin(ph * Math.PI) * 0.78 * evapAlphaBase;
    ctx.strokeStyle = isDark ? `rgba(125, 211, 252, ${a.toFixed(3)})` : `rgba(2, 132, 199, ${a.toFixed(3)})`;
    ctx.fillStyle = isDark ? `rgba(186, 230, 253, ${a.toFixed(3)})` : `rgba(14, 165, 233, ${a.toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(ex, ey, 2.0 + ph * 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // 2) Ground Soil: lush green windward vs ochre rain-shadow leeward
  const windSoil = ctx.createLinearGradient(0, baseY, 0, baseY + 24);
  windSoil.addColorStop(0, isDark ? '#059669' : '#16a34a');
  windSoil.addColorStop(1, isDark ? '#064e3b' : '#14532d');
  ctx.fillStyle = windSoil;
  ctx.fillRect(oceanEndX, baseY, peakX - oceanEndX, 24);

  const leeSoil = ctx.createLinearGradient(0, baseY, 0, baseY + 24);
  if (oro.hasRainShadow) {
    leeSoil.addColorStop(0, isDark ? '#b45309' : '#d97706');
    leeSoil.addColorStop(1, isDark ? '#78350f' : '#92400e');
  } else {
    leeSoil.addColorStop(0, isDark ? '#4d7c0f' : '#65a30d');
    leeSoil.addColorStop(1, isDark ? '#365314' : '#3f6212');
  }
  ctx.fillStyle = leeSoil;
  ctx.fillRect(peakX, baseY, sceneX + sceneW - peakX, 24);

  // Back shoulder ridge for atmospheric depth
  ctx.fillStyle = isDark ? 'rgba(51, 65, 85, 0.48)' : 'rgba(148, 163, 184, 0.44)';
  ctx.beginPath();
  ctx.moveTo(mLeftX + 20, baseY);
  ctx.lineTo(peakX - (peakX - mLeftX) * 0.42, peakY + mtnH * 0.36);
  ctx.lineTo(peakX + (mRightX - peakX) * 0.22, peakY + mtnH * 0.20);
  ctx.lineTo(mRightX - 10, baseY);
  ctx.closePath();
  ctx.fill();

  // Main shaded windward & leeward mountain slopes following terrainYAt(x)
  const wGrad = ctx.createLinearGradient(mLeftX, baseY, peakX, peakY);
  wGrad.addColorStop(0, isDark ? '#064e3b' : '#475569');
  wGrad.addColorStop(0.55, isDark ? '#1e3a34' : '#334155');
  wGrad.addColorStop(1, isDark ? '#64748b' : '#1e293b');
  ctx.fillStyle = wGrad;
  ctx.beginPath();
  ctx.moveTo(mLeftX, baseY);
  for (let x = mLeftX; x <= peakX; x += 6) ctx.lineTo(x, terrainYAt(x));
  ctx.lineTo(peakX, baseY);
  ctx.closePath();
  ctx.fill();

  const lGrad = ctx.createLinearGradient(peakX, peakY, mRightX, baseY);
  if (oro.hasRainShadow) {
    lGrad.addColorStop(0, isDark ? '#64748b' : '#78716c');
    lGrad.addColorStop(0.55, isDark ? '#57534e' : '#a8a29e');
    lGrad.addColorStop(1, isDark ? '#451a03' : '#d6d3d1');
  } else {
    lGrad.addColorStop(0, isDark ? '#64748b' : '#475569');
    lGrad.addColorStop(1, isDark ? '#1e3a34' : '#64748b');
  }
  ctx.fillStyle = lGrad;
  ctx.beginPath();
  ctx.moveTo(peakX, baseY);
  for (let x = peakX; x <= mRightX; x += 6) ctx.lineTo(x, terrainYAt(x));
  ctx.lineTo(mRightX, baseY);
  ctx.closePath();
  ctx.fill();

  // Physical 0°C freezing-level snow cap (monotonic left-to-right polygon — zero self-intersection!)
  if (oro.summitTempC <= 0) {
    const hFreezeKm = Math.max(0, oro.mountainHeightKm - (-oro.summitTempC) / 5.5);
    const snowY = clamp(baseY - (hFreezeKm / Math.max(0.5, oro.mountainHeightKm)) * mtnH, peakY + 8, baseY - mtnH * 0.12);
    const snowPts = [];
    for (let x = mLeftX; x <= mRightX; x += 3) {
      const ty = terrainYAt(x);
      if (ty <= snowY) snowPts.push([x, ty]);
    }
    if (snowPts.length >= 2) {
      ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.90)' : 'rgba(248, 250, 252, 0.96)';
      ctx.beginPath();
      ctx.moveTo(snowPts[0][0], snowPts[0][1]);
      for (let i = 1; i < snowPts.length; i += 1) ctx.lineTo(snowPts[i][0], snowPts[i][1]);
      const rEnd = snowPts[snowPts.length - 1][0];
      const lEnd = snowPts[0][0];
      const span = Math.max(10, rEnd - lEnd);
      ctx.lineTo(lEnd + span * 0.72, snowY + 5);
      ctx.lineTo(lEnd + span * 0.48, snowY - 2);
      ctx.lineTo(lEnd + span * 0.26, snowY + 6);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Lush windward trees
  for (let t = 0; t < 4; t += 1) {
    const tx = oceanEndX + 16 + t * 24;
    if (tx < mLeftX + 18) drawTreeDetailed(ctx, tx, baseY + 1, 0.72 + (t % 2) * 0.16, '#22c55e', '#15803d', '#5c2d16');
  }

  // 3) Exact LCL dashed horizontal condensation line, volumetric forming clouds & windward rain
  const lclY = baseY - (Math.min(oro.lclKm, oro.mountainHeightKm) / Math.max(0.4, oro.mountainHeightKm)) * mtnH;
  if (oro.hasCloud) {
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.62)' : 'rgba(2, 132, 199, 0.68)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(sceneX + 8, lclY);
    ctx.lineTo(peakX + 12, lclY);
    ctx.stroke();
    ctx.restore();

    const cloudSpan = (peakX - mLeftX) * 0.62;
    const cloudCx = mLeftX + cloudSpan * 0.62;
    const cloudBaseY = Math.max(rect.y + 52, Math.min(lclY - 12, peakY + 6));
    const moistureSc = clamp(0.95 + (oro.mountainHeightKm - oro.lclKm) * 0.24, 0.92, 1.55);
    drawVolumetricCloud(ctx, cloudCx - 22, cloudBaseY + 2, moistureSc * 0.85, { isDark, storm: oro.rainRateMmHr > 10 });
    drawVolumetricCloud(ctx, cloudCx + 26, cloudBaseY - 10, moistureSc, { isDark, storm: oro.rainRateMmHr > 10 });
    drawVolumetricCloud(ctx, peakX - 18, Math.max(rect.y + 42, cloudBaseY - 16), moistureSc * 0.80, { isDark, storm: oro.rainRateMmHr > 12 });

    // Natural windward rain curtain falling back onto the windward slope
    if (oro.rainRateMmHr > 0.2) {
      ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.72)' : 'rgba(2, 132, 199, 0.76)';
      ctx.lineWidth = 1.25;
      const fallOffset = (timeSec * 0.95) % 1;
      const nDrops = Math.min(RAIN_COUNT, Math.round(28 + oro.rainRateMmHr * 1.8));
      ctx.beginPath();
      for (let i = 0; i < nDrops; i += 1) {
        const fx = rainBuf[i * 2];
        const rx = clamp((cloudCx - 60) + fx * 118, mLeftX + 2, peakX - 2);
        const slopeY = terrainYAt(rx);
        const topY = cloudBaseY + 12;
        if (slopeY - topY < 8) continue;
        const ry = topY + ((rainBuf[i * 2 + 1] + fallOffset) % 1) * (slopeY - topY - 4);
        ctx.moveTo(rx, ry);
        ctx.lineTo(rx + 2.2, ry + 7.5);
      }
      ctx.stroke();
    }

    labelQueue.push({
      sx: sceneX + 12,
      sy: Math.max(rect.y + 38, lclY - 12),
      text: `ระดับควบแน่น (LCL ${oro.lclKm.toFixed(1)} km) • ไอน้ำกลั่นตัวเป็นเมฆ`,
      opts: { color: isDark ? '#7dd3fc' : '#0369a1', fontSize: 9.0, align: 'left', weight: '600', priority: 1 }
    });
  }

  // 4) Continuous Terrain-Following Airflow Streamlines (3 altitude layers!)
  // Color morphs physically: cyan moist sea air -> white condensing cloud droplet above LCL -> dry amber/orange Foehn descending!
  const laneOffsets = [20, 42, 66];
  const flowColorAt = (x, y) => {
    if (x < peakX) {
      if (oro.hasCloud && y <= lclY + 12) return isDark ? 'rgba(241, 245, 249, 0.92)' : 'rgba(248, 250, 252, 0.96)';
      return isDark ? 'rgba(56, 189, 248, 0.88)' : 'rgba(2, 132, 199, 0.90)';
    }
    if (oro.hasRainShadow) return isDark ? 'rgba(251, 146, 60, 0.92)' : 'rgba(194, 65, 12, 0.92)';
    return isDark ? 'rgba(148, 163, 184, 0.78)' : 'rgba(71, 85, 105, 0.78)';
  };

  // Faint continuous guide tracks showing full streamline arc over the ridge
  for (let l = 0; l < laneOffsets.length; l += 1) {
    const off = laneOffsets[l];
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(51, 65, 85, 0.14)';
    ctx.lineWidth = 1.1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    for (let x = sceneX + 10; x <= sceneX + sceneW - 10; x += 8) {
      const y = Math.max(rect.y + 32, terrainYAt(x) - off);
      if (x === sceneX + 10) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Animated air-parcel arrows streaming smoothly along all 3 terrain-following ribbons!
  const airSpd = clamp(0.11 + oro.windSpeedMs * 0.012, 0.11, 0.42);
  ctx.lineCap = 'round';
  ctx.lineWidth = 2.0;
  for (let i = 0; i < ORO_FLOW_COUNT; i += 1) {
    const f = (oroFlowBuf[i * 3] + timeSec * airSpd) % 1;
    const lane = oroFlowBuf[i * 3 + 1] | 0;
    const off = laneOffsets[lane];
    const xH = sceneX + 12 + f * (sceneW - 24);
    const xT = Math.max(sceneX + 8, xH - 22);
    const yH = Math.max(rect.y + 32, terrainYAt(xH) - off);
    const yT = Math.max(rect.y + 32, terrainYAt(xT) - off);
    const col = flowColorAt(xH, yH);
    const alpha = Math.sin(clamp(f, 0, 1) * Math.PI);
    if (alpha < 0.10) continue;
    ctx.globalAlpha = clamp(alpha * 1.15, 0.12, 0.96);
    // Crisp contrast halo for light-mode white condensing streamlines
    if (!isDark && oro.hasCloud && xH < peakX && yH <= lclY + 12) {
      ctx.strokeStyle = 'rgba(3, 105, 161, 0.72)';
      ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(xT, yT);
      ctx.lineTo(xH, yH);
      ctx.stroke();
      ctx.lineWidth = 2.0;
    }
    ctx.strokeStyle = col;
    ctx.beginPath();
    ctx.moveTo(xT, yT);
    ctx.lineTo(xH, yH);
    const ang = Math.atan2(yH - yT, xH - xT);
    ctx.moveTo(xH - 5.2 * Math.cos(ang - 0.56), yH - 5.2 * Math.sin(ang - 0.56));
    ctx.lineTo(xH, yH);
    ctx.lineTo(xH - 5.2 * Math.cos(ang + 0.56), yH - 5.2 * Math.sin(ang + 0.56));
    ctx.stroke();

    // Small water-droplet halo inside moist condensation zone above LCL on windward side
    if (oro.hasCloud && xH > mLeftX && xH < peakX && yH <= lclY + 12) {
      ctx.fillStyle = isDark ? 'rgba(224, 242, 254, 0.72)' : 'rgba(2, 132, 199, 0.55)';
      ctx.beginPath();
      ctx.arc(xH, yH, 3.0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  const isCompactOroTitle = rect.w < 540;
  labelQueue.push({
    sx: rect.x + rect.w * 0.5,
    sy: rect.y + 14,
    text: isCompactOroTitle
      ? `ภูเขากั้นลม • สูง ${oro.mountainHeightKm.toFixed(1)} km • ลม ${oro.windSpeedMs} m/s`
      : `ภูเขากั้นลมและเขตเงาฝน • สูง ${oro.mountainHeightKm.toFixed(1)} km • ลม ${oro.windSpeedMs} m/s (แห้ง 9.8 / ชื้น 5.5 °C/km)`,
    opts: { tier: 'primary', fontSize: isCompactOroTitle ? 9.5 : 10.6, priority: 1 }
  });
  labelQueue.push({
    sx: (sceneX + oceanEndX) * 0.5,
    sy: baseY + 38,
    text: 'ไอน้ำระเหยจากทะเล',
    opts: { tier: 'primary', fontSize: 9.2, priority: 1 }
  });
  labelQueue.push({
    sx: oceanEndX + (peakX - oceanEndX) * 0.36,
    sy: baseY + 38,
    text: `รับลม ${oro.baseTempC.toFixed(0)}°C • RH ${oro.baseRhPct}%`,
    opts: { tier: 'primary', fontSize: 9.5, priority: 1 }
  });
  labelQueue.push({
    sx: peakX,
    sy: Math.max(rect.y + 32, peakY - 18),
    text: `ยอดเขา ${oro.summitTempC.toFixed(1)}°C${oro.summitTempC <= 0 ? ' (หิมะ)' : ''}`,
    opts: { tier: 'primary', fontSize: 9.8, priority: 1 }
  });
  labelQueue.push({
    sx: mRightX - 24,
    sy: baseY + 38,
    text: `${oro.hasRainShadow ? 'เขตเงาฝน (ลมอุ่นแห้ง)' : 'ด้านหลังเขา'} ${oro.leewardTempC.toFixed(1)}°C • RH ${oro.leewardRhPct}%`,
    opts: { tier: 'primary', fontSize: 9.5, priority: 1 }
  });
  if (showSec && oro.hasCloud && oro.rainRateMmHr > 0.2) {
    labelQueue.push({
      sx: mLeftX + (peakX - mLeftX) * 0.45,
      sy: Math.max(rect.y + 34, lclY - 46),
      text: `ฝนตกหน้ารับลม ${oro.rainRateMmHr.toFixed(1)} mm/hr`,
      opts: { tier: 'secondary', fontSize: 9.0, priority: 2 }
    });
  }
  void pal;
}

function drawAtmosphereIcons1C(ctx, px, pw, yOfKm, isDark, timeSec = 0) {
  const rx = px + pw * 0.80;
  const drift = Math.sin(timeSec * 0.7) * 5;
  // Troposphere (~9 km): small cloud + jet aircraft silhouette
  drawVolumetricCloud(ctx, px + pw * 0.68 + drift, yOfKm(5.5), 0.34, { isDark });
  ctx.save();
  ctx.translate(rx, yOfKm(10));
  ctx.fillStyle = isDark ? 'rgba(226, 232, 240, 0.72)' : 'rgba(30, 41, 59, 0.68)';
  ctx.beginPath();
  ctx.moveTo(12, 0);
  ctx.lineTo(-10, -2.5);
  ctx.lineTo(-12, -6);
  ctx.lineTo(-8, -2);
  ctx.lineTo(-2, -9);
  ctx.lineTo(1, -2);
  ctx.lineTo(-2, 4);
  ctx.lineTo(-10, 2);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Stratosphere (~24 km): weather balloon
  const bx = px + pw * 0.72;
  const by = yOfKm(26);
  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.55)' : 'rgba(30, 41, 59, 0.55)';
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(bx, by + 6);
  ctx.lineTo(bx, by + 13);
  ctx.stroke();
  ctx.fillStyle = isDark ? '#e2e8f0' : '#475569';
  ctx.beginPath();
  ctx.arc(bx, by, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(bx - 2.5, by + 13, 5, 4);
  ctx.restore();

  // Mesosphere (~70 km): glowing diagonal meteor streak
  const mx = px + pw * 0.76;
  const my = yOfKm(70);
  ctx.save();
  const mg = ctx.createLinearGradient(mx - 26, my - 12, mx + 8, my + 6);
  mg.addColorStop(0, 'rgba(251, 191, 36, 0)');
  mg.addColorStop(0.75, 'rgba(251, 191, 36, 0.85)');
  mg.addColorStop(1, isDark ? '#fef08a' : '#d97706');
  ctx.strokeStyle = mg;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(mx - 26, my - 12);
  ctx.lineTo(mx + 8, my + 6);
  ctx.stroke();
  ctx.fillStyle = isDark ? '#fef08a' : '#d97706';
  ctx.beginPath();
  ctx.arc(mx + 8, my + 6, 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Near-space aurora band (~104 km) clear of temperature curve (no unrealistic 113 km LEO satellite!)
  const ay = yOfKm(104);
  const pulse = 0.28 + 0.14 * Math.sin(timeSec * 1.8);
  ctx.save();
  const ag = ctx.createLinearGradient(px + pw * 0.44, ay, px + pw * 0.74, ay);
  ag.addColorStop(0, 'rgba(52, 211, 153, 0)');
  ag.addColorStop(0.35, `rgba(52, 211, 153, ${pulse.toFixed(3)})`);
  ag.addColorStop(0.7, `rgba(167, 139, 250, ${(pulse * 0.92).toFixed(3)})`);
  ag.addColorStop(1, 'rgba(167, 139, 250, 0)');
  ctx.strokeStyle = ag;
  ctx.lineWidth = 9;
  ctx.beginPath();
  ctx.moveTo(px + pw * 0.44, ay + 2);
  ctx.bezierCurveTo(px + pw * 0.54, ay - 7 + Math.sin(timeSec * 1.4) * 3, px + pw * 0.64, ay + 7 - Math.sin(timeSec * 1.4) * 3, px + pw * 0.74, ay - 2);
  ctx.stroke();
  ctx.restore();
}

function renderSubView1C(ctx, rect, state, timeSec, layoutOpts, labelQueue) {
  const isDark = layoutOpts.isDark !== false;
  const pal = getCleanLabelColors(isDark);
  const showSec = Boolean(state.layers?.showSecondaryLabels);
  const ozonePct = clamp(state.ozonePct ?? 100, 0, 150);
  const atmoLatDeg = clamp(state.atmoLatDeg ?? 45, 0, 90);
  const atmoOpts = { ozonePct, latDeg: atmoLatDeg };
  const tropoH = clamp(16 - (atmoLatDeg / 90) * 8, 8, 16);

  const padL = rect.w < 460 ? 48 : 66;
  const padR = rect.w < 460 ? 22 : 126;
  const padT = 22;
  const padB = rect.w >= 540 ? 54 : 36;
  const px = rect.x + padL;
  const py = rect.y + padT;
  const pw = Math.max(120, rect.w - padL - padR);
  const ph = Math.max(120, rect.h - padT - padB);

  const yOfKm = (km) => py + ph - (clamp(km, 0, 120) / 120) * ph;
  const xOfTemp = (t) => px + ((clamp(t, -100, 200) + 100) / 300) * pw;

  // Continuous sky-to-space vertical gradient backdrop
  const skyGrad = ctx.createLinearGradient(0, py, 0, py + ph);
  if (isDark) {
    skyGrad.addColorStop(0, 'rgba(30, 27, 75, 0.45)');
    skyGrad.addColorStop(0.35, 'rgba(30, 58, 138, 0.25)');
    skyGrad.addColorStop(0.72, 'rgba(14, 116, 144, 0.24)');
    skyGrad.addColorStop(1, 'rgba(5, 150, 105, 0.24)');
  } else {
    skyGrad.addColorStop(0, 'rgba(148, 163, 184, 0.28)');
    skyGrad.addColorStop(0.4, 'rgba(125, 211, 252, 0.22)');
    skyGrad.addColorStop(0.78, 'rgba(56, 189, 248, 0.26)');
    skyGrad.addColorStop(1, 'rgba(16, 185, 129, 0.20)');
  }
  ctx.fillStyle = skyGrad;
  ctx.fillRect(px, py, pw, ph);

  // Uniform 40°C vertical temperature gridlines
  ctx.save();
  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.12)';
  ctx.lineWidth = 0.8;
  for (const t of [-80, -40, 0, 40, 80, 120, 160]) {
    const gx = xOfTemp(t);
    ctx.beginPath();
    ctx.moveTo(gx, py);
    ctx.lineTo(gx, py + ph);
    ctx.stroke();
  }
  ctx.restore();

  const layerBounds = [
    { nameTh: 'โทรโพสเฟียร์', minKm: 0, maxKm: tropoH },
    { nameTh: 'สตราโตสเฟียร์', minKm: tropoH, maxKm: 50 },
    { nameTh: 'มีโซสเฟียร์', minKm: 50, maxKm: 85 },
    { nameTh: 'เทอร์โมสเฟียร์', minKm: 85, maxKm: 120 }
  ];
  for (const lay of layerBounds) {
    const yTop = yOfKm(lay.maxKm);
    const yBot = yOfKm(lay.minKm);
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(15, 23, 42, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(px, yTop);
    ctx.lineTo(px + pw, yTop);
    ctx.stroke();

    labelQueue.push({
      sx: rect.w < 460 ? px + pw - 8 : px + pw + 8,
      sy: (yTop + yBot) / 2,
      text: lay.nameTh,
      opts: { tier: 'secondary', fontSize: 10, priority: 2, align: rect.w < 460 ? 'right' : 'left' }
    });
  }

  // Feathered ozone layer glow (20–35 km) scaled by ozonePct with gentle UV-absorption shimmer
  const ozAlpha = clamp(ozonePct / 100, 0, 1.5) * 0.24 * (1 + 0.14 * Math.sin(timeSec * 1.4));
  if (ozAlpha > 0.01) {
    const ozG = ctx.createLinearGradient(0, yOfKm(35), 0, yOfKm(20));
    ozG.addColorStop(0, 'rgba(56, 189, 248, 0)');
    ozG.addColorStop(0.5, isDark ? `rgba(56, 189, 248, ${ozAlpha.toFixed(3)})` : `rgba(2, 132, 199, ${(ozAlpha * 0.85).toFixed(3)})`);
    ozG.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = ozG;
    ctx.fillRect(px, yOfKm(35), pw, yOfKm(20) - yOfKm(35));
  }

  if (showSec) {
    labelQueue.push({ sx: px + pw * 0.22, sy: yOfKm(27.5), text: `ชั้นโอโซน (${ozonePct}%)`, opts: { tier: 'secondary', fontSize: 9.2, priority: 2 } });
    labelQueue.push({ sx: px + pw * 0.12, sy: yOfKm(tropoH) - 7, text: `โทรโพพอส (${tropoH.toFixed(0)} km)`, opts: { tier: 'secondary', fontSize: 8.6, align: 'left', priority: 3 } });
    labelQueue.push({ sx: px + pw * 0.12, sy: yOfKm(50) - 7, text: 'สตราโตพอส', opts: { tier: 'secondary', fontSize: 8.6, align: 'left', priority: 3 } });
    labelQueue.push({ sx: px + pw * 0.26, sy: yOfKm(85) + 9, text: 'มีโซพอส', opts: { tier: 'secondary', fontSize: 8.6, align: 'left', priority: 3 } });
  }

  if (rect.w >= 340) {
    drawAtmosphereIcons1C(ctx, px, pw, yOfKm, isDark, timeSec);
  }

  // Homosphere / Heterosphere 90 km dashed boundary
  const y90 = yOfKm(HOMOSPHERE_TOP_KM);
  ctx.save();
  ctx.setLineDash([6, 4]);
  ctx.strokeStyle = isDark ? pal.itcz : '#b45309';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(px, y90);
  ctx.lineTo(px + pw, y90);
  ctx.stroke();
  ctx.restore();
  labelQueue.push({
    sx: px + pw * 0.44,
    sy: y90 - 11,
    text: '90 km รอยต่อโฮโมสเฟียร์ / เฮเทอโรสเฟียร์',
    opts: { tier: 'primary', fontSize: 9.4, priority: 1 }
  });

  // Axes
  ctx.strokeStyle = isDark ? 'rgba(226,232,240,0.4)' : 'rgba(15,23,42,0.4)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(px, py);
  ctx.lineTo(px, py + ph);
  ctx.lineTo(px + pw, py + ph);
  ctx.stroke();

  for (const km of [0, 20, 40, 60, 80, 100, 120]) {
    const yy = yOfKm(km);
    labelQueue.push({ sx: px - 8, sy: yy, text: `${km} km`, opts: { tier: 'secondary', fontSize: 9, priority: 2, align: 'right' } });
  }
  for (const t of [-80, -40, 0, 40, 80, 120, 160]) {
    labelQueue.push({ sx: xOfTemp(t), sy: py + ph + 14, text: `${t}°C`, opts: { tier: 'secondary', fontSize: 9, priority: 2 } });
  }

  // Dashed standard atmosphere reference curve (100% ozone, 45° lat)
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.46)' : 'rgba(71,85,105,0.46)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  for (let km = 0; km <= 120; km += 2) {
    const xx = xOfTemp(computeAtmosphereTemperatureC(km));
    const yy = yOfKm(km);
    if (km === 0) ctx.moveTo(xx, yy);
    else ctx.lineTo(xx, yy);
  }
  ctx.stroke();
  ctx.restore();

  // Live temperature curve
  ctx.save();
  ctx.strokeStyle = isDark ? '#fb7185' : '#e11d48';
  ctx.lineWidth = 2.6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  for (let km = 0; km <= 120; km += 2) {
    const xx = xOfTemp(computeAtmosphereTemperatureC(km, atmoOpts));
    const yy = yOfKm(km);
    if (km === 0) ctx.moveTo(xx, yy);
    else ctx.lineTo(xx, yy);
  }
  ctx.stroke();
  ctx.restore();

  // Interactive probe altitude dot + axis crosshairs + live pressure hPa readout
  const pKm = clamp(state.probeAltKm ?? 28, 0, 120);
  const pTemp = computeAtmosphereTemperatureC(pKm, atmoOpts);
  const pHpa = computeAtmospherePressureHpa(pKm);
  const pLay = getAtmosphereLayerAt(pKm, atmoOpts);
  const dotX = xOfTemp(pTemp);
  const dotY = yOfKm(pKm);
  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = isDark ? 'rgba(52,211,153,0.42)' : 'rgba(5,150,105,0.42)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(px, dotY);
  ctx.lineTo(dotX, dotY);
  ctx.lineTo(dotX, py + ph);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = pal.accent;
  ctx.beginPath();
  ctx.arc(dotX, dotY, 4.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Keep 85 km probe label clearly below the 90 km dashed line
  const probeLblY = Math.abs(pKm - 90) < 9 ? (pKm < 90 ? y90 + 18 : y90 - 24) : dotY - 12;
  labelQueue.push({
    sx: dotX + (dotX > px + pw * 0.62 ? -16 : 16),
    sy: probeLblY,
    text: `${pKm.toFixed(0)} km • ${pTemp.toFixed(0)}°C • ${pHpa} hPa (${pLay.nameTh})`,
    opts: { tier: 'primary', fontSize: 9.6, priority: 1, align: dotX > px + pw * 0.62 ? 'right' : 'left', leaderFrom: { sx: dotX, sy: dotY } }
  });
}

export function renderMode1Radiation(ctx, rect, state, timeSec = 0, layoutOpts = {}) {
  const isDark = layoutOpts.isDark !== false;
  const labelQueue = [];
  const sub = state.mode1SubView || '1A';

  if (sub === '1B') {
    renderSubView1B(ctx, rect, state, timeSec, layoutOpts, labelQueue);
  } else if (sub === '1D') {
    renderSubView1D(ctx, rect, state, timeSec, layoutOpts, labelQueue);
  } else if (sub === '1C') {
    renderSubView1C(ctx, rect, state, timeSec, layoutOpts, labelQueue);
  } else {
    renderSubView1A(ctx, rect, state, timeSec, layoutOpts, labelQueue);
  }

  const bounds = { minX: rect.x + 8, maxX: rect.x + rect.w - 8, minY: rect.y + 8, maxY: rect.y + rect.h - 8, width: rect.x + rect.w, height: rect.y + rect.h };
  flushCleanLabels(ctx, labelQueue, bounds, {
    isDark,
    minGap: 4,
    dropSecondary: rect.w <= 640
  });
}

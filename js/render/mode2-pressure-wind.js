/**
 * Mode 2 Canvas Renderer (v9 — Smooth Rounded Convection Loop, Parallel PGF=CF & Clean Gradient Storms):
 *   2A: Thermal Circulation with exact arc-length continuous rounded-rectangle loop ribbons:
 *       - cities: 3D translucent expanding/contracting Air Columns + clear-sky subsidence cue (no Sun over cold city!)
 *       - coast: sloped sandy beach, rippling depth-graded ocean, campfire logs & curling smoke, sun/moon sky
 *       - monsoon: continent (Asia/North) + Indian Ocean (South) cross-section (no cloud over cold winter H!)
 *   2B: Straight parallel isobars for PGF = CF (true Geostrophic Wind, single & dual NH vs SH!)
 *       + circular isobars for Surface (3-force balance) & Upper Gradient Wind (solved quadratic, CF > 0!)
 * Zero Pill-Badge Rule & Zero per-frame allocations.
 */

import {
  computeThermalCirculation,
  computeWindForces,
  sampleIsobarFieldVelocity
} from '../core/physics-wind.js?v=50';
import { clamp } from '../core/physics-radiation.js?v=50';
import {
  drawArrow2D,
  flushCleanLabels,
  getCleanLabelColors,
  drawVolumetricCloud,
  drawWaveWaterBody,
  drawSunDisc,
  drawCrescentMoonAndStars,
  drawTreeDetailed
} from './canvas-labels.js?v=50';
import { StreamlineField2D } from '../../share/realworld/flow-streamlines.js?v=10';
import { renderLocalWindDiorama3D } from '../../share/realworld/stability-diorama-engine.js?v=10';
import {
  renderThermalCitiesDiorama3D,
  renderMonsoonSectionDiorama3D,
  renderIsobarForcesDiorama3D
} from './diorama-mode2-3d.js?v=50';

const vortexFlowNH = new StreamlineField2D(420, 5);
const vortexFlowSH = new StreamlineField2D(420, 5);

// Pre-allocated Float32Array wind particle buffers (area-uniform independent distribution: [dx, dy, life])
const WIND_COUNT = 72;
const windBuf = new Float32Array(WIND_COUNT * 3);
const windBufSH = new Float32Array(WIND_COUNT * 3);
function resetWindParticle(buf, i, lifeSeed = 0) {
  const ang = (i * 2.3999632297 + lifeSeed * 1.13) % (Math.PI * 2);
  const rad = 0.22 + Math.sqrt((i * 0.7548776662) % 1) * 0.88;
  buf[i * 3] = Math.cos(ang) * rad;
  buf[i * 3 + 1] = Math.sin(ang) * rad;
  buf[i * 3 + 2] = lifeSeed;
}
for (let i = 0; i < WIND_COUNT; i += 1) {
  resetWindParticle(windBuf, i, (i * 0.371) % 1);
  resetWindParticle(windBufSH, i, ((i + 17) * 0.371) % 1);
}

// Pre-allocated convection-loop parcels for 2A (cities / coast / monsoon)
const CONV_COUNT = 18;
const convBuf = new Float32Array(CONV_COUNT);
for (let i = 0; i < CONV_COUNT; i += 1) convBuf[i] = i / CONV_COUNT;

// Exact arc-length parameterized closed rounded-rectangle loop (ZERO corner teleports!)
function sampleRoundedConvLoop(ph, xL, xR, yT, yB, rIn, goRight) {
  const w = Math.max(20, xR - xL);
  const h = Math.max(20, yB - yT);
  const r = Math.min(rIn, w * 0.28, h * 0.32);
  const horiz = Math.max(0, w - 2 * r);
  const vert = Math.max(0, h - 2 * r);
  const arc = 0.5 * Math.PI * r;
  const perim = 2 * (horiz + vert) + 4 * arc;
  // Walk CCW when goRight (bottom goes L->R, right rises, top goes R->L, left sinks)
  const p = ((ph % 1) + 1) % 1;
  let d = p * perim;
  let x = xL + r;
  let y = yB;
  let col = '#38bdf8';

  if (d < horiz) {
    x = xL + r + d; y = yB; col = '#38bdf8';
  } else if ((d -= horiz) < arc) {
    const a = Math.PI * 0.5 - d / r;
    x = xR - r + Math.cos(a) * r; y = yB - r + Math.sin(a) * r; col = '#f87171';
  } else if ((d -= arc) < vert) {
    x = xR; y = yB - r - d; col = '#f87171';
  } else if ((d -= vert) < arc) {
    const a = -d / r;
    x = xR - r + Math.cos(a) * r; y = yT + r + Math.sin(a) * r; col = '#fb923c';
  } else if ((d -= arc) < horiz) {
    x = xR - r - d; y = yT; col = '#fb923c';
  } else if ((d -= horiz) < arc) {
    const a = -Math.PI * 0.5 - d / r;
    x = xL + r + Math.cos(a) * r; y = yT + r + Math.sin(a) * r; col = '#60a5fa';
  } else if ((d -= arc) < vert) {
    x = xL; y = yT + r + d; col = '#60a5fa';
  } else {
    d -= vert;
    const a = Math.PI - d / r;
    x = xL + r + Math.cos(a) * r; y = yB - r + Math.sin(a) * r; col = '#38bdf8';
  }

  if (!goRight) {
    x = xL + xR - x; // horizontal mirror so bottom always flows H -> L
  }
  return { x, y, col };
}

// Pre-allocated smoke puffs for coastal campfire
const SMOKE_COUNT = 22;
const smokeBuf = new Float32Array(SMOKE_COUNT);
for (let i = 0; i < SMOKE_COUNT; i += 1) smokeBuf[i] = i / SMOKE_COUNT;

function drawCitySkyline(ctx, cxPos, groundY, isWarm, isDark) {
  const baseCol = isWarm
    ? (isDark ? '#7c2d12' : '#9a3412')
    : (isDark ? '#1e3a5f' : '#334155');
  const winCol = isWarm ? 'rgba(253, 224, 71, 0.70)' : 'rgba(186, 230, 253, 0.58)';
  const specs = [
    [-28, 12, 22], [-15, 11, 34], [-3, 13, 44], [11, 11, 28], [23, 12, 18]
  ];
  ctx.save();
  for (const [ox, bw, bh] of specs) {
    const bx = cxPos + ox - bw / 2;
    const by = groundY - bh;
    ctx.fillStyle = baseCol;
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = winCol;
    for (let wy = by + 4; wy < groundY - 4; wy += 7) {
      for (let wx = bx + 2.5; wx < bx + bw - 3; wx += 4.5) {
        ctx.fillRect(wx, wy, 2.2, 3.2);
      }
    }
  }
  ctx.restore();
}

function drawAirColumn3D(ctx, cxPos, baseY, colW, colH, tempKind, isDark) {
  const x0 = cxPos - colW / 2;
  const y0 = baseY - colH;
  const dx = 14;
  const dy = -10;
  const isWarm = tempKind === 'warm';
  const isNeutral = tempKind === 'neutral';
  const frontFill = isNeutral
    ? (isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(100, 116, 139, 0.12)')
    : (isWarm
        ? (isDark ? 'rgba(249, 115, 22, 0.15)' : 'rgba(234, 88, 12, 0.14)')
        : (isDark ? 'rgba(56, 189, 248, 0.15)' : 'rgba(2, 132, 199, 0.14)'));
  const topFill = isNeutral
    ? (isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(100, 116, 139, 0.20)')
    : (isWarm
        ? (isDark ? 'rgba(251, 146, 60, 0.25)' : 'rgba(249, 115, 22, 0.24)')
        : (isDark ? 'rgba(125, 211, 252, 0.25)' : 'rgba(56, 189, 248, 0.23)'));
  const sideFill = isNeutral
    ? (isDark ? 'rgba(100, 116, 139, 0.16)' : 'rgba(71, 85, 105, 0.14)')
    : (isWarm
        ? (isDark ? 'rgba(194, 65, 12, 0.18)' : 'rgba(194, 65, 12, 0.14)')
        : (isDark ? 'rgba(3, 105, 161, 0.19)' : 'rgba(3, 105, 161, 0.14)'));
  const edge = isNeutral
    ? 'rgba(148, 163, 184, 0.30)'
    : (isWarm ? 'rgba(251, 146, 60, 0.32)' : 'rgba(56, 189, 248, 0.32)');

  ctx.save();
  ctx.lineWidth = 1.05;
  ctx.strokeStyle = edge;
  // Front face
  ctx.fillStyle = frontFill;
  ctx.fillRect(x0, y0, colW, colH);
  ctx.strokeRect(x0, y0, colW, colH);
  // 3D top face
  ctx.fillStyle = topFill;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x0 + dx, y0 + dy);
  ctx.lineTo(x0 + colW + dx, y0 + dy);
  ctx.lineTo(x0 + colW, y0);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // 3D right side face
  ctx.fillStyle = sideFill;
  ctx.beginPath();
  ctx.moveTo(x0 + colW, y0);
  ctx.lineTo(x0 + colW + dx, y0 + dy);
  ctx.lineTo(x0 + colW + dx, baseY + dy);
  ctx.lineTo(x0 + colW, baseY);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

function renderSubView2A(ctx, rect, state, dtSec, timeSec, layoutOpts, labelQueue) {
  const isDark = layoutOpts.isDark !== false;
  const pal = getCleanLabelColors(isDark);
  const showSec = Boolean(state.layers?.showSecondaryLabels);

  const info = computeThermalCirculation({
    subMode: state.windSubMode || 'cities',
    tempLeftC: state.tempLeftC ?? 22,
    tempRightC: state.tempRightC ?? 34,
    timeOfDay: state.coastTimeOfDay || 'day',
    season: state.monsoonSeason || 'summer',
    coastHour: state.coastHour,
    monsoonDeltaC: state.monsoonDeltaC,
    valleyHour: state.valleyHour,
    valleyTimeOfDay: state.valleyTimeOfDay || 'day'
  });

  // 3D Orbit Diorama paths for ALL 2A sub-modes (skipped in Diagram 2D mode)
  if (state.viewMode !== 'diagram') {
    const dioRect = { x: rect.x + 8, y: rect.y + 18, w: Math.max(120, rect.w - 16), h: Math.max(110, rect.h - 32) };
    if (info.subMode === 'coast' || info.subMode === 'valley') {
      const fullDioRect = { x: rect.x, y: rect.y, w: Math.max(120, rect.w), h: Math.max(110, rect.h) };
      const dio = renderLocalWindDiorama3D(ctx, fullDioRect, { ...info, localHour: info.localHour ?? info.coastHour ?? info.valleyHour }, layoutOpts.camera3d || {}, timeSec, { isDark, dpr: layoutOpts.dpr || 1 });
      if (dio.rendered) {
        const a = dio.anchors;
        labelQueue.push({
          sx: rect.x + rect.w * 0.5,
          sy: rect.y + 12,
          text: `${info.titleTh} • ลม ${info.windSpeedMs} m/s (ลากหมุน / ซูมได้)`,
          opts: { tier: 'primary', fontSize: 10.6, priority: 1 }
        });
        if (info.subMode === 'valley') {
          const minTopY = rect.y + 36;
          if (a.leftPeak?.visible) labelQueue.push({ sx: a.leftPeak.sx, sy: Math.max(minTopY, a.leftPeak.sy), text: `สันเขา ${info.leftTempC}°C (${info.leftSurfacePressure})`, opts: { color: info.leftSurfacePressure === 'L' ? pal.lowL : pal.highH, fontSize: 9.5, weight: '600', priority: 1 } });
          if (a.rightPeak?.visible) labelQueue.push({ sx: a.rightPeak.sx, sy: Math.max(minTopY + 18, a.rightPeak.sy + 14), text: `สันเขา ${info.leftTempC}°C (${info.leftSurfacePressure})`, opts: { color: info.leftSurfacePressure === 'L' ? pal.lowL : pal.highH, fontSize: 9.2, weight: '600', priority: 1 } });
          if (a.valleyFloor?.visible) labelQueue.push({ sx: a.valleyFloor.sx, sy: Math.max(minTopY, a.valleyFloor.sy), text: `หุบเขา ${info.rightTempC}°C (${info.rightSurfacePressure})`, opts: { color: info.rightSurfacePressure === 'L' ? pal.lowL : pal.highH, fontSize: 9.5, weight: '600', priority: 1 } });
          if (info.fogIntensity > 0.15 && a.fog?.visible) labelQueue.push({ sx: a.fog.sx, sy: Math.max(minTopY, a.fog.sy - 8), text: 'หมอกในหุบเขายามเช้ามืด', opts: { color: '#e0f2fe', haloColor: 'rgba(6,11,25,0.85)', fontSize: 9.4, weight: '600', priority: 1 } });
          if (info.ridgeCloudOpacity > 0.15 && a.leftCloud?.visible) labelQueue.push({ sx: a.leftCloud.sx, sy: Math.max(minTopY, a.leftCloud.sy - 12), text: 'เมฆเหนือสันเขา', opts: { tier: 'secondary', fontSize: 9.0, priority: 2 } });
        } else {
          if (a.land?.visible) labelQueue.push({ sx: a.land.sx, sy: a.land.sy, text: `พื้นดิน ${info.leftTempC}°C (${info.leftSurfacePressure})`, opts: { color: info.leftSurfacePressure === 'L' ? pal.lowL : pal.highH, fontSize: 9.5, weight: '600', priority: 1 } });
          if (a.sea?.visible) labelQueue.push({ sx: a.sea.sx, sy: a.sea.sy, text: `ทะเล ${info.rightTempC}°C (${info.rightSurfacePressure})`, opts: { color: info.rightSurfacePressure === 'L' ? pal.lowL : pal.highH, fontSize: 9.5, weight: '600', priority: 1 } });
          if (a.smoke?.visible) labelQueue.push({ sx: a.smoke.sx - 18, sy: Math.max(rect.y + 42, a.smoke.sy - 54), text: info.surfaceFlowDir === 0 ? 'ควันลอยตรง (ลมสงบ)' : (info.surfaceFlowDir < 0 ? 'ควันเอนเข้าฝั่ง' : 'ควันเอนออกทะเล'), opts: { tier: 'secondary', fontSize: 8.8, priority: 2 } });
        }
        return;
      }
    } else if (info.subMode === 'cities') {
      const dio = renderThermalCitiesDiorama3D(ctx, dioRect, info, layoutOpts.camera3d || {}, timeSec, { isDark, dpr: layoutOpts.dpr || 1 });
      if (dio.rendered) {
        const a = dio.anchors;
        labelQueue.push({
          sx: rect.x + rect.w * 0.5,
          sy: rect.y + 12,
          text: `${info.titleTh} • ลม ${info.windSpeedMs} m/s (ลากหมุน / ซูมได้)`,
          opts: { tier: 'primary', fontSize: 10.4, priority: 1 }
        });
        if (a.leftCity?.visible) labelQueue.push({ sx: a.leftCity.sx, sy: a.leftCity.sy + 10, text: `เมือง A ${info.leftTempC}°C (${info.leftSurfacePressure})`, opts: { color: info.leftSurfacePressure === 'L' ? pal.lowL : (info.leftSurfacePressure === 'H' ? pal.highH : pal.primary), fontSize: 9.5, weight: '600', priority: 1 } });
        if (a.rightCity?.visible) labelQueue.push({ sx: a.rightCity.sx, sy: a.rightCity.sy + 10, text: `เมือง B ${info.rightTempC}°C (${info.rightSurfacePressure})`, opts: { color: info.rightSurfacePressure === 'L' ? pal.lowL : (info.rightSurfacePressure === 'H' ? pal.highH : pal.primary), fontSize: 9.5, weight: '600', priority: 1 } });
        if (info.surfaceFlowDir !== 0 && a.leftTop?.visible && a.rightTop?.visible) {
          const leftWarm = info.leftSurfacePressure === 'L';
          labelQueue.push({ sx: a.leftTop.sx, sy: Math.max(rect.y + 36, a.leftTop.sy), text: leftWarm ? 'H บน (ขยายตัว)' : 'L บน (หดตัว)', opts: { color: leftWarm ? pal.highH : pal.lowL, fontSize: 8.8, weight: '600', priority: 2 } });
          labelQueue.push({ sx: a.rightTop.sx, sy: Math.max(rect.y + 36, a.rightTop.sy), text: leftWarm ? 'L บน (หดตัว)' : 'H บน (ขยายตัว)', opts: { color: leftWarm ? pal.lowL : pal.highH, fontSize: 8.8, weight: '600', priority: 2 } });
        }
        return;
      }
    } else if (info.subMode === 'monsoon') {
      const dio = renderMonsoonSectionDiorama3D(ctx, dioRect, info, layoutOpts.camera3d || {}, timeSec, { isDark, dpr: layoutOpts.dpr || 1 });
      if (dio.rendered) {
        const a = dio.anchors;
        labelQueue.push({
          sx: rect.x + rect.w * 0.5,
          sy: rect.y + 12,
          text: `${info.titleTh} • ลม ${info.windSpeedMs} m/s (ลากหมุน / ซูมได้)`,
          opts: { tier: 'primary', fontSize: 10.4, priority: 1 }
        });
        if (a.land?.visible) labelQueue.push({ sx: a.land.sx, sy: a.land.sy + 12, text: `ทวีปเอเชีย ${info.leftTempC}°C (${info.leftSurfacePressure})`, opts: { color: info.leftSurfacePressure === 'L' ? pal.lowL : (info.leftSurfacePressure === 'H' ? pal.highH : pal.primary), fontSize: 9.4, weight: '600', priority: 1 } });
        if (a.sea?.visible) labelQueue.push({ sx: a.sea.sx, sy: a.sea.sy + 12, text: `มหาสมุทรอินเดีย ${info.rightTempC}°C (${info.rightSurfacePressure})`, opts: { color: info.rightSurfacePressure === 'L' ? pal.lowL : (info.rightSurfacePressure === 'H' ? pal.highH : pal.primary), fontSize: 9.4, weight: '600', priority: 1 } });
        return;
      }
    }
  }

  const groundY = rect.y + rect.h * 0.72;
  const topFlowY = rect.y + rect.h * 0.24;
  const leftX = rect.x + rect.w * 0.27;
  const rightX = rect.x + rect.w * 0.73;

  ctx.save();
  if (info.subMode === 'valley') {
    const boxBot = Math.max(groundY + 34, rect.y + rect.h - 10);
    const isDay = info.valleyTimeOfDay === 'day' || info.surfaceFlowDir > 0;
    const isNight = info.valleyTimeOfDay === 'night' || info.surfaceFlowDir < 0;
    const ridgeLeftX = rect.x + rect.w * 0.17;
    const ridgeRightX = rect.x + rect.w * 0.83;
    const valleyMidX = rect.x + rect.w * 0.50;
    const ridgeY = groundY - 82;
    const floorY = groundY + 4;

    // Twin curved mountain ridges flanking central valley floor (zero triangles!)
    const mtnG = ctx.createLinearGradient(0, ridgeY, 0, boxBot);
    mtnG.addColorStop(0, isDark ? '#334155' : '#64748b');
    mtnG.addColorStop(0.28, isDark ? '#1e3a2f' : '#15803d');
    mtnG.addColorStop(1, isDark ? '#0f291e' : '#14532d');
    ctx.fillStyle = mtnG;
    ctx.beginPath();
    ctx.moveTo(rect.x + 12, boxBot);
    ctx.lineTo(rect.x + 12, groundY - 62);
    ctx.bezierCurveTo(rect.x + rect.w * 0.16, groundY - 100, rect.x + rect.w * 0.34, groundY - 8, valleyMidX, floorY);
    ctx.bezierCurveTo(rect.x + rect.w * 0.66, groundY - 8, rect.x + rect.w * 0.84, groundY - 100, rect.x + rect.w - 12, groundY - 62);
    ctx.lineTo(rect.x + rect.w - 12, boxBot);
    ctx.closePath();
    ctx.fill();

    // Valley floor stream cue
    ctx.fillStyle = isDark ? 'rgba(56, 189, 248, 0.55)' : 'rgba(14, 165, 233, 0.68)';
    ctx.beginPath();
    ctx.ellipse(valleyMidX, floorY + 2, Math.max(20, rect.w * 0.055), 5.5, 0, 0, Math.PI * 2);
    ctx.fill();

    if (isDay) {
      drawVolumetricCloud(ctx, ridgeLeftX, topFlowY, 0.82, { isDark, storm: false });
      drawVolumetricCloud(ctx, ridgeRightX, topFlowY, 0.82, { isDark, storm: false });
      // Upslope daytime Valley Breeze along both flanks
      drawArrow2D(ctx, rect.x + rect.w * 0.42, floorY - 8, rect.x + rect.w * 0.22, groundY - 70, '#f97316', 2.8, null, 9);
      drawArrow2D(ctx, rect.x + rect.w * 0.58, floorY - 8, rect.x + rect.w * 0.78, groundY - 70, '#f97316', 2.8, null, 9);
      // Warm air rising over both ridges
      drawArrow2D(ctx, ridgeLeftX, ridgeY - 6, ridgeLeftX, topFlowY + 24, pal.lowL, 2.2, null, 8);
      drawArrow2D(ctx, ridgeRightX, ridgeY - 6, ridgeRightX, topFlowY + 24, pal.lowL, 2.2, null, 8);
      // Upper return flowing inward toward valley center & sinking down
      drawArrow2D(ctx, ridgeLeftX + 26, topFlowY + 14, valleyMidX - 10, topFlowY + 14, isDark ? '#fb923c' : '#c2410c', 1.9, [5, 4], 7.5);
      drawArrow2D(ctx, ridgeRightX - 26, topFlowY + 14, valleyMidX + 10, topFlowY + 14, isDark ? '#fb923c' : '#c2410c', 1.9, [5, 4], 7.5);
      drawArrow2D(ctx, valleyMidX, topFlowY + 26, valleyMidX, floorY - 24, pal.highH, 2.3, null, 8);

      labelQueue.push({ sx: ridgeLeftX, sy: ridgeY - 12, text: 'L', opts: { color: pal.lowL, fontSize: 18, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
      labelQueue.push({ sx: ridgeRightX, sy: ridgeY - 12, text: 'L', opts: { color: pal.lowL, fontSize: 18, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
      labelQueue.push({ sx: valleyMidX, sy: floorY - 14, text: 'H', opts: { color: pal.highH, fontSize: 18, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
      labelQueue.push({ sx: valleyMidX, sy: topFlowY - 2, text: 'อากาศชั้นบนไหลกลับเข้ากลางหุบเขา', opts: { tier: 'secondary', fontSize: 9.0, priority: 2 } });
    } else if (isNight) {
      // Cold-air pool fog settling on valley floor
      ctx.fillStyle = isDark ? 'rgba(203, 213, 225, 0.34)' : 'rgba(241, 245, 249, 0.72)';
      ctx.beginPath();
      ctx.ellipse(valleyMidX, floorY - 10, rect.w * 0.21, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      // Downslope nighttime Mountain Breeze (katabatic flow into valley floor)
      drawArrow2D(ctx, rect.x + rect.w * 0.22, groundY - 70, rect.x + rect.w * 0.42, floorY - 10, '#0284c7', 2.8, null, 9);
      drawArrow2D(ctx, rect.x + rect.w * 0.78, groundY - 70, rect.x + rect.w * 0.58, floorY - 10, '#0284c7', 2.8, null, 9);
      // Weak central uplift from converging cold pool
      drawArrow2D(ctx, valleyMidX, floorY - 26, valleyMidX, topFlowY + 26, pal.lowL, 2.0, [5, 4], 7.5);
      drawArrow2D(ctx, valleyMidX - 10, topFlowY + 14, ridgeLeftX + 22, topFlowY + 14, isDark ? '#93c5fd' : '#1d4ed8', 1.8, [5, 4], 7.5);
      drawArrow2D(ctx, valleyMidX + 10, topFlowY + 14, ridgeRightX - 22, topFlowY + 14, isDark ? '#93c5fd' : '#1d4ed8', 1.8, [5, 4], 7.5);

      labelQueue.push({ sx: ridgeLeftX, sy: ridgeY - 12, text: 'H', opts: { color: pal.highH, fontSize: 18, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
      labelQueue.push({ sx: ridgeRightX, sy: ridgeY - 12, text: 'H', opts: { color: pal.highH, fontSize: 18, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
      labelQueue.push({ sx: valleyMidX, sy: floorY - 14, text: 'L', opts: { color: pal.lowL, fontSize: 18, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
      labelQueue.push({ sx: valleyMidX, sy: topFlowY - 2, text: 'แอ่งอากาศเย็นสะสมก้นหุบเขา', opts: { tier: 'secondary', fontSize: 9.0, priority: 2 } });
    } else {
      labelQueue.push({ sx: valleyMidX, sy: floorY - 24, text: 'อากาศสมดุล (ลมสงบ)', opts: { tier: 'secondary', fontSize: 9.8, priority: 1 } });
    }

    labelQueue.push({
      sx: valleyMidX,
      sy: rect.y + 14,
      text: `${info.titleTh} • ลม ${info.windSpeedMs.toFixed(1)} m/s`,
      opts: { tier: 'primary', fontSize: 10.6, priority: 1 }
    });
    const tempLblOpts = {
      color: '#f8fafc',
      haloColor: 'rgba(15, 23, 42, 0.88)',
      haloWidth: 3.2,
      fontSize: 9.8,
      weight: '600',
      priority: 1
    };
    labelQueue.push({
      sx: ridgeLeftX + 12,
      sy: Math.min(boxBot - 16, groundY + 26),
      text: `สันเขา ${info.leftTempC}°C`,
      opts: tempLblOpts
    });
    labelQueue.push({
      sx: ridgeRightX - 12,
      sy: Math.min(boxBot - 16, groundY + 26),
      text: `สันเขา ${info.leftTempC}°C`,
      opts: tempLblOpts
    });
    labelQueue.push({
      sx: valleyMidX,
      sy: Math.min(boxBot - 16, groundY + 26),
      text: `ก้นหุบเขา ${info.rightTempC}°C`,
      opts: tempLblOpts
    });
    ctx.restore();
    return;
  } else if (info.subMode === 'coast') {
    const shoreX = rect.x + rect.w * 0.50;
    const hr = info.coastHour ?? (info.timeOfDay === 'night' ? 2 : 14);
    const isDaySky = hr >= 6 && hr <= 18;
    const isDay = info.timeOfDay === 'day';
    const boxBot = Math.max(groundY + 34, rect.y + rect.h - 10);

    // Sky Sun/Moon arc moving smoothly across 24-hour cycle!
    const skyFrac = isDaySky ? (hr - 6) / 12 : ((hr < 6 ? hr + 6 : hr - 18) / 12);
    const bodyX = rect.x + rect.w * (0.18 + skyFrac * 0.64);
    const bodyY = rect.y + 42 + (1 - Math.sin(skyFrac * Math.PI)) * 34;
    if (isDaySky) drawSunDisc(ctx, bodyX, bodyY, 15, isDark);
    else drawCrescentMoonAndStars(ctx, bodyX, bodyY, 12, isDark);

    // Cumulus cloud over active warm rising column
    if (info.surfaceFlowDir !== 0) {
      drawVolumetricCloud(ctx, info.surfaceFlowDir < 0 ? leftX : rightX, topFlowY - 6, 0.85, { isDark, storm: false });
    }

    // Rippling depth-graded ocean (right half)
    const og = ctx.createLinearGradient(0, groundY, 0, boxBot);
    if (isDay) {
      og.addColorStop(0, '#0ea5e9');
      og.addColorStop(0.35, '#0284c7');
      og.addColorStop(1, '#0c4a6e');
    } else {
      og.addColorStop(0, '#1e40af');
      og.addColorStop(0.45, '#1e3a8a');
      og.addColorStop(1, '#0f172a');
    }
    drawWaveWaterBody(ctx, shoreX - 18, groundY + 3, rect.x + rect.w - 12, groundY + 3, boxBot, {
      waveAmp: 2.8,
      waveFreq: 0.055,
      wavePhase: timeSec * 1.5,
      fillStyle: og,
      crestColor: isDay ? 'rgba(224, 242, 254, 0.72)' : 'rgba(148, 163, 184, 0.40)'
    });

    // Gently sloping sandy beach (left half)
    const sandG = ctx.createLinearGradient(0, groundY - 8, 0, boxBot);
    if (isDay) {
      sandG.addColorStop(0, '#fde68a');
      sandG.addColorStop(0.35, '#eab308');
      sandG.addColorStop(1, '#92400e');
    } else {
      sandG.addColorStop(0, '#78716c');
      sandG.addColorStop(0.4, '#57534e');
      sandG.addColorStop(1, '#292524');
    }
    ctx.fillStyle = sandG;
    ctx.beginPath();
    ctx.moveTo(rect.x + 12, boxBot);
    ctx.lineTo(rect.x + 12, groundY - 6);
    ctx.quadraticCurveTo(shoreX - 60, groundY - 10, shoreX - 6, groundY + 2);
    ctx.lineTo(shoreX + 26, boxBot);
    ctx.closePath();
    ctx.fill();

    // Coastal trees behind the beach
    drawTreeDetailed(ctx, rect.x + 42, groundY - 4, 0.92, isDay ? '#22c55e' : '#14532d', '#064e3b', '#5c2d16');
    drawTreeDetailed(ctx, rect.x + 68, groundY - 5, 0.76, isDay ? '#16a34a' : '#14532d', '#064e3b', '#5c2d16');

    // Campfire with crossed logs, layered flame & soft billowing smoke
    const fireX = shoreX - Math.min(72, rect.w * 0.14);
    const fireY = groundY - 3;
    ctx.strokeStyle = '#78350f';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(fireX - 10, fireY + 2);
    ctx.lineTo(fireX + 10, fireY - 4);
    ctx.moveTo(fireX + 10, fireY + 2);
    ctx.lineTo(fireX - 10, fireY - 4);
    ctx.stroke();

    ctx.fillStyle = '#ea580c';
    ctx.beginPath();
    ctx.moveTo(fireX - 8, fireY);
    ctx.quadraticCurveTo(fireX - 4, fireY - 16, fireX, fireY - 21);
    ctx.quadraticCurveTo(fireX + 4, fireY - 16, fireX + 8, fireY);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(fireX - 4, fireY);
    ctx.quadraticCurveTo(fireX - 2, fireY - 9, fireX, fireY - 13);
    ctx.quadraticCurveTo(fireX + 2, fireY - 9, fireX + 4, fireY);
    ctx.closePath();
    ctx.fill();

    const smokeDir = info.surfaceFlowDir < 0 ? -1 : 1;
    for (let i = 0; i < SMOKE_COUNT; i += 1) {
      const life = (smokeBuf[i] + timeSec * 0.22) % 1;
      const sx = fireX + smokeDir * life * Math.min(115, rect.w * 0.24);
      const sy = fireY - 18 - life * 58 + Math.sin(life * 8 + i) * 4;
      const sr = 4.5 + life * 11;
      ctx.fillStyle = isDark
        ? `rgba(203, 213, 225, ${(1 - life) * 0.34})`
        : `rgba(71, 85, 105, ${(1 - life) * 0.28})`;
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    labelQueue.push({
      sx: fireX,
      sy: groundY + 24,
      text: info.surfaceFlowDir === 0 ? 'ควันลอยตรง (ลมสงบ)' : (isDay ? 'ควันเอนเข้าฝั่ง' : 'ควันเอนออกทะเล'),
      opts: { tier: 'secondary', fontSize: 9.5, priority: 2 }
    });
  } else if (info.subMode === 'monsoon') {
    // Dedicated Asian Continent + Indian Ocean cross-section (ZERO misleading Sun over cool ocean H!)
    const coastX = rect.x + rect.w * 0.50;
    const boxBot = Math.max(groundY + 36, rect.y + rect.h - 10);
    const isSummer = info.leftSurfacePressure === 'L';
    const isTrans = info.surfaceFlowDir === 0;

    // Ocean basin (right half)
    const og = ctx.createLinearGradient(0, groundY, 0, boxBot);
    og.addColorStop(0, '#0ea5e9');
    og.addColorStop(0.42, '#0369a1');
    og.addColorStop(1, '#082f49');
    drawWaveWaterBody(ctx, coastX - 12, groundY + 3, rect.x + rect.w - 12, groundY + 3, boxBot, {
      waveAmp: 2.8,
      waveFreq: 0.055,
      wavePhase: timeSec * 1.4,
      fillStyle: og,
      crestColor: 'rgba(224, 242, 254, 0.62)'
    });

    // Asian landmass & Himalayan silhouette (left half)
    const landG = ctx.createLinearGradient(0, groundY - 40, 0, boxBot);
    landG.addColorStop(0, isSummer ? '#15803d' : '#a16207');
    landG.addColorStop(0.32, isDark ? '#475569' : '#78716c');
    landG.addColorStop(1, isDark ? '#1e293b' : '#57534e');
    ctx.fillStyle = landG;
    ctx.beginPath();
    ctx.moveTo(rect.x + 12, boxBot);
    ctx.lineTo(rect.x + 12, groundY - 12);
    ctx.lineTo(rect.x + 56, groundY - 38);
    ctx.lineTo(rect.x + 92, groundY - 16);
    ctx.lineTo(rect.x + 132, groundY - 46);
    ctx.lineTo(rect.x + 172, groundY - 12);
    ctx.lineTo(coastX - 14, groundY - 4);
    ctx.lineTo(coastX + 20, boxBot);
    ctx.closePath();
    ctx.fill();

    // Volumetric rain clouds strictly over warm rising L side (no bright Sun over cool ocean H!)
    if (!isTrans) {
      const cloudX = isSummer ? leftX : rightX;
      drawVolumetricCloud(ctx, cloudX, topFlowY - 2, 1.12, { isDark, storm: true });
      const coolX = isSummer ? rightX : leftX;
      labelQueue.push({
        sx: coolX,
        sy: Math.max(rect.y + 34, topFlowY - 30),
        text: isSummer ? 'อากาศจมตัว (H)' : 'ฟ้าโปร่ง (มวลอากาศเย็นจมตัว)',
        opts: { color: pal.highH, fontSize: 8.6, weight: '600', priority: 2 }
      });
    }
    labelQueue.push({
      sx: rect.x + rect.w * 0.5,
      sy: rect.y + 34,
      text: 'เหนือ (ทวีปเอเชีย) ←  → ใต้ (มหาสมุทรอินเดีย)',
      opts: { tier: 'secondary', fontSize: 8.6, priority: 2 }
    });
  } else {
    // 2 Cities with 3D expanding/contracting Air Columns (Handout p. 15) & lit skylines
    const maxColH = Math.max(66, groundY - topFlowY - 22);
    const colW = clamp(rect.w * 0.12, 46, 84);
    const hLeft = clamp(maxColH * (0.64 + (info.leftTempC - 22) * 0.015), maxColH * 0.44, maxColH * 1.04);
    const hRight = clamp(maxColH * (0.64 + (info.rightTempC - 22) * 0.015), maxColH * 0.44, maxColH * 1.04);
    const isNeutral2A = info.surfaceFlowDir === 0;
    const leftKind = isNeutral2A ? 'neutral' : (info.leftTempC >= info.rightTempC ? 'warm' : 'cool');
    const rightKind = isNeutral2A ? 'neutral' : (info.rightTempC > info.leftTempC ? 'warm' : 'cool');

    drawAirColumn3D(ctx, leftX, groundY, colW, hLeft, leftKind, isDark);
    drawAirColumn3D(ctx, rightX, groundY, colW, hRight, rightKind, isDark);

    // Horizontal dashed constant-height upper pressure comparison line (Handout p. 15)
    if (!isNeutral2A && rect.h >= 300) {
      const cmpY = groundY - Math.min(hLeft, hRight) - 4;
      ctx.save();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.36)' : 'rgba(30, 41, 59, 0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(leftX - colW * 0.65, cmpY);
      ctx.lineTo(rightX + colW * 0.65 + 14, cmpY);
      ctx.stroke();
      ctx.restore();
      const warmIsRight = info.surfaceFlowDir > 0;
      const warmColX = warmIsRight ? rightX : leftX;
      const coolColX = warmIsRight ? leftX : rightX;
      // Aloft pressure colors strictly match global convention (H = blue, L = red) & sit clear of shafts
      labelQueue.push({
        sx: warmColX + (warmIsRight ? colW * 0.5 + 12 : -(colW * 0.5 + 12)),
        sy: Math.max(rect.y + 38, groundY - (warmIsRight ? hRight : hLeft) - 8),
        text: 'H บน (ขยายตัว)',
        opts: { color: pal.highH, fontSize: 8.8, weight: '600', align: warmIsRight ? 'left' : 'right', priority: 2 }
      });
      labelQueue.push({
        sx: coolColX + (warmIsRight ? -(colW * 0.5 + 12) : colW * 0.5 + 12),
        sy: Math.max(rect.y + 38, groundY - (warmIsRight ? hLeft : hRight) - 8),
        text: 'L บน (หดตัว)',
        opts: { color: pal.lowL, fontSize: 8.8, weight: '600', align: warmIsRight ? 'right' : 'left', priority: 2 }
      });
    }

    const soilG = ctx.createLinearGradient(0, groundY, 0, groundY + 26);
    soilG.addColorStop(0, isDark ? '#475569' : '#94a3b8');
    soilG.addColorStop(1, isDark ? '#1e293b' : '#64748b');
    ctx.fillStyle = soilG;
    ctx.fillRect(rect.x + 12, groundY, rect.w - 24, 24);

    drawCitySkyline(ctx, leftX, groundY, info.leftSurfacePressure === 'L', isDark);
    drawCitySkyline(ctx, rightX, groundY, info.rightSurfacePressure === 'L', isDark);

    if (info.surfaceFlowDir !== 0) {
      const warmX = info.surfaceFlowDir > 0 ? rightX : leftX;
      const coolX = info.surfaceFlowDir > 0 ? leftX : rightX;
      drawVolumetricCloud(ctx, warmX, topFlowY - 4, 0.92, { isDark, storm: false });
      // Clear-sky subsidence cue over cool H city (NO misleading bright Sun over cold city!)
      labelQueue.push({
        sx: coolX,
        sy: Math.max(rect.y + 34, topFlowY - 22),
        text: 'ฟ้าโปร่ง (อากาศจมตัว)',
        opts: { color: pal.highH, fontSize: 8.8, weight: '600', priority: 2 }
      });
      // Animated wavy heat shimmer above warmer city
      ctx.strokeStyle = 'rgba(251, 146, 60, 0.50)';
      ctx.lineWidth = 1.25;
      for (const ox of [-14, 0, 14]) {
        const sh = Math.sin(timeSec * 4.5 + ox * 0.4) * 3.5;
        ctx.beginPath();
        ctx.moveTo(warmX + ox, groundY - 48);
        ctx.quadraticCurveTo(warmX + ox + 4 + sh, groundY - 56, warmX + ox - sh * 0.4, groundY - 66);
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  // Pressure H/L markers cleanly outboard of vertical shafts (NEVER skewered by arrows!)
  const pCol = (code) => (code === 'H' ? pal.highH : (code === 'L' ? pal.lowL : pal.secondary));
  if (info.leftSurfacePressure !== '—') {
    labelQueue.push({
      sx: leftX - 24,
      sy: groundY - 68,
      text: info.leftSurfacePressure,
      opts: { color: pCol(info.leftSurfacePressure), fontSize: 28, weight: '700', family: 'Kanit, sans-serif', align: 'right', priority: 1 }
    });
    labelQueue.push({
      sx: rightX + 24,
      sy: groundY - 68,
      text: info.rightSurfacePressure,
      opts: { color: pCol(info.rightSurfacePressure), fontSize: 28, weight: '700', family: 'Kanit, sans-serif', align: 'left', priority: 1 }
    });
  }

  // Circulation Loop Arrows (Surface H->L above skyline, Rising at L, Upper return inside bounds, Subsiding at H)
  if (info.surfaceFlowDir !== 0) {
    const goRight = info.surfaceFlowDir > 0;
    const surfFrom = goRight ? leftX + 26 : rightX - 26;
    const surfTo = goRight ? rightX - 26 : leftX + 26;
    const upFrom = goRight ? rightX - 26 : leftX + 26;
    const upTo = goRight ? leftX + 26 : rightX - 26;
    const warmX = goRight ? rightX : leftX;
    const coolX = goRight ? leftX : rightX;
    const loopBotY = groundY - 48;
    const loopTopY = topFlowY;
    const cornerR = Math.min(20, (loopBotY - loopTopY) * 0.22, Math.abs(rightX - leftX) * 0.14);

    // Subtle closed rounded guide track (zero sharp corners!)
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(51, 65, 85, 0.18)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(leftX + cornerR, loopBotY);
    ctx.lineTo(rightX - cornerR, loopBotY);
    ctx.quadraticCurveTo(rightX, loopBotY, rightX, loopBotY - cornerR);
    ctx.lineTo(rightX, loopTopY + cornerR);
    ctx.quadraticCurveTo(rightX, loopTopY, rightX - cornerR, loopTopY);
    ctx.lineTo(leftX + cornerR, loopTopY);
    ctx.quadraticCurveTo(leftX, loopTopY, leftX, loopTopY + cornerR);
    ctx.lineTo(leftX, loopBotY - cornerR);
    ctx.quadraticCurveTo(leftX, loopBotY, leftX + cornerR, loopBotY);
    ctx.stroke();
    ctx.restore();

    drawArrow2D(ctx, surfFrom, loopBotY, surfTo, loopBotY, isDark ? '#38bdf8' : '#0284c7', 2.8, null, 9);
    drawArrow2D(ctx, upFrom, loopTopY, upTo, loopTopY, isDark ? '#fb923c' : '#c2410c', 2.4, [6, 4], 8.5);
    const vSpan = Math.max(40, loopBotY - loopTopY);
    drawArrow2D(ctx, warmX, loopBotY - vSpan * 0.22, warmX, loopTopY + vSpan * 0.22, pal.lowL, 2.4, null, 8.5);
    drawArrow2D(ctx, coolX, loopTopY + vSpan * 0.22, coolX, loopBotY - vSpan * 0.22, pal.highH, 2.4, null, 8.5);

    // Smooth elongated flow ribbons gliding SEAMLESSLY around rounded corners!
    const dt = clamp(dtSec || 0, 0, 0.05);
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.2;
    for (let i = 0; i < CONV_COUNT; i += 1) {
      let ph = convBuf[i];
      if (dt > 0) {
        ph = (ph + dt * (0.09 + info.windSpeedMs * 0.004)) % 1;
        convBuf[i] = ph;
      }
      const head = sampleRoundedConvLoop(ph, leftX, rightX, loopTopY, loopBotY, cornerR, goRight);
      const mid = sampleRoundedConvLoop(ph - 0.015, leftX, rightX, loopTopY, loopBotY, cornerR, goRight);
      const tail = sampleRoundedConvLoop(ph - 0.030, leftX, rightX, loopTopY, loopBotY, cornerR, goRight);
      ctx.globalAlpha = 0.88;
      ctx.strokeStyle = head.col;
      ctx.beginPath();
      ctx.moveTo(tail.x, tail.y);
      ctx.lineTo(mid.x, mid.y);
      ctx.lineTo(head.x, head.y);
      ctx.stroke();
      const ang = Math.atan2(head.y - mid.y, head.x - mid.x);
      if (Math.hypot(head.x - mid.x, head.y - mid.y) > 0.5) {
        ctx.beginPath();
        ctx.moveTo(head.x - 4.6 * Math.cos(ang - 0.62), head.y - 4.6 * Math.sin(ang - 0.62));
        ctx.lineTo(head.x, head.y);
        ctx.lineTo(head.x - 4.6 * Math.cos(ang + 0.62), head.y - 4.6 * Math.sin(ang + 0.62));
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    labelQueue.push({
      sx: (leftX + rightX) / 2,
      sy: loopBotY - 14,
      text: `ลมผิวพื้น ${info.windSpeedMs.toFixed(1)} m/s`,
      opts: { tier: 'primary', fontSize: 10.2, priority: 1 }
    });
    if (showSec) {
      labelQueue.push({
        sx: (leftX + rightX) / 2,
        sy: topFlowY - 18,
        text: 'กระแสอากาศไหลกลับชั้นบน',
        opts: { tier: 'secondary', fontSize: 9.5, priority: 2 }
      });
    }
  }

  labelQueue.push({
    sx: (leftX + rightX) / 2,
    sy: rect.y + 18,
    text: info.titleTh,
    opts: { tier: 'primary', fontSize: 11.5, priority: 1 }
  });
  labelQueue.push({
    sx: leftX,
    sy: groundY + 34,
    text: info.subMode === 'monsoon'
      ? `แผ่นดินเอเชีย/บก (${info.leftTempC.toFixed(0)}°C)`
      : `${info.leftLabelTh} (${info.leftTempC.toFixed(0)}°C)`,
    opts: {
      tier: 'primary',
      fontSize: 10,
      weight: '700',
      color: isDark ? '#f8fafc' : '#0f172a',
      haloColor: isDark ? 'rgba(6, 11, 25, 0.94)' : 'rgba(248, 250, 252, 0.94)',
      haloWidth: 4.0,
      priority: 1
    }
  });
  labelQueue.push({
    sx: rightX,
    sy: groundY + 34,
    text: info.subMode === 'monsoon'
      ? `มหาสมุทรอินเดีย/ทะเล (${info.rightTempC.toFixed(0)}°C)`
      : `${info.rightLabelTh} (${info.rightTempC.toFixed(0)}°C)`,
    opts: {
      tier: 'primary',
      fontSize: 10,
      weight: '700',
      color: isDark ? '#f8fafc' : '#0f172a',
      haloColor: isDark ? 'rgba(6, 11, 25, 0.94)' : 'rgba(248, 250, 252, 0.94)',
      haloWidth: 4.0,
      priority: 1
    }
  });
}

// True straight parallel isobars renderer for PGF = CF Geostrophic Wind (obeys Newton's 1st Law!)
function renderGeostrophicParallel2B(ctx, box, fs, dt, isDark, pal, showIso, showForces, labelQueue, compact = false, titleOverride = null, buf = windBuf) {
  const isLowTop = fs.pressureCenterType === 'L';
  const x0 = box.x + (compact ? 14 : 28);
  const x1 = box.x + box.w - (compact ? 14 : 28);
  const y0 = box.y + (compact ? 22 : 28);
  const y1 = box.y + box.h - (compact ? 16 : 22);
  const bw = Math.max(80, x1 - x0);
  const bh = Math.max(60, y1 - y0);
  const midX = (x0 + x1) * 0.5;
  const midY = (y0 + y1) * 0.5;

  ctx.save();
  // Soft vertical pressure gradient tint (red low -> blue high)
  const pg = ctx.createLinearGradient(0, y0, 0, y1);
  if (isLowTop) {
    pg.addColorStop(0, isDark ? 'rgba(239, 68, 68, 0.22)' : 'rgba(220, 38, 38, 0.14)');
    pg.addColorStop(0.5, 'rgba(148, 163, 184, 0.04)');
    pg.addColorStop(1, isDark ? 'rgba(59, 130, 246, 0.22)' : 'rgba(37, 99, 235, 0.14)');
  } else {
    pg.addColorStop(0, isDark ? 'rgba(59, 130, 246, 0.22)' : 'rgba(37, 99, 235, 0.14)');
    pg.addColorStop(0.5, 'rgba(148, 163, 184, 0.04)');
    pg.addColorStop(1, isDark ? 'rgba(239, 68, 68, 0.22)' : 'rgba(220, 38, 38, 0.14)');
  }
  ctx.fillStyle = pg;
  ctx.fillRect(x0, y0, bw, bh);

  // Straight/bowed parallel horizontal isobars scaled dynamically by pressureGradHpa!
  const curvePct = clamp(fs.isobarCurvaturePct || 0, 0, 50);
  const lineCount = clamp(Math.round(2 + fs.pressureGradHpaPer100Km * 1.1), 3, 6);
  // Natural trough dip: L top bows downward (+Y), H top bows upward (-Y)
  const bowPx = (curvePct / 50) * bh * 0.28 * (isLowTop ? 1 : -1);
  if (showIso) {
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.38)' : 'rgba(51, 65, 85, 0.34)';
    ctx.lineWidth = 1.15;
    for (let r = 0; r < lineCount; r += 1) {
      const f = (r + 0.5) / lineCount;
      const yy = y0 + f * bh;
      const hpa = Math.round(isLowTop ? 1000 + f * 18 : 1018 - f * 18);
      ctx.beginPath();
      ctx.moveTo(x0, yy);
      ctx.quadraticCurveTo(midX, yy + bowPx, x1, yy);
      ctx.stroke();
      if (!compact || r === 0 || r === lineCount - 1) {
        labelQueue.push({
          sx: x0 + 6,
          sy: yy - 8,
          text: `${hpa} hPa`,
          opts: { tier: 'secondary', fontSize: compact ? 8.0 : 8.8, align: 'left', priority: 2 }
        });
      }
    }
  }

  // Straight parallel geostrophic wind streamlines:
  // PGF points toward L (up = -Y if isLowTop, down = +Y if !isLowTop).
  // NH deflects RIGHT of wind => wind blows +X (East) when PGF points UP; -X when PGF points DOWN.
  // SH deflects LEFT of wind  => wind blows -X (West) when PGF points UP; +X when PGF points DOWN.
  const pgfY = isLowTop ? -1 : 1;
  const windDirX = fs.isEquatorial ? 0 : ((isLowTop ? 1 : -1) * (fs.isNorth ? 1 : -1));
  const windDirY = fs.isEquatorial ? pgfY : 0;

  const streamCount = compact ? 18 : 28;
  const spd = clamp(0.14 + fs.windSpeedMs * 0.0045, 0.14, 0.42);
  ctx.lineWidth = compact ? 1.6 : 1.9;
  ctx.lineCap = 'round';
  for (let i = 0; i < streamCount; i += 1) {
    let f = (buf[i * 3 + 2] + dt * spd) % 1;
    if (dt > 0) buf[i * 3 + 2] = f;
    const lane = (i + 0.5) / streamCount;
    const alpha = Math.sin(clamp(f, 0, 1) * Math.PI);
    if (alpha < 0.08) continue;
    ctx.strokeStyle = isDark
      ? `rgba(110, 231, 183, ${(0.20 + 0.70 * alpha).toFixed(3)})`
      : `rgba(4, 120, 87, ${(0.22 + 0.68 * alpha).toFixed(3)})`;
    let hx = 0;
    let hy = 0;
    let tx = 0;
    let ty = 0;
    const isSurfaceStraight = fs.altitudeMode === 'surface' && fs.frictionCoeff > 0.001;
    if (fs.isEquatorial) {
      hx = x0 + lane * bw;
      hy = pgfY < 0 ? y1 - f * bh : y0 + f * bh;
      tx = hx;
      ty = hy - pgfY * 22;
    } else if (isSurfaceStraight) {
      const crossRad = (fs.crossIsobarDeg * Math.PI) / 180;
      const wdx = windDirX * Math.cos(crossRad);
      const wdy = pgfY * Math.sin(crossRad);
      const travelLen = (compact ? 26 : 36);
      const seedX = x0 + (0.08 + ((i * 0.6180339887) % 1) * 0.84) * bw;
      const seedY = y0 + (0.14 + lane * 0.72) * bh;
      const span = Math.min(bw, bh) * 0.72;
      const drift = (f - 0.5) * span;
      hx = clamp(seedX + wdx * drift, x0 + 10, x1 - 10);
      hy = clamp(seedY + wdy * drift, y0 + 10, y1 - 10);
      tx = hx - wdx * travelLen;
      ty = hy - wdy * travelLen;
    } else {
      const yBase = y0 + (0.12 + lane * 0.76) * bh;
      const tH = windDirX > 0 ? f : (1 - f);
      const tT = clamp(tH - windDirX * ((compact ? 24 : 34) / bw), 0, 1);
      hx = x0 + tH * bw;
      hy = yBase + 4 * bowPx * tH * (1 - tH);
      tx = x0 + tT * bw;
      ty = yBase + 4 * bowPx * tT * (1 - tT);
    }
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(hx, hy);
    const ang = Math.atan2(hy - ty, hx - tx);
    const hl = compact ? 4.4 : 5.4;
    ctx.moveTo(hx - hl * Math.cos(ang - 0.55), hy - hl * Math.sin(ang - 0.55));
    ctx.lineTo(hx, hy);
    ctx.lineTo(hx - hl * Math.cos(ang + 0.55), hy - hl * Math.sin(ang + 0.55));
    ctx.stroke();
  }
  ctx.restore();

  // Top & Bottom L / H markers
  labelQueue.push({
    sx: x1 - 14,
    sy: y0 + 12,
    text: isLowTop ? 'L' : 'H',
    opts: { color: isLowTop ? pal.lowL : pal.highH, fontSize: compact ? 15 : 18, weight: '700', family: 'Kanit, sans-serif', align: 'right', priority: 1 }
  });
  labelQueue.push({
    sx: x1 - 14,
    sy: y1 - 12,
    text: isLowTop ? 'H' : 'L',
    opts: { color: isLowTop ? pal.highH : pal.lowL, fontSize: compact ? 15 : 18, weight: '700', family: 'Kanit, sans-serif', align: 'right', priority: 1 }
  });

  if (showForces) {
    // Fixed physical reference scaling so dragging slPGrad VISIBLY grows/shrinks vectors!
    const maxLen = compact ? Math.min(40, bh * 0.32) : Math.min(68, bh * 0.36);
    const vLen = clamp((fs.forces.pgf.mag / 1.6e-3) * (maxLen * 0.64), maxLen * 0.34, maxLen);
    ctx.save();
    ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
    ctx.beginPath();
    ctx.arc(midX, midY, compact ? 3.2 : 4.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (fs.isEquatorial) {
      drawArrow2D(ctx, midX - 4, midY, midX - 4, midY + pgfY * vLen, '#ef4444', 2.4, null, 7.5);
      drawArrow2D(ctx, midX + 5, midY, midX + 5, midY + pgfY * vLen, pal.accent, 2.4, null, 7.5);
      labelQueue.push({ sx: midX - 14, sy: midY + pgfY * vLen * 0.55, text: 'PGF', opts: { tier: 'primary', fontSize: 9.2, align: 'right', priority: 1 } });
      labelQueue.push({ sx: midX + 14, sy: midY + pgfY * vLen * 0.55, text: 'ลมตรงตาม PGF (ไร้ CF)', opts: { color: pal.accent, fontSize: 9.0, align: 'left', priority: 1 } });
    } else {
      const cfCol = isDark ? '#38bdf8' : '#0284c7';
      const isSurfaceStraight = fs.altitudeMode === 'surface' && fs.frictionCoeff > 0.001;
      if (isSurfaceStraight) {
        const crossRad = (fs.crossIsobarDeg * Math.PI) / 180;
        const wdx = windDirX * Math.cos(crossRad);
        const wdy = pgfY * Math.sin(crossRad);
        const cfMag = Math.max(0.25, Math.cos(crossRad)) * vLen;
        const cfDx = fs.isNorth ? -wdy : wdy;
        const cfDy = fs.isNorth ? wdx : -wdx;
        const frLen = Math.max(0.18, Math.sin(crossRad)) * vLen;
        drawArrow2D(ctx, midX, midY, midX, midY + pgfY * vLen, '#ef4444', 2.4, null, 7.5);
        drawArrow2D(ctx, midX, midY, midX + cfDx * cfMag, midY + cfDy * cfMag, cfCol, 2.2, null, 7.0);
        drawArrow2D(ctx, midX, midY, midX - wdx * frLen, midY - wdy * frLen, '#f59e0b', 2.0, null, 6.5);
        drawArrow2D(ctx, midX, midY, midX + wdx * (vLen * 1.1), midY + wdy * (vLen * 1.1), pal.accent, 2.6, null, 8.0);
        labelQueue.push({ sx: midX + 10, sy: midY + pgfY * (vLen * 0.85), text: 'PGF', opts: { tier: 'primary', fontSize: compact ? 8.6 : 9.6, align: 'left', priority: 1 } });
        labelQueue.push({ sx: midX + cfDx * (cfMag * 0.9), sy: midY + cfDy * (cfMag * 0.9) - 10, text: 'CF', opts: { tier: 'primary', fontSize: compact ? 8.6 : 9.6, priority: 1 } });
        labelQueue.push({ sx: midX + wdx * (vLen * 0.72), sy: midY + wdy * (vLen * 0.72) - 14, text: compact ? 'ลมผิวพื้น' : `ลมเฉียง ${fs.crossIsobarDeg}°`, opts: { color: pal.accent, fontSize: compact ? 8.6 : 9.4, weight: '600', priority: 1 } });
      } else {
        drawArrow2D(ctx, midX, midY, midX, midY + pgfY * vLen, '#ef4444', 2.4, null, 7.5);
        drawArrow2D(ctx, midX, midY, midX, midY - pgfY * vLen, cfCol, 2.4, null, 7.5);
        drawArrow2D(ctx, midX, midY, midX + windDirX * (vLen * 1.15), midY, pal.accent, 2.7, null, 8.5);
        labelQueue.push({ sx: midX + 12, sy: midY + pgfY * (vLen * 0.85), text: 'PGF', opts: { tier: 'primary', fontSize: compact ? 8.6 : 9.6, align: 'left', priority: 1 } });
        labelQueue.push({ sx: midX + 12, sy: midY - pgfY * (vLen * 0.85), text: 'CF', opts: { tier: 'primary', fontSize: compact ? 8.6 : 9.6, align: 'left', priority: 1 } });
        labelQueue.push({
          sx: midX + windDirX * (vLen * 0.65),
          sy: midY - 14,
          text: compact ? 'ลม' : 'ลมจีโอสโตรฟิก',
          opts: { color: pal.accent, fontSize: compact ? 8.6 : 9.6, weight: '600', priority: 1 }
        });
        if (!compact) {
          labelQueue.push({
            sx: midX - 18,
            sy: midY - 16,
            text: 'PGF = CF (kf = 0, r → ∞, Fc = 0)',
            opts: { color: isDark ? '#fbbf24' : '#b45309', fontSize: 9.8, weight: '700', align: 'right', priority: 1 }
          });
        }
      }
    }
  }

  if (titleOverride) {
    labelQueue.push({
      sx: midX,
      sy: box.y + 8,
      text: titleOverride,
      opts: { tier: 'primary', fontSize: compact ? 9.2 : 10.2, priority: 1 }
    });
  }
}

function renderSingleVortex2B(ctx, cx, cy, maxR, fs, dt, isDark, pal, showIso, showForces, labelQueue, compact = false, titleOverride = null, buf = windBuf, timeSec = 0, showStormClouds = true) {
  const isLow = fs.pressureCenterType === 'L';
  const isGeo = fs.altitudeMode === 'geostrophic';
  const isUpper = fs.altitudeMode === 'upper' || isGeo;

  // High-density Windy-style swirling streamlines inside the isobar disc
  const vField = buf === windBufSH ? vortexFlowSH : vortexFlowNH;
  const vRect = { x: cx - maxR, y: cy - maxR, w: maxR * 2, h: maxR * 2 };
  const vKey = `v:${fs.pressureCenterType}:${fs.altitudeMode}:${Math.round(fs.latDeg)}:${Math.round(fs.pressureGradHpaPer100Km * 10)}:${Math.round((fs.frictionCoeff ?? 0) * 20)}:${Math.round(maxR)}`;
  vField.render(
    ctx,
    vRect,
    (u, v) => {
      const rx = (u - 0.5) * 2;
      const ry = (v - 0.5) * 2;
      const r2 = rx * rx + ry * ry;
      if (r2 > 0.96 || r2 < 0.025) return { vx: 0, vy: 0, skip: true };
      const vel = sampleIsobarFieldVelocity(rx, ry, fs);
      const sp = Math.hypot(vel.vx, vel.vy) || 1;
      const speedNorm = clamp(sp * 0.25, 0.2, 0.9);
      return { vx: (vel.vx / sp) * speedNorm * 0.22, vy: (vel.vy / sp) * speedNorm * 0.22, speed: speedNorm };
    },
    dt,
    {
      cacheKey: vKey,
      preSteps: 4,
      lineWidth: compact ? 0.9 : 1.1,
      alpha: isDark ? 0.44 : 0.38,
      arrowStride: compact ? 60 : 48,
      colorFn: (_s, spd, a) => {
        if (isLow) {
          return isDark
            ? `rgba(${Math.round(56 + spd * 140)}, ${Math.round(211 - spd * 85)}, ${Math.round(189 - spd * 60)}, ${a.toFixed(3)})`
            : `rgba(${Math.round(14 + spd * 180)}, ${Math.round(116 - spd * 50)}, ${Math.round(144 - spd * 60)}, ${a.toFixed(3)})`;
        }
        return isDark
          ? `rgba(125, 211, 252, ${a.toFixed(3)})`
          : `rgba(37, 99, 235, ${a.toFixed(3)})`;
      }
    }
  );

  ctx.save();
  // Soft radial pressure-center tint
  const pcGlow = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxR * 1.1);
  if (isLow) {
    pcGlow.addColorStop(0, isDark ? 'rgba(239, 68, 68, 0.24)' : 'rgba(220, 38, 38, 0.16)');
    pcGlow.addColorStop(1, 'rgba(239, 68, 68, 0)');
  } else {
    pcGlow.addColorStop(0, isDark ? 'rgba(59, 130, 246, 0.24)' : 'rgba(37, 99, 235, 0.16)');
    pcGlow.addColorStop(1, 'rgba(59, 130, 246, 0)');
  }
  ctx.fillStyle = pcGlow;
  ctx.beginPath();
  ctx.arc(cx, cy, maxR * 1.1, 0, Math.PI * 2);
  ctx.fill();

  if (showIso) {
    const baseHpa = isLow ? 1000 : 1024;
    const stepHpa = 4;
    const ringCount = compact
      ? clamp(Math.round(2 + fs.pressureGradHpaPer100Km * 0.85), 2, 5)
      : clamp(Math.round(2 + fs.pressureGradHpaPer100Km * 1.35), 2, 7);
    for (let ring = 1; ring <= ringCount; ring += 1) {
      const r = (ring / ringCount) * maxR;
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.30)' : 'rgba(51, 65, 85, 0.28)';
      ctx.lineWidth = 1.05;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      if (!compact && (ring === 1 || ring === ringCount || (ringCount >= 4 && ring === Math.ceil(ringCount / 2)))) {
        const hpa = isLow ? baseHpa + (ring - 1) * stepHpa : baseHpa - (ring - 1) * stepHpa;
        labelQueue.push({ sx: cx, sy: cy - r - 6, text: `${hpa} hPa`, opts: { tier: 'secondary', fontSize: 8.6, priority: 2 } });
      } else if (compact && ring === ringCount) {
        const hpa = isLow ? baseHpa + (ring - 1) * stepHpa : baseHpa - (ring - 1) * stepHpa;
        labelQueue.push({ sx: cx, sy: cy - r - 6, text: `${hpa} hPa`, opts: { tier: 'secondary', fontSize: 7.8, priority: 2 } });
      }
    }
  }

  // Procedural satellite-style spiral cloud bands & clear central Eye around L (NH CCW / SH CW)
  if (showStormClouds && isLow && !fs.isEquatorial && (fs.altitudeMode !== 'geostrophic' || fs.isCurvedStorm)) {
    const dirSign = fs.rotationSense === 'CCW' ? 1 : -1;
    const strength = clamp((fs.pressureGradHpaPer100Km || 1.5) / 3.0, 0.35, 1.0);
    const spinA = timeSec * 0.22 * (fs.rotationSense === 'CCW' ? -1 : 1);
    const cloudRgb = isDark ? '226, 232, 240' : '71, 85, 105';
    const eyeR = maxR * 0.14;

    // Soft outer cloud shield
    const shield = ctx.createRadialGradient(cx, cy, eyeR, cx, cy, maxR * 0.96);
    shield.addColorStop(0, `rgba(${cloudRgb}, 0)`);
    shield.addColorStop(0.18, `rgba(${cloudRgb}, ${(0.12 + 0.14 * strength).toFixed(3)})`);
    shield.addColorStop(0.58, `rgba(${cloudRgb}, ${(0.08 + 0.10 * strength).toFixed(3)})`);
    shield.addColorStop(1, `rgba(${cloudRgb}, 0)`);
    ctx.fillStyle = shield;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 0.96, 0, Math.PI * 2);
    ctx.fill();

    // 3 logarithmic spiral rainbands wrapping into eyewall
    ctx.lineCap = 'round';
    for (let arm = 0; arm < 3; arm += 1) {
      const baseA = (arm * Math.PI * 2) / 3 + spinA;
      ctx.strokeStyle = `rgba(${cloudRgb}, ${(0.14 + 0.14 * strength).toFixed(3)})`;
      ctx.lineWidth = (compact ? 4.5 : 8.5) * (0.7 + 0.45 * strength);
      ctx.beginPath();
      for (let s = 0; s <= 22; s += 1) {
        const f = s / 22;
        const rr = eyeR + (maxR * 0.80) * f;
        const aa = baseA + dirSign * f * 2.15;
        const sx = cx + Math.cos(aa) * rr;
        const sy = cy + Math.sin(aa) * rr;
        if (s === 0) ctx.moveTo(sx, sy); else ctx.lineTo(sx, sy);
      }
      ctx.stroke();

      // Inner crisp convective core streak
      ctx.strokeStyle = isDark
        ? `rgba(248, 250, 252, ${(0.10 + 0.14 * strength).toFixed(3)})`
        : `rgba(51, 65, 85, ${(0.10 + 0.12 * strength).toFixed(3)})`;
      ctx.lineWidth = compact ? 2.0 : 3.4;
      ctx.stroke();
    }

    // Defined clear eyewall ring
    ctx.strokeStyle = `rgba(${cloudRgb}, ${(0.22 + 0.16 * strength).toFixed(3)})`;
    ctx.lineWidth = compact ? 2.4 : 4.2;
    ctx.beginPath();
    ctx.arc(cx, cy, eyeR * 1.15, 0, Math.PI * 2);
    ctx.stroke();
  } else if (!isLow && !compact) {
    // Clear-sky warm subsidence tint around High pressure center
    const hClear = ctx.createRadialGradient(cx, cy, 4, cx, cy, maxR * 0.62);
    hClear.addColorStop(0, isDark ? 'rgba(251, 191, 36, 0.10)' : 'rgba(245, 158, 11, 0.08)');
    hClear.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = hClear;
    ctx.beginPath();
    ctx.arc(cx, cy, maxR * 0.62, 0, Math.PI * 2);
    ctx.fill();
  }

  // Frameless international H / L symbol
  labelQueue.push({
    sx: cx,
    sy: cy,
    text: fs.pressureCenterType,
    opts: { color: isLow ? pal.lowL : pal.highH, fontSize: compact ? 22 : 30, weight: '700', family: 'Kanit, sans-serif', priority: 1 }
  });

  // Smooth 5-point curved spiral streamlines with sine-bell opacity fade (calm, continuous classroom speed!)
  const advRate = (0.14 + clamp(fs.windSpeedMs, 2, 42) * 0.004) * dt;
  const count = compact ? Math.floor(WIND_COUNT * 0.65) : WIND_COUNT;
  ctx.lineWidth = compact ? 1.55 : 1.75;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < count; i += 1) {
    let dx = buf[i * 3];
    let dy = buf[i * 3 + 1];
    let life = buf[i * 3 + 2];
    if (dt > 0) {
      const v = sampleIsobarFieldVelocity(dx, dy, fs);
      dx += v.vx * advRate;
      dy += v.vy * advRate;
      life += dt * 0.28;
      const rr = Math.hypot(dx, dy);
      if (life >= 1 || rr > 1.12 || rr < 0.14) {
        resetWindParticle(buf, i, 0.02);
        dx = buf[i * 3];
        dy = buf[i * 3 + 1];
        life = buf[i * 3 + 2];
      } else {
        buf[i * 3] = dx;
        buf[i * 3 + 1] = dy;
        buf[i * 3 + 2] = life;
      }
    }

    const alpha = Math.sin(clamp(life, 0, 1) * Math.PI);
    if (alpha < 0.06) continue;
    // Trace smooth 5-point backward curve along the velocity field
    let tx = dx;
    let ty = dy;
    const stepBack = compact ? 0.075 : 0.085;
    ctx.strokeStyle = isDark
      ? `rgba(110, 231, 183, ${(0.18 + 0.72 * alpha).toFixed(3)})`
      : `rgba(4, 120, 87, ${(0.20 + 0.72 * alpha).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(cx + tx * maxR, cy + ty * maxR);
    let prevX = tx;
    let prevY = ty;
    for (let s = 1; s <= 4; s += 1) {
      const bv = sampleIsobarFieldVelocity(tx, ty, fs);
      const bLen = Math.hypot(bv.vx, bv.vy) || 1;
      tx -= (bv.vx / bLen) * stepBack;
      ty -= (bv.vy / bLen) * stepBack;
      if (s === 1) { prevX = tx; prevY = ty; }
      ctx.lineTo(cx + tx * maxR, cy + ty * maxR);
    }
    ctx.stroke();

    // Crisp directional chevron at head of every 2nd streamline
    if (i % 2 === 0) {
      const hx = cx + dx * maxR;
      const hy = cy + dy * maxR;
      const ang = Math.atan2(dy - prevY, dx - prevX);
      const hl = compact ? 4.2 : 5.0;
      ctx.beginPath();
      ctx.moveTo(hx - hl * Math.cos(ang - 0.56), hy - hl * Math.sin(ang - 0.56));
      ctx.lineTo(hx, hy);
      ctx.lineTo(hx - hl * Math.cos(ang + 0.56), hy - hl * Math.sin(ang + 0.56));
      ctx.stroke();
    }
  }
  ctx.restore();

  // Force Vector Diagram at sample parcel on East isobar
  if (showForces) {
    const px = cx + maxR * 0.66;
    const py = cy;
    const vScale = compact ? Math.min(36, maxR * 0.44) : Math.min(54, maxR * 0.44);

    ctx.save();
    ctx.fillStyle = isDark ? '#f8fafc' : '#0f172a';
    ctx.beginPath();
    ctx.arc(px, py, compact ? 3.0 : 3.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const drawF = (dir, len, color, label, prio = 2, offsetAlign = 'center', extraOx = 0, extraOy = 0) => {
      if (Math.hypot(dir.x, dir.y) < 0.05 || len < 4) return;
      const ex = px + dir.x * len;
      const ey = py + dir.y * len;
      drawArrow2D(ctx, px, py, ex, ey, color, compact ? 2.0 : 2.3, null, compact ? 6 : 7.5);
      if (label) {
        labelQueue.push({
          sx: ex + dir.x * (compact ? 14 : 20) + extraOx,
          sy: ey + dir.y * (compact ? 12 : 16) + extraOy,
          text: label,
          opts: {
            tier: prio === 1 ? 'primary' : 'secondary',
            haloColor: isDark ? 'rgba(6, 11, 25, 0.94)' : 'rgba(248, 250, 252, 0.96)',
            fontSize: compact ? 8.2 : 9.4,
            weight: '600',
            align: offsetAlign,
            priority: prio
          }
        });
      }
    };

    const cfCol = isDark ? '#38bdf8' : '#0284c7';
    if (isGeo && !fs.isEquatorial && !fs.isCurvedStorm) {
      // Exact straight PGF = CF geostrophic balance (equal length, opposite directions!)
      const gLen = vScale * 0.88;
      drawF(fs.forces.pgf.dir, gLen, '#ef4444', 'PGF', 1);
      drawF(fs.forces.coriolis.dir, gLen, cfCol, 'CF', 1);
      drawF(fs.windDir, vScale * 0.96, pal.accent, compact ? 'ลม' : 'ลมจีโอสโตรฟิก', 1);
    } else if (fs.isEquatorial) {
      // Offset Wind arrow parallel to PGF so both red PGF and green Wind are clearly visible!
      const ox = 0;
      const oy = 5;
      drawArrow2D(ctx, px, py - oy, px + fs.forces.pgf.dir.x * vScale * 0.92, py - oy, '#ef4444', 2.4, null, 7.5);
      drawArrow2D(ctx, px, py + oy, px + fs.windDir.x * vScale * 0.92, py + oy, pal.accent, 2.4, null, 7.5);
      labelQueue.push({ sx: px + fs.forces.pgf.dir.x * vScale * 0.65, sy: py - 18, text: 'PGF', opts: { tier: 'primary', fontSize: 9.0, priority: 1 } });
      labelQueue.push({ sx: px + fs.windDir.x * vScale * 0.65, sy: py + 18, text: 'ลมตรงตาม PGF', opts: { color: pal.accent, fontSize: 8.8, priority: 1 } });
      void ox;
    } else {
      // Smooth monotonic shared scale factor across all 4 forces (preserves exact vector ratios, zero shrinking/clipping)
      const kSat = 3.6e-3;
      const peakMag = Math.max(fs.forces.pgf.mag, fs.forces.coriolis.mag, fs.forces.friction.mag, 1e-6);
      const sharedScale = (vScale * 2.35) / (peakMag + kSat);
      const pgfLen = fs.forces.pgf.mag * sharedScale;
      const corLen = fs.forces.coriolis.mag * sharedScale;
      const centLen = fs.forces.centripetal.mag * sharedScale;
      const fricLen = isUpper ? 0 : fs.forces.friction.mag * sharedScale;
      drawF(fs.forces.pgf.dir, pgfLen, '#ef4444', 'PGF', 1, fs.forces.pgf.dir.x < 0 ? 'right' : 'left', 0, -6);
      drawF(fs.forces.coriolis.dir, corLen, cfCol, compact ? 'CF' : 'CF (คอริออลิส)', 1, fs.forces.coriolis.dir.x >= 0 ? 'left' : 'right', 6, -4);
      // Offset dashed purple net centripetal force 6px above horizontal PGF/CF arrow so it never paints over it
      if (!compact && (isUpper || fs.isCurvedStorm || fs.frictionCoeff <= 0.02) && centLen > 4) {
        const centOffY = -6;
        drawArrow2D(ctx, px, py + centOffY, px + fs.forces.centripetal.dir.x * centLen, py + centOffY + fs.forces.centripetal.dir.y * centLen, '#a855f7', 2.0, [3, 2], 6.5);
        labelQueue.push({
          sx: px + fs.forces.centripetal.dir.x * (centLen + 8),
          sy: py - 18,
          text: 'แรงสู่ศูนย์กลาง (แรงลัพธ์)',
          opts: { color: isDark ? '#c084fc' : '#7e22ce', fontSize: 8.4, weight: '600', align: 'right', priority: 2 }
        });
      }
      if (!isUpper && fs.frictionCoeff > 0.02) {
        drawF(fs.forces.friction.dir, fricLen, '#f59e0b', 'เสียดทาน', 2, fs.forces.friction.dir.x >= 0 ? 'left' : 'right', 8, 12);
      }
      drawF(fs.windDir, vScale * clamp(0.56 + (fs.windSpeedMs / 45) * 0.54, 0.56, 1.18), pal.accent, compact ? 'ลม' : (fs.isCurvedStorm ? 'ลมเกรเดียนต์ (พายุ)' : (isUpper ? 'ลมบน' : 'ลมผิวพื้น')), 1, 'center', 0, fs.windDir.y < 0 ? -10 : 12);
      if (fs.isNearGeostrophicStorm) {
        labelQueue.push({
          sx: cx,
          sy: cy + maxR + (compact ? 12 : 16),
          text: 'PGF ≈ CF → สมดุลหมุนเป็นพายุ!',
          opts: { color: isDark ? '#fbbf24' : '#b45309', fontSize: compact ? 8.6 : 9.8, weight: '700', priority: 1 }
        });
      }
    }
  }

  if (titleOverride) {
    labelQueue.push({
      sx: cx,
      sy: cy - maxR - 14,
      text: titleOverride,
      opts: { tier: 'primary', fontSize: compact ? 9.4 : 10.2, priority: 1 }
    });
  }
}

function renderSubView2B(ctx, rect, state, dtSec, timeSec, layoutOpts, labelQueue) {
  const isDark = layoutOpts.isDark !== false;
  const pal = getCleanLabelColors(isDark);
  const showIso = state.layers?.showIsobars !== false;
  const showForces = state.layers?.showForceVectors !== false;
  const showCross = state.layers?.showCrossSection !== false;
  const showStormClouds = state.layers?.showStormClouds !== false;
  const dt = clamp(dtSec || 0, 0, 0.05);
  const isDual = state.windHemiView === 'dual';
  const isEqSingle = !isDual && Math.abs(state.latDeg ?? 15) < 2;
  const curvePct = state.altitudeMode === 'geostrophic' ? 0 : clamp(state.isobarCurvaturePct ?? 0, 0, 100);
  const stormR = curvePct === 0 ? Infinity : clamp(state.stormRadiusKm ?? 600, 180, 2200);
  const isStraight = state.altitudeMode === 'geostrophic' || curvePct === 0;
  const modeTxt = state.altitudeMode === 'geostrophic'
    ? (isEqSingle ? 'ไร้แรง CF' : 'PGF = CF (ลมจีโอสโตรฟิก)')
    : (state.altitudeMode === 'upper' ? 'ลมระดับบน' : 'ลมผิวพื้น');

  // Real-World 3D Pressure Surface & 4-Force Basin Diorama (skipped in Diagram 2D mode)
  if (state.viewMode !== 'diagram') {
    const absLat = isDual ? Math.max(10, Math.abs(state.latDeg || 20)) : (state.latDeg ?? 15);
    const fsArgs = (lat) => ({
      pressureCenterType: state.pressureCenterType || 'L',
      pressureGradHpaPer100Km: state.pressureGradHpa ?? 1.5,
      latDeg: lat,
      altitudeMode: state.altitudeMode || 'surface',
      frictionCoeff: state.frictionCoeff ?? 0.35,
      radiusKm: stormR,
      isobarCurvaturePct: curvePct
    });
    const windData = isDual
      ? { isDual: true, fsNH: computeWindForces(fsArgs(absLat)), fsSH: computeWindForces(fsArgs(-absLat)) }
      : { isDual: false, fs: computeWindForces(fsArgs(absLat)) };
    const dioRect = { x: rect.x + 8, y: rect.y + 18, w: Math.max(120, rect.w - 16), h: Math.max(110, rect.h - 30) };
    const dio2B = renderIsobarForcesDiorama3D(ctx, dioRect, windData, state, layoutOpts.camera3d || {}, timeSec, { isDark, dpr: layoutOpts.dpr || 1 });
    if (dio2B.rendered) {
      const isLow = (state.pressureCenterType || 'L') === 'L';
      const isGeoMode = state.altitudeMode === 'geostrophic';
      labelQueue.push({
        sx: rect.x + rect.w * 0.5,
        sy: rect.y + 12,
        text: isGeoMode
          ? (isDual
              ? 'เทียบ 2 ซีกโลก • ไอโซบาร์ขนาน • PGF = CF (ลากหมุน / ซูมได้)'
              : 'พื้นผิวความกด 3 มิติ • ไอโซบาร์ขนาน • PGF = CF (ลมจีโอสโตรฟิก) (ลากหมุน / ซูมได้)')
          : (isDual
              ? `เทียบ 2 ซีกโลก • ${isLow ? 'หย่อม L' : 'บริเวณ H'} • ${modeTxt} (ลากหมุน / ซูมได้)`
              : `พื้นผิวความกด 3 มิติ • ${isLow ? 'หย่อม L' : 'บริเวณ H'} • ${modeTxt} (ลากหมุน / ซูมได้)`),
        opts: { tier: 'primary', fontSize: 10.3, priority: 1 }
      });
      const emitBasinLabels = (ba, fs, header) => {
        if (!ba) return;
        const bb = ba.basinBounds || { minX: rect.x + 12, maxX: rect.x + rect.w - 12, minY: rect.y + 30, maxY: rect.y + rect.h - 12 };
        const clampInBasin = (x, y, padX = 36, padY = 12) => ({
          sx: clamp(x, Math.min(bb.maxX - 4, bb.minX + padX), Math.max(bb.minX + 4, bb.maxX - padX)),
          sy: clamp(y, Math.max(rect.y + 40, bb.minY + padY), Math.max(bb.minY + padY, bb.maxY - padY))
        });
        if (header && ba.topWeather?.visible) {
          const hp = clampInBasin(ba.topWeather.sx, Math.max(rect.y + 34, ba.topWeather.sy - 14), 40, 10);
          labelQueue.push({ sx: hp.sx, sy: hp.sy, text: header, opts: { tier: 'primary', fontSize: 9.4, priority: 1 } });
        }
        if (!fs.isStraightIsobars && ba.center?.visible) {
          labelQueue.push({ sx: ba.center.sx, sy: ba.center.sy, text: fs.pressureCenterType, opts: { color: fs.pressureCenterType === 'L' ? pal.lowL : pal.highH, fontSize: isDual ? 19 : 24, weight: '700', family: 'Kanit, sans-serif', priority: 1 } });
        }
        if (fs.isStraightIsobars && ba.highEdge?.visible && ba.lowEdge?.visible) {
          const hp = clampInBasin(ba.highEdge.sx, ba.highEdge.sy, 44, 12);
          const lp = clampInBasin(ba.lowEdge.sx, ba.lowEdge.sy, 44, 12);
          labelQueue.push({ sx: hp.sx, sy: hp.sy, text: isDual ? 'สูง (H)' : 'ฝั่งความกดสูง (H)', opts: { color: pal.highH, fontSize: isDual ? 8.2 : 9.2, weight: '700', priority: 2 } });
          labelQueue.push({ sx: lp.sx, sy: lp.sy, text: isDual ? 'ต่ำ (L)' : 'ฝั่งความกดต่ำ (L)', opts: { color: pal.lowL, fontSize: isDual ? 8.2 : 9.2, weight: '700', priority: 2 } });
        }
        if (showIso && Array.isArray(ba.isobarLabels)) {
          for (const tick of ba.isobarLabels) {
            if (!tick.visible) continue;
            const tp = clampInBasin(tick.sx, tick.sy, 26, 10);
            labelQueue.push({
              sx: tp.sx,
              sy: tp.sy,
              text: tick.text,
              opts: { color: isDark ? '#cbd5e1' : '#1e293b', fontSize: isDual ? 7.8 : 8.6, weight: '600', priority: 2 }
            });
          }
        }
        if (showForces) {
          const fsSz = isDual ? 9.0 : 10.4;
          const vecOpts = (color, priority = 1) => ({
            color, fontSize: fsSz, weight: '700', priority, isVectorLabel: true, ownerBounds: bb
          });
          if (ba.pgfTip?.visible) {
            const p = clampInBasin(ba.pgfTip.sx - 10, ba.pgfTip.sy - 12, 46, 12);
            labelQueue.push({ sx: p.sx, sy: p.sy, text: isDual ? 'PGF' : 'แรงความกด (PGF)', opts: vecOpts(isDark ? '#fca5a5' : '#b91c1c', 1) });
          }
          if (!fs.isEquatorial && ba.corTip?.visible) {
            const p = clampInBasin(ba.corTip.sx + 4, ba.corTip.sy - 10, 44, 12);
            labelQueue.push({ sx: p.sx, sy: p.sy, text: isDual ? 'CF' : 'คอริออลิส (CF)', opts: vecOpts(isDark ? '#7dd3fc' : '#0369a1', 1) });
          }
          if (fs.forces.friction.mag > 1e-7 && ba.fricTip?.visible) {
            const p = clampInBasin(ba.fricTip.sx + 8, ba.fricTip.sy + 14, 42, 12);
            labelQueue.push({ sx: p.sx, sy: p.sy, text: 'แรงเสียดทาน', opts: vecOpts(isDark ? '#fdba74' : '#c2410c', 1) });
          }
          if (ba.windTip?.visible) {
            const wLbl = isDual
              ? `ลม ${fs.windSpeedMs.toFixed(0)} m/s`
              : `${fs.altitudeMode === 'surface' ? 'ลมผิวพื้น' : 'ลมบน'} ${fs.windSpeedMs.toFixed(0)} m/s`;
            const p = clampInBasin(ba.windTip.sx + 8, ba.windTip.sy - 12, 48, 12);
            labelQueue.push({ sx: p.sx, sy: p.sy, text: wLbl, opts: vecOpts(pal.accent, 1) });
          }
        }
      };
      if (isDual) {
        emitBasinLabels(dio2B.basins[0], windData.fsNH, `ซีกเหนือ ${absLat}°N`);
        emitBasinLabels(dio2B.basins[1], windData.fsSH, `ซีกใต้ ${absLat}°S`);
      } else {
        emitBasinLabels(dio2B.basins[0], windData.fs, null);
      }
      return;
    }
  }

  if (isDual) {
    const absLat = Math.max(10, Math.abs(state.latDeg || 20));
    const fsNH = computeWindForces({
      pressureCenterType: state.pressureCenterType || 'L',
      pressureGradHpaPer100Km: state.pressureGradHpa ?? 1.5,
      latDeg: absLat,
      altitudeMode: state.altitudeMode || 'surface',
      frictionCoeff: state.frictionCoeff ?? 0.35,
      radiusKm: stormR,
      isobarCurvaturePct: curvePct
    });
    const fsSH = computeWindForces({
      pressureCenterType: state.pressureCenterType || 'L',
      pressureGradHpaPer100Km: state.pressureGradHpa ?? 1.5,
      latDeg: -absLat,
      altitudeMode: state.altitudeMode || 'surface',
      frictionCoeff: state.frictionCoeff ?? 0.35,
      radiusKm: stormR,
      isobarCurvaturePct: curvePct
    });
    const stacked = rect.w < 430;
    const isLow = fsNH.pressureCenterType === 'L';

    if (isStraight) {
      const boxNH = stacked
        ? { x: rect.x + 8, y: rect.y + 32, w: rect.w - 16, h: Math.max(96, (rect.h - 52) * 0.48) }
        : { x: rect.x + 12, y: rect.y + 34, w: (rect.w - 32) * 0.5, h: rect.h - 46 };
      const boxSH = stacked
        ? { x: rect.x + 8, y: boxNH.y + boxNH.h + 12, w: rect.w - 16, h: Math.max(96, (rect.h - 52) * 0.48) }
        : { x: boxNH.x + boxNH.w + 8, y: rect.y + 34, w: (rect.w - 32) * 0.5, h: rect.h - 46 };
      const nhDir = isLow ? '→' : '←';
      const shDir = isLow ? '←' : '→';
      renderGeostrophicParallel2B(ctx, boxNH, fsNH, dt, isDark, pal, showIso, showForces, labelQueue, true, `ซีกโลกเหนือ (${absLat}°N • ลม ${nhDir})`, windBuf);
      renderGeostrophicParallel2B(ctx, boxSH, fsSH, dt, isDark, pal, showIso, showForces, labelQueue, true, `ซีกโลกใต้ (${absLat}°S • ลม ${shDir})`, windBufSH);
      labelQueue.push({
        sx: rect.x + rect.w * 0.5,
        sy: rect.y + 15,
        text: `เทียบ 2 ซีกโลก • ${modeTxt} • ไอโซบาร์ตรงขนาน (r → ∞)`,
        opts: { tier: 'primary', fontSize: 10.4, priority: 1 }
      });
      return;
    }

    const r = stacked
      ? clamp(Math.min(rect.w * 0.31, (rect.h - 56) * 0.22), 48, 92)
      : clamp(Math.min(rect.w * 0.20, rect.h * 0.33), 56, 134);
    const nhX = stacked ? rect.x + rect.w * 0.50 : rect.x + rect.w * 0.27;
    const nhY = stacked ? rect.y + 42 + r : rect.y + rect.h * 0.54;
    const shX = stacked ? rect.x + rect.w * 0.50 : rect.x + rect.w * 0.73;
    const shY = stacked ? nhY + r * 2 + 44 : rect.y + rect.h * 0.54;

    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.18)' : 'rgba(15,23,42,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (stacked) {
      const my = (nhY + shY) * 0.5;
      ctx.moveTo(rect.x + 20, my); ctx.lineTo(rect.x + rect.w - 20, my);
    } else {
      ctx.moveTo(rect.x + rect.w * 0.5, rect.y + 38); ctx.lineTo(rect.x + rect.w * 0.5, rect.y + rect.h - 18);
    }
    ctx.stroke();
    ctx.restore();

    renderSingleVortex2B(ctx, nhX, nhY, r, fsNH, dt, isDark, pal, showIso, showForces, labelQueue, true, `ซีกโลกเหนือ (${absLat}°N • ${fsNH.rotationSense === 'CCW' ? 'ทวนเข็ม' : 'ตามเข็ม'})`, windBuf, timeSec, showStormClouds);
    renderSingleVortex2B(ctx, shX, shY, r, fsSH, dt, isDark, pal, showIso, showForces, labelQueue, true, `ซีกโลกใต้ (${absLat}°S • ${fsSH.rotationSense === 'CCW' ? 'ทวนเข็ม' : 'ตามเข็ม'})`, windBufSH, timeSec, showStormClouds);

    labelQueue.push({
      sx: rect.x + rect.w * 0.5,
      sy: rect.y + 15,
      text: `เทียบ 2 ซีกโลก • ${isLow ? 'หย่อม L (พายุหมุน)' : 'บริเวณ H'} • ${modeTxt}`,
      opts: { tier: 'primary', fontSize: 10.6, priority: 1 }
    });
    return;
  }

  const fs = computeWindForces({
    pressureCenterType: state.pressureCenterType || 'L',
    pressureGradHpaPer100Km: state.pressureGradHpa ?? 1.5,
    latDeg: state.latDeg ?? 15,
    altitudeMode: state.altitudeMode || 'surface',
    frictionCoeff: state.frictionCoeff ?? 0.35,
    radiusKm: stormR,
    isobarCurvaturePct: curvePct
  });
  const isLow = fs.pressureCenterType === 'L';
  const modeTxtSingle = fs.isNearGeostrophicStorm
    ? 'PGF ≈ CF (พายุหมุน)'
    : modeTxt;

  if (isStraight) {
    const geoBox = {
      x: rect.x + 16,
      y: rect.y + 36,
      w: rect.w - 32,
      h: Math.max(150, rect.h - 52)
    };
    renderGeostrophicParallel2B(ctx, geoBox, fs, dt, isDark, pal, showIso, showForces, labelQueue, false, null, windBuf);
    labelQueue.push({
      sx: rect.x + rect.w * 0.5,
      sy: rect.y + 16,
      text: `${modeTxt} • ไอโซบาร์ตรงขนาน (r → ∞, Fc = 0) • ${fs.windSpeedMs} m/s`,
      opts: { tier: 'primary', fontSize: 10.6, priority: 1 }
    });
    return;
  }

  const mapH = showCross ? rect.h * 0.68 : rect.h;
  const cx = rect.x + rect.w * 0.50;
  const cy = rect.y + mapH * 0.52;
  const maxR = clamp(Math.min(rect.w * 0.36, mapH * 0.43), 58, 175);

  renderSingleVortex2B(ctx, cx, cy, maxR, fs, dt, isDark, pal, showIso, showForces, labelQueue, false, null, windBuf, timeSec, showStormClouds);

  labelQueue.push({
    sx: cx,
    sy: rect.y + 16,
    text: `${isLow ? 'หย่อม L' : 'บริเวณ H'} • ${modeTxtSingle} (${fs.crossIsobarDeg}°) • ${fs.windSpeedMs} m/s`,
    opts: { tier: 'primary', fontSize: 10.6, priority: 1 }
  });

  // 3D Perspective Surface-to-Aloft Cutaway Block (Handout PDF p. 67)
  if (showCross) {
    const cyTop = rect.y + mapH;
    const cH = Math.max(58, rect.h - mapH - 6);
    const slabW = Math.min(240, rect.w * 0.56);
    const gY = cyTop + cH - 14;
    const uY = cyTop + (cH > 96 ? 34 : 26);
    const pDepth = Math.min(18, cH * 0.20);
    const slant = Math.min(22, slabW * 0.11);
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.22)' : 'rgba(15,23,42,0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rect.x + 16, cyTop);
    ctx.lineTo(rect.x + rect.w - 16, cyTop);
    ctx.stroke();

    const drawPlane3D = (midY, fill, edge) => {
      ctx.fillStyle = fill;
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - slabW * 0.5 + slant, midY - pDepth * 0.5);
      ctx.lineTo(cx + slabW * 0.5 - slant, midY - pDepth * 0.5);
      ctx.lineTo(cx + slabW * 0.5 + slant, midY + pDepth * 0.5);
      ctx.lineTo(cx - slabW * 0.5 - slant, midY + pDepth * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };

    // Ground 3D plane & upper translucent reference plane
    drawPlane3D(gY, isLow ? (isDark ? 'rgba(220,38,38,0.18)' : 'rgba(220,38,38,0.12)') : (isDark ? 'rgba(37,99,235,0.18)' : 'rgba(37,99,235,0.12)'), isDark ? 'rgba(148,163,184,0.34)' : 'rgba(51,65,85,0.28)');
    drawPlane3D(uY, isDark ? 'rgba(148,163,184,0.08)' : 'rgba(148,163,184,0.10)', isDark ? 'rgba(148,163,184,0.20)' : 'rgba(51,65,85,0.18)');

    const vPh = (timeSec * 0.72) % 1;
    if (isLow) {
      // Surface convergence -> rising air -> divergence aloft
      const showEyewall = !isEqSingle && fs.pressureGradHpaPer100Km >= 1.5 && showStormClouds;
      drawArrow2D(ctx, cx - slabW * 0.36, gY + 2, cx - (showEyewall ? 16 : 12), gY, pal.accent, 2.0, null, 6);
      drawArrow2D(ctx, cx + slabW * 0.36, gY + 2, cx + (showEyewall ? 16 : 12), gY, pal.accent, 2.0, null, 6);
      if (showEyewall) {
        // Twin-tower 3D Eyewall & Cumulonimbus Anvil flanking a calm narrow central eye!
        drawArrow2D(ctx, cx - 18, gY - 4, cx - 18, uY + 6, pal.lowL, 2.1, null, 6.5);
        drawArrow2D(ctx, cx + 18, gY - 4, cx + 18, uY + 6, pal.lowL, 2.1, null, 6.5);
        drawArrow2D(ctx, cx, uY + 4, cx, gY - 12, isDark ? 'rgba(96, 165, 250, 0.55)' : 'rgba(37, 99, 235, 0.55)', 1.2, [3, 3], 4.8);
        drawArrow2D(ctx, cx - 18, uY, cx - slabW * 0.40, uY - 2, isDark ? '#fb923c' : '#c2410c', 1.9, null, 5.8);
        drawArrow2D(ctx, cx + 18, uY, cx + slabW * 0.40, uY - 2, isDark ? '#fb923c' : '#c2410c', 1.9, null, 5.8);
        drawVolumetricCloud(ctx, cx - 28, uY - 2, 0.62, { isDark, storm: true });
        drawVolumetricCloud(ctx, cx + 28, uY - 2, 0.62, { isDark, storm: true });
        ctx.fillStyle = isDark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(71, 85, 105, 0.20)';
        ctx.fillRect(cx - 26, uY + 2, 16, Math.max(8, gY - uY - 10));
        ctx.fillRect(cx + 10, uY + 2, 16, Math.max(8, gY - uY - 10));
        // Red rising dots inside BOTH eyewall towers + gentle blue sinking dots inside calm eye
        ctx.fillStyle = pal.lowL;
        for (const tx of [cx - 18, cx + 18]) {
          for (let k = 0; k < 2; k += 1) {
            const f = (vPh + k * 0.5) % 1;
            ctx.beginPath(); ctx.arc(tx, (gY - 6) + f * (uY + 8 - (gY - 6)), 2.1, 0, Math.PI * 2); ctx.fill();
          }
        }
        ctx.fillStyle = pal.highH;
        for (let k = 0; k < 2; k += 1) {
          const f = (vPh + k * 0.5) % 1;
          ctx.beginPath(); ctx.arc(cx, (uY + 8) + f * (gY - 14 - (uY + 8)), 1.7, 0, Math.PI * 2); ctx.fill();
        }
      } else {
        drawArrow2D(ctx, cx, gY - 4, cx, uY + 6, pal.lowL, 2.3, null, 7);
        drawArrow2D(ctx, cx - 10, uY, cx - slabW * 0.36, uY - 2, isDark ? '#fb923c' : '#c2410c', 1.8, null, 5.5);
        drawArrow2D(ctx, cx + 10, uY, cx + slabW * 0.36, uY - 2, isDark ? '#fb923c' : '#c2410c', 1.8, null, 5.5);
        drawVolumetricCloud(ctx, cx, uY - 4, 0.72, { isDark, storm: true });
        ctx.fillStyle = pal.lowL;
        for (let k = 0; k < 3; k += 1) {
          const f = (vPh + k / 3) % 1;
          ctx.beginPath();
          ctx.arc(cx + Math.sin(f * Math.PI * 2) * 3, (gY - 6) + f * (uY + 8 - (gY - 6)), 2.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // Subtle rain streaks
      ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.56)' : 'rgba(2, 132, 199, 0.58)';
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      for (const ox of [-24, -14, 14, 24]) {
        const rY = uY + 10 + ((vPh + (ox + 20) * 0.02) % 1) * Math.max(8, gY - uY - 18);
        ctx.moveTo(cx + ox, rY);
        ctx.lineTo(cx + ox - 1.5, rY + 6);
      }
      ctx.stroke();
    } else {
      // Convergence aloft -> subsiding air -> divergence at surface
      drawArrow2D(ctx, cx - slabW * 0.36, uY - 2, cx - 10, uY, isDark ? '#fb923c' : '#c2410c', 1.8, null, 5.5);
      drawArrow2D(ctx, cx + slabW * 0.36, uY - 2, cx + 10, uY, isDark ? '#fb923c' : '#c2410c', 1.8, null, 5.5);
      drawArrow2D(ctx, cx, uY + 4, cx, gY - 4, pal.highH, 2.3, null, 7);
      drawArrow2D(ctx, cx - 12, gY, cx - slabW * 0.36, gY + 2, pal.accent, 2.0, null, 6);
      drawArrow2D(ctx, cx + 12, gY, cx + slabW * 0.36, gY + 2, pal.accent, 2.0, null, 6);
      drawSunDisc(ctx, cx + slabW * 0.34, uY + 6, 9, isDark);
      ctx.fillStyle = pal.highH;
      for (let k = 0; k < 3; k += 1) {
        const f = (vPh + k / 3) % 1;
        ctx.beginPath();
        ctx.arc(cx, (uY + 6) + f * (gY - 6 - (uY + 6)), 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    labelQueue.push({
      sx: cx,
      sy: cyTop + 8,
      text: `ตัดขวาง 3 มิติ: ${fs.weatherTh}`,
      opts: { tier: 'secondary', fontSize: 9.4, priority: 2 }
    });
  }
}

export function renderMode2PressureWind(ctx, rect, state, dtSec = 0, timeSec = 0, layoutOpts = {}) {
  const isDark = layoutOpts.isDark !== false;
  const labelQueue = [];
  const sub = state.mode2SubView || '2A';

  if (sub === '2A') {
    renderSubView2A(ctx, rect, state, dtSec, timeSec, layoutOpts, labelQueue);
  } else {
    renderSubView2B(ctx, rect, state, dtSec, timeSec, layoutOpts, labelQueue);
  }

  const bounds = { minX: rect.x + 8, maxX: rect.x + rect.w - 8, minY: rect.y + 8, maxY: rect.y + rect.h - 8, width: rect.x + rect.w, height: rect.y + rect.h };
  flushCleanLabels(ctx, labelQueue, bounds, {
    isDark,
    minGap: 4,
    dropSecondary: rect.w <= 640
  });
}

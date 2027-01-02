/**
 * Live Analytical Charts (v10) with Dashed Baseline Reference Curves for All 4 Modes.
 * Includes active-month climograph highlight, dynamic Wind Y-scale (no 50 m/s flat clamp),
 * Ozone/Latitude interactive atmosphere profile, Precip+Pressure overlay, & Light-Mode contrast.
 */

import {
  computeLatitudeInsolationProfile,
  computeAtmosphereProfile,
  computeInsolationAtLatitude,
  computeSolarDeclinationDeg,
  computeAtmosphereTemperatureC
} from '../core/physics-radiation.js?v=63';
import { getStationClimograph } from '../core/climate-data.js?v=63';
import { computeWindForces } from '../core/physics-wind.js?v=63';
import { computeLatitudinalProfile } from '../core/physics-circulation3d.js?v=63';
import { computeENSOState } from '../core/physics-ocean-enso.js?v=63';

function setupHiDpiCanvas(canvas) {
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(240, Math.round(rect.width || canvas.clientWidth || 360));
  const h = Math.max(180, Math.round(rect.height || 220));
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function drawAxes(ctx, padL, padT, pw, ph, isDark, gridRows = 4, gridCols = 4) {
  ctx.save();
  ctx.setLineDash([2, 4]);
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.16)' : 'rgba(15,23,42,0.12)';
  ctx.lineWidth = 0.8;
  for (let r = 1; r <= gridRows; r += 1) {
    const gy = padT + (r / gridRows) * ph;
    ctx.beginPath(); ctx.moveTo(padL, gy); ctx.lineTo(padL + pw, gy); ctx.stroke();
  }
  for (let c = 1; c <= gridCols; c += 1) {
    const gx = padL + (c / gridCols) * pw;
    ctx.beginPath(); ctx.moveTo(gx, padT); ctx.lineTo(gx, padT + ph); ctx.stroke();
  }
  ctx.restore();

  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.40)' : 'rgba(15,23,42,0.34)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL, padT + ph);
  ctx.lineTo(padL + pw, padT + ph);
  ctx.stroke();
}

export function drawInsolationChart(canvas, state, isDark) {
  const s = setupHiDpiCanvas(canvas);
  if (!s) return;
  const { ctx, w, h } = s;
  ctx.clearRect(0, 0, w, h);

  const padL = 44, padR = 16, padT = 22, padB = 28;
  const pw = w - padL - padR, ph = h - padT - padB;
  drawAxes(ctx, padL, padT, pw, ph, isDark);

  const base = computeLatitudeInsolationProfile(2, 23.5, 5); // Equinox (dec = 0°)
  const cur = computeLatitudeInsolationProfile(state.monthIndex ?? 5, state.axialTiltDeg ?? 23.5, 5);
  const xOf = (lat) => padL + ((lat + 90) / 180) * pw;
  const yOf = (val) => padT + ph - (Math.min(1580, Math.max(0, val)) / 1580) * ph;

  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.58)' : 'rgba(51,65,85,0.68)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  base.points.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(p.latDeg), yOf(p.noonFluxWm2)) : ctx.lineTo(xOf(p.latDeg), yOf(p.noonFluxWm2))));
  ctx.stroke();
  ctx.restore();

  const ag = ctx.createLinearGradient(0, padT, 0, padT + ph);
  ag.addColorStop(0, isDark ? 'rgba(52,211,153,0.26)' : 'rgba(5,150,105,0.22)');
  ag.addColorStop(1, 'rgba(5,150,105,0)');
  ctx.fillStyle = ag;
  ctx.beginPath();
  cur.points.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(p.latDeg), yOf(p.noonFluxWm2)) : ctx.lineTo(xOf(p.latDeg), yOf(p.noonFluxWm2))));
  ctx.lineTo(xOf(90), padT + ph);
  ctx.lineTo(xOf(-90), padT + ph);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = isDark ? '#34d399' : '#059669';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  cur.points.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(p.latDeg), yOf(p.noonFluxWm2)) : ctx.lineTo(xOf(p.latDeg), yOf(p.noonFluxWm2))));
  ctx.stroke();

  const pLat = Number(state.probeLatDeg ?? 15);
  const dec = computeSolarDeclinationDeg(state.monthIndex ?? 5, state.axialTiltDeg ?? 23.5);
  const pIns = computeInsolationAtLatitude(pLat, dec);
  ctx.fillStyle = isDark ? '#fbbf24' : '#d97706';
  ctx.beginPath();
  ctx.arc(xOf(pLat), yOf(pIns.noonFluxWm2), 4, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isDark ? '#94a3b8' : '#334155';
  ctx.font = '500 10px Sarabun, sans-serif';
  ctx.textAlign = 'center';
  for (const [lat, lbl] of [[-90, '90°S'], [-45, '45°S'], [0, '0°'], [45, '45°N'], [90, '90°N']]) ctx.fillText(lbl, xOf(lat), h - 10);
  ctx.textAlign = 'right';
  for (const f of [0, 700, 1400]) ctx.fillText(`${f}`, padL - 6, yOf(f) + 3);
  ctx.textAlign = 'left';
  ctx.fillText('W/m² (TOA เที่ยงวัน)', padL + 4, padT - 6);
}

export function drawClimographChart(canvas, stationId, isDark, activeMonthIdx = -1) {
  const s = setupHiDpiCanvas(canvas);
  if (!s) return;
  const { ctx, w, h } = s;
  ctx.clearRect(0, 0, w, h);

  const st = getStationClimograph(stationId);
  const padL = 38, padR = 36, padT = 18, padB = 26;
  const pw = w - padL - padR, ph = h - padT - padB;
  drawAxes(ctx, padL, padT, pw, ph, isDark);

  const maxRain = Math.max(800, Math.ceil((Math.max(...st.months.map((m) => m.rainMm)) * 1.15) / 100) * 100);
  const bw = (pw / 12) * 0.62;
  st.months.forEach((m, i) => {
    const x = padL + (i + 0.5) * (pw / 12) - bw / 2;
    const bh = (Math.min(maxRain, m.rainMm) / maxRain) * ph;
    const isSel = i === activeMonthIdx;
    ctx.fillStyle = isSel
      ? (isDark ? '#38bdf8' : '#0369a1')
      : (isDark ? 'rgba(56, 189, 248, 0.50)' : 'rgba(2, 132, 199, 0.45)');
    ctx.fillRect(x, padT + ph - bh, bw, bh);
  });

  // 60 mm Köppen dry-month threshold with crisp contrast & inline label
  const y60 = padT + ph - (60 / maxRain) * ph;
  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = isDark ? 'rgba(125, 211, 252, 0.72)' : 'rgba(3, 105, 161, 0.78)';
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(padL, y60);
  ctx.lineTo(padL + pw, y60);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = isDark ? 'rgba(251,191,36,0.40)' : 'rgba(180,83,9,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padL + pw, padT);
  ctx.lineTo(padL + pw, padT + ph);
  ctx.stroke();

  const yTemp = (t) => padT + ph - ((Math.max(18, Math.min(34, t)) - 18) / 16) * ph;
  ctx.strokeStyle = isDark ? '#fbbf24' : '#b45309';
  ctx.lineWidth = 2.1;
  ctx.beginPath();
  st.months.forEach((m, i) => {
    const x = padL + (i + 0.5) * (pw / 12);
    if (i === 0) ctx.moveTo(x, yTemp(m.tempC));
    else ctx.lineTo(x, yTemp(m.tempC));
  });
  ctx.stroke();

  ctx.fillStyle = isDark ? '#94a3b8' : '#334155';
  ctx.font = '500 9px Sarabun, sans-serif';
  ctx.textAlign = 'center';
  st.months.forEach((m, i) => {
    if (w < 330 && i % 2 === 1) return;
    ctx.fillStyle = i === activeMonthIdx ? (isDark ? '#38bdf8' : '#0369a1') : (isDark ? '#94a3b8' : '#334155');
    ctx.fillText(m.m, padL + (i + 0.5) * (pw / 12), h - 9);
  });
  ctx.fillStyle = isDark ? '#94a3b8' : '#334155';
  ctx.textAlign = 'right';
  for (const r of [0, 400, 800]) ctx.fillText(`${r}`, padL - 5, padT + ph - (r / maxRain) * ph + 3);
  ctx.textAlign = 'left';
  ctx.fillText('mm', padL + 4, padT + 8);
  ctx.fillStyle = isDark ? '#7dd3fc' : '#0369a1';
  ctx.textAlign = 'right';
  ctx.fillText('60mm', padL + pw - 2, y60 - 4);
  ctx.fillStyle = isDark ? '#6ee7b7' : '#047857';
  ctx.font = '600 9px Sarabun, sans-serif';
  ctx.fillText(`ต่ำสุด ${st.driestMonthMm} mm → ${st.koppen}`, padL + pw - 2, padT + 8);
  ctx.textAlign = 'left';
  ctx.fillStyle = isDark ? '#fbbf24' : '#b45309';
  for (const t of [18, 22, 26, 30, 34]) ctx.fillText(`${t}°C`, padL + pw + 3, yTemp(t) + 3);
}

export function drawWindProfileChart(canvas, state, isDark) {
  const s = setupHiDpiCanvas(canvas);
  if (!s) return;
  const { ctx, w, h } = s;
  ctx.clearRect(0, 0, w, h);

  const padL = 40, padR = 16, padT = 18, padB = 28;
  const pw = w - padL - padR, ph = h - padT - padB;
  drawAxes(ctx, padL, padT, pw, ph, isDark);

  const gradHpa = state.pressureGradHpa ?? 1.5;
  const radiusKm = state.stormRadiusKm ?? 600;
  const curvePct = state.altitudeMode === 'geostrophic' ? 0 : (state.isobarCurvaturePct ?? 0);

  const basePts = [];
  const curPts = [];
  let peak = 25;
  for (let lat = -60; lat <= 60; lat += 2.5) {
    const fb = computeWindForces({
      pressureCenterType: state.pressureCenterType,
      pressureGradHpaPer100Km: gradHpa,
      latDeg: lat,
      altitudeMode: 'geostrophic',
      frictionCoeff: 0,
      radiusKm,
      isobarCurvaturePct: 0
    });
    const fc = computeWindForces({
      pressureCenterType: state.pressureCenterType,
      pressureGradHpaPer100Km: gradHpa,
      latDeg: lat,
      altitudeMode: state.altitudeMode,
      frictionCoeff: state.frictionCoeff,
      radiusKm,
      isobarCurvaturePct: curvePct
    });
    if (Math.abs(lat) >= 5) peak = Math.max(peak, fb.windSpeedMs, fc.windSpeedMs);
    basePts.push({ lat, v: fb.windSpeedMs });
    curPts.push({ lat, v: fc.windSpeedMs });
  }
  const maxSpd = Math.ceil((peak * 1.15) / 20) * 20;
  const xOf = (lat) => padL + ((lat + 60) / 120) * pw;
  const yOf = (spd) => padT + ph - (Math.min(maxSpd, Math.max(0, spd)) / maxSpd) * ph;

  // Equatorial ±5° undefined geostrophic zone shaded band (f → 0)
  const xBandL = xOf(-5);
  const xBandR = xOf(5);
  ctx.save();
  ctx.fillStyle = isDark ? 'rgba(251, 191, 36, 0.16)' : 'rgba(217, 119, 6, 0.15)';
  ctx.fillRect(xBandL, padT, xBandR - xBandL, ph);
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = isDark ? 'rgba(251, 191, 36, 0.58)' : 'rgba(180, 83, 9, 0.55)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(xBandL, padT); ctx.lineTo(xBandL, padT + ph);
  ctx.moveTo(xBandR, padT); ctx.lineTo(xBandR, padT + ph);
  ctx.stroke();
  ctx.restore();

  // Baseline frictionless geostrophic curve (stop at -5°, resume at +5°)
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.60)' : 'rgba(51,65,85,0.68)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  let penB = false;
  for (const p of basePts) {
    if (Math.abs(p.lat) < 5) { penB = false; continue; }
    if (!penB) { ctx.moveTo(xOf(p.lat), yOf(p.v)); penB = true; }
    else ctx.lineTo(xOf(p.lat), yOf(p.v));
  }
  ctx.stroke();
  ctx.restore();

  // Current curve (solid outside ±5°; dotted surface indicator inside ±5°)
  ctx.strokeStyle = isDark ? '#34d399' : '#059669';
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  let penC = false;
  for (const p of curPts) {
    if (Math.abs(p.lat) < 5) { penC = false; continue; }
    if (!penC) { ctx.moveTo(xOf(p.lat), yOf(p.v)); penC = true; }
    else ctx.lineTo(xOf(p.lat), yOf(p.v));
  }
  ctx.stroke();

  if (state.altitudeMode === 'surface') {
    ctx.save();
    ctx.setLineDash([2, 3]);
    ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.70)' : 'rgba(5, 150, 105, 0.72)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    let penS = false;
    for (const p of curPts) {
      if (Math.abs(p.lat) > 5) { penS = false; continue; }
      if (!penS) { ctx.moveTo(xOf(p.lat), yOf(p.v)); penS = true; }
      else ctx.lineTo(xOf(p.lat), yOf(p.v));
    }
    ctx.stroke();
    ctx.restore();
  }

  // Clear annotation for the ±5° equatorial band
  ctx.save();
  const noteSize = w < 350 ? 8.0 : 8.8;
  ctx.font = `600 ${noteSize}px Sarabun, sans-serif`;
  ctx.textAlign = 'center';
  const noteX = xOf(0);
  const noteY1 = padT + 14;
  const noteY2 = padT + 26;
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.lineWidth = 3;
  ctx.strokeStyle = isDark ? 'rgba(6, 11, 25, 0.88)' : 'rgba(248, 250, 252, 0.90)';
  ctx.fillStyle = isDark ? '#fcd34d' : '#92400e';
  const line1 = 'เขตใกล้ศูนย์สูตร (±5°): f → 0';
  const line2 = w < 350 ? 'จีโอสโตรฟิกไม่นิยาม' : 'สมดุลจีโอสโตรฟิกไม่นิยาม (ลมจริงพัดข้ามไอโซบาร์)';
  ctx.strokeText(line1, noteX, noteY1);
  ctx.fillText(line1, noteX, noteY1);
  ctx.strokeText(line2, noteX, noteY2);
  ctx.fillText(line2, noteX, noteY2);
  ctx.restore();

  // Live latitude dot(s) — both hemispheres in dual comparison mode!
  const cLat = Math.max(-60, Math.min(60, Number(state.latDeg ?? 15)));
  const dots = state.windHemiView === 'dual' ? [Math.max(10, Math.abs(cLat)), -Math.max(10, Math.abs(cLat))] : [cLat];
  ctx.fillStyle = isDark ? '#fbbf24' : '#d97706';
  for (const dl of dots) {
    const cF = computeWindForces({
      pressureCenterType: state.pressureCenterType,
      pressureGradHpaPer100Km: gradHpa,
      latDeg: dl,
      altitudeMode: state.altitudeMode,
      frictionCoeff: state.frictionCoeff,
      radiusKm,
      isobarCurvaturePct: curvePct
    });
    ctx.beginPath();
    ctx.arc(xOf(dl), yOf(cF.windSpeedMs), 4, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = isDark ? '#94a3b8' : '#334155';
  ctx.font = '500 10px Sarabun, sans-serif';
  ctx.textAlign = 'center';
  for (const [lat, lbl] of [[-60, '60°S'], [-30, '30°S'], [0, '0°'], [30, '30°N'], [60, '60°N']]) ctx.fillText(lbl, xOf(lat), h - 10);
  ctx.textAlign = 'right';
  for (const sp of [0, maxSpd / 2, maxSpd]) ctx.fillText(`${Math.round(sp)}`, padL - 5, yOf(sp) + 3);
  ctx.textAlign = 'left';
  ctx.fillText('m/s', padL + 4, padT + 9);
}

export function drawCirculationProfileChart(canvas, state, isDark) {
  const s = setupHiDpiCanvas(canvas);
  if (!s) return;
  const { ctx, w, h } = s;
  ctx.clearRect(0, 0, w, h);

  const padL = 44, padR = 16, padT = 16, padB = 28;
  const pw = w - padL - padR, ph = h - padT - padB;
  drawAxes(ctx, padL, padT, pw, ph, isDark);

  const om = state.omegaScale !== undefined ? Number(state.omegaScale) : (state.rotatingEarth === false ? 0 : 1);
  const base = computeLatitudinalProfile({ rotating: false, omegaScale: 0, monthIndex: state.monthIndex ?? 5, axialTiltDeg: state.axialTiltDeg ?? 23.5, stepDeg: 5 });
  const cur = computeLatitudinalProfile({ rotating: om > 0.08, omegaScale: om, monthIndex: state.monthIndex ?? 5, axialTiltDeg: state.axialTiltDeg ?? 23.5, stepDeg: 5 });
  const xOf = (lat) => padL + ((lat + 90) / 180) * pw;
  const yOf = (hpa) => padT + ph - ((Math.max(990, Math.min(1030, hpa)) - 990) / 40) * ph;
  const yPr = (pr) => padT + ph - (Math.max(0, Math.min(1, pr)) * ph * 0.72);

  // Faint green precipitation index fill behind pressure line (links H=dry, L=wet!)
  ctx.fillStyle = isDark ? 'rgba(52, 211, 153, 0.14)' : 'rgba(5, 150, 105, 0.12)';
  ctx.beginPath();
  ctx.moveTo(xOf(-90), padT + ph);
  cur.points.forEach((p) => ctx.lineTo(xOf(p.latDeg), yPr(p.precipIndex)));
  ctx.lineTo(xOf(90), padT + ph);
  ctx.closePath();
  ctx.fill();

  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.58)' : 'rgba(51,65,85,0.68)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  base.points.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(p.latDeg), yOf(p.pressureHpa)) : ctx.lineTo(xOf(p.latDeg), yOf(p.pressureHpa))));
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = isDark ? '#60a5fa' : '#2563eb';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  cur.points.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(p.latDeg), yOf(p.pressureHpa)) : ctx.lineTo(xOf(p.latDeg), yOf(p.pressureHpa))));
  ctx.stroke();

  ctx.fillStyle = isDark ? '#94a3b8' : '#334155';
  ctx.font = '500 10px Sarabun, sans-serif';
  ctx.textAlign = 'center';
  for (const [lat, lbl] of [[-90, '90°S'], [-60, '60°S'], [-30, '30°S'], [0, '0°'], [30, '30°N'], [60, '60°N'], [90, '90°N']]) {
    if (w < 320 && Math.abs(lat) === 60) continue;
    ctx.fillText(lbl, xOf(lat), h - 10);
  }
  ctx.textAlign = 'right';
  for (const hp of [990, 1000, 1010, 1020, 1030]) ctx.fillText(`${hp}`, padL - 5, yOf(hp) + 3);
  ctx.textAlign = 'left';
  ctx.fillText('hPa • เขียว=ฝน', padL + 4, padT + 9);
}

export function drawENSOThermoclineChart(canvas, state, isDark) {
  const s = setupHiDpiCanvas(canvas);
  if (!s) return;
  const { ctx, w, h } = s;
  ctx.clearRect(0, 0, w, h);

  const enso = computeENSOState(state.oniIndex ?? 0);
  const padL = 44, padR = 16, padT = 16, padB = 28;
  const pw = w - padL - padR, ph = h - padT - padB;
  drawAxes(ctx, padL, padT, pw, ph, isDark, 5, 4);

  const xOf = (f) => padL + f * pw;
  const yOf = (d) => padT + (Math.max(0, Math.min(250, d)) / 250) * ph;

  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.58)' : 'rgba(51,65,85,0.68)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(xOf(0), yOf(170));
  ctx.lineTo(xOf(1), yOf(50));
  ctx.stroke();
  ctx.restore();

  const eg = ctx.createLinearGradient(0, padT, 0, padT + ph);
  eg.addColorStop(0, isDark ? 'rgba(251,146,60,0.30)' : 'rgba(251,146,60,0.22)');
  eg.addColorStop(1, 'rgba(249,115,22,0.03)');
  ctx.fillStyle = eg;
  ctx.beginPath();
  ctx.moveTo(xOf(0), padT);
  ctx.lineTo(xOf(1), padT);
  for (let i = enso.profile.length - 1; i >= 0; i -= 1) {
    const p = enso.profile[i];
    ctx.lineTo(xOf(p.f), yOf(p.depthM));
  }
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = isDark ? '#fbbf24' : '#b45309';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  enso.profile.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(p.f), yOf(p.depthM)) : ctx.lineTo(xOf(p.f), yOf(p.depthM))));
  ctx.stroke();

  ctx.save();
  ctx.strokeStyle = isDark ? 'rgba(56,189,248,0.45)' : 'rgba(2,132,199,0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(padL, padT);
  ctx.lineTo(padL + pw, padT);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = isDark ? '#e2e8f0' : '#0f172a';
  ctx.font = '600 10px Sarabun, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText('ไทย/อินโดฯ', padL + 4, padT + 12);
  ctx.textAlign = 'right';
  ctx.fillText('เปรู', padL + pw - 4, padT + 12);
  ctx.fillStyle = isDark ? '#94a3b8' : '#334155';
  ctx.font = '500 10px Sarabun, sans-serif';
  ctx.textAlign = 'center';
  enso.profile.forEach((p, i) => {
    if (w < 320 ? i % 5 === 0 : i % 2 === 0) ctx.fillText(p.lonLabel, xOf(p.f), h - 10);
  });
  ctx.textAlign = 'right';
  for (const d of [0, 50, 100, 150, 200, 250]) ctx.fillText(`${d}m`, padL - 5, yOf(d) + 3);
}

export function drawAtmosphereMiniChart(canvas, state, isDark) {
  const s = setupHiDpiCanvas(canvas);
  if (!s) return;
  const { ctx, w, h } = s;
  ctx.clearRect(0, 0, w, h);

  const atmoOpts = { ozonePct: state.ozonePct ?? 100, latDeg: state.atmoLatDeg ?? 45 };
  const prof = computeAtmosphereProfile(3, atmoOpts);
  const stdProf = computeAtmosphereProfile(3);
  const padL = 42, padR = 14, padT = 16, padB = 26;
  const pw = w - padL - padR, ph = h - padT - padB;
  drawAxes(ctx, padL, padT, pw, ph, isDark, 4, 5);

  const xOf = (t) => padL + ((Math.max(-100, Math.min(200, t)) + 100) / 300) * pw;
  const yOf = (km) => padT + ph - (km / 120) * ph;

  // Mesopause band (80–85 km)
  ctx.save();
  ctx.fillStyle = isDark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(2, 132, 199, 0.12)';
  ctx.fillRect(padL, yOf(85), pw, yOf(80) - yOf(85));
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = isDark ? 'rgba(251,191,36,0.70)' : 'rgba(180,83,9,0.78)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(padL, yOf(90));
  ctx.lineTo(padL + pw, yOf(90));
  ctx.stroke();

  // Standard-atmosphere dashed reference curve (100% ozone, 45° lat)
  ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.52)' : 'rgba(51,65,85,0.58)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  stdProf.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(p.tempC), yOf(p.altKm)) : ctx.lineTo(xOf(p.tempC), yOf(p.altKm))));
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = isDark ? '#fb7185' : '#e11d48';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  prof.forEach((p, i) => (i === 0 ? ctx.moveTo(xOf(p.tempC), yOf(p.altKm)) : ctx.lineTo(xOf(p.tempC), yOf(p.altKm))));
  ctx.stroke();

  const pKm = Math.max(0, Math.min(120, Number(state.probeAltKm ?? 28)));
  const pT = computeAtmosphereTemperatureC(pKm, atmoOpts);
  ctx.fillStyle = isDark ? '#34d399' : '#059669';
  ctx.beginPath();
  ctx.arc(xOf(pT), yOf(pKm), 4, 0, Math.PI * 2);
  ctx.fill();

  const haloCol = isDark ? 'rgba(9, 17, 30, 0.92)' : 'rgba(255, 255, 255, 0.95)';
  const drawChartNote = (txt, x, y, fill) => {
    ctx.save();
    ctx.font = '600 9.0px Sarabun, sans-serif';
    ctx.textAlign = 'right';
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = haloCol;
    ctx.strokeText(txt, x, y);
    ctx.fillStyle = fill;
    ctx.fillText(txt, x, y);
    ctx.restore();
  };
  drawChartNote('โฮโมพอส / เทอร์โบพอส (~90 km)', padL + pw - 4, yOf(90) - 4, isDark ? '#fbbf24' : '#b45309');
  drawChartNote('เมโซพอส (80–85 km)', padL + pw - 4, yOf(80) + 10, isDark ? '#7dd3fc' : '#0369a1');
  ctx.fillStyle = isDark ? '#94a3b8' : '#334155';
  ctx.textAlign = 'right';
  for (const km of [0, 30, 60, 90, 120]) ctx.fillText(`${km}km`, padL - 4, yOf(km) + 3);
  ctx.textAlign = 'center';
  for (const t of [-100, -40, 20, 80, 140, 200]) ctx.fillText(`${t}°C`, xOf(t), h - 9);
}

export function renderLiveCharts(state, isDark) {
  const mIdx = ((Number(state.monthIndex ?? 5) % 12) + 12) % 12;
  drawInsolationChart(document.getElementById('acChartInsolation'), state, isDark);
  drawClimographChart(document.getElementById('acChartClimoA'), state.stationA || 'chiang-mai', isDark, mIdx);
  drawClimographChart(document.getElementById('acChartClimoB'), state.stationB || 'nakhon-si', isDark, mIdx);
  drawAtmosphereMiniChart(document.getElementById('acChartAtmosphere'), state, isDark);
  drawWindProfileChart(document.getElementById('acChartWind'), state, isDark);
  drawCirculationProfileChart(document.getElementById('acChartCirculation'), state, isDark);
  drawENSOThermoclineChart(document.getElementById('acChartENSO'), state, isDark);
}

/**
 * Mode 3 Pure Physics (v10): Continuous Omega-Scale 1-Cell <-> 3-Cell+ Circulation,
 * Upper-Tropospheric Anti-Trades & Rossby Jet Streams, Seasonal ITCZ,
 * and Smooth C^1 NW->SE Asian Monsoon Trough & Vector Field.
 * Zero DOM / Canvas imports — Standard Meteorology Textbook Reference.
 */

import { computeSolarDeclinationDeg, clamp } from './physics-radiation.js??v=38';

export const CELL_DEFINITIONS = [
  { id: 'hadley', nameTh: 'เซลล์แฮดลีย์', minAbsLat: 0, maxAbsLat: 30, windTh: 'ลมค้า (Trade Winds)' },
  { id: 'ferrel', nameTh: 'เซลล์เฟอร์เรล', minAbsLat: 30, maxAbsLat: 60, windTh: 'ลมตะวันตก (Westerlies)' },
  { id: 'polar', nameTh: 'เซลล์โพลาร์', minAbsLat: 60, maxAbsLat: 90, windTh: 'ลมขั้วโลก (Polar Easterlies)' }
];

/**
 * Thermal equator (ITCZ) migrates seasonally with a lag & land-ocean damping factor.
 */
export function computeITCZLatitude(monthIndex = 5, axialTiltDeg = 23.5) {
  const dec = computeSolarDeclinationDeg(monthIndex, axialTiltDeg);
  return Number(clamp(2 + dec * 0.52, -16, 18).toFixed(1));
}

/**
 * Continuous cell boundaries governed by planetary rotation scale omegaScale (0..2.5).
 * At omegaScale = 1.0 -> exact Earth Hadley (30°) and Polar Front (60°).
 * At omegaScale <= 0.08 -> single thermally direct 1-Cell circulation.
 */
export function getCellBoundaries(omegaScale = 1, itczLat = 0) {
  const om = clamp(omegaScale, 0, 3.0);
  if (om <= 0.08) {
    return { rotating: false, omegaScale: om, itczLat, latHadley: 90, latPolar: 90 };
  }
  const tRot = clamp((om - 0.08) / 0.27, 0, 1);
  const sRot = tRot * tRot * (3 - 2 * tRot);
  const hTarget = clamp(30 / Math.pow(om, 0.42), 16, 68);
  const pTarget = clamp(hTarget * 2, 38, 86);
  const latHadley = 90 * (1 - sRot) + hTarget * sRot;
  const latPolar = 90 * (1 - sRot) + pTarget * sRot;
  return {
    rotating: true,
    omegaScale: om,
    itczLat,
    latHadley: Number(latHadley.toFixed(1)),
    latPolar: Number(latPolar.toFixed(1))
  };
}

export function computeGlobalWindAtLat(latDeg, { rotating = true, omegaScale, monthIndex = 5, axialTiltDeg = 23.5 } = {}) {
  const lat = clamp(latDeg, -90, 90);
  const itczLat = computeITCZLatitude(monthIndex, axialTiltDeg);
  const om = omegaScale !== undefined ? clamp(omegaScale, 0, 3.0) : (rotating ? 1.0 : 0.0);
  const bounds = getCellBoundaries(om, itczLat);
  const absLat = Math.abs(lat);
  const isNorth = lat >= 0;

  if (!bounds.rotating) {
    const absD = Math.abs(lat - itczLat);
    return {
      latDeg: lat,
      rotating: false,
      omegaScale: om,
      itczLat,
      latHadley: 90,
      latPolar: 90,
      cellNameTh: 'เซลล์เดี่ยว (โลกไม่หมุน)',
      beltNameTh: 'ลมผิวพื้นพัดตรงจากขั้วโลกสู่ศูนย์สูตร',
      pressureType: absD < 10 ? 'L' : (absLat > 78 ? 'H' : '—'),
      surfaceZonal: 0,
      surfaceMeridional: absD < 2.5 ? 0 : (lat > itczLat ? -1 : 1),
      precipIndex: Number((0.18 + 0.82 * Math.exp(-Math.pow((lat - itczLat) / 14, 2))).toFixed(2)),
      pressureHpa: Number((1016 - 10 * Math.exp(-Math.pow((lat - itczLat) / 18, 2)) + 14 * Math.pow(absLat / 90, 2)).toFixed(1))
    };
  }

  const { latHadley, latPolar } = bounds;
  const corScale = clamp(Math.pow(om, 0.35), 0.35, 1.35);
  let cellNameTh = 'เซลล์แฮดลีย์';
  let beltNameTh = isNorth ? 'ลมค้าตะวันออกเฉียงเหนือ' : 'ลมค้าตะวันออกเฉียงใต้';
  let pressureType = '—';

  // Smooth C^1 zonal & meridional profiles across ITCZ, Horse Latitudes & Polar Front
  const itczDist = Math.abs(lat - itczLat);
  const subTropDist = Math.abs(absLat - latHadley);
  const polarDist = Math.abs(absLat - latPolar);
  const eqFade = Math.tanh(itczDist / 2.8);
  const subFade = Math.tanh(subTropDist / 3.0);

  let surfaceZonal = 0;
  let surfaceMeridional = 0;

  if (absLat < latHadley) {
    const towardItcz = lat > itczLat ? -0.58 : 0.58;
    const isCrossSide = (lat >= 0 && lat < itczLat) || (lat <= 0 && lat > itczLat);
    if (isCrossSide) {
      const blend = Math.tanh(Math.abs(lat) / 2.8);
      surfaceZonal = (-0.82 * (1 - blend) + 0.45 * blend) * Math.min(1.15, corScale) * eqFade * subFade;
      beltNameTh = lat === 0
        ? 'ลมค้าข้ามเส้นศูนย์สูตร'
        : (lat > 0 ? 'ลมค้าตะวันออกเฉียงใต้ข้ามศูนย์สูตร (เบี่ยงเป็น SW)' : 'ลมค้าตะวันออกเฉียงเหนือข้ามศูนย์สูตร (เบี่ยงเป็น NW)');
    } else {
      surfaceZonal = -0.82 * Math.min(1.18, corScale) * eqFade * subFade;
    }
    surfaceMeridional = towardItcz * eqFade * subFade;
    if (itczDist < 3.5) {
      pressureType = 'L';
      beltNameTh = 'ร่องความกดอากาศต่ำ (ITCZ)';
    } else if (subTropDist <= 3.5) {
      pressureType = 'H';
      cellNameTh = 'ละติจูดม้า (Horse Latitudes)';
      beltNameTh = 'อากาศจมตัว ลมสงบ';
    }
  } else if (absLat < latPolar) {
    const pfFade = Math.tanh(polarDist / 3.2);
    cellNameTh = 'เซลล์เฟอร์เรล';
    beltNameTh = 'ลมประจำตะวันตก (Westerlies)';
    // Smooth eastward Westerlies (blend across polar front with gentle eastward component — no flat horizontal bar!)
    surfaceZonal = (0.35 + 0.52 * pfFade) * Math.min(1.22, corScale) * subFade;
    surfaceMeridional = (isNorth ? 0.46 : -0.46) * subFade * pfFade;
    if (subTropDist <= 3.5) {
      pressureType = 'H';
      cellNameTh = 'ละติจูดม้า (Horse Latitudes)';
      beltNameTh = 'อากาศจมตัว ลมสงบ';
    } else if (polarDist <= 4.5) {
      pressureType = 'L';
      cellNameTh = 'แนวปะทะอากาศขั้วโลก (Polar Front)';
      beltNameTh = 'อากาศยกตัว ฝนตกชุก';
    }
  } else {
    const pfFade = Math.tanh(polarDist / 3.2);
    cellNameTh = 'เซลล์โพลาร์';
    beltNameTh = 'ลมตะวันออกขั้วโลก (Polar Easterlies)';
    surfaceZonal = (-0.78 * pfFade + 0.25 * (1 - pfFade)) * Math.min(1.15, corScale);
    surfaceMeridional = (isNorth ? -0.48 : 0.48) * pfFade;
    if (polarDist <= 4.5) {
      pressureType = 'L';
      cellNameTh = 'แนวปะทะอากาศขั้วโลก (Polar Front)';
      beltNameTh = 'อากาศยกตัว ฝนตกชุก';
    } else if (absLat > 80) {
      pressureType = 'H';
    }
  }

  const itczPeak = Math.exp(-Math.pow((lat - itczLat) / 10, 2));
  const subTropDip = Math.exp(-Math.pow((absLat - latHadley) / 9, 2));
  const polarFrontPeak = Math.exp(-Math.pow((absLat - latPolar) / 9, 2));
  const polarHigh = Math.exp(-Math.pow((absLat - 90) / 12, 2));

  const pressureHpa = 1013 - 9 * itczPeak + 10 * subTropDip - 15 * polarFrontPeak + 11 * polarHigh;
  const precipIndex = clamp(0.14 + 0.86 * itczPeak - 0.12 * subTropDip + 0.56 * polarFrontPeak - 0.08 * polarHigh, 0.04, 1);

  return {
    latDeg: lat,
    rotating: true,
    omegaScale: om,
    itczLat,
    latHadley,
    latPolar,
    cellNameTh,
    beltNameTh,
    pressureType,
    surfaceZonal: Number(surfaceZonal.toFixed(4)),
    surfaceMeridional: Number(surfaceMeridional.toFixed(4)),
    precipIndex: Number(precipIndex.toFixed(2)),
    pressureHpa: Number(pressureHpa.toFixed(1))
  };
}

/**
 * Upper-tropospheric (~200-300 hPa, 10-12 km) circulation:
 *   - Non-rotating (omega <= 0.08): pure poleward return aloft from ITCZ.
 *   - Rotating: Hadley anti-trades (poleward + eastward), Ferrel upper return (equatorward + eastward),
 *     Polar upper branch, plus Subtropical (~latHadley) & Polar Front (~latPolar) Westerly Jet Streams.
 */
export function computeUpperWindAtLat(latDeg, { rotating = true, omegaScale, monthIndex = 5, axialTiltDeg = 23.5 } = {}) {
  const lat = clamp(latDeg, -90, 90);
  const itczLat = computeITCZLatitude(monthIndex, axialTiltDeg);
  const om = omegaScale !== undefined ? clamp(omegaScale, 0, 3.0) : (rotating ? 1.0 : 0.0);
  const bounds = getCellBoundaries(om, itczLat);

  if (!bounds.rotating) {
    const dir = lat >= itczLat ? 1 : -1;
    const fade = Math.tanh(Math.abs(lat - itczLat) / 4);
    return { u: 0, v: Number((dir * 0.82 * fade).toFixed(4)), jetStrength: 0, latHadley: 90, latPolar: 90 };
  }

  const { latHadley, latPolar } = bounds;
  const absLat = Math.abs(lat);
  const hemi = lat >= 0 ? 1 : -1;
  const subJet = Math.exp(-Math.pow((absLat - latHadley) / 6.5, 2));
  const polarJet = Math.exp(-Math.pow((absLat - latPolar) / 7.0, 2));
  const jetStrength = clamp((subJet * 0.95 + polarJet * 1.15) * Math.pow(om, 0.45), 0, 1.5);

  // Smooth C^1 zonal profile across all 3 cells (no step jumps at 30° or 60°, weak tropical easterlies near ITCZ)
  const itczEast = -0.18 * Math.exp(-Math.pow((lat - itczLat) / 5.5, 2));
  const u = itczEast + (0.28 + 0.92 * Math.max(subJet, polarJet)) * Math.pow(om, 0.4);
  let v = 0;
  if (absLat < latHadley) {
    // Hadley anti-trades: flow poleward from ITCZ, smoothly returning to 0 at both ITCZ and latHadley
    const dirFromItcz = lat >= itczLat ? 1 : -1;
    const span = Math.max(8, Math.abs(dirFromItcz * latHadley - itczLat));
    v = dirFromItcz * 0.56 * Math.sin(clamp(Math.abs(lat - itczLat) / span, 0, 1) * Math.PI);
  } else if (absLat < latPolar) {
    // Ferrel upper return: equatorward, smoothly 0 at both boundaries
    v = -hemi * 0.34 * Math.sin(((absLat - latHadley) / Math.max(8, latPolar - latHadley)) * Math.PI);
  } else {
    // Polar cell aloft: poleward, smoothly 0 at both boundaries
    v = hemi * 0.28 * Math.sin(((absLat - latPolar) / Math.max(8, 90 - latPolar)) * Math.PI);
  }

  return {
    u: Number(u.toFixed(4)),
    v: Number(v.toFixed(4)),
    jetStrength: Number(jetStrength.toFixed(3)),
    latHadley,
    latPolar
  };
}

export function computeLatitudinalProfile({ rotating = true, omegaScale, monthIndex = 5, axialTiltDeg = 23.5, stepDeg = 5 } = {}) {
  const step = Math.max(1, Number(stepDeg) || 5);
  const points = [];
  for (let lat = -90; lat <= 90; lat += step) {
    points.push(computeGlobalWindAtLat(lat, { rotating, omegaScale, monthIndex, axialTiltDeg }));
  }
  return { rotating, omegaScale, monthIndex, axialTiltDeg, points };
}

// Monthly Asian monsoon seasonal index aligned with TMD / Standard Textbook climatology:
// NE winter monsoon (Nov-Feb), Mar/Oct transitions, active SW monsoon (May-Sep).
const MONSOON_SEASON_PROFILE = [
  -0.95, // Jan (peak NE)
  -0.60, // Feb (late NE)
   0.00, // Mar (pre-summer transition / gentle Gulf southerly)
   0.25, // Apr (hot transition / weak SW onset)
   0.72, // May (SW onset)
   0.95, // Jun (peak SW)
   1.00, // Jul (peak SW + early-July dry spell over upper TH)
   0.88, // Aug (strong SW)
   0.72, // Sep (active late SW / ITCZ across upper-central TH)
   0.00, // Oct (retreat transition)
  -0.62, // Nov (NE onset)
  -0.96  // Dec (peak NE)
];

/**
 * Smooth C^1 annual monsoon seasonal index (-1 = peak NE Dec/Jan, +1 = peak SW Jun/Jul).
 */
export function computeMonsoonSeasonIndex(monthIndex = 5) {
  const m = ((Number(monthIndex) % 12) + 12) % 12;
  const i0 = Math.floor(m) % 12;
  const i1 = (i0 + 1) % 12;
  const frac = m - Math.floor(m);
  const w = 0.5 - 0.5 * Math.cos(frac * Math.PI);
  return MONSOON_SEASON_PROFILE[i0] * (1 - w) + MONSOON_SEASON_PROFILE[i1] * w;
}

/**
 * Realistic curved NW -> SE Monsoon Trough / ITCZ latitude across South & SE Asia (lon 66..126E).
 * In summer SW monsoon, slopes downward from NW India/Pakistan (~28N) through Bay of Bengal/Thailand
 * to South China Sea (~14-18N), avoiding the rigid inverted horizontal line.
 */
export function computeAsiaMonsoonTroughLat(lonDeg = 100, monthIndex = 5) {
  const m = ((Number(monthIndex) % 12) + 12) % 12;
  const s = computeMonsoonSeasonIndex(m);
  const baseLat = 9.0 + s * 15.0 + (m === 6 ? 2.0 : 0);
  const tiltSlope = Math.max(0, s) * 0.22;
  return clamp(baseLat - (lonDeg - 92) * tiltSlope, -10, 32);
}

/**
 * Single source of truth for both physics & rendered L/H pressure centers in 3B.
 */
export function getAsiaMonsoonPressureCenters(monthIndex = 5, monsoonStrength = 1.0) {
  const m = ((Number(monthIndex) % 12) + 12) % 12;
  const s = computeMonsoonSeasonIndex(m);
  const str = clamp(monsoonStrength, 0.3, 1.6);

  if (s >= 0.30) {
    // SW summer monsoon (May-Sep): Heat Low ON the NW India/Gangetic trough + Southern Indian Ocean High
    const lLat = m === 6 ? 27 : (m === 8 ? 22 : 25);
    return {
      regime: 'SW',
      seasonIndex: s,
      strength: str,
      low: { lat: lLat, lon: 84, labelTh: 'L (ความร้อนเอเชีย)' },
      high: { lat: -7, lon: 76, labelTh: 'H (มหาสมุทรอินเดีย)' }
    };
  }
  if (s <= -0.30) {
    // NE winter monsoon (Nov-Feb): Siberian/China High + Java/Australia Heat Low
    return {
      regime: 'NE',
      seasonIndex: s,
      strength: str,
      high: { lat: 34, lon: 108, labelTh: 'H (มวลอากาศเย็นจีน)' },
      low: { lat: -7, lon: 114, labelTh: 'L (ความร้อนออสเตรเลีย)' }
    };
  }
  // Transitional months (Mar-Apr, Oct)
  return {
    regime: 'TRANS',
    seasonIndex: s,
    strength: str,
    low: { lat: 16, lon: 101, labelTh: 'L' },
    high: null
  };
}

/**
 * Smooth C^1 Asian monsoon surface vector field (zero eye singularities, zero abrupt cliff flips).
 * Used identically by staggered RK2 streamline rendering & unit tests.
 */
export function sampleAsiaMonsoonWind(latDeg, lonDeg, monthIndex = 5, monsoonStrength = 1.0) {
  const lat = clamp(latDeg, -15, 45);
  const lon = clamp(lonDeg, 60, 132);
  const m = ((Number(monthIndex) % 12) + 12) % 12;
  const s = computeMonsoonSeasonIndex(m);
  const str = clamp(monsoonStrength, 0.3, 1.6);

  // Continuous SW component (blended smoothly by wSW)
  const troughLat = computeAsiaMonsoonTroughLat(lon, m);
  const tEqSW = 0.5 + 0.5 * Math.tanh(lat / 4.5);
  const southMask = 0.5 + 0.5 * Math.tanh((troughLat - lat) / 4.5);
  let swU = (-0.58 * (1 - tEqSW) + 0.80 * tEqSW) * southMask + (-0.28) * (1 - southMask);
  let swV = (0.50 * (1 - tEqSW) + 0.54 * tEqSW) * southMask + (-0.22) * (1 - southMask);

  // Smooth bounded CCW convergence into NW India/Gangetic Low (zero jump at r = 0!)
  const lLatSW = m === 6 ? 27 : (m === 8 ? 22 : 25);
  const lLonSW = 84;
  const dxL = lLonSW - lon;
  const dyL = lLatSW - lat;
  const r2L = dxL * dxL + dyL * dyL;
  const rL = Math.sqrt(r2L);
  const envL = (rL / (r2L + 42)) * 4.8 * Math.exp(-r2L / 260);
  const invL = rL > 1e-4 ? 1 / rL : 0;
  // NH CCW tangent for inward (dxL, dyL) is (+dyL, -dxL)
  const cycU = (dxL * 0.56 + dyL * 0.83) * invL;
  const cycV = (dyL * 0.56 - dxL * 0.83) * invL;
  const blendL = Math.exp(-r2L / 185);
  swU = swU * (1 - blendL * 0.86) + cycU * envL * blendL;
  swV = swV * (1 - blendL * 0.86) + cycV * envL * blendL;

  // Smooth 2D Gaussian dip for early-July dry spell over upper Thailand (no rectangular cliff!)
  if (m === 6) {
    const dip = 1 - 0.56 * Math.exp(-(Math.pow(lat - 17.5, 2) / 20 + Math.pow(lon - 101.5, 2) / 24));
    swU *= dip;
    swV *= dip;
  }

  // Continuous NE component (blended smoothly by wNE)
  const tEqNE = 0.5 + 0.5 * Math.tanh(lat / 4.5);
  let neU = 0.58 * (1 - tEqNE) + (-0.72) * tEqNE;
  let neV = -0.52 * (1 - tEqNE) + (-0.64) * tEqNE;
  // Smooth bounded CW outflow away from China/Siberia High (34N, 108E)
  const dxH = lon - 108;
  const dyH = lat - 34;
  const r2H = dxH * dxH + dyH * dyH;
  const rH = Math.sqrt(r2H);
  const envH = (rH / (r2H + 40)) * 4.5 * Math.exp(-r2H / 380);
  const invH = rH > 1e-4 ? 1 / rH : 0;
  // NH CW tangent for outward (dxH, dyH) is (+dyH, -dxH)
  const antiU = (dxH * 0.65 + dyH * 0.76) * invH;
  const antiV = (dyH * 0.65 - dxH * 0.76) * invH;
  const blendH = Math.exp(-r2H / 160);
  neU = neU * (1 - blendH * 0.82) + antiU * envH * blendH;
  neV = neV * (1 - blendH * 0.82) + antiV * envH * blendH;

  // Transition thermal convergence (Mar-Apr, Oct): gentle sea breeze toward warm mainland (L at 16°N, 101°E)
  const trDx = 101 - lon;
  const trDy = 16 - lat;
  const trR = Math.hypot(trDx, trDy);
  const trEnv = (trR / (trR * trR + 48)) * 3.8 * Math.exp(-(trR * trR) / 480);
  const trU = 0.14 + (trR > 1e-4 ? (trDx / trR) * trEnv * 0.45 : 0);
  const trV = 0.46 + (trR > 1e-4 ? (trDy / trR) * trEnv * 0.35 : 0);

  // Pure C^1 smoothstep blend across seasonal index s (-1..+1) — zero cliff jumps at |s| = 0.16!
  const wSW = clamp((s - 0.08) / 0.42, 0, 1);
  const wNE = clamp((-s - 0.08) / 0.42, 0, 1);
  const wSWs = wSW * wSW * (3 - 2 * wSW);
  const wNEs = wNE * wNE * (3 - 2 * wNE);
  const wTr = Math.max(0, 1 - wSWs - wNEs);
  const u = swU * wSWs + neU * wNEs + trU * wTr;
  const v = swV * wSWs + neV * wNEs + trV * wTr;

  return {
    u: Number((u * str).toFixed(4)),
    v: Number((v * str).toFixed(4))
  };
}

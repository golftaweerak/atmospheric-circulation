/**
 * Mode 4 Pure Physics: Global Ocean Gyres, Warm/Cold Currents,
 * Coastal Ekman Transport (Upwelling / Downwelling), and Pacific ENSO (ONI).
 * Zero DOM / Canvas imports — Standard Meteorology Textbook Reference.
 */

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

export const WORLD_CURRENTS = [
  { id: 'gulf-stream', nameTh: 'กระแสน้ำอุ่นกัลฟ์สตรีม', kind: 'warm', basin: 'atlantic', noteTh: 'นำความอุ่นไปยุโรปตะวันตก' },
  { id: 'kuroshio', nameTh: 'กระแสน้ำอุ่นกุโรชิโอะ', kind: 'warm', basin: 'pacific', noteTh: 'ไหลเลียบญี่ปุ่นขึ้นเหนือ' },
  { id: 'peru', nameTh: 'กระแสน้ำเย็นเปรู (ฮัมโบลต์)', kind: 'cold', basin: 'pacific', noteTh: 'เกิดน้ำผุดอุดมสมบูรณ์หน้าเปรู' },
  { id: 'california', nameTh: 'กระแสน้ำเย็นแคลิฟอร์เนีย', kind: 'cold', basin: 'pacific', noteTh: 'ทำให้ชายฝั่งตะวันตกสหรัฐฯ แห้งเย็น' },
  { id: 'labrador', nameTh: 'กระแสน้ำเย็นแลบราดอร์', kind: 'cold', basin: 'atlantic', noteTh: 'ไหลลงใต้พบกัลฟ์สตรีม' },
  { id: 'grand-banks', nameTh: 'แกรนด์แบงส์ (จุดปะทะอุ่น–เย็น)', kind: 'mixing', basin: 'atlantic', noteTh: 'เกิดหมอกหนาและแหล่งปลาชุกชุม' },
  { id: 'antarctic-circumpolar', nameTh: 'กระแสน้ำเย็นแอนตาร์กติกเซอร์คัมโพลาร์', kind: 'cold', basin: 'southern', noteTh: 'ไหลวนรอบทวีปแอนตาร์กติกาจากตะวันตกไปตะวันออก' },
  { id: 'oyashio', nameTh: 'กระแสน้ำเย็นโอยาชิโอะ', kind: 'cold', basin: 'pacific', noteTh: 'ไหลลงใต้พบกระแสน้ำอุ่นกุโรชิโอะใกล้ญี่ปุ่น' }
];

/**
 * Describes meteorological wind direction using both origin ("from") and destination ("blowing to")
 * so students never confuse "ลมใต้" (southerly wind from the South) with "พัดลงใต้" (blowing southward).
 */
export function describeEkmanWindTh(windDirDeg = 0) {
  const wDir = ((Number(windDirDeg) % 360) + 360) % 360;
  const sector = Math.round(wDir / 45) % 8;
  const labels = [
    'ลมใต้ (พัดขึ้นเหนือ)',
    'ลมตะวันตกเฉียงใต้ (พัดไป NE)',
    'ลมตะวันตก (พัดไปตะวันออก)',
    'ลมตะวันตกเฉียงเหนือ (พัดไป SE)',
    'ลมเหนือ (พัดลงใต้)',
    'ลมตะวันออกเฉียงเหนือ (พัดไป SW)',
    'ลมตะวันออก (พัดไปตะวันตก)',
    'ลมตะวันออกเฉียงใต้ (พัดไป NW)'
  ];
  return labels[sector];
}

/**
 * Computes net Ekman transport direction (+90° right in NH, -90° left in SH)
 * and resulting coastal upwelling vs downwelling.
 */
export function computeEkmanTransport({ windDirDeg = 0, latDeg = -15, coastSide = 'east', windSpeedMs = 10 } = {}) {
  const lat = clamp(latDeg, -85, 85);
  const wDir = ((Number(windDirDeg) % 360) + 360) % 360;
  const wSpd = clamp(windSpeedMs, 0, 25);
  const windLabelTh = describeEkmanWindTh(wDir);
  const isNorth = lat >= 0;
  const isEq = Math.abs(lat) < 2;
  const surfaceCurrentDirDeg = isEq ? wDir : (wDir + (isNorth ? 45 : -45) + 360) % 360;
  const ekmanDirDeg = isEq ? wDir : (wDir + (isNorth ? 90 : -90) + 360) % 360;
  const ekmanRad = (ekmanDirDeg * Math.PI) / 180;
  const eastwardComponent = Math.sin(ekmanRad); // +1 = East, -1 = West
  const corFactor = Math.sin((Math.abs(lat) * Math.PI) / 180) / Math.sin((30 * Math.PI) / 180);
  const intensity = isEq ? 0 : clamp(Math.abs(eastwardComponent) * corFactor * (wSpd / 10), 0, 1.8);

  // coastSide = 'east' means ocean lies west of land (e.g. Peru/California)
  let regime = 'neutral';
  if (Math.abs(eastwardComponent) >= 0.25 && Math.abs(lat) >= 2 && wSpd >= 0.5) {
    const offshore = coastSide === 'east' ? eastwardComponent < 0 : eastwardComponent > 0;
    regime = offshore ? 'upwelling' : 'downwelling';
  }

  return {
    windDirDeg: wDir,
    windLabelTh,
    windSpeedMs: wSpd,
    latDeg: lat,
    coastSide,
    surfaceCurrentDirDeg,
    ekmanDirDeg,
    intensity: Number(intensity.toFixed(3)),
    regime,
    labelTh: Math.abs(lat) < 2
      ? 'เส้นศูนย์สูตร 0° — ไม่มีแรงคอริออลิส (ไม่เกิดน้ำผุด–น้ำจม)'
      : (regime === 'upwelling'
          ? `น้ำผุด (Upwelling) — ${windLabelTh} • ผิวหน้าเบี่ยง 45° / สุทธิ 90° ออกฝั่ง น้ำเย็นผุดขึ้น`
          : (regime === 'downwelling'
              ? `น้ำจม (Downwelling) — ${windLabelTh} • ผิวหน้าเบี่ยง 45° / สุทธิ 90° เข้าฝั่ง น้ำอุ่นสะสม`
              : `${windLabelTh} • กระแสน้ำเคลื่อนที่ขนานชายฝั่ง`))
  };
}

/**
 * Pure Walker Circulation geometry driven by ONI (-2.5 .. +2.5 °C).
 * Zero-warp smoothstep transition across Neutral -> El Niño (no cliff jump at +0.5 °C!).
 */
export function computeWalkerGeometry(oniIndex = 0) {
  const oni = clamp(oniIndex, -2.5, 2.5);
  const isElNino = oni >= 0.5;
  const isLaNina = oni <= -0.5;
  const t = clamp((oni - 0.10) / 1.05, 0, 1);
  const s = t * t * (3 - 2 * t); // smooth 0..1 El Niño blend

  const lowFrac = 0.19 + Math.min(oni, 0.10) * 0.028 + s * (0.42 + Math.max(0, oni - 1.15) * 0.12);
  const highFrac = 0.84 - Math.min(oni, 0.10) * 0.020 - s * 0.67;

  return {
    oniIndex: Number(oni.toFixed(2)),
    elNinoBlend: Number(s.toFixed(3)),
    lowFrac: Number(clamp(lowFrac, 0.14, 0.78).toFixed(3)),
    highFrac: Number(clamp(highFrac, 0.16, 0.88).toFixed(3)),
    isElNino,
    isLaNina,
    isTwoCellConvergence: isElNino,
    upperFlowDir: isElNino ? -1 : 1,
    surfaceFlowDir: oni >= 1.8 ? 1 : -1,
    westSurfaceFlowDir: isElNino ? 1 : -1,
    eastSurfaceFlowDir: -1,
    rainIntensity: Number(clamp(1.0 - oni * 0.14 + s * 0.45 + (isLaNina ? Math.abs(oni) * 0.18 : 0), 0.90, 1.40).toFixed(2)),
    thaiVegetationState: isElNino ? 'dry' : (isLaNina ? 'lush' : 'normal')
  };
}

export function oniToTradeWindPct(oniIndex = 0) {
  return Math.round(clamp(1 - clamp(oniIndex, -2.5, 2.5) * 0.34, 0.15, 1.85) * 100);
}

export function tradeWindPctToOni(pct = 100) {
  const strength = clamp(Number(pct) / 100, 0.15, 1.85);
  return Number(clamp((1 - strength) / 0.34, -2.5, 2.5).toFixed(2));
}

/**
 * Two-way Bjerknes feedback coupling between Pacific Trade Winds (%) and ONI (°C).
 * Adjusting either slider keeps tradeWindPct, oniIndex, and thermocline tilt physically consistent.
 */
export function coupleBjerknesENSO({ oniIndex = 0, tradeWindPct = 100, driver = 'oni' } = {}) {
  const oni = driver === 'tradeWind'
    ? tradeWindPctToOni(clamp(tradeWindPct, 15, 185))
    : Number(clamp(oniIndex, -2.5, 2.5).toFixed(2));
  const pct = driver === 'tradeWind'
    ? Math.round(clamp(tradeWindPct, 15, 185))
    : oniToTradeWindPct(oni);
  const enso = computeENSOState(oni);
  return {
    oniIndex: enso.oniIndex,
    tradeWindPct: pct,
    thermoclineTiltM: enso.westThermoclineM - enso.eastThermoclineM,
    enso
  };
}

/**
 * Pacific ENSO state driven by Oceanic Niño Index (ONI: -2.5 .. +2.5 °C).
 * La Niña <= -0.5 °C | Neutral (-0.5..+0.5) | El Niño >= +0.5 °C.
 */
export function computeENSOState(oniIndex = 0) {
  const oni = clamp(oniIndex, -2.5, 2.5);
  let phase = 'neutral';
  let nameTh = 'สภาวะปกติ (Neutral)';
  if (oni >= 0.5) {
    phase = 'el-nino';
    nameTh = 'เอลนีโญ (El Niño)';
  } else if (oni <= -0.5) {
    phase = 'la-nina';
    nameTh = 'ลานีญา (La Niña)';
  }

  // Positive ONI weakens Trade Winds, flattens thermocline, suppresses Peru upwelling
  const tradeWindStrength = Number(clamp(1 - oni * 0.34, 0.15, 1.85).toFixed(2));
  const westThermoclineM = Math.round(clamp(170 - oni * 26, 95, 235));
  const eastThermoclineM = Math.round(clamp(50 + oni * 38, 18, 155));
  const peruUpwellingIndex = Number(clamp(1 - oni * 0.36, 0.08, 1.85).toFixed(2));
  const thaiRainImpactTh = phase === 'el-nino'
    ? 'ประเทศไทยมีแนวโน้มฝนน้อยกว่าปกติ ร้อนและแล้งขึ้น'
    : (phase === 'la-nina'
        ? 'ประเทศไทยมีแนวโน้มฝนมากกว่าปกติ เสี่ยงน้ำท่วมในบางพื้นที่'
        : 'ปริมาณฝนและอุณหภูมิในประเทศไทยใกล้เคียงค่าเฉลี่ยปกติ');

  // 11-point Pacific profile from 120°E (Indonesia/Thailand) -> 80°W (Peru) with physical mid-basin bow (m)
  const bowM = oni * 6;
  const profile = [];
  for (let i = 0; i <= 10; i += 1) {
    const f = i / 10; // 0 = West Pacific, 1 = East Pacific
    const lonDeg = 120 + f * 160; // 120E .. 280E (80W)
    const neutralDepthM = 170 + (50 - 170) * f;
    const depthM = clamp(westThermoclineM + (eastThermoclineM - westThermoclineM) * f + bowM * 4 * f * (1 - f), 15, 245);
    const sstAnomalyC = Number((oni * (-0.25 + 1.35 * f)).toFixed(2));
    profile.push({
      f,
      lonDeg,
      lonLabel: lonDeg <= 180 ? `${lonDeg}°E` : `${360 - lonDeg}°W`,
      neutralDepthM: Math.round(neutralDepthM),
      depthM: Math.round(depthM),
      sstAnomalyC
    });
  }

  return {
    oniIndex: Number(oni.toFixed(2)),
    phase,
    nameTh,
    tradeWindStrength,
    westThermoclineM,
    eastThermoclineM,
    peruUpwellingIndex,
    thaiRainImpactTh,
    walker: computeWalkerGeometry(oni),
    profile
  };
}

// =========================================================================
// Mode 4D: Thermohaline Circulation (Global Conveyor Belt / AMOC)
// Exact Natural Earth world-110m validated coordinates (0 land hits!)
// =========================================================================
export const THC_BELT_PATHS = {
  warmSurfaceMain: [
    [-155, 42], [-142, 26], [-152, 10], [-174, 4], [156, 4], [136, 4],
    [131, 2.5], [130, -1], [126.8, -4.2], [126.8, -6.5], [129, -8], [127.5, -11.2], [118, -12.5],
    [104, -14], [82, -16], [62, -21], [44, -32], [22, -39], [6, -30], [-10, -16],
    [-26, -4], [-42, 10], [-60, 20], [-69, 31], [-58, 41], [-36, 48], [-16, 56], [-18, 63]
  ],
  deepAtlanticPacific: [
    [-24, 62], [-34, 52], [-44, 38], [-44, 22], [-32, 6], [-26, -12], [-32, -30],
    [-26, -48], [-6, -56], [28, -56], [70, -56], [116, -56], [156, -54], [-172, -46],
    [-162, -26], [-158, -4], [-152, 18], [-155, 42]
  ],
  deepIndianBranch: [
    [60, -55], [62, -44], [68, -32], [72, -15]
  ],
  aabwBranch: [
    [-34, -66], [-16, -61], [6, -57], [28, -56]
  ]
};

/**
 * Linearized seawater density approximation rho(T, S) in kg/m^3.
 * Cold & saline water is denser (sinks as NADW / AABW).
 */
export function computeSeawaterDensityKgM3(tempC = 10, salinityPsu = 35.0) {
  const T = clamp(tempC, -2, 32);
  const S = clamp(salinityPsu, 28, 39);
  const rho = 1027.0 * (1 - 1.7e-4 * (T - 10) + 7.6e-4 * (S - 35.0));
  return Number(clamp(rho, 1020.0, 1030.5).toFixed(2));
}

/**
 * Computes AMOC / Thermohaline Conveyor Belt state under Greenland meltwater freshening.
 */
export function computeThermohalineState({
  northAtlTempC = 3.0,
  northAtlSalinityPsu = 35.2,
  greenlandMeltSv = 0.0
} = {}) {
  const melt = clamp(greenlandMeltSv, 0, 0.50);
  const baseT = clamp(northAtlTempC, -1.5, 14.0);
  const baseS = clamp(northAtlSalinityPsu, 32.0, 37.5);
  const effectiveSalinityPsu = Number(clamp(baseS - melt * 4.8, 30.8, 37.5).toFixed(2));
  const nadwDensityKgM3 = computeSeawaterDensityKgM3(baseT, effectiveSalinityPsu);
  const aabwDensityKgM3 = computeSeawaterDensityKgM3(-0.5, 34.7);
  const densityExcess = clamp((nadwDensityKgM3 - 1026.1) / 2.2, 0.12, 1.35);
  const amocTransportSv = Number(clamp(18.5 * densityExcess * (1 - melt * 1.15), 2.5, 24.0).toFixed(1));
  const strengthNorm = Number(clamp(amocTransportSv / 18.5, 0.14, 1.30).toFixed(2));
  const europeTempAnomC = Number(((amocTransportSv - 18.5) * 0.28).toFixed(1));

  let regimeTh = 'สายพานไหลแรงปกติ (NADW จมตัวดี)';
  if (amocTransportSv < 9.5) {
    regimeTh = 'สายพานอ่อนกำลังรุนแรง (เสี่ยงยุโรปเย็นลง)';
  } else if (amocTransportSv < 14.5) {
    regimeTh = 'สายพานชะลอตัว (น้ำจืดเจือจางความเค็ม)';
  }

  return {
    northAtlTempC: Number(baseT.toFixed(1)),
    northAtlSalinityPsu: Number(baseS.toFixed(2)),
    greenlandMeltSv: Number(melt.toFixed(2)),
    effectiveSalinityPsu,
    nadwDensityKgM3,
    aabwDensityKgM3,
    amocTransportSv,
    strengthNorm,
    europeTempAnomC,
    regimeTh,
    summaryTh: `NADW ${nadwDensityKgM3.toFixed(2)} kg/m³ (S=${effectiveSalinityPsu.toFixed(2)} psu) • อัตราไหล ${amocTransportSv} Sv • ผลต่างอุณหภูมิยุโรป ${europeTempAnomC >= 0 ? '+' : ''}${europeTempAnomC}°C`
  };
}

/**
 * Mode 4 Pure Physics: Global Ocean Gyres, Warm/Cold Currents,
 * Coastal Ekman Transport (Upwelling / Downwelling), and Pacific ENSO (ONI).
 * Zero DOM / Canvas imports — IPST Earth Science ว30162 Ch. 8.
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
 * Computes net Ekman transport direction (+90° right in NH, -90° left in SH)
 * and resulting coastal upwelling vs downwelling.
 */
export function computeEkmanTransport({ windDirDeg = 0, latDeg = -15, coastSide = 'east', windSpeedMs = 10 } = {}) {
  const lat = clamp(latDeg, -85, 85);
  const wDir = ((Number(windDirDeg) % 360) + 360) % 360;
  const wSpd = clamp(windSpeedMs, 0, 25);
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
          ? 'น้ำผุด (Upwelling) — ผิวหน้าเบี่ยง 45° / สุทธิ 90° ออกฝั่ง น้ำเย็นผุดขึ้น'
          : (regime === 'downwelling'
              ? 'น้ำจม (Downwelling) — ผิวหน้าเบี่ยง 45° / สุทธิ 90° เข้าฝั่ง น้ำอุ่นสะสม'
              : 'กระแสน้ำเคลื่อนที่ขนานชายฝั่ง'))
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

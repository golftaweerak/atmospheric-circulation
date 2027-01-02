/**
 * Interactive Auto-Graded Lab Missions (v11) — 8 Missions across Modes 1–4.
 * Pure JS (zero DOM/Canvas imports). Evaluated live from physics engines.
 * Natural Thai (Standard Textbook Reference) — Zero Emoji.
 */

import { MONTH_NAMES_TH, computeSolarDeclinationDeg, computeInsolationAtLatitude, computeOrographicProfile } from './physics-radiation.js?v=66';
import { computeThermalCirculation, computeWindForces } from './physics-wind.js?v=66';
import { getCellBoundaries, computeAsiaMonsoonTroughLat } from './physics-circulation3d.js?v=66';
import { computeEkmanTransport, computeENSOState } from './physics-ocean-enso.js?v=66';

export function canUnlockMissionSolve({ attempts = 0, hintViewed = false } = {}) {
  return Boolean(Number(attempts) >= 1 || hintViewed);
}

export const LAB_MISSIONS = [
  {
    id: 'm1-polar-night',
    number: 1,
    mode: 'mode1',
    subView: '1A',
    categoryTh: 'รังสี & เขต',
    titleTh: 'ฤดูร้อนขั้วโลก & คืนขั้วโลก',
    goalTh: 'ปรับแกนโลกเอียง เดือนครีษมายัน (มิ.ย.) และเลื่อนละติจูดวัดไปยังขั้วโลกใต้ที่เกิดกลางคืนตลอด 24 ชม.',
    hintTh: 'ตั้งมุมเอียงแกนโลก ≥ 23° เลือกเดือน มิ.ย. แล้วลากละติจูดวัดไปทางซีกโลกใต้เกิน 67°S (หรือ ≥ 20° เกิน 70°S)',
    solveExplanationTh: 'เมื่อแกนโลกเอียง 23.5° ในเดือน มิ.ย. แสงดวงอาทิตย์ตั้งฉากที่ 23.5°N ทำให้บริเวณละติจูดต่ำกว่า 66.5°S ไม่ได้รับแสงอาทิตย์ตลอด 24 ชม. เกิดกลางคืนขั้วโลก',
    startPatch: { monthIndex: 2, axialTiltDeg: 0, probeLatDeg: 15, zoneOverlay: 'latitude' },
    solvePatch: { monthIndex: 5, axialTiltDeg: 23.5, probeLatDeg: -75, zoneOverlay: 'latitude' }
  },
  {
    id: 'm2-rain-shadow-snow',
    number: 2,
    mode: 'mode1',
    subView: '1D',
    categoryTh: 'เงาฝน',
    titleTh: 'สร้างเงาฝนและยอดเขาหิมะ',
    goalTh: 'ปรับความสูงภูเขา ความชื้นหน้ารับลม และอุณหภูมิฐานเขาให้เกิดเมฆฝน หิมะบนยอดเขา และเขตเงาฝนด้านหลังเขาแห้ง',
    hintTh: 'เพิ่มความสูงเขา ≥ 4 km เพิ่มความชื้นหน้ารับลม ≥ 80% และลดอุณหภูมิฐานเขาเป็น 20–24°C',
    solveExplanationTh: 'อากาศชื้นยกตัวข้ามยอดเขาสูง 4.2 km จะควบแน่นเป็นเมฆฝนและสูญเสียไอน้ำด้านหน้ารับลม ยอดเขาเย็นต่ำกว่า 0°C จึงมีหิมะ และเมื่อลมแห้งจมตัวด้านหลังเขาจะอุ่นขึ้นเร็ว (9.8 °C/km) เกิดเขตเงาฝน',
    startPatch: { mountainHeightKm: 1.0, baseRhPct: 45, baseTempC: 34, windSpeedMs: 8 },
    solvePatch: { mountainHeightKm: 4.2, baseRhPct: 86, baseTempC: 24, windSpeedMs: 14 }
  },
  {
    id: 'm3-land-breeze',
    number: 3,
    mode: 'mode2',
    subView: '2A',
    categoryTh: 'ความร้อน & ชายหาด',
    titleTh: 'สลับลมทะเลเป็นลมบกยามค่ำคืน',
    goalTh: 'เปลี่ยนจากลมทะเลกลางวันเป็นลมบกช่วงกลางคืน โดยลมผิวพื้นต้องพัดจากแผ่นดินออกสู่ทะเล',
    hintTh: 'อยู่ในฉาก "ชายหาด" แล้วเลื่อนเวลาไปช่วง 21:30–05:30 น. เพื่อให้อุณหภูมิน้ำทะเลอุ่นกว่าชายฝั่ง',
    solveExplanationTh: 'กลางคืนพื้นดินคายความร้อนเร็วกว่าทะเล ทำให้อากาศเหนือทะเลอุ่นกว่าและเกิดความกดอากาศต่ำ (L) ขณะที่เหนือฝั่งเป็นความกดอากาศสูง (H) ลมบกจึงพัดจากฝั่งออกสู่ทะเล',
    startPatch: { windSubMode: 'coast', coastHour: 14, coastTimeOfDay: 'day' },
    solvePatch: { windSubMode: 'coast', coastHour: 2, coastTimeOfDay: 'night' }
  },
  {
    id: 'm4-geostrophic-storm',
    number: 4,
    mode: 'mode2',
    subView: '2B',
    categoryTh: 'ไอโซบาร์ & พายุหมุน',
    titleTh: 'สร้างพายุหมุนจากลมระดับบน (PGF ≈ CF)',
    goalTh: 'สลับจากลมจีโอสโตรฟิกเส้นตรง (PGF = CF) ไปเป็นลมระดับบนที่มีความโค้งไอโซบาร์จนเกิดแรงสู่ศูนย์กลางชัดเจนแต่ใกล้สมดุล PGF ≈ CF',
    hintTh: 'เลือก "หย่อม L" + "ลมระดับบน" คงความชันราว 1.5 hPa/100km ตั้งละติจูด ≥ 30° และรัศมีวงไอโซบาร์ ≥ 1000 km (ความโค้ง > 0%)',
    solveExplanationTh: 'โหมด PGF = CF บังคับไอโซบาร์ตรงขนาน (ความโค้ง 0%, Fc = 0) เมื่อเปลี่ยนเป็นลมระดับบนที่มีรัศมีโค้งกว้าง 1200 km ที่ละติจูด 35°N จะเกิดแรงสู่ศูนย์กลางขนาดเล็ก (Fc > 0) หมุนเป็นพายุใกล้สมดุลจีโอสโตรฟิก',
    startPatch: { pressureCenterType: 'L', altitudeMode: 'geostrophic', isobarCurvaturePct: 0, latDeg: 20, pressureGradHpa: 1.5, stormRadiusKm: 600, windHemiView: 'nh', frictionCoeff: 0 },
    solvePatch: { pressureCenterType: 'L', altitudeMode: 'upper', isobarCurvaturePct: 17, latDeg: 35, pressureGradHpa: 1.5, stormRadiusKm: 1200, windHemiView: 'nh', frictionCoeff: 0 }
  },
  {
    id: 'm5-compress-hadley',
    number: 5,
    mode: 'mode3',
    subView: '3A',
    categoryTh: 'ลูกโลก',
    titleTh: 'เร่งการหมุนโลกบีบเซลล์แฮดลีย์ & เปิดลมชั้นบน',
    goalTh: 'เร่งอัตราหมุนโลกให้เซลล์แฮดลีย์หดแคบกว่า 25° พร้อมเปิดแสดงลมชั้นบนและเปลือกบรรยากาศ',
    hintTh: 'ลาก "อัตราการหมุนของโลก (Ω)" ไปที่ ≥ 1.6× แล้วเปิดสวิตช์ "ลมชั้นบน & กระแสลมกรด" กับ "เปลือกบรรยากาศ" ในเมนูแสดงผล',
    solveExplanationTh: 'เมื่อโลกหมุนเร็วขึ้น แรงคอริออลิสเพิ่มขึ้น ทำให้ลมที่ไหลออกสู่ขั้วโลกเบี่ยงทิศเร็วขึ้น เซลล์แฮดลีย์จึงหดแคบลงต่ำกว่า 25° และกระแสลมกรดชั้นบนปรากฏชัดเจนขึ้น',
    startPatch: { omegaScale: 0, rotatingEarth: false, layers: { showUpperWinds3D: false, showAtmShell3D: false } },
    solvePatch: { omegaScale: 1.8, rotatingEarth: true, layers: { showUpperWinds3D: true, showAtmShell3D: true } }
  },
  {
    id: 'm6-july-dry-spell',
    number: 6,
    mode: 'mode3',
    subView: '3B',
    categoryTh: 'มรสุมเอเชีย & ไทย',
    titleTh: 'สำรวจฝนทิ้งช่วง ก.ค. และร่องมรสุม',
    goalTh: 'เลื่อนเดือนไปช่วงฝนทิ้งช่วงเดือน ก.ค. ให้ร่องมรสุมเลื่อนขึ้นเหนือ 22°N และปรับกำลังลมมรสุมไม่ต่ำกว่า 100%',
    hintTh: 'เลือกเดือน ก.ค. (เดือนที่ 7) และลากสไลเดอร์ "กำลังความต่างความร้อนบก–ทะเล" ไปที่ ≥ 100%',
    solveExplanationTh: 'เดือน ก.ค. ดวงอาทิตย์เคลื่อนขึ้นเหนือสุด ร่องมรสุม (ITCZ) จึงเลื่อนขึ้นเหนือประเทศไทยไปทางจีนตอนใต้ ทำให้ฝนในไทยตอนบนลดลงชั่วคราว (ฝนทิ้งช่วง)',
    startPatch: { monthIndex: 0, monsoonStrength: 0.7 },
    solvePatch: { monthIndex: 6, monsoonStrength: 1.1 }
  },
  {
    id: 'm7-peru-upwelling',
    number: 7,
    mode: 'mode4',
    subView: '4C',
    categoryTh: 'น้ำผุด–น้ำจม',
    titleTh: 'กระตุ้นน้ำผุดอุดมสมบูรณ์ชายฝั่งเปรู',
    goalTh: 'ตั้งเงื่อนไขซีกโลกใต้และทิศลมขนานชายฝั่งเปรูให้เกิดการขนส่งเอ็กแมนพัดน้ำออกฝั่ง (น้ำผุดกำลังแรง)',
    hintTh: 'เปิดแถบ "น้ำผุด–น้ำจม" ตั้งละติจูดซีกโลกใต้ 15°S–45°S เลือก "ลมใต้ (พัดขึ้นเหนือ)" (0°) และเพิ่มความเร็วลม ≥ 12 m/s',
    solveExplanationTh: 'ในซีกโลกใต้ ลมใต้ (พัดขึ้นเหนือ 0°) ขนานชายฝั่งเปรู ทำให้แรงคอริออลิสเบี่ยงมวลน้ำสุทธิไปทางซ้าย (90° ออกนอกฝั่ง) น้ำเย็นที่มีธาตุอาหารจากชั้นล่างจึงผุดขึ้นมาแทนที่',
    startPatch: { mode4SubView: '4C', mode4AFocus: 'ekman', ekmanLatDeg: 15, ekmanWindDirDeg: 180, ekmanWindSpeedMs: 6 },
    solvePatch: { mode4SubView: '4C', mode4AFocus: 'ekman', ekmanLatDeg: -15, ekmanWindDirDeg: 0, ekmanWindSpeedMs: 14 }
  },
  {
    id: 'm8-strong-el-nino',
    number: 8,
    mode: 'mode4',
    subView: '4B',
    categoryTh: 'แปซิฟิก ENSO',
    titleTh: 'ลดลมค้ากระตุ้นเอลนีโญรุนแรง',
    goalTh: 'ลดกำลังลมค้าแปซิฟิกจนดัชนี ONI พุ่งสูงถึงระดับเอลนีโญรุนแรง เทอร์โมไคลน์เปรูจมลึก และน้ำผุดอ่อนกำลัง',
    hintTh: 'ลาก "กำลังลมค้า" ลงต่ำกว่า 50% (หรือลากดัชนี ONI ไปที่ ≥ +1.5 °C)',
    solveExplanationTh: 'ตามกลไกป้อนกลับบเยอร์กเนส (Bjerknes feedback) เมื่อลมค้าอ่อนกำลัง มวลน้ำอุ่นไหลกลับไปแปซิฟิกตะวันออก ทำให้ดัชนี ONI สูงขึ้น เทอร์โมไคลน์หน้าเปรูจมลึก และน้ำผุดลดลงอย่างมาก',
    startPatch: { oniIndex: -1.2 },
    solvePatch: { oniIndex: 1.8 }
  }
];

export function evaluateMission(missionId, state = {}) {
  const mission = LAB_MISSIONS.find((m) => m.id === missionId);
  if (!mission) return null;

  let criteria = [];
  if (missionId === 'm1-polar-night') {
    const mIdx = ((Number(state.monthIndex ?? 5) % 12) + 12) % 12;
    const tilt = Number(state.axialTiltDeg ?? 23.5);
    const lat = Number(state.probeLatDeg ?? 15);
    const dec = computeSolarDeclinationDeg(mIdx, tilt);
    const ins = computeInsolationAtLatitude(lat, dec);
    criteria = [
      { id: 'tilt', labelTh: 'มุมเอียงแกนโลก ≥ 20°', passed: tilt >= 20, valueTh: `${tilt.toFixed(1)}°` },
      { id: 'month', labelTh: 'เดือนครีษมายัน (มิ.ย.)', passed: mIdx === 5, valueTh: MONTH_NAMES_TH[mIdx] },
      { id: 'night', labelTh: 'จุดวัดเกิดกลางคืนขั้วโลก (0 ชม.)', passed: Boolean(ins.isPolarNight), valueTh: `${ins.daylightHours.toFixed(1)} ชม.` }
    ];
  } else if (missionId === 'm2-rain-shadow-snow') {
    const oro = computeOrographicProfile({
      baseTempC: state.baseTempC ?? 30,
      baseRhPct: state.baseRhPct ?? 78,
      mountainHeightKm: state.mountainHeightKm ?? 2.5,
      windSpeedMs: state.windSpeedMs ?? 10
    });
    criteria = [
      { id: 'cloud', labelTh: 'เกิดเมฆควบแน่นที่ LCL', passed: Boolean(oro.hasCloud), valueTh: oro.hasCloud ? `LCL ${oro.lclKm.toFixed(1)} km` : 'ยังไม่ควบแน่น' },
      { id: 'snow', labelTh: 'ยอดเขามีหิมะ (≤ 0°C)', passed: oro.summitTempC <= 0, valueTh: `${oro.summitTempC.toFixed(1)}°C` },
      { id: 'shadow', labelTh: 'เกิดเขตเงาฝนแห้ง (RH ≤ 45%)', passed: Boolean(oro.hasRainShadow && oro.leewardRhPct <= 45), valueTh: `RH ${oro.leewardRhPct}%` }
    ];
  } else if (missionId === 'm3-land-breeze') {
    const hr = Number(state.coastHour ?? 14);
    const tc = computeThermalCirculation({
      subMode: state.windSubMode || 'cities',
      timeOfDay: state.coastTimeOfDay || 'day',
      coastHour: hr
    });
    const isCoast = state.windSubMode === 'coast';
    const isNight = hr < 6 || hr >= 21.5;
    const isLandBreeze = isCoast && tc.surfaceFlowDir === 1 && tc.windSpeedMs >= 2.0;
    criteria = [
      { id: 'scene', labelTh: 'เปิดฉากชายหาด', passed: isCoast, valueTh: isCoast ? 'ชายหาด' : 'ยังไม่เลือก' },
      { id: 'hour', labelTh: 'ช่วงกลางคืน (21:30–05:30)', passed: isNight, valueTh: `${String(Math.floor(hr)).padStart(2, '0')}:${hr % 1 >= 0.5 ? '30' : '00'}` },
      { id: 'dir', labelTh: 'ลมบกพัดออกทะเล (≥ 2.0 m/s)', passed: isLandBreeze, valueTh: `${tc.windSpeedMs.toFixed(1)} m/s` }
    ];
  } else if (missionId === 'm4-geostrophic-storm') {
    const fs = computeWindForces({
      pressureCenterType: state.pressureCenterType || 'L',
      pressureGradHpaPer100Km: state.pressureGradHpa ?? 1.5,
      latDeg: state.latDeg ?? 15,
      altitudeMode: state.altitudeMode || 'surface',
      frictionCoeff: state.frictionCoeff ?? 0.35,
      radiusKm: state.stormRadiusKm ?? 600,
      isobarCurvaturePct: state.isobarCurvaturePct ?? 0
    });
    const isUpperL = fs.pressureCenterType === 'L' && fs.altitudeMode === 'upper';
    const hasCurvature = fs.isobarCurvaturePct > 0 && Number.isFinite(fs.radiusKm);
    const isNearGeo = Boolean(fs.isNearGeostrophicStorm && fs.forces.centripetal.mag > 0);
    criteria = [
      { id: 'mode', labelTh: 'หย่อม L โหมดลมระดับบน', passed: isUpperL, valueTh: `${fs.pressureCenterType === 'L' ? 'หย่อม L' : 'บริเวณ H'} • ${fs.altitudeMode === 'geostrophic' ? 'PGF = CF' : (fs.altitudeMode === 'upper' ? 'ลมบน' : 'ผิวพื้น')}` },
      { id: 'curved', labelTh: 'ไอโซบาร์โค้ง (r ≥ 1000 km)', passed: hasCurvature && fs.radiusKm >= 1000, valueTh: hasCurvature ? `r = ${fs.radiusKm} km (${fs.isobarCurvaturePct}%)` : 'เส้นตรง (r → ∞)' },
      { id: 'balance', labelTh: 'สมดุลใกล้จีโอสโตรฟิก (Fc > 0)', passed: isNearGeo, valueTh: !hasCurvature ? 'Fc = 0 (เส้นตรง)' : (isNearGeo ? 'PGF ≈ CF' : 'Fc ยังสูง') }
    ];
  } else if (missionId === 'm5-compress-hadley') {
    const om = Number(state.omegaScale ?? 1.0);
    const b = getCellBoundaries(om, 0);
    const hasUpper = Boolean(state.layers?.showUpperWinds3D);
    const hasShell = Boolean(state.layers?.showAtmShell3D);
    criteria = [
      { id: 'omega', labelTh: 'อัตราหมุน ≥ 1.6× (แฮดลีย์ < 25°)', passed: om >= 1.6 && b.latHadley < 25, valueTh: `${om.toFixed(1)}× (${b.latHadley.toFixed(1)}°)` },
      { id: 'upper', labelTh: 'เปิดแสดงลมชั้นบน & กระแสลมกรด', passed: hasUpper, valueTh: hasUpper ? 'เปิด' : 'ปิด' },
      { id: 'shell', labelTh: 'เปิดเปลือกบรรยากาศ', passed: hasShell, valueTh: hasShell ? 'เปิด' : 'ปิด' }
    ];
  } else if (missionId === 'm6-july-dry-spell') {
    const mIdx = ((Number(state.monthIndex ?? 5) % 12) + 12) % 12;
    const str = Number(state.monsoonStrength ?? 1.0);
    const trLat = computeAsiaMonsoonTroughLat(101, mIdx);
    criteria = [
      { id: 'month', labelTh: 'เลือกเดือน ก.ค. (ฝนทิ้งช่วง)', passed: mIdx === 6, valueTh: MONTH_NAMES_TH[mIdx] },
      { id: 'trough', labelTh: 'ร่องมรสุมเลื่อนขึ้น ≥ 22°N', passed: trLat >= 22, valueTh: `${trLat.toFixed(1)}°N` },
      { id: 'str', labelTh: 'กำลังความต่างความร้อน ≥ 100%', passed: str >= 1.0, valueTh: `${Math.round(str * 100)}%` }
    ];
  } else if (missionId === 'm7-peru-upwelling') {
    const isEk = state.mode4SubView === '4C' || state.mode4AFocus === 'ekman';
    const lat = Number(state.ekmanLatDeg ?? -15);
    const ek = computeEkmanTransport({
      windDirDeg: state.ekmanWindDirDeg ?? 0,
      latDeg: lat,
      coastSide: 'east',
      windSpeedMs: state.ekmanWindSpeedMs ?? 10
    });
    criteria = [
      { id: 'ekman', labelTh: 'เปิดโหมดน้ำผุด–น้ำจม', passed: isEk, valueTh: isEk ? 'เปิด' : 'ไจร์โลก' },
      { id: 'sh', labelTh: 'ละติจูดซีกโลกใต้ (15°S–45°S)', passed: lat <= -10, valueTh: lat === 0 ? '0°' : `${Math.abs(lat)}°${lat > 0 ? 'N' : 'S'}` },
      { id: 'upwell', labelTh: 'น้ำผุดกำลังแรง (ดัชนี ≥ 0.60)', passed: isEk && ek.regime === 'upwelling' && ek.intensity >= 0.6, valueTh: `${ek.regime === 'upwelling' ? 'น้ำผุด' : 'ไม่ผุด'} ${ek.intensity.toFixed(2)}` }
    ];
  } else if (missionId === 'm8-strong-el-nino') {
    const enso = computeENSOState(state.oniIndex ?? 0);
    criteria = [
      { id: 'oni', labelTh: 'ดัชนี ONI ≥ +1.5 °C (เอลนีโญแรง)', passed: enso.oniIndex >= 1.5, valueTh: `${enso.oniIndex >= 0 ? '+' : ''}${enso.oniIndex.toFixed(1)} °C` },
      { id: 'thermo', labelTh: 'เทอร์โมไคลน์เปรูจม ≥ 105 m', passed: enso.eastThermoclineM >= 105, valueTh: `${enso.eastThermoclineM} m` },
      { id: 'upwell', labelTh: 'น้ำผุดเปรูอ่อนลง (≤ 0.48)', passed: enso.peruUpwellingIndex <= 0.48, valueTh: enso.peruUpwellingIndex.toFixed(2) }
    ];
  }

  const passedCount = criteria.filter((c) => c.passed).length;
  const isComplete = criteria.length > 0 && passedCount === criteria.length;
  return {
    mission,
    criteria,
    passedCount,
    totalCount: criteria.length,
    isComplete,
    completed: isComplete
  };
}

/**
 * Curated One-Click Discovery Scenarios & Live Dynamic Mechanism Summaries
 * spanning Modes 1–4 (Zero DOM/Canvas imports, Natural IPST Thai).
 */

import {
  MONTH_NAMES_TH,
  computeSolarDeclinationDeg,
  computeInsolationAtLatitude,
  computeAtmosphereTemperatureC,
  computeAtmospherePressureHpa,
  getAtmosphereLayerAt,
  computeRadiationBudget,
  computeOrographicProfile
} from './physics-radiation.js?v=19';
import { computeThermalCirculation, computeWindForces } from './physics-wind.js?v=19';
import { computeITCZLatitude, getCellBoundaries, getAsiaMonsoonPressureCenters } from './physics-circulation3d.js?v=19';
import { computeEkmanTransport, computeENSOState, computeThermohalineState } from './physics-ocean-enso.js?v=19';

export function getActiveParamSubview(state = {}) {
  const mode = state.activeMode || 'mode1';
  if (mode === 'mode1') return state.mode1SubView || '1A';
  if (mode === 'mode2') return state.mode2SubView || '2A';
  if (mode === 'mode3') return state.mode3SubView || '3A';
  if (mode === 'mode4') return state.mode4SubView || '4A';
  return 'charts';
}

export function computeDynamicMechanismSummary(state = {}) {
  const sub = getActiveParamSubview(state);
  const mIdx = ((Number(state.monthIndex ?? 5) % 12) + 12) % 12;
  const mName = MONTH_NAMES_TH[mIdx];

  if (sub === '1A') {
    const tilt = Number(state.axialTiltDeg ?? 23.5);
    const dec = computeSolarDeclinationDeg(mIdx, tilt);
    const probeLat = Number(state.probeLatDeg ?? 15);
    const ins = computeInsolationAtLatitude(probeLat, dec);
    const decLabel = Math.abs(dec) < 0.3 ? 'ใกล้เส้นศูนย์สูตร (0°)' : `${Math.abs(dec).toFixed(1)}°${dec > 0 ? 'N' : 'S'}`;
    const latLbl = probeLat === 0 ? '0°' : `${Math.abs(probeLat)}°${probeLat > 0 ? 'N' : 'S'}`;
    const body = ins.isPolarNight || ins.beamWidthFactor === null
      ? `แสงตั้งฉากที่ ${decLabel} • ณ ${latLbl} เป็นกลางคืนขั้วโลก (0 W/m², กลางวัน 0 ชม.)`
      : `แสงตั้งฉากที่ ${decLabel} • ณ ${latLbl} รับความเข้ม ${ins.noonFluxWm2.toFixed(0)} W/m² (ลำแสงกว้าง ${ins.beamWidthFactor.toFixed(1)}× • กลางวัน ${ins.daylightHours.toFixed(1)} ชม.)`;
    return {
      titleTh: `รังสีดวงอาทิตย์ (${mName} • แกน ${tilt.toFixed(1)}°)`,
      bodyTh: body
    };
  }

  if (sub === '1B') {
    const bud = computeRadiationBudget({
      surfaceId: state.surfaceId || 'forest',
      solarAltDeg: state.solarAltDeg ?? 62,
      cloudCoverPct: state.cloudCoverPct ?? 20,
      aerosolPct: state.aerosolPct ?? 10,
      customAlbedo: state.customAlbedo ?? null
    });
    const iAtmRef = Math.round(bud.atmReflectPct);
    const iSurfRef = Math.round(bud.surfaceReflectPct);
    const iSurfAbs = Math.round(bud.surfaceAbsorbPct);
    return {
      titleTh: `อัลบีโด ${bud.surface.nameTh} (${(bud.surfaceAlbedo * 100).toFixed(0)}%) & สมดุลรังสี`,
      bodyTh: `ผิวดูดกลืน ${bud.absorbedWm2} W/m² (${iSurfAbs}%) • สะท้อนผิว ${iSurfRef}% • เมฆ/อากาศสะท้อน ${iAtmRef}%`
    };
  }

  if (sub === '1D') {
    const oro = computeOrographicProfile({
      baseTempC: state.baseTempC ?? 30,
      baseRhPct: state.baseRhPct ?? 78,
      mountainHeightKm: state.mountainHeightKm ?? 2.5,
      windSpeedMs: state.windSpeedMs ?? 10
    });
    const leeMsg = oro.hasRainShadow
      ? `ด้านหลังเขาอุ่นและแห้งเป็น ${oro.leewardTempC.toFixed(1)}°C (RH ${oro.leewardRhPct}%)`
      : `ไม่เกิดเงาฝน อุณหภูมิคงเดิม ${oro.leewardTempC.toFixed(1)}°C (RH ${oro.leewardRhPct}%)`;
    const snowMsg = oro.summitTempC <= 0 ? ' (มีหิมะ)' : '';
    return {
      titleTh: `ภูเขากั้นลม ${oro.mountainHeightKm.toFixed(1)} km & เงาฝน`,
      bodyTh: `${oro.hasCloud ? `ควบแน่น LCL ${oro.lclKm.toFixed(1)} km • ` : 'ยังไม่ควบแน่น • '}ยอดเขา ${oro.summitTempC.toFixed(1)}°C${snowMsg} • ${leeMsg}`
    };
  }

  if (sub === '1C') {
    const alt = Number(state.probeAltKm ?? 28);
    const opts = { ozonePct: state.ozonePct ?? 100, latDeg: state.atmoLatDeg ?? 45 };
    const t = computeAtmosphereTemperatureC(alt, opts);
    const pHpa = computeAtmospherePressureHpa(alt);
    const lay = getAtmosphereLayerAt(alt, opts);
    const zone = alt < 90 ? 'โฮโมสเฟียร์' : 'เฮเทอโรสเฟียร์';
    return {
      titleTh: `${lay.nameTh} (${alt.toFixed(0)} km • ${t.toFixed(0)}°C • ${pHpa} hPa)`,
      bodyTh: `${lay.descTh} • โอโซน ${opts.ozonePct}% • เขตองค์ประกอบ${zone}`
    };
  }

  if (sub === '2A') {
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
    return {
      titleTh: info.titleTh,
      bodyTh: info.stepsTh[info.stepsTh.length - 1] || info.stepsTh[0]
    };
  }

  if (sub === '2B') {
    const fs = computeWindForces({
      pressureCenterType: state.pressureCenterType || 'L',
      pressureGradHpaPer100Km: state.pressureGradHpa ?? 1.5,
      latDeg: state.latDeg ?? 15,
      altitudeMode: state.altitudeMode || 'surface',
      frictionCoeff: state.frictionCoeff ?? 0.35,
      radiusKm: state.stormRadiusKm ?? 600,
      isobarCurvaturePct: state.isobarCurvaturePct ?? 0
    });
    const modeLabel = fs.altitudeMode === 'geostrophic'
      ? (fs.isCurvedStorm
          ? (fs.isNearGeostrophicStorm ? 'PGF ≈ CF (พายุหมุน)' : 'ลมเกรเดียนต์ (พายุหมุน)')
          : ((fs.isobarCurvaturePct || 0) > 0 ? 'PGF = CF (ไอโซบาร์เริ่มโค้ง)' : 'PGF = CF (ลมจีโอสโตรฟิก)'))
      : (fs.altitudeMode === 'upper' ? 'ลมระดับบน (Gradient Wind)' : 'ลมผิวพื้น (Guldberg–Mohn)');
    if (state.windHemiView === 'dual') {
      const isLow = fs.pressureCenterType === 'L';
      if (fs.altitudeMode === 'geostrophic' && !fs.isCurvedStorm) {
        return {
          titleTh: 'เทียบ 2 ซีกโลก • ลมจีโอสโตรฟิก (PGF = CF)',
          bodyTh: isLow
            ? 'ไอโซบาร์ตรงขนาน (L ด้านบน, H ด้านล่าง): PGF ชี้ขึ้นสมดุลกับ CF ชี้ลง — ซีกโลกเหนือลมพัดตรงไปทางตะวันออก (→) ซีกโลกใต้พัดไปทางตะวันตก (←)'
            : 'ไอโซบาร์ตรงขนาน (H ด้านบน, L ด้านล่าง): PGF ชี้ลงสมดุลกับ CF ชี้ขึ้น — ซีกโลกเหนือลมพัดตรงไปทางตะวันตก (←) ซีกโลกใต้พัดไปทางตะวันออก (→)'
        };
      }
      return {
        titleTh: `เทียบ 2 ซีกโลก • ${isLow ? 'หย่อม L (พายุหมุน)' : 'บริเวณ H'} • ${modeLabel}`,
        bodyTh: isLow
          ? 'ซีกโลกเหนือหมุนทวนเข็มนาฬิกา (CCW) • ซีกโลกใต้หมุนตามเข็มนาฬิกา (CW) — ทั้งสองซีกยกตัวก่อเมฆฝนเหมือนกัน'
          : 'ซีกโลกเหนือหมุนตามเข็มนาฬิกา (CW) • ซีกโลกใต้หมุนทวนเข็มนาฬิกา (CCW) — อากาศจมตัวฟ้าโปร่งทั้งสองซีก'
      };
    }
    const hemi = fs.isEquatorial ? 'ศูนย์สูตร' : (fs.isNorth ? 'ซีกโลกเหนือ' : 'ซีกโลกใต้');
    let flowDesc = '';
    if (fs.isEquatorial) {
      flowDesc = `ไหลตรง${fs.pressureCenterType === 'L' ? 'เข้าสู่ L' : 'ออกจาก H'} ตามแนว PGF (ไม่หมุนเพราะไร้แรง CF)`;
    } else if (fs.altitudeMode === 'geostrophic' && !fs.isCurvedStorm) {
      const dirTxt = (fs.pressureCenterType === 'L')
        ? (fs.isNorth ? 'ตะวันออก (→)' : 'ตะวันตก (←)')
        : (fs.isNorth ? 'ตะวันตก (←)' : 'ตะวันออก (→)');
      flowDesc = `ลมพัดขนานเส้นไอโซบาร์ตรงไปทาง${dirTxt}`;
    } else {
      const stormTag = fs.isNearGeostrophicStorm ? ' (PGF ≈ CF หมุนเป็นพายุ!)' : '';
      flowDesc = `หมุน${fs.rotationSense === 'CCW' ? 'ทวนเข็ม' : 'ตามเข็ม'}${stormTag}`;
    }
    return {
      titleTh: `${fs.pressureCenterType === 'L' ? 'หย่อม L' : 'บริเวณ H'} • ${modeLabel} (${hemi})`,
      bodyTh: `${flowDesc} • มุมตัดไอโซบาร์ ${fs.crossIsobarDeg}° • ${fs.windSpeedMs} m/s • ${fs.weatherTh}`
    };
  }

  if (sub === '3A') {
    const om = state.omegaScale !== undefined ? Number(state.omegaScale) : (state.rotatingEarth === false ? 0 : 1);
    const itcz = computeITCZLatitude(mIdx, state.axialTiltDeg ?? 23.5);
    const b = getCellBoundaries(om, itcz);
    return {
      titleTh: b.rotating ? `การหมุนเวียน 3 เซลล์ (${mName} • Ω = ${om.toFixed(1)}×)` : 'แบบจำลองเซลล์เดี่ยว (Ω = 0× โลกไม่หมุน)',
      bodyTh: b.rotating
        ? `ITCZ ${Math.abs(itcz).toFixed(1)}°${itcz >= 0 ? 'N' : 'S'} • ขอบแฮดลีย์ ${b.latHadley.toFixed(0)}° • แนวปะทะขั้วโลก ${b.latPolar.toFixed(0)}° • กระแสลมกรดพัด W→E บนชั้นบน`
        : 'เมื่อไม่มีแรงคอริออลิส อากาศยกตัวที่ศูนย์สูตรไหลตรงขึ้นบนไปจมตัวที่ขั้วโลกเพียงเซลล์เดียว ไม่มีเจ็ตสตรีม'
    };
  }

  if (sub === '3B') {
    const mStr = Number(state.monsoonStrength ?? 1.0);
    const mc = getAsiaMonsoonPressureCenters(mIdx, mStr);
    if (mIdx === 6) {
      return {
        titleTh: `มรสุมเอเชีย–ไทย (${mName}: ฝนทิ้งช่วง • ${Math.round(mStr * 100)}%)`,
        bodyTh: 'ร่องมรสุม (NW→SE) เลื่อนขึ้นเหนือผ่านจีนตอนใต้ ทำให้ไทยตอนบนฝนทิ้งช่วง ขณะที่ด้านรับลมอันดามันยังมีฝนชุก'
      };
    }
    if (mc.regime === 'SW') {
      return {
        titleTh: `มรสุมตะวันตกเฉียงใต้ (${mName} • กำลัง ${Math.round(mStr * 100)}%)`,
        bodyTh: 'หย่อม L เหนืออินเดียตอนบนดูดลมชื้นจากมหาสมุทรอินเดียผ่านอันดามันเข้าไทย ลู่เข้าสู่ร่องมรสุมแนว NW→SE'
      };
    }
    if (mc.regime === 'NE') {
      return {
        titleTh: `มรสุมตะวันออกเฉียงเหนือ (${mName} • กำลัง ${Math.round(mStr * 100)}%)`,
        bodyTh: 'ความกดอากาศสูง H จากจีนแผ่ลงมาทำให้ไทยตอนบนหนาวแห้ง และรับความชื้นเหนืออ่าวไทยตกหนักที่ภาคใต้ฝั่งตะวันออก'
      };
    }
    return {
      titleTh: `ช่วงเปลี่ยนฤดูมรสุม (${mName})`,
      bodyTh: 'ดวงอาทิตย์ตั้งฉากใกล้ประเทศไทย ความกดอากาศสลับทิศ เกิดลมอ่อนพัดเข้าแผ่นดินและพายุฤดูร้อน'
    };
  }

  if (sub === '4C' || (sub === '4A' && state.mode4AFocus === 'ekman')) {
    const ek = computeEkmanTransport({
      windDirDeg: state.ekmanWindDirDeg ?? 0,
      latDeg: state.ekmanLatDeg ?? -15,
      coastSide: 'east',
      windSpeedMs: state.ekmanWindSpeedMs ?? 10
    });
    return {
      titleTh: `เอ็กแมน: ${ek.regime === 'upwelling' ? 'น้ำผุด' : (ek.regime === 'downwelling' ? 'น้ำจม' : (Math.abs(ek.latDeg) < 2 ? 'เส้นศูนย์สูตร 0°' : 'ขนานฝั่ง'))} (ลม ${ek.windSpeedMs} m/s)`,
      bodyTh: ek.labelTh
    };
  }

  if (sub === '4A') {
    const om = Number(state.gyreOmegaScale ?? 1.0);
    return {
      titleTh: `วงจรกระแสน้ำไจร์โลก (ลม ${state.gyreWindPct ?? 100}% • Ω = ${om.toFixed(1)}×)`,
      bodyTh: om <= 0.1
        ? 'เมื่อ Ω ≈ 0 ไร้แรงคอริออลิสจึงไม่เกิดวงจรไจร์หมุนวนตาม–ทวนเข็มนาฬิกา'
        : 'ซีกโลกเหนือหมุนตามเข็มนาฬิกา ซีกโลกใต้ทวนเข็ม • ปรับกำลังลมหรือ Ω เพื่อสังเกตความเร็วกระแสน้ำ'
    };
  }

  if (sub === '4D') {
    const thc = computeThermohalineState({
      northAtlTempC: state.thcTempC ?? 3.0,
      northAtlSalinityPsu: state.thcSalinityPsu ?? 35.2,
      greenlandMeltSv: state.greenlandMeltSv ?? 0.0
    });
    return {
      titleTh: `สายพานน้ำลึกโลก • ${thc.amocTransportSv} Sv (${thc.regimeTh})`,
      bodyTh: thc.summaryTh
    };
  }

  if (sub === '4B') {
    const enso = computeENSOState(state.oniIndex ?? 0);
    return {
      titleTh: `${enso.nameTh} (ลมค้า ${Math.round(enso.tradeWindStrength * 100)}% → ONI ${enso.oniIndex >= 0 ? '+' : ''}${enso.oniIndex.toFixed(1)} °C)`,
      bodyTh: `ลมค้า → เทอร์โมไคลน์ตะวันตก ${enso.westThermoclineM} m / ตะวันออก ${enso.eastThermoclineM} m → ${enso.thaiRainImpactTh}`
    };
  }

  return {
    titleTh: 'กราฟวิเคราะห์ข้อมูลสด',
    bodyTh: 'เส้นประสีเทาแสดงค่าอ้างอิงพื้นฐาน เทียบกับเส้นสีทึบซึ่งอัปเดตสดตามตัวแปรที่ปรับในทุกโหมด'
  };
}

export const DISCOVERY_SCENARIOS = [
  {
    id: 'solstice-jun',
    mode: 'mode1',
    subView: '1A',
    titleTh: 'ครีษมายัน (มิ.ย.) ซีกโลกเหนือรับแสงเต็มที่',
    subtitleTh: 'แกนโลก 23.5° หันขั้วเหนือเข้าหาดวงอาทิตย์',
    mechanismTh: 'แนวตั้งฉากของแสงอาทิตย์เลื่อนขึ้นไปที่ 23.5°N ทำให้ซีกโลกเหนือมีกลางวันยาวนานและรับความเข้มรังสีสูงสุด',
    statePatch: { monthIndex: 5, axialTiltDeg: 23.5, zoneOverlay: 'latitude' }
  },
  {
    id: 'zero-tilt',
    mode: 'mode1',
    subView: '1A',
    titleTh: 'หากโลกไม่เอียงแกน (0°)',
    subtitleTh: 'ทดลองตัดมุมเอียงแกนโลกเหลือ 0°',
    mechanismTh: 'เมื่อแกนเอียง 0° เส้นศูนย์สูตรรับแสงตั้งฉากทุกวันทั้งปี ฤดูกาลตามละติจูดหายไป และกลางวันเท่ากับกลางคืน 12 ชม. ทั่วโลก',
    statePatch: { monthIndex: 5, axialTiltDeg: 0, zoneOverlay: 'latitude' }
  },
  {
    id: 'ice-albedo',
    mode: 'mode1',
    subView: '1B',
    titleTh: 'หิมะสะท้อนแสง vs ยางมะตอยดูดกลืน',
    subtitleTh: 'เปรียบเทียบอัลบีโดพื้นผิวสูงกับต่ำ',
    mechanismTh: 'หิมะมีอัลบีโด ~0.85 จึงสะท้อนรังสีคลื่นสั้นออกเกือบหมด ต่างจากพื้นยางมะตอย (~0.08) ที่ดูดกลืนพลังงานเกิดเกาะความร้อน',
    statePatch: { surfaceId: 'snow', cloudCoverPct: 10, aerosolPct: 5 }
  },
  {
    id: 'rain-shadow',
    mode: 'mode1',
    subView: '1D',
    titleTh: 'ปรากฏการณ์เงาฝนหลังภูเขาสูง',
    subtitleTh: 'ความสูงภูเขา 3.5 km อากาศชื้น 84%',
    mechanismTh: 'อากาศชื้นยกตัวหน้ารับลมเย็นลงจนควบแน่นเป็นเมฆฝน เมื่อข้ามยอดเขาลมแห้งจมตัวและอุ่นขึ้นเร็วกว่าเดิม เกิดเขตเงาฝนแห้งแล้ง',
    statePatch: { mountainHeightKm: 3.5, baseRhPct: 84, baseTempC: 30, surfaceId: 'forest' }
  },
  {
    id: 'ozone-layer',
    mode: 'mode1',
    subView: '1C',
    titleTh: 'สำรวจชั้นโอโซนและรอยต่อ 90 km',
    subtitleTh: 'อุณหภูมิกลับตัวสูงขึ้นในสตราโตสเฟียร์',
    mechanismTh: 'โอโซนที่ความสูง 20–35 km ดูดกลืนรังสี UV ทำให้อุณหภูมิสูงขึ้นจนถึงสตราโตพอส ส่วนที่ 90 km เป็นรอยต่อโฮโมสเฟียร์–เฮเทอโรสเฟียร์',
    statePatch: { probeAltKm: 28 }
  },
  {
    id: 'sea-breeze',
    mode: 'mode2',
    subView: '2A',
    titleTh: 'ลมทะเลกลางวันและควันกองไฟ',
    subtitleTh: 'พื้นดินอุ่นกว่าทะเลพัดความชื้นเข้าฝั่ง',
    mechanismTh: 'กลางวันพื้นดินร้อนเร็วกว่าทะเล เกิด L เหนือฝั่งและ H เหนือทะเล ลมทะเลจึงพัดเข้าฝั่งและดันควันกองไฟเอนเข้าแผ่นดิน',
    statePatch: { windSubMode: 'coast', coastTimeOfDay: 'day' }
  },
  {
    id: 'low-surface-nh',
    mode: 'mode2',
    subView: '2B',
    titleTh: 'พายุหย่อม L ผิวพื้น (ซีกโลกเหนือ)',
    subtitleTh: 'ลมวนทวนเข็มนาฬิกาเฉียงเข้าศูนย์กลาง',
    mechanismTh: 'แรงเสียดทานลดความเร็วลมทำให้แรงคอริออลิสอ่อนกว่า PGF ลมจึงพัดเฉียงข้ามเส้นไอโซบาร์เข้าหา L ยกตัวก่อเมฆฝน',
    statePatch: { pressureCenterType: 'L', latDeg: 18, altitudeMode: 'surface', frictionCoeff: 0.42, windHemiView: 'nh' }
  },
  {
    id: 'geostrophic-dual-storm',
    mode: 'mode2',
    subView: '2B',
    titleTh: 'ลมจีโอสโตรฟิก PGF = CF เทียบ 2 ซีกโลก',
    subtitleTh: 'ไอโซบาร์ตรงขนานไร้แรงเสียดทาน ซีกเหนือ vs ซีกใต้',
    mechanismTh: 'เมื่อเส้นไอโซบาร์ตรงขนานกันและไร้แรงเสียดทาน แรง PGF สมดุลกับ CF (PGF = CF) ลมพัดขนานเส้นไอโซบาร์โดยเบี่ยงขวาในซีกเหนือและเบี่ยงซ้ายในซีกใต้',
    statePatch: { pressureCenterType: 'L', altitudeMode: 'geostrophic', windHemiView: 'dual', latDeg: 20, frictionCoeff: 0 }
  },
  {
    id: 'dual-cyclone-compare',
    mode: 'mode2',
    subView: '2B',
    titleTh: 'พายุหมุนหย่อม L เทียบ 2 ซีกโลก',
    subtitleTh: 'ซีกเหนือหมุนทวนเข็ม (CCW) vs ซีกใต้หมุนตามเข็ม (CW)',
    mechanismTh: 'รอบหย่อมความกดอากาศต่ำ (L) ลมผิวพื้นพัดเฉียงเข้าสู่ศูนย์กลาง โดยซีกโลกเหนือเบี่ยงขวาหมุนทวนเข็มนาฬิกา และซีกโลกใต้เบี่ยงซ้ายหมุนตามเข็มนาฬิกา',
    statePatch: { pressureCenterType: 'L', altitudeMode: 'surface', windHemiView: 'dual', latDeg: 18, frictionCoeff: 0.35 }
  },
  {
    id: 'non-rotating',
    mode: 'mode3',
    subView: '3A',
    titleTh: 'เปรียบเทียบโลกไม่หมุน (1 เซลล์)',
    subtitleTh: 'ตัดแรงคอริออลิสออกจากลูกโลก',
    mechanismTh: 'หากโลกไม่หมุน อากาศจะยกตัวที่ศูนย์สูตรและจมตัวที่ขั้วโลกเพียงเซลล์เดียว ไม่มีลมประจำตะวันตกและไม่มีละติจูดม้า 30°',
    statePatch: { rotatingEarth: false }
  },
  {
    id: 'thai-monsoon-dec',
    mode: 'mode3',
    subView: '3B',
    titleTh: 'มรสุม ธ.ค. ไทยเหนือหนาว–ใต้ฝนชุก',
    subtitleTh: 'ลม H จากจีนพัดผ่านอ่าวไทย',
    mechanismTh: 'มวลอากาศเย็น H จากจีนแผ่ลงมาทำให้ภาคเหนือแห้งหนาว แต่เมื่อลมพัดผ่านอ่าวไทยจะหอบความชื้นตกหนักที่นครศรีธรรมราช',
    statePatch: { monthIndex: 11 }
  },
  {
    id: 'peru-upwelling',
    mode: 'mode4',
    subView: '4C',
    titleTh: 'น้ำผุดชายฝั่งเปรู (Upwelling)',
    subtitleTh: 'การขนส่งเอ็กแมนพัดน้ำผิวหน้าออกห่างฝั่ง',
    mechanismTh: 'ลมค้าพัดขนานฝั่งเปรูไปทางเหนือ แรงคอริออลิสซีกใต้เบี่ยงน้ำไปทางซ้ายออกนอกฝั่ง น้ำเย็นที่มีสารอาหารจึงผุดขึ้นเกิดฝูงปลาชุกชุม',
    statePatch: { mode4SubView: '4C', mode4AFocus: 'ekman', ekmanLatDeg: -15, ekmanWindDirDeg: 0 }
  },
  {
    id: 'el-nino-strong',
    mode: 'mode4',
    subView: '4B',
    titleTh: 'เอลนีโญกำลังแรง (ONI +2.0 °C)',
    subtitleTh: 'ลมค้าอ่อนกำลัง เทอร์โมไคลน์ฝั่งเปรูจมลึก',
    mechanismTh: 'ลมค้าตะวันออกอ่อนลงทำให้น้ำอุ่นไหลย้อนไปแปซิฟิกตะวันออก น้ำผุดหน้าเปรูอ่อนตัว และประเทศไทยมีแนวโน้มฝนน้อยลง',
    statePatch: { oniIndex: 2.0 }
  },
  {
    id: 'la-nina-strong',
    mode: 'mode4',
    subView: '4B',
    titleTh: 'ลานีญากำลังแรง (ONI −1.8 °C)',
    subtitleTh: 'ลมค้าแรงจัด น้ำอุ่นกองฝั่งไทย–อินโดฯ',
    mechanismTh: 'ลมค้าพัดแรงขึ้นดันน้ำอุ่นกองฝั่งตะวันตก หย่อม L ยกตัวแรงเหนือไทย–อินโดฯ ทำให้ฝนชุกเสี่ยงน้ำท่วม ส่วนเปรูเกิดน้ำผุดเข้มข้น',
    statePatch: { oniIndex: -1.8 }
  }
];

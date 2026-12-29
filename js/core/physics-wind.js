/**
 * Mode 2 Pure Physics: Thermal Circulation, Sea/Land Breeze, Monsoons,
 * Coriolis Parameter, 4-Force Isobar Balance (Upper vs Surface Wind),
 * and Smooth Velocity Field for Float32Array Advection Particles.
 * Zero DOM / Canvas imports — Standard Meteorology Textbook Reference.
 */

export const OMEGA_EARTH = 7.2921e-5; // rad/s
export const RHO_AIR = 1.225;        // kg/m^3
const DEG2RAD = Math.PI / 180;

function clamp(v, lo, hi) {
  const n = Number(v);
  if (!Number.isFinite(n)) return lo;
  return Math.max(lo, Math.min(hi, n));
}

/**
 * Inverse curvature coupling (κ ∝ 1/r):
 * r = 200 km -> 100%, r = 2000 km -> 10%, r -> ∞ -> 0%.
 */
export function radiusKmToCurvaturePct(radiusKm) {
  const r = Number(radiusKm);
  if (!Number.isFinite(r) || r <= 0) return 0;
  return clamp(Math.round((200 / r) * 100), 1, 100);
}

export function curvaturePctToRadiusKm(curvePct) {
  const c = Number(curvePct);
  if (!Number.isFinite(c) || c <= 0) return Infinity;
  return Math.round(clamp(200 / (c / 100), 200, 2000));
}

export function computeCoriolisParameter(latDeg = 15) {
  const lat = clamp(latDeg, -90, 90);
  return 2 * OMEGA_EARTH * Math.sin(lat * DEG2RAD);
}

/**
 * Computes 4-step thermal circulation between two columns, coastal breeze,
 * or seasonal monsoon summary.
 */
export function computeThermalCirculation({
  subMode = 'cities',
  tempLeftC = 22,
  tempRightC = 34,
  timeOfDay = 'day',
  season = 'summer',
  coastHour,
  monsoonDeltaC,
  valleyHour,
  valleyTimeOfDay = 'day'
} = {}) {
  if (subMode === 'valley') {
    const hasHour = valleyHour !== undefined && valleyHour !== null && Number.isFinite(Number(valleyHour));
    const hr = hasHour ? ((Number(valleyHour) % 24) + 24) % 24 : (valleyTimeOfDay === 'night' ? 4 : 13);
    const slopeTempC = Number((18.5 + 8.5 * Math.sin(((hr - 8.0) / 24) * Math.PI * 2)).toFixed(1));
    const valleyAirTempC = Number((20.0 + 3.2 * Math.sin(((hr - 10.5) / 24) * Math.PI * 2)).toFixed(1));
    const dtSlope = slopeTempC - valleyAirTempC;
    const isCalm = hasHour && Math.abs(dtSlope) < 0.8;
    const isDay = !isCalm && dtSlope > 0;
    const isNight = !isCalm && dtSlope < 0;
    const spd = isCalm ? 0 : Number(clamp(Math.abs(dtSlope) * 0.72, 0.5, 6.8).toFixed(1));
    const hh = String(Math.floor(hr)).padStart(2, '0');
    const mm = String(Math.round((hr - Math.floor(hr)) * 60)).padStart(2, '0');
    const clockStr = `${hh}:${mm}`;
    const ridgeCloudOpacity = isDay ? Number(clamp(dtSlope / 5.5, 0.25, 0.90).toFixed(2)) : 0;
    const fogIntensity = isNight ? Number(clamp(Math.abs(dtSlope) / 4.2, 0.42, 0.95).toFixed(2)) : 0;
    return {
      subMode: 'valley',
      valleyTimeOfDay: isDay ? 'day' : (isNight ? 'night' : 'calm'),
      valleyHour: hr,
      localHour: hr,
      clockStr,
      titleTh: isCalm
        ? `ช่วงสลับลมหุบเขา–ภูเขา (${clockStr} • อากาศสงบ)`
        : (isDay ? `ลมหุบเขา (Valley Breeze • ${clockStr})` : `ลมภูเขา (Mountain Breeze • ${clockStr})`),
      leftLabelTh: 'ลาดเขา/สันเขา',
      rightLabelTh: 'ก้นหุบเขา',
      leftTempC: slopeTempC,
      rightTempC: valleyAirTempC,
      leftSurfacePressure: isCalm ? '—' : (isDay ? 'L' : 'H'),
      rightSurfacePressure: isCalm ? '—' : (isDay ? 'H' : 'L'),
      surfaceFlowDir: isCalm ? 0 : (isDay ? 1 : -1),
      windSpeedMs: spd,
      ridgeCloudOpacity,
      fogIntensity,
      stepsTh: isCalm
        ? [`เวลา ${clockStr} น. อุณหภูมิลาดเขากับอากาศกลางหุบเขาใกล้เคียงกัน ลมกำลังสลับทิศ`]
        : (isDay
            ? [
                '1. กลางวันลาดเขารับรังสีอาทิตย์ร้อนเร็วกว่าอากาศระดับเดียวกันกลางหุบเขา',
                '2. อากาศเหนือลาดเขาขยายตัว ลอยไต่ขึ้นสู่สันเขา (ลมหุบเขา)',
                '3. ไอน้ำควบแน่นก่อเมฆคิวมูลัสฟุ้งเหนือยอดเขาทั้งสองฝั่ง'
              ]
            : [
                '1. กลางคืนยอดเขาคายความร้อนเร็ว ทำให้อากาศเหนือสันเขาเย็นและหนาแน่นสูง',
                '2. อากาศเย็นจมตัวไหลลงตามลาดเขาสู่ก้นหุบเขา (ลมภูเขา)',
                '3. เกิดแอ่งอากาศเย็นและชั้นหมอกในหุบเขายามเช้ามืด'
              ])
    };
  }

  if (subMode === 'coast') {
    const hasHour = coastHour !== undefined && coastHour !== null && Number.isFinite(Number(coastHour));
    const hr = hasHour ? ((Number(coastHour) % 24) + 24) % 24 : (timeOfDay === 'night' ? 2 : 14);
    const sunElevFrac = Math.sin(((hr - 6) / 12) * Math.PI);
    const landTempC = hasHour
      ? Number((26.5 + 7.2 * Math.sin(((hr - 8.5) / 24) * Math.PI * 2)).toFixed(1))
      : (timeOfDay !== 'night' ? 33 : 22);
    const seaTempC = hasHour
      ? Number((26.5 + 0.6 * Math.sin(((hr - 11.5) / 24) * Math.PI * 2)).toFixed(1))
      : (timeOfDay !== 'night' ? 27 : 26);
    const dtCoast = landTempC - seaTempC; // > 0 land warmer -> sea breeze (-1)
    const isCalm = hasHour && Math.abs(dtCoast) < 0.7;
    const isDayBreeze = !isCalm && dtCoast > 0;
    const isNightBreeze = !isCalm && dtCoast < 0;
    const spd = isCalm ? 0 : Number(clamp(Math.abs(dtCoast) * 0.92, 0.4, 8.5).toFixed(1));
    const hh = String(Math.floor(hr)).padStart(2, '0');
    const mm = String(Math.round((hr - Math.floor(hr)) * 60)).padStart(2, '0');
    const clockStr = `${hh}:${mm}`;
    return {
      subMode: 'coast',
      timeOfDay: isDayBreeze ? 'day' : (isNightBreeze ? 'night' : 'calm'),
      coastHour: hr,
      localHour: hr,
      clockStr,
      sunElevFrac,
      titleTh: isCalm
        ? `ช่วงสลับทิศลม (${clockStr} • อากาศสงบ)`
        : (isDayBreeze ? `ลมทะเล (${clockStr})` : `ลมบก (${clockStr})`),
      leftLabelTh: 'พื้นดิน (ชายหาด)',
      rightLabelTh: 'ทะเล',
      leftTempC: landTempC,
      rightTempC: seaTempC,
      leftSurfacePressure: isCalm ? '—' : (isDayBreeze ? 'L' : 'H'),
      rightSurfacePressure: isCalm ? '—' : (isDayBreeze ? 'H' : 'L'),
      surfaceFlowDir: isCalm ? 0 : (isDayBreeze ? -1 : 1),
      smokeAngleDeg: isCalm ? -90 : (isDayBreeze ? 180 : 0),
      windSpeedMs: spd,
      stepsTh: isCalm
        ? [`เวลา ${clockStr} น. อุณหภูมิพื้นดินและน้ำทะเลใกล้เคียงกัน ลมกำลังสงบก่อนสลับทิศ`]
        : (isDayBreeze
            ? [
                '1. พื้นดินร้อนเร็วกว่าน้ำทะเล อากาศเหนือดินขยายตัวและลอยสูงขึ้น',
                '2. ความกดอากาศผิวพื้นเหนือดินต่ำลง (L) ขณะที่เหนือทะเลสูงกว่า (H)',
                '3. ลมผิวพื้นพัดจากทะเลเข้าสู่ฝั่ง (ลมทะเล) ดันควันกองไฟเอนเข้าหาฝั่ง',
                '4. อากาศด้านบนไหลวนกลับออกไปเหนือทะเลและจมตัวลงครบวงจร'
              ]
            : [
                '1. กลางคืนพื้นดินคายความร้อนเร็วกว่าน้ำทะเล อากาศเหนือทะเลอุ่นกว่าและลอยขึ้น',
                '2. ความกดอากาศผิวพื้นเหนือทะเลต่ำลง (L) เหนือฝั่งสูงกว่า (H)',
                '3. ลมผิวพื้นพัดจากฝั่งออกสู่ทะเล (ลมบก) ดันควันกองไฟเอนออกทะเล',
                '4. อากาศด้านบนไหลกลับเข้าเหนือฝั่งและจมตัวลงครบวงจร'
              ])
    };
  }

  if (subMode === 'monsoon') {
    const hasDelta = monsoonDeltaC !== undefined && monsoonDeltaC !== null && Number.isFinite(Number(monsoonDeltaC));
    const dT = hasDelta ? clamp(Number(monsoonDeltaC), -20, 14) : (season === 'winter' ? -18 : 7);
    const seaTempC = 27;
    const landTempC = Number((seaTempC + dT).toFixed(1));
    const isCalm = hasDelta && Math.abs(dT) < 1.2;
    const isSummer = !isCalm && dT > 0;
    const spd = isCalm ? 0 : Number(clamp(Math.abs(dT) * 0.62 + 1.8, 0.5, 13.5).toFixed(1));
    return {
      subMode: 'monsoon',
      season: isCalm ? 'transition' : (isSummer ? 'summer' : 'winter'),
      monsoonDeltaC: dT,
      titleTh: isCalm
        ? 'ช่วงเปลี่ยนฤดูมรสุม (บก–ทะเลสมดุล)'
        : (isSummer ? 'มรสุมตะวันตกเฉียงใต้ (ฤดูฝน)' : 'มรสุมตะวันออกเฉียงเหนือ (ฤดูหนาว)'),
      leftLabelTh: 'ทวีปเอเชีย (เหนือ)',
      rightLabelTh: 'มหาสมุทรอินเดีย (ใต้)',
      leftTempC: landTempC,
      rightTempC: seaTempC,
      leftSurfacePressure: isCalm ? '—' : (isSummer ? 'L' : 'H'),
      rightSurfacePressure: isCalm ? '—' : (isSummer ? 'H' : 'L'),
      surfaceFlowDir: isCalm ? 0 : (isSummer ? -1 : 1),
      smokeAngleDeg: isCalm ? -90 : (isSummer ? 180 : 0),
      windSpeedMs: spd,
      stepsTh: isCalm
        ? ['ความต่างอุณหภูมิแผ่นดิน–มหาสมุทรเข้าใกล้ 0 °C ความกดอากาศจึงสมดุลและมรสุมกำลังสลับทิศ']
        : (isSummer
            ? [
                '1. กลางปี (พ.ค.–ต.ค.) ผืนทวีปเอเชียร้อนกว่ามหาสมุทร เกิดหย่อมความกดอากาศต่ำ (L)',
                '2. ลมผิวพื้นพัดจากมหาสมุทรอินเดีย (ทิศใต้/ตะวันตกเฉียงใต้) เข้าสู่ทวีปเอเชีย',
                '3. หอบความชื้นจำนวนมากทำให้เกิดฝนชุกทั่วประเทศและด้านรับลมฝั่งอันดามัน'
              ]
            : [
                '1. ปลายปี (พ.ย.–ก.พ.) ผืนทวีปเอเชียเย็นกว่ามหาสมุทร เกิดบริเวณความกดอากาศสูง (H)',
                '2. ลมหนาวแห้งพัดจากทวีปเอเชีย (ทิศเหนือ/ตะวันออกเฉียงเหนือ) ลงสู่ทะเล',
                '3. เมื่อพัดผ่านอ่าวไทยจะรับความชื้น ทำให้ภาคใต้ฝั่งตะวันออกมีฝนตกชุก'
              ])
    };
  }

  const tL = clamp(tempLeftC, 5, 45);
  const tR = clamp(tempRightC, 5, 45);
  const dt = tR - tL; // > 0 means right city warmer (L), left city cooler (H)
  const neutral = Math.abs(dt) < 0.4;
  const surfaceFlowDir = neutral ? 0 : (dt > 0 ? 1 : -1); // blows H -> L
  const windSpeedMs = neutral ? 0 : Number((Math.min(14, Math.max(0.3, (Math.abs(dt) - 0.3) * 0.72))).toFixed(1));
  const warmSide = dt >= 0 ? 'B' : 'A';
  const coolSide = dt >= 0 ? 'A' : 'B';

  return {
    subMode: 'cities',
    titleTh: neutral ? 'อุณหภูมิเท่ากัน (อากาศสมดุล)' : `ลมความร้อนพัดจากเมือง ${coolSide} ไปเมือง ${warmSide}`,
    leftLabelTh: 'เมือง A',
    rightLabelTh: 'เมือง B',
    leftTempC: tL,
    rightTempC: tR,
    deltaTempC: Number(dt.toFixed(1)),
    leftSurfacePressure: neutral ? '—' : (dt > 0 ? 'H' : 'L'),
    rightSurfacePressure: neutral ? '—' : (dt > 0 ? 'L' : 'H'),
    surfaceFlowDir,
    windSpeedMs,
    stepsTh: neutral
      ? ['อุณหภูมิสองเมืองใกล้เคียงกัน ความหนาแน่นและความกดอากาศจึงสมดุล ไม่มีลมความร้อนพัดข้าม']
      : [
          `1. เมือง ${warmSide} อุ่นกว่า อากาศขยายตัวและลอยสูงขึ้น ทำให้มวลอากาศเหนือเมืองเบากว่า`,
          `2. ความกดอากาศผิวพื้นเมือง ${warmSide} ต่ำ (L) ขณะที่เมือง ${coolSide} อากาศจมตัวจึงสูง (H)`,
          `3. อากาศระดับบนไหลจากเหนือเมือง ${warmSide} ไปเมือง ${coolSide} ตามความต่างความกดอากาศชั้นบน`,
          `4. ลมผิวพื้นพัดจากเมือง ${coolSide} (H) ไปเมือง ${warmSide} (L) ครบวงจรการพาความร้อน`
        ]
  };
}

/**
 * Computes the 4-force balance (PGF, Coriolis, Centripetal, Friction) around H or L.
 * Supports Northern Hemisphere (lat > 0), Equator (lat = 0), Southern Hemisphere (lat < 0),
 * and upper-level geostrophic/gradient wind vs surface friction wind.
 */
export function computeWindForces({
  pressureCenterType = 'L',
  pressureGradHpaPer100Km = 1.5,
  latDeg = 15,
  altitudeMode = 'surface',
  frictionCoeff = 0.35,
  radiusKm = 600,
  isobarCurvaturePct
} = {}) {
  const isLow = pressureCenterType !== 'H';
  const lat = clamp(latDeg, -85, 85);
  const gradHpa = clamp(pressureGradHpaPer100Km, 0.5, 10);
  const isGeo = altitudeMode === 'geostrophic';
  const isUpper = altitudeMode === 'upper' || isGeo;
  const f = computeCoriolisParameter(lat);
  const absF = Math.abs(f);
  const isEquatorial = Math.abs(lat) < 2;
  const isNorth = lat >= 0;

  // Strict PGF = CF lock: kf = 0, curvature = 0, r -> ∞, Fc = 0
  const hasExplicitCurve = isobarCurvaturePct !== undefined && isobarCurvaturePct !== null && Number.isFinite(Number(isobarCurvaturePct));
  const rawCurvePct = hasExplicitCurve
    ? clamp(isobarCurvaturePct, 0, 100)
    : radiusKmToCurvaturePct(radiusKm);
  const curvePct = isGeo ? 0 : rawCurvePct;
  const kf = isUpper ? 0 : clamp(frictionCoeff, 0, 0.85);
  const isCurved = !isGeo && curvePct > 0;
  const isCurvedStorm = false;

  // PGF acceleration magnitude: (1/rho) * dP/dn
  const dpDn = (gradHpa * 100) / 100000; // Pa / m
  const pgfAccel = dpDn / RHO_AIR;       // m/s^2

  // Exact Guldberg-Mohn drag & cross-isobar angle solved BEFORE coupled radial balance
  // Ekman boundary-layer scaling gives ~28° at 52°N (kf=0.35), ~32° at 35°N, ~43° at 15°N
  const F_REF_45 = 2 * OMEGA_EARTH * Math.sin(45 * DEG2RAD);
  const ekmanLatScale = Math.sqrt(Math.max(absF, 1.5e-5) / F_REF_45);
  const kDrag = kf * 1.65e-4 * ekmanLatScale;
  const crossRad = (!isEquatorial && !isUpper) ? Math.atan2(kDrag, absF) : 0;
  const crossIsobarDeg = isEquatorial
    ? 90
    : ((isUpper || kf <= 0.001) ? 0 : clamp(Math.round((crossRad * 180) / Math.PI), 0, 52));

  // Coupled radial + tangential gradient-wind quadratic (when isobars are curved, κ = 1/r > 0):
  //   At surface: fEffSurf = |f| / cos(alpha) so v^2/r + (|f|/cos α)*v = PGF (exact |PGF + CF + Fric|_r = F_c!)
  //   At upper curved: exact circular gradient wind (|PGF - CF| = F_c for L, |CF - PGF| = F_c for H)
  //   At geostrophic (PGF = CF) or straight isobars (curvePct = 0): r -> ∞, Fc = 0!
  const fEff = Math.max(absF, 3.2e-5);
  const vGeo = pgfAccel / fEff;
  const rFromInput = Number.isFinite(Number(radiusKm)) && Number(radiusKm) > 0
    ? Number(radiusKm)
    : curvaturePctToRadiusKm(curvePct);
  const rCyc = clamp(rFromInput, 180, 2200) * 1000;
  const fEffSurf = (!isEquatorial && !isUpper) ? (absF / Math.max(0.2, Math.cos(crossRad))) : absF;
  const useCircularBalance = !isEquatorial && isCurved;
  let vActive = isUpper ? vGeo : vGeo * Math.cos(crossRad);
  let rActive = useCircularBalance ? rCyc : Infinity;
  let radiusClampedForH = false;

  if (isEquatorial) {
    vActive = Math.min(48, vGeo * (1 - kf * 0.35));
  } else if (useCircularBalance) {
    if (isLow) {
      // Cyclonic gradient wind: v^2/r + fEff*v = PGF (always real positive root)
      const b = fEffSurf * rCyc;
      vActive = (-b + Math.sqrt(b * b + 4 * rCyc * pgfAccel)) / 2;
    } else {
      // Anticyclonic gradient wind: fEff*v - v^2/r = PGF (smaller physical root)
      const rAnti = Math.max(rCyc, (4.4 * pgfAccel) / Math.max(fEffSurf * fEffSurf, 1e-10));
      radiusClampedForH = rAnti > rCyc + 500;
      rActive = rAnti;
      const b = fEffSurf * rAnti;
      vActive = (b - Math.sqrt(Math.max(0, b * b - 4 * rAnti * pgfAccel))) / 2;
    }
  }

  const windSpeedMs = clamp(vActive, 1.5, 76);
  const centripetalAccel = useCircularBalance ? (vActive * vActive) / rActive : 0;
  const coriolisAccel = isEquatorial
    ? 0
    : (useCircularBalance ? absF * vActive : (isUpper ? pgfAccel : absF * vActive));
  const frictionAccel = isUpper ? 0 : (isEquatorial ? kf * pgfAccel * 0.5 : kDrag * vActive);
  const isNearGeostrophicStorm = useCircularBalance && kf <= 0.02 && (centripetalAccel / Math.max(pgfAccel, 1e-9)) <= 0.28;
  const effectiveRadiusKm = useCircularBalance ? Math.round(rActive / 1000) : Infinity;
  const geostrophicLockReasonTh = isGeo
    ? 'ระดับบนไร้แรงเสียดทานผิวพื้น (kf = 0) และเส้นไอโซบาร์ตรงขนาน (ความโค้ง 0%, r → ∞) จึงไม่มีแรงสู่ศูนย์กลาง (Fc = v²/r = 0)'
    : '';

  // Rotation sense viewed from above
  // NH: L -> CCW, H -> CW | SH: L -> CW, H -> CCW
  let rotationSense = 'STRAIGHT';
  if (!isEquatorial) {
    if (isNorth) {
      rotationSense = isLow ? 'CCW' : 'CW';
    } else {
      rotationSense = isLow ? 'CW' : 'CCW';
    }
  }

  // Normalized vector directions at sample point directly EAST of center (+1, 0) in screen coords (+X right, +Y down)
  // For L: PGF points LEFT (-1, 0) inward toward center; for H: PGF points RIGHT (+1, 0) outward
  const pgfDir = isLow ? { x: -1, y: 0 } : { x: 1, y: 0 };
  const tangSign = rotationSense === 'CCW' ? -1 : (rotationSense === 'CW' ? 1 : 0); // -Y is North (up) on map

  let windDir;
  if (isEquatorial) {
    windDir = { x: pgfDir.x, y: pgfDir.y };
  } else {
    windDir = {
      x: pgfDir.x * Math.sin(crossRad),
      y: tangSign * Math.cos(crossRad)
    };
  }
  const wLen = Math.hypot(windDir.x, windDir.y) || 1;
  windDir = { x: windDir.x / wLen, y: windDir.y / wLen };

  // Coriolis deflects perpendicular to wind: right in NH, left in SH (screen +Y is down!)
  const corDir = isEquatorial
    ? { x: 0, y: 0 }
    : (isNorth ? { x: -windDir.y, y: windDir.x } : { x: windDir.y, y: -windDir.x });

  // Friction strictly opposes wind velocity
  const fricDir = { x: -windDir.x, y: -windDir.y };

  // Centripetal always points inward toward center (-1, 0)
  const centDir = { x: -1, y: 0 };

  return {
    pressureCenterType: isLow ? 'L' : 'H',
    pressureGradHpaPer100Km: gradHpa,
    radiusKm: effectiveRadiusKm,
    effectiveRadiusKm,
    radiusClampedForH,
    isobarCurvaturePct: curvePct,
    isStraightIsobars: !useCircularBalance,
    isCurvedStorm,
    isNearGeostrophicStorm,
    geostrophicLockReasonTh,
    latDeg: lat,
    altitudeMode: isGeo ? 'geostrophic' : (isUpper ? 'upper' : 'surface'),
    frictionCoeff: kf,
    coriolisF: f,
    isEquatorial,
    isNorth,
    rotationSense,
    crossIsobarDeg,
    windSpeedMs: Number(windSpeedMs.toFixed(1)),
    verticalMotion: isLow ? 'rising' : 'subsiding',
    weatherTh: isLow ? 'อากาศยกตัว ก่อเมฆและฝนฟ้าคะนอง' : 'อากาศจมตัว ท้องฟ้าแจ่มใส',
    forces: {
      pgf: { mag: pgfAccel, dir: pgfDir, labelTh: 'แรงความชันความกดอากาศ (PGF)' },
      coriolis: { mag: coriolisAccel, dir: corDir, labelTh: 'แรงคอริออลิส' },
      friction: { mag: frictionAccel, dir: fricDir, labelTh: 'แรงเสียดทาน' },
      centripetal: { mag: centripetalAccel, dir: centDir, labelTh: 'แรงสู่ศูนย์กลาง (แรงลัพธ์)' }
    },
    windDir
  };
}

/**
 * Samples normalized 2D velocity at offset (dx, dy) from H/L center for smooth
 * particle advection inside pre-allocated Float32Array buffers.
 */
export function sampleIsobarFieldVelocity(dx, dy, forceState) {
  const r = Math.hypot(dx, dy);
  if (r < 0.04) return { vx: 0, vy: 0 };
  const rx = dx / r;
  const ry = dy / r;
  // Tangential unit vector (+Y down on screen: CCW is (ry, -rx), CW is (-ry, rx))
  const tangSign = forceState.rotationSense === 'CCW' ? 1 : (forceState.rotationSense === 'CW' ? -1 : 0);
  const tx = tangSign * ry;
  const ty = tangSign * -rx;

  const isLow = forceState.pressureCenterType === 'L';
  const crossRad = forceState.crossIsobarDeg * DEG2RAD;
  const radialSign = isLow ? -1 : 1; // inward for L, outward for H

  const speedFalloff = clamp(1.15 - r * 0.45, 0.35, 1.15);
  const speed = clamp(0.45 + forceState.windSpeedMs * 0.012, 0.45, 0.95) * speedFalloff;

  if (forceState.isEquatorial) {
    return { vx: radialSign * rx * speed, vy: radialSign * ry * speed };
  }

  return {
    vx: (tx * Math.cos(crossRad) + radialSign * rx * Math.sin(crossRad)) * speed,
    vy: (ty * Math.cos(crossRad) + radialSign * ry * Math.sin(crossRad)) * speed
  };
}

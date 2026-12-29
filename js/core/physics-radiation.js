/**
 * Mode 1 Pure Physics: Solar Radiation, Axial Tilt, Vertical Atmosphere,
 * Surface Albedo, Clouds/Aerosols, and Orographic Rain-Shadow Lapse Rate.
 * Zero DOM / Canvas imports — Standard Meteorology Textbook Reference.
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;
export const SOLAR_CONSTANT_WM2 = 1361;
export const MESOPAUSE_RANGE_KM = [80, 85];
export const MESOPAUSE_KM = 85;
export const HOMOSPHERE_TOP_KM = 90;

export const MONTH_NAMES_TH = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
];

export const ATMOSPHERE_LAYERS = [
  { id: 'troposphere', nameTh: 'โทรโพสเฟียร์', minKm: 0, maxKm: 12, descTh: 'อากาศแปรปรวน เกิดเมฆและฝน อุณหภูมิลดลงตามความสูง' },
  { id: 'stratosphere', nameTh: 'สตราโตสเฟียร์', minKm: 12, maxKm: 50, descTh: 'มีชั้นโอโซนดูดกลืนรังสี UV ทำให้อุณหภูมิสูงขึ้นตามความสูง' },
  { id: 'mesosphere', nameTh: 'เมโซสเฟียร์', minKm: 50, maxKm: 85, descTh: 'อุณหภูมิลดต่ำสุดราว −90 °C ดาวตกมักเผาไหม้ในชั้นนี้' },
  { id: 'thermosphere', nameTh: 'เทอร์โมสเฟียร์', minKm: 85, maxKm: 120, descTh: 'อากาศเบาบางมาก ดูดกลืนรังสีพลังงานสูง เกิดแสงเหนือ–ใต้' }
];

export const SURFACE_ALBEDO_CATALOG = [
  { id: 'snow', nameTh: 'หิมะและน้ำแข็ง', albedo: 0.85, colorLight: '#e2e8f0', colorDark: '#cbd5e1', descTh: 'สะท้อนรังสีได้สูงมาก' },
  { id: 'desert', nameTh: 'ทะเลทรายและทรายแห้ง', albedo: 0.35, colorLight: '#fcd34d', colorDark: '#d97706', descTh: 'สะท้อนปานกลาง ร้อนเร็วตอนกลางวัน' },
  { id: 'forest', nameTh: 'ป่าไม้และทุ่งหญ้า', albedo: 0.16, colorLight: '#16a34a', colorDark: '#15803d', descTh: 'ดูดกลืนดีและคายน้ำช่วยลดความร้อน' },
  { id: 'asphalt', nameTh: 'พื้นยางมะตอย/เมือง', albedo: 0.08, colorLight: '#334155', colorDark: '#1e293b', descTh: 'ดูดกลืนพลังงานสูง เกิดเกาะความร้อน' },
  { id: 'ocean', nameTh: 'ผิวน้ำทะเล', albedo: 0.07, colorLight: '#0284c7', colorDark: '#0369a1', descTh: 'ดูดกลืนมากเมื่อแสงตั้งฉาก แต่สะท้อนสูงเมื่อมุมลาด' }
];

export function clamp(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

/**
 * Solar declination angle (degrees) for monthIndex 0 (Jan) .. 11 (Dec).
 * Mar (2) ≈ 0°, Jun (5) ≈ +axialTilt, Sep (8) ≈ 0°, Dec (11) ≈ -axialTilt.
 */
export function computeSolarDeclinationDeg(monthIndex = 5, axialTiltDeg = 23.5) {
  const tilt = clamp(axialTiltDeg, 0, 30);
  const m = ((Number(monthIndex) % 12) + 12) % 12;
  const phaseRad = ((m - 2) / 12) * Math.PI * 2;
  return tilt * Math.sin(phaseRad);
}

/**
 * Computes noon solar altitude, beam spreading factor, relative intensity,
 * and daily mean insolation at a given latitude & declination.
 */
export function computeInsolationAtLatitude(latDeg, declinationDeg = 0, solarConstant = SOLAR_CONSTANT_WM2) {
  const lat = clamp(latDeg, -90, 90);
  const dec = clamp(declinationDeg, -30, 30);
  const zenithDeg = Math.abs(lat - dec);
  const solarAltDeg = clamp(90 - zenithDeg, -90, 90);
  const sinAlt = solarAltDeg > 0 ? Math.sin(solarAltDeg * DEG2RAD) : 0;
  const relativeIntensity = clamp(sinAlt, 0, 1);
  const noonFluxWm2 = solarConstant * relativeIntensity;

  const latR = lat * DEG2RAD;
  const decR = dec * DEG2RAD;
  const cosH0 = -Math.tan(latR) * Math.tan(decR);
  let daylightHours = 12;
  let isPolarDay = false;
  let isPolarNight = false;
  let dailyMeanWm2 = 0;

  if (cosH0 <= -1 + 1e-9) {
    daylightHours = 24;
    isPolarDay = true;
    dailyMeanWm2 = Math.max(0, solarConstant * Math.sin(latR) * Math.sin(decR));
  } else if (cosH0 >= 1 - 1e-9) {
    daylightHours = 0;
    isPolarNight = true;
    dailyMeanWm2 = 0;
  } else {
    const h0 = Math.acos(clamp(cosH0, -1, 1));
    daylightHours = (2 * h0 * RAD2DEG) / 15;
    dailyMeanWm2 = Math.max(
      0,
      (solarConstant / Math.PI) * (h0 * Math.sin(latR) * Math.sin(decR) + Math.cos(latR) * Math.cos(decR) * Math.sin(h0))
    );
  }

  const beamWidthFactor = (isPolarNight || relativeIntensity <= 0.001)
    ? null
    : (relativeIntensity > 0.08 ? 1 / relativeIntensity : 12.5);

  return {
    latDeg: lat,
    declinationDeg: dec,
    solarAltDeg,
    zenithDeg,
    relativeIntensity,
    noonFluxWm2,
    dailyMeanWm2,
    beamWidthFactor,
    daylightHours,
    isPolarDay,
    isPolarNight
  };
}

export function computeLatitudeInsolationProfile(monthIndex = 5, axialTiltDeg = 23.5, stepDeg = 5) {
  const dec = computeSolarDeclinationDeg(monthIndex, axialTiltDeg);
  const step = Math.max(1, Number(stepDeg) || 5);
  const points = [];
  for (let lat = -90; lat <= 90; lat += step) {
    points.push(computeInsolationAtLatitude(lat, dec));
  }
  return { monthIndex, axialTiltDeg: clamp(axialTiltDeg, 0, 30), declinationDeg: dec, points };
}

/**
 * Barometric pressure profile (hPa) using atmospheric scale height H ≈ 7.6 km.
 */
export function computeAtmospherePressureHpa(altKm) {
  const h = clamp(altKm, 0, 120);
  const p = 1013.25 * Math.exp(-h / 7.6);
  return Number(p.toFixed(h > 45 ? 3 : 1));
}

/**
 * Air density profile (kg/m^3) from ideal gas law: rho = P / (R_d * T_K).
 * Yields ~1.23 kg/m^3 at sea level and decreases monotonically through 120 km.
 */
export function computeAtmosphereDensityKgM3(altKm, opts = {}) {
  const h = clamp(altKm, 0, 120);
  const pPa = 1013.25 * Math.exp(-h / 7.6) * 100;
  const tempK = Math.max(120, computeAtmosphereTemperatureC(h, opts) + 273.15);
  const rho = pPa / (287.05 * tempK);
  if (!Number.isFinite(rho) || rho <= 0) return 0;
  return Number(rho.toPrecision(3));
}

/**
 * Standard / interactive Atmosphere temperature profile (0–120 km).
 * Supports latitude-shifted tropopause height (16 km equator -> 8 km poles)
 * and variable stratospheric ozone concentration (0..150%).
 */
export function computeAtmosphereTemperatureC(altKm, opts = {}) {
  const h = clamp(altKm, 0, 120);
  const ozoneScale = clamp(opts.ozonePct ?? 100, 0, 150) / 100;
  const absLat = Math.abs(clamp(opts.latDeg ?? 45, -90, 90));
  const tropoH = clamp(16 - (absLat / 90) * 8, 8, 16); // exact 12 km at 45°
  const tTropo = 15 - 6.5 * tropoH;                     // -63 °C at 45°
  const stratStartH = Math.max(tropoH, 20);
  const tStratPeak = tTropo + 61 * ozoneScale;          // -2 °C at 100% ozone, -63 °C at 0%

  if (h <= tropoH) return 15 - 6.5 * h;
  if (h <= stratStartH) return tTropo;
  if (h <= 32) return tTropo + ((h - stratStartH) / (32 - stratStartH)) * (18 * ozoneScale);
  if (h <= 50) return (tTropo + 18 * ozoneScale) + ((h - 32) / 18) * (43 * ozoneScale);
  if (h <= 85) return tStratPeak - ((h - 50) / 35) * (tStratPeak + 90);
  return -90 + ((h - 85) / 35) * 290;
}

export function getAtmosphereLayerAt(altKm, opts = {}) {
  const h = clamp(altKm, 0, 120);
  const absLat = Math.abs(clamp(opts.latDeg ?? 45, -90, 90));
  const tropoH = clamp(16 - (absLat / 90) * 8, 8, 16);
  if (h <= tropoH) return ATMOSPHERE_LAYERS[0];
  if (h <= 50) return ATMOSPHERE_LAYERS[1];
  if (h <= 85) return ATMOSPHERE_LAYERS[2];
  return ATMOSPHERE_LAYERS[3];
}

export function computeAtmosphereProfile(stepKm = 2, opts = {}) {
  const step = Math.max(1, Number(stepKm) || 2);
  const points = [];
  for (let h = 0; h <= 120; h += step) {
    const tempC = computeAtmosphereTemperatureC(h, opts);
    const pressureHpa = computeAtmospherePressureHpa(h);
    const layer = getAtmosphereLayerAt(h, opts);
    points.push({
      altKm: h,
      tempC,
      pressureHpa,
      layerId: layer.id,
      layerNameTh: layer.nameTh,
      compositionZoneTh: h < HOMOSPHERE_TOP_KM ? 'โฮโมสเฟียร์ (อากาศผสมสม่ำเสมอ)' : 'เฮเทอโรสเฟียร์ (แก๊สแยกชั้นตามมวล)'
    });
  }
  return points;
}

/**
 * Water surface albedo rises sharply at grazing low solar elevation angles (Fresnel effect).
 */
export function computeOceanAlbedo(solarAltDeg) {
  const alt = clamp(solarAltDeg, 0, 90);
  if (alt <= 2) return 0.72;
  const grazing = Math.pow(1 - alt / 90, 3.8);
  return clamp(0.055 + 0.62 * grazing, 0.055, 0.72);
}

/**
 * Shortwave radiation budget through cloud cover, aerosols, and surface albedo.
 */
export function computeRadiationBudget({
  surfaceId = 'forest',
  solarAltDeg = 60,
  cloudCoverPct = 20,
  aerosolPct = 10,
  customAlbedo = null
} = {}) {
  const surface = SURFACE_ALBEDO_CATALOG.find((s) => s.id === surfaceId) || SURFACE_ALBEDO_CATALOG[2];
  const alt = clamp(solarAltDeg, 5, 90);
  const cloud = clamp(cloudCoverPct, 0, 100) / 100;
  const aerosol = clamp(aerosolPct, 0, 100) / 100;

  const incomingWm2 = Math.round(SOLAR_CONSTANT_WM2 * Math.sin(alt * DEG2RAD));
  const cloudReflectFrac = clamp(cloud * 0.56, 0, 0.62);
  const aerosolReflectFrac = clamp(aerosol * 0.24, 0, 0.28);
  const atmReflectFrac = clamp(cloudReflectFrac + aerosolReflectFrac * (1 - cloudReflectFrac), 0, 0.75);
  const atmAbsorbFrac = clamp(0.14 + cloud * 0.06 + aerosol * 0.08, 0.14, 0.30);

  const reachSurfaceFrac = Math.max(0.05, 1 - atmReflectFrac - atmAbsorbFrac);
  const surfaceAlbedo = (customAlbedo !== null && customAlbedo !== undefined && Number.isFinite(Number(customAlbedo)))
    ? clamp(Number(customAlbedo), 0.05, 0.90)
    : (surface.id === 'ocean' ? computeOceanAlbedo(alt) : surface.albedo);
  const surfaceReflectFrac = reachSurfaceFrac * surfaceAlbedo;
  const surfaceAbsorbFrac = reachSurfaceFrac * (1 - surfaceAlbedo);

  return {
    surface,
    solarAltDeg: alt,
    incomingWm2,
    surfaceAlbedo,
    atmReflectPct: atmReflectFrac * 100,
    atmAbsorbPct: atmAbsorbFrac * 100,
    surfaceReflectPct: surfaceReflectFrac * 100,
    surfaceAbsorbPct: surfaceAbsorbFrac * 100,
    absorbedWm2: Math.round(incomingWm2 * surfaceAbsorbFrac),
    reflectedTotalPct: (atmReflectFrac + surfaceReflectFrac) * 100,
    surfaceTempDeltaC: Number(((surfaceAbsorbFrac - 0.52) * 18).toFixed(1))
  };
}

/**
 * Orographic lifting & rain-shadow model (environmental lapse rate 6.5 °C/km;
 * windward moist cooling ~5.5 °C/km above LCL, leeward dry warming 9.8 °C/km).
 */
export function computeOrographicProfile({
  baseTempC = 30,
  baseRhPct = 78,
  mountainHeightKm = 2.5,
  windSpeedMs = 10
} = {}) {
  const t0 = clamp(baseTempC, 5, 45);
  const rh0 = clamp(baseRhPct, 20, 100);
  const hMtn = clamp(mountainHeightKm, 0.5, 5.0);
  const wind = clamp(windSpeedMs, 2, 25);

  const envLapseRateCPerKm = 6.5;
  const dryAdiabaticCPerKm = 9.8;
  const moistAdiabaticCPerKm = 5.5;

  // Approximate LCL height (Espy approximation: ~0.125 * (T - Td)); do NOT clamp below hMtn!
  const dewPointSpreadC = (100 - rh0) * 0.2;
  const lclKm = clamp(dewPointSpreadC * 0.125, 0, 8);

  const dryClimbKm = Math.min(lclKm, hMtn);
  const climbAboveLcl = Math.max(0, hMtn - lclKm);
  const tempAtLclC = t0 - dryAdiabaticCPerKm * dryClimbKm;
  const summitTempC = tempAtLclC - moistAdiabaticCPerKm * climbAboveLcl;
  const leewardTempC = summitTempC + dryAdiabaticCPerKm * hMtn;

  const moistureCondensationFactor = clamp((climbAboveLcl / 2.2) * (rh0 / 80), 0, 1);
  const moistureFluxIndex = Number(((rh0 / 100) * wind).toFixed(2));
  const rainRateMmHr = Number((moistureCondensationFactor * wind * 2.4).toFixed(1));
  // Thermodynamic Magnus-Tetens saturation vapor pressure (hPa) for accurate Foehn drying
  const esHpa = (tC) => 6.112 * Math.exp((17.67 * tC) / (tC + 243.5));
  const leewardRhPct = climbAboveLcl <= 0.05
    ? Math.round(rh0)
    : Math.round(clamp(((esHpa(summitTempC) * (1 + 0.06 * climbAboveLcl)) / esHpa(leewardTempC)) * 100, 10, rh0));
  const envTempAtSummitC = t0 - envLapseRateCPerKm * hMtn;

  return {
    baseTempC: t0,
    baseRhPct: rh0,
    mountainHeightKm: hMtn,
    windSpeedMs: wind,
    envLapseRateCPerKm,
    dryAdiabaticCPerKm,
    moistAdiabaticCPerKm,
    moistureFluxIndex,
    lclKm: Number(lclKm.toFixed(2)),
    tempAtLclC: Number(tempAtLclC.toFixed(1)),
    summitTempC: Number(summitTempC.toFixed(1)),
    envTempAtSummitC: Number(envTempAtSummitC.toFixed(1)),
    leewardTempC: Number(leewardTempC.toFixed(1)),
    leewardRhPct,
    rainRateMmHr,
    hasCloud: climbAboveLcl > 0.05,
    hasRainShadow: climbAboveLcl > 0.25 && leewardRhPct < rh0 - 8
  };
}

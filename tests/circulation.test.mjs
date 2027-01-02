import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import {
  MESOPAUSE_RANGE_KM,
  HOMOSPHERE_TOP_KM,
  computeSolarDeclinationDeg,
  computeInsolationAtLatitude,
  computeLatitudeInsolationProfile,
  computeAtmosphereTemperatureC,
  computeAtmospherePressureHpa,
  computeAtmosphereDensityKgM3,
  computeAtmosphereProfile,
  computeOceanAlbedo,
  computeRadiationBudget,
  computeOrographicProfile
} from '../js/core/physics-radiation.js';
import { getLatitudeZones, KOPPEN_ZONES, THAI_CLIMOGRAPHS, classifyTropicalKoppen, getStationClimograph, compareStations } from '../js/core/climate-data.js';
import { computeThermalCirculation, computeCoriolisParameter, computeWindForces, sampleIsobarFieldVelocity, radiusKmToCurvaturePct, curvaturePctToRadiusKm } from '../js/core/physics-wind.js';
import {
  CELL_DEFINITIONS,
  computeITCZLatitude,
  getCellBoundaries,
  computeGlobalWindAtLat,
  computeUpperWindAtLat,
  computeLatitudinalProfile,
  computeAsiaMonsoonTroughLat,
  getAsiaMonsoonPressureCenters,
  sampleAsiaMonsoonWind
} from '../js/core/physics-circulation3d.js';
import {
  WORLD_CURRENTS,
  THC_BELT_PATHS,
  computeSeawaterDensityKgM3,
  computeThermohalineState,
  describeEkmanWindTh,
  computeEkmanTransport,
  computeENSOState,
  computeWalkerGeometry,
  oniToTradeWindPct,
  tradeWindPctToOni,
  coupleBjerknesENSO
} from '../js/core/physics-ocean-enso.js';
import { DISCOVERY_SCENARIOS, GLOSSARY_TERMS, computeDynamicMechanismSummary, getActiveParamSubview } from '../js/core/scenarios.js';
import { LAB_MISSIONS, evaluateMission, canUnlockMissionSolve } from '../js/core/missions.js';
import { getDefaultLayerVisibility, getCleanLabelColors, drawCleanLabel, labelCollisionGuard } from '../js/render/canvas-labels.js';
import {
  renderMode1Radiation,
  getLastBeamInsetHitBoxes,
  computeBeamInsetLayout,
  computeBeamExpandedLayout
} from '../js/render/mode1-radiation.js';
import { renderMode2PressureWind } from '../js/render/mode2-pressure-wind.js';
import { renderMode3Circulation3D, computeLimbCellAngles } from '../js/render/mode3-circulation3d.js';
import { renderMode4OceanEnso, GYRE_LOOPS } from '../js/render/mode4-ocean-enso.js';
import * as topojson from '../share/vendor/topojson-client.min.js';
import * as d3Geo from '../share/vendor/d3-geo.min.js';
import { geoBounds } from '../share/vendor/d3-geo.min.js';
import { StreamlineField2D, drawSphericalFlowStreamlines } from '../share/realworld/flow-streamlines.js';
import { renderRealWorldGlobe, computeGlobeLightGeometry, disposeGlobeEngine } from '../share/realworld/globe-engine.js';
import { createGeoProjection } from '../share/realworld/cartography-engine.js';
import { drawCoastalUpwellingBlock3D, drawPacificEnsoBlock3D } from '../share/realworld/cross-section-lighting.js';
import { renderEkmanDiorama3D, renderEnsoDiorama3D, disposeOceanDioramaEngine } from '../share/realworld/ocean-diorama-engine.js';
import { renderOrographicDiorama3D } from '../share/realworld/stability-diorama-engine.js';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readText = (rel) => fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8');

function makeMockCtx() {
  const noop = () => {};
  const grad = { addColorStop: noop };
  const log = { roundRects: 0, fillRects: 0, strokeRects: 0, nanCoords: 0, strokeTexts: [], fillTexts: [] };
  const trackPt = (x, y) => { if (!Number.isFinite(x) || !Number.isFinite(y)) log.nanCoords += 1; };
  return {
    log,
    font: '', fillStyle: '', strokeStyle: '', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter',
    miterLimit: 10, textAlign: 'left', textBaseline: 'alphabetic', globalAlpha: 1,
    save: noop, restore: noop, translate: noop, rotate: noop, scale: noop, setTransform: noop,
    beginPath: noop, closePath: noop, moveTo: trackPt, lineTo: trackPt, quadraticCurveTo: noop, bezierCurveTo: noop,
    arc: noop, ellipse: noop, rect: noop, clip: noop, fill: noop, stroke: noop,
    setLineDash: noop, clearRect: noop, drawImage: noop,
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    measureText: (s) => ({ width: String(s).length * 6 }),
    roundRect() { log.roundRects += 1; },
    fillRect() { log.fillRects += 1; },
    strokeRect() { log.strokeRects += 1; },
    strokeText(t) { log.strokeTexts.push({ text: String(t), style: this.strokeStyle, lineWidth: this.lineWidth, lineJoin: this.lineJoin, miterLimit: this.miterLimit }); },
    fillText(t) { log.fillTexts.push(String(t)); }
  };
}

// --- Mode 1: Radiation, Atmosphere, Albedo & Orographic ---
test('Mode 1: solar declination, insolation, and axial tilt 0 vs 23.5 deg behave accurately', () => {
  assert.ok(Math.abs(computeSolarDeclinationDeg(2, 23.5)) < 1e-6, 'March equinox ≈ 0°');
  assert.ok(Math.abs(computeSolarDeclinationDeg(5, 23.5) - 23.5) < 1e-6, 'June solstice ≈ +23.5°');
  assert.ok(Math.abs(computeSolarDeclinationDeg(11, 23.5) + 23.5) < 1e-6, 'Dec solstice ≈ -23.5°');
  assert.equal(computeSolarDeclinationDeg(5, 0), 0);

  const subsolar = computeInsolationAtLatitude(23.5, 23.5);
  assert.ok(Math.abs(subsolar.solarAltDeg - 90) < 1e-6);
  assert.ok(Math.abs(subsolar.relativeIntensity - 1) < 1e-6);
  assert.equal(computeInsolationAtLatitude(75, 23.5).isPolarDay, true);
  assert.equal(computeInsolationAtLatitude(-75, 23.5).isPolarNight, true);

  const prof = computeLatitudeInsolationProfile(5, 23.5, 10);
  assert.equal(prof.points.length, 19);
});

test('Mode 1: atmosphere temperature profile inversions and 90 km homosphere boundary', () => {
  assert.equal(HOMOSPHERE_TOP_KM, 90);
  assert.ok(computeAtmosphereTemperatureC(0) > computeAtmosphereTemperatureC(12));
  assert.ok(computeAtmosphereTemperatureC(50) > computeAtmosphereTemperatureC(20));
  assert.ok(computeAtmosphereTemperatureC(85) < computeAtmosphereTemperatureC(50));
  assert.ok(computeAtmosphereTemperatureC(120) > computeAtmosphereTemperatureC(85));

  const prof = computeAtmosphereProfile(10);
  assert.ok(prof.find((p) => p.altKm === 50).compositionZoneTh.includes('โฮโมสเฟียร์'));
  assert.ok(prof.find((p) => p.altKm === 100).compositionZoneTh.includes('เฮเทอโรสเฟียร์'));
  // v10: ozone collapse & barometric pressure profile
  assert.ok(computeAtmosphereTemperatureC(50, { ozonePct: 0 }) < computeAtmosphereTemperatureC(50, { ozonePct: 100 }) - 40);
  assert.ok(computeAtmospherePressureHpa(0) > 1000 && computeAtmospherePressureHpa(50) < 2);
});

test('Mode 1: ocean albedo grazing angle, surface budget, and orographic rain shadow', () => {
  assert.ok(computeOceanAlbedo(10) > computeOceanAlbedo(70) * 3);
  const snow = computeRadiationBudget({ surfaceId: 'snow', solarAltDeg: 60, cloudCoverPct: 0, aerosolPct: 0 });
  const asphalt = computeRadiationBudget({ surfaceId: 'asphalt', solarAltDeg: 60, cloudCoverPct: 0, aerosolPct: 0 });
  assert.ok(snow.surfaceReflectPct > asphalt.surfaceReflectPct * 5);
  assert.ok(asphalt.absorbedWm2 > snow.absorbedWm2 * 4);

  const oro = computeOrographicProfile({ baseTempC: 30, baseRhPct: 84, mountainHeightKm: 3.5, windSpeedMs: 12 });
  assert.equal(oro.windSpeedMs, 12);
  assert.equal(oro.envLapseRateCPerKm, 6.5);
  assert.equal(oro.hasCloud, true);
  assert.equal(oro.hasRainShadow, true);
  assert.ok(oro.leewardTempC > oro.baseTempC);
  assert.ok(oro.leewardRhPct < oro.baseRhPct);
  assert.ok(oro.rainRateMmHr > 0);

  // v5 scientific fix: dry low mountain (LCL > hMtn) must NOT produce fake cloud/rain/Foehn warming
  const dryOro = computeOrographicProfile({ baseTempC: 30, baseRhPct: 30, mountainHeightKm: 1.0, windSpeedMs: 10 });
  assert.ok(dryOro.lclKm > 1.0, `Expected LCL > 1.0 km, got ${dryOro.lclKm}`);
  assert.equal(dryOro.hasCloud, false);
  assert.equal(dryOro.rainRateMmHr, 0);
  assert.equal(dryOro.leewardTempC, 30);
  assert.equal(dryOro.hasRainShadow, false);
});

test('Mode 1: climate zones, Köppen D north-only rule, and Thai climographs Aw vs Af vs Ranong', () => {
  assert.equal(getLatitudeZones(23.5).length, 3);
  const kD = KOPPEN_ZONES.find((k) => k.code === 'D');
  assert.equal(kD.hemisphereConstraint, 'north-only');
  assert.ok(kD.descTh.includes('ซีกโลกเหนือ'));

  const cm = getStationClimograph('chiang-mai');
  const ns = getStationClimograph('nakhon-si');
  const rn = getStationClimograph('ranong');
  assert.equal(cm.koppen, 'Aw');
  assert.equal(ns.koppen, 'Af');
  assert.ok(['พ.ย.', 'ธ.ค.'].includes(ns.maxRainMonth.m));
  assert.ok(cm.dryMonthsCount > ns.dryMonthsCount);
  assert.ok(['พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.'].includes(rn.maxRainMonth.m));
  assert.ok(compareStations('chiang-mai', 'nakhon-si').annualRainDiffMm > 500);
});

// --- Mode 2: Thermal Circulation, Breeze, Monsoon & 4-Force Isobar Balance ---
test('Mode 2: thermal circulation, coastal sea/land breeze, and monsoons switch direction accurately', () => {
  const cities = computeThermalCirculation({ subMode: 'cities', tempLeftC: 22, tempRightC: 35 });
  assert.equal(cities.leftSurfacePressure, 'H');
  assert.equal(cities.rightSurfacePressure, 'L');
  assert.equal(cities.surfaceFlowDir, 1);

  assert.equal(computeThermalCirculation({ subMode: 'coast', timeOfDay: 'day' }).surfaceFlowDir, -1);
  assert.equal(computeThermalCirculation({ subMode: 'coast', timeOfDay: 'night' }).surfaceFlowDir, 1);
  assert.equal(computeThermalCirculation({ subMode: 'monsoon', season: 'summer' }).leftSurfacePressure, 'L');
  assert.equal(computeThermalCirculation({ subMode: 'monsoon', season: 'winter' }).leftSurfacePressure, 'H');
  // v10: continuous coastHour 24h cycle & monsoonDeltaC
  assert.equal(computeThermalCirculation({ subMode: 'coast', coastHour: 14 }).surfaceFlowDir, -1);
  assert.equal(computeThermalCirculation({ subMode: 'coast', coastHour: 2 }).surfaceFlowDir, 1);
  assert.equal(computeThermalCirculation({ subMode: 'coast', coastHour: 8.5 }).windSpeedMs, 0);
  assert.equal(computeThermalCirculation({ subMode: 'monsoon', monsoonDeltaC: 0 }).surfaceFlowDir, 0);
  assert.equal(computeThermalCirculation({ subMode: 'monsoon', monsoonDeltaC: 10 }).leftSurfacePressure, 'L');
  assert.equal(computeThermalCirculation({ subMode: 'monsoon', monsoonDeltaC: -10 }).leftSurfacePressure, 'H');
});

test('Mode 2: 4-force balance flips rotation NH vs SH and removes cross-isobar angle aloft', () => {
  assert.ok(computeCoriolisParameter(30) > 0);
  assert.ok(computeCoriolisParameter(-30) < 0);
  assert.equal(computeCoriolisParameter(0), 0);

  const lowNH = computeWindForces({ pressureCenterType: 'L', latDeg: 20, altitudeMode: 'surface', frictionCoeff: 0.4 });
  const lowSH = computeWindForces({ pressureCenterType: 'L', latDeg: -20, altitudeMode: 'surface', frictionCoeff: 0.4 });
  const highNH = computeWindForces({ pressureCenterType: 'H', latDeg: 20, altitudeMode: 'surface', frictionCoeff: 0.4 });
  const upperNH = computeWindForces({ pressureCenterType: 'L', latDeg: 20, altitudeMode: 'upper', frictionCoeff: 0.4 });

  assert.equal(lowNH.rotationSense, 'CCW');
  assert.equal(lowSH.rotationSense, 'CW');
  assert.equal(highNH.rotationSense, 'CW');
  assert.equal(lowNH.verticalMotion, 'rising');
  assert.equal(highNH.verticalMotion, 'subsiding');
  assert.equal(upperNH.crossIsobarDeg, 0);
  assert.ok(lowNH.crossIsobarDeg > 15);
  assert.ok(upperNH.windSpeedMs > lowNH.windSpeedMs);
  assert.ok(Number.isFinite(sampleIsobarFieldVelocity(0.5, 0, lowNH).vx));

  // v8: geostrophic (PGF = CF) exact balance in NH (CCW) and SH (CW)
  const geoNH = computeWindForces({ pressureCenterType: 'L', latDeg: 25, altitudeMode: 'geostrophic' });
  const geoSH = computeWindForces({ pressureCenterType: 'L', latDeg: -25, altitudeMode: 'geostrophic' });
  assert.equal(geoNH.altitudeMode, 'geostrophic');
  assert.equal(geoNH.crossIsobarDeg, 0);
  assert.equal(geoNH.rotationSense, 'CCW');
  assert.equal(geoSH.rotationSense, 'CW');
  assert.ok(Math.abs(geoNH.forces.pgf.mag - geoNH.forces.coriolis.mag) < 1e-9, 'PGF must equal CF in geostrophic mode');
  assert.equal(geoNH.forces.centripetal.mag, 0);
  assert.equal(geoNH.forces.friction.mag, 0);
  assert.ok(Math.abs(geoSH.forces.pgf.mag - geoSH.forces.coriolis.mag) < 1e-9, 'PGF must equal CF in SH geostrophic mode');

  // v9 scientific fix: exact gradient-wind quadratic balance (CF > 0 even at 15°N, PGF - CF = F_c for L, CF - PGF = F_c for H)
  const upperLowNH15 = computeWindForces({ pressureCenterType: 'L', latDeg: 15, altitudeMode: 'upper', frictionCoeff: 0 });
  assert.ok(upperLowNH15.forces.coriolis.mag > 0, 'Upper L at 15°N must retain positive CF via gradient-wind quadratic');
  assert.ok(
    Math.abs((upperLowNH15.forces.pgf.mag - upperLowNH15.forces.coriolis.mag) - upperLowNH15.forces.centripetal.mag) < 1e-6,
    'Upper L must satisfy PGF - CF = F_c'
  );
  const upperHighNH = computeWindForces({ pressureCenterType: 'H', latDeg: 25, altitudeMode: 'upper', frictionCoeff: 0 });
  const upperLowNH25 = computeWindForces({ pressureCenterType: 'L', latDeg: 25, altitudeMode: 'upper', frictionCoeff: 0 });
  assert.ok(upperHighNH.forces.coriolis.mag > upperHighNH.forces.pgf.mag, 'Upper H requires |Cor| > |PGF|');
  assert.ok(
    Math.abs((upperHighNH.forces.coriolis.mag - upperHighNH.forces.pgf.mag) - upperHighNH.forces.centripetal.mag) < 1e-6,
    'Upper H must satisfy CF - PGF = F_c'
  );
  assert.ok(upperLowNH25.forces.pgf.mag > upperLowNH25.forces.coriolis.mag, 'Upper L requires |PGF| > |Cor|');
  // v9 post-audit fix: upper H must show faster displayed speed than surface H (no 48 m/s clamp tie!)
  const upperHighNH30 = computeWindForces({ pressureCenterType: 'H', latDeg: 30, altitudeMode: 'upper', frictionCoeff: 0 });
  const surfaceHighNH30 = computeWindForces({ pressureCenterType: 'H', latDeg: 30, altitudeMode: 'surface', frictionCoeff: 0.35 });
  assert.ok(upperHighNH30.windSpeedMs > surfaceHighNH30.windSpeedMs, `Expected upper H (${upperHighNH30.windSpeedMs}) > surface H (${surfaceHighNH30.windSpeedMs})`);
  // v10: exact Guldberg-Mohn (kf=0 -> 0° cross-isobar everywhere off equator), default 1.5 upper > surface, curved PGF=CF storm
  assert.equal(computeWindForces({ pressureCenterType: 'L', latDeg: 5, altitudeMode: 'surface', frictionCoeff: 0 }).crossIsobarDeg, 0);
  const defUpperH = computeWindForces({ pressureCenterType: 'H', pressureGradHpaPer100Km: 1.5, latDeg: 15, altitudeMode: 'upper', frictionCoeff: 0 });
  const defSurfH = computeWindForces({ pressureCenterType: 'H', pressureGradHpaPer100Km: 1.5, latDeg: 15, altitudeMode: 'surface', frictionCoeff: 0.35 });
  assert.ok(defUpperH.windSpeedMs > defSurfH.windSpeedMs && defUpperH.windSpeedMs < 65, `Realistic H wind speeds expected, got upper=${defUpperH.windSpeedMs}, surf=${defSurfH.windSpeedMs}`);
  const geoStorm = computeWindForces({ pressureCenterType: 'L', latDeg: 20, altitudeMode: 'geostrophic', isobarCurvaturePct: 100 });
  assert.equal(geoStorm.isCurvedStorm, false, 'v30 strict PGF=CF lock forces straight isobars');
  assert.equal(geoStorm.isobarCurvaturePct, 0);
  assert.equal(geoStorm.crossIsobarDeg, 0);
  assert.equal(geoStorm.forces.centripetal.mag, 0, 'v30 strict PGF=CF lock must have Fc = 0');
  assert.equal(geoStorm.forces.friction.mag, 0, 'v30 strict PGF=CF lock must have friction = 0');
  assert.ok(Math.abs(geoStorm.forces.pgf.mag - geoStorm.forces.coriolis.mag) < 1e-9, 'PGF === CF strictly');
  const upperCurvedStorm = computeWindForces({ pressureCenterType: 'L', latDeg: 20, altitudeMode: 'upper', radiusKm: 600, isobarCurvaturePct: 33 });
  assert.ok(upperCurvedStorm.forces.centripetal.mag > 0, 'Curved upper-level storm must carry real centripetal acceleration');
  assert.ok(Math.abs((upperCurvedStorm.forces.pgf.mag - upperCurvedStorm.forces.coriolis.mag) - upperCurvedStorm.forces.centripetal.mag) < 1e-9, 'Curved upper-level storm must satisfy |PGF - CF| = Fc');
  const geoStraight = computeWindForces({ pressureCenterType: 'L', latDeg: 20, altitudeMode: 'geostrophic', isobarCurvaturePct: 0 });
  assert.equal(geoStraight.forces.centripetal.mag, 0);
  assert.ok(Math.abs(geoStraight.forces.pgf.mag - geoStraight.forces.coriolis.mag) < 1e-9);
  const geoEq = computeWindForces({ pressureCenterType: 'L', latDeg: 0, altitudeMode: 'geostrophic', isobarCurvaturePct: 100 });
  assert.equal(geoEq.isCurvedStorm, false, 'Equator must never form curved storm');
  // Surface coupled Guldberg-Mohn + gradient-wind radial balance residual < 1e-9
  const surfL = computeWindForces({ pressureCenterType: 'L', pressureGradHpaPer100Km: 2.0, latDeg: 15, altitudeMode: 'surface', frictionCoeff: 0.35, radiusKm: 600 });
  const aRad = (surfL.crossIsobarDeg * Math.PI) / 180;
  const fL = Math.abs(surfL.coriolisF);
  const radialF = surfL.forces.pgf.mag - fL * surfL.windSpeedMs / Math.cos(aRad);
  assert.ok(Math.abs(radialF - surfL.forces.centripetal.mag) < 5e-5, `Surface coupled balance residual small (got ${Math.abs(radialF - surfL.forces.centripetal.mag)})`);
  assert.equal(computeWindForces({ pressureCenterType: 'L', latDeg: 0, altitudeMode: 'surface' }).crossIsobarDeg, 90);

  // Smooth monotonic shared scale across 0.5..4.0 hPa/100km (no shrinking, vanishing, or clipping)
  const scaledLens = [0.5, 1.5, 4.0].map((g) => {
    const f = computeWindForces({ pressureCenterType: 'L', pressureGradHpaPer100Km: g, latDeg: 15, altitudeMode: 'surface', frictionCoeff: 0.35, radiusKm: 600 });
    const peak = Math.max(f.forces.pgf.mag, f.forces.coriolis.mag, f.forces.friction.mag, 1e-6);
    const sc = (54 * 2.35) / (peak + 3.6e-3);
    return {
      pgf: f.forces.pgf.mag * sc,
      cor: f.forces.coriolis.mag * sc,
      fric: f.forces.friction.mag * sc,
      cent: f.forces.centripetal.mag * sc
    };
  });
  for (const key of ['pgf', 'cor', 'fric', 'cent']) {
    assert.ok(scaledLens[0][key] < scaledLens[1][key] && scaledLens[1][key] < scaledLens[2][key], `Expected strictly increasing ${key} length: ${JSON.stringify(scaledLens.map((s) => Number(s[key].toFixed(2))))}`);
  }
  assert.ok(scaledLens[0].pgf >= 4 && scaledLens[0].cor >= 4 && scaledLens[0].fric >= 4, `Expected >=4px arrows at 0.5 hPa/100km, got ${JSON.stringify(scaledLens[0])}`);
  assert.ok(scaledLens[2].pgf <= 54 * 1.18, `Expected PGF length <= ${(54 * 1.18).toFixed(2)}px at 4.0 hPa/100km, got ${scaledLens[2].pgf.toFixed(2)}`);
});

// --- Mode 3 & 4 Physics ---
test('Mode 3 & 4: 3-cell belts, ITCZ seasonal shift, Ekman regimes, and ENSO ONI regimes', () => {
  assert.equal(CELL_DEFINITIONS.length, 3);
  assert.ok(computeITCZLatitude(5, 23.5) > computeITCZLatitude(11, 23.5));
  assert.equal(computeGlobalWindAtLat(30, { rotating: true }).pressureType, 'H');
  assert.equal(computeGlobalWindAtLat(60, { rotating: true }).pressureType, 'L');
  assert.equal(computeGlobalWindAtLat(45, { rotating: false }).surfaceZonal, 0);
  assert.equal(computeLatitudinalProfile({ rotating: true, monthIndex: 5 }).points.length, 37);

  // v9 scientific fix: June NH NE Trades preserved above ITCZ, Jan SH NW Monsoon eastward, & smooth sampleAsiaMonsoonWind
  const juneNETrade = computeGlobalWindAtLat(21, { rotating: true, monthIndex: 5, axialTiltDeg: 23.5 });
  assert.ok(juneNETrade.surfaceZonal < -0.5, `June 21°N must show westward NE Trade Winds, got ${juneNETrade.surfaceZonal}`);
  const janSHMonsoon = computeGlobalWindAtLat(-5, { rotating: true, monthIndex: 0, axialTiltDeg: 23.5 });
  assert.ok(janSHMonsoon.surfaceZonal > 0, `Jan 5°S cross-equatorial NW Monsoon must curve eastward, got ${janSHMonsoon.surfaceZonal}`);
  const sepSW = sampleAsiaMonsoonWind(12, 96, 8);
  const julDry = sampleAsiaMonsoonWind(17, 101, 6);
  const sepUpper = sampleAsiaMonsoonWind(17, 101, 8);
  const janNE = sampleAsiaMonsoonWind(14, 102, 0);
  const marTrans = sampleAsiaMonsoonWind(12, 100, 2);
  assert.ok(sepSW.u > 0 && sepSW.v > 0, 'Sep SW monsoon over Andaman must blow northeastward');
  assert.ok(Math.hypot(julDry.u, julDry.v) < Math.hypot(sepUpper.u, sepUpper.v), 'Jul dry spell weakens flow over upper Thailand');
  assert.ok(janNE.u < 0 && janNE.v < 0, 'Jan NE monsoon over Thailand must blow southwestward');
  assert.ok(marTrans.v > 0.3 && Math.abs(marTrans.u) < 0.35, 'Mar transition breeze must blow gently northward from Gulf');

  // v10 scientific check: NH monsoon L centered at (25N, 84E) matching getAsiaMonsoonPressureCenters (zero eye jump!)
  const junCenters = getAsiaMonsoonPressureCenters(5, 1.0);
  assert.equal(junCenters.low.lat, 25);
  assert.equal(junCenters.low.lon, 84);
  assert.ok(computeAsiaMonsoonTroughLat(72, 5) > computeAsiaMonsoonTroughLat(118, 5), 'June monsoon trough must tilt NW -> SE');
  const monEye = sampleAsiaMonsoonWind(junCenters.low.lat, junCenters.low.lon, 5);
  assert.ok(Math.hypot(monEye.u, monEye.v) < 0.25, `No jet blowing straight through eye of L (got ${monEye.u}, ${monEye.v})`);
  const monEastOfL = sampleAsiaMonsoonWind(junCenters.low.lat, junCenters.low.lon + 6, 5);
  const monNorthOfL = sampleAsiaMonsoonWind(junCenters.low.lat + 5, junCenters.low.lon, 5);
  const monWestOfL = sampleAsiaMonsoonWind(junCenters.low.lat, junCenters.low.lon - 6, 5);
  assert.ok(monEastOfL.v > monWestOfL.v, `NH monsoon L must swirl CCW (east v=${monEastOfL.v} > west v=${monWestOfL.v})`);
  assert.ok(monNorthOfL.u < 0, `North of NH monsoon L must flow westward (CCW), got u=${monNorthOfL.u}`);

  // v10: continuous omegaScale cell boundaries & upper-tropospheric anti-trades / jets
  assert.equal(getCellBoundaries(0).rotating, false);
  assert.equal(getCellBoundaries(1.0).latHadley, 30);
  assert.ok(getCellBoundaries(2.0).latHadley < getCellBoundaries(1.0).latHadley);
  const uwHadley = computeUpperWindAtLat(18, { omegaScale: 1.0, monthIndex: 5 });
  assert.ok(uwHadley.u > 0 && uwHadley.v > 0, 'NH Hadley upper anti-trades must flow poleward + eastward');
  const uw299 = computeUpperWindAtLat(29.9, { omegaScale: 1.0, monthIndex: 5 });
  const uw300 = computeUpperWindAtLat(30.0, { omegaScale: 1.0, monthIndex: 5 });
  const uw599 = computeUpperWindAtLat(59.9, { omegaScale: 1.0, monthIndex: 5 });
  const uw600 = computeUpperWindAtLat(60.0, { omegaScale: 1.0, monthIndex: 5 });
  assert.ok(Math.abs(uw300.u - uw299.u) < 0.05 && Math.abs(uw600.u - uw599.u) < 0.05, 'Upper winds continuous across 30° and 60°');
  const uwNonRot = computeUpperWindAtLat(25, { omegaScale: 0, monthIndex: 5 });
  assert.equal(uwNonRot.u, 0);
  assert.ok(uwNonRot.v > 0);
  // 3B Apr & Oct TRANS regime match between pressure centers & mechanism summary
  assert.equal(getAsiaMonsoonPressureCenters(3).regime, 'TRANS');
  assert.equal(getAsiaMonsoonPressureCenters(9).regime, 'TRANS');
  assert.ok(computeDynamicMechanismSummary({ activeMode: 'mode3', mode3SubView: '3B', monthIndex: 3 }).titleTh.includes('เปลี่ยนฤดู'));
  assert.ok(computeDynamicMechanismSummary({ activeMode: 'mode3', mode3SubView: '3B', monthIndex: 9 }).titleTh.includes('เปลี่ยนฤดู'));

  // v9 post-audit fix: computeGlobalWindAtLat must be continuous across lat = 0° in June (no -0.82 -> +0.45 jump)
  const eqM = computeGlobalWindAtLat(-0.1, { rotating: true, monthIndex: 5, axialTiltDeg: 23.5 });
  const eq0 = computeGlobalWindAtLat(0, { rotating: true, monthIndex: 5, axialTiltDeg: 23.5 });
  const eqP = computeGlobalWindAtLat(0.1, { rotating: true, monthIndex: 5, axialTiltDeg: 23.5 });
  assert.ok(Math.abs(eq0.surfaceZonal - eqM.surfaceZonal) < 0.1, 'No discontinuity from -0.1° to 0°');
  assert.ok(Math.abs(eqP.surfaceZonal - eq0.surfaceZonal) < 0.1, 'No discontinuity from 0° to +0.1°');

  // v5 scientific fix: cross-equatorial trade winds at +3°N in June converge NORTH into ITCZ (+14.2°N)
  const crossEqJune = computeGlobalWindAtLat(3, { rotating: true, monthIndex: 5, axialTiltDeg: 23.5 });
  assert.ok(crossEqJune.surfaceMeridional > 0, 'Cross-equatorial wind at +3°N in June must flow northward into ITCZ');
  assert.ok(crossEqJune.surfaceZonal > 0, 'Cross-equatorial SE trades crossing into NH recurve SW');

  assert.ok(WORLD_CURRENTS.length >= 8);
  assert.ok(WORLD_CURRENTS.some((c) => c.id === 'antarctic-circumpolar'), 'Must include Antarctic Circumpolar Current');
  assert.ok(WORLD_CURRENTS.some((c) => c.id === 'oyashio'), 'Must include Oyashio cold current');
  const ekPeru = computeEkmanTransport({ windDirDeg: 0, latDeg: -15, coastSide: 'east', windSpeedMs: 12 });
  assert.equal(ekPeru.regime, 'upwelling');
  assert.equal(ekPeru.surfaceCurrentDirDeg, 315); // 45° left of North wind in SH!
  assert.equal(ekPeru.ekmanDirDeg, 270);           // 90° left of North wind in SH!
  assert.ok(ekPeru.intensity > computeEkmanTransport({ windDirDeg: 0, latDeg: -15, coastSide: 'east', windSpeedMs: 4 }).intensity);
  assert.equal(computeEkmanTransport({ windDirDeg: 180, latDeg: -15, coastSide: 'east' }).regime, 'downwelling');
  const ekEq = computeEkmanTransport({ windDirDeg: 45, latDeg: 0, coastSide: 'east', windSpeedMs: 10 });
  assert.equal(ekEq.surfaceCurrentDirDeg, 45);
  assert.equal(ekEq.ekmanDirDeg, 45);
  assert.equal(ekEq.intensity, 0);
  assert.equal(oniToTradeWindPct(tradeWindPctToOni(95)), 95);
  assert.ok(Math.abs(tradeWindPctToOni(oniToTradeWindPct(1.2)) - 1.2) <= 0.15);

  const laNina = computeENSOState(-1.8);
  const neutral = computeENSOState(0);
  const elNino = computeENSOState(2.0);
  assert.equal(laNina.phase, 'la-nina');
  assert.equal(neutral.phase, 'neutral');
  assert.equal(elNino.phase, 'el-nino');
  assert.ok(laNina.tradeWindStrength > elNino.tradeWindStrength);
  assert.ok(elNino.eastThermoclineM > laNina.eastThermoclineM);
  assert.ok(DISCOVERY_SCENARIOS.length >= 12);

  // Round 3 + v10 smooth zero-warp Walker Circulation L/H positions
  const wNeutral = computeWalkerGeometry(0);
  const w04 = computeWalkerGeometry(0.4);
  const w05 = computeWalkerGeometry(0.5);
  assert.ok(Math.abs(w05.lowFrac - w04.lowFrac) < 0.12, `No cliff warp from ONI 0.4 (${w04.lowFrac}) to 0.5 (${w05.lowFrac})`);
  const wLaNina = computeWalkerGeometry(-1.8);
  const wElNino15 = computeWalkerGeometry(1.5);
  const wElNino20 = computeWalkerGeometry(2.0);
  assert.ok(wNeutral.lowFrac < wNeutral.highFrac && wNeutral.lowFrac <= 0.25 && wNeutral.highFrac >= 0.78);
  assert.equal(wNeutral.isElNino, false);
  assert.equal(neutral.walker.lowFrac, wNeutral.lowFrac);
  assert.ok(wLaNina.lowFrac < wLaNina.highFrac);
  assert.equal(wLaNina.thaiVegetationState, 'lush');
  assert.ok(wElNino15.lowFrac > wElNino15.highFrac && wElNino15.lowFrac >= 0.54 && wElNino15.highFrac <= 0.22);
  assert.equal(wElNino15.isElNino, true);
  assert.equal(wElNino15.thaiVegetationState, 'dry');
  assert.ok(wElNino20.lowFrac > wElNino20.highFrac && wElNino20.lowFrac >= 0.54);
  assert.equal(wElNino20.thaiVegetationState, 'dry');

  // v5 scientific fix: moderate El Niño two-cell surface convergence & West Pacific cool SST anomaly dipole
  const wElNino12 = computeWalkerGeometry(1.2);
  assert.equal(wElNino12.isElNino, true);
  assert.equal(wElNino12.isTwoCellConvergence, true);
  assert.equal(wElNino12.westSurfaceFlowDir, 1);
  assert.equal(wElNino12.eastSurfaceFlowDir, -1);
  assert.ok(wElNino12.lowFrac >= 0.54 && wElNino12.highFrac <= 0.22);
  assert.ok(computeENSOState(1.8).profile[0].sstAnomalyC < 0, 'West Pacific SST anomaly should be negative during El Niño');
});

// --- Round 2 UX: Dynamic Summary, Contextual Controls, Play/Pause, Safe Padding ---
test('Round 2 UX: dynamic mechanism summary & contextual sub-view controls cover all modes', () => {
  const html = readText('index.html');
  assert.equal(html.includes('(1B)'), false, 'Remove (1B) suffix from slider label');
  assert.equal(html.includes('(1C)'), false, 'Remove (1C) suffix from slider label');
  assert.equal(html.includes('เลือกโหมดหรือการ์ดสำรวจทางซ้าย'), false, 'No static placeholder mechanism copy');

  const pairs = [
    ['mode1', 'mode1SubView', '1A'], ['mode1', 'mode1SubView', '1B'], ['mode1', 'mode1SubView', '1C'],
    ['mode2', 'mode2SubView', '2A'], ['mode2', 'mode2SubView', '2B'],
    ['mode3', 'mode3SubView', '3A'], ['mode3', 'mode3SubView', '3B'],
    ['mode4', 'mode4SubView', '4A'], ['mode4', 'mode4SubView', '4C'], ['mode4', 'mode4SubView', '4B']
  ];
  for (const [activeMode, key, sub] of pairs) {
    const st = { activeMode, [key]: sub, monthIndex: 6, oniIndex: 1.5, mode4AFocus: 'ekman' };
    assert.equal(getActiveParamSubview(st), sub);
    assert.ok(html.includes(`data-param-subview="${sub}"`), `Missing contextual sidebar panel ${sub}`);
    const s = computeDynamicMechanismSummary(st);
    assert.ok(s.titleTh.length > 4 && s.bodyTh.length > 10, `Empty dynamic summary for ${sub}`);
  }

  const css = readText('styles/main.css');
  assert.ok(css.includes('#acPlayBtn.is-playing .ac-icon-pause'), 'Must show Pause SVG via .is-playing');
  assert.ok(css.includes('#acPlayBtn.is-playing .ac-icon-play'), 'Must hide Play SVG via .is-playing');
  assert.ok(css.includes('.ac-subview-group[hidden]'));
  assert.ok(html.includes('id="acPlayIcon" class="ac-icon-play" width="16" height="16"'));
  assert.ok(html.includes('id="acPauseIcon" class="ac-icon-pause" width="16" height="16"'));
  assert.equal(/id="acPauseIcon"[^>]*\s(?<!aria-)hidden(?=[\s>=])/.test(html), false, '#acPauseIcon must not have static hidden attribute');
  const appSrc = readText('js/app.js');
  assert.ok(appSrc.includes("classList.toggle('is-playing', state.playing)"), 'Must toggle .is-playing class');
  assert.equal(appSrc.includes('pauseIcon.hidden ='), false, 'Do not assign .hidden on SVGElement');
  assert.ok(appSrc.includes('setPlaying(false)'), 'Must initialize Play icon state explicitly');
  assert.ok(appSrc.includes("document.querySelector('.ac-stage-top')"), 'Must measure .ac-stage-top dynamically');
  assert.ok(appSrc.includes('gg-embed-mode') && appSrc.includes('(isEmbed ? 72 : 132) + quickH'));
});

// --- Clean Halo Text & Mobile Defaults ---
test('Mobile default layer visibility & drawCleanLabel enforce Zero Pill-Badge Rule', () => {
  assert.equal(getDefaultLayerVisibility(360, 800).showSecondaryLabels, false);
  assert.equal(getDefaultLayerVisibility(1280, 800).showSecondaryLabels, true);

  for (const [isDark, halo] of [[true, '#060b19d9'], [false, '#f8fafcd9']]) {
    const ctx = makeMockCtx();
    drawCleanLabel(ctx, 'แสงอาทิตย์', 180, 200, { minX: 8, maxX: 352, minY: 8, maxY: 700, width: 360, height: 800 }, { isDark, tier: 'secondary', fontSize: 10 });
    assert.equal(ctx.log.roundRects, 0);
    assert.equal(ctx.log.fillRects, 0);
    assert.equal(ctx.log.strokeRects, 0);
    assert.equal(ctx.log.strokeTexts[0].style, halo);
    assert.equal(ctx.log.strokeTexts[0].lineJoin, 'round');
    assert.equal(ctx.log.strokeTexts[0].miterLimit, 2);
    assert.ok(getCleanLabelColors(isDark).highH && getCleanLabelColors(isDark).lowL);
  }
  assert.equal(getCleanLabelColors(false).secondary, 'rgba(51, 65, 85, 0.90)');

  const kept = labelCollisionGuard([
    { sx: 50, sy: 14, w: 60, h: 18, priority: 2, text: 'sec' },
    { sx: 50, sy: 14, w: 60, h: 18, priority: 1, text: 'pri' }
  ], { minX: 0, maxX: 100, minY: 0, maxY: 28, width: 100, height: 28 }, { dropSecondaryOnOverlap: true });
  assert.equal(kept.length, 1);
  assert.equal(kept[0].text, 'pri');
});

// --- Full Headless Renders for Modes 1–4 at BOTH Portrait 360x800 & Landscape 800x360 ---
test('Headless renders of 1A/1B/1C/2A/2B/3A/3B/4A(gyres+ekman)/4B at 360x800 & 800x360 emit ZERO roundRect pills & ZERO forbidden prefixes', () => {
  const viewports = [
    { name: '360x800', rect: { x: 0, y: 64, w: 360, h: 578 } },
    { name: '800x360', rect: { x: 0, y: 50, w: 800, h: 246 } }
  ];
  const baseState = {
    monthIndex: 5, axialTiltDeg: 23.5, probeLatDeg: 15, zoneOverlay: 'latitude',
    surfaceId: 'forest', solarAltDeg: 62, cloudCoverPct: 20, aerosolPct: 10,
    mountainHeightKm: 2.5, baseRhPct: 78, baseTempC: 30, windSpeedMs: 10, probeAltKm: 28,
    windSubMode: 'cities', tempLeftC: 22, tempRightC: 34, coastTimeOfDay: 'day', monsoonSeason: 'summer',
    pressureCenterType: 'L', altitudeMode: 'surface', latDeg: 15, pressureGradHpa: 4, frictionCoeff: 0.35,
    rotatingEarth: true, mode4AFocus: 'gyres', ekmanWindDirDeg: 0, ekmanLatDeg: -15, oniIndex: 0,
    layers: { showSecondaryLabels: false, showForceVectors: true, showCrossSection: true, showIsobars: true }
  };
  const cam = { yawDeg: 100, pitchDeg: 14, zoom: 1.0 };
  const badPrefixes = ['☉', '☋', 'Ω', '☾', '★'];

  for (const vp of viewports) {
    const cases = [
      ['1A', (c) => renderMode1Radiation(c, vp.rect, { ...baseState, mode1SubView: '1A' }, 0.5, { isDark: true })],
      ['1B', (c) => renderMode1Radiation(c, vp.rect, { ...baseState, mode1SubView: '1B' }, 0.5, { isDark: true })],
      ['1D', (c) => renderMode1Radiation(c, vp.rect, { ...baseState, mode1SubView: '1D' }, 0.5, { isDark: true })],
      ['1C', (c) => renderMode1Radiation(c, vp.rect, { ...baseState, mode1SubView: '1C' }, 0.5, { isDark: true })],
      ['2A-cities', (c) => renderMode2PressureWind(c, vp.rect, { ...baseState, mode2SubView: '2A', windSubMode: 'cities' }, 0.016, 0.5, { isDark: true })],
      ['2A-coast', (c) => renderMode2PressureWind(c, vp.rect, { ...baseState, mode2SubView: '2A', windSubMode: 'coast' }, 0.016, 0.5, { isDark: true })],
      ['2A-monsoon', (c) => renderMode2PressureWind(c, vp.rect, { ...baseState, mode2SubView: '2A', windSubMode: 'monsoon', monsoonSeason: 'summer' }, 0.016, 0.5, { isDark: true })],
      ['2B', (c) => renderMode2PressureWind(c, vp.rect, { ...baseState, mode2SubView: '2B' }, 0.016, 0.5, { isDark: true })],
      ['2B-geostrophic-single', (c) => renderMode2PressureWind(c, vp.rect, { ...baseState, mode2SubView: '2B', altitudeMode: 'geostrophic', windHemiView: 'nh', latDeg: 25 }, 0.016, 0.5, { isDark: true })],
      ['2B-geostrophic-dual', (c) => renderMode2PressureWind(c, vp.rect, { ...baseState, mode2SubView: '2B', altitudeMode: 'geostrophic', windHemiView: 'dual', latDeg: 20 }, 0.016, 0.5, { isDark: true })],
      ['2B-geostrophic-storm', (c) => renderMode2PressureWind(c, vp.rect, { ...baseState, mode2SubView: '2B', altitudeMode: 'geostrophic', isobarCurvaturePct: 100, windHemiView: 'nh', latDeg: 20 }, 0.016, 0.5, { isDark: true })],
      ['3A-3cell', (c) => renderMode3Circulation3D(c, vp.rect, { ...baseState, mode3SubView: '3A', rotatingEarth: true, omegaScale: 1.0, layers: { ...baseState.layers, showSurfaceWinds3D: true, showUpperWinds3D: true, showAtmShell3D: true } }, cam, 0.016, 0.5, { isDark: true })],
      ['3A-yaw205', (c) => renderMode3Circulation3D(c, vp.rect, { ...baseState, mode3SubView: '3A', rotatingEarth: true, omegaScale: 1.4 }, { yawDeg: 205, pitchDeg: 14, zoom: 1.0 }, 0.016, 0.5, { isDark: true })],
      ['3A-1cell', (c) => renderMode3Circulation3D(c, vp.rect, { ...baseState, mode3SubView: '3A', rotatingEarth: false, omegaScale: 0 }, cam, 0.016, 0.5, { isDark: true })],
      ['3B-Mar', (c) => renderMode3Circulation3D(c, vp.rect, { ...baseState, mode3SubView: '3B', monthIndex: 2 }, cam, 0.016, 0.5, { isDark: true })],
      ['3B-Jun', (c) => renderMode3Circulation3D(c, vp.rect, { ...baseState, mode3SubView: '3B', monthIndex: 5, monsoonStrength: 1.2 }, cam, 0.016, 0.5, { isDark: true })],
      ['3B-SW', (c) => renderMode3Circulation3D(c, vp.rect, { ...baseState, mode3SubView: '3B', monthIndex: 7 }, cam, 0.016, 0.5, { isDark: true })],
      ['3B-NE', (c) => renderMode3Circulation3D(c, vp.rect, { ...baseState, mode3SubView: '3B', monthIndex: 11 }, cam, 0.016, 0.5, { isDark: true })],
      ['4A-gyres', (c) => renderMode4OceanEnso(c, vp.rect, { ...baseState, mode4SubView: '4A', mode4AFocus: 'gyres' }, 0.016, 0.5, { isDark: true })],
      ['4A-gyres-map2d', (c) => renderMode4OceanEnso(c, vp.rect, { ...baseState, mode4SubView: '4A', mode4AProjection: 'map2d' }, 0.016, 0.5, { isDark: true })],
      ['4A-gyres-noOmega', (c) => renderMode4OceanEnso(c, vp.rect, { ...baseState, mode4SubView: '4A', mode4AFocus: 'gyres', gyreOmegaScale: 0 }, 0.016, 0.5, { isDark: true })],
      ['4A-ekman', (c) => renderMode4OceanEnso(c, vp.rect, { ...baseState, mode4SubView: '4A', mode4AFocus: 'ekman' }, 0.016, 0.5, { isDark: true })],
      ['4C-ekman', (c) => renderMode4OceanEnso(c, vp.rect, { ...baseState, mode4SubView: '4C', mode4AFocus: 'ekman' }, 0.016, 0.5, { isDark: true })],
      ['4A-ekman-neutral', (c) => renderMode4OceanEnso(c, vp.rect, { ...baseState, mode4SubView: '4C', ekmanLatDeg: 0 }, 0.016, 0.5, { isDark: true })],
      ['4B-lanina', (c) => renderMode4OceanEnso(c, vp.rect, { ...baseState, mode4SubView: '4B', oniIndex: -1.8 }, 0.016, 0.5, { isDark: true })],
      ['4B-elnino', (c) => renderMode4OceanEnso(c, vp.rect, { ...baseState, mode4SubView: '4B', oniIndex: 2.0 }, 0.016, 0.5, { isDark: true })]
    ];
    for (const [label, fn] of cases) {
      const ctx = makeMockCtx();
      fn(ctx);
      if (label === '1A') {
        assert.equal(ctx.log.roundRects, 2, `${vp.name} ${label} must emit exactly 2 roundRect calls (inset container + expand glyph)`);
      } else {
        assert.equal(ctx.log.roundRects, 0, `${vp.name} ${label} must have 0 roundRect calls`);
      }
      assert.equal(ctx.log.nanCoords, 0, `${vp.name} ${label} must have 0 NaN moveTo/lineTo coords`);
      assert.ok(ctx.log.fillTexts.length > 0, `${vp.name} ${label} should draw labels`);
      if (label === '2B-geostrophic-dual') {
        assert.ok(ctx.log.fillTexts.some((t) => t.includes('ซีกโลกเหนือ')), `${vp.name} dual view must render NH label`);
        assert.ok(ctx.log.fillTexts.some((t) => t.includes('ซีกโลกใต้')), `${vp.name} dual view must render SH label`);
      }
      if (label === '4A-ekman-neutral') {
        assert.ok(
          ctx.log.fillTexts.some((t) => t.includes('เส้นศูนย์สูตร 0° (ไม่เกิดน้ำผุด–น้ำจม)')),
          `${vp.name} 4A-ekman-neutral must display equator neutral title`
        );
      }
      for (const txt of ctx.log.fillTexts) {
        assert.equal(txt.includes('undefined'), false, `Unexpected "undefined" in "${txt}" (${vp.name} ${label})`);
        assert.equal(/\bNaN\b/.test(txt), false, `Unexpected "NaN" in "${txt}" (${vp.name} ${label})`);
        for (const bad of badPrefixes) {
          assert.equal(txt.includes(bad), false, `Forbidden prefix "${bad}" in "${txt}" (${vp.name} ${label})`);
        }
      }
    }
  }
});

test('v19: Valley/Mountain breeze day/night, THC density/meltwater slowdown, 0 land hits & 4D smoke render', () => {
  const vDay = computeThermalCirculation({ subMode: 'valley', valleyHour: 13 });
  assert.equal(vDay.valleyTimeOfDay, 'day');
  assert.equal(vDay.surfaceFlowDir, 1);
  assert.ok(vDay.ridgeCloudOpacity > 0.3 && vDay.fogIntensity === 0);

  const vNight = computeThermalCirculation({ subMode: 'valley', valleyHour: 4 });
  assert.equal(vNight.valleyTimeOfDay, 'night');
  assert.equal(vNight.surfaceFlowDir, -1);
  assert.ok(vNight.fogIntensity > 0.4 && vNight.ridgeCloudOpacity === 0);

  // Density increases with lower T and higher S
  const rhoWarmFresh = computeSeawaterDensityKgM3(22, 33.5);
  const rhoColdSalt = computeSeawaterDensityKgM3(2.0, 35.4);
  assert.ok(rhoColdSalt > rhoWarmFresh);

  // Greenland meltwater weakens AMOC/THC
  const thcNormal = computeThermohalineState({ northAtlTempC: 3.0, northAtlSalinityPsu: 35.2, greenlandMeltSv: 0 });
  const thcMelt = computeThermohalineState({ northAtlTempC: 3.0, northAtlSalinityPsu: 35.2, greenlandMeltSv: 0.35 });
  assert.ok(thcNormal.amocTransportSv > thcMelt.amocTransportSv + 4);
  assert.ok(thcMelt.effectiveSalinityPsu < thcNormal.effectiveSalinityPsu);
  assert.ok(thcMelt.europeTempAnomC < thcNormal.europeTempAnomC);

  // Check zero land hits on all 4 THC_BELT_PATHS 3D CatmullRom curves
  const shareDir = fs.existsSync(path.join(ROOT_DIR, 'share', 'geo', 'world-110m.topo.json'))
    ? path.join(ROOT_DIR, 'share')
    : path.resolve(ROOT_DIR, '..', '..', 'share');
  const worldTopo = JSON.parse(fs.readFileSync(path.join(shareDir, 'geo', 'world-110m.topo.json'), 'utf8'));
  const worldLand = topojson.feature(worldTopo, worldTopo.objects.land);
  const wrapLon = (l) => { while (l > 180) l -= 360; while (l < -180) l += 360; return l; };
  const sDLon = (a, b) => { let d = b - a; if (d > 180) d -= 360; if (d < -180) d += 360; return d; };
  for (const [k, pts] of Object.entries(THC_BELT_PATHS)) {
    assert.ok(pts.length >= 4, `THC path ${k} must have >= 4 points`);
    for (let i = 0; i < pts.length; i += 1) {
      assert.equal(d3Geo.geoContains(worldLand, pts[i]), false, `THC ${k}[${i}] hits land: ${pts[i]}`);
      if (i < pts.length - 1) {
        const dl = sDLon(pts[i][0], pts[i + 1][0]);
        const dla = pts[i + 1][1] - pts[i][1];
        for (let s = 1; s < 6; s += 1) {
          const mp = [wrapLon(pts[i][0] + dl * (s / 6)), pts[i][1] + dla * (s / 6)];
          assert.equal(d3Geo.geoContains(worldLand, mp), false, `THC ${k} seg ${i} hits land at ${mp}`);
        }
      }
    }
  }

  // Headless smoke renders for 2A-valley & 4D Thermohaline
  const rect = { x: 0, y: 64, w: 960, h: 520 };
  const mc1 = makeMockCtx();
  renderMode2PressureWind(mc1, rect, { mode2SubView: '2A', windSubMode: 'valley', valleyHour: 4, valleyTimeOfDay: 'night', layers: { showSecondaryLabels: true } }, 0.016, 0.5, { isDark: true });
  assert.equal(mc1.log.roundRects, 0);
  assert.equal(mc1.log.nanCoords, 0);

  const mc2 = makeMockCtx();
  renderMode4OceanEnso(mc2, rect, { mode4SubView: '4D', thcTempC: 3.0, thcSalinityPsu: 35.2, greenlandMeltSv: 0.15, layers: { showSecondaryLabels: true } }, 0.016, 0.5, { isDark: true }, {});
  assert.equal(mc2.log.roundRects, 0);
  assert.equal(mc2.log.nanCoords, 0);

  // 3D Orographic Diorama degrades gracefully in Node (no DOM/WebGL)
  assert.equal(renderOrographicDiorama3D(makeMockCtx(), rect, { baseTempC: 30, baseRhPct: 78, mountainHeightKm: 2.5, windSpeedMs: 10, lclKm: 0.7, summitTempC: 13.8, hasCloud: true, hasRainShadow: true, rainRateMmHr: 12 }, {}, 0.5, { isDark: true }).rendered, false);

  // Zero Primitive Toys check on stability-diorama-engine.js
  const stabRaw = fs.readFileSync(path.join(shareDir, 'realworld', 'stability-diorama-engine.js'), 'utf8');
  const stabSrc = stabRaw.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.equal(stabSrc.includes('ConeGeometry'), false);
  assert.equal(stabSrc.includes('createTree3D'), false);
  assert.equal(stabSrc.includes('SphereGeometry'), false);
});

// --- Zero-Idle-GPU, Cache v19, Clean Labels, Variable Lab, Missions, 3D Shell & Zero-Emoji Hygiene ---
test('Zero-Idle-GPU, v19 cache-busting, clean labels, variable lab, 3D shell, and Zero-Emoji hygiene', () => {
  const html = readText('index.html');
  assert.ok(html.includes('data-sim-category="meteorology"'));
  assert.ok(html.includes('hidden data-disable-night-vision="true"'));
  assert.ok(/\/share\/aurora-shell\.css\?v=13/.test(html));
  assert.ok(/\/share\/aurora-sidebar\.js\?v=13/.test(html));
  assert.ok(html.includes('./styles/main.css?v=64'));
  assert.ok(html.includes('./js/app.js?v=64'));
  assert.ok(html.includes('class="gg-skip-link"'));
  assert.ok(html.includes('class="gg-sr-only"'));
  assert.ok(html.includes('aria-labelledby="guideDialogTitle"') && html.includes('id="guideDialogTitle"'));
  assert.ok(/id="acCanvas"[^>]*role="img"[^>]*tabindex="0"/.test(html), '#acCanvas must have role="img" and tabindex="0"');
  assert.ok(/id="acMechBody"[^>]*aria-live="polite"/.test(html), '#acMechBody must have aria-live="polite"');
  assert.ok(/id="acDockStatus"[^>]*aria-live="polite"/.test(html), '#acDockStatus must have aria-live="polite"');
  for (const cid of [
    'acChartInsolation',
    'acChartClimoA',
    'acChartClimoB',
    'acChartAtmosphere',
    'acChartWind',
    'acChartCirculation',
    'acChartENSO'
  ]) {
    const tagMatch = html.match(new RegExp(`<canvas[^>]*id="${cid}"[^>]*>`));
    assert.ok(tagMatch, `Missing chart canvas #${cid}`);
    assert.ok(/role="img"/.test(tagMatch[0]), `#${cid} must have role="img"`);
    assert.ok(/aria-label="[^"]{4,}"/.test(tagMatch[0]), `#${cid} must have descriptive Thai aria-label`);
  }
  assert.equal(/<section id="panelCharts"[\s\S]*?<h1\b/.test(html), false, '#panelCharts must not contain an <h1>');
  assert.ok(html.includes('data-param-subview="1D"'));
  assert.ok(html.includes('data-param-subview="4C"'));
  assert.ok(html.includes('data-wind3d-preset="lower"'));
  assert.ok(html.includes('data-wind3d-preset="upper"'));
  assert.ok(html.includes('data-wind3d-preset="both"'));
  assert.equal(html.includes('id="chkSurfWinds3DParam"'), false, 'v30 removes duplicate 3A wind checkbox');
  assert.equal(html.includes('id="chkUpperWinds3DParam"'), false, 'v30 removes duplicate 3A wind checkbox');
  assert.equal(html.includes('id="chkRotatingEarth"'), false, 'v30 removes duplicate 3A rotating checkbox');
  assert.ok(html.includes('id="chkShowAllParams"'), 'v30 adds Show All Params switch');
  assert.ok(html.includes('id="acGeoLockNote"'), 'v30 adds PGF=CF lock explanation note');
  assert.ok(html.includes('id="acTermPopover"'), 'v30 adds offline glossary popover');
  assert.ok(html.includes('data-m4a-proj="globe3d"'));
  assert.ok(html.includes('data-m4a-proj="map2d"'));
  assert.ok(html.includes('data-ekman-cam="top"'));
  assert.ok(html.includes('data-enso-cam="side"'));
  assert.ok(html.includes('id="acMissionHud"'));
  assert.ok(html.includes('id="sbChkStormClouds"'));
  assert.ok(html.includes('id="sbChkGlobeClouds3D"'));
  assert.ok(html.includes('id="chkSpinGlobe3D"'));
  assert.ok(html.includes('id="slOmegaScale"'));
  assert.ok(html.includes('id="slIsobarCurve"'));
  assert.ok(html.includes('id="slTradeWind"'));
  assert.ok(html.includes('id="slCoastHour"'));
  assert.ok(html.includes('id="slOzonePct"'));
  assert.ok(html.includes('id="slGyreWind"'));
  assert.ok(html.includes('id="acMechReopenBtn"'));
  assert.ok(html.includes('id="acQuickBar"'));
  assert.ok(html.includes('id="acQuickToggleBtn"'));
  assert.ok(html.includes('data-alt-mode="geostrophic"'));
  assert.ok(html.includes('data-hemi-view="dual"'));
  assert.ok(html.includes('gg-tab-label-mobile'));

  const css = readText('styles/main.css');
  assert.ok(/#acCanvas\s*\{[^}]*touch-action:\s*none\s*;/.test(css), '#acCanvas must set touch-action: none;');
  assert.ok(css.includes('body.gg-sidebar-open main.gg-workspace-main'), 'Charts tab must also shift right of open desktop sidebar');
  assert.ok(css.includes('grid-column: 1 / -1;'), '7th chart should span full width on desktop');

  const mode1 = readText('js/render/mode1-radiation.js');
  const mode2 = readText('js/render/mode2-pressure-wind.js');
  const mode3 = readText('js/render/mode3-circulation3d.js');
  const mode4 = readText('js/render/mode4-ocean-enso.js');
  assert.ok(mode1.includes('GLOBE_CONTINENTS') && mode1.includes('projectTiltedEarth'), '1A must use 3D tilted sphere projection');
  assert.ok(mode2.includes('const upFrom = goRight ? rightX - 26 : leftX + 26;'));
  assert.ok(mode2.includes('const upTo = goRight ? leftX + 26 : rightX - 26;'));
  assert.ok(mode2.includes("info.subMode === 'monsoon'"), '2A must have dedicated monsoon continent/ocean scene');
  assert.ok(mode2.includes('convBuf') && mode2.includes('drawAirColumn3D'), '2A must animate convection loop and draw 3D air columns');
  assert.ok(mode2.includes('windBufSH') && mode2.includes('PGF = CF'), '2B must have separate SH wind buffer and PGF=CF mode');
  assert.ok(mode3.includes('export const GLOBE_CONTINENTS'), 'mode3 must export GLOBE_CONTINENTS for 1A reuse');
  assert.ok(mode3.includes('drawThermalBelts3D'), '3A must draw 3D thermal latitude belts');
  assert.equal(mode1.includes('0.3819660'), false, '1B rainBuf must not use correlated 0.618 + 0.382 constants');
  assert.equal(mode4.includes('0.3819660'), false, '4B ensoRainBuf must not use correlated 0.618 + 0.382 constants');
  assert.ok(mode2.includes('Math.sqrt((i * 0.7548776662) % 1)'), '2B windBuf must distribute area-uniformly');
  assert.ok(mode3.includes('Sumatra') && mode3.includes('Borneo') && mode3.includes('Sri Lanka'), '3B must include SE Asian islands');
  assert.ok(mode4.includes('Seamless Eurasia'), '4A must merge Eurasia without Ural seam');
  assert.ok(mode4.includes('Antarctic Circumpolar') && mode4.includes('Oyashio'), '4A must draw Antarctic Circumpolar and Oyashio currents');
  assert.ok(mode4.includes('iso = (u, v, w)'), '4A Ekman and 4B ENSO must use 3D isometric projection');

  const manifest = JSON.parse(readText('manifest.webmanifest'));
  assert.equal(manifest.scope, './');
  assert.ok(typeof manifest.description === 'string' && manifest.description.length > 20);

  const sw = readText('sw.js');
  assert.ok(sw.includes("CACHE_NAME = 'atmospheric-circulation-v64'"));
  assert.ok(sw.includes('matchCurrentCache(') && sw.includes('isCacheable('));
  assert.equal(sw.includes('caches.match('), false, 'sw.js must not call global caches.match()');
  assert.ok(sw.includes('event.waitUntil(') && sw.includes('self.clients.claim()'));
  assert.ok(sw.includes('./js/core/missions.js'));
  assert.ok(sw.includes('./js/render/mode3-circulation3d.js'));
  assert.ok(sw.includes('./js/render/mode4-ocean-enso.js'));
  for (const rwAsset of [
    'share/vendor/three.module.min.js',
    'share/vendor/three.core.min.js',
    'share/vendor/d3-geo.min.js',
    'share/vendor/topojson-client.min.js',
    'share/geo/world-110m.topo.json',
    'share/geo/asia-thailand-50m.topo.json',
    'share/realworld/cartography-engine.js',
    'share/realworld/globe-engine.js',
    'share/realworld/flow-streamlines.js',
    'share/realworld/cross-section-lighting.js',
    'share/realworld/ocean-diorama-engine.js',
    'share/realworld/stability-diorama-engine.js'
  ]) {
    assert.ok(sw.includes(rwAsset), `sw.js must precache ${rwAsset}`);
  }
  assert.ok(sw.includes("cache: 'no-cache'"));

  // Confirm zero stale ?v=2..16 references remain anywhere in js/ (shared /share/ imports use ?v=10)
  const staleRefs = [];
  const scanStale = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) scanStale(full);
      else if (e.name.endsWith('.js')) {
        const txt = fs.readFileSync(full, 'utf8');
        for (const m of txt.matchAll(/from\s+['"]([^'"]+\.js\?v=(\d+))['"]/g)) {
          if (m[1].includes('/share/')) {
            if (m[2] !== '13') staleRefs.push(`${path.relative(ROOT_DIR, full)}:${m[1]}`);
          } else if (m[2] !== '64') {
            staleRefs.push(`${path.relative(ROOT_DIR, full)}:${m[1]}`);
          }
        }
      }
    }
  };
  scanStale(path.join(ROOT_DIR, 'js'));
  assert.deepEqual(staleRefs, [], `Found stale imports: ${JSON.stringify(staleRefs)}`);

  // Confirm zero banned Thai calques / misspellings in UI & JS
  const banned = ['ชั้นข้อมูล', 'แคนวาส', 'เอ๊กแมน', 'เฮทเทอร์โรสเฟียร์'];
  const badHits = [];
  const scanCopy = (full) => {
    const txt = fs.readFileSync(full, 'utf8');
    for (const b of banned) {
      if (txt.includes(b)) badHits.push({ file: path.relative(ROOT_DIR, full), term: b });
    }
  };
  scanCopy(path.join(ROOT_DIR, 'index.html'));
  const walkJs = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walkJs(full);
      else if (e.name.endsWith('.js')) scanCopy(full);
    }
  };
  walkJs(path.join(ROOT_DIR, 'js'));
  assert.deepEqual(badHits, [], `Found banned Thai terms: ${JSON.stringify(badHits)}`);

  for (const rel of ['js/render/mode2-pressure-wind.js', 'js/render/mode3-circulation3d.js', 'js/render/mode4-ocean-enso.js']) {
    assert.ok(readText(rel).includes('new Float32Array('), `${rel} must pre-allocate Float32Array`);
  }

  const appSrc = readText('js/app.js');
  assert.ok(appSrc.includes('closeDisplayPopover'));
  assert.ok(appSrc.includes("'Escape'"));
  assert.ok(appSrc.includes('syncOniPresetActive'));
  assert.ok(appSrc.includes('camera3d.yawDeg = ((camera3d.yawDeg - dt * 3.5)'), '3A must rotate Earth gently West->East when playing');
  assert.ok(appSrc.includes('spinGlobe3D'), '3A must support spinGlobe3D auto-spin toggle');
  assert.ok(appSrc.includes('camera3d.earth1AYawDeg = ((camera3d.earth1AYawDeg - dt * 12)'), '1A must rotate Earth calmly West->East when playing');
  assert.equal(/label:\s*'(?:1A|1B|1C|2A|2B|3A|3B|4A|4B)\s+/.test(appSrc), false, 'SUB_VIEWS visible labels must not have 1A..4B prefixes');
  assert.ok(appSrc.includes('renderQuickBar'), 'Mobile live quick-control bar must be implemented');
  assert.ok(appSrc.includes("if (['mode1', 'mode2', 'mode3', 'mode4'].includes(sc.mode)) setPlaying(true);"));
  assert.ok(appSrc.includes('if (isCharts && state.splitActive)'));
  assert.ok(/acResetBtn[\s\S]{0,200}setSplitActive\(false\)/.test(appSrc), '#acResetBtn must call setSplitActive(false)');
  assert.ok(appSrc.includes('cancelAnimationFrame'));
  assert.ok(appSrc.includes('visibilitychange'));
  assert.ok(appSrc.includes('ResizeObserver'));
  assert.ok(appSrc.includes('transitionend'));
  assert.ok(appSrc.includes('Math.min(2, window.devicePixelRatio || 1)'));
  assert.ok(appSrc.includes("e.clientX <= 24"));

  const emojiRe = /\p{Extended_Pictographic}/gu;
  const exts = new Set(['.html', '.css', '.js', '.mjs', '.svg', '.webmanifest']);
  const hits = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory() && (e.name === '.git' || e.name === '.github' || e.name === 'share')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (exts.has(path.extname(e.name).toLowerCase())) {
        const m = fs.readFileSync(full, 'utf8').match(emojiRe);
        if (m) hits.push({ file: path.relative(ROOT_DIR, full), matches: m });
      }
    }
  };
  walk(ROOT_DIR);
  assert.deepEqual(hits, [], `Found pictographic emojis: ${JSON.stringify(hits)}`);
});

// --- v11 Interactive Missions Integrity & 1D Summary ---
test('v11: 8 interactive missions fail on startPatch, pass 100% on solvePatch, and 1D summary works', () => {
  assert.equal(LAB_MISSIONS.length, 8);
  const emojiRe = /\p{Extended_Pictographic}/gu;
  for (const m of LAB_MISSIONS) {
    assert.equal(emojiRe.test(`${m.titleTh}${m.goalTh}${m.hintTh}`), false, `Mission ${m.id} must have zero emojis`);
    assert.equal(/[\\$]/.test(`${m.titleTh}${m.goalTh}${m.hintTh}`), false, `Mission ${m.id} must have zero raw LaTeX/dollar`);
    const baseLayers = { showSecondaryLabels: true, showForceVectors: true, showCrossSection: true, showIsobars: true, showStormClouds: true, showSurfaceWinds3D: true, showUpperWinds3D: true, showAtmShell3D: true, showGlobeClouds3D: true };
    const startState = { ...m.startPatch, layers: { ...baseLayers, ...(m.startPatch.layers || {}) } };
    const solveState = { ...m.solvePatch, layers: { ...baseLayers, ...(m.solvePatch.layers || {}) } };
    const resStart = evaluateMission(m.id, startState);
    const resSolve = evaluateMission(m.id, solveState);
    assert.equal(resStart.isComplete, false, `Mission ${m.id} must NOT be pre-solved on startPatch`);
    assert.equal(resSolve.isComplete, true, `Mission ${m.id} must pass 100% on solvePatch (got ${JSON.stringify(resSolve.criteria)})`);
    assert.equal(resSolve.passedCount, resSolve.totalCount);
  }
  const s1D = computeDynamicMechanismSummary({ activeMode: 'mode1', mode1SubView: '1D', mountainHeightKm: 3.5, baseRhPct: 82, baseTempC: 24 });
  assert.ok(s1D.titleTh.includes('ภูเขากั้นลม') && s1D.bodyTh.includes('LCL'));
});

// --- v13 Expandable Mode 1A Solar Beam-Spreading Inset ---
test('v13: Mode 1A expandable beam-spreading inset (compact pill/card + 50:50 expanded split & Polar Night)', () => {
  const desktopRect = { x: 0, y: 64, w: 1280, h: 600 };
  const portraitRect = { x: 0, y: 64, w: 360, h: 578 };
  const landscapeRect = { x: 0, y: 50, w: 800, h: 246 };

  assert.equal(computeBeamInsetLayout(portraitRect).mode, 'pill');
  assert.equal(computeBeamInsetLayout(landscapeRect).mode, 'pill');
  assert.equal(computeBeamInsetLayout(desktopRect).mode, 'card');

  const dExp = computeBeamExpandedLayout(desktopRect);
  const pExp = computeBeamExpandedLayout(portraitRect);
  const lExp = computeBeamExpandedLayout(landscapeRect);
  assert.equal(dExp.isLandscapeSplit, true);
  assert.equal(dExp.layout, 'vertical');
  assert.equal(pExp.isLandscapeSplit, false);
  assert.equal(pExp.layout, 'vertical');
  assert.equal(lExp.isLandscapeSplit, true);
  assert.equal(lExp.layout, 'two-column');

  for (const [name, lay] of [['desktop', dExp], ['portrait', pExp], ['landscape', lExp]]) {
    assert.ok(lay.bottomPad >= 14, `${name} bottomPad must be >= 14`);
    const e = lay.earthRect;
    const x = lay.expandedRect;
    const noOverlap = e.x + e.w <= x.x || x.x + x.w <= e.x || e.y + e.h <= x.y || x.y + x.h <= e.y;
    assert.equal(noOverlap, true, `${name} earthRect must not overlap expandedRect`);
    for (const ly of lay.lineYs) {
      assert.ok(ly <= x.y + x.h - 14, `${name} telemetry lineY (${ly}) must keep >= 14px bottom margin inside expandedRect`);
      assert.ok(ly >= x.y + lay.headerH, `${name} telemetry lineY (${ly}) must stay below header`);
    }
  }

  const cases = [
    ['desktop-normal', desktopRect, { monthIndex: 5, axialTiltDeg: 23.5, probeLatDeg: 15 }],
    ['desktop-near-zenith', desktopRect, { monthIndex: 5, axialTiltDeg: 23.5, probeLatDeg: 23 }],
    ['desktop-polar', desktopRect, { monthIndex: 5, axialTiltDeg: 23.5, probeLatDeg: -75 }],
    ['portrait-normal', portraitRect, { monthIndex: 5, axialTiltDeg: 23.5, probeLatDeg: 45 }],
    ['portrait-polar', portraitRect, { monthIndex: 5, axialTiltDeg: 23.5, probeLatDeg: -75 }],
    ['landscape-normal', landscapeRect, { monthIndex: 5, axialTiltDeg: 23.5, probeLatDeg: 65 }],
    ['landscape-polar', landscapeRect, { monthIndex: 5, axialTiltDeg: 23.5, probeLatDeg: -75 }]
  ];

  for (const [name, r, patch] of cases) {
    const ctx = makeMockCtx();
    renderMode1Radiation(ctx, r, {
      mode1SubView: '1A',
      zoneOverlay: 'latitude',
      beamInsetExpanded: true,
      layers: { showSecondaryLabels: true },
      ...patch
    }, 0.4, { isDark: true });
    assert.equal(ctx.log.roundRects, 2, `${name} expanded 1A must emit exactly 2 roundRect calls (panel + collapse btn)`);
    assert.equal(ctx.log.nanCoords, 0, `${name} expanded 1A must have 0 NaN coords`);
    const hb = getLastBeamInsetHitBoxes();
    assert.equal(hb.expanded, true, `${name} hitbox must report expanded: true`);
    assert.ok(hb.card && hb.card.w > 0 && hb.card.h > 0, `${name} hitbox card must be non-empty`);
    assert.ok(hb.toggleBtn && hb.toggleBtn.w > 0 && hb.toggleBtn.h > 0, `${name} hitbox toggleBtn must be non-empty`);
    assert.ok(ctx.log.fillTexts.includes('ย่อ'), `${name} must render clean "ย่อ" button label`);
    for (const txt of ctx.log.fillTexts) {
      assert.equal(txt.includes('undefined'), false, `Unexpected "undefined" in "${txt}" (${name})`);
      assert.equal(/\bNaN\b/.test(txt), false, `Unexpected "NaN" in "${txt}" (${name})`);
      assert.equal(txt.includes('(M)'), false, `Hotkey suffix "(M)" must not appear in "${txt}" (${name})`);
    }
    if (name.includes('polar')) {
      assert.ok(ctx.log.fillTexts.some((t) => t.includes('กลางคืนขั้วโลก')), `${name} must display polar night status`);
    }
  }

  // Rendering compact 1A returns expanded: false with valid card & toggleBtn
  const cCtx = makeMockCtx();
  renderMode1Radiation(cCtx, desktopRect, {
    mode1SubView: '1A',
    monthIndex: 5,
    axialTiltDeg: 23.5,
    probeLatDeg: 15,
    beamInsetExpanded: false,
    layers: { showSecondaryLabels: true }
  }, 0.4, { isDark: false });
  const cHb = getLastBeamInsetHitBoxes();
  assert.equal(cHb.expanded, false);
  assert.equal(cHb.mode, 'card');
  assert.ok(cHb.card && cHb.toggleBtn);

  // Switching to 1B clears hitboxes immediately
  renderMode1Radiation(makeMockCtx(), desktopRect, { mode1SubView: '1B', surfaceId: 'forest', solarAltDeg: 62 }, 0.4, { isDark: true });
  const cleared = getLastBeamInsetHitBoxes();
  assert.equal(cleared.card, null);
  assert.equal(cleared.toggleBtn, null);
});

// --- v17 Aurora Real-World Engine v3 (Natural Earth TopoJSON, StreamlineField2D, Fallback & 3D Blocks) ---
test('v17 Real-World Engine: TopoJSON decode, StreamlineField2D Float32Array RK2, WebGL fallback, and 3D cutaway blocks', () => {
  const shareDir = fs.existsSync(path.join(ROOT_DIR, 'share', 'geo'))
    ? path.join(ROOT_DIR, 'share')
    : path.resolve(ROOT_DIR, '..', '..', 'share');

  const worldTopo = JSON.parse(fs.readFileSync(path.join(shareDir, 'geo', 'world-110m.topo.json'), 'utf8'));
  const asiaTopo = JSON.parse(fs.readFileSync(path.join(shareDir, 'geo', 'asia-thailand-50m.topo.json'), 'utf8'));
  const emojiRe = /\p{Extended_Pictographic}/gu;
  assert.equal(emojiRe.test(JSON.stringify(worldTopo)), false, 'world-110m.topo.json must have 0 emojis');
  assert.equal(emojiRe.test(JSON.stringify(asiaTopo)), false, 'asia-thailand-50m.topo.json must have 0 emojis');

  const worldFc = topojson.feature(worldTopo, worldTopo.objects.countries);
  const asiaFc = topojson.feature(asiaTopo, asiaTopo.objects.countries);
  assert.ok(worldFc.features.length >= 170, `Expected >=170 world countries, got ${worldFc.features.length}`);
  const th = asiaFc.features.find((f) => String(f.id) === '764');
  assert.ok(th, 'Thailand (ISO 764) must exist in asia-thailand-50m.topo.json');
  const [[w, s], [e, n]] = geoBounds(th);
  assert.ok(w > 96 && e < 107 && s > 4 && n < 22, `Unexpected Thailand bounds: ${JSON.stringify([[w, s], [e, n]])}`);

  // Regression guard: asiaMercator fitExtent uses clockwise spherical box so Thailand sits near center at full zoom
  const asiaProj = createGeoProjection('asiaMercator', { x: 0, y: 0, w: 600, h: 450 }, { bounds: [66, -10, 126, 40] });
  const bkk = asiaProj.project(100.5, 13.75);
  const nw = asiaProj.project(66, 40);
  const se = asiaProj.project(126, -10);
  assert.ok(bkk.valid && bkk.x > 250 && bkk.x < 400 && bkk.y > 180 && bkk.y < 320, `Thailand should project centered, got ${JSON.stringify(bkk)}`);
  assert.ok((se.x - nw.x) > 400, `asiaMercator should fill viewport width, got span ${(se.x - nw.x).toFixed(1)}px`);

  // StreamlineField2D: Float32Array allocation, RK2 advection without NaN, zero roundRect
  const field = new StreamlineField2D(240, 5);
  assert.ok(field.state instanceof Float32Array && field.trailX instanceof Float32Array && field.trailY instanceof Float32Array, 'StreamlineField2D must allocate Float32Array pools');
  const rect = { x: 0, y: 0, w: 600, h: 360 };
  const sCtx = makeMockCtx();
  const sampleFn = (u) => ({ vx: 0.14, vy: Math.sin(u * Math.PI * 2) * 0.06, speed: 0.6 });
  field.render(sCtx, rect, sampleFn, 0.016, { arrowStride: 24 });
  assert.equal(sCtx.log.roundRects, 0);
  assert.equal(sCtx.log.nanCoords, 0);

  // WebGL globe engine degrades gracefully in Node (no DOM/WebGL)
  const gCtx = makeMockCtx();
  const res = renderRealWorldGlobe(gCtx, { cx: 200, cy: 200, radius: 120, yawDeg: 20, pitchDeg: 10 });
  assert.equal(res.rendered, false);
  disposeGlobeEngine();

  // 3D lit cutaway blocks render cleanly with zero NaN and zero roundRect
  const ekCtx = makeMockCtx();
  drawCoastalUpwellingBlock3D(ekCtx, { x: 0, y: 64, w: 640, h: 420 },
    computeEkmanTransport({ windDirDeg: 0, latDeg: -15, coastSide: 'east', windSpeedMs: 12 }),
    0.5, { isDark: true, palette: getCleanLabelColors(true) }
  );
  assert.equal(ekCtx.log.roundRects, 0);
  assert.equal(ekCtx.log.nanCoords, 0);

  const enCtx = makeMockCtx();
  const ensoState = computeENSOState(1.5);
  drawPacificEnsoBlock3D(enCtx, { x: 0, y: 64, w: 640, h: 420 },
    ensoState, computeWalkerGeometry(1.5), 0.5, 0.016, { isDark: false, palette: getCleanLabelColors(false) }
  );
  assert.equal(enCtx.log.roundRects, 0);
  assert.equal(enCtx.log.nanCoords, 0);

  // 3D Ocean Diorama Engine degrades gracefully in Node (no DOM/WebGL)
  assert.equal(renderEkmanDiorama3D(makeMockCtx(), { x: 0, y: 0, w: 640, h: 400 }, computeEkmanTransport({ windDirDeg: 0, latDeg: -15, coastSide: 'east', windSpeedMs: 12 }), {}, 0.5).rendered, false);
  assert.equal(renderEnsoDiorama3D(makeMockCtx(), { x: 0, y: 0, w: 640, h: 400 }, ensoState, computeWalkerGeometry(1.5), {}, 0.5).rendered, false);
  disposeOceanDioramaEngine();

  // Mode 3A wind layer presets (lower-only, upper-only, both, none) emit accurate legends and 0 roundRect
  const desktop3A = { x: 0, y: 64, w: 960, h: 520 };
  const cam3A = { yawDeg: 100, pitchDeg: 14, zoom: 1.0 };
  for (const [name, showSurf, showUpper, expectSub] of [
    ['lower', true, false, 'ปิดลมชั้นบน'],
    ['upper', false, true, 'ปิดลมชั้นล่าง'],
    ['both', true, true, 'ลมชั้นล่าง (ผิวพื้น) • ส้ม/ม่วง: ลมชั้นบน'],
    ['none', false, false, 'ละติจูดม้า']
  ]) {
    const c3 = makeMockCtx();
    renderMode3Circulation3D(c3, desktop3A, {
      mode3SubView: '3A', rotatingEarth: true, omegaScale: 1.0, monthIndex: 5, axialTiltDeg: 23.5,
      layers: { showSecondaryLabels: true, showSurfaceWinds3D: showSurf, showUpperWinds3D: showUpper, showAtmShell3D: true, showGlobeClouds3D: true }
    }, cam3A, 0.016, 0.5, { isDark: true });
    assert.equal(c3.log.roundRects, 0, `3A-${name} must emit 0 roundRect`);
    assert.equal(c3.log.nanCoords, 0, `3A-${name} must emit 0 NaN coords`);
    assert.ok(c3.log.fillTexts.some((t) => t.includes(expectSub)), `3A-${name} legend should include "${expectSub}"`);
  }

  // Regression guard: drawSphericalFlowStreamlines across ITCZ (14.2°N) & Equator must have ZERO sharp zigzags / U-turns
  const testLats = [];
  for (let lat = -10; lat <= 25; lat += 0.75) {
    testLats.push(lat);
  }
  const buf = new Float32Array(testLats.length * 3);
  testLats.forEach((lat, i) => {
    buf[i * 3] = lat;
    buf[i * 3 + 1] = -30 + (i % 5) * 8;
    buf[i * 3 + 2] = 0.5;
  });
  const polylines = [];
  let curPoly = null;
  const zCtx = {
    ...makeMockCtx(),
    beginPath() { curPoly = []; },
    moveTo(x, y) { if (curPoly) curPoly.push([x, y]); },
    lineTo(x, y) { if (curPoly) curPoly.push([x, y]); },
    stroke() { if (curPoly && curPoly.length >= 2) polylines.push(curPoly); curPoly = null; }
  };
  const projSphere = (lat, lon) => {
    const la = (lat * Math.PI) / 180;
    const lo = ((lon + 20) * Math.PI) / 180;
    return {
      sx: 300 + Math.cos(la) * Math.sin(lo) * 180,
      sy: 300 - Math.sin(la) * 180,
      z: Math.cos(la) * Math.cos(lo),
      visible: Math.cos(la) * Math.cos(lo) > 0
    };
  };
  drawSphericalFlowStreamlines(
    zCtx,
    testLats.length,
    buf,
    (lat) => {
      const w = computeGlobalWindAtLat(lat, { rotating: true, omegaScale: 1.0, monthIndex: 5, axialTiltDeg: 23.5 });
      return { u: w.surfaceZonal, v: w.surfaceMeridional };
    },
    projSphere,
    1.012,
    0,
    { segments: 8, stepDeg: 1.75, minMag: 0.18 }
  );
  assert.ok(polylines.length > 12, `Expected >12 smooth ITCZ/equatorial streamlines, got ${polylines.length}`);
  for (let p = 0; p < polylines.length; p += 1) {
    const pts = polylines[p];
    for (let k = 1; k < pts.length - 1; k += 1) {
      const ax = pts[k][0] - pts[k - 1][0];
      const ay = pts[k][1] - pts[k - 1][1];
      const bx = pts[k + 1][0] - pts[k][0];
      const by = pts[k + 1][1] - pts[k][1];
      const la = Math.hypot(ax, ay);
      const lb = Math.hypot(bx, by);
      if (la < 0.2 || lb < 0.2) continue;
      const dot = (ax * bx + ay * by) / (la * lb);
      assert.ok(dot >= 0.40, `Sharp zigzag detected in polyline ${p} seg ${k}: dot=${dot.toFixed(3)}`);
    }
  }

  // Regression guard: ALL 6 rotating cells (and 2 non-rotating) stay continuous, monotonic & >= 10° across pitch -65..+65°
  const bRot = getCellBoundaries(1.0, computeITCZLatitude(5, 23.5));
  const bNon = getCellBoundaries(0, 0);
  for (const pitch of [-65, -45, -25, 0, 14, 25, 45, 65]) {
    const rCells = computeLimbCellAngles(bRot, pitch);
    assert.equal(rCells.length, 6, `All 6 rotating cells must render at pitch ${pitch}°`);
    assert.equal(rCells[0].thetaLo, -90);
    assert.equal(rCells[5].thetaHi, 90);
    for (let i = 0; i < rCells.length; i += 1) {
      assert.ok(rCells[i].thetaHi - rCells[i].thetaLo >= 10, `Cell ${i} squished at pitch ${pitch}°`);
      if (i > 0) assert.equal(rCells[i].thetaLo, rCells[i - 1].thetaHi, `Gap between cell ${i - 1} and ${i}`);
    }
    const nCells = computeLimbCellAngles(bNon, pitch);
    assert.equal(nCells.length, 2, `Both non-rotating cells must render at pitch ${pitch}°`);
    assert.equal(nCells[0].thetaLo, -90);
    assert.equal(nCells[1].thetaHi, 90);
  }
  const atZero = computeLimbCellAngles(bRot, 0);
  assert.ok(Math.abs(atZero[1].thetaHi - (-30)) < 0.01);
  assert.ok(Math.abs(atZero[4].thetaLo - 30) < 0.01);
  assert.ok(Math.abs(atZero[5].thetaLo - 60) < 0.01);

  // Verify shader supports physically accurate subsidence clearing in Mode 3A
  const globeSrc = fs.readFileSync(path.join(shareDir, 'realworld', 'globe-engine.js'), 'utf8');
  assert.ok(globeSrc.includes('uConvectiveMode') && globeSrc.includes('subClear') && globeSrc.includes('poleClear'));

  // Extreme pitch headless renders emit 0 roundRect and 0 NaN
  for (const pitch of [-45, 0, 25, 55]) {
    const pc = makeMockCtx();
    renderMode3Circulation3D(pc, desktop3A, {
      mode3SubView: '3A', rotatingEarth: true, omegaScale: 1.0, monthIndex: 5, axialTiltDeg: 23.5,
      layers: { showSecondaryLabels: true, showSurfaceWinds3D: true, showUpperWinds3D: true, showAtmShell3D: true, showGlobeClouds3D: true }
    }, { yawDeg: 100, pitchDeg: pitch, zoom: 1.0 }, 0.016, 0.5, { isDark: true });
    assert.equal(pc.log.roundRects, 0);
    assert.equal(pc.log.nanCoords, 0);
  }
});

test('share v10: hybrid lab-switch transition loader (@view-transition, progress bar, delayed overlay, bfcache)', () => {
  const shareDir = fs.existsSync(path.join(ROOT_DIR, 'share', 'aurora-shell.css'))
    ? path.join(ROOT_DIR, 'share')
    : path.resolve(ROOT_DIR, '..', '..', 'share');
  const shellCss = fs.readFileSync(path.join(shareDir, 'aurora-shell.css'), 'utf8');
  const sidebarJs = fs.readFileSync(path.join(shareDir, 'aurora-sidebar.js'), 'utf8');
  assert.equal(shellCss.includes('@view-transition'), false, 'Must NOT enable cross-document @view-transition (prevents ViewTransition opt-in disabled error)');
  assert.ok(shellCss.includes('.gg-nav-progress') && shellCss.includes('.gg-nav-overlay'));
  assert.equal(/header\.app-header\.gg-topbar\s*\{[^}]*view-transition-name/.test(shellCss), false, 'Must NOT set view-transition-name on header.app-header.gg-topbar');
  assert.ok(sidebarJs.includes('export function initLabTransitionLoader()'));
  assert.ok(sidebarJs.includes("window.addEventListener('pageshow'"));
  assert.equal(/\p{Extended_Pictographic}/gu.test(sidebarJs), false, 'aurora-sidebar.js must have zero emoji');
});

test('v18 ZERO PRIMITIVE TOYS, 2048x1024 Earth textures, WebGL2 oceanGyres & zero land-piercing gyres', () => {
  const shareDir = fs.existsSync(path.join(ROOT_DIR, 'share', 'realworld', 'ocean-diorama-engine.js'))
    ? path.join(ROOT_DIR, 'share')
    : path.resolve(ROOT_DIR, '..', '..', 'share');

  // 1) ZERO PRIMITIVE TOYS guard in ocean-diorama-engine.js + shared diorama-core.js (strip comments before checking code tokens)
  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const dioSrc = stripComments(fs.readFileSync(path.join(shareDir, 'realworld', 'ocean-diorama-engine.js'), 'utf8'));
  const coreSrc = stripComments(fs.readFileSync(path.join(shareDir, 'realworld', 'diorama-core.js'), 'utf8'));
  assert.ok(dioSrc.includes('diorama-core.js'), 'ocean-diorama-engine.js must import shared diorama-core.js');
  for (const [name, src] of [['ocean-diorama-engine.js', dioSrc], ['diorama-core.js', coreSrc]]) {
    assert.equal(src.includes('ConeGeometry'), false, `${name} must NOT use ConeGeometry mountains/cones`);
    assert.equal(src.includes('createTree3D'), false, `${name} must NOT use lollipop createTree3D`);
    assert.equal(src.includes('createAnvilCloud3D'), false, `${name} must NOT use opaque sphere createAnvilCloud3D`);
  }
  const combinedSrc = `${dioSrc}\n${coreSrc}`;
  for (const tok of ['fbm2D', 'ridgeFbm2D', 'THREE.Sprite', 'THREE.CatmullRomCurve3', 'getRainVeilTexture', 'getWaterRippleTexture']) {
    assert.ok(combinedSrc.includes(tok), `ocean-diorama-engine.js + diorama-core.js must include ${tok}`);
  }

  // 2) 2048x1024 Earth textures & WebGL2 oceanGyresGroup guard in globe-engine.js
  const globeSrc = fs.readFileSync(path.join(shareDir, 'realworld', 'globe-engine.js'), 'utf8');
  assert.ok(globeSrc.includes('bakePhysicalEarthTextures(2048, 1024)'), 'globe-engine.js must bake 2048x1024 textures');
  assert.ok(globeSrc.includes('oceanGyresGroup') && globeSrc.includes('CatmullRomCurve3') && globeSrc.includes('const pCount = 1200;'));

  // 3) ZERO continent-piercing GYRE_LOOPS guard (real Natural Earth world-110m check!)
  const worldTopo = JSON.parse(fs.readFileSync(path.join(shareDir, 'geo', 'world-110m.topo.json'), 'utf8'));
  const worldLand = topojson.feature(worldTopo, worldTopo.objects.land);
  const shortestDLon = (a, b) => {
    let d = b - a;
    if (d > 180) d -= 360;
    if (d < -180) d += 360;
    return d;
  };
  const wrapLon = (lon) => {
    let l = lon;
    while (l > 180) l -= 360;
    while (l < -180) l += 360;
    return l;
  };
  assert.equal(GYRE_LOOPS.length, 5);
  for (const g of GYRE_LOOPS) {
    assert.ok(g.pts.length >= 12, `Gyre ${g.name} must have >= 12 coastal-following control points`);
    const n = g.pts.length;
    for (let i = 0; i < n; i += 1) {
      const prev = g.pts[(i - 1 + n) % n];
      const curr = g.pts[i];
      const next = g.pts[(i + 1) % n];
      assert.equal(d3Geo.geoContains(worldLand, curr), false, `Gyre ${g.name}[${i}] hits land: ${curr}`);
      const dLon = shortestDLon(curr[0], next[0]);
      const dLat = next[1] - curr[1];
      for (let s = 1; s < 12; s += 1) {
        const f = s / 12;
        const mp = [wrapLon(curr[0] + dLon * f), curr[1] + dLat * f];
        assert.equal(d3Geo.geoContains(worldLand, mp), false, `Gyre ${g.name} seg ${i} hits land at ${mp}`);
      }
      const dPrev = shortestDLon(curr[0], prev[0]);
      const m0Lon = curr[0] + dPrev * 0.5;
      const m0Lat = (prev[1] + curr[1]) * 0.5;
      const m1Lon = curr[0] + dLon * 0.5;
      const m1Lat = (curr[1] + next[1]) * 0.5;
      for (let s = 0; s <= 10; s += 1) {
        const u = s / 10;
        const omt = 1 - u;
        const qp = [
          wrapLon(omt * omt * m0Lon + 2 * omt * u * curr[0] + u * u * m1Lon),
          omt * omt * m0Lat + 2 * omt * u * curr[1] + u * u * m1Lat
        ];
        assert.equal(d3Geo.geoContains(worldLand, qp), false, `Gyre ${g.name} quad ${i} hits land at ${qp}`);
      }
    }
  }
});

// --- v30 Comprehensive Physics, UX, Glossary & Acronym Hygiene Tests ---
test('v30: strict PGF=CF lock, κ ∝ 1/r coupling, two-way Bjerknes ENSO, Köppen Af/Am/Aw & orographic invariance', () => {
  // 1) Inverse curvature coupling κ ∝ 1/r
  assert.equal(radiusKmToCurvaturePct(200), 100);
  assert.equal(radiusKmToCurvaturePct(Infinity), 0);
  assert.equal(curvaturePctToRadiusKm(0), Infinity);
  assert.equal(curvaturePctToRadiusKm(100), 200);
  assert.ok(radiusKmToCurvaturePct(400) > radiusKmToCurvaturePct(1200), 'Smaller radius must have larger curvature');
  assert.ok(curvaturePctToRadiusKm(20) > curvaturePctToRadiusKm(50), 'Smaller curvature must have larger radius');

  // Strict PGF = CF lock ignores caller friction and curvature
  const locked = computeWindForces({
    pressureCenterType: 'L',
    latDeg: 30,
    altitudeMode: 'geostrophic',
    frictionCoeff: 0.65,
    isobarCurvaturePct: 90,
    radiusKm: 300
  });
  assert.equal(locked.frictionCoeff, 0);
  assert.equal(locked.isobarCurvaturePct, 0);
  assert.equal(locked.radiusKm, Infinity);
  assert.equal(locked.forces.friction.mag, 0);
  assert.equal(locked.forces.centripetal.mag, 0);
  assert.ok(Math.abs(locked.forces.pgf.mag - locked.forces.coriolis.mag) < 1e-9);
  assert.ok(locked.geostrophicLockReasonTh.length > 15);

  // 2) Two-way Bjerknes coupling (trade wind <-> ONI <-> thermocline tilt)
  const la = coupleBjerknesENSO({ tradeWindPct: 160, driver: 'tradeWind' });
  const nu = coupleBjerknesENSO({ tradeWindPct: 100, driver: 'tradeWind' });
  const el = coupleBjerknesENSO({ tradeWindPct: 40, driver: 'tradeWind' });
  assert.ok(la.oniIndex <= -1.5 && la.enso.phase === 'la-nina');
  assert.ok(Math.abs(nu.oniIndex) < 0.05 && nu.enso.phase === 'neutral');
  assert.ok(el.oniIndex >= 1.5 && el.enso.phase === 'el-nino');
  assert.ok(la.thermoclineTiltM > nu.thermoclineTiltM && nu.thermoclineTiltM > el.thermoclineTiltM);
  const roundTrip = coupleBjerknesENSO({ oniIndex: el.oniIndex, driver: 'oni' });
  assert.ok(Math.abs(roundTrip.tradeWindPct - 40) <= 2);

  // 3) Köppen tropical classification matches ALL 4 Thai stations mathematically
  for (const [id, st] of Object.entries(THAI_CLIMOGRAPHS)) {
    const cls = classifyTropicalKoppen(st.months);
    assert.equal(cls.koppen, st.koppen, `Station ${id} Köppen mismatch: data says ${cls.koppen}, label says ${st.koppen}`);
    if (st.koppen === 'Af') {
      assert.ok(cls.driestMonthMm >= 60, `Af station ${id} must have driestMonthMm >= 60, got ${cls.driestMonthMm}`);
    }
    if (st.koppen === 'Am') {
      assert.ok(cls.driestMonthMm < 60 && cls.driestMonthMm >= cls.amThresholdMm, `Am station ${id} threshold check failed`);
    }
  }
  const nakhon = getStationClimograph('nakhon-si');
  assert.equal(nakhon.koppen, 'Af');
  assert.ok(nakhon.driestMonthMm >= 60, 'Nakhon Si Thammarat every month >= 60 mm');

  // 4) Orographic adiabatic lapse rates strictly invariant to windSpeedMs
  const slowWind = computeOrographicProfile({ baseTempC: 30, baseRhPct: 82, mountainHeightKm: 3.5, windSpeedMs: 4 });
  const fastWind = computeOrographicProfile({ baseTempC: 30, baseRhPct: 82, mountainHeightKm: 3.5, windSpeedMs: 20 });
  assert.equal(slowWind.dryAdiabaticCPerKm, 9.8);
  assert.equal(fastWind.dryAdiabaticCPerKm, 9.8);
  assert.equal(slowWind.moistAdiabaticCPerKm, 5.5);
  assert.equal(fastWind.moistAdiabaticCPerKm, 5.5);
  assert.equal(slowWind.lclKm, fastWind.lclKm);
  assert.equal(slowWind.summitTempC, fastWind.summitTempC);
  assert.equal(slowWind.leewardTempC, fastWind.leewardTempC);
  assert.equal(slowWind.leewardRhPct, fastWind.leewardRhPct);
  assert.ok(fastWind.moistureFluxIndex > slowWind.moistureFluxIndex * 4);
  assert.ok(fastWind.rainRateMmHr > slowWind.rainRateMmHr * 4);

  // 5) Ekman labels, Mesopause 80-85 km, Mission solve lock, Glossary & Zero Acronyms
  assert.equal(describeEkmanWindTh(0), 'ลมใต้ (พัดขึ้นเหนือ)');
  assert.equal(describeEkmanWindTh(180), 'ลมเหนือ (พัดลงใต้)');
  assert.deepEqual(MESOPAUSE_RANGE_KM, [80, 85]);
  assert.equal(HOMOSPHERE_TOP_KM, 90);
  assert.equal(canUnlockMissionSolve({ attempts: 0, hintViewed: false }), false);
  assert.equal(canUnlockMissionSolve({ attempts: 1, hintViewed: false }), true);
  assert.equal(canUnlockMissionSolve({ attempts: 0, hintViewed: true }), true);
  for (const m of LAB_MISSIONS) {
    assert.ok(typeof m.solveExplanationTh === 'string' && m.solveExplanationTh.length > 20, `Mission ${m.id} missing solveExplanationTh`);
  }
  const requiredTerms = ['ONI', 'psu', 'Sv', 'PGF = CF', 'ITCZ', 'Aw', 'Af', 'Am'];
  for (const t of requiredTerms) {
    assert.ok(GLOSSARY_TERMS[t] && GLOSSARY_TERMS[t].descTh.length > 15, `Missing glossary term ${t}`);
  }
  const forbiddenRe = /สสวท|สอวน|\bIPST\b|\bPOSN\b|ว30162/;
  assert.equal(forbiddenRe.test(readText('index.html')), false, 'index.html must contain zero curriculum/olympiad acronyms');
  assert.equal(forbiddenRe.test(JSON.stringify(GLOSSARY_TERMS)), false, 'GLOSSARY_TERMS must contain zero acronyms');
  assert.equal(forbiddenRe.test(JSON.stringify(LAB_MISSIONS)), false, 'LAB_MISSIONS must contain zero acronyms');
  assert.equal(forbiddenRe.test(JSON.stringify(DISCOVERY_SCENARIOS)), false, 'DISCOVERY_SCENARIOS must contain zero acronyms');
});

test('v30.1: Mode 3A ITCZ migrates across Jan/Jun/Dec even when axialTiltDeg=0, Quick Dock includes qSlMonth3, and #acChartsSheetBtn is accessible', () => {
  const rect = { x: 0, y: 64, w: 960, h: 520 };
  const cam = { yawDeg: 100, pitchDeg: 14, zoom: 1.0 };
  const labelsByMonth = {};
  for (const m of [0, 5, 11]) {
    const c = makeMockCtx();
    renderMode3Circulation3D(c, rect, {
      mode3SubView: '3A',
      monthIndex: m,
      axialTiltDeg: 0, // simulate leftover Mode 1A zero-tilt experiment
      omegaScale: 1.0,
      rotatingEarth: true,
      layers: { showSecondaryLabels: true, showSurfaceWinds3D: true, showUpperWinds3D: true, showAtmShell3D: true, showGlobeClouds3D: true }
    }, cam, 0, 0.5, { isDark: true });
    assert.equal(c.log.roundRects, 0);
    const itczTxt = c.log.fillTexts.find((t) => t.startsWith('ITCZ '));
    assert.ok(itczTxt, `Month ${m} must render ITCZ label`);
    labelsByMonth[m] = itczTxt;
  }
  assert.ok(labelsByMonth[0].includes('S'), `Jan ITCZ should be in SH, got ${labelsByMonth[0]}`);
  assert.ok(labelsByMonth[5].includes('N'), `Jun ITCZ should be in NH, got ${labelsByMonth[5]}`);
  assert.ok(labelsByMonth[11].includes('S'), `Dec ITCZ should be in SH, got ${labelsByMonth[11]}`);
  assert.notEqual(labelsByMonth[0], labelsByMonth[5]);
  assert.notEqual(labelsByMonth[0], labelsByMonth[11]);

  const appSrc = readText('js/app.js');
  assert.ok(appSrc.includes("slider('qSlMonth3', 'เดือน (ITCZ)'"), 'Mode 3A Quick Control must include month slider');
  assert.ok(appSrc.includes("b.getAttribute('data-q-w3d') === mode"), 'data-q-w3d active sync must match exact mode');
  const html = readText('index.html');
  assert.equal(/id="acChartsSheetBtn"[^>]*\bhidden\b/.test(html), false, '#acChartsSheetBtn must not carry static hidden attribute');
});

test('Round B physics regression: straight-isobar surface wind summary reflects kf > 0 and cross-isobar angle', () => {
  const sum = computeDynamicMechanismSummary({
    activeMode: 'mode2',
    mode2SubView: '2B',
    altitudeMode: 'surface',
    isobarCurvaturePct: 0,
    frictionCoeff: 0.35,
    latDeg: 15,
    pressureCenterType: 'L',
    pressureGradHpa: 1.5
  });
  assert.equal(/\bkf = 0(?![.\d])/.test(sum.bodyTh), false, 'Surface wind with kf > 0 must not claim kf = 0');
  assert.match(sum.bodyTh, /kf = 0\.35/);
});

test('Phase 1: PBR InstancedMesh forest, 2D layered botanical forest, dual 3D/Diagram switcher & ?embed=1 default', async () => {
  const localShare = path.join(ROOT_DIR, 'share');
  const resolvedShare = fs.existsSync(localShare) ? localShare : path.resolve(ROOT_DIR, '..', '..', 'share');
  const coreUrl = pathToFileURL(path.join(resolvedShare, 'realworld', 'diorama-core.js')).href;
  const { createInstancedForest, estimateTerrainSlope } = await import(coreUrl);
  const { drawLayeredBotanicalForest } = await import('../js/render/canvas-labels.js');

  const flatFn = () => 0.1;
  const slopeFn = (x) => x * 0.5;
  assert.ok(estimateTerrainSlope(flatFn, 0, 0) < 1e-6);
  assert.ok(Math.abs(estimateTerrainSlope(slopeFn, 0, 0) - 0.5) < 1e-3);

  for (const biome of ['broadleaf', 'conifer', 'palm', 'scrub']) {
    const f = createInstancedForest([{ x: 0, z: 0, scale: 0.5 }, { x: 1, z: -0.5, scale: 0.6 }], { biome, heightFn: flatFn });
    assert.ok(f.group && f.trunkMesh && f.canopyMesh, `Biome ${biome} must build InstancedMesh pair`);
    assert.equal(f.trunkMesh.count, 2);
    assert.equal(f.canopyMesh.count, 2);
    assert.equal(f.trunkMesh.material.isMeshStandardMaterial, true, `Biome ${biome} trunk must be lit PBR MeshStandardMaterial`);
    assert.equal(f.canopyMesh.material.isMeshStandardMaterial, true, `Biome ${biome} canopy must be lit PBR MeshStandardMaterial`);
    assert.equal(f.canopyMesh.material.depthWrite, true);
    f.update(() => 0.25, (_it, _h, i) => i === 0, () => 0x88aa66);
  }

  // Zero forbidden toy primitives in diorama-core.js
  const coreRaw = fs.readFileSync(path.join(resolvedShare, 'realworld', 'diorama-core.js'), 'utf8');
  const coreCode = coreRaw.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  assert.equal(/ConeGeometry/.test(coreCode), false);
  assert.equal(/CylinderGeometry/.test(coreCode), false);
  assert.equal(/SphereGeometry/.test(coreCode), false);
  assert.equal(/createTree3D/.test(coreCode), false);

  // 2D layered botanical forest draws cleanly with zero roundRect / NaN
  const fc = makeMockCtx();
  drawLayeredBotanicalForest(fc, 12, 220, 880, 64, { isDark: true, clearCenterHalfW: 48 });
  assert.equal(fc.log.roundRects, 0);
  assert.equal(fc.log.nanCoords, 0);

  // Switcher UI & ?embed=1 default to Diagram 2D
  const html = readText('index.html');
  assert.ok(html.includes('id="acViewModeBar"'));
  assert.ok(html.includes('id="btnViewMode3D"') && html.includes('id="btnViewMode2D"'));
  assert.ok(html.includes('id="btnResetCam1A"'));
  const appSrc = readText('js/app.js');
  assert.ok(appSrc.includes('hasDualViewMode'));
  assert.ok(appSrc.includes("state.viewMode = 'diagram'"));
  assert.ok(appSrc.includes('isEmbedUrl'));
  assert.ok(appSrc.includes('onWebGLContextChange'));

  // Headless diagram renders for dual-view scenes (0 roundRect, 0 NaN)
  const rect = { x: 0, y: 64, w: 960, h: 520 };
  for (const cfg of [
    { fn: 'm1', st: { mode1SubView: '1A', viewMode: 'diagram', monthIndex: 5, probeLatDeg: 15, layers: { showSecondaryLabels: true } } },
    { fn: 'm1', st: { mode1SubView: '1B', surfaceId: 'forest', solarAltDeg: 62, cloudCoverPct: 20, aerosolPct: 10, layers: { showSecondaryLabels: true } } },
    { fn: 'm1', st: { mode1SubView: '1D', viewMode: 'diagram', mountainHeightKm: 2.5, baseRhPct: 78, baseTempC: 30, windSpeedMs: 10, layers: { showSecondaryLabels: true } } },
    { fn: 'm2', st: { mode2SubView: '2A', viewMode: 'diagram', windSubMode: 'coast', coastHour: 14, coastTimeOfDay: 'day', layers: { showSecondaryLabels: true } } },
    { fn: 'm2', st: { mode2SubView: '2A', viewMode: 'diagram', windSubMode: 'valley', valleyHour: 13, valleyTimeOfDay: 'day', layers: { showSecondaryLabels: true } } },
    { fn: 'm4', st: { mode4SubView: '4A', viewMode: 'diagram', mode4AProjection: 'map2d', layers: { showSecondaryLabels: true } } },
    { fn: 'm4', st: { mode4SubView: '4C', viewMode: 'diagram', ekmanLatDeg: -15, ekmanWindDirDeg: 0, layers: { showSecondaryLabels: true } } },
    { fn: 'm4', st: { mode4SubView: '4B', viewMode: 'diagram', oniIndex: 0, layers: { showSecondaryLabels: true } } }
  ]) {
    const mc = makeMockCtx();
    if (cfg.fn === 'm1') renderMode1Radiation(mc, rect, cfg.st, 0.5, { isDark: true });
    else if (cfg.fn === 'm2') renderMode2PressureWind(mc, rect, cfg.st, 0.016, 0.5, { isDark: true });
    else renderMode4OceanEnso(mc, rect, cfg.st, 0.016, 0.5, { isDark: true }, {});
    const maxAllowedRects = cfg.st.mode1SubView === '1A' ? 2 : 0;
    assert.ok(mc.log.roundRects <= maxAllowedRects, `roundRect leak (${mc.log.roundRects} > ${maxAllowedRects}) in ${JSON.stringify(cfg.st)}`);
    assert.equal(mc.log.nanCoords, 0, `NaN leak in ${JSON.stringify(cfg.st)}`);
  }
});

test('Phase 2: 100% 3D/Diagram dual-view parity across all 12 subviews (1A–4D), air density & Gate 8 PBR guardrails', async () => {
  // 1. Air density profile rho(z) is accurate at sea level and decreases monotonically through 120 km
  const rho0 = computeAtmosphereDensityKgM3(0);
  assert.ok(rho0 > 1.18 && rho0 < 1.28, `Expected sea-level air density ~1.23 kg/m^3, got ${rho0}`);
  let prevRho = rho0;
  for (const km of [5, 12, 28, 50, 85, 120]) {
    const r = computeAtmosphereDensityKgM3(km);
    assert.ok(Number.isFinite(r) && r > 0 && r < prevRho, `Density must decay strictly at ${km} km (${r} vs ${prevRho})`);
    prevRho = r;
  }

  // 2. Static guardrails on the 3 new lazy 3D diorama modules (zero toy primitives, zero rAF, night-safe PBR, toneMapping restore)
  const renderDir = path.join(ROOT_DIR, 'js', 'render');
  const newMods = ['diorama-mode1-3d.js', 'diorama-mode2-3d.js', 'diorama-mode3-3d.js'];
  for (const modName of newMods) {
    const raw = fs.readFileSync(path.join(renderDir, modName), 'utf8');
    const code = raw.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.equal(/ConeGeometry/.test(code), false, `${modName} must not use ConeGeometry`);
    assert.equal(/CylinderGeometry/.test(code), false, `${modName} must not use CylinderGeometry`);
    assert.equal(/SphereGeometry/.test(code), false, `${modName} must not use SphereGeometry`);
    assert.equal(/setAnimationLoop/.test(code), false, `${modName} must not use setAnimationLoop`);
    assert.equal(/requestAnimationFrame/.test(code), false, `${modName} must not call requestAnimationFrame`);
    assert.equal(/(?:river|water|tree|mangrove|terrain|foliage|mountain)[A-Za-z0-9_]*\s*=\s*new\s+THREE\.MeshBasicMaterial/i.test(code), false, `${modName} must not use unlit MeshBasicMaterial on natural surfaces`);
    assert.ok(code.includes('createInstancedForest'), `${modName} must use createInstancedForest()`);
    assert.ok(code.includes('applySpriteDaylight'), `${modName} must dim sprites with applySpriteDaylight()`);
    assert.ok(code.includes('DIORAMA_TONE_MAPPING') && /finally\s*\{[\s\S]*?toneMapping\s*=\s*prevToneMapping/.test(code), `${modName} must restore ACESFilmicToneMapping inside finally`);
  }

  // 3. SW precache, HTML reset button, and app.js full 12-subview dual-mode wiring
  const swSrc = readText('sw.js');
  assert.ok(swSrc.includes("CACHE_NAME = 'atmospheric-circulation-v64'"));
  for (const modName of newMods) {
    assert.ok(swSrc.includes(`./js/render/${modName}`), `sw.js must precache ${modName}`);
  }
  const html = readText('index.html');
  assert.ok(html.includes('id="btnResetCamActive"'), 'index.html must include #btnResetCamActive inside #acViewModeBar');
  assert.ok(html.includes('./styles/main.css?v=64') && html.includes('./js/app.js?v=64'), 'index.html must use clean single ?v=63');
  const appSrc = readText('js/app.js');
  assert.ok(appSrc.includes('disposeMode1Dioramas3D()') && appSrc.includes('disposeMode2Dioramas3D()') && appSrc.includes('disposeMode3Dioramas3D()'), 'app.js must dispose all 3 new diorama engines on pagehide');
  assert.ok(/function hasDualViewMode[\s\S]{0,180}mode1[\s\S]{0,60}mode2[\s\S]{0,60}mode3[\s\S]{0,60}mode4/.test(appSrc), 'hasDualViewMode must cover all 4 modes (12 subviews)');
  assert.ok(appSrc.includes('ORBIT_CAMERAS'), 'app.js must use unified ORBIT_CAMERAS map');

  // 4. Regression check: 2A valley Diagram 2D branch terminates with return; (no fallthrough into 2-city loop!)
  const m2RenderSrc = readText('js/render/mode2-pressure-wind.js');
  const valleyIdx = m2RenderSrc.indexOf("if (info.subMode === 'valley') {");
  const coastIdx = m2RenderSrc.indexOf("} else if (info.subMode === 'coast') {");
  assert.ok(valleyIdx > 0 && coastIdx > valleyIdx, 'Expected 2A valley branch before coast branch');
  const valleyBlock = m2RenderSrc.slice(valleyIdx, coastIdx);
  assert.ok(valleyBlock.includes('return;'), '2A valley Diagram 2D branch must end with return; to prevent fallthrough');

  // 5. v43 2B 3D Vector Parity, Razor-Sleek Arrow Proportions, Zero Pipe Arrows & Isobar Gradient Lock
  const { computeIsobar3DVectors, evalIsobar3DPressureHpa, SLIM_VECTOR_SPEC } = await import('../js/render/diorama-mode2-3d.js?v=64');
  const { SLIM_VECTOR_SPEC_1B } = await import('../js/render/diorama-mode1-3d.js?v=64');
  assert.ok(SLIM_VECTOR_SPEC.shaftRadius <= 0.020 && (SLIM_VECTOR_SPEC.headLength / SLIM_VECTOR_SPEC.headRadius) >= 3.0);
  assert.ok(SLIM_VECTOR_SPEC_1B.shaftRadius <= 0.020 && (SLIM_VECTOR_SPEC_1B.headLength / SLIM_VECTOR_SPEC_1B.headRadius) >= 3.0);
  for (const modName of ['diorama-mode1-3d.js', 'diorama-mode2-3d.js', 'diorama-mode3-3d.js']) {
    const stripped = readText(`js/render/${modName}`).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
    assert.equal(stripped.includes('createFlowRibbon('), false, `${modName} must not use rigid pipe createFlowRibbon`);
    assert.equal(stripped.includes('updateFlowRibbon('), false, `${modName} must not use rigid pipe updateFlowRibbon`);
  }
  for (const pc of ['L', 'H']) {
    for (const lat of [52, -52]) {
      const geoFs = computeWindForces({ pressureCenterType: pc, latDeg: lat, altitudeMode: 'geostrophic', isobarCurvaturePct: 0 });
      const geoV = computeIsobar3DVectors(geoFs);
      const pA = evalIsobar3DPressureHpa(0.1 * geoV.pgf.dir.x, 0, geoFs);
      const pB = evalIsobar3DPressureHpa(-0.1 * geoV.pgf.dir.x, 0, geoFs);
      assert.ok(pA < pB, `PGF=CF ${pc} ${lat}: pressure must decrease along PGF (${pA} vs ${pB})`);
    }
  }
  const dot3 = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const surf52L = computeWindForces({ pressureCenterType: 'L', latDeg: 52, altitudeMode: 'surface', frictionCoeff: 0.35, isobarCurvaturePct: 33 });
  const v3L52 = computeIsobar3DVectors(surf52L);
  assert.ok(v3L52.pgf && v3L52.coriolis && v3L52.friction && v3L52.wind, '52N L surface must show all 4 vectors');
  assert.ok(v3L52.crossIsobarAngleDeg >= 24 && v3L52.crossIsobarAngleDeg <= 36, `Expected 52N surface cross-isobar angle ~25-35 deg, got ${v3L52.crossIsobarAngleDeg}`);
  assert.ok(Math.abs(dot3(v3L52.wind.dir, v3L52.coriolis.dir)) < 1e-6, 'CF must be strictly 90 deg to surface wind');
  assert.ok(dot3(v3L52.wind.dir, v3L52.friction.dir) <= -0.999, 'Friction must oppose surface wind 180 deg');
  assert.equal(v3L52.particleTangSign, -1, 'NH L 3D streaks must spin CCW (-1)');

  const surf52LSH = computeWindForces({ pressureCenterType: 'L', latDeg: -52, altitudeMode: 'surface', frictionCoeff: 0.35, isobarCurvaturePct: 33 });
  const v3L52SH = computeIsobar3DVectors(surf52LSH);
  assert.equal(v3L52SH.particleTangSign, 1, 'SH L 3D streaks must spin CW (+1)');
  assert.ok(Math.abs(dot3(v3L52SH.wind.dir, v3L52SH.coriolis.dir)) < 1e-6);
  assert.ok(dot3(v3L52SH.wind.dir, v3L52SH.friction.dir) <= -0.999);

  const upperLow = computeWindForces({ pressureCenterType: 'L', latDeg: 45, altitudeMode: 'upper', isobarCurvaturePct: 33 });
  const geoMid = computeWindForces({ pressureCenterType: 'L', latDeg: 45, altitudeMode: 'geostrophic' });
  const upperHigh = computeWindForces({ pressureCenterType: 'H', latDeg: 45, altitudeMode: 'upper', isobarCurvaturePct: 33 });
  assert.equal(computeIsobar3DVectors(upperLow).friction, null, 'Upper mode must hide friction');
  assert.ok(computeIsobar3DVectors(upperLow).crossIsobarAngleDeg < 1, 'Upper mode wind must be parallel to isobars');
  assert.ok(upperLow.windSpeedMs < geoMid.windSpeedMs && geoMid.windSpeedMs < upperHigh.windSpeedMs,
    `Expected subgeostrophic L (${upperLow.windSpeedMs}) < geostrophic (${geoMid.windSpeedMs}) < supergeostrophic H (${upperHigh.windSpeedMs})`);

  // 4. Headless renders of ALL 12 subviews in BOTH 3d and diagram modes (0 NaN, <= allowed roundRects)
  const rect = { x: 0, y: 64, w: 960, h: 520 };
  const baseLayers = { showSecondaryLabels: true, showIsobars: true, showForceVectors: true, showStormClouds: true, showSurfaceWinds3D: true, showUpperWinds3D: true, showAtmShell3D: true, showGlobeClouds3D: true };
  const cases = [
    ['m1', { mode1SubView: '1A', monthIndex: 5, probeLatDeg: 15, layers: baseLayers }],
    ['m1', { mode1SubView: '1B', surfaceId: 'forest', solarAltDeg: 62, cloudCoverPct: 25, aerosolPct: 10, layers: baseLayers }],
    ['m1', { mode1SubView: '1B', surfaceId: 'ocean', solarAltDeg: 22, cloudCoverPct: 10, aerosolPct: 5, layers: baseLayers }],
    ['m1', { mode1SubView: '1C', probeAltKm: 28, ozonePct: 100, atmoLatDeg: 45, layers: baseLayers }],
    ['m1', { mode1SubView: '1D', mountainHeightKm: 2.5, baseRhPct: 78, baseTempC: 30, windSpeedMs: 10, layers: baseLayers }],
    ['m2', { mode2SubView: '2A', windSubMode: 'cities', tempLeftC: 22, tempRightC: 34, layers: baseLayers }],
    ['m2', { mode2SubView: '2A', windSubMode: 'coast', coastHour: 14, coastTimeOfDay: 'day', layers: baseLayers }],
    ['m2', { mode2SubView: '2A', windSubMode: 'valley', valleyHour: 13, valleyTimeOfDay: 'day', layers: baseLayers }],
    ['m2', { mode2SubView: '2A', windSubMode: 'monsoon', monsoonDeltaC: 7, monsoonSeason: 'summer', layers: baseLayers }],
    ['m2', { mode2SubView: '2B', pressureCenterType: 'L', altitudeMode: 'surface', windHemiView: 'nh', latDeg: 15, pressureGradHpa: 1.5, isobarCurvaturePct: 33, frictionCoeff: 0.35, layers: baseLayers }],
    ['m2', { mode2SubView: '2B', pressureCenterType: 'H', altitudeMode: 'geostrophic', windHemiView: 'dual', latDeg: 25, pressureGradHpa: 1.8, isobarCurvaturePct: 0, frictionCoeff: 0, layers: baseLayers }],
    ['m3', { mode3SubView: '3A', omegaScale: 1.0, rotatingEarth: true, monthIndex: 5, layers: baseLayers }],
    ['m3', { mode3SubView: '3B', monthIndex: 5, monsoonStrength: 1.0, layers: baseLayers }],
    ['m4', { mode4SubView: '4A', mode4AProjection: 'globe3d', gyreWindPct: 100, gyreOmegaScale: 1.0, layers: baseLayers }],
    ['m4', { mode4SubView: '4B', oniIndex: 0, layers: baseLayers }],
    ['m4', { mode4SubView: '4C', ekmanLatDeg: -15, ekmanWindDirDeg: 0, layers: baseLayers }],
    ['m4', { mode4SubView: '4D', thcTempC: 3.0, thcSalinityPsu: 35.2, greenlandMeltSv: 0.0, layers: baseLayers }]
  ];
  for (const vm of ['3d', 'diagram']) {
    for (const [fn, st] of cases) {
      const fullSt = { ...st, viewMode: vm, ...(st.mode4SubView === '4A' ? { mode4AProjection: vm === 'diagram' ? 'map2d' : 'globe3d' } : {}) };
      const mc = makeMockCtx();
      if (fn === 'm1') renderMode1Radiation(mc, rect, fullSt, 0.5, { isDark: true });
      else if (fn === 'm2') renderMode2PressureWind(mc, rect, fullSt, 0.016, 0.5, { isDark: true });
      else if (fn === 'm3') renderMode3Circulation3D(mc, rect, fullSt, { yawDeg: 100, pitchDeg: 14, zoom: 1 }, 0.016, 0.5, { isDark: true });
      else renderMode4OceanEnso(mc, rect, fullSt, 0.016, 0.5, { isDark: true }, {});
      const maxRects = st.mode1SubView === '1A' ? 2 : 0;
      assert.ok(mc.log.roundRects <= maxRects, `roundRect leak (${mc.log.roundRects} > ${maxRects}) in ${fn} ${vm} ${JSON.stringify(st.mode1SubView || st.mode2SubView || st.mode3SubView || st.mode4SubView)}`);
      assert.equal(mc.log.nanCoords, 0, `NaN leak in ${fn} ${vm}`);
    }
  }
});

test('Mode 1A system orbit: solar declination invariance & exact 3D projector sync across pitch -65..+65°', () => {
  const tilts = [-23.5, 0, 23.5];
  const pitches = [-65, -55, -30, 0, 30, 55, 65];
  for (const tilt of tilts) {
    for (const pitch of pitches) {
      const g = computeGlobeLightGeometry({
        signedTiltDeg: tilt,
        pitchDeg: pitch,
        sunDir: [1, 0, 0],
        orbitMode: 'system'
      });
      assert.ok(
        Math.abs(g.effectiveDeclinationDeg - tilt) < 1e-9,
        `Effective declination drifted at tilt=${tilt}, pitch=${pitch}: got ${g.effectiveDeclinationDeg}`
      );
      const fb = renderRealWorldGlobe(makeMockCtx(), { x: 0, y: 0, w: 640, h: 480 }, {
        cx: 256,
        cy: 240,
        radiusPx: 140,
        yawDeg: 100,
        pitchDeg: pitch,
        signedTiltDeg: tilt,
        orbitMode: 'system',
        sunDir: [1, 0, 0]
      });
      const subPt = fb.projectLatLon(tilt, 190, 1.0);
      const sysPt = fb.projectSystemPoint(1, 0, 0);
      assert.ok(
        Math.abs(subPt.sx - sysPt.sx) < 1e-6 && Math.abs(subPt.sy - sysPt.sy) < 1e-6,
        `Subsolar projection mismatch at tilt=${tilt}, pitch=${pitch}: ${JSON.stringify(subPt)} vs ${JSON.stringify(sysPt)}`
      );
    }
  }

  // Headless renders of 1A across extreme pitch angles emit 0 NaN and exactly 2 roundRect calls
  const rect = { x: 0, y: 64, w: 960, h: 520 };
  for (const vm of ['3d', 'diagram']) {
    for (const pitch of [-65, -35, 0, 35, 65]) {
      const mc = makeMockCtx();
      renderMode1Radiation(mc, rect, {
        mode1SubView: '1A',
        viewMode: vm,
        monthIndex: 5,
        axialTiltDeg: 23.5,
        probeLatDeg: 15,
        layers: { showSecondaryLabels: true }
      }, 0.5, { isDark: true, earth1APitchDeg: pitch, earth1AYawDeg: 100, earth1AZoom: 1.0 });
      assert.equal(mc.log.roundRects, 2, `1A ${vm} pitch=${pitch} must emit 2 roundRect calls`);
      assert.equal(mc.log.nanCoords, 0, `1A ${vm} pitch=${pitch} must emit 0 NaN coords`);
    }
  }
});



// =========================================================================
// WAVE 3 (v62) REGRESSION & GATE 28 PARITY TESTS
// =========================================================================
test('Wave 3 (v62): syncRangeSliderFills wired in quick-bar & zero nested buttons inside labels', () => {
  const app = fs.readFileSync(path.join(ROOT_DIR, 'js', 'app.js'), 'utf8');
  assert.ok(app.includes('syncRangeSliderFills'), 'app.js must import syncRangeSliderFills');
  assert.ok(app.includes('syncRangeSliderFills(quickBar)'), 'renderQuickBar must invoke syncRangeSliderFills(quickBar)');

  const html = fs.readFileSync(path.join(ROOT_DIR, 'index.html'), 'utf8');
  assert.equal(/<label\b[^>]*>(?:(?!<\/label>)[\s\S])*?<button\b/i.test(html), false, 'No <button> may be nested inside <label>');
  assert.equal(html.includes('ความเค็มพื้นฐาน'), false, 'Forbidden tier word พื้นฐาน must be removed');
  assert.equal(html.includes('ค่าอ้างอิงพื้นฐาน'), false, 'Forbidden tier word พื้นฐาน must be removed');
});

test('Wave 3 (v62): Gate 4 mission evaluator returns completed alongside isComplete', () => {
  const mSrc = fs.readFileSync(path.join(ROOT_DIR, 'js', 'core', 'missions.js'), 'utf8');
  assert.ok(mSrc.includes('completed: isComplete'), 'evaluateMission must return completed alongside isComplete');
});

test('Wave 3 (v62): All glossary entries include formulaLatex & 3D ribbons + SW hardening', () => {
  const scSrc = fs.readFileSync(path.join(ROOT_DIR, 'js', 'core', 'scenarios.js'), 'utf8');
  assert.ok(scSrc.includes('formulaLatex'), 'GLOSSARY_TERMS must include formulaLatex');
  assert.equal(scSrc.includes('ค่าอ้างอิงพื้นฐาน'), false);

  for (const fname of ['diorama-mode1-3d.js', 'diorama-mode2-3d.js', 'diorama-mode3-3d.js']) {
    const src = fs.readFileSync(path.join(ROOT_DIR, 'js', 'render', fname), 'utf8');
    assert.ok(src.includes('createOrbitRibbon3D'), `${fname} must use createOrbitRibbon3D`);
  }

  const sw = fs.readFileSync(path.join(ROOT_DIR, 'sw.js'), 'utf8');
  assert.ok(sw.includes('trajectory-ribbons-3d.js'), 'sw.js must precache trajectory-ribbons-3d.js');
  assert.ok(sw.includes('DEFERRED_WARM_URLS'), 'sw.js must defer large TopoJSON warm-cache');
  assert.ok((sw.match(/Response\.error\(\)/g) || []).length >= 3, 'sw.js must return Response.error() fallback on every fetch branch');
});

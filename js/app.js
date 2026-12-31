/**
 * Atmospheric Circulation & Ocean Currents — Main Application Controller (v12)
 * 8 Interactive Auto-Graded Missions + 10 Contextual Sub-Views + Live Charts,
 * Full-Screen 1B Albedo & 1D Rain-Shadow/Airflow, 2B Cyclone Eyewall & PGF ≈ CF,
 * 3A Biomes/ITCZ Clouds/3D Shell & Jets, 3B Mountain Barriers & RK2 Monsoon,
 * 4A 3D Ekman Spiral, 4B ENSO Zero-Warp Walker, Zero-Idle-GPU on-demand rAF.
 */

import { MONTH_NAMES_TH, SURFACE_ALBEDO_CATALOG } from './core/physics-radiation.js?v=61';
import { getStationClimograph } from './core/climate-data.js?v=61';
import { computeWindForces, radiusKmToCurvaturePct, curvaturePctToRadiusKm } from './core/physics-wind.js?v=61';
import { computeENSOState, oniToTradeWindPct, coupleBjerknesENSO, describeEkmanWindTh, computeThermohalineState } from './core/physics-ocean-enso.js?v=61';
import { DISCOVERY_SCENARIOS, GLOSSARY_TERMS, computeDynamicMechanismSummary, getActiveParamSubview } from './core/scenarios.js?v=61';
import { LAB_MISSIONS, evaluateMission, canUnlockMissionSolve } from './core/missions.js?v=61';
import { drawStaticBackdrop, getDefaultLayerVisibility, resetCanvasOverlayRects } from './render/canvas-labels.js?v=61';
import { renderMode1Radiation, getLastBeamInsetHitBoxes } from './render/mode1-radiation.js?v=61';
import { renderMode2PressureWind } from './render/mode2-pressure-wind.js?v=61';
import { renderMode3Circulation3D } from './render/mode3-circulation3d.js?v=61';
import { renderMode4OceanEnso } from './render/mode4-ocean-enso.js?v=61';
import { renderLiveCharts } from './render/charts.js?v=61';
import { loadGeoData } from '../share/realworld/cartography-engine.js?v=13';
import { disposeGlobeEngine } from '../share/realworld/globe-engine.js?v=13';
import { disposeOceanDioramaEngine } from '../share/realworld/ocean-diorama-engine.js?v=13';
import { disposeStabilityDioramaEngine } from '../share/realworld/stability-diorama-engine.js?v=13';
import { disposeMode1Dioramas3D } from './render/diorama-mode1-3d.js?v=61';
import { disposeMode2Dioramas3D } from './render/diorama-mode2-3d.js?v=61';
import { disposeMode3Dioramas3D } from './render/diorama-mode3-3d.js?v=61';
import { onWebGLContextChange, isWebGLContextLost, registerDprSettleCallback } from '../share/realworld/diorama-core.js?v=13';
import {
  renderOfflineStaticMath,
  renderOfflineMixedHtml,
  renderOfflineTexToHtml
} from '../share/math-core.js?v=13';
import {
  registerLabMissions,
  recordMissionComplete,
  markMissionAssisted,
  clearMissionAssisted,
  isMissionAssisted,
  recordSimInteract,
  bindSimInteractListeners
} from '../share/sim-gamification.js?v=13';

import {
  parseSimBridgeParams,
  buildQuizEmbedUrl,
  stripEmbedParam,
  copyTextToClipboard,
  initBridgeMessenger
} from '../share/sim-bridge.js?v=13';

const LAB_KEY = 'atmospheric-circulation';
const AC_BRIDGE_SCHEMA = {
  validModes: ['mode1', 'mode2', 'mode3', 'mode4', 'charts'],
  subMap: {
    '1A': { mode: 'mode1', subKey: 'mode1SubView' }, '1B': { mode: 'mode1', subKey: 'mode1SubView' },
    '1C': { mode: 'mode1', subKey: 'mode1SubView' }, '1D': { mode: 'mode1', subKey: 'mode1SubView' },
    '2A': { mode: 'mode2', subKey: 'mode2SubView' }, '2B': { mode: 'mode2', subKey: 'mode2SubView' },
    '3A': { mode: 'mode3', subKey: 'mode3SubView' }, '3B': { mode: 'mode3', subKey: 'mode3SubView' },
    '4A': { mode: 'mode4', subKey: 'mode4SubView' }, '4B': { mode: 'mode4', subKey: 'mode4SubView' },
    '4C': { mode: 'mode4', subKey: 'mode4SubView' }, '4D': { mode: 'mode4', subKey: 'mode4SubView' }
  },
  fields: [
    { key: 'latDeg', stateKey: 'latDeg', type: 'number', min: -90, max: 90 },
    { key: 'seasonMonth', stateKey: 'seasonMonth', type: 'number', min: 1, max: 12 },
    { key: 'albedo', stateKey: 'albedo', type: 'number', min: 0.05, max: 0.85 },
    { key: 'altitudeMode', stateKey: 'altitudeMode', type: 'enum', allowed: ['surface', 'geostrophic'] },
    { key: 'pressureCenterType', stateKey: 'pressureCenterType', type: 'enum', allowed: ['L', 'H'] },
    { key: 'frictionCoeff', stateKey: 'frictionCoeff', type: 'number', min: 0, max: 0.8 },
    { key: 'ensoIndex', stateKey: 'ensoIndex', type: 'number', min: -2.5, max: 2.5 },
    { key: 'monsoonSeason', stateKey: 'monsoonSeason', type: 'enum', allowed: ['sw', 'ne', 'transition'] },
    { key: 'coriolisEnabled', stateKey: 'coriolisEnabled', type: 'bool' }
  ]
};

const TIP_KEY = 'ac_tip_dismissed_v1';
const MISSIONS_DONE_KEY = 'ac_missions_done_v1';
const SHOW_ALL_PARAMS_KEY = 'ac_show_all_params_v1';
const SPEEDS = [0.5, 1, 2];

const ADVANCED_KEYS_BY_SUBVIEW = {
  '1A': ['axialTiltDeg', 'zoneOverlay'],
  '1B': ['cloudCoverPct', 'aerosolPct', 'customAlbedo'],
  '1D': ['baseTempC', 'windSpeedMs'],
  '1C': ['atmoLatDeg'],
  '2A': [],
  '2B': ['windHemiView', 'pressureGradHpa', 'isobarCurvaturePct', 'stormRadiusKm', 'frictionCoeff'],
  '3A': ['spinGlobe3D'],
  '3B': ['monsoonStrength'],
  '4A': ['gyreOmegaScale', 'spinOceanGlobe'],
  '4C': ['ekmanWindDirDeg', 'ekmanWindSpeedMs', 'ekmanCamPreset'],
  '4B': ['ensoCamPreset'],
  '4D': ['thcSalinityPsu', 'spinThcGlobe'],
  charts: ['monthIndex', 'axialTiltDeg', 'pressureGradHpa', 'oniIndex']
};

function setBtnActive(btn, active) {
  if (!btn) return;
  const on = Boolean(active);
  btn.classList.toggle('is-active', on);
  btn.classList.toggle('active', on);
  btn.setAttribute('aria-pressed', String(on));
}

const SUB_VIEWS = {
  mode1: [
    { key: '1A', label: 'รังสี & เขต' },
    { key: '1B', label: 'อัลบีโด' },
    { key: '1D', label: 'เงาฝน' },
    { key: '1C', label: 'บรรยากาศ 120 km' }
  ],
  mode2: [
    { key: '2A', label: 'ความร้อน & ชายหาด' },
    { key: '2B', label: 'ไอโซบาร์ & พายุหมุน' }
  ],
  mode3: [
    { key: '3A', label: 'ลูกโลก' },
    { key: '3B', label: 'มรสุมเอเชีย & ไทย' }
  ],
  mode4: [
    { key: '4A', label: 'กระแสน้ำโลก' },
    { key: '4C', label: 'น้ำผุด–น้ำจม' },
    { key: '4B', label: 'แปซิฟิก ENSO' },
    { key: '4D', label: 'สายพานน้ำลึก' }
  ]
};

const DEFAULT_STATE = {
  activeMode: 'mode1',
  mode1SubView: '1A',
  mode2SubView: '2A',
  mode3SubView: '3A',
  mode4SubView: '4A',
  mode4AFocus: 'gyres',
  mode4AProjection: 'globe3d',
  viewMode: '3d',
  spinOceanGlobe: true,
  gyreWindPct: 100,
  gyreOmegaScale: 1.0,
  ekmanWindDirDeg: 0,
  ekmanWindSpeedMs: 10,
  ekmanLatDeg: -15,
  monthIndex: 5,
  axialTiltDeg: 23.5,
  probeLatDeg: 15,
  zoneOverlay: 'latitude',
  surfaceId: 'forest',
  customAlbedo: null,
  solarAltDeg: 62,
  cloudCoverPct: 20,
  aerosolPct: 10,
  mountainHeightKm: 2.5,
  baseRhPct: 78,
  baseTempC: 30,
  windSpeedMs: 10,
  probeAltKm: 28,
  ozonePct: 100,
  atmoLatDeg: 45,
  windSubMode: 'cities',
  tempLeftC: 22,
  tempRightC: 34,
  coastTimeOfDay: 'day',
  coastHour: 14,
  valleyHour: 13,
  valleyTimeOfDay: 'day',
  thcTempC: 3.0,
  thcSalinityPsu: 35.2,
  greenlandMeltSv: 0.0,
  spinThcGlobe: true,
  monsoonSeason: 'summer',
  monsoonDeltaC: 7,
  pressureCenterType: 'L',
  altitudeMode: 'surface',
  windHemiView: 'nh',
  latDeg: 15,
  pressureGradHpa: 1.5,
  stormRadiusKm: 600,
  isobarCurvaturePct: 33,
  lastSurfaceFriction: 0.35,
  frictionCoeff: 0.35,
  omegaScale: 1.0,
  rotatingEarth: true,
  spinGlobe3D: true,
  monsoonStrength: 1.0,
  oniIndex: 0,
  tradeWindPct: 100,
  ekmanCamPreset: 'iso',
  ensoCamPreset: 'iso',
  stationA: 'chiang-mai',
  stationB: 'nakhon-si',
  playing: false,
  speedIdx: 1,
  splitActive: false,
  beamInsetExpanded: false,
  layers: {
    showSecondaryLabels: true,
    showForceVectors: true,
    showCrossSection: true,
    showIsobars: true,
    showStormClouds: true,
    showSurfaceWinds3D: true,
    showUpperWinds3D: true,
    showAtmShell3D: true,
    showGlobeClouds3D: true
  }
};

function formatHour(hr) {
  const norm = ((Number(hr) % 24) + 24) % 24;
  const h = Math.floor(norm);
  const m = Math.round((norm - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function syncThemeColorMeta() {
  const root = document.documentElement;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;
  const isLight = root.getAttribute('data-color-mode') === 'light' && !root.classList.contains('dark');
  meta.setAttribute('content', isLight ? '#f8fafc' : '#060b19');
}

function hitInRect(x, y, r) {
  return Boolean(r && x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
}

function isDarkMode() {
  const root = document.documentElement;
  return root.classList.contains('dark') || root.getAttribute('data-color-mode') === 'dark';
}

export function initAtmosphericApp({ initAuroraSidebar, toggleColorMode }) {
  if (document.documentElement.getAttribute('data-theme') === 'night-vision') {
    document.documentElement.removeAttribute('data-theme');
  }
  renderOfflineStaticMath(document);

  const formatInlineLatex = (str) => String(str == null ? '' : str)
    .replace(/\bPGF\s*=\s*CF\b/g, '$\\mathrm{PGF} = \\mathrm{CF}$')
    .replace(/\bPGF\s*≈\s*CF\b/g, '$\\mathrm{PGF} \\approx \\mathrm{CF}$')
    .replace(/\bkf\s*=\s*([0-9.]+)/g, '$k_f = $1$')
    .replace(/\bFc\s*=\s*0\b/g, '$F_c = 0$')
    .replace(/\br\s*→\s*∞/g, '$r \\to \\infty$')
    .replace(/Γd\s*9\.8/g, '$\\Gamma_d = 9.8$')
    .replace(/Γm\s*5\.5/g, '$\\Gamma_m = 5.5$')
    .replace(/Ω\s*=\s*([0-9.]+)×/g, '$\\Omega = $1\\times$');

  const state = structuredClone(DEFAULT_STATE);
  Object.assign(state.layers, getDefaultLayerVisibility(window.innerWidth, window.innerHeight));
  const camera3d = {
    yawDeg: 100, pitchDeg: 14, zoom: 1.0,
    earth1AYawDeg: 100, earth1APitchDeg: 0, earth1AZoom: 1.0,
    albedoYawDeg: -14, albedoPitchDeg: 18, albedoZoom: 1.0,
    atmoColYawDeg: -18, atmoColPitchDeg: 14, atmoColZoom: 1.0,
    oroYawDeg: -10, oroPitchDeg: 17, oroZoom: 1.0,
    localYawDeg: -14, localPitchDeg: 19, localZoom: 1.0,
    citiesYawDeg: -12, citiesPitchDeg: 19, citiesZoom: 1.0,
    monsoonSecYawDeg: -14, monsoonSecPitchDeg: 20, monsoonSecZoom: 1.0,
    isobarYawDeg: -18, isobarPitchDeg: 35, isobarZoom: 1.0,
    asiaMonsoonYawDeg: 0, asiaMonsoonPitchDeg: 40, asiaMonsoonZoom: 1.0,
    ocean4AYawDeg: 185, ocean4APitchDeg: 12, ocean4AZoom: 1.0,
    thcYawDeg: -28, thcPitchDeg: 20, thcZoom: 1.0,
    ekmanYawDeg: -26, ekmanPitchDeg: 24, ekmanZoom: 1.0,
    ensoYawDeg: -14, ensoPitchDeg: 22, ensoZoom: 1.0
  };

  const ORBIT_CAMERAS = {
    '1A': { y: 'earth1AYawDeg', p: 'earth1APitchDeg', z: 'earth1AZoom', minP: -65, maxP: 65, minZ: 0.75, maxZ: 1.65, wrap: true, def: { earth1AYawDeg: 100, earth1APitchDeg: 0, earth1AZoom: 1.0 } },
    '1B': { y: 'albedoYawDeg', p: 'albedoPitchDeg', z: 'albedoZoom', minP: 4, maxP: 72, minZ: 0.68, maxZ: 1.85, wrap: false, def: { albedoYawDeg: -14, albedoPitchDeg: 18, albedoZoom: 1.0 } },
    '1C': { y: 'atmoColYawDeg', p: 'atmoColPitchDeg', z: 'atmoColZoom', minP: -18, maxP: 58, minZ: 0.68, maxZ: 1.85, wrap: false, def: { atmoColYawDeg: -18, atmoColPitchDeg: 14, atmoColZoom: 1.0 } },
    '1D-3d': { y: 'oroYawDeg', p: 'oroPitchDeg', z: 'oroZoom', minP: 5, maxP: 70, minZ: 0.68, maxZ: 1.85, wrap: false, def: { oroYawDeg: -10, oroPitchDeg: 17, oroZoom: 1.0 } },
    '2A-3d': { y: 'localYawDeg', p: 'localPitchDeg', z: 'localZoom', minP: 4, maxP: 72, minZ: 0.68, maxZ: 1.85, wrap: false, def: { localYawDeg: -14, localPitchDeg: 19, localZoom: 1.0 } },
    '2A-cities': { y: 'citiesYawDeg', p: 'citiesPitchDeg', z: 'citiesZoom', minP: 4, maxP: 72, minZ: 0.68, maxZ: 1.85, wrap: false, def: { citiesYawDeg: -12, citiesPitchDeg: 19, citiesZoom: 1.0 } },
    '2A-monsoon': { y: 'monsoonSecYawDeg', p: 'monsoonSecPitchDeg', z: 'monsoonSecZoom', minP: 4, maxP: 72, minZ: 0.68, maxZ: 1.85, wrap: false, def: { monsoonSecYawDeg: -14, monsoonSecPitchDeg: 20, monsoonSecZoom: 1.0 } },
    '2B': { y: 'isobarYawDeg', p: 'isobarPitchDeg', z: 'isobarZoom', minP: 8, maxP: 78, minZ: 0.68, maxZ: 1.85, wrap: false, def: { isobarYawDeg: -18, isobarPitchDeg: 35, isobarZoom: 1.0 } },
    '3A': { y: 'yawDeg', p: 'pitchDeg', z: 'zoom', minP: -65, maxP: 65, minZ: 0.72, maxZ: 1.85, wrap: true, def: { yawDeg: 100, pitchDeg: 14, zoom: 1.0 } },
    '3B': { y: 'asiaMonsoonYawDeg', p: 'asiaMonsoonPitchDeg', z: 'asiaMonsoonZoom', minP: 10, maxP: 78, minZ: 0.68, maxZ: 1.85, wrap: false, def: { asiaMonsoonYawDeg: 0, asiaMonsoonPitchDeg: 40, asiaMonsoonZoom: 1.0 } },
    '4A': { y: 'ocean4AYawDeg', p: 'ocean4APitchDeg', z: 'ocean4AZoom', minP: -65, maxP: 65, minZ: 0.72, maxZ: 1.85, wrap: true, def: { ocean4AYawDeg: 185, ocean4APitchDeg: 12, ocean4AZoom: 1.0 } },
    '4B': { y: 'ensoYawDeg', p: 'ensoPitchDeg', z: 'ensoZoom', minP: 2, maxP: 72, minZ: 0.68, maxZ: 1.85, wrap: false, def: { ensoYawDeg: -14, ensoPitchDeg: 22, ensoZoom: 1.0 } },
    '4C': { y: 'ekmanYawDeg', p: 'ekmanPitchDeg', z: 'ekmanZoom', minP: 4, maxP: 78, minZ: 0.68, maxZ: 1.85, wrap: false, def: { ekmanYawDeg: -26, ekmanPitchDeg: 24, ekmanZoom: 1.0 } },
    '4D': { y: 'thcYawDeg', p: 'thcPitchDeg', z: 'thcZoom', minP: -65, maxP: 65, minZ: 0.72, maxZ: 1.85, wrap: true, def: { thcYawDeg: -28, thcPitchDeg: 20, thcZoom: 1.0 } }
  };
  let webglFallbackActive = Boolean(isWebGLContextLost());

  // Parse URL query parameters (?embed=1 defaults to Diagram 2D / 0 WebGL contexts)
  const bridgeParsed = parseSimBridgeParams(window.location.search || '', AC_BRIDGE_SCHEMA);
  const urlParams = new URLSearchParams(window.location.search || '');
  const isEmbedUrl = bridgeParsed.isEmbed || document.documentElement.classList.contains('gg-embed-mode');
  if (bridgeParsed.isEmbed) document.documentElement.classList.add('gg-embed-mode');
  Object.assign(state, bridgeParsed.patch);
  const urlView = (urlParams.get('view') || '').toLowerCase();
  if (urlView === '3d') {
    state.viewMode = '3d';
    state.mode4AProjection = 'globe3d';
  } else if (urlView === 'diagram' || urlView === '2d') {
    state.viewMode = 'diagram';
    state.mode4AProjection = 'map2d';
  } else if (isEmbedUrl) {
    state.viewMode = 'diagram';
    state.mode4AProjection = 'map2d';
  }
  const urlMode = urlParams.get('mode');
  if (urlMode && ['mode1', 'mode2', 'mode3', 'mode4', 'charts'].includes(urlMode)) {
    state.activeMode = urlMode;
  }
  const urlSub = urlParams.get('sub');
  if (urlSub) {
    if (['1A', '1B', '1D', '1C'].includes(urlSub)) { state.activeMode = 'mode1'; state.mode1SubView = urlSub; }
    else if (['2A', '2B'].includes(urlSub)) { state.activeMode = 'mode2'; state.mode2SubView = urlSub; }
    else if (['3A', '3B'].includes(urlSub)) { state.activeMode = 'mode3'; state.mode3SubView = urlSub; }
    else if (['4A', '4B', '4C', '4D'].includes(urlSub)) { state.activeMode = 'mode4'; state.mode4SubView = urlSub; }
  }

  function hasDualViewMode(st = state) {
    return st.activeMode === 'mode1' || st.activeMode === 'mode2' || st.activeMode === 'mode3' || st.activeMode === 'mode4';
  }

  function syncViewModeUI() {
    const bar = document.getElementById('acViewModeBar');
    const b3d = document.getElementById('btnViewMode3D');
    const b2d = document.getElementById('btnViewMode2D');
    const bRst = document.getElementById('btnResetCamActive');
    const dual = hasDualViewMode(state);
    // Single View-Mode Switcher: hide top #acViewModeBar whenever Mobile Quick Dock is visible!
    const quickShowsSwitcher = Boolean(
      quickWrap && !quickWrap.hidden && window.innerWidth < 1100 && state.activeMode !== 'charts'
    );
    if (bar) bar.hidden = !dual || quickShowsSwitcher;
    const is3d = !webglFallbackActive && state.viewMode !== 'diagram';
    if (bRst) bRst.hidden = !is3d || !dual || quickShowsSwitcher;
    if (b3d) {
      b3d.disabled = webglFallbackActive;
      b3d.setAttribute('aria-disabled', String(webglFallbackActive));
      setBtnActive(b3d, is3d);
    }
    if (b2d) {
      setBtnActive(b2d, !is3d);
    }
    document.querySelectorAll('[data-m4a-proj]').forEach((b) => {
      const p = b.getAttribute('data-m4a-proj');
      if (p === 'globe3d') {
        b.disabled = webglFallbackActive;
        b.setAttribute('aria-disabled', String(webglFallbackActive));
      }
      setBtnActive(b, p === state.mode4AProjection);
    });
    if (quickBar) {
      quickBar.querySelectorAll('[data-q-view]').forEach((b) => {
        const vm = b.getAttribute('data-q-view');
        if (vm === '3d') {
          b.disabled = webglFallbackActive;
          b.setAttribute('aria-disabled', String(webglFallbackActive));
        }
        setBtnActive(b, (vm === '3d') === is3d);
      });
    }
  }

  function setViewMode(nextMode) {
    const effective = (webglFallbackActive || nextMode === 'diagram') ? 'diagram' : '3d';
    state.viewMode = effective;
    state.mode4AProjection = effective === 'diagram' ? 'map2d' : 'globe3d';
    syncViewModeUI();
    syncCanvasCursor();
    invalidateLayoutCache();
    drawCurrent();
  }

  onWebGLContextChange((ev) => {
    if (ev === 'lost') {
      disposeMode1Dioramas3D();
      disposeMode2Dioramas3D();
      disposeMode3Dioramas3D();
      webglFallbackActive = true;
      state.viewMode = 'diagram';
      state.mode4AProjection = 'map2d';
      const statusEl = document.getElementById('acDockStatus');
      if (statusEl) statusEl.textContent = 'โหมด 2 มิติอัตโนมัติ (อุปกรณ์ไม่รองรับ WebGL)';
      syncViewModeUI();
      syncCanvasCursor();
      drawCurrent();
    } else if (ev === 'restored') {
      disposeMode1Dioramas3D();
      disposeMode2Dioramas3D();
      disposeMode3Dioramas3D();
      webglFallbackActive = false;
      syncViewModeUI();
      drawCurrent();
    }
  });
  registerDprSettleCallback(() => drawCurrent());
  let isDragging3D = false;
  let userClosedMech = false;
  let activeMissionId = null;
  let missionAttemptCount = 0;
  let missionHintViewed = false;
  let missionSolveRevealed = false;
  let showAllParams = false;
  try { showAllParams = localStorage.getItem(SHOW_ALL_PARAMS_KEY) === '1'; } catch { /* ignore */ }
  const validMissionIds = new Set(LAB_MISSIONS.map((m) => m.id));
  const assistedDoneMissions = new Set();
  let completedMissions = new Set();
  try {
    const raw = JSON.parse(localStorage.getItem(MISSIONS_DONE_KEY) || '[]');
    if (Array.isArray(raw)) {
      completedMissions = new Set(raw.filter((id) => typeof id === 'string' && validMissionIds.has(id)));
    }
  } catch { /* ignore storage errors */ }
  const prefersReducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const saveMissionsDone = () => {
    try { localStorage.setItem(MISSIONS_DONE_KEY, JSON.stringify([...completedMissions])); } catch { /* ignore */ }
  };
  const missionHud = document.getElementById('acMissionHud');
  const missionHudBody = document.getElementById('acMissionHudBody');
  const missionHudHint = document.getElementById('acMissionHudHint');
  const missionHudExplain = document.getElementById('acMissionHudExplain');
  const missionSolveBtn = document.getElementById('acMissionSolveBtn');
  const recordMissionAttempt = () => {
    if (!activeMissionId) return;
    missionAttemptCount += 1;
    syncMissionSolveButton();
  };
  const syncMissionSolveButton = (isComplete = false) => {
    if (!missionSolveBtn) return;
    const unlocked = isComplete || canUnlockMissionSolve({ attempts: missionAttemptCount, hintViewed: missionHintViewed });
    missionSolveBtn.disabled = !unlocked;
    missionSolveBtn.title = unlocked
      ? 'จัดตั้งค่าตัวแปรตามเฉลยพร้อมคำอธิบายกลไก'
      : 'ลองปรับตัวแปรอย่างน้อย 1 ครั้ง หรือกดดูคำใบ้ก่อน';
  };

  initAuroraSidebar?.({
    sidebarId: 'controlSidebar',
    toggleBtnId: 'ggSidebarToggleBtn',
    closeBtnId: 'ggSidebarCloseBtn',
    defaultOpenDesktop: true,
    currentLab: 'atmospheric-circulation'
  });
  registerLabMissions(LAB_KEY, LAB_MISSIONS.length);
  bindSimInteractListeners(LAB_KEY);
  syncThemeColorMeta();

  document.getElementById('ggColorModeBtn')?.addEventListener('click', () => {
    toggleColorMode?.();
    syncThemeColorMeta();
    invalidateLayoutCache();
    drawCurrent();
  });

  const guideDialog = document.getElementById('guideDialog');
  document.getElementById('openGuideBtn')?.addEventListener('click', () => guideDialog?.showModal?.());
  guideDialog?.addEventListener('click', (e) => {
    if (e.target === guideDialog) guideDialog.close?.();
  });

  const tipEl = document.getElementById('acFirstTimeTip');
  try {
    if (tipEl && !localStorage.getItem(TIP_KEY)) tipEl.hidden = false;
  } catch {
    if (tipEl) tipEl.hidden = false;
  }
  const dismissTip = () => {
    if (!tipEl || tipEl.hidden) return;
    tipEl.hidden = true;
    try { localStorage.setItem(TIP_KEY, '1'); } catch { /* ignore */ }
  };
  document.getElementById('acTipCloseBtn')?.addEventListener('click', dismissTip);

  const canvas = document.getElementById('acCanvas');
  const ctx = canvas?.getContext('2d');
  const canvasWrap = document.getElementById('acCanvasWrap');
  const mechBar = document.getElementById('acMechanismBar');
  const mechBody = document.getElementById('acMechBody');
  const mechReopenBtn = document.getElementById('acMechReopenBtn');
  const mechSep = document.getElementById('acMechSep');
  const quickWrap = document.getElementById('acQuickWrap');
  const quickBar = document.getElementById('acQuickBar');
  const quickToggleBtn = document.getElementById('acQuickToggleBtn');
  const splitBtn = document.getElementById('acSplitBtn');

  const setSplitActive = (active) => {
    const next = Boolean(active);
    state.splitActive = next;
    if (next && state.beamInsetExpanded) state.beamInsetExpanded = false;
    document.body.classList.toggle('ac-split-active', next);
    splitBtn?.setAttribute('aria-pressed', String(next));
    splitBtn?.classList.toggle('is-active', next);
    if (next && tipEl) tipEl.hidden = true;
    const chartsPanel = document.getElementById('panelCharts');
    if (chartsPanel) {
      chartsPanel.hidden = !next && state.activeMode !== 'charts';
      if (next) chartsPanel.scrollTop = 0;
    }
  };

  const setBeamInsetExpanded = (active) => {
    const next = Boolean(active) && state.activeMode === 'mode1' && state.mode1SubView === '1A';
    if (next) {
      dismissTip();
      if (state.splitActive) setSplitActive(false);
    }
    state.beamInsetExpanded = next;
    invalidateLayoutCache();
    drawCurrent();
  };

  let cachedMetrics = null;
  let animRafId = 0;
  let camRafId = 0;
  let lastTs = 0;
  let lastDrawTs = 0;
  let simTimeSec = 0;

  function scheduleCameraDraw() {
    if (camRafId) return;
    camRafId = requestAnimationFrame(() => {
      camRafId = 0;
      if (state.activeMode === 'charts') return;
      drawFrame(0);
    });
  }

  function invalidateLayoutCache() {
    cachedMetrics = null;
  }

  function getCachedMetrics() {
    if (cachedMetrics) return cachedMetrics;
    const rect = canvasWrap?.getBoundingClientRect() || canvas?.getBoundingClientRect();
    const cRect = canvas?.getBoundingClientRect() || rect;
    const width = Math.max(240, Math.round((rect && rect.width) || window.innerWidth));
    const height = Math.max(220, Math.round((rect && rect.height) || window.innerHeight));
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const isEmbed = document.documentElement.classList.contains('gg-embed-mode');
    const isShort = window.innerHeight <= 540 && window.innerWidth >= 560;
    const topBarEl = document.querySelector('.ac-stage-top');
    const measuredTop = topBarEl ? Math.ceil(topBarEl.getBoundingClientRect().height) + 18 : 64;
    const topSafe = isEmbed ? Math.max(48, measuredTop) : Math.max(isShort ? 50 : 64, measuredTop);
    const mechVisible = Boolean(mechBar && !mechBar.hidden && window.innerWidth >= 1100);
    const is3Zone = window.innerWidth < 1100 && window.innerHeight > 540;
    const qWrapEl = document.getElementById('acQuickWrap');
    const quickH = (!is3Zone && qWrapEl && !qWrapEl.hidden && window.innerWidth < 1100)
      ? Math.ceil(qWrapEl.getBoundingClientRect().height) + 8
      : 0;
    const missionSafe = (missionHud && !missionHud.hidden && window.innerWidth >= 1100)
      ? Math.min(Math.round(height * 0.42), Math.ceil(missionHud.getBoundingClientRect().height) + 20)
      : 0;
    const baseBottomSafe = isShort
      ? 60 + quickH
      : (is3Zone ? 14 : (window.innerWidth < 1100 ? (isEmbed ? 72 : 132) + quickH : (mechVisible ? (state.splitActive ? 148 : 134) : 108)));
    const bottomSafe = Math.max(baseBottomSafe, missionSafe);
    cachedMetrics = {
      width,
      height,
      dpr,
      topSafe,
      bottomSafe,
      originX: cRect ? cRect.left : 0,
      originY: cRect ? cRect.top : 0,
      isDark: isDarkMode()
    };
    return cachedMetrics;
  }

  function isOrbitActive() {
    if (!hasDualViewMode(state) || webglFallbackActive || state.viewMode === 'diagram') return null;
    if (state.activeMode === 'mode1') {
      if (state.mode1SubView === '1A') return '1A';
      if (state.mode1SubView === '1B') return '1B';
      if (state.mode1SubView === '1C') return '1C';
      if (state.mode1SubView === '1D') return '1D-3d';
    }
    if (state.activeMode === 'mode2') {
      if (state.mode2SubView === '2A') {
        if (state.windSubMode === 'coast' || state.windSubMode === 'valley') return '2A-3d';
        if (state.windSubMode === 'monsoon') return '2A-monsoon';
        return '2A-cities';
      }
      if (state.mode2SubView === '2B') return '2B';
    }
    if (state.activeMode === 'mode3') {
      return state.mode3SubView === '3B' ? '3B' : '3A';
    }
    if (state.activeMode === 'mode4') {
      if (state.mode4SubView === '4D') return '4D';
      if (state.mode4SubView === '4C' || (state.mode4SubView === '4A' && state.mode4AFocus === 'ekman')) return '4C';
      if (state.mode4SubView === '4B') return '4B';
      if (state.mode4SubView === '4A' && state.mode4AProjection !== 'map2d') return '4A';
    }
    return null;
  }

  function resetCameraByKey(key) {
    const cfg = ORBIT_CAMERAS[key];
    if (!cfg) return;
    Object.assign(camera3d, cfg.def);
    drawCurrent();
  }

  function syncCanvasCursor() {
    if (!canvas) return;
    canvas.classList.toggle('is-grabbable', Boolean(isOrbitActive()));
  }

  function drawFrame(dtSec = 0) {
    if (!canvas || !ctx || state.activeMode === 'charts') return;
    resetCanvasOverlayRects();
    syncCanvasCursor();
    const m = getCachedMetrics();
    const targetW = Math.round(m.width * m.dpr);
    const targetH = Math.round(m.height * m.dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    ctx.setTransform(m.dpr, 0, 0, m.dpr, 0, 0);
    drawStaticBackdrop(ctx, m.width, m.height, m.isDark, m.dpr);

    const stageRect = {
      x: 0,
      y: m.topSafe,
      w: m.width,
      h: Math.max(160, m.height - m.topSafe - m.bottomSafe)
    };
    const opts = {
      isDark: m.isDark,
      dpr: m.dpr,
      earth1AYawDeg: camera3d.earth1AYawDeg,
      earth1APitchDeg: camera3d.earth1APitchDeg,
      earth1AZoom: camera3d.earth1AZoom,
      camera3d
    };

    if (state.activeMode === 'mode1') {
      renderMode1Radiation(ctx, stageRect, state, simTimeSec, opts);
    } else if (state.activeMode === 'mode2') {
      renderMode2PressureWind(ctx, stageRect, state, dtSec, simTimeSec, opts);
    } else if (state.activeMode === 'mode3') {
      renderMode3Circulation3D(ctx, stageRect, state, camera3d, dtSec, simTimeSec, opts);
    } else if (state.activeMode === 'mode4') {
      renderMode4OceanEnso(ctx, stageRect, state, dtSec, simTimeSec, opts, camera3d);
    }

    window.__ggTelemetry = {
      droppedLabels: 0,
      pillRects: 0,
      allowedCardRects: state.activeMode === 'mode1' && state.mode1SubView === '1A' ? 2 : 0
    };
  }

  function updateDynamicMechanismSummary() {
    const summary = computeDynamicMechanismSummary(state);
    const titleEl = document.getElementById('acMechTitle');
    const bodyEl = document.getElementById('acMechBody');
    if (titleEl) titleEl.textContent = summary.titleTh;
    if (bodyEl) {
      const proseHtml = renderOfflineMixedHtml(formatInlineLatex(summary.bodyTh));
      const fHtml = summary.formulaLatex
        ? ` <span class="ac-mech-formula">${renderOfflineTexToHtml(summary.formulaLatex, false)}</span>`
        : '';
      bodyEl.innerHTML = `${proseHtml}${fHtml}`;
    }
  }

  function syncShowAllParams(persist = false) {
    const chk = document.getElementById('chkShowAllParams');
    if (chk) chk.checked = showAllParams;
    if (persist) {
      try { localStorage.setItem(SHOW_ALL_PARAMS_KEY, showAllParams ? '1' : '0'); } catch { /* ignore */ }
    }
    document.querySelectorAll('.ac-advanced-details').forEach((det) => {
      if (showAllParams) det.open = true;
    });
  }

  function syncAdvancedIndicators() {
    document.querySelectorAll('.ac-advanced-details[data-adv-subview]').forEach((det) => {
      const sv = det.getAttribute('data-adv-subview');
      const keys = ADVANCED_KEYS_BY_SUBVIEW[sv] || [];
      let modified = 0;
      for (const k of keys) {
        if (k === 'customAlbedo') {
          if (state.customAlbedo !== null && state.customAlbedo !== undefined) modified += 1;
        } else if (state[k] !== DEFAULT_STATE[k]) {
          modified += 1;
        }
      }
      const badge = det.querySelector('.ac-adv-badge');
      if (badge) {
        if (modified > 0) {
          badge.hidden = false;
          badge.textContent = `ปรับแล้ว ${modified}`;
        } else {
          badge.hidden = true;
          badge.textContent = '';
        }
      }
    });
  }

  function autoExpandAdvancedForPatch(subview, patch) {
    if (!subview || !patch) return;
    const keys = ADVANCED_KEYS_BY_SUBVIEW[subview] || [];
    if (!keys.some((k) => Object.prototype.hasOwnProperty.call(patch, k))) return;
    const det = document.querySelector(`.ac-advanced-details[data-adv-subview="${subview}"]`);
    if (det) det.open = true;
  }

  function applyAltitudeMode(mode) {
    const prev = state.altitudeMode;
    if (prev === 'surface' && state.frictionCoeff > 0) {
      state.lastSurfaceFriction = state.frictionCoeff;
    }
    state.altitudeMode = mode;
    if (mode === 'geostrophic') {
      state.frictionCoeff = 0;
      state.isobarCurvaturePct = 0;
    } else if (mode === 'upper') {
      state.frictionCoeff = 0;
      if (state.isobarCurvaturePct === 0) {
        state.isobarCurvaturePct = radiusKmToCurvaturePct(state.stormRadiusKm);
      }
    } else if (mode === 'surface') {
      if (state.frictionCoeff === 0) state.frictionCoeff = state.lastSurfaceFriction || 0.35;
      if (state.isobarCurvaturePct === 0) {
        state.isobarCurvaturePct = radiusKmToCurvaturePct(state.stormRadiusKm);
      }
    }
  }

  function applyEnsoCoupling(driver, rawValue) {
    const c = coupleBjerknesENSO({
      oniIndex: driver === 'oni' ? rawValue : state.oniIndex,
      tradeWindPct: driver === 'tradeWind' ? rawValue : state.tradeWindPct,
      driver
    });
    state.oniIndex = c.oniIndex;
    state.tradeWindPct = c.tradeWindPct;
    return c;
  }

  function renderMissionList() {
    const progTxt = document.getElementById('acMissionProgressText');
    const progFill = document.getElementById('acMissionProgressFill');
    const listEl = document.getElementById('acMissionList');
    const doneCount = completedMissions.size;
    if (progTxt) progTxt.textContent = `ภารกิจสำเร็จ ${doneCount}/${LAB_MISSIONS.length}`;
    if (progFill) {
      progFill.style.width = `${Math.round((doneCount / LAB_MISSIONS.length) * 100)}%`;
      progFill.setAttribute('aria-valuenow', String(doneCount));
    }
    if (!listEl) return;
    listEl.innerHTML = LAB_MISSIONS.map((m) => {
      const done = completedMissions.has(m.id);
      const active = activeMissionId === m.id;
      const iconSvg = done
        ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"></polyline></svg>'
        : `<span>${m.number}</span>`;
      return `<button type="button" class="ac-mission-card${active ? ' is-active' : ''}${done ? ' is-done' : ''}" aria-pressed="${String(active)}" data-mission-id="${m.id}">
        <div class="ac-mission-card-body"><strong>${m.titleTh}</strong><span>${m.categoryTh}</span></div>
        <span class="ac-mission-status-icon">${iconSvg}</span>
      </button>`;
    }).join('');
    listEl.querySelectorAll('[data-mission-id]').forEach((btn) => {
      btn.addEventListener('click', () => startMission(btn.getAttribute('data-mission-id')));
    });
  }

  function applyMissionPatch(patch) {
    if (!patch) return;
    const { layers, ...rest } = patch;
    Object.assign(state, rest);
    if (layers) Object.assign(state.layers, layers);
    if (rest.rotatingEarth === false) state.omegaScale = 0;
    else if (rest.rotatingEarth === true && state.omegaScale <= 0.08) state.omegaScale = 1.0;
  }

  function startMission(missionId) {
    const mission = LAB_MISSIONS.find((m) => m.id === missionId);
    if (!mission) return;
    activeMissionId = mission.id;
    missionAttemptCount = 0;
    missionHintViewed = false;
    missionSolveRevealed = false;
    clearMissionAssisted(LAB_KEY, mission.id);
    applyMissionPatch(mission.startPatch);
    autoExpandAdvancedForPatch(mission.subView, mission.startPatch);
    if (mission.mode === 'mode1') state.mode1SubView = mission.subView;
    else if (mission.mode === 'mode2') state.mode2SubView = mission.subView;
    else if (mission.mode === 'mode3') state.mode3SubView = mission.subView;
    else if (mission.mode === 'mode4') state.mode4SubView = mission.subView;
    if (mission.mode !== 'mode1' || mission.subView !== '1A') state.beamInsetExpanded = false;
    if (missionHudHint) { missionHudHint.hidden = true; missionHudHint.innerHTML = renderOfflineMixedHtml(formatInlineLatex(mission.hintTh)); }
    if (missionHudExplain) { missionHudExplain.hidden = true; missionHudExplain.textContent = ''; }
    if (missionHudBody) missionHudBody.hidden = false;
    const tBtn = document.getElementById('acMissionHudToggleBtn');
    if (tBtn) { tBtn.textContent = 'ย่อ'; tBtn.setAttribute('aria-expanded', 'true'); }
    dismissTip();
    if (missionHud) missionHud.hidden = false;
    setMechBarOpen(false);
    syncControlsFromState();
    syncLayerCheckboxes();
    syncMissionSolveButton(false);
    switchMode(mission.mode);
    if (!prefersReducedMotion()) setPlaying(true);
    if (window.innerWidth < 1100) document.getElementById('ggSidebarCloseBtn')?.click();
    if (window.innerHeight <= 400 && !quickWrap?.hidden && missionHudBody) {
      missionHudBody.hidden = true;
      if (tBtn) { tBtn.textContent = 'กาง'; tBtn.setAttribute('aria-expanded', 'false'); }
    }
    syncQuickHudOffset();
    renderMissionList();
    updateActiveMissionHud();
  }

  function updateActiveMissionHud() {
    if (!missionHud || !activeMissionId) return;
    const res = evaluateMission(activeMissionId, state);
    if (!res) return;
    const { mission, criteria, passedCount, totalCount, isComplete } = res;
    const titleEl = document.getElementById('acMissionHudTitle');
    const badgeEl = document.getElementById('acMissionHudBadge');
    const goalEl = document.getElementById('acMissionHudGoal');
    const checksEl = document.getElementById('acMissionHudChecks');
    const nextBtn = document.getElementById('acMissionNextBtn');
    if (titleEl) {
      titleEl.textContent = `${mission.number}. ${mission.titleTh}`;
      titleEl.title = `${mission.number}. ${mission.titleTh}`;
    }
    if (badgeEl) badgeEl.textContent = isComplete ? 'สำเร็จครบทุกขั้นตอน!' : `ขั้นตอนย่อย ${passedCount}/${totalCount}`;
    syncMissionSolveButton(isComplete);
    if (missionSolveRevealed && missionHudExplain && mission.solveExplanationTh) {
      missionHudExplain.hidden = false;
      missionHudExplain.innerHTML = renderOfflineMixedHtml(formatInlineLatex(mission.solveExplanationTh));
    }
    if (goalEl) goalEl.innerHTML = renderOfflineMixedHtml(formatInlineLatex(mission.goalTh));
    if (checksEl) {
      checksEl.innerHTML = criteria.map((c) => `
        <li class="ac-mission-check${c.passed ? ' is-pass' : ''}">
          <span class="ac-mission-check-left">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              ${c.passed ? '<polyline points="20 6 9 17 4 12"></polyline>' : '<circle cx="12" cy="12" r="8"></circle>'}
            </svg>
            <span>${c.labelTh}</span>
          </span>
          <span class="ac-mission-check-val">${c.valueTh}</span>
        </li>
      `).join('');
    }
    if (nextBtn) {
      const idx = LAB_MISSIONS.findIndex((m) => m.id === mission.id);
      nextBtn.hidden = !isComplete || idx < 0 || idx >= LAB_MISSIONS.length - 1;
    }
    if (isComplete) {
      const solvedBySelf = !isMissionAssisted(LAB_KEY, mission.id);
      if (!completedMissions.has(mission.id) || (solvedBySelf && assistedDoneMissions.has(mission.id))) {
        if (solvedBySelf) assistedDoneMissions.delete(mission.id);
        else assistedDoneMissions.add(mission.id);
        completedMissions.add(mission.id);
        saveMissionsDone();
        renderMissionList();
        recordMissionComplete(LAB_KEY, mission.id, { solvedBySelf });
      }
    }
  }

  function drawCurrent() {
    syncReadouts();
    syncAdvancedIndicators();
    updateDynamicMechanismSummary();
    updateActiveMissionHud();
    if (state.activeMode === 'charts') {
      renderLiveCharts(state, isDarkMode());
    } else {
      drawFrame(0);
      if (state.splitActive) renderLiveCharts(state, isDarkMode());
    }
  }

  function stopLoop() {
    if (animRafId) {
      cancelAnimationFrame(animRafId);
      animRafId = 0;
    }
  }

  function startLoop() {
    if (animRafId || !state.playing || state.activeMode === 'charts' || document.hidden) return;
    lastTs = performance.now();
    lastDrawTs = 0;
    animRafId = requestAnimationFrame(tick);
  }

  function tick(ts) {
    animRafId = 0;
    if (!state.playing || state.activeMode === 'charts' || document.hidden) return;
    if (lastDrawTs > 0 && ts - lastDrawTs < 15.5) {
      animRafId = requestAnimationFrame(tick);
      return;
    }
    const dt = Math.min(0.05, Math.max(0, (ts - lastTs) / 1000)) * SPEEDS[state.speedIdx];
    lastTs = ts;
    lastDrawTs = ts;
    simTimeSec += dt;
    if (!isDragging3D) {
      if (state.activeMode === 'mode3' && state.mode3SubView === '3A' && state.omegaScale > 0.08 && state.rotatingEarth !== false && state.spinGlobe3D !== false) {
        camera3d.yawDeg = ((camera3d.yawDeg - dt * 3.5) % 360 + 360) % 360;
      } else if (state.activeMode === 'mode1' && state.mode1SubView === '1A') {
        camera3d.earth1AYawDeg = ((camera3d.earth1AYawDeg - dt * 12) % 360 + 360) % 360;
      } else if (state.activeMode === 'mode4' && state.mode4SubView === '4A' && state.mode4AProjection !== 'map2d' && state.spinOceanGlobe !== false && state.gyreOmegaScale > 0.08) {
        camera3d.ocean4AYawDeg = ((camera3d.ocean4AYawDeg - dt * 2.8) % 360 + 360) % 360;
      } else if (state.activeMode === 'mode4' && state.mode4SubView === '4D' && state.spinThcGlobe !== false) {
        camera3d.thcYawDeg = ((camera3d.thcYawDeg - dt * 3.0) % 360 + 360) % 360;
      }
    }
    drawFrame(dt);
    animRafId = requestAnimationFrame(tick);
  }

  function setPlaying(next) {
    state.playing = Boolean(next);
    const btn = document.getElementById('acPlayBtn');
    const playIcon = document.getElementById('acPlayIcon');
    const pauseIcon = document.getElementById('acPauseIcon');
    const status = document.getElementById('acDockStatus');
    btn?.classList.toggle('is-playing', state.playing);
    btn?.setAttribute('aria-pressed', String(state.playing));
    btn?.setAttribute('aria-label', state.playing ? 'หยุดแอนิเมชัน' : 'เล่นแอนิเมชัน');
    if (playIcon) {
      playIcon.style.display = state.playing ? 'none' : 'block';
      playIcon.setAttribute('aria-hidden', 'true');
    }
    if (pauseIcon) {
      pauseIcon.style.display = state.playing ? 'block' : 'none';
      pauseIcon.setAttribute('aria-hidden', 'true');
    }
    if (status) status.textContent = state.playing ? `กำลังเล่น (${SPEEDS[state.speedIdx]}×)` : 'หยุดนิ่ง';
    if (state.playing) startLoop();
    else stopLoop();
  }

  document.getElementById('acPlayBtn')?.addEventListener('click', () => {
    const willPlay = !state.playing;
    setPlaying(willPlay);
    if (willPlay) recordSimInteract(LAB_KEY, 'run');
  });
  document.getElementById('acSpeedBtn')?.addEventListener('click', (e) => {
    state.speedIdx = (state.speedIdx + 1) % SPEEDS.length;
    e.currentTarget.textContent = `${SPEEDS[state.speedIdx]}×`;
    if (state.playing) {
      const st = document.getElementById('acDockStatus');
      if (st) st.textContent = `กำลังเล่น (${SPEEDS[state.speedIdx]}×)`;
    }
  });

  const syncQuickHudOffset = () => {
    const panel = document.getElementById('panelStage');
    if (!panel) return;
    const h = (quickWrap && !quickWrap.hidden && window.innerWidth < 1100 && window.innerHeight > 540)
      ? Math.round(quickWrap.getBoundingClientRect().height)
      : 0;
    panel.style.setProperty('--ac-quick-h', `${h > 0 ? h + 8 : 0}px`);
  };

  const setMechBarOpen = (open) => {
    if (open && activeMissionId) {
      activeMissionId = null;
      if (missionHud) missionHud.hidden = true;
      renderMissionList();
    }
    if (mechBar) mechBar.hidden = !open;
    if (mechReopenBtn) mechReopenBtn.hidden = open || Boolean(activeMissionId);
    if (mechSep) mechSep.hidden = open || Boolean(activeMissionId);
    if (window.innerWidth < 1100 && open) {
      if (tipEl) tipEl.hidden = true;
      if (quickWrap && !quickWrap.hidden) {
        quickWrap.hidden = true;
        quickToggleBtn?.setAttribute('aria-expanded', 'false');
        quickToggleBtn?.classList.remove('is-active');
      }
    }
    syncViewModeUI();
    renderQuickBar();
    syncQuickHudOffset();
    invalidateLayoutCache();
  };
  setMechBarOpen(window.innerWidth >= 1100 && window.innerHeight > 540);

  document.getElementById('acResetBtn')?.addEventListener('click', () => {
    setPlaying(false);
    setSplitActive(false);
    const keepMode = state.activeMode;
    const keepSub = {
      mode1SubView: state.mode1SubView,
      mode2SubView: state.mode2SubView,
      mode3SubView: state.mode3SubView,
      mode4SubView: state.mode4SubView,
      mode4AFocus: state.mode4AFocus
    };
    Object.assign(state, structuredClone(DEFAULT_STATE), { activeMode: keepMode }, keepSub, { spinGlobe3D: true });
    Object.assign(state.layers, getDefaultLayerVisibility(window.innerWidth, window.innerHeight));
    Object.assign(camera3d, {
      yawDeg: 100, pitchDeg: 14, zoom: 1.0, earth1AYawDeg: 100,
      localYawDeg: -16, localPitchDeg: 22, localZoom: 1.0,
      ocean4AYawDeg: 185, ocean4APitchDeg: 12, ocean4AZoom: 1.0,
      thcYawDeg: 325, thcPitchDeg: 20, thcZoom: 1.0,
      ekmanYawDeg: -26, ekmanPitchDeg: 24, ekmanZoom: 1.0,
      ensoYawDeg: -14, ensoPitchDeg: 22, ensoZoom: 1.0
    });
    const speedBtn = document.getElementById('acSpeedBtn');
    if (speedBtn) speedBtn.textContent = `เร็ว ${SPEEDS[state.speedIdx]}×`;
    activeMissionId = null;
    clearMissionAssisted(LAB_KEY);
    if (missionHud) missionHud.hidden = true;
    renderMissionList();
    setMechBarOpen(!userClosedMech && window.innerWidth >= 1100 && window.innerHeight > 540);
    syncControlsFromState();
    syncLayerCheckboxes();
    syncContextualControls();
    renderSubViewBar();
    invalidateLayoutCache();
    drawCurrent();
  });

  document.getElementById('acMissionHudToggleBtn')?.addEventListener('click', (e) => {
    if (!missionHudBody) return;
    const willHide = !missionHudBody.hidden;
    missionHudBody.hidden = willHide;
    e.currentTarget.textContent = willHide ? 'กาง' : 'ย่อ';
    e.currentTarget.setAttribute('aria-expanded', String(!willHide));
  });
  document.getElementById('acMissionHudCloseBtn')?.addEventListener('click', () => {
    activeMissionId = null;
    clearMissionAssisted(LAB_KEY);
    if (missionHud) missionHud.hidden = true;
    renderMissionList();
    setMechBarOpen(!userClosedMech && window.innerWidth >= 1100 && window.innerHeight > 540);
    drawCurrent();
  });
  document.getElementById('acMissionHintBtn')?.addEventListener('click', () => {
    if (!missionHudHint || !activeMissionId) return;
    const m = LAB_MISSIONS.find((x) => x.id === activeMissionId);
    if (m) missionHudHint.innerHTML = renderOfflineMixedHtml(formatInlineLatex(m.hintTh));
    missionHudHint.hidden = !missionHudHint.hidden;
    if (!missionHudHint.hidden) {
      missionHintViewed = true;
      syncMissionSolveButton(false);
    }
  });
  document.getElementById('acMissionSolveBtn')?.addEventListener('click', () => {
    if (!activeMissionId) return;
    const m = LAB_MISSIONS.find((x) => x.id === activeMissionId);
    if (!m) return;
    const curEval = evaluateMission(activeMissionId, state);
    if (!curEval?.isComplete && !canUnlockMissionSolve({ attempts: missionAttemptCount, hintViewed: missionHintViewed })) return;
    if (!curEval?.isComplete) markMissionAssisted(LAB_KEY, m.id);
    missionSolveRevealed = true;
    applyMissionPatch(m.solvePatch);
    autoExpandAdvancedForPatch(m.subView, m.solvePatch);
    if (m.mode === 'mode1') state.mode1SubView = m.subView;
    else if (m.mode === 'mode2') state.mode2SubView = m.subView;
    else if (m.mode === 'mode3') state.mode3SubView = m.subView;
    else if (m.mode === 'mode4') state.mode4SubView = m.subView;
    if (m.mode !== 'mode1' || m.subView !== '1A') state.beamInsetExpanded = false;
    if (missionHudExplain && m.solveExplanationTh) {
      missionHudExplain.innerHTML = renderOfflineMixedHtml(formatInlineLatex(m.solveExplanationTh));
      missionHudExplain.hidden = false;
    }
    syncControlsFromState();
    syncLayerCheckboxes();
    syncContextualControls();
    switchMode(m.mode);
    if (!prefersReducedMotion()) setPlaying(true);
    renderQuickBar();
    drawCurrent();
  });
  document.getElementById('acMissionNextBtn')?.addEventListener('click', () => {
    const idx = LAB_MISSIONS.findIndex((m) => m.id === activeMissionId);
    if (idx >= 0 && idx < LAB_MISSIONS.length - 1) startMission(LAB_MISSIONS[idx + 1].id);
  });
  document.getElementById('acMissionResetBtn')?.addEventListener('click', () => {
    clearMissionAssisted(LAB_KEY);
    assistedDoneMissions.clear();
    completedMissions.clear();
    saveMissionsDone();
    renderMissionList();
    updateActiveMissionHud();
  });

  document.getElementById('acMechToggleBtn')?.addEventListener('click', (e) => {
    if (!mechBody) return;
    const willHide = !mechBody.hidden;
    mechBody.hidden = willHide;
    e.currentTarget.textContent = willHide ? 'กาง' : 'ย่อ';
    e.currentTarget.setAttribute('aria-expanded', String(!willHide));
  });
  document.getElementById('acMechCloseBtn')?.addEventListener('click', () => {
    userClosedMech = true;
    setMechBarOpen(false);
    drawCurrent();
  });
  mechReopenBtn?.addEventListener('click', () => {
    userClosedMech = false;
    setMechBarOpen(true);
    drawCurrent();
  });

  let quickUserClosed = false;
  const setQuickBarOpen = (open) => {
    const canShow = window.innerWidth < 1100 && state.activeMode !== 'charts';
    const nextOpen = canShow && open;
    if (quickWrap) quickWrap.hidden = !nextOpen;
    if (quickToggleBtn) {
      const isSheetMode = window.innerWidth < 1100 && window.innerHeight > 540;
      const expanded = isSheetMode
        ? Boolean(document.getElementById('controlSidebar')?.classList.contains('is-open'))
        : nextOpen;
      quickToggleBtn.setAttribute('aria-expanded', String(expanded));
      quickToggleBtn.classList.toggle('is-active', expanded);
    }
    if (nextOpen && window.innerHeight <= 400 && missionHud && !missionHud.hidden && missionHudBody) {
      missionHudBody.hidden = true;
      const tBtn = document.getElementById('acMissionHudToggleBtn');
      if (tBtn) { tBtn.textContent = 'กาง'; tBtn.setAttribute('aria-expanded', 'false'); }
    }
    syncViewModeUI();
    renderQuickBar();
    syncQuickHudOffset();
    invalidateLayoutCache();
  };

  const openBottomSheetForParams = () => {
    const sb = document.getElementById('controlSidebar');
    if (!sb) return;
    const isOpen = sb.classList.contains('is-open');
    if (!isOpen) {
      document.getElementById('ggSidebarToggleBtn')?.click();
    }
    const paramsTab = document.querySelector('.ac-sb-tab[data-sb-tab="params"]');
    paramsTab?.click();
    const activeSub = getActiveParamSubview(state);
    const det = document.querySelector(`.ac-advanced-details[data-adv-subview="${activeSub}"]`);
    if (det) det.open = true;
    quickToggleBtn?.setAttribute('aria-expanded', 'true');
  };

  quickToggleBtn?.addEventListener('click', () => {
    if (window.innerWidth < 1100 && window.innerHeight > 540) {
      const sb = document.getElementById('controlSidebar');
      if (sb?.classList.contains('is-open')) {
        document.getElementById('ggSidebarCloseBtn')?.click();
        quickToggleBtn.setAttribute('aria-expanded', 'false');
      } else {
        openBottomSheetForParams();
      }
      return;
    }
    const willOpen = Boolean(quickWrap?.hidden);
    quickUserClosed = !willOpen;
    if (willOpen && window.innerWidth < 1100) setMechBarOpen(false);
    setQuickBarOpen(willOpen);
    if (willOpen) renderQuickBar();
    drawCurrent();
  });

  document.getElementById('acChartsSheetBtn')?.addEventListener('click', () => {
    openBottomSheetForParams();
  });

  document.getElementById('ggSidebarCloseBtn')?.addEventListener('click', () => {
    quickToggleBtn?.setAttribute('aria-expanded', 'false');
  });

  // Mobile bottom-sheet swipe-down-to-close gesture (header/handle + body when scrollTop <= 0)
  (function initBottomSheetSwipeClose() {
    const sb = document.getElementById('controlSidebar');
    if (!sb) return;
    const surface = sb.querySelector('.gg-aurora-surface');
    const bodyEl = sb.querySelector('.gg-sidebar-body');
    const mobileSheetMql = window.matchMedia?.('(max-width: 1099px) and (min-height: 541px)');
    const isSheetMode = () => Boolean(mobileSheetMql ? mobileSheetMql.matches : (window.innerWidth < 1100 && window.innerHeight > 540));

    let tracking = false;
    let draggingSheet = false;
    let startX = 0;
    let startY = 0;
    let startTs = 0;
    let dragY = 0;
    let activePtrId = null;

    const resetDragVisual = () => {
      sb.classList.remove('is-dragging-sheet');
      sb.style.removeProperty('--sheet-drag-y');
    };

    const isInteractiveEl = (target) => (
      target instanceof Element
      && Boolean(target.closest('button, a, input, select, textarea, summary, label.ac-switch-row'))
    );

    const canStartHeaderDrag = (target, clientY) => {
      if (!(target instanceof Element)) return false;
      if (target.closest('button, a, input, select, textarea')) return false;
      if (target.closest('.gg-sidebar-header')) return true;
      if (surface) {
        const sr = surface.getBoundingClientRect();
        if (clientY >= sr.top && clientY <= sr.top + 28) return true;
      }
      return false;
    };

    const beginTracking = (target, clientX, clientY, allowBody) => {
      if (!isSheetMode() || !sb.classList.contains('is-open')) return false;
      if (canStartHeaderDrag(target, clientY)) {
        tracking = true;
      } else if (allowBody && bodyEl && bodyEl.contains(target) && bodyEl.scrollTop <= 0 && !isInteractiveEl(target)) {
        tracking = true;
      } else {
        return false;
      }
      draggingSheet = false;
      startX = clientX;
      startY = clientY;
      startTs = performance.now();
      dragY = 0;
      return true;
    };

    const updateDrag = (clientX, clientY, cancelScroll) => {
      if (!tracking) return;
      const dx = clientX - startX;
      const dy = clientY - startY;
      if (!draggingSheet) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        if (dy > 6 && dy > Math.abs(dx) * 1.15) {
          draggingSheet = true;
          sb.classList.add('is-dragging-sheet');
        } else {
          tracking = false;
          return;
        }
      }
      dragY = Math.max(0, dy);
      sb.style.setProperty('--sheet-drag-y', `${dragY.toFixed(1)}px`);
      cancelScroll?.();
    };

    const finishDrag = () => {
      if (!tracking) return;
      const wasDragging = draggingSheet;
      const elapsed = Math.max(16, performance.now() - startTs);
      const vy = dragY / elapsed;
      const sheetH = surface?.getBoundingClientRect().height || 360;
      tracking = false;
      draggingSheet = false;
      activePtrId = null;

      if (!wasDragging) {
        resetDragVisual();
        return;
      }

      const shouldClose = dragY >= Math.min(84, sheetH * 0.24) || (dragY >= 36 && vy >= 0.45);
      resetDragVisual();
      if (shouldClose && sb.classList.contains('is-open')) {
        document.getElementById('ggSidebarCloseBtn')?.click();
        quickToggleBtn?.setAttribute('aria-expanded', 'false');
      }
      dragY = 0;
    };

    sb.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      beginTracking(e.target, t.clientX, t.clientY, true);
    }, { passive: true });

    sb.addEventListener('touchmove', (e) => {
      if (!tracking || e.touches.length !== 1) return;
      const t = e.touches[0];
      updateDrag(t.clientX, t.clientY, () => {
        if (e.cancelable) e.preventDefault();
      });
    }, { passive: false });

    sb.addEventListener('touchend', finishDrag, { passive: true });
    sb.addEventListener('touchcancel', () => {
      tracking = false;
      draggingSheet = false;
      activePtrId = null;
      dragY = 0;
      resetDragVisual();
    }, { passive: true });

    sb.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      if (beginTracking(e.target, e.clientX, e.clientY, false)) {
        activePtrId = e.pointerId;
        sb.setPointerCapture?.(e.pointerId);
      }
    });

    sb.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || e.pointerId !== activePtrId) return;
      updateDrag(e.clientX, e.clientY, null);
    });

    sb.addEventListener('pointerup', (e) => {
      if (e.pointerType === 'touch' || e.pointerId !== activePtrId) return;
      sb.releasePointerCapture?.(e.pointerId);
      finishDrag();
    });

    sb.addEventListener('pointercancel', (e) => {
      if (e.pointerType === 'touch' || e.pointerId !== activePtrId) return;
      tracking = false;
      draggingSheet = false;
      activePtrId = null;
      dragY = 0;
      resetDragVisual();
    });
  }());

  function renderQuickBar() {
    if (!quickBar || window.innerWidth >= 1100 || state.activeMode === 'charts') return;
    const sub = getActiveParamSubview(state);
    const mName = MONTH_NAMES_TH[state.monthIndex % 12];
    const fmtLat = (v) => (v === 0 ? '0°' : `${Math.abs(v)}°${v > 0 ? 'N' : 'S'}`);
    const btn = (cls, attrs, txt) => `<button type="button" class="ac-quick-btn${cls ? ' is-active active' : ''}" aria-pressed="${cls ? 'true' : 'false'}" ${attrs}>${txt}</button>`;
    const slider = (id, label, min, max, step, val, readout) =>
      `<div class="ac-quick-slider"><label for="${id}">${label}</label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"><span class="ac-val" id="${id}Val">${readout}</span></div>`;

    const dualBtnRow = hasDualViewMode(state)
      ? `<div class="ac-quick-row">${btn(!webglFallbackActive && state.viewMode !== 'diagram', 'data-q-view="3d"', 'จำลอง')}${btn(webglFallbackActive || state.viewMode === 'diagram', 'data-q-view="diagram"', 'Diagram 2 มิติ')}${(!webglFallbackActive && state.viewMode !== 'diagram') ? '<button type="button" class="ac-quick-btn" data-q-resetcam="1" aria-label="รีเซ็ตมุมกล้อง" title="รีเซ็ตมุมกล้อง">รีเซ็ตมุมกล้อง</button>' : ''}</div>`
      : '';
    let html = '';
    if (sub === '1A') {
      html = dualBtnRow + slider('qSlMonth', 'เดือน', 0, 11, 1, state.monthIndex, mName)
        + slider('qSlProbeLat', 'ละติจูด', -90, 90, 1, state.probeLatDeg, fmtLat(state.probeLatDeg));
    } else if (sub === '1B') {
      html = dualBtnRow + slider('qSlSol', 'มุมแสง', 5, 90, 1, state.solarAltDeg, `${state.solarAltDeg}°`)
        + `<div class="ac-quick-row">${btn(state.surfaceId === 'snow', 'data-q-surf="snow"', 'หิมะ')}${btn(state.surfaceId === 'forest', 'data-q-surf="forest"', 'ป่าไม้')}${btn(state.surfaceId === 'desert', 'data-q-surf="desert"', 'ทราย')}${btn(state.surfaceId === 'asphalt', 'data-q-surf="asphalt"', 'เมือง')}${btn(state.surfaceId === 'ocean', 'data-q-surf="ocean"', 'ทะเล')}</div>`;
    } else if (sub === '1D') {
      html = dualBtnRow + slider('qSlMtn', 'ภูเขา', 0.5, 5, 0.1, state.mountainHeightKm, `${state.mountainHeightKm.toFixed(1)} km`)
        + slider('qSlRh', 'RH', 30, 100, 1, state.baseRhPct, `${state.baseRhPct}%`);
    } else if (sub === '1C') {
      html = dualBtnRow + slider('qSlAlt', 'ความสูง', 0, 120, 1, state.probeAltKm, `${state.probeAltKm} km`)
        + slider('qSlOzone', 'โอโซน', 0, 150, 5, state.ozonePct, `${state.ozonePct}%`);
    } else if (sub === '2A') {
      html = dualBtnRow + `<div class="ac-quick-row">${btn(state.windSubMode === 'cities', 'data-q-wind="cities"', '2 เมือง')}${btn(state.windSubMode === 'coast', 'data-q-wind="coast"', 'ชายหาด')}${btn(state.windSubMode === 'valley', 'data-q-wind="valley"', 'หุบเขา')}${btn(state.windSubMode === 'monsoon', 'data-q-wind="monsoon"', 'มรสุม')}</div>`;
      if (state.windSubMode === 'coast') {
        html += slider('qSlCoastHr', 'เวลา', 0, 24, 0.5, state.coastHour, formatHour(state.coastHour));
      } else if (state.windSubMode === 'valley') {
        html += slider('qSlValleyHr', 'เวลา', 0, 24, 0.5, state.valleyHour, formatHour(state.valleyHour));
      } else if (state.windSubMode === 'monsoon') {
        html += slider('qSlMonDt', 'ΔT บก−ทะเล', -20, 14, 1, state.monsoonDeltaC, `${state.monsoonDeltaC >= 0 ? '+' : ''}${state.monsoonDeltaC}°C`);
      } else {
        html += slider('qSlTempR', 'เมือง B', 10, 42, 1, state.tempRightC, `${state.tempRightC}°C`);
      }
    } else if (sub === '2B') {
      const isGeoQ = state.altitudeMode === 'geostrophic';
      html = dualBtnRow + `<div class="ac-quick-row">${btn(!isGeoQ && state.pressureCenterType === 'L', 'data-q-ctr="L"', 'หย่อม L')}${btn(!isGeoQ && state.pressureCenterType === 'H', 'data-q-ctr="H"', 'บริเวณ H')}${btn(state.altitudeMode === 'surface', 'data-q-altm="surface"', 'ผิวพื้น')}${btn(state.altitudeMode === 'upper', 'data-q-altm="upper"', 'ลมบน')}${btn(isGeoQ, 'data-q-altm="geostrophic"', 'PGF = CF')}</div>`
        + slider('qSlWindLat', 'ละติจูด', -60, 60, 1, state.latDeg, state.windHemiView === 'dual' ? `±${Math.max(10, Math.abs(state.latDeg || 20))}°` : fmtLat(state.latDeg));
    } else if (sub === '3A') {
      html = dualBtnRow + slider('qSlOmega', 'อัตราหมุน Ω', 0, 3.0, 0.1, state.omegaScale, `${state.omegaScale.toFixed(1)}×`)
        + slider('qSlMonth3', 'เดือน (ITCZ)', 0, 11, 1, state.monthIndex, mName)
        + `<div class="ac-quick-row">${btn(state.omegaScale <= 0.05, 'data-q-omega="0"', '0×')}${btn(Math.abs(state.omegaScale - 1) < 0.05, 'data-q-omega="1"', '1×')}${btn(Math.abs(state.omegaScale - 3) < 0.05, 'data-q-omega="3"', '3×')}${btn(state.layers.showSurfaceWinds3D !== false && state.layers.showUpperWinds3D === false, 'data-q-w3d="lower"', 'ล่าง')}${btn(state.layers.showSurfaceWinds3D === false && state.layers.showUpperWinds3D !== false, 'data-q-w3d="upper"', 'บน')}${btn(state.layers.showSurfaceWinds3D !== false && state.layers.showUpperWinds3D !== false, 'data-q-w3d="both"', '2 ชั้น')}</div>`;
    } else if (sub === '3B') {
      html = dualBtnRow + slider('qSlMonth3B', 'เดือน', 0, 11, 1, state.monthIndex, mName)
        + `<div class="ac-quick-row">${btn(state.monthIndex === 0, 'data-q-m="0"', 'ม.ค. NE')}${btn(state.monthIndex === 6, 'data-q-m="6"', 'ก.ค. ทิ้งช่วง')}${btn(state.monthIndex === 8, 'data-q-m="8"', 'ก.ย. SW')}</div>`;
    } else if (sub === '4A') {
      html = dualBtnRow + slider('qSlGyreW', 'ลมโลก', 0, 180, 5, state.gyreWindPct, `${state.gyreWindPct}%`);
    } else if (sub === '4C') {
      html = dualBtnRow + `<div class="ac-quick-row">${btn(Number(state.ekmanWindDirDeg) === 0, 'data-q-ekdir="0"', 'ลมใต้ (ขึ้นเหนือ)')}${btn(Number(state.ekmanWindDirDeg) === 180, 'data-q-ekdir="180"', 'ลมเหนือ (ลงใต้)')}</div>`
        + slider('qSlEkLat', 'ละติจูด', -45, 45, 5, state.ekmanLatDeg, fmtLat(state.ekmanLatDeg));
    } else if (sub === '4B') {
      const trPct = oniToTradeWindPct(state.oniIndex);
      html = dualBtnRow + slider('qSlTrade', 'ลมค้า', 15, 185, 1, trPct, `${trPct}%`)
        + slider('qSlOni', 'ONI', -2.5, 2.5, 0.1, state.oniIndex, `${state.oniIndex >= 0 ? '+' : ''}${state.oniIndex.toFixed(1)} °C`);
    } else if (sub === '4D') {
      html = dualBtnRow + slider('qSlMelt', 'กรีนแลนด์', 0, 0.45, 0.01, state.greenlandMeltSv, `${Number(state.greenlandMeltSv).toFixed(2)} Sv`)
        + slider('qSlThcT', 'อุณหภูมิ', -1, 12, 0.5, state.thcTempC, `${Number(state.thcTempC).toFixed(1)}°C`);
    }

    quickBar.innerHTML = html;

    const bindQSlider = (id, key, fmt, onExtra) => {
      quickBar.querySelector(`#${id}`)?.addEventListener('input', (e) => {
        dismissTip();
        recordMissionAttempt();
        const v = Number(e.target.value);
        state[key] = v;
        onExtra?.(v);
        const valEl = quickBar.querySelector(`#${id}Val`);
        if (valEl) valEl.textContent = fmt(v);
        syncControlsFromState({ skipQuickRebuild: true });
        syncContextualControls();
        drawCurrent();
      });
    };
    bindQSlider('qSlMonth', 'monthIndex', (v) => MONTH_NAMES_TH[v % 12], (v) => syncMonthSliders(v));
    bindQSlider('qSlMonth3', 'monthIndex', (v) => MONTH_NAMES_TH[v % 12], (v) => syncMonthSliders(v));
    bindQSlider('qSlTilt', 'axialTiltDeg', (v) => `${v.toFixed(1)}°`);
    bindQSlider('qSlProbeLat', 'probeLatDeg', fmtLat);
    bindQSlider('qSlMonth3B', 'monthIndex', (v) => MONTH_NAMES_TH[v % 12], (v) => syncMonthSliders(v));
    bindQSlider('qSlMonStr', 'monsoonStrength', (v) => `${Math.round(v * 100)}%`);
    bindQSlider('qSlSol', 'solarAltDeg', (v) => `${v}°`);
    bindQSlider('qSlCloud', 'cloudCoverPct', (v) => `${v}%`);
    bindQSlider('qSlAero', 'aerosolPct', (v) => `${v}%`);
    bindQSlider('qSlMtn', 'mountainHeightKm', (v) => `${v.toFixed(1)} km`);
    bindQSlider('qSlRh', 'baseRhPct', (v) => `${v}%`);
    bindQSlider('qSlBaseTemp', 'baseTempC', (v) => `${v}°C`);
    bindQSlider('qSlWind1D', 'windSpeedMs', (v) => `${v} m/s`);
    bindQSlider('qSlAlt', 'probeAltKm', (v) => `${v} km`);
    bindQSlider('qSlOzone', 'ozonePct', (v) => `${v}%`);
    bindQSlider('qSlCoastHr', 'coastHour', formatHour, (v) => { state.coastTimeOfDay = (v >= 8.5 && v <= 19.5) ? 'day' : 'night'; });
    bindQSlider('qSlValleyHr', 'valleyHour', formatHour, (v) => { state.valleyTimeOfDay = (v >= 7.5 && v <= 17.5) ? 'day' : 'night'; });
    bindQSlider('qSlMonDt', 'monsoonDeltaC', (v) => `${v >= 0 ? '+' : ''}${v}°C`, (v) => { state.monsoonSeason = v >= 0 ? 'summer' : 'winter'; });
    bindQSlider('qSlTempL', 'tempLeftC', (v) => `${v}°C`);
    bindQSlider('qSlTempR', 'tempRightC', (v) => `${v}°C`);
    bindQSlider('qSlCurve', 'isobarCurvaturePct', (v) => `${v}%`);
    bindQSlider('qSlRad', 'stormRadiusKm', (v) => `${v} km`);
    bindQSlider('qSlFric', 'frictionCoeff', (v) => v.toFixed(2));
    bindQSlider('qSlMelt', 'greenlandMeltSv', (v) => `${v.toFixed(2)} Sv`);
    bindQSlider('qSlThcT', 'thcTempC', (v) => `${v.toFixed(1)}°C`);
    bindQSlider('qSlOmega', 'omegaScale', (v) => `${v.toFixed(1)}×`, (v) => { state.rotatingEarth = v > 0.08; });
    bindQSlider('qSlWindLat', 'latDeg', (v) => (state.windHemiView === 'dual' ? `±${Math.max(10, Math.abs(v || 20))}°` : fmtLat(v)), (v) => {
      if (state.windHemiView !== 'dual') {
        state.windHemiView = Math.abs(v) < 2 ? '' : (v < 0 ? 'sh' : 'nh');
        quickBar.querySelectorAll('[data-q-hemi]').forEach((b) => {
          const active = b.getAttribute('data-q-hemi') === state.windHemiView;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-pressed', String(active));
        });
      }
    });
    bindQSlider('qSlEkLat', 'ekmanLatDeg', fmtLat);
    bindQSlider('qSlEkDir', 'ekmanWindDirDeg', (v) => `${v}°`);
    bindQSlider('qSlEkSpd', 'ekmanWindSpeedMs', (v) => `${v} m/s`);
    bindQSlider('qSlGyreW', 'gyreWindPct', (v) => `${v}%`);
    bindQSlider('qSlGyreOm', 'gyreOmegaScale', (v) => `${v.toFixed(1)}×`);
    quickBar.querySelector('#qSlTrade')?.addEventListener('input', (e) => {
      dismissTip();
      recordMissionAttempt();
      const c = applyEnsoCoupling('tradeWind', Number(e.target.value));
      const valEl = quickBar.querySelector('#qSlTradeVal');
      if (valEl) valEl.textContent = `${c.tradeWindPct}%`;
      const oniEl = quickBar.querySelector('#qSlOni');
      const oniVal = quickBar.querySelector('#qSlOniVal');
      if (oniEl) oniEl.value = String(c.oniIndex);
      if (oniVal) oniVal.textContent = `${c.oniIndex >= 0 ? '+' : ''}${c.oniIndex.toFixed(1)} °C`;
      syncControlsFromState({ skipQuickRebuild: true });
      drawCurrent();
    });
    bindQSlider('qSlOni', 'oniIndex', (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} °C`, (v) => {
      recordMissionAttempt();
      const c = applyEnsoCoupling('oni', v);
      const tEl = quickBar.querySelector('#qSlTrade');
      const tVal = quickBar.querySelector('#qSlTradeVal');
      if (tEl) tEl.value = String(c.tradeWindPct);
      if (tVal) tVal.textContent = `${c.tradeWindPct}%`;
      quickBar.querySelectorAll('[data-q-oni]').forEach((b) => {
        const target = Number(b.getAttribute('data-q-oni'));
        setBtnActive(b, Math.abs(c.oniIndex - target) < 0.08);
      });
    });

    const onQClick = (sel, fn) => {
      quickBar.querySelectorAll(sel).forEach((el) => {
        el.addEventListener('click', () => {
          dismissTip();
          fn(el);
          syncControlsFromState();
          syncLayerCheckboxes();
          syncContextualControls();
          renderQuickBar();
          invalidateLayoutCache();
          drawCurrent();
        });
      });
    };
    onQClick('[data-q-zone]', (el) => { state.zoneOverlay = el.getAttribute('data-q-zone'); });
    onQClick('[data-q-surf]', (el) => { state.surfaceId = el.getAttribute('data-q-surf'); state.customAlbedo = null; });
    onQClick('[data-q-wind]', (el) => { state.windSubMode = el.getAttribute('data-q-wind'); });
    onQClick('[data-q-tod]', (el) => {
      const d = el.getAttribute('data-q-tod');
      state.coastTimeOfDay = d;
      state.coastHour = d === 'night' ? 2 : 14;
    });
    onQClick('[data-q-mon]', (el) => {
      const m = el.getAttribute('data-q-mon');
      state.monsoonSeason = m;
      state.monsoonDeltaC = m === 'winter' ? -18 : 7;
    });
    onQClick('[data-q-ctr]', (el) => { recordMissionAttempt(); state.pressureCenterType = el.getAttribute('data-q-ctr'); });
    onQClick('[data-q-altm]', (el) => { recordMissionAttempt(); applyAltitudeMode(el.getAttribute('data-q-altm')); });
    onQClick('[data-q-hemi]', (el) => {
      const hv = el.getAttribute('data-q-hemi');
      state.windHemiView = hv;
      const mag = Math.max(10, Math.abs(state.latDeg || 20));
      if (hv === 'nh') state.latDeg = mag;
      else if (hv === 'sh') state.latDeg = -mag;
      else if (Math.abs(state.latDeg) < 10) state.latDeg = 20;
    });
    onQClick('[data-q-l3]', (el) => {
      recordMissionAttempt();
      const k = el.getAttribute('data-q-l3');
      state.layers[k] = !state.layers[k];
    });
    onQClick('[data-q-w3d]', (el) => {
      recordMissionAttempt();
      const m = el.getAttribute('data-q-w3d');
      state.layers.showSurfaceWinds3D = m !== 'upper';
      state.layers.showUpperWinds3D = m !== 'lower';
    });
    onQClick('[data-q-spin]', () => { state.spinGlobe3D = !(state.spinGlobe3D !== false); });
    onQClick('[data-q-omega]', (el) => {
      const val = Number(el.getAttribute('data-q-omega'));
      state.omegaScale = val;
      state.rotatingEarth = val > 0.08;
    });
    onQClick('[data-q-ospin]', () => { state.spinOceanGlobe = !(state.spinOceanGlobe !== false); });
    onQClick('[data-q-m4p]', (el) => {
      const p = el.getAttribute('data-q-m4p');
      state.mode4AProjection = p;
      state.viewMode = p === 'map2d' ? 'diagram' : '3d';
    });
    onQClick('[data-q-view]', (el) => {
      const vm = el.getAttribute('data-q-view');
      state.viewMode = (webglFallbackActive || vm === 'diagram') ? 'diagram' : '3d';
      state.mode4AProjection = state.viewMode === 'diagram' ? 'map2d' : 'globe3d';
    });
    onQClick('[data-q-resetcam]', () => {
      const key = isOrbitActive();
      if (key && ORBIT_CAMERAS[key]) Object.assign(camera3d, ORBIT_CAMERAS[key].def);
    });
    onQClick('[data-q-ekdir]', (el) => { state.ekmanWindDirDeg = Number(el.getAttribute('data-q-ekdir')); });
    onQClick('[data-q-m]', (el) => { state.monthIndex = Number(el.getAttribute('data-q-m')); });
    onQClick('[data-q-oni]', (el) => { state.oniIndex = Number(el.getAttribute('data-q-oni')); });
    syncQuickHudOffset();
    invalidateLayoutCache();
  }

  function syncQuickBarValues() {
    if (!quickBar || quickWrap?.hidden) return;
    const fmtLat = (v) => (v === 0 ? '0°' : `${Math.abs(v)}°${v > 0 ? 'N' : 'S'}`);
    const mName = MONTH_NAMES_TH[state.monthIndex % 12];
    const trPct = oniToTradeWindPct(state.oniIndex);
    const entries = [
      ['qSlMonth', state.monthIndex, mName],
      ['qSlTilt', state.axialTiltDeg, `${state.axialTiltDeg.toFixed(1)}°`],
      ['qSlProbeLat', state.probeLatDeg, fmtLat(state.probeLatDeg)],
      ['qSlSol', state.solarAltDeg, `${state.solarAltDeg}°`],
      ['qSlCloud', state.cloudCoverPct, `${state.cloudCoverPct}%`],
      ['qSlAero', state.aerosolPct, `${state.aerosolPct}%`],
      ['qSlMtn', state.mountainHeightKm, `${state.mountainHeightKm.toFixed(1)} km`],
      ['qSlRh', state.baseRhPct, `${state.baseRhPct}%`],
      ['qSlBaseTemp', state.baseTempC, `${state.baseTempC}°C`],
      ['qSlWind1D', state.windSpeedMs, `${state.windSpeedMs} m/s`],
      ['qSlAlt', state.probeAltKm, `${state.probeAltKm} km`],
      ['qSlOzone', state.ozonePct, `${state.ozonePct}%`],
      ['qSlCoastHr', state.coastHour, formatHour(state.coastHour)],
      ['qSlValleyHr', state.valleyHour, formatHour(state.valleyHour)],
      ['qSlMonDt', state.monsoonDeltaC, `${state.monsoonDeltaC >= 0 ? '+' : ''}${state.monsoonDeltaC}°C`],
      ['qSlTempL', state.tempLeftC, `${state.tempLeftC}°C`],
      ['qSlTempR', state.tempRightC, `${state.tempRightC}°C`],
      ['qSlWindLat', state.latDeg, state.windHemiView === 'dual' ? `±${Math.max(10, Math.abs(state.latDeg || 20))}°` : fmtLat(state.latDeg)],
      ['qSlCurve', state.isobarCurvaturePct, `${state.isobarCurvaturePct}%`],
      ['qSlRad', state.stormRadiusKm, `${state.stormRadiusKm} km`],
      ['qSlFric', state.frictionCoeff, state.frictionCoeff.toFixed(2)],
      ['qSlOmega', state.omegaScale, `${state.omegaScale.toFixed(1)}×`],
      ['qSlMonth3', state.monthIndex, mName],
      ['qSlMonth3B', state.monthIndex, mName],
      ['qSlMonStr', state.monsoonStrength, `${Math.round(state.monsoonStrength * 100)}%`],
      ['qSlEkLat', state.ekmanLatDeg, fmtLat(state.ekmanLatDeg)],
      ['qSlEkDir', state.ekmanWindDirDeg, `${state.ekmanWindDirDeg}°`],
      ['qSlEkSpd', state.ekmanWindSpeedMs, `${state.ekmanWindSpeedMs} m/s`],
      ['qSlGyreW', state.gyreWindPct, `${state.gyreWindPct}%`],
      ['qSlGyreOm', state.gyreOmegaScale, `${state.gyreOmegaScale.toFixed(1)}×`],
      ['qSlTrade', trPct, `${trPct}%`],
      ['qSlOni', state.oniIndex, `${state.oniIndex >= 0 ? '+' : ''}${state.oniIndex.toFixed(1)} °C`],
      ['qSlMelt', state.greenlandMeltSv, `${Number(state.greenlandMeltSv).toFixed(2)} Sv`],
      ['qSlThcT', state.thcTempC, `${Number(state.thcTempC).toFixed(1)}°C`]
    ];
    for (const [id, val, readout] of entries) {
      const inp = quickBar.querySelector(`#${id}`);
      if (inp && document.activeElement !== inp) inp.value = String(val);
      const out = quickBar.querySelector(`#${id}Val`);
      if (out) out.textContent = readout;
    }
  }

  setQuickBarOpen(window.innerWidth < 1100 && window.innerHeight > 540);

  function syncContextualControls() {
    syncViewModeUI();
    const activeSub = getActiveParamSubview(state);
    document.querySelectorAll('.ac-subview-group[data-param-subview]').forEach((grp) => {
      grp.hidden = grp.getAttribute('data-param-subview') !== activeSub;
    });
    document.querySelectorAll('.ac-wind-sub[data-wind-panel]').forEach((p) => {
      p.hidden = p.getAttribute('data-wind-panel') !== (state.windSubMode || 'cities');
    });
    const gyCtrl = document.getElementById('acGyreControls');
    const ekCtrl = document.getElementById('acEkmanControls');
    if (gyCtrl) gyCtrl.hidden = false;
    if (ekCtrl) ekCtrl.hidden = false;

    const is2B = state.activeMode === 'mode2' && state.mode2SubView === '2B';
    const is3A = state.activeMode === 'mode3' && state.mode3SubView === '3A';
    const isGeo = state.altitudeMode === 'geostrophic';
    const isGeoStraight = isGeo || state.isobarCurvaturePct === 0;
    const showCrossToggle = is2B && state.windHemiView !== 'dual' && !isGeoStraight;

    document.querySelectorAll('[data-layer-mode="2B"]').forEach((row) => { row.hidden = !is2B; });
    document.querySelectorAll('[data-layer-mode="2B-cross"]').forEach((row) => { row.hidden = !showCrossToggle; });
    document.querySelectorAll('[data-layer-mode="3A"]').forEach((row) => { row.hidden = !is3A; });

    const rField = document.getElementById('acStormRadiusField');
    const cField = document.getElementById('acIsobarCurveField');
    const cEl = document.getElementById('slIsobarCurve');
    const geoNote = document.getElementById('acGeoLockNote');
    const showRadius = !isGeo && state.isobarCurvaturePct > 0;
    if (rField) rField.hidden = !showRadius;
    if (cField) cField.hidden = false;
    if (cEl) {
      cEl.disabled = isGeo;
      if (cEl.parentElement) cEl.parentElement.style.opacity = isGeo ? '0.52' : '1';
    }
    if (geoNote) {
      geoNote.hidden = !isGeo;
      if (isGeo) {
        geoNote.innerHTML = renderOfflineMixedHtml(
          'ล็อกอัตโนมัติในโหมด $\\mathrm{PGF} = \\mathrm{CF}$: ระดับบนไร้แรงเสียดทานผิวพื้น ($k_f = 0$) และเส้นไอโซบาร์ตรงขนาน (ความโค้ง 0%, $r \\to \\infty$) จึงไม่มีแรงสู่ศูนย์กลาง ($F_c = \\frac{v^2}{r} = 0$)'
        );
      }
    }

    const fricEl = document.getElementById('slFriction');
    const noFric = state.altitudeMode === 'upper' || isGeo;
    if (fricEl) {
      fricEl.disabled = noFric;
      if (fricEl.parentElement) fricEl.parentElement.style.opacity = noFric ? '0.52' : '1';
    }
    document.querySelectorAll('[data-monsoon-month]').forEach((b) => {
      setBtnActive(b, Number(b.getAttribute('data-monsoon-month')) === state.monthIndex);
    });
  }

  function renderSubViewBar() {
    const bar = document.getElementById('acSubViewBar');
    if (!bar) return;
    const defs = SUB_VIEWS[state.activeMode] || [];
    const curSub = getActiveParamSubview(state);
    bar.innerHTML = defs.map((d) => `<button type="button" class="ac-chip-btn${d.key === curSub ? ' is-active' : ''}" aria-pressed="${String(d.key === curSub)}" data-subview="${d.key}">${d.label}</button>`).join('');
    bar.querySelectorAll('[data-subview]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sv = btn.getAttribute('data-subview');
        if (state.activeMode === 'mode1') state.mode1SubView = sv;
        else if (state.activeMode === 'mode2') state.mode2SubView = sv;
        else if (state.activeMode === 'mode3') state.mode3SubView = sv;
        else if (state.activeMode === 'mode4') {
          state.mode4SubView = sv;
          if (sv === '4C') state.mode4AFocus = 'ekman';
          else if (sv === '4A') state.mode4AFocus = 'gyres';
        }
        if (state.activeMode !== 'mode1' || sv !== '1A') state.beamInsetExpanded = false;
        renderSubViewBar();
        syncContextualControls();
        renderQuickBar();
        invalidateLayoutCache();
        drawCurrent();
      });
    });
    invalidateLayoutCache();
  }

  function switchMode(mode) {
    state.activeMode = mode;
    const isCharts = mode === 'charts';
    if (isCharts && state.splitActive) {
      setSplitActive(false);
    }
    if (mode !== 'mode1' && state.beamInsetExpanded) {
      state.beamInsetExpanded = false;
    }
    document.body.classList.toggle('ac-stage-view', !isCharts);
    document.querySelectorAll('.tab-btn[data-mode]').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.getAttribute('data-mode') === mode));
    });

    const stagePanel = document.getElementById('panelStage');
    const chartsPanel = document.getElementById('panelCharts');
    if (stagePanel) stagePanel.hidden = isCharts && !state.splitActive;
    if (chartsPanel) chartsPanel.hidden = !isCharts && !state.splitActive;

    syncContextualControls();
    if (isCharts) {
      setQuickBarOpen(false);
      stopLoop();
      updateDynamicMechanismSummary();
      if (chartsPanel) chartsPanel.scrollTop = 0;
      requestAnimationFrame(() => renderLiveCharts(state, isDarkMode()));
    } else {
      renderSubViewBar();
      setQuickBarOpen(window.innerWidth < 1100 && window.innerHeight > 540 && !quickUserClosed);
      renderQuickBar();
      invalidateLayoutCache();
      requestAnimationFrame(() => drawCurrent());
      if (state.playing) startLoop();
    }
  }

  document.querySelectorAll('.tab-btn[data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => switchMode(btn.getAttribute('data-mode')));
  });

  splitBtn?.addEventListener('click', () => {
    setSplitActive(!state.splitActive);
    invalidateLayoutCache();
    requestAnimationFrame(() => drawCurrent());
  });

  document.querySelectorAll('.ac-sb-tab[data-sb-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-sb-tab');
      document.querySelectorAll('.ac-sb-tab').forEach((b) => {
        const active = b === btn;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-selected', String(active));
      });
      document.querySelectorAll('.ac-sb-pane').forEach((pane) => {
        pane.hidden = pane.getAttribute('data-sb-pane') !== target;
      });
    });
  });

  const dispBtn = document.getElementById('acDisplayBtn');
  const dispPop = document.getElementById('acDisplayPopover');
  const syncWind3DPresetButtons = () => {
    const surf = state.layers.showSurfaceWinds3D !== false;
    const upper = state.layers.showUpperWinds3D !== false;
    const mode = (surf && upper) ? 'both' : (surf ? 'lower' : (upper ? 'upper' : 'none'));
    document.querySelectorAll('[data-wind3d-preset]').forEach((b) => {
      const active = b.getAttribute('data-wind3d-preset') === mode;
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    if (quickBar) {
      quickBar.querySelectorAll('[data-q-w3d]').forEach((b) => {
        const active = b.getAttribute('data-q-w3d') === mode;
        setBtnActive(b, active);
      });
    }
  };
  const syncLayerCheckboxes = () => {
    document.querySelectorAll('[data-layer-sync]').forEach((el) => {
      el.checked = Boolean(state.layers[el.getAttribute('data-layer-sync')]);
    });
    syncWind3DPresetButtons();
  };
  document.querySelectorAll('[data-wind3d-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.getAttribute('data-wind3d-preset');
      if (p === 'lower') {
        state.layers.showSurfaceWinds3D = true;
        state.layers.showUpperWinds3D = false;
      } else if (p === 'upper') {
        state.layers.showSurfaceWinds3D = false;
        state.layers.showUpperWinds3D = true;
      } else {
        state.layers.showSurfaceWinds3D = true;
        state.layers.showUpperWinds3D = true;
      }
      syncLayerCheckboxes();
      renderQuickBar();
      drawCurrent();
    });
  });
  document.querySelectorAll('[data-layer-sync]').forEach((el) => {
    el.addEventListener('change', () => {
      state.layers[el.getAttribute('data-layer-sync')] = el.checked;
      syncLayerCheckboxes();
      renderQuickBar();
      drawCurrent();
    });
  });
  const closeDisplayPopover = ({ restoreFocus = false } = {}) => {
    if (!dispPop || dispPop.hidden) return;
    dispPop.hidden = true;
    dispBtn?.setAttribute('aria-expanded', 'false');
    if (restoreFocus) dispBtn?.focus?.();
  };
  const positionDisplayPopover = () => {
    if (!dispPop || dispPop.hidden) return;
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;
    const popW = Math.min(300, Math.max(200, vw - 24));
    dispPop.style.right = 'auto';
    if (dispBtn) {
      const br = dispBtn.getBoundingClientRect();
      const clampedLeft = Math.max(12, Math.min(vw - popW - 12, br.right - popW));
      const clampedTop = Math.max(52, Math.min(vh - 160, br.bottom + 8));
      dispPop.style.left = `${Math.round(clampedLeft)}px`;
      dispPop.style.top = `${Math.round(clampedTop)}px`;
      dispPop.style.maxHeight = `${Math.max(120, Math.round(vh - clampedTop - 12))}px`;
    } else {
      dispPop.style.left = `${Math.round(Math.max(12, vw - popW - 12))}px`;
    }
  };
  dispBtn?.addEventListener('click', () => {
    if (!dispPop) return;
    const willOpen = dispPop.hidden;
    dispPop.hidden = !willOpen;
    dispBtn.setAttribute('aria-expanded', String(willOpen));
    if (willOpen) {
      positionDisplayPopover();
      const firstFocusable = dispPop.querySelector('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])');
      firstFocusable?.focus?.();
    } else {
      dispBtn.focus?.();
    }
  });
  document.getElementById('acDisplayCloseBtn')?.addEventListener('click', () => closeDisplayPopover({ restoreFocus: true }));
  document.addEventListener('pointerdown', (e) => {
    if (dispPop && !dispPop.hidden && !dispPop.contains(e.target) && !dispBtn?.contains(e.target)) {
      closeDisplayPopover({ restoreFocus: false });
    }
  });
  document.addEventListener('keydown', (e) => {
    const tag = e.target?.tagName?.toLowerCase();
    const isTyping = tag === 'input' || tag === 'select' || tag === 'textarea';
    if (!isTyping && (e.key === 'm' || e.key === 'M') && state.activeMode === 'mode1' && state.mode1SubView === '1A') {
      setBeamInsetExpanded(!state.beamInsetExpanded);
      return;
    }
    if (e.key !== 'Escape') return;
    if (dispPop && !dispPop.hidden) {
      closeDisplayPopover({ restoreFocus: true });
    } else if (state.beamInsetExpanded) {
      setBeamInsetExpanded(false);
    } else if (state.splitActive) {
      setSplitActive(false);
      invalidateLayoutCache();
      requestAnimationFrame(() => drawCurrent());
    }
  });

  const scList = document.getElementById('acScenarioList');
  if (scList) {
    scList.innerHTML = DISCOVERY_SCENARIOS.map((sc) => `
      <button type="button" class="ac-scenario-card" data-scenario-id="${sc.id}">
        <strong>${sc.titleTh}</strong>
        <span>${sc.subtitleTh}</span>
      </button>
    `).join('');
    scList.querySelectorAll('[data-scenario-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const sc = DISCOVERY_SCENARIOS.find((x) => x.id === btn.getAttribute('data-scenario-id'));
        if (!sc) return;
        Object.assign(state, sc.statePatch || {});
        if (sc.statePatch && sc.statePatch.rotatingEarth === false) state.omegaScale = 0;
        else if (sc.statePatch && sc.statePatch.rotatingEarth === true && state.omegaScale <= 0.08) state.omegaScale = 1.0;
        if (sc.mode === 'mode1' && sc.subView) state.mode1SubView = sc.subView;
        if (sc.mode === 'mode2' && sc.subView) state.mode2SubView = sc.subView;
        if (sc.mode === 'mode3' && sc.subView) state.mode3SubView = sc.subView;
        if (sc.mode === 'mode4' && sc.subView) {
          state.mode4SubView = sc.subView;
          if (sc.subView === '4C') state.mode4AFocus = 'ekman';
          else if (sc.subView === '4A') state.mode4AFocus = 'gyres';
        }
        if (sc.mode !== 'mode1' || sc.subView !== '1A') state.beamInsetExpanded = false;
        activeMissionId = null;
        if (missionHud) missionHud.hidden = true;
        autoExpandAdvancedForPatch(sc.subView, sc.statePatch);
        renderMissionList();
        syncControlsFromState();
        syncLayerCheckboxes();
        switchMode(sc.mode);
        if (!prefersReducedMotion()) {
          if (['mode1', 'mode2', 'mode3', 'mode4'].includes(sc.mode)) setPlaying(true);
        }
        if (window.innerWidth < 1100) {
          document.getElementById('ggSidebarCloseBtn')?.click();
          setMechBarOpen(false);
        } else if (!userClosedMech) {
          setMechBarOpen(true);
        }
      });
    });
  }

  const syncMonthSliders = (v) => {
    for (const id of ['slMonth', 'slMonth3', 'slMonth3B', 'slChMonth']) {
      const el = document.getElementById(id);
      if (el) el.value = String(v);
    }
  };
  const bindRange = (id, key, onChange) => {
    document.getElementById(id)?.addEventListener('input', (e) => {
      recordMissionAttempt();
      state[key] = Number(e.target.value);
      onChange?.(state[key]);
      syncControlsFromState({ skipQuickRebuild: true });
      drawCurrent();
    });
  };
  bindRange('slMonth', 'monthIndex', (v) => { syncMonthSliders(v); syncContextualControls(); });
  bindRange('slMonth3', 'monthIndex', (v) => { syncMonthSliders(v); syncContextualControls(); });
  bindRange('slMonth3B', 'monthIndex', (v) => { syncMonthSliders(v); syncContextualControls(); });
  bindRange('slChMonth', 'monthIndex', (v) => { syncMonthSliders(v); syncContextualControls(); });
  bindRange('slTilt', 'axialTiltDeg');
  bindRange('slChTilt', 'axialTiltDeg');
  bindRange('slProbeLat', 'probeLatDeg');
  bindRange('slSolarAlt', 'solarAltDeg');
  bindRange('slCloud', 'cloudCoverPct');
  bindRange('slAerosol', 'aerosolPct');
  bindRange('slMtnH', 'mountainHeightKm');
  bindRange('slBaseRh', 'baseRhPct');
  bindRange('slBaseTemp', 'baseTempC');
  bindRange('slWindSpeed', 'windSpeedMs');
  bindRange('slCustomAlbedo', 'customAlbedo');
  bindRange('slProbeAlt', 'probeAltKm');
  bindRange('slOzonePct', 'ozonePct');
  bindRange('slAtmoLat', 'atmoLatDeg');
  bindRange('slCoastHour', 'coastHour', (v) => { state.coastTimeOfDay = (v >= 8.5 && v <= 19.5) ? 'day' : 'night'; });
  bindRange('slMonsoonDelta', 'monsoonDeltaC', (v) => { state.monsoonSeason = v >= 0 ? 'summer' : 'winter'; });
  bindRange('slTempL', 'tempLeftC');
  bindRange('slTempR', 'tempRightC');
  bindRange('slWindLat', 'latDeg', (v) => {
    if (state.windHemiView !== 'dual') {
      state.windHemiView = Math.abs(v) < 2 ? '' : (v < 0 ? 'sh' : 'nh');
      document.querySelectorAll('[data-hemi-view]').forEach((b) => {
        const active = b.getAttribute('data-hemi-view') === state.windHemiView;
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
    }
    syncContextualControls();
  });
  bindRange('slPGrad', 'pressureGradHpa');
  bindRange('slChPGrad', 'pressureGradHpa');
  bindRange('slStormRadius', 'stormRadiusKm', (v) => {
    if (state.altitudeMode !== 'geostrophic') {
      state.isobarCurvaturePct = radiusKmToCurvaturePct(v);
    }
    syncContextualControls();
  });
  bindRange('slIsobarCurve', 'isobarCurvaturePct', (v) => {
    if (v === 0) {
      state.stormRadiusKm = 2000;
    } else {
      state.stormRadiusKm = curvaturePctToRadiusKm(v);
    }
    syncContextualControls();
  });
  bindRange('slFriction', 'frictionCoeff', (v) => {
    if (state.altitudeMode === 'surface' && v > 0) state.lastSurfaceFriction = v;
  });
  const syncOmegaPresetActive = () => {
    document.querySelectorAll('[data-omega-preset]').forEach((b) => {
      const v = Number(b.getAttribute('data-omega-preset'));
      const on = Math.abs(state.omegaScale - v) < 0.05;
      setBtnActive(b, on);
    });
  };
  bindRange('slOmegaScale', 'omegaScale', (v) => {
    state.rotatingEarth = v > 0.08;
    syncOmegaPresetActive();
    syncContextualControls();
  });
  document.querySelectorAll('[data-omega-preset]').forEach((b) => {
    b.addEventListener('click', () => {
      dismissTip();
      recordMissionAttempt();
      const val = Number(b.getAttribute('data-omega-preset'));
      state.omegaScale = val;
      state.rotatingEarth = val > 0.08;
      syncOmegaPresetActive();
      syncControlsFromState();
      syncContextualControls();
      drawCurrent();
    });
  });
  bindRange('slMonsoonStrength', 'monsoonStrength');
  bindRange('slGyreWind', 'gyreWindPct');
  bindRange('slGyreOmega', 'gyreOmegaScale');
  bindRange('slEkmanLat', 'ekmanLatDeg');
  bindRange('slEkmanWindDir', 'ekmanWindDirDeg');
  bindRange('slEkmanWindSpeed', 'ekmanWindSpeedMs');
  document.getElementById('slTradeWind')?.addEventListener('input', (e) => {
    recordMissionAttempt();
    applyEnsoCoupling('tradeWind', Number(e.target.value));
    syncControlsFromState({ skipQuickRebuild: true });
    drawCurrent();
  });
  const matchesOniPreset = (target, oni) => Math.abs(oni - target) < 0.08;
  const syncOniPresetActive = () => {
    document.querySelectorAll('[data-oni-preset]').forEach((b) => {
      const val = Number(b.getAttribute('data-oni-preset'));
      setBtnActive(b, matchesOniPreset(val, state.oniIndex));
    });
  };
  const syncQuickBarStates = () => {
    if (!quickBar || quickWrap?.hidden) return;
    const isDay = state.coastHour >= 8.5 && state.coastHour <= 19.5;
    const isSum = state.monsoonDeltaC >= 0;
    quickBar.querySelectorAll('[data-q-tod]').forEach((b) => setBtnActive(b, b.getAttribute('data-q-tod') === (isDay ? 'day' : 'night')));
    quickBar.querySelectorAll('[data-q-mon]').forEach((b) => setBtnActive(b, b.getAttribute('data-q-mon') === (isSum ? 'summer' : 'winter')));
    quickBar.querySelectorAll('[data-q-oni]').forEach((b) => setBtnActive(b, matchesOniPreset(Number(b.getAttribute('data-q-oni')), state.oniIndex)));
    quickBar.querySelectorAll('[data-q-omega]').forEach((b) => {
      const v = Number(b.getAttribute('data-q-omega'));
      setBtnActive(b, Math.abs(state.omegaScale - v) < 0.05);
    });
    quickBar.querySelectorAll('[data-q-spin]').forEach((b) => {
      const off = state.omegaScale <= 0.08;
      b.disabled = off;
      b.style.opacity = off ? '0.48' : '1';
      setBtnActive(b, !off && state.spinGlobe3D !== false);
    });
    quickBar.querySelectorAll('[data-q-ospin]').forEach((b) => setBtnActive(b, state.spinOceanGlobe !== false));
    quickBar.querySelectorAll('[data-q-m4p]').forEach((b) => setBtnActive(b, b.getAttribute('data-q-m4p') === (state.mode4AProjection || 'globe3d')));
    quickBar.querySelectorAll('[data-q-ekdir]').forEach((b) => setBtnActive(b, Number(b.getAttribute('data-q-ekdir')) === Number(state.ekmanWindDirDeg)));
    syncWind3DPresetButtons();
  };
  document.getElementById('slOni')?.addEventListener('input', (e) => {
    recordMissionAttempt();
    applyEnsoCoupling('oni', Number(e.target.value));
    syncControlsFromState({ skipQuickRebuild: true });
    drawCurrent();
  });
  document.getElementById('slChOni')?.addEventListener('input', (e) => {
    recordMissionAttempt();
    applyEnsoCoupling('oni', Number(e.target.value));
    syncControlsFromState({ skipQuickRebuild: true });
    drawCurrent();
  });

  document.getElementById('selSurface')?.addEventListener('change', (e) => {
    recordMissionAttempt();
    state.surfaceId = e.target.value;
    state.customAlbedo = null;
    const cat = SURFACE_ALBEDO_CATALOG.find((s) => s.id === state.surfaceId);
    const albEl = document.getElementById('slCustomAlbedo');
    if (albEl && cat) albEl.value = String(cat.albedo);
    renderQuickBar();
    drawCurrent();
  });
  document.getElementById('chkSpinGlobe3D')?.addEventListener('change', (e) => {
    recordMissionAttempt();
    state.spinGlobe3D = e.target.checked;
    renderQuickBar();
    drawCurrent();
  });
  document.getElementById('chkSpinOceanGlobe')?.addEventListener('change', (e) => {
    recordMissionAttempt();
    state.spinOceanGlobe = e.target.checked;
    renderQuickBar();
    drawCurrent();
  });
  document.getElementById('chkSpinThcGlobe')?.addEventListener('change', (e) => {
    recordMissionAttempt();
    state.spinThcGlobe = e.target.checked;
    drawCurrent();
  });
  document.getElementById('slValleyHour')?.addEventListener('input', (e) => {
    recordMissionAttempt();
    state.valleyHour = Number(e.target.value);
    state.valleyTimeOfDay = (state.valleyHour >= 7.5 && state.valleyHour <= 17.5) ? 'day' : 'night';
    syncControlsFromState({ skipQuickRebuild: true });
    drawCurrent();
  });
  document.getElementById('slThcTemp')?.addEventListener('input', (e) => {
    recordMissionAttempt();
    state.thcTempC = Number(e.target.value);
    syncControlsFromState({ skipQuickRebuild: true });
    drawCurrent();
  });
  document.getElementById('slThcSal')?.addEventListener('input', (e) => {
    recordMissionAttempt();
    state.thcSalinityPsu = Number(e.target.value);
    syncControlsFromState({ skipQuickRebuild: true });
    drawCurrent();
  });
  document.getElementById('slGreenlandMelt')?.addEventListener('input', (e) => {
    recordMissionAttempt();
    state.greenlandMeltSv = Number(e.target.value);
    syncControlsFromState({ skipQuickRebuild: true });
    drawCurrent();
  });
  document.getElementById('btnResetCamActive')?.addEventListener('click', () => {
    const key = isOrbitActive();
    if (key) resetCameraByKey(key);
  });
  document.getElementById('btnResetCam1A')?.addEventListener('click', () => resetCameraByKey('1A'));
  document.getElementById('btnResetCam1B')?.addEventListener('click', () => resetCameraByKey('1B'));
  document.getElementById('btnResetCam1C')?.addEventListener('click', () => resetCameraByKey('1C'));
  document.getElementById('btnResetCam1D')?.addEventListener('click', () => resetCameraByKey('1D-3d'));
  document.getElementById('btnViewMode3D')?.addEventListener('click', () => setViewMode('3d'));
  document.getElementById('btnViewMode2D')?.addEventListener('click', () => setViewMode('diagram'));
  document.getElementById('btnResetCam2A')?.addEventListener('click', () => resetCameraByKey('2A-3d'));
  document.getElementById('btnResetCam2ACoast')?.addEventListener('click', () => resetCameraByKey('2A-3d'));
  document.getElementById('btnResetCam2ACities')?.addEventListener('click', () => resetCameraByKey('2A-cities'));
  document.getElementById('btnResetCam2AMonsoon')?.addEventListener('click', () => resetCameraByKey('2A-monsoon'));
  document.getElementById('btnResetCam2B')?.addEventListener('click', () => resetCameraByKey('2B'));
  document.getElementById('btnResetCam3B')?.addEventListener('click', () => resetCameraByKey('3B'));
  document.getElementById('btnResetCam4D')?.addEventListener('click', () => resetCameraByKey('4D'));
  document.getElementById('selStationA')?.addEventListener('change', (e) => { recordMissionAttempt(); state.stationA = e.target.value; drawCurrent(); });
  document.getElementById('selStationB')?.addEventListener('change', (e) => { recordMissionAttempt(); state.stationB = e.target.value; drawCurrent(); });
  document.getElementById('btnResetCam3D')?.addEventListener('click', () => {
    Object.assign(camera3d, { yawDeg: 100, pitchDeg: 14, zoom: 1.0, earth1AYawDeg: 100 });
    drawCurrent();
  });
  document.getElementById('btnResetCam4A')?.addEventListener('click', () => {
    Object.assign(camera3d, { ocean4AYawDeg: 185, ocean4APitchDeg: 12, ocean4AZoom: 1.0 });
    drawCurrent();
  });
  document.getElementById('chkShowAllParams')?.addEventListener('change', (e) => {
    showAllParams = e.target.checked;
    syncShowAllParams(true);
  });
  document.getElementById('btnResetCam4C')?.addEventListener('click', () => {
    Object.assign(camera3d, { ekmanYawDeg: -26, ekmanPitchDeg: 24, ekmanZoom: 1.0 });
    state.ekmanCamPreset = 'iso';
    document.querySelectorAll('[data-ekman-cam]').forEach((b) => setBtnActive(b, b.getAttribute('data-ekman-cam') === 'iso'));
    drawCurrent();
  });
  document.getElementById('btnResetCam4B')?.addEventListener('click', () => {
    Object.assign(camera3d, { ensoYawDeg: -14, ensoPitchDeg: 22, ensoZoom: 1.0 });
    state.ensoCamPreset = 'iso';
    document.querySelectorAll('[data-enso-cam]').forEach((b) => setBtnActive(b, b.getAttribute('data-enso-cam') === 'iso'));
    drawCurrent();
  });
  document.querySelectorAll('[data-ekman-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-ekman-cam');
      state.ekmanCamPreset = mode;
      if (mode === 'top') Object.assign(camera3d, { ekmanYawDeg: 0, ekmanPitchDeg: 74, ekmanZoom: 1.02 });
      else if (mode === 'side') Object.assign(camera3d, { ekmanYawDeg: 0, ekmanPitchDeg: 7, ekmanZoom: 1.05 });
      else Object.assign(camera3d, { ekmanYawDeg: -26, ekmanPitchDeg: 24, ekmanZoom: 1.0 });
      document.querySelectorAll('[data-ekman-cam]').forEach((b) => setBtnActive(b, b === btn));
      drawCurrent();
    });
  });
  document.querySelectorAll('[data-enso-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-enso-cam');
      state.ensoCamPreset = mode;
      if (mode === 'top') Object.assign(camera3d, { ensoYawDeg: 0, ensoPitchDeg: 68, ensoZoom: 1.0 });
      else if (mode === 'side') Object.assign(camera3d, { ensoYawDeg: 0, ensoPitchDeg: 5, ensoZoom: 1.05 });
      else Object.assign(camera3d, { ensoYawDeg: -14, ensoPitchDeg: 22, ensoZoom: 1.0 });
      document.querySelectorAll('[data-enso-cam]').forEach((b) => setBtnActive(b, b === btn));
      drawCurrent();
    });
  });

  document.querySelectorAll('[data-monsoon-month]').forEach((btn) => {
    btn.addEventListener('click', () => {
      recordMissionAttempt();
      state.monthIndex = Number(btn.getAttribute('data-monsoon-month'));
      syncMonthSliders(state.monthIndex);
      syncContextualControls();
      renderQuickBar();
      drawCurrent();
    });
  });

  document.querySelectorAll('[data-oni-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      recordMissionAttempt();
      applyEnsoCoupling('oni', Number(btn.getAttribute('data-oni-preset')));
      syncControlsFromState();
      renderQuickBar();
      drawCurrent();
    });
  });

  const bindSeg = (attr, stateKey, onAfter) => {
    document.querySelectorAll(`[${attr}]`).forEach((btn) => {
      btn.addEventListener('click', () => {
        recordMissionAttempt();
        const raw = btn.getAttribute(attr);
        if (stateKey === 'altitudeMode') {
          applyAltitudeMode(raw);
        } else {
          state[stateKey] = attr === 'data-ekman-wind' ? Number(raw) : raw;
        }
        document.querySelectorAll(`[${attr}]`).forEach((b) => setBtnActive(b, b === btn));
        onAfter?.();
        syncControlsFromState();
        renderQuickBar();
        drawCurrent();
      });
    });
  };
  bindSeg('data-zone-overlay', 'zoneOverlay');
  bindSeg('data-wind-sub', 'windSubMode', syncContextualControls);
  bindSeg('data-coast-tod', 'coastTimeOfDay', () => { state.coastHour = state.coastTimeOfDay === 'night' ? 2 : 14; });
  bindSeg('data-valley-tod', 'valleyTimeOfDay', () => { state.valleyHour = state.valleyTimeOfDay === 'night' ? 4 : 13; });
  bindSeg('data-monsoon', 'monsoonSeason', () => { state.monsoonDeltaC = state.monsoonSeason === 'winter' ? -18 : 7; });
  bindSeg('data-center-type', 'pressureCenterType');
  bindSeg('data-alt-mode', 'altitudeMode', syncContextualControls);
  bindSeg('data-hemi-view', 'windHemiView', () => {
    const mag = Math.max(10, Math.abs(state.latDeg || 20));
    if (state.windHemiView === 'nh') state.latDeg = mag;
    else if (state.windHemiView === 'sh') state.latDeg = -mag;
    else if (Math.abs(state.latDeg) < 10) state.latDeg = 20;
    syncContextualControls();
  });
  bindSeg('data-m4a-proj', 'mode4AProjection', () => {
    state.viewMode = state.mode4AProjection === 'map2d' ? 'diagram' : '3d';
    syncViewModeUI();
    syncCanvasCursor();
  });
  bindSeg('data-ekman-wind', 'ekmanWindDirDeg');

  function syncControlsFromState({ skipQuickRebuild = false } = {}) {
    const setVal = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = String(v); };
    syncMonthSliders(state.monthIndex);
    setVal('slTilt', state.axialTiltDeg);
    setVal('slChTilt', state.axialTiltDeg);
    setVal('slProbeLat', state.probeLatDeg);
    setVal('selSurface', state.surfaceId);
    setVal('slSolarAlt', state.solarAltDeg);
    setVal('slCloud', state.cloudCoverPct);
    setVal('slAerosol', state.aerosolPct);
    setVal('slMtnH', state.mountainHeightKm);
    setVal('slBaseRh', state.baseRhPct);
    setVal('slBaseTemp', state.baseTempC);
    setVal('slWindSpeed', state.windSpeedMs);
    const catAlb = SURFACE_ALBEDO_CATALOG.find((s) => s.id === state.surfaceId)?.albedo ?? 0.16;
    setVal('slCustomAlbedo', state.customAlbedo ?? catAlb);
    setVal('slProbeAlt', state.probeAltKm);
    setVal('slOzonePct', state.ozonePct);
    setVal('slAtmoLat', state.atmoLatDeg);
    setVal('slCoastHour', state.coastHour);
    setVal('slValleyHour', state.valleyHour);
    setVal('slThcTemp', state.thcTempC);
    setVal('slThcSal', state.thcSalinityPsu);
    setVal('slGreenlandMelt', state.greenlandMeltSv);
    setVal('slMonsoonDelta', state.monsoonDeltaC);
    setVal('slTempL', state.tempLeftC);
    setVal('slTempR', state.tempRightC);
    setVal('slWindLat', state.latDeg);
    setVal('slPGrad', state.pressureGradHpa);
    setVal('slChPGrad', state.pressureGradHpa);
    setVal('slStormRadius', state.stormRadiusKm);
    setVal('slIsobarCurve', state.isobarCurvaturePct);
    setVal('slFriction', state.frictionCoeff);
    setVal('slOmegaScale', state.omegaScale);
    setVal('slMonsoonStrength', state.monsoonStrength);
    setVal('slGyreWind', state.gyreWindPct);
    setVal('slGyreOmega', state.gyreOmegaScale);
    setVal('slEkmanLat', state.ekmanLatDeg);
    setVal('slEkmanWindDir', state.ekmanWindDirDeg);
    setVal('slEkmanWindSpeed', state.ekmanWindSpeedMs);
    setVal('slTradeWind', oniToTradeWindPct(state.oniIndex));
    setVal('slOni', state.oniIndex);
    setVal('slChOni', state.oniIndex);
    setVal('selStationA', state.stationA);
    setVal('selStationB', state.stationB);

    const chkSpin = document.getElementById('chkSpinGlobe3D');
    if (chkSpin) {
      chkSpin.checked = state.spinGlobe3D !== false;
      chkSpin.disabled = state.omegaScale <= 0.08;
      if (chkSpin.parentElement) chkSpin.parentElement.style.opacity = state.omegaScale <= 0.08 ? '0.52' : '1';
    }
    const chkSpinOcean = document.getElementById('chkSpinOceanGlobe');
    if (chkSpinOcean) chkSpinOcean.checked = state.spinOceanGlobe !== false;
    const chkSpinThc = document.getElementById('chkSpinThcGlobe');
    if (chkSpinThc) chkSpinThc.checked = state.spinThcGlobe !== false;
    const setActiveAttr = (attr, key) => {
      document.querySelectorAll(`[${attr}]`).forEach((b) => {
        setBtnActive(b, String(b.getAttribute(attr)) === String(state[key]));
      });
    };
    for (const [attr, key] of [
      ['data-zone-overlay', 'zoneOverlay'],
      ['data-wind-sub', 'windSubMode'],
      ['data-coast-tod', 'coastTimeOfDay'],
      ['data-valley-tod', 'valleyTimeOfDay'],
      ['data-monsoon', 'monsoonSeason'],
      ['data-center-type', 'pressureCenterType'],
      ['data-alt-mode', 'altitudeMode'],
      ['data-hemi-view', 'windHemiView'],
      ['data-m4a-proj', 'mode4AProjection'],
      ['data-ekman-wind', 'ekmanWindDirDeg'],
      ['data-ekman-cam', 'ekmanCamPreset'],
      ['data-enso-cam', 'ensoCamPreset']
    ]) {
      setActiveAttr(attr, key);
    }
    // In geostrophic (PGF = CF) straight-isobar mode, never leave H/L dome/basin highlighted active
    const isGeoActive = state.altitudeMode === 'geostrophic';
    document.querySelectorAll('[data-center-type]').forEach((b) => {
      if (isGeoActive) setBtnActive(b, false);
      b.style.opacity = isGeoActive ? '0.62' : '1';
    });
    syncOmegaPresetActive();
    syncOniPresetActive();
    syncQuickBarStates();
    syncQuickBarValues();
    if (!skipQuickRebuild && !quickWrap?.hidden && !quickBar?.contains(document.activeElement)) {
      renderQuickBar();
    }
  }

  function syncReadouts() {
    const setTxt = (id, t) => { const el = document.getElementById(id); if (el) el.textContent = t; };
    const mName = MONTH_NAMES_TH[state.monthIndex % 12];
    setTxt('slMonthVal', mName);
    setTxt('slMonth3Val', mName);
    setTxt('slMonth3BVal', mName);
    setTxt('slChMonthVal', mName);
    setTxt('slTiltVal', `${state.axialTiltDeg.toFixed(1)}°`);
    setTxt('slChTiltVal', `${state.axialTiltDeg.toFixed(1)}°`);
    setTxt('slProbeLatVal', state.probeLatDeg === 0 ? '0°' : `${Math.abs(state.probeLatDeg)}°${state.probeLatDeg > 0 ? 'N' : 'S'}`);
    setTxt('slSolarAltVal', `${state.solarAltDeg}°`);
    setTxt('slCloudVal', `${state.cloudCoverPct}%`);
    setTxt('slAerosolVal', `${state.aerosolPct}%`);
    setTxt('slMtnHVal', `${state.mountainHeightKm.toFixed(1)} km`);
    setTxt('slBaseRhVal', `${state.baseRhPct}%`);
    setTxt('slBaseTempVal', `${state.baseTempC}°C`);
    setTxt('slWindSpeedVal', `${state.windSpeedMs} m/s`);
    const catAlb = SURFACE_ALBEDO_CATALOG.find((s) => s.id === state.surfaceId)?.albedo ?? 0.16;
    setTxt('slCustomAlbedoVal', `${(state.customAlbedo ?? catAlb).toFixed(2)}`);
    setTxt('slProbeAltVal', `${state.probeAltKm} km`);
    setTxt('slOzonePctVal', `${state.ozonePct}%`);
    setTxt('slAtmoLatVal', `${state.atmoLatDeg}°`);
    setTxt('slCoastHourVal', formatHour(state.coastHour));
    setTxt('slValleyHourVal', formatHour(state.valleyHour));
    setTxt('slThcTempVal', `${Number(state.thcTempC).toFixed(1)}°C`);
    setTxt('slThcSalVal', `${Number(state.thcSalinityPsu).toFixed(1)} psu`);
    setTxt('slGreenlandMeltVal', `${Number(state.greenlandMeltSv).toFixed(2)} Sv`);
    const thcInfo = computeThermohalineState({
      northAtlTempC: state.thcTempC ?? 3.0,
      northAtlSalinityPsu: state.thcSalinityPsu ?? 35.2,
      greenlandMeltSv: state.greenlandMeltSv ?? 0.0
    });
    setTxt('acThcSummary', `${thcInfo.regimeTh} — ${thcInfo.summaryTh}`);
    setTxt('slMonsoonDeltaVal', `${state.monsoonDeltaC >= 0 ? '+' : ''}${state.monsoonDeltaC}°C`);
    setTxt('slTempLVal', `${state.tempLeftC}°C`);
    setTxt('slTempRVal', `${state.tempRightC}°C`);
    setTxt('slWindLatVal', state.windHemiView === 'dual'
      ? `±${Math.max(10, Math.abs(state.latDeg || 20))}°`
      : (state.latDeg === 0 ? '0°' : `${Math.abs(state.latDeg)}°${state.latDeg > 0 ? 'N' : 'S'}`));
    setTxt('slPGradVal', state.pressureGradHpa.toFixed(1));
    setTxt('slChPGradVal', state.pressureGradHpa.toFixed(1));
    const fs2B = (state.activeMode === 'mode2' && state.mode2SubView === '2B')
      ? computeWindForces({
          pressureCenterType: state.pressureCenterType || 'L',
          pressureGradHpaPer100Km: state.pressureGradHpa ?? 1.5,
          latDeg: state.latDeg ?? 15,
          altitudeMode: state.altitudeMode || 'surface',
          frictionCoeff: state.frictionCoeff ?? 0.35,
          radiusKm: state.stormRadiusKm ?? 600,
          isobarCurvaturePct: state.isobarCurvaturePct ?? 0
        })
      : null;
    setTxt('slStormRadiusVal', fs2B?.radiusClampedForH
      ? `${state.stormRadiusKm} km (ใช้จริง ${fs2B.radiusKm} km ขั้นต่ำ H)`
      : (state.altitudeMode === 'geostrophic' || state.isobarCurvaturePct === 0 ? '∞ (เส้นตรง)' : `${state.stormRadiusKm} km`));
    setTxt('slIsobarCurveVal', state.altitudeMode === 'geostrophic' ? '0% (ล็อก)' : `${state.isobarCurvaturePct}%`);
    setTxt('slFrictionVal', state.altitudeMode === 'geostrophic'
      ? '0.00 (ล็อก PGF = CF)'
      : (state.altitudeMode === 'upper' ? '0.00 (ลมระดับบน)' : state.frictionCoeff.toFixed(2)));
    setTxt('slOmegaScaleVal', `${state.omegaScale.toFixed(1)}×`);
    setTxt('slMonsoonStrengthVal', `${Math.round(state.monsoonStrength * 100)}%`);
    setTxt('slGyreWindVal', `${state.gyreWindPct}%`);
    setTxt('slGyreOmegaVal', `${state.gyreOmegaScale.toFixed(1)}×`);
    setTxt('slEkmanLatVal', state.ekmanLatDeg === 0 ? '0°' : `${Math.abs(state.ekmanLatDeg)}°${state.ekmanLatDeg > 0 ? 'N' : 'S'}`);
    setTxt('slEkmanWindDirVal', `${state.ekmanWindDirDeg}°`);
    setTxt('slEkmanWindSpeedVal', `${state.ekmanWindSpeedMs} m/s`);
    setTxt('slTradeWindVal', `${oniToTradeWindPct(state.oniIndex)}%`);
    setTxt('slOniVal', `${state.oniIndex >= 0 ? '+' : ''}${state.oniIndex.toFixed(1)} °C`);
    setTxt('slChOniVal', `${state.oniIndex >= 0 ? '+' : ''}${state.oniIndex.toFixed(1)} °C`);
    const enso = computeENSOState(state.oniIndex);
    setTxt('acEnsoSummary', `${enso.nameTh} — ${enso.thaiRainImpactTh}`);
    const stA = getStationClimograph(state.stationA);
    const stB = getStationClimograph(state.stationB);
    setTxt('acClimoATitle', `แผนภูมิภูมิอากาศ: ${stA.nameTh} (${stA.koppen})`);
    setTxt('acClimoBTitle', `แผนภูมิภูมิอากาศ: ${stB.nameTh} (${stB.koppen})`);
    const termA = document.getElementById('acClimoATermBtn');
    const termB = document.getElementById('acClimoBTermBtn');
    if (termA) termA.setAttribute('data-term', stA.koppen);
    if (termB) termB.setAttribute('data-term', stB.koppen);
    document.getElementById('acChartClimoA')?.setAttribute('aria-label', `แผนภูมิภูมิอากาศ: ${stA.nameTh} (${stA.koppen})`);
    document.getElementById('acChartClimoB')?.setAttribute('aria-label', `แผนภูมิภูมิอากาศ: ${stB.nameTh} (${stB.koppen})`);
    setTxt('acClimoBSub', stB.summaryTh);
    setTxt('acCircChartSub', state.omegaScale > 0.08
      ? `เส้นน้ำเงิน = Ω ${state.omegaScale.toFixed(1)}× • เขียว = ฝน • เส้นประ = 1 เซลล์`
      : 'เส้นน้ำเงิน = โลกไม่หมุน (1 เซลล์ ทับเส้นประอ้างอิง)');
  }

  if (canvas) {
    const activePtrs = new Map();
    let lastPinchDist = null;
    let dragging = false;
    let downOnInset = false;
    let movedDist = 0;
    let lx = 0;
    let ly = 0;
    let canvasOrigin = { x: 0, y: 0 };

    canvas.addEventListener('pointerdown', (e) => {
      dismissTip();
      const orbit = isOrbitActive();
      const in1A = orbit === '1A';
      if (!orbit) return;
      if (e.pointerType !== 'mouse' && e.clientX <= 24) return;
      const cRect = canvas.getBoundingClientRect();
      canvasOrigin = { x: cRect.left, y: cRect.top };
      const px = e.clientX - canvasOrigin.x;
      const py = e.clientY - canvasOrigin.y;
      if (in1A) {
        const hb = getLastBeamInsetHitBoxes();
        downOnInset = hitInRect(px, py, hb.toggleBtn) || hitInRect(px, py, hb.card);
      } else {
        downOnInset = false;
      }
      canvas.setPointerCapture?.(e.pointerId);
      activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePtrs.size === 1) {
        lx = e.clientX;
        ly = e.clientY;
        movedDist = 0;
        if (downOnInset) {
          dragging = false;
          isDragging3D = false;
        } else {
          dragging = true;
          isDragging3D = true;
          canvas.classList.add('is-grabbing');
        }
      } else if (activePtrs.size === 2 && orbit) {
        const pts = [...activePtrs.values()];
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      }
    }, { passive: true });

    canvas.addEventListener('pointermove', (e) => {
      const orbit = isOrbitActive();
      const in1A = orbit === '1A';
      if (!activePtrs.has(e.pointerId)) {
        if (in1A) {
          const m = getCachedMetrics();
          const px = e.clientX - m.originX;
          const py = e.clientY - m.originY;
          const hb = getLastBeamInsetHitBoxes();
          const over = hitInRect(px, py, hb.toggleBtn) || (!hb.expanded && hitInRect(px, py, hb.card));
          canvas.style.cursor = over ? 'pointer' : '';
        } else {
          canvas.style.cursor = '';
        }
        return;
      }
      activePtrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const stepDist = Math.hypot(e.clientX - lx, e.clientY - ly);
      movedDist += stepDist;
      if (downOnInset) {
        lx = e.clientX;
        ly = e.clientY;
        return;
      }
      if (activePtrs.size === 2 && orbit) {
        const pts = [...activePtrs.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (lastPinchDist && lastPinchDist > 8) {
          const cfg = ORBIT_CAMERAS[orbit];
          if (cfg) {
            const scale = dist / lastPinchDist;
            camera3d[cfg.z] = Math.max(cfg.minZ, Math.min(cfg.maxZ, camera3d[cfg.z] * scale));
            scheduleCameraDraw();
          }
        }
        lastPinchDist = dist;
        return;
      }
      if (!dragging) return;
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      const cfg = ORBIT_CAMERAS[orbit];
      if (cfg) {
        const nextY = camera3d[cfg.y] - dx * 0.45;
        camera3d[cfg.y] = cfg.wrap ? ((nextY % 360) + 360) % 360 : nextY;
        camera3d[cfg.p] = Math.max(cfg.minP, Math.min(cfg.maxP, camera3d[cfg.p] + dy * 0.36));
      }
      lx = e.clientX;
      ly = e.clientY;
      scheduleCameraDraw();
    });

    const endPtr = (e) => {
      const in1A = state.activeMode === 'mode1' && state.mode1SubView === '1A';
      if (e.type === 'pointerup' && in1A && activePtrs.size === 1 && movedDist < 8) {
        const px = e.clientX - canvasOrigin.x;
        const py = e.clientY - canvasOrigin.y;
        const hb = getLastBeamInsetHitBoxes();
        if (hitInRect(px, py, hb.toggleBtn)) {
          setBeamInsetExpanded(!state.beamInsetExpanded);
        } else if (!hb.expanded && hitInRect(px, py, hb.card)) {
          setBeamInsetExpanded(true);
        }
      }
      activePtrs.delete(e.pointerId);
      if (activePtrs.size < 2) lastPinchDist = null;
      if (activePtrs.size === 0) {
        dragging = false;
        downOnInset = false;
        isDragging3D = false;
        canvas.classList.remove('is-grabbing');
      }
    };
    canvas.addEventListener('pointerup', endPtr);
    canvas.addEventListener('pointercancel', endPtr);

    canvas.addEventListener('wheel', (e) => {
      const orbit = isOrbitActive();
      const cfg = orbit && ORBIT_CAMERAS[orbit];
      if (!cfg) return;
      e.preventDefault();
      const dz = e.deltaY > 0 ? -0.08 : 0.08;
      camera3d[cfg.z] = Math.max(cfg.minZ, Math.min(cfg.maxZ, camera3d[cfg.z] + dz));
      scheduleCameraDraw();
    }, { passive: false });

    canvas.addEventListener('keydown', (e) => {
      const orbit = isOrbitActive();
      const cfg = orbit && ORBIT_CAMERAS[orbit];
      if (!cfg) return;
      const stepYaw = 6;
      const stepPitch = 5;
      let handled = true;
      if (e.key === 'ArrowLeft') {
        const ny = camera3d[cfg.y] + (cfg.wrap ? stepYaw : -stepYaw);
        camera3d[cfg.y] = cfg.wrap ? ((ny % 360) + 360) % 360 : ny;
      } else if (e.key === 'ArrowRight') {
        const ny = camera3d[cfg.y] - (cfg.wrap ? stepYaw : -stepYaw);
        camera3d[cfg.y] = cfg.wrap ? ((ny % 360) + 360) % 360 : ny;
      } else if (e.key === 'ArrowUp') {
        camera3d[cfg.p] = Math.max(cfg.minP, Math.min(cfg.maxP, camera3d[cfg.p] + stepPitch));
      } else if (e.key === 'ArrowDown') {
        camera3d[cfg.p] = Math.max(cfg.minP, Math.min(cfg.maxP, camera3d[cfg.p] - stepPitch));
      } else if (e.key === '+' || e.key === '=') {
        camera3d[cfg.z] = Math.max(cfg.minZ, Math.min(cfg.maxZ, camera3d[cfg.z] + 0.08));
      } else if (e.key === '-' || e.key === '_') {
        camera3d[cfg.z] = Math.max(cfg.minZ, Math.min(cfg.maxZ, camera3d[cfg.z] - 0.08));
      } else {
        handled = false;
      }
      if (handled) {
        e.preventDefault();
        dismissTip();
        scheduleCameraDraw();
      }
    });
  }

  let lastIsWide = window.innerWidth >= 1100 && window.innerHeight > 540;
  const splitNarrowMql = window.matchMedia?.('(max-width: 1099px)');
  const handleLayout = () => {
    const isWide = window.innerWidth >= 1100 && window.innerHeight > 540;
    if (lastIsWide && !isWide) {
      if (mechBar && !mechBar.hidden) setMechBarOpen(false);
    }
    lastIsWide = isWide;
    setQuickBarOpen(window.innerWidth < 1100 && window.innerHeight > 540 && !quickUserClosed && state.activeMode !== 'charts');
    if (!quickWrap?.hidden && !quickBar?.contains(document.activeElement)) renderQuickBar();
    syncViewModeUI();
    if (state.splitActive && (splitNarrowMql?.matches || window.innerWidth < 1100)) {
      setSplitActive(false);
    }
    invalidateLayoutCache();
    if (dispPop && !dispPop.hidden) positionDisplayPopover();
    drawCurrent();
  };
  if (splitNarrowMql) {
    const onSplitMediaChange = (e) => {
      if (e.matches && state.splitActive) {
        setSplitActive(false);
        invalidateLayoutCache();
        drawCurrent();
      }
    };
    if (typeof splitNarrowMql.addEventListener === 'function') {
      splitNarrowMql.addEventListener('change', onSplitMediaChange);
    } else if (typeof splitNarrowMql.addListener === 'function') {
      splitNarrowMql.addListener(onSplitMediaChange);
    }
  }
  const onLayoutTransitionEnd = (e) => {
    if (e.target !== e.currentTarget || (e.propertyName !== 'transform' && e.propertyName !== 'padding-left')) return;
    handleLayout();
  };
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(handleLayout) : null;
  if (ro && canvasWrap) ro.observe(canvasWrap);
  window.addEventListener('resize', handleLayout);
  document.getElementById('controlSidebar')?.addEventListener('transitionend', onLayoutTransitionEnd);
  document.querySelector('main.gg-workspace-main')?.addEventListener('transitionend', onLayoutTransitionEnd);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopLoop();
      if (camRafId) {
        cancelAnimationFrame(camRafId);
        camRafId = 0;
      }
    } else if (state.playing && state.activeMode !== 'charts') startLoop();
  });

  window.addEventListener('pagehide', () => {
    stopLoop();
    disposeMode1Dioramas3D();
    disposeMode2Dioramas3D();
    disposeMode3Dioramas3D();
    disposeStabilityDioramaEngine();
    disposeOceanDioramaEngine();
    disposeGlobeEngine();
  });

  if ('serviceWorker' in navigator && /^https?:$/i.test(window.location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Offline Glossary Popover Controller (hover on desktop, tap on mobile, viewport clamped)
  const termPop = document.getElementById('acTermPopover');
  let activeTermBtn = null;
  let termOpenedByHover = false;
  const closeTermPop = () => {
    if (!termPop || termPop.hidden) return;
    termPop.hidden = true;
    activeTermBtn?.setAttribute('aria-expanded', 'false');
    activeTermBtn = null;
    termOpenedByHover = false;
  };
  const showTermPop = (trigger, fromHover = false) => {
    if (!termPop || !trigger) return;
    const key = trigger.getAttribute('data-term');
    const entry = GLOSSARY_TERMS[key];
    if (!entry) return;
    if (activeTermBtn && activeTermBtn !== trigger) {
      activeTermBtn.setAttribute('aria-expanded', 'false');
    }
    activeTermBtn = trigger;
    termOpenedByHover = fromHover;
    trigger.setAttribute('aria-expanded', 'true');
    const fTermHtml = entry.formulaLatex
      ? `<div class="ac-term-formula">${renderOfflineTexToHtml(entry.formulaLatex, false)}</div>`
      : '';
    termPop.innerHTML = `<strong>${entry.term} — ${entry.titleTh}</strong><p>${renderOfflineMixedHtml(formatInlineLatex(entry.descTh))}</p>${fTermHtml}`;
    termPop.hidden = false;
    const tr = trigger.getBoundingClientRect();
    const pr = termPop.getBoundingClientRect();
    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;
    const popW = Math.min(286, Math.max(200, vw - 24));
    termPop.style.width = `${popW}px`;
    const popH = Math.max(72, termPop.getBoundingClientRect().height || pr.height || 96);
    const left = Math.max(12, Math.min(vw - popW - 12, tr.left + tr.width * 0.5 - popW * 0.5));
    let top = tr.bottom + 8;
    if (top + popH > vh - 12) top = Math.max(12, tr.top - popH - 8);
    termPop.style.left = `${Math.round(left)}px`;
    termPop.style.top = `${Math.round(top)}px`;
  };
  document.querySelectorAll('[data-term]').forEach((btn) => {
    btn.setAttribute('aria-expanded', 'false');
    btn.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'touch') showTermPop(btn, true);
    });
    btn.addEventListener('pointerleave', (e) => {
      if (e.pointerType !== 'touch' && termOpenedByHover) closeTermPop();
    });
    btn.addEventListener('focus', () => {
      showTermPop(btn, true);
    });
    btn.addEventListener('blur', () => {
      if (termOpenedByHover) closeTermPop();
    });
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (activeTermBtn === btn && termPop && !termPop.hidden && !termOpenedByHover) {
        closeTermPop();
      } else {
        showTermPop(btn, false);
      }
    });
  });
  document.addEventListener('pointerdown', (e) => {
    if (termPop && !termPop.hidden && !termPop.contains(e.target) && !e.target?.closest?.('[data-term]')) {
      closeTermPop();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeTermPop();
  });
  window.addEventListener('scroll', () => {
    if (termOpenedByHover) closeTermPop();
  }, true);
  window.addEventListener('resize', closeTermPop);

  syncShowAllParams(false);
  syncLayerCheckboxes();
  syncControlsFromState();
  syncContextualControls();
  syncViewModeUI();
  renderMissionList();
  renderSubViewBar();
  renderQuickBar();

  function bindCopyQuizLinkButton(btnId, buildUrlFn) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    btn.addEventListener('click', async () => {
      const url = buildUrlFn();
      const ok = await copyTextToClipboard(url);
      const span = btn.querySelector('span');
      const prev = span ? span.textContent : '';
      if (span) span.textContent = ok ? 'คัดลอกลิงก์แล้ว' : 'คัดลอกไม่สำเร็จ';
      btn.setAttribute('data-copied', ok ? '1' : '0');
      window.setTimeout(() => {
        if (span) span.textContent = prev || 'คัดลอกลิงก์ฝังข้อสอบ';
        btn.removeAttribute('data-copied');
      }, 1800);
    });
  }
  function updateEmbedOpenFullHref(btnId) {
    const btn = document.getElementById(btnId);
    if (!btn) return;
    const isEmbed = document.documentElement.classList.contains('gg-embed-mode');
    btn.hidden = !isEmbed;
    if (isEmbed) btn.href = stripEmbedParam(window.location.href);
  }

  bindCopyQuizLinkButton('acCopyQuizLinkBtn', () => buildQuizEmbedUrl(window.location.href, { mode: state.activeMode, sub: state[`${state.activeMode}SubView`] || '', latDeg: state.latDeg, ensoIndex: state.ensoIndex, altitudeMode: state.altitudeMode, pressureCenterType: state.pressureCenterType }));
  updateEmbedOpenFullHref('acEmbedOpenFullBtn');
  const acBridge = initBridgeMessenger({
    labSlug: LAB_KEY,
    onTheme({ colorMode }) {
      if (colorMode === 'light' || colorMode === 'dark') {
        document.documentElement.setAttribute('data-color-mode', colorMode);
        document.documentElement.classList.toggle('dark', colorMode === 'dark');
        invalidateLayoutCache();
        drawCurrent();
      }
    }
  });
  if (state.activeMode !== 'mode1') switchMode(state.activeMode);
  setPlaying(false);
  drawCurrent();
  acBridge.notifyReady(state.activeMode);

  loadGeoData()
    .then(() => {
      invalidateLayoutCache();
      drawCurrent();
    })
    .catch(() => {});

  const redrawOnFontsReady = () => {
    invalidateLayoutCache();
    drawCurrent();
  };
  document.fonts?.ready?.then(redrawOnFontsReady).catch(() => {});
  window.addEventListener('gg-fonts-ready', redrawOnFontsReady, { once: true });

  return { state, camera3d, switchMode };
}

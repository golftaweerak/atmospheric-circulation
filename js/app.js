/**
 * Atmospheric Circulation & Ocean Currents — Main Application Controller (v12)
 * 8 Interactive Auto-Graded Missions + 10 Contextual Sub-Views + Live Charts,
 * Full-Screen 1B Albedo & 1D Rain-Shadow/Airflow, 2B Cyclone Eyewall & PGF ≈ CF,
 * 3A Biomes/ITCZ Clouds/3D Shell & Jets, 3B Mountain Barriers & RK2 Monsoon,
 * 4A 3D Ekman Spiral, 4B ENSO Zero-Warp Walker, Zero-Idle-GPU on-demand rAF.
 */

import { MONTH_NAMES_TH, SURFACE_ALBEDO_CATALOG } from './core/physics-radiation.js?v=19';
import { getStationClimograph } from './core/climate-data.js?v=19';
import { computeWindForces } from './core/physics-wind.js?v=19';
import { computeENSOState, oniToTradeWindPct, tradeWindPctToOni, computeThermohalineState } from './core/physics-ocean-enso.js?v=19';
import { DISCOVERY_SCENARIOS, computeDynamicMechanismSummary, getActiveParamSubview } from './core/scenarios.js?v=19';
import { LAB_MISSIONS, evaluateMission } from './core/missions.js?v=19';
import { drawStaticBackdrop, getDefaultLayerVisibility } from './render/canvas-labels.js?v=19';
import { renderMode1Radiation, getLastBeamInsetHitBoxes } from './render/mode1-radiation.js?v=19';
import { renderMode2PressureWind } from './render/mode2-pressure-wind.js?v=19';
import { renderMode3Circulation3D } from './render/mode3-circulation3d.js?v=19';
import { renderMode4OceanEnso } from './render/mode4-ocean-enso.js?v=19';
import { renderLiveCharts } from './render/charts.js?v=19';
import { loadGeoData } from '../share/realworld/cartography-engine.js?v=10';
import { disposeGlobeEngine } from '../share/realworld/globe-engine.js?v=10';
import { disposeOceanDioramaEngine } from '../share/realworld/ocean-diorama-engine.js?v=10';
import { disposeStabilityDioramaEngine } from '../share/realworld/stability-diorama-engine.js?v=10';

const TIP_KEY = 'ac_tip_dismissed_v1';
const MISSIONS_DONE_KEY = 'ac_missions_done_v1';
const SPEEDS = [0.5, 1, 2];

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
    { key: '3A', label: 'ลูกโลก 3 มิติ' },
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
  isobarCurvaturePct: 0,
  frictionCoeff: 0.35,
  omegaScale: 1.0,
  rotatingEarth: true,
  spinGlobe3D: true,
  monsoonStrength: 1.0,
  oniIndex: 0,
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

  const state = structuredClone(DEFAULT_STATE);
  Object.assign(state.layers, getDefaultLayerVisibility(window.innerWidth, window.innerHeight));
  const camera3d = {
    yawDeg: 100, pitchDeg: 14, zoom: 1.0, earth1AYawDeg: 100,
    localYawDeg: -14, localPitchDeg: 19, localZoom: 1.0,
    ocean4AYawDeg: 185, ocean4APitchDeg: 12, ocean4AZoom: 1.0,
    thcYawDeg: -28, thcPitchDeg: 20, thcZoom: 1.0,
    ekmanYawDeg: -26, ekmanPitchDeg: 24, ekmanZoom: 1.0,
    ensoYawDeg: -14, ensoPitchDeg: 22, ensoZoom: 1.0
  };
  let isDragging3D = false;
  let userClosedMech = false;
  let activeMissionId = null;
  const validMissionIds = new Set(LAB_MISSIONS.map((m) => m.id));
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

  initAuroraSidebar?.({
    sidebarId: 'controlSidebar',
    toggleBtnId: 'ggSidebarToggleBtn',
    closeBtnId: 'ggSidebarCloseBtn',
    defaultOpenDesktop: true,
    currentLab: 'atmospheric-circulation'
  });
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
    if (chartsPanel) chartsPanel.hidden = !next && state.activeMode !== 'charts';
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
    const qWrapEl = document.getElementById('acQuickWrap');
    const quickH = (qWrapEl && !qWrapEl.hidden && window.innerWidth < 1100)
      ? Math.ceil(qWrapEl.getBoundingClientRect().height) + 8
      : 0;
    const bottomSafe = isShort
      ? 60 + quickH
      : (window.innerWidth < 1100 ? (isEmbed ? 72 : 132) + quickH : (mechVisible ? (state.splitActive ? 148 : 134) : 108));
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
    if (state.activeMode === 'mode1' && state.mode1SubView === '1A') return '1A';
    if (state.activeMode === 'mode2' && state.mode2SubView === '2A' && (state.windSubMode === 'coast' || state.windSubMode === 'valley')) return '2A-3d';
    if (state.activeMode === 'mode3' && state.mode3SubView === '3A') return '3A';
    if (state.activeMode === 'mode4') {
      if (state.mode4SubView === '4D') return '4D';
      if (state.mode4SubView === '4C' || (state.mode4SubView === '4A' && state.mode4AFocus === 'ekman')) return '4C';
      if (state.mode4SubView === '4B') return '4B';
      if (state.mode4SubView === '4A' && state.mode4AProjection !== 'map2d') return '4A';
    }
    return null;
  }

  function syncCanvasCursor() {
    if (!canvas) return;
    canvas.classList.toggle('is-grabbable', Boolean(isOrbitActive()));
  }

  function drawFrame(dtSec = 0) {
    if (!canvas || !ctx || state.activeMode === 'charts') return;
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
    const opts = { isDark: m.isDark, dpr: m.dpr, earth1AYawDeg: camera3d.earth1AYawDeg, camera3d };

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
    if (bodyEl) bodyEl.textContent = summary.bodyTh;
  }

  function renderMissionList() {
    const progTxt = document.getElementById('acMissionProgressText');
    const progFill = document.getElementById('acMissionProgressFill');
    const listEl = document.getElementById('acMissionList');
    const doneCount = completedMissions.size;
    if (progTxt) progTxt.textContent = `ผ่านแล้ว ${doneCount}/${LAB_MISSIONS.length} ภารกิจ`;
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
    applyMissionPatch(mission.startPatch);
    if (mission.mode === 'mode1') state.mode1SubView = mission.subView;
    else if (mission.mode === 'mode2') state.mode2SubView = mission.subView;
    else if (mission.mode === 'mode3') state.mode3SubView = mission.subView;
    else if (mission.mode === 'mode4') state.mode4SubView = mission.subView;
    if (mission.mode !== 'mode1' || mission.subView !== '1A') state.beamInsetExpanded = false;
    if (missionHudHint) { missionHudHint.hidden = true; missionHudHint.textContent = mission.hintTh; }
    if (missionHudBody) missionHudBody.hidden = false;
    const tBtn = document.getElementById('acMissionHudToggleBtn');
    if (tBtn) { tBtn.textContent = 'ย่อ'; tBtn.setAttribute('aria-expanded', 'true'); }
    dismissTip();
    if (missionHud) missionHud.hidden = false;
    setMechBarOpen(false);
    syncControlsFromState();
    syncLayerCheckboxes();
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
    if (badgeEl) badgeEl.textContent = isComplete ? 'ผ่านแล้ว!' : `${passedCount}/${totalCount}`;
    if (goalEl) goalEl.textContent = mission.goalTh;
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
    if (isComplete && !completedMissions.has(mission.id)) {
      completedMissions.add(mission.id);
      saveMissionsDone();
      renderMissionList();
    }
  }

  function drawCurrent() {
    syncReadouts();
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

  document.getElementById('acPlayBtn')?.addEventListener('click', () => setPlaying(!state.playing));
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
    if (speedBtn) speedBtn.textContent = `${SPEEDS[state.speedIdx]}×`;
    activeMissionId = null;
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
    if (missionHud) missionHud.hidden = true;
    renderMissionList();
    setMechBarOpen(!userClosedMech && window.innerWidth >= 1100 && window.innerHeight > 540);
    drawCurrent();
  });
  document.getElementById('acMissionHintBtn')?.addEventListener('click', () => {
    if (!missionHudHint || !activeMissionId) return;
    const m = LAB_MISSIONS.find((x) => x.id === activeMissionId);
    if (m) missionHudHint.textContent = m.hintTh;
    missionHudHint.hidden = !missionHudHint.hidden;
  });
  document.getElementById('acMissionSolveBtn')?.addEventListener('click', () => {
    if (!activeMissionId) return;
    const m = LAB_MISSIONS.find((x) => x.id === activeMissionId);
    if (!m) return;
    applyMissionPatch(m.solvePatch);
    if (m.mode === 'mode1') state.mode1SubView = m.subView;
    else if (m.mode === 'mode2') state.mode2SubView = m.subView;
    else if (m.mode === 'mode3') state.mode3SubView = m.subView;
    else if (m.mode === 'mode4') state.mode4SubView = m.subView;
    if (m.mode !== 'mode1' || m.subView !== '1A') state.beamInsetExpanded = false;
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
      quickToggleBtn.setAttribute('aria-expanded', String(nextOpen));
      quickToggleBtn.classList.toggle('is-active', nextOpen);
    }
    if (nextOpen && window.innerHeight <= 400 && missionHud && !missionHud.hidden && missionHudBody) {
      missionHudBody.hidden = true;
      const tBtn = document.getElementById('acMissionHudToggleBtn');
      if (tBtn) { tBtn.textContent = 'กาง'; tBtn.setAttribute('aria-expanded', 'false'); }
    }
    syncQuickHudOffset();
    invalidateLayoutCache();
  };

  quickToggleBtn?.addEventListener('click', () => {
    const willOpen = Boolean(quickWrap?.hidden);
    quickUserClosed = !willOpen;
    if (willOpen && window.innerWidth < 1100) setMechBarOpen(false);
    setQuickBarOpen(willOpen);
    if (willOpen) renderQuickBar();
    drawCurrent();
  });

  function renderQuickBar() {
    if (!quickBar || window.innerWidth >= 1100 || state.activeMode === 'charts') return;
    const sub = getActiveParamSubview(state);
    const mName = MONTH_NAMES_TH[state.monthIndex % 12];
    const fmtLat = (v) => (v === 0 ? '0°' : `${Math.abs(v)}°${v > 0 ? 'N' : 'S'}`);
    const btn = (cls, attrs, txt) => `<button type="button" class="ac-quick-btn${cls ? ' is-active' : ''}" aria-pressed="${cls ? 'true' : 'false'}" ${attrs}>${txt}</button>`;
    const slider = (id, label, min, max, step, val, readout) =>
      `<div class="ac-quick-slider"><label for="${id}">${label}</label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"><span class="ac-val" id="${id}Val">${readout}</span></div>`;

    let html = '';
    if (sub === '1A') {
      html = slider('qSlMonth', 'เดือน', 0, 11, 1, state.monthIndex, mName)
        + slider('qSlTilt', 'แกนเอียง', 0, 30, 0.5, state.axialTiltDeg, `${state.axialTiltDeg.toFixed(1)}°`)
        + slider('qSlProbeLat', 'ละติจูด', -90, 90, 1, state.probeLatDeg, fmtLat(state.probeLatDeg))
        + `<div class="ac-quick-row">${btn(state.zoneOverlay === 'latitude', 'data-q-zone="latitude"', '3 เขต')}${btn(state.zoneOverlay === 'koppen', 'data-q-zone="koppen"', 'เคิปเปน')}</div>`;
    } else if (sub === '1B') {
      html = slider('qSlSol', 'มุมแสง', 5, 90, 1, state.solarAltDeg, `${state.solarAltDeg}°`)
        + slider('qSlCloud', 'เมฆ', 0, 100, 1, state.cloudCoverPct, `${state.cloudCoverPct}%`)
        + slider('qSlAero', 'ละอองลอย', 0, 100, 1, state.aerosolPct, `${state.aerosolPct}%`)
        + `<div class="ac-quick-row">${btn(state.surfaceId === 'snow', 'data-q-surf="snow"', 'หิมะ')}${btn(state.surfaceId === 'forest', 'data-q-surf="forest"', 'ป่าไม้')}${btn(state.surfaceId === 'desert', 'data-q-surf="desert"', 'ทราย')}${btn(state.surfaceId === 'asphalt', 'data-q-surf="asphalt"', 'เมือง')}${btn(state.surfaceId === 'ocean', 'data-q-surf="ocean"', 'ทะเล')}</div>`;
    } else if (sub === '1D') {
      html = slider('qSlMtn', 'ภูเขา', 0.5, 5, 0.1, state.mountainHeightKm, `${state.mountainHeightKm.toFixed(1)} km`)
        + slider('qSlRh', 'RH', 30, 100, 1, state.baseRhPct, `${state.baseRhPct}%`)
        + slider('qSlBaseTemp', 'อุณหภูมิฐาน', 10, 40, 1, state.baseTempC, `${state.baseTempC}°C`)
        + slider('qSlWind1D', 'ลม', 2, 25, 1, state.windSpeedMs, `${state.windSpeedMs} m/s`);
    } else if (sub === '1C') {
      html = slider('qSlAlt', 'ความสูง', 0, 120, 1, state.probeAltKm, `${state.probeAltKm} km`)
        + slider('qSlOzone', 'โอโซน', 0, 150, 5, state.ozonePct, `${state.ozonePct}%`);
    } else if (sub === '2A') {
      html = `<div class="ac-quick-row">${btn(state.windSubMode === 'cities', 'data-q-wind="cities"', '2 เมือง')}${btn(state.windSubMode === 'coast', 'data-q-wind="coast"', 'ชายหาด')}${btn(state.windSubMode === 'monsoon', 'data-q-wind="monsoon"', 'มรสุม')}</div>`;
      if (state.windSubMode === 'coast') {
        const isDay = state.coastHour >= 8.5 && state.coastHour <= 19.5;
        html += slider('qSlCoastHr', 'เวลา', 0, 24, 0.5, state.coastHour, formatHour(state.coastHour))
          + `<div class="ac-quick-row">${btn(isDay, 'data-q-tod="day"', 'กลางวัน')}${btn(!isDay, 'data-q-tod="night"', 'กลางคืน')}</div>`;
      } else if (state.windSubMode === 'monsoon') {
        const isSum = state.monsoonDeltaC >= 0;
        html += slider('qSlMonDt', 'ΔT บก−ทะเล', -20, 14, 1, state.monsoonDeltaC, `${state.monsoonDeltaC >= 0 ? '+' : ''}${state.monsoonDeltaC}°C`)
          + `<div class="ac-quick-row">${btn(isSum, 'data-q-mon="summer"', 'มรสุม SW')}${btn(!isSum, 'data-q-mon="winter"', 'มรสุม NE')}</div>`;
      } else {
        html += slider('qSlTempL', 'เมือง A', 10, 42, 1, state.tempLeftC, `${state.tempLeftC}°C`)
          + slider('qSlTempR', 'เมือง B', 10, 42, 1, state.tempRightC, `${state.tempRightC}°C`);
      }
    } else if (sub === '2B') {
      html = `<div class="ac-quick-row">${btn(state.pressureCenterType === 'L', 'data-q-ctr="L"', 'หย่อม L')}${btn(state.pressureCenterType === 'H', 'data-q-ctr="H"', 'บริเวณ H')}${btn(state.altitudeMode === 'surface', 'data-q-altm="surface"', 'ผิวพื้น')}${btn(state.altitudeMode === 'upper', 'data-q-altm="upper"', 'ลมบน')}${btn(state.altitudeMode === 'geostrophic', 'data-q-altm="geostrophic"', 'PGF = CF')}</div>`
        + `<div class="ac-quick-row">${btn(state.windHemiView === 'nh', 'data-q-hemi="nh"', 'ซีกเหนือ')}${btn(state.windHemiView === 'sh', 'data-q-hemi="sh"', 'ซีกใต้')}${btn(state.windHemiView === 'dual', 'data-q-hemi="dual"', 'เทียบ 2 ซีก')}</div>`
        + slider('qSlWindLat', 'ละติจูด', -60, 60, 1, state.latDeg, state.windHemiView === 'dual' ? `±${Math.max(10, Math.abs(state.latDeg || 20))}°` : fmtLat(state.latDeg));
      if (state.altitudeMode === 'geostrophic') {
        html += slider('qSlCurve', 'ความโค้ง', 0, 100, 5, state.isobarCurvaturePct, `${state.isobarCurvaturePct}%`);
      } else if (state.altitudeMode === 'upper') {
        html += slider('qSlRad', 'รัศมี r', 200, 2000, 50, state.stormRadiusKm, `${state.stormRadiusKm} km`);
      } else {
        html += slider('qSlFric', 'เสียดทาน', 0, 0.8, 0.05, state.frictionCoeff, state.frictionCoeff.toFixed(2));
      }
    } else if (sub === '3A') {
      const bothOn = state.layers.showSurfaceWinds3D !== false && state.layers.showUpperWinds3D !== false;
      html = slider('qSlOmega', 'อัตราหมุน', 0, 3.0, 0.1, state.omegaScale, `${state.omegaScale.toFixed(1)}×`)
        + `<div class="ac-quick-row">${btn(state.omegaScale <= 0.08, 'data-q-omega="0"', 'ไม่หมุน 0× (1 เซลล์)')}${btn(Math.abs(state.omegaScale - 1) < 0.15, 'data-q-omega="1"', 'โลกจริง 1× (3 เซลล์)')}${btn(state.omegaScale >= 2.8, 'data-q-omega="3"', 'หมุนเร็ว 3×')}</div>`
        + `<div class="ac-quick-row">${btn(state.layers.showSurfaceWinds3D !== false, 'data-q-l3="showSurfaceWinds3D"', 'ลมชั้นล่าง')}${btn(state.layers.showUpperWinds3D !== false, 'data-q-l3="showUpperWinds3D"', 'ลมชั้นบน')}${btn(bothOn, 'data-q-w3d="both"', 'ทั้งสองชั้น')}</div>`
        + `<div class="ac-quick-row">${btn(state.layers.showAtmShell3D, 'data-q-l3="showAtmShell3D"', 'เปลือก 3D')}${btn(state.omegaScale > 0.08 && state.spinGlobe3D !== false, `data-q-spin="1"${state.omegaScale <= 0.08 ? ' disabled style="opacity:0.48"' : ''}`, 'หมุนโลก')}</div>`;
    } else if (sub === '3B') {
      html = slider('qSlMonth3B', 'เดือน', 0, 11, 1, state.monthIndex, mName)
        + slider('qSlMonStr', 'กำลังลม', 0.3, 1.6, 0.1, state.monsoonStrength, `${Math.round(state.monsoonStrength * 100)}%`)
        + `<div class="ac-quick-row">${btn(state.monthIndex === 0, 'data-q-m="0"', 'ม.ค. NE')}${btn(state.monthIndex === 6, 'data-q-m="6"', 'ก.ค. ทิ้งช่วง')}${btn(state.monthIndex === 8, 'data-q-m="8"', 'ก.ย. SW')}</div>`;
    } else if (sub === '4A') {
      html = `<div class="ac-quick-row">${btn(state.mode4AProjection !== 'map2d', 'data-q-m4p="globe3d"', 'ลูกโลก 3D')}${btn(state.mode4AProjection === 'map2d', 'data-q-m4p="map2d"', 'แผนที่ 2D')}${btn(state.spinOceanGlobe !== false, 'data-q-ospin="1"', 'หมุนโลก')}</div>`
        + slider('qSlGyreW', 'ลมโลก', 0, 180, 5, state.gyreWindPct, `${state.gyreWindPct}%`)
        + slider('qSlGyreOm', 'อัตราหมุน', 0, 1.5, 0.1, state.gyreOmegaScale, `${state.gyreOmegaScale.toFixed(1)}×`);
    } else if (sub === '4C') {
      html = slider('qSlEkLat', 'ละติจูด', -45, 45, 5, state.ekmanLatDeg, fmtLat(state.ekmanLatDeg))
        + slider('qSlEkDir', 'ทิศลม', 0, 360, 15, state.ekmanWindDirDeg, `${state.ekmanWindDirDeg}°`)
        + slider('qSlEkSpd', 'ความเร็วลม', 2, 20, 1, state.ekmanWindSpeedMs, `${state.ekmanWindSpeedMs} m/s`)
        + `<div class="ac-quick-row">${btn(state.ekmanWindDirDeg === 0, 'data-q-ekdir="0"', 'พัดขึ้นเหนือ')}${btn(state.ekmanWindDirDeg === 180, 'data-q-ekdir="180"', 'พัดลงใต้')}</div>`;
    } else if (sub === '4B') {
      const trPct = oniToTradeWindPct(state.oniIndex);
      html = slider('qSlTrade', 'ลมค้า', 15, 185, 1, trPct, `${trPct}%`)
        + slider('qSlOni', 'ONI', -2.5, 2.5, 0.1, state.oniIndex, `${state.oniIndex >= 0 ? '+' : ''}${state.oniIndex.toFixed(1)} °C`)
        + `<div class="ac-quick-row">${btn(state.oniIndex <= -0.5, 'data-q-oni="-1.8"', 'ลานีญา')}${btn(Math.abs(state.oniIndex) < 0.5, 'data-q-oni="0"', 'ปกติ')}${btn(state.oniIndex >= 0.5, 'data-q-oni="2.0"', 'เอลนีโญ')}</div>`;
    }

    quickBar.innerHTML = html;

    const bindQSlider = (id, key, fmt, onExtra) => {
      quickBar.querySelector(`#${id}`)?.addEventListener('input', (e) => {
        dismissTip();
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
    bindQSlider('qSlMonth', 'monthIndex', (v) => MONTH_NAMES_TH[v % 12]);
    bindQSlider('qSlTilt', 'axialTiltDeg', (v) => `${v.toFixed(1)}°`);
    bindQSlider('qSlProbeLat', 'probeLatDeg', fmtLat);
    bindQSlider('qSlMonth3B', 'monthIndex', (v) => MONTH_NAMES_TH[v % 12]);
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
    bindQSlider('qSlMonDt', 'monsoonDeltaC', (v) => `${v >= 0 ? '+' : ''}${v}°C`, (v) => { state.monsoonSeason = v >= 0 ? 'summer' : 'winter'; });
    bindQSlider('qSlTempL', 'tempLeftC', (v) => `${v}°C`);
    bindQSlider('qSlTempR', 'tempRightC', (v) => `${v}°C`);
    bindQSlider('qSlCurve', 'isobarCurvaturePct', (v) => `${v}%`);
    bindQSlider('qSlRad', 'stormRadiusKm', (v) => `${v} km`);
    bindQSlider('qSlFric', 'frictionCoeff', (v) => v.toFixed(2));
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
      const pct = Number(e.target.value);
      state.oniIndex = tradeWindPctToOni(pct);
      const valEl = quickBar.querySelector('#qSlTradeVal');
      if (valEl) valEl.textContent = `${pct}%`;
      const oniEl = quickBar.querySelector('#qSlOni');
      const oniVal = quickBar.querySelector('#qSlOniVal');
      if (oniEl) oniEl.value = String(state.oniIndex);
      if (oniVal) oniVal.textContent = `${state.oniIndex >= 0 ? '+' : ''}${state.oniIndex.toFixed(1)} °C`;
      syncControlsFromState({ skipQuickRebuild: true });
      drawCurrent();
    });
    bindQSlider('qSlOni', 'oniIndex', (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)} °C`, (v) => {
      const pct = oniToTradeWindPct(v);
      const tEl = quickBar.querySelector('#qSlTrade');
      const tVal = quickBar.querySelector('#qSlTradeVal');
      if (tEl) tEl.value = String(pct);
      if (tVal) tVal.textContent = `${pct}%`;
      quickBar.querySelectorAll('[data-q-oni]').forEach((b) => {
        const target = Number(b.getAttribute('data-q-oni'));
        const active = (target < 0 && v <= -0.5) || (target > 0 && v >= 0.5) || (target === 0 && Math.abs(v) < 0.5);
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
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
    onQClick('[data-q-ctr]', (el) => { state.pressureCenterType = el.getAttribute('data-q-ctr'); });
    onQClick('[data-q-altm]', (el) => { state.altitudeMode = el.getAttribute('data-q-altm'); });
    onQClick('[data-q-hemi]', (el) => {
      const hv = el.getAttribute('data-q-hemi');
      state.windHemiView = hv;
      const mag = Math.max(10, Math.abs(state.latDeg || 20));
      if (hv === 'nh') state.latDeg = mag;
      else if (hv === 'sh') state.latDeg = -mag;
      else if (Math.abs(state.latDeg) < 10) state.latDeg = 20;
    });
    onQClick('[data-q-l3]', (el) => {
      const k = el.getAttribute('data-q-l3');
      state.layers[k] = !state.layers[k];
    });
    onQClick('[data-q-w3d]', () => {
      state.layers.showSurfaceWinds3D = true;
      state.layers.showUpperWinds3D = true;
    });
    onQClick('[data-q-spin]', () => { state.spinGlobe3D = !(state.spinGlobe3D !== false); });
    onQClick('[data-q-omega]', (el) => {
      const val = Number(el.getAttribute('data-q-omega'));
      state.omegaScale = val;
      state.rotatingEarth = val > 0.08;
    });
    onQClick('[data-q-ospin]', () => { state.spinOceanGlobe = !(state.spinOceanGlobe !== false); });
    onQClick('[data-q-m4p]', (el) => { state.mode4AProjection = el.getAttribute('data-q-m4p'); });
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
      ['qSlMonDt', state.monsoonDeltaC, `${state.monsoonDeltaC >= 0 ? '+' : ''}${state.monsoonDeltaC}°C`],
      ['qSlTempL', state.tempLeftC, `${state.tempLeftC}°C`],
      ['qSlTempR', state.tempRightC, `${state.tempRightC}°C`],
      ['qSlWindLat', state.latDeg, state.windHemiView === 'dual' ? `±${Math.max(10, Math.abs(state.latDeg || 20))}°` : fmtLat(state.latDeg)],
      ['qSlCurve', state.isobarCurvaturePct, `${state.isobarCurvaturePct}%`],
      ['qSlRad', state.stormRadiusKm, `${state.stormRadiusKm} km`],
      ['qSlFric', state.frictionCoeff, state.frictionCoeff.toFixed(2)],
      ['qSlOmega', state.omegaScale, `${state.omegaScale.toFixed(1)}×`],
      ['qSlMonth3B', state.monthIndex, mName],
      ['qSlMonStr', state.monsoonStrength, `${Math.round(state.monsoonStrength * 100)}%`],
      ['qSlEkLat', state.ekmanLatDeg, fmtLat(state.ekmanLatDeg)],
      ['qSlEkDir', state.ekmanWindDirDeg, `${state.ekmanWindDirDeg}°`],
      ['qSlEkSpd', state.ekmanWindSpeedMs, `${state.ekmanWindSpeedMs} m/s`],
      ['qSlGyreW', state.gyreWindPct, `${state.gyreWindPct}%`],
      ['qSlGyreOm', state.gyreOmegaScale, `${state.gyreOmegaScale.toFixed(1)}×`],
      ['qSlTrade', trPct, `${trPct}%`],
      ['qSlOni', state.oniIndex, `${state.oniIndex >= 0 ? '+' : ''}${state.oniIndex.toFixed(1)} °C`]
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
    const isGeoStraight = state.altitudeMode === 'geostrophic' && state.isobarCurvaturePct < 50;
    const showCrossToggle = is2B && state.windHemiView !== 'dual' && !isGeoStraight;

    document.querySelectorAll('[data-layer-mode="2B"]').forEach((row) => { row.hidden = !is2B; });
    document.querySelectorAll('[data-layer-mode="2B-cross"]').forEach((row) => { row.hidden = !showCrossToggle; });
    document.querySelectorAll('[data-layer-mode="3A"]').forEach((row) => { row.hidden = !is3A; });

    const rField = document.getElementById('acStormRadiusField');
    const cField = document.getElementById('acIsobarCurveField');
    const showRadius = state.altitudeMode !== 'geostrophic' || (state.isobarCurvaturePct >= 50 && Math.abs(state.latDeg) >= 2);
    if (rField) rField.hidden = !showRadius;
    if (cField) cField.hidden = state.altitudeMode !== 'geostrophic';

    const fricEl = document.getElementById('slFriction');
    const noFric = state.altitudeMode === 'upper' || state.altitudeMode === 'geostrophic';
    if (fricEl) {
      fricEl.disabled = noFric;
      if (fricEl.parentElement) fricEl.parentElement.style.opacity = noFric ? '0.52' : '1';
    }
    const chkSpin = document.getElementById('chkSpinGlobe3D');
    if (chkSpin) {
      const noSpin = state.omegaScale <= 0.08;
      chkSpin.disabled = noSpin;
      if (chkSpin.parentElement) chkSpin.parentElement.style.opacity = noSpin ? '0.52' : '1';
    }
    document.querySelectorAll('[data-monsoon-month]').forEach((b) => {
      b.classList.toggle('is-active', Number(b.getAttribute('data-monsoon-month')) === state.monthIndex);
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
        const active = mode === 'both';
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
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
  bindRange('slStormRadius', 'stormRadiusKm');
  bindRange('slIsobarCurve', 'isobarCurvaturePct', () => syncContextualControls());
  bindRange('slFriction', 'frictionCoeff');
  const syncOmegaPresetActive = () => {
    document.querySelectorAll('[data-omega-preset]').forEach((b) => {
      const v = Number(b.getAttribute('data-omega-preset'));
      const on = v === 0 ? state.omegaScale <= 0.08 : (v === 3 ? state.omegaScale >= 2.8 : Math.abs(state.omegaScale - v) < 0.15);
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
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
    state.oniIndex = tradeWindPctToOni(Number(e.target.value));
    syncControlsFromState({ skipQuickRebuild: true });
    drawCurrent();
  });
  const matchesOniPhase = (target, oni) => (target < 0 && oni <= -0.5) || (target > 0 && oni >= 0.5) || (target === 0 && Math.abs(oni) < 0.5);
  const syncOniPresetActive = () => {
    document.querySelectorAll('[data-oni-preset]').forEach((b) => {
      const val = Number(b.getAttribute('data-oni-preset'));
      const active = matchesOniPhase(val, state.oniIndex);
      b.classList.toggle('is-active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  };
  const syncQuickBarStates = () => {
    if (!quickBar || quickWrap?.hidden) return;
    const isDay = state.coastHour >= 8.5 && state.coastHour <= 19.5;
    const isSum = state.monsoonDeltaC >= 0;
    const setActive = (el, active) => {
      el.classList.toggle('is-active', Boolean(active));
      el.setAttribute('aria-pressed', String(Boolean(active)));
    };
    quickBar.querySelectorAll('[data-q-tod]').forEach((b) => setActive(b, b.getAttribute('data-q-tod') === (isDay ? 'day' : 'night')));
    quickBar.querySelectorAll('[data-q-mon]').forEach((b) => setActive(b, b.getAttribute('data-q-mon') === (isSum ? 'summer' : 'winter')));
    quickBar.querySelectorAll('[data-q-oni]').forEach((b) => setActive(b, matchesOniPhase(Number(b.getAttribute('data-q-oni')), state.oniIndex)));
    quickBar.querySelectorAll('[data-q-omega]').forEach((b) => {
      const v = Number(b.getAttribute('data-q-omega'));
      setActive(b, v === 0 ? state.omegaScale <= 0.08 : (v === 3 ? state.omegaScale >= 2.8 : Math.abs(state.omegaScale - v) < 0.15));
    });
    quickBar.querySelectorAll('[data-q-spin]').forEach((b) => {
      const off = state.omegaScale <= 0.08;
      b.disabled = off;
      b.style.opacity = off ? '0.48' : '1';
      setActive(b, !off && state.spinGlobe3D !== false);
    });
    quickBar.querySelectorAll('[data-q-ospin]').forEach((b) => setActive(b, state.spinOceanGlobe !== false));
    quickBar.querySelectorAll('[data-q-m4p]').forEach((b) => setActive(b, b.getAttribute('data-q-m4p') === (state.mode4AProjection || 'globe3d')));
    quickBar.querySelectorAll('[data-q-ekdir]').forEach((b) => setActive(b, Number(b.getAttribute('data-q-ekdir')) === Number(state.ekmanWindDirDeg)));
    syncWind3DPresetButtons();
  };
  bindRange('slOni', 'oniIndex', syncOniPresetActive);
  bindRange('slChOni', 'oniIndex', syncOniPresetActive);

  document.getElementById('selSurface')?.addEventListener('change', (e) => {
    state.surfaceId = e.target.value;
    state.customAlbedo = null;
    const cat = SURFACE_ALBEDO_CATALOG.find((s) => s.id === state.surfaceId);
    const albEl = document.getElementById('slCustomAlbedo');
    if (albEl && cat) albEl.value = String(cat.albedo);
    renderQuickBar();
    drawCurrent();
  });
  document.getElementById('chkRotatingEarth')?.addEventListener('change', (e) => {
    state.rotatingEarth = e.target.checked;
    state.omegaScale = e.target.checked ? (state.omegaScale <= 0.08 ? 1.0 : state.omegaScale) : 0;
    syncControlsFromState();
    syncContextualControls();
    renderQuickBar();
    drawCurrent();
  });
  document.getElementById('chkSpinGlobe3D')?.addEventListener('change', (e) => {
    state.spinGlobe3D = e.target.checked;
    renderQuickBar();
    drawCurrent();
  });
  document.getElementById('chkSpinOceanGlobe')?.addEventListener('change', (e) => {
    state.spinOceanGlobe = e.target.checked;
    renderQuickBar();
    drawCurrent();
  });
  document.getElementById('chkSpinThcGlobe')?.addEventListener('change', (e) => {
    state.spinThcGlobe = e.target.checked;
    drawCurrent();
  });
  document.getElementById('slValleyHour')?.addEventListener('input', (e) => {
    state.valleyHour = Number(e.target.value);
    state.valleyTimeOfDay = (state.valleyHour >= 7.5 && state.valleyHour <= 17.5) ? 'day' : 'night';
    syncControlsFromState();
    drawCurrent();
  });
  document.getElementById('slThcTemp')?.addEventListener('input', (e) => {
    state.thcTempC = Number(e.target.value);
    syncReadouts();
    drawCurrent();
  });
  document.getElementById('slThcSal')?.addEventListener('input', (e) => {
    state.thcSalinityPsu = Number(e.target.value);
    syncReadouts();
    drawCurrent();
  });
  document.getElementById('slGreenlandMelt')?.addEventListener('input', (e) => {
    state.greenlandMeltSv = Number(e.target.value);
    syncReadouts();
    drawCurrent();
  });
  document.getElementById('btnResetCam2A')?.addEventListener('click', () => {
    Object.assign(camera3d, { localYawDeg: -14, localPitchDeg: 19, localZoom: 1.0 });
    drawCurrent();
  });
  document.getElementById('btnResetCam2ACoast')?.addEventListener('click', () => {
    Object.assign(camera3d, { localYawDeg: -14, localPitchDeg: 19, localZoom: 1.0 });
    drawCurrent();
  });
  document.getElementById('btnResetCam4D')?.addEventListener('click', () => {
    Object.assign(camera3d, { thcYawDeg: -28, thcPitchDeg: 20, thcZoom: 1.0 });
    drawCurrent();
  });
  document.getElementById('selStationA')?.addEventListener('change', (e) => { state.stationA = e.target.value; drawCurrent(); });
  document.getElementById('selStationB')?.addEventListener('change', (e) => { state.stationB = e.target.value; drawCurrent(); });
  document.getElementById('btnResetCam3D')?.addEventListener('click', () => {
    Object.assign(camera3d, { yawDeg: 100, pitchDeg: 14, zoom: 1.0, earth1AYawDeg: 100 });
    drawCurrent();
  });
  document.getElementById('btnResetCam4A')?.addEventListener('click', () => {
    Object.assign(camera3d, { ocean4AYawDeg: 185, ocean4APitchDeg: 12, ocean4AZoom: 1.0 });
    drawCurrent();
  });
  document.getElementById('btnResetCam4C')?.addEventListener('click', () => {
    Object.assign(camera3d, { ekmanYawDeg: -26, ekmanPitchDeg: 24, ekmanZoom: 1.0 });
    document.querySelectorAll('[data-ekman-cam]').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-ekman-cam') === 'iso'));
    drawCurrent();
  });
  document.getElementById('btnResetCam4B')?.addEventListener('click', () => {
    Object.assign(camera3d, { ensoYawDeg: -14, ensoPitchDeg: 22, ensoZoom: 1.0 });
    document.querySelectorAll('[data-enso-cam]').forEach((b) => b.classList.toggle('is-active', b.getAttribute('data-enso-cam') === 'iso'));
    drawCurrent();
  });
  document.querySelectorAll('[data-ekman-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-ekman-cam');
      if (mode === 'top') Object.assign(camera3d, { ekmanYawDeg: 0, ekmanPitchDeg: 74, ekmanZoom: 1.02 });
      else if (mode === 'side') Object.assign(camera3d, { ekmanYawDeg: 0, ekmanPitchDeg: 7, ekmanZoom: 1.05 });
      else Object.assign(camera3d, { ekmanYawDeg: -26, ekmanPitchDeg: 24, ekmanZoom: 1.0 });
      document.querySelectorAll('[data-ekman-cam]').forEach((b) => b.classList.toggle('is-active', b === btn));
      drawCurrent();
    });
  });
  document.querySelectorAll('[data-enso-cam]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.getAttribute('data-enso-cam');
      if (mode === 'top') Object.assign(camera3d, { ensoYawDeg: 0, ensoPitchDeg: 68, ensoZoom: 1.0 });
      else if (mode === 'side') Object.assign(camera3d, { ensoYawDeg: 0, ensoPitchDeg: 5, ensoZoom: 1.05 });
      else Object.assign(camera3d, { ensoYawDeg: -14, ensoPitchDeg: 22, ensoZoom: 1.0 });
      document.querySelectorAll('[data-enso-cam]').forEach((b) => b.classList.toggle('is-active', b === btn));
      drawCurrent();
    });
  });

  document.querySelectorAll('[data-monsoon-month]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.monthIndex = Number(btn.getAttribute('data-monsoon-month'));
      syncMonthSliders(state.monthIndex);
      syncContextualControls();
      renderQuickBar();
      drawCurrent();
    });
  });

  document.querySelectorAll('[data-oni-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.oniIndex = Number(btn.getAttribute('data-oni-preset'));
      syncControlsFromState();
      renderQuickBar();
      drawCurrent();
    });
  });

  const bindSeg = (attr, stateKey, onAfter) => {
    document.querySelectorAll(`[${attr}]`).forEach((btn) => {
      btn.addEventListener('click', () => {
        const raw = btn.getAttribute(attr);
        state[stateKey] = attr === 'data-ekman-wind' ? Number(raw) : raw;
        document.querySelectorAll(`[${attr}]`).forEach((b) => b.classList.toggle('is-active', b === btn));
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
  bindSeg('data-m4a-proj', 'mode4AProjection', () => { syncCanvasCursor(); });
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

    const chkRot = document.getElementById('chkRotatingEarth');
    if (chkRot) chkRot.checked = state.omegaScale > 0.08;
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
      ['data-ekman-wind', 'ekmanWindDirDeg']
    ]) {
      document.querySelectorAll(`[${attr}]`).forEach((b) => {
        const active = String(b.getAttribute(attr)) === String(state[key]);
        b.classList.toggle('is-active', active);
        b.setAttribute('aria-pressed', String(active));
      });
    }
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
      : `${state.stormRadiusKm} km`);
    setTxt('slIsobarCurveVal', `${state.isobarCurvaturePct}%`);
    setTxt('slFrictionVal', state.altitudeMode === 'geostrophic'
      ? (Math.abs(state.latDeg) < 2 ? '0.00 (ไร้ CF)' : (state.isobarCurvaturePct >= 50 ? '0.00 (พายุ PGF=CF)' : '0.00 (PGF = CF)'))
      : (state.altitudeMode === 'upper' ? '0.00 (Gradient Wind)' : state.frictionCoeff.toFixed(2)));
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
      } else if (activePtrs.size === 2 && orbit !== '1A') {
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
      if (activePtrs.size === 2 && orbit && orbit !== '1A') {
        const pts = [...activePtrs.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (lastPinchDist && lastPinchDist > 8) {
          const scale = dist / lastPinchDist;
          if (orbit === '3A') camera3d.zoom = Math.max(0.72, Math.min(1.85, camera3d.zoom * scale));
          else if (orbit === '2A-3d') camera3d.localZoom = Math.max(0.68, Math.min(1.85, camera3d.localZoom * scale));
          else if (orbit === '4A') camera3d.ocean4AZoom = Math.max(0.72, Math.min(1.85, camera3d.ocean4AZoom * scale));
          else if (orbit === '4D') camera3d.thcZoom = Math.max(0.72, Math.min(1.85, camera3d.thcZoom * scale));
          else if (orbit === '4C') camera3d.ekmanZoom = Math.max(0.68, Math.min(1.85, camera3d.ekmanZoom * scale));
          else if (orbit === '4B') camera3d.ensoZoom = Math.max(0.68, Math.min(1.85, camera3d.ensoZoom * scale));
          scheduleCameraDraw();
        }
        lastPinchDist = dist;
        return;
      }
      if (!dragging) return;
      const dx = e.clientX - lx;
      const dy = e.clientY - ly;
      if (orbit === '1A') {
        camera3d.earth1AYawDeg = ((camera3d.earth1AYawDeg - dx * 0.45) % 360 + 360) % 360;
      } else if (orbit === '2A-3d') {
        camera3d.localYawDeg -= dx * 0.45;
        camera3d.localPitchDeg = Math.max(6, Math.min(72, camera3d.localPitchDeg + dy * 0.35));
      } else if (orbit === '3A') {
        camera3d.yawDeg -= dx * 0.45;
        camera3d.pitchDeg = Math.max(-65, Math.min(65, camera3d.pitchDeg + dy * 0.35));
      } else if (orbit === '4A') {
        camera3d.ocean4AYawDeg -= dx * 0.45;
        camera3d.ocean4APitchDeg = Math.max(-65, Math.min(65, camera3d.ocean4APitchDeg + dy * 0.35));
      } else if (orbit === '4D') {
        camera3d.thcYawDeg -= dx * 0.45;
        camera3d.thcPitchDeg = Math.max(-65, Math.min(65, camera3d.thcPitchDeg + dy * 0.35));
      } else if (orbit === '4C') {
        camera3d.ekmanYawDeg -= dx * 0.50;
        camera3d.ekmanPitchDeg = Math.max(4, Math.min(78, camera3d.ekmanPitchDeg + dy * 0.38));
      } else if (orbit === '4B') {
        camera3d.ensoYawDeg -= dx * 0.48;
        camera3d.ensoPitchDeg = Math.max(2, Math.min(72, camera3d.ensoPitchDeg + dy * 0.38));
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
      if (!orbit || orbit === '1A') return;
      e.preventDefault();
      const dz = e.deltaY > 0 ? -0.08 : 0.08;
      if (orbit === '3A') camera3d.zoom = Math.max(0.72, Math.min(1.85, camera3d.zoom + dz));
      else if (orbit === '2A-3d') camera3d.localZoom = Math.max(0.68, Math.min(1.85, camera3d.localZoom + dz));
      else if (orbit === '4A') camera3d.ocean4AZoom = Math.max(0.72, Math.min(1.85, camera3d.ocean4AZoom + dz));
      else if (orbit === '4D') camera3d.thcZoom = Math.max(0.72, Math.min(1.85, camera3d.thcZoom + dz));
      else if (orbit === '4C') camera3d.ekmanZoom = Math.max(0.68, Math.min(1.85, camera3d.ekmanZoom + dz));
      else if (orbit === '4B') camera3d.ensoZoom = Math.max(0.68, Math.min(1.85, camera3d.ensoZoom + dz));
      scheduleCameraDraw();
    }, { passive: false });

    canvas.addEventListener('keydown', (e) => {
      const orbit = isOrbitActive();
      if (!orbit) return;
      const stepYaw = 6;
      const stepPitch = 5;
      let handled = true;
      if (e.key === 'ArrowLeft') {
        if (orbit === '1A') camera3d.earth1AYawDeg = ((camera3d.earth1AYawDeg + stepYaw) % 360 + 360) % 360;
        else if (orbit === '2A-3d') camera3d.localYawDeg -= stepYaw;
        else if (orbit === '3A') camera3d.yawDeg = ((camera3d.yawDeg + stepYaw) % 360 + 360) % 360;
        else if (orbit === '4A') camera3d.ocean4AYawDeg = ((camera3d.ocean4AYawDeg + stepYaw) % 360 + 360) % 360;
        else if (orbit === '4D') camera3d.thcYawDeg = ((camera3d.thcYawDeg + stepYaw) % 360 + 360) % 360;
        else if (orbit === '4C') camera3d.ekmanYawDeg -= stepYaw;
        else if (orbit === '4B') camera3d.ensoYawDeg -= stepYaw;
      } else if (e.key === 'ArrowRight') {
        if (orbit === '1A') camera3d.earth1AYawDeg = ((camera3d.earth1AYawDeg - stepYaw) % 360 + 360) % 360;
        else if (orbit === '2A-3d') camera3d.localYawDeg += stepYaw;
        else if (orbit === '3A') camera3d.yawDeg = ((camera3d.yawDeg - stepYaw) % 360 + 360) % 360;
        else if (orbit === '4A') camera3d.ocean4AYawDeg = ((camera3d.ocean4AYawDeg - stepYaw) % 360 + 360) % 360;
        else if (orbit === '4D') camera3d.thcYawDeg = ((camera3d.thcYawDeg - stepYaw) % 360 + 360) % 360;
        else if (orbit === '4C') camera3d.ekmanYawDeg += stepYaw;
        else if (orbit === '4B') camera3d.ensoYawDeg += stepYaw;
      } else if (e.key === 'ArrowUp' && orbit !== '1A') {
        if (orbit === '2A-3d') camera3d.localPitchDeg = Math.max(4, Math.min(72, camera3d.localPitchDeg + stepPitch));
        else if (orbit === '3A') camera3d.pitchDeg = Math.max(-65, Math.min(65, camera3d.pitchDeg + stepPitch));
        else if (orbit === '4A') camera3d.ocean4APitchDeg = Math.max(-65, Math.min(65, camera3d.ocean4APitchDeg + stepPitch));
        else if (orbit === '4D') camera3d.thcPitchDeg = Math.max(-65, Math.min(65, camera3d.thcPitchDeg + stepPitch));
        else if (orbit === '4C') camera3d.ekmanPitchDeg = Math.max(4, Math.min(78, camera3d.ekmanPitchDeg + stepPitch));
        else if (orbit === '4B') camera3d.ensoPitchDeg = Math.max(2, Math.min(72, camera3d.ensoPitchDeg + stepPitch));
      } else if (e.key === 'ArrowDown' && orbit !== '1A') {
        if (orbit === '2A-3d') camera3d.localPitchDeg = Math.max(4, Math.min(72, camera3d.localPitchDeg - stepPitch));
        else if (orbit === '3A') camera3d.pitchDeg = Math.max(-65, Math.min(65, camera3d.pitchDeg - stepPitch));
        else if (orbit === '4A') camera3d.ocean4APitchDeg = Math.max(-65, Math.min(65, camera3d.ocean4APitchDeg - stepPitch));
        else if (orbit === '4D') camera3d.thcPitchDeg = Math.max(-65, Math.min(65, camera3d.thcPitchDeg - stepPitch));
        else if (orbit === '4C') camera3d.ekmanPitchDeg = Math.max(4, Math.min(78, camera3d.ekmanPitchDeg - stepPitch));
        else if (orbit === '4B') camera3d.ensoPitchDeg = Math.max(2, Math.min(72, camera3d.ensoPitchDeg - stepPitch));
      } else if ((e.key === '+' || e.key === '=') && orbit !== '1A') {
        if (orbit === '2A-3d') camera3d.localZoom = Math.max(0.68, Math.min(1.85, camera3d.localZoom + 0.08));
        else if (orbit === '3A') camera3d.zoom = Math.max(0.72, Math.min(1.85, camera3d.zoom + 0.08));
        else if (orbit === '4A') camera3d.ocean4AZoom = Math.max(0.72, Math.min(1.85, camera3d.ocean4AZoom + 0.08));
        else if (orbit === '4D') camera3d.thcZoom = Math.max(0.72, Math.min(1.85, camera3d.thcZoom + 0.08));
        else if (orbit === '4C') camera3d.ekmanZoom = Math.max(0.68, Math.min(1.85, camera3d.ekmanZoom + 0.08));
        else if (orbit === '4B') camera3d.ensoZoom = Math.max(0.68, Math.min(1.85, camera3d.ensoZoom + 0.08));
      } else if ((e.key === '-' || e.key === '_') && orbit !== '1A') {
        if (orbit === '2A-3d') camera3d.localZoom = Math.max(0.68, Math.min(1.85, camera3d.localZoom - 0.08));
        else if (orbit === '3A') camera3d.zoom = Math.max(0.72, Math.min(1.85, camera3d.zoom - 0.08));
        else if (orbit === '4A') camera3d.ocean4AZoom = Math.max(0.72, Math.min(1.85, camera3d.ocean4AZoom - 0.08));
        else if (orbit === '4D') camera3d.thcZoom = Math.max(0.72, Math.min(1.85, camera3d.thcZoom - 0.08));
        else if (orbit === '4C') camera3d.ekmanZoom = Math.max(0.68, Math.min(1.85, camera3d.ekmanZoom - 0.08));
        else if (orbit === '4B') camera3d.ensoZoom = Math.max(0.68, Math.min(1.85, camera3d.ensoZoom - 0.08));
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
  const splitNarrowMql = window.matchMedia?.('(max-width: 1023px)');
  const handleLayout = () => {
    const isWide = window.innerWidth >= 1100 && window.innerHeight > 540;
    if (lastIsWide && !isWide) {
      if (mechBar && !mechBar.hidden) setMechBarOpen(false);
    }
    lastIsWide = isWide;
    setQuickBarOpen(window.innerWidth < 1100 && window.innerHeight > 540 && !quickUserClosed && state.activeMode !== 'charts');
    if (!quickWrap?.hidden && !quickBar?.contains(document.activeElement)) renderQuickBar();
    if (state.splitActive && (splitNarrowMql?.matches || window.innerWidth < 1024)) {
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
    disposeStabilityDioramaEngine();
    disposeOceanDioramaEngine();
    disposeGlobeEngine();
  });

  if ('serviceWorker' in navigator && /^https?:$/i.test(window.location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  syncLayerCheckboxes();
  syncControlsFromState();
  syncContextualControls();
  renderMissionList();
  renderSubViewBar();
  renderQuickBar();
  setPlaying(false);
  drawCurrent();

  loadGeoData()
    .then(() => {
      invalidateLayoutCache();
      drawCurrent();
    })
    .catch(() => {});

  return { state, camera3d, switchMode };
}

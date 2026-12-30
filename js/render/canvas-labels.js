/**
 * Textbook-Clean Scientific Canvas Typography (Zero Pill-Badge Rule)
 * & Offscreen Canvas Static Backdrop Cache.
 * Rule 8 (AGENTS.md) & Section 10 (mobile-sim-ux/SKILL.md).
 */

import {
  getCleanLabelColors as getBaseCleanLabelColors,
  measureCleanLabel,
  labelCollisionGuard,
  drawCleanLabel as drawBaseCleanLabel,
  flushCleanLabels as flushBaseCleanLabels,
  measureStageHudAvoidRects
} from '../../share/canvas-labels.js?v=11';

export { measureCleanLabel, labelCollisionGuard, measureStageHudAvoidRects };

export function getDefaultLayerVisibility(viewportWidth = 1280, viewportHeight = 800) {
  const w = Number(viewportWidth) || 1280;
  const h = Number(viewportHeight) || 800;
  const isNarrowPortrait = w <= 640 && h >= w;
  return {
    showSecondaryLabels: !isNarrowPortrait,
    showForceVectors: true,
    showCrossSection: true,
    showIsobars: true
  };
}

const METEO_DARK_EXTRA = {
  highH: '#60a5fa',
  lowL: '#f87171',
  accent: '#34d399',
  itcz: '#fbbf24'
};
const METEO_LIGHT_EXTRA = {
  highH: '#2563eb',
  lowL: '#dc2626',
  accent: '#047857',
  itcz: '#b45309'
};

export function getCleanLabelColors(isDark = true) {
  return getBaseCleanLabelColors(isDark, METEO_DARK_EXTRA, METEO_LIGHT_EXTRA);
}

export function drawCleanLabel(ctx, text, sx, sy, bounds = null, opts = {}) {
  const isDark = opts.isDark !== false;
  return drawBaseCleanLabel(ctx, text, sx, sy, bounds, { ...opts, palette: opts.palette || getCleanLabelColors(isDark) });
}

export function resetCanvasOverlayRects() {
  if (typeof window !== 'undefined') window.__ggCanvasOverlayRects = [];
}

export function recordCanvasOverlayRect(rect) {
  if (typeof window === 'undefined' || !rect) return;
  if (!Array.isArray(window.__ggCanvasOverlayRects)) window.__ggCanvasOverlayRects = [];
  if (window.__ggCanvasOverlayRects.length >= 160) return;
  if (!Number.isFinite(rect.x) || !Number.isFinite(rect.y)) return;
  window.__ggCanvasOverlayRects.push({
    kind: rect.kind || 'label',
    text: rect.text ? String(rect.text).slice(0, 40) : '',
    x: Math.round(rect.x),
    y: Math.round(rect.y),
    w: Math.round(rect.w || 0),
    h: Math.round(rect.h || 0),
    priority: rect.priority ?? 1,
    isVectorLabel: Boolean(rect.isVectorLabel),
    ownerBounds: rect.ownerBounds || null
  });
}

export function flushCleanLabels(ctx, queue, bounds, opts = {}) {
  const isDark = opts.isDark !== false;
  const palette = opts.palette || getCleanLabelColors(isDark);
  const measured = queue.map((item) => ({
    ...item,
    ...measureCleanLabel(ctx, item.text, item.opts)
  }));
  const hudAvoid = opts.avoidRects || (ctx?.canvas?.isConnected ? measureStageHudAvoidRects(ctx.canvas) : []);
  const placed = labelCollisionGuard(measured, bounds, {
    minGap: opts.minGap ?? 4,
    avoidCircles: opts.avoidCircles || [],
    avoidRects: hudAvoid,
    dropSecondaryOnOverlap: Boolean(opts.dropSecondary)
  });
  for (const item of placed) {
    drawBaseCleanLabel(ctx, item.text, item.sx, item.sy, bounds, { ...item.opts, isDark, palette });
    const align = item.opts?.align || 'center';
    const left = align === 'left' ? item.sx : (align === 'right' ? item.sx - item.w : item.sx - item.w / 2);
    recordCanvasOverlayRect({
      kind: 'label',
      text: item.text,
      x: left,
      y: item.sy - item.h / 2,
      w: item.w,
      h: item.h,
      priority: item.opts?.priority ?? 1,
      isVectorLabel: Boolean(item.opts?.isVectorLabel),
      ownerBounds: item.opts?.ownerBounds || null
    });
  }
}

export function drawArrow2D(ctx, x1, y1, x2, y2, color, width = 2.2, dash = null, headLen = 8) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 4) return;
  const ux = dx / len;
  const uy = dy / len;
  const h = Math.min(headLen, Math.max(5.5, len * 0.32));

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  if (Array.isArray(dash) && dash.length > 0) ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(x2 - ux * h - uy * h * 0.48, y2 - uy * h + ux * h * 0.48);
  ctx.lineTo(x2 - ux * h + uy * h * 0.48, y2 - uy * h - ux * h * 0.48);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  recordCanvasOverlayRect({ kind: 'arrow', x: x2 - 4, y: y2 - 4, w: 8, h: 8 });
}

/**
 * Shared Textbook Illustration Primitives (v6) — Zero roundRect pill badges!
 */
export function drawVolumetricCloud(ctx, cx, cy, scale = 1, { isDark = true, storm = false, flatBase = true } = {}) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  const w = storm ? 46 : 36;
  const h = storm ? 26 : 19;
  const g = ctx.createLinearGradient(0, -h * 1.15, 0, h * 0.48);
  if (storm) {
    if (isDark) {
      g.addColorStop(0, '#cbd5e1');
      g.addColorStop(0.45, '#64748b');
      g.addColorStop(1, '#334155');
    } else {
      g.addColorStop(0, '#f8fafc');
      g.addColorStop(0.5, '#94a3b8');
      g.addColorStop(1, '#475569');
    }
  } else if (isDark) {
    g.addColorStop(0, '#f1f5f9');
    g.addColorStop(0.65, '#cbd5e1');
    g.addColorStop(1, '#64748b');
  } else {
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.65, '#e2e8f0');
    g.addColorStop(1, '#94a3b8');
  }

  ctx.beginPath();
  ctx.moveTo(-w * 0.85, h * 0.35);
  ctx.bezierCurveTo(-w * 1.08, h * 0.12, -w * 0.96, -h * 0.45, -w * 0.56, -h * 0.48);
  ctx.bezierCurveTo(-w * 0.52, -h * 1.02, -w * 0.08, -h * 1.16, w * 0.10, -h * 0.78);
  ctx.bezierCurveTo(w * 0.32, -h * 1.08, w * 0.68, -h * 0.90, w * 0.66, -h * 0.46);
  ctx.bezierCurveTo(w * 1.04, -h * 0.38, w * 1.08, h * 0.16, w * 0.82, h * 0.35);
  if (flatBase) {
    ctx.lineTo(-w * 0.85, h * 0.35);
  } else {
    ctx.quadraticCurveTo(0, h * 0.54, -w * 0.85, h * 0.35);
  }
  ctx.closePath();
  ctx.fillStyle = g;
  ctx.fill();

  // Subtle bright sunlit rim along upper crown
  ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.38)' : 'rgba(255, 255, 255, 0.82)';
  ctx.lineWidth = 1.0;
  ctx.stroke();
  ctx.restore();
}

export function drawWaveWaterBody(ctx, xLeft, yTopL, xRight, yTopR, yBot, { waveAmp = 2.6, waveFreq = 0.055, wavePhase = 0, fillStyle = '#0284c7', crestColor = null } = {}) {
  const span = Math.max(8, xRight - xLeft);
  const steps = Math.max(16, Math.min(72, Math.round(span / 8)));
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i <= steps; i += 1) {
    const f = i / steps;
    const x = xLeft + f * span;
    const baseY = yTopL + (yTopR - yTopL) * f;
    const y = baseY + Math.sin(x * waveFreq + wavePhase) * waveAmp;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineTo(xRight, yBot);
  ctx.lineTo(xLeft, yBot);
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();

  if (crestColor) {
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const f = i / steps;
      const x = xLeft + f * span;
      const baseY = yTopL + (yTopR - yTopL) * f;
      const y = baseY + Math.sin(x * waveFreq + wavePhase) * waveAmp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = crestColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.restore();
}

export function drawSunDisc(ctx, cx, cy, r = 14, isDark = true) {
  ctx.save();
  const glow = ctx.createRadialGradient(cx, cy, r * 0.4, cx, cy, r * 2.5);
  glow.addColorStop(0, isDark ? 'rgba(253, 224, 71, 0.55)' : 'rgba(251, 191, 36, 0.52)');
  glow.addColorStop(0.5, isDark ? 'rgba(251, 191, 36, 0.16)' : 'rgba(245, 158, 11, 0.14)');
  glow.addColorStop(1, 'rgba(245, 158, 11, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 2.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (r * 1.22), cy + Math.sin(a) * (r * 1.22));
    ctx.lineTo(cx + Math.cos(a) * (r * 1.62), cy + Math.sin(a) * (r * 1.62));
    ctx.stroke();
  }

  const core = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.1, cx, cy, r);
  core.addColorStop(0, '#fef08a');
  core.addColorStop(0.65, '#fbbf24');
  core.addColorStop(1, '#f59e0b');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export function drawCrescentMoonAndStars(ctx, cx, cy, r = 12, isDark = true) {
  ctx.save();
  const halo = ctx.createRadialGradient(cx, cy, r * 0.5, cx, cy, r * 2.2);
  halo.addColorStop(0, isDark ? 'rgba(226, 232, 240, 0.24)' : 'rgba(148, 163, 184, 0.22)');
  halo.addColorStop(1, 'rgba(226, 232, 240, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 2.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isDark ? '#e2e8f0' : '#475569';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0.25 * Math.PI, 1.75 * Math.PI, false);
  ctx.quadraticCurveTo(cx - r * 0.2, cy, cx + r * Math.cos(0.25 * Math.PI), cy + r * Math.sin(0.25 * Math.PI));
  ctx.closePath();
  ctx.fill();

  // Tiny nearby stars
  ctx.fillStyle = isDark ? 'rgba(241, 245, 249, 0.80)' : 'rgba(100, 116, 139, 0.45)';
  for (const [ox, oy, sr] of [[-26, -12, 1.3], [-42, 6, 1.0], [22, -16, 1.4], [34, 4, 1.1], [-12, 18, 0.9]]) {
    ctx.beginPath();
    ctx.arc(cx + ox, cy + oy, sr, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawTreeDetailed(ctx, x, y, scale = 1, foliageColor = '#22c55e', shadowColor = '#15803d', trunkColor = '#78350f') {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // Subtle grounded cast shadow
  ctx.fillStyle = 'rgba(2, 6, 23, 0.24)';
  ctx.beginPath();
  ctx.ellipse(0, 1.0, 9.5, 2.3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Organic tapered trunk with root flare & Y-branch limbs
  ctx.fillStyle = trunkColor;
  ctx.beginPath();
  ctx.moveTo(-3.1, 1.2);
  ctx.quadraticCurveTo(-1.8, -5.5, -1.4, -12.5);
  ctx.lineTo(-4.8, -17.5);
  ctx.lineTo(-3.3, -18.2);
  ctx.lineTo(-0.4, -13.6);
  ctx.lineTo(0.8, -13.8);
  ctx.lineTo(4.0, -18.0);
  ctx.lineTo(5.2, -17.0);
  ctx.lineTo(1.6, -12.2);
  ctx.quadraticCurveTo(1.9, -5.2, 3.2, 1.2);
  ctx.closePath();
  ctx.fill();

  // Shaded lower multi-lobe scalloped canopy (Bezier silhouette — zero flat circles!)
  ctx.fillStyle = shadowColor;
  ctx.beginPath();
  ctx.moveTo(-10.5, -14.2);
  ctx.bezierCurveTo(-12.6, -18.6, -9.2, -23.4, -4.6, -23.2);
  ctx.bezierCurveTo(-2.4, -27.2, 3.4, -27.2, 5.4, -23.0);
  ctx.bezierCurveTo(10.0, -22.8, 12.6, -18.2, 10.2, -14.0);
  ctx.quadraticCurveTo(4.2, -10.8, 0, -11.6);
  ctx.quadraticCurveTo(-4.8, -10.8, -10.5, -14.2);
  ctx.closePath();
  ctx.fill();

  // Sunlit upper crown foliage cluster
  ctx.fillStyle = foliageColor;
  ctx.beginPath();
  ctx.moveTo(-8.8, -17.6);
  ctx.bezierCurveTo(-9.6, -21.8, -6.2, -24.8, -2.4, -24.2);
  ctx.bezierCurveTo(-0.8, -28.0, 4.4, -27.6, 5.8, -23.6);
  ctx.bezierCurveTo(9.2, -22.8, 10.2, -18.8, 7.6, -16.8);
  ctx.quadraticCurveTo(2.4, -15.4, -1.6, -16.6);
  ctx.quadraticCurveTo(-5.6, -15.6, -8.8, -17.6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawConiferSilhouette2D(ctx, x, y, scale = 1, lightCol = '#1f6f43', darkCol = '#124229', trunkCol = '#5c3318') {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  ctx.fillStyle = 'rgba(2, 6, 23, 0.22)';
  ctx.beginPath();
  ctx.ellipse(0, 1.0, 7.5, 2.0, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = trunkCol;
  ctx.fillRect(-1.5, -8, 3.0, 9.2);

  const tiers = [
    { topY: -22, botY: -7.5, halfW: 9.8 },
    { topY: -29, botY: -14.5, halfW: 7.8 },
    { topY: -36, botY: -22.0, halfW: 5.5 }
  ];
  for (const t of tiers) {
    ctx.fillStyle = darkCol;
    ctx.beginPath();
    ctx.moveTo(0, t.topY);
    ctx.quadraticCurveTo(t.halfW * 0.45, (t.topY + t.botY) * 0.56, t.halfW, t.botY);
    ctx.quadraticCurveTo(0, t.botY + 2.4, -t.halfW, t.botY);
    ctx.quadraticCurveTo(-t.halfW * 0.45, (t.topY + t.botY) * 0.56, 0, t.topY);
    ctx.closePath();
    ctx.fill();

    // Sunlit left bough edge
    ctx.fillStyle = lightCol;
    ctx.beginPath();
    ctx.moveTo(0, t.topY);
    ctx.quadraticCurveTo(-t.halfW * 0.36, (t.topY + t.botY) * 0.56, -t.halfW * 0.88, t.botY - 0.6);
    ctx.quadraticCurveTo(-t.halfW * 0.20, t.botY + 0.6, 0.4, t.botY - 1.4);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

export function drawLayeredBotanicalForest(ctx, x, y, w, h, { isDark = true, clearCenterHalfW = 48 } = {}) {
  ctx.save();
  const cx = x + w * 0.5;
  const ridgeY = (px) => {
    const u = (px - x) / Math.max(1, w);
    return y + Math.sin(u * Math.PI * 3.1 + 0.4) * 3.6 + Math.cos(u * Math.PI * 6.7 - 0.8) * 1.8;
  };

  // 1) Distant rolling treeline silhouette behind the soil bank (clears center corridor)
  ctx.fillStyle = isDark ? 'rgba(13, 62, 42, 0.72)' : 'rgba(21, 94, 58, 0.48)';
  ctx.beginPath();
  ctx.moveTo(x, y + 6);
  const bgSteps = Math.max(24, Math.round(w / 18));
  for (let i = 0; i <= bgSteps; i += 1) {
    const px = x + (i / bgSteps) * w;
    const distC = Math.abs(px - cx);
    const clearDip = distC < clearCenterHalfW ? 0.14 : Math.min(1, (distC - clearCenterHalfW) / 36);
    const crownH = (12 + Math.abs(Math.sin(i * 1.37)) * 18 + Math.abs(Math.cos(i * 2.13)) * 8) * clearDip;
    ctx.lineTo(px, ridgeY(px) - crownH);
  }
  ctx.lineTo(x + w, y + 6);
  ctx.closePath();
  ctx.fill();

  // 2) Rolling organic soil & mossy meadow bank (no flat rectangular top edge!)
  const soil = ctx.createLinearGradient(0, y - 4, 0, y + h);
  soil.addColorStop(0, isDark ? '#1e7a43' : '#16a34a');
  soil.addColorStop(0.26, isDark ? '#134e2c' : '#15803d');
  soil.addColorStop(0.62, isDark ? '#3a2a1e' : '#6c3e20');
  soil.addColorStop(1, isDark ? '#271c15' : '#4f2c15');
  ctx.fillStyle = soil;
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  for (let i = 0; i <= bgSteps; i += 1) {
    const px = x + (i / bgSteps) * w;
    ctx.lineTo(px, ridgeY(px));
  }
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
  ctx.fill();

  // Soft grass highlight rim
  ctx.strokeStyle = isDark ? 'rgba(74, 222, 128, 0.34)' : 'rgba(134, 239, 172, 0.65)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i <= bgSteps; i += 1) {
    const px = x + (i / bgSteps) * w;
    const py = ridgeY(px);
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  // 3) Varied multi-species midground & foreground forest (12..28 trees, clear center ray corridor)
  const treeCount = Math.max(12, Math.min(28, Math.round(w / 40)));
  for (let t = 0; t < treeCount; t += 1) {
    const jitter = (Math.sin(t * 4.37 + 1.1) * 0.5) * (w / treeCount) * 0.48;
    const tx = x + 18 + (t / Math.max(1, treeCount - 1)) * (w - 36) + jitter;
    if (Math.abs(tx - cx) < clearCenterHalfW) continue;
    const baseY = ridgeY(tx) + 2;
    const sc = 0.72 + ((t * 37) % 10) * 0.088;
    if (t % 3 === 1) {
      drawConiferSilhouette2D(
        ctx, tx, baseY, sc * 0.96,
        isDark ? '#2f8f54' : '#228b4e',
        isDark ? '#14442a' : '#124a2b',
        isDark ? '#4a2c18' : '#5c3318'
      );
    } else {
      drawTreeDetailed(
        ctx, tx, baseY, sc,
        isDark ? (t % 2 === 0 ? '#32a852' : '#40b85c') : '#22c55e',
        isDark ? '#14522a' : '#15803d',
        isDark ? '#4d2c17' : '#613419'
      );
    }
  }

  // 4) Low botanical shrub tufts along foreground edge (leaving center ray corridor clear)
  const bushCount = Math.max(8, Math.round(w / 62));
  for (let b = 0; b < bushCount; b += 1) {
    const bx = x + 28 + (b / Math.max(1, bushCount - 1)) * (w - 56);
    if (Math.abs(bx - cx) < clearCenterHalfW + 8) continue;
    const by = ridgeY(bx) + 3;
    const r = 6 + (b % 3) * 2.4;
    ctx.fillStyle = isDark ? '#16552f' : '#166534';
    ctx.beginPath();
    ctx.ellipse(bx, by - r * 0.25, r * 1.3, r * 0.58, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

let backdropCache = { canvas: null, width: 0, height: 0, dpr: 0, isDark: null };

function paintBackdrop(ctx, width, height, isDark) {
  if (isDark) {
    const grad = ctx.createRadialGradient(
      width * 0.5, height * 0.42, 20,
      width * 0.5, height * 0.5, Math.max(width, height) * 0.78
    );
    grad.addColorStop(0, '#0b1929');
    grad.addColorStop(0.58, '#060c19');
    grad.addColorStop(1, '#030712');
    ctx.fillStyle = grad;
  } else {
    // Atmospheric sky gradient so white 3D clouds, snow & solar beams pop vividly in Light Mode!
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#cfe4fc');
    grad.addColorStop(0.52, '#e8f2ff');
    grad.addColorStop(1, '#f5f9ff');
    ctx.fillStyle = grad;
  }
  ctx.fillRect(0, 0, width, height);

  // Subtle coordinate dot grid
  ctx.fillStyle = isDark ? 'rgba(52, 211, 153, 0.08)' : 'rgba(4, 120, 87, 0.08)';
  const step = 34;
  for (let x = step / 2; x < width; x += step) {
    for (let y = step / 2; y < height; y += step) {
      ctx.fillRect(x, y, 1.3, 1.3);
    }
  }
}

export function drawStaticBackdrop(ctx, width, height, isDark = true, dpr = 1) {
  if (typeof document === 'undefined') {
    paintBackdrop(ctx, width, height, isDark);
    return;
  }
  const cDpr = Math.max(1, Math.min(2, dpr || 1));
  if (
    !backdropCache.canvas
    || backdropCache.width !== width
    || backdropCache.height !== height
    || backdropCache.dpr !== cDpr
    || backdropCache.isDark !== isDark
  ) {
    const off = document.createElement('canvas');
    off.width = Math.max(1, Math.round(width * cDpr));
    off.height = Math.max(1, Math.round(height * cDpr));
    const octx = off.getContext('2d');
    if (octx) {
      octx.setTransform(cDpr, 0, 0, cDpr, 0, 0);
      paintBackdrop(octx, width, height, isDark);
      backdropCache = { canvas: off, width, height, dpr: cDpr, isDark };
    } else {
      paintBackdrop(ctx, width, height, isDark);
      return;
    }
  }
  ctx.drawImage(backdropCache.canvas, 0, 0, width, height);
}

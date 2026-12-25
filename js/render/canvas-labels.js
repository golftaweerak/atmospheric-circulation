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
  flushCleanLabels as flushBaseCleanLabels
} from '../../share/canvas-labels.js?v=10';

export { measureCleanLabel, labelCollisionGuard };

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

export function flushCleanLabels(ctx, queue, bounds, opts = {}) {
  const isDark = opts.isDark !== false;
  return flushBaseCleanLabels(ctx, queue, bounds, { ...opts, palette: opts.palette || getCleanLabelColors(isDark) });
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

  // Tapered trunk
  ctx.fillStyle = trunkColor;
  ctx.beginPath();
  ctx.moveTo(-2.2, 0);
  ctx.lineTo(-1.1, -11);
  ctx.lineTo(1.1, -11);
  ctx.lineTo(2.2, 0);
  ctx.closePath();
  ctx.fill();

  // Shaded lower foliage
  ctx.fillStyle = shadowColor;
  ctx.beginPath();
  ctx.arc(-4.2, -11.5, 4.6, 0, Math.PI * 2);
  ctx.arc(4.2, -11.5, 4.6, 0, Math.PI * 2);
  ctx.arc(0, -11, 5.2, 0, Math.PI * 2);
  ctx.fill();

  // Sunlit upper canopy puffs
  ctx.fillStyle = foliageColor;
  ctx.beginPath();
  ctx.arc(-2.6, -14.8, 4.3, 0, Math.PI * 2);
  ctx.arc(2.6, -14.2, 4.1, 0, Math.PI * 2);
  ctx.arc(0, -17.4, 4.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

let backdropCache = { canvas: null, width: 0, height: 0, dpr: 0, isDark: null };

function paintBackdrop(ctx, width, height, isDark) {
  const grad = ctx.createRadialGradient(
    width * 0.5, height * 0.42, 20,
    width * 0.5, height * 0.5, Math.max(width, height) * 0.78
  );
  if (isDark) {
    grad.addColorStop(0, '#0b1929');
    grad.addColorStop(0.58, '#060c19');
    grad.addColorStop(1, '#030712');
  } else {
    grad.addColorStop(0, '#f8fafc');
    grad.addColorStop(0.65, '#eef6f3');
    grad.addColorStop(1, '#e1f0ea');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle coordinate dot grid
  ctx.fillStyle = isDark ? 'rgba(52, 211, 153, 0.08)' : 'rgba(5, 150, 105, 0.11)';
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

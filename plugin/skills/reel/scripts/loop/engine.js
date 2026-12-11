// Shared frame for short silent loops: house background, title block, punch line, logo badge, and
// the crossfade back into frame 0. A scene module supplies the motion and calls run() with it.
//
//   import { run, text, rich, clamp, smooth, fadeWin } from './engine.js';
//   run({ async build(ctx) {}, draw(g, t, ctx) {} });
//
// The render seeks frames out of order, so draw(t) must depend on nothing but t.

const O = window.LOOP || {};
export const W = O.width || 1080;
export const H = O.height || 1920;
export const DUR = O.duration || 8;
export const FONT = O.font ? 'LoopFont' : 'Montserrat, Helvetica, Arial, sans-serif';
export const GOLD = O.accent || '#ffd678';
export const INK = '#eef1ff';
export const MUTED = '#a5adc9';
const LOOP = O.loop ?? 0;

export const clamp = (v, a = 0, b = 1) => Math.min(Math.max(v, a), b);
export const smooth = (k) => { const x = clamp(k); return x * x * (3 - 2 * x); };
export const lerp = (a, b, k) => a + (b - a) * k;
export const easeOut = (k) => 1 - Math.pow(1 - clamp(k), 3);
export const easeInOut = (k) => (clamp(k) < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

// 1 inside [from, to], ramping over `fade` seconds at each end. `to` null = stays up.
export function fadeWin(t, [from, to], fade = 0.4) {
  let a = smooth((t - from) / fade);
  if (to != null) a *= smooth((to - t) / fade);
  return clamp(a);
}

export function text(g, s, x, y, { size = 30, weight = 600, color = INK, align = 'center', spacing = 0, alpha = 1, shadow = false } = {}) {
  if (alpha <= 0 || s == null || s === '') return;
  g.save();
  g.globalAlpha = alpha;
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.letterSpacing = `${spacing}px`;
  g.font = `${weight} ${size}px ${FONT}`;
  if (shadow) { g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 14; }
  g.fillText(s, x, y);
  g.restore();
}

// One centred line where *starred* runs are drawn in the accent colour.
export function rich(g, line, x, y, { size, weight = 600, color = INK, accent = GOLD, spacing = 0, alpha = 1 }) {
  if (alpha <= 0) return;
  const parts = line.split('*').map((s, i) => ({ s, hot: i % 2 === 1 })).filter((p) => p.s);
  g.save();
  g.font = `${weight} ${size}px ${FONT}`;
  g.letterSpacing = `${spacing}px`;
  const widths = parts.map((p) => g.measureText(p.s).width);
  g.restore();
  let cx = x - widths.reduce((a, b) => a + b, 0) / 2;
  parts.forEach((p, i) => {
    text(g, p.s, cx, y, { size, weight, color: p.hot ? accent : color, align: 'left', spacing, alpha, shadow: true });
    cx += widths[i];
  });
}

export function layer(w = W, h = H) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function background() {
  const c = layer();
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, O.bg?.[0] || '#0f1736');
  grad.addColorStop(0.55, O.bg?.[1] || '#080c1d');
  grad.addColorStop(1, O.bg?.[2] || '#04060d');
  g.fillStyle = grad;
  g.fillRect(0, 0, W, H);
  return c;
}

let badgeImg = null;
function drawBadge(g, alpha = 1) {
  if (!badgeImg) return;
  const [bx, by] = O.badgePos || [112, 1548];
  const r = O.badgeRadius || 42;
  g.save();
  g.globalAlpha = alpha;
  g.beginPath();
  g.arc(bx, by, r, 0, Math.PI * 2);
  g.clip();
  g.drawImage(badgeImg, bx - r, by - r, r * 2, r * 2);
  g.restore();
  g.save();
  g.globalAlpha = alpha * 0.55;
  g.strokeStyle = '#ffffff';
  g.lineWidth = 2;
  g.beginPath();
  g.arc(bx, by, r, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}

function drawUI(g, t) {
  // Fully on at t = 0 unless the shot asks for a fade (fadeWin is 0 at its own start, which left
  // frame 0 — and the loop crossfade target — without a headline).
  const inA = O.titleFrom != null ? fadeWin(t, [O.titleFrom, null], O.titleFade ?? 0.4) : 1;
  const ty = O.titleY || 212;
  const ts = O.titleSize || 60;
  const lh = ts * 1.22;
  String(O.title || '').split('\n').forEach((ln, i) => {
    if (ln) rich(g, ln, W / 2, ty + i * lh, { size: ts, weight: O.titleWeight || 600, spacing: O.titleSpacing ?? 3, alpha: inA });
  });
  if (O.subtitle) {
    const n = String(O.title || '').split('\n').length;
    text(g, O.subtitle, W / 2, ty + (n - 1) * lh + (O.subtitleGap || 56), { size: O.subtitleSize || 29, weight: 500, color: MUTED, alpha: inA, shadow: true });
  }
  const PU = O.punch;
  if (PU) {
    const a = fadeWin(t, [PU.from, PU.to ?? null], PU.fade ?? 0.5);
    String(PU.text).split('\n').forEach((ln, i) => rich(g, ln, W / 2, (PU.y || 1452) + i * ((PU.size || 36) * 1.3), { size: PU.size || 36, weight: 700, spacing: 1, alpha: a }));
  }
  drawBadge(g, inA);
}

export async function run(scene) {
  const canvas = document.getElementById('loop');
  const main = canvas.getContext('2d');
  const bg = background();
  const ctx = { W, H, DUR, cfg: O.config || {}, assets: O.assets || {}, bg, O };

  function drawState(g, t) {
    if (!scene.ownBg) g.drawImage(bg, 0, 0);
    scene.draw(g, t, ctx);
    drawUI(g, t);
  }

  let first = null;
  function renderAt(t) {
    const T = clamp(t, 0, DUR - 1e-4);
    drawState(main, T);
    if (LOOP > 0 && first && T > DUR - LOOP) {
      main.save();
      main.globalAlpha = smooth((T - (DUR - LOOP)) / LOOP);
      main.drawImage(first, 0, 0);
      main.restore();
    }
  }

  const ready = (async () => {
    if (O.font) await document.fonts.load(`600 60px ${FONT}`);
    if (O.badge) {
      badgeImg = new Image();
      badgeImg.src = O.badge;
      await badgeImg.decode();
    }
    if (scene.build) await scene.build(ctx);
    first = layer();
    drawState(first.getContext('2d'), 0);
    renderAt(window.__hfThreeTime || 0);
    return true;
  })();

  window.addEventListener('hf-seek', (e) => { if (first) renderAt(e.detail.time); });
  window.__hf = window.__hf || {};
  window.__hf.buildReady = window.__hf.buildReady || {};
  window.__hf.buildReady.loop = ready;
  await ready;
}

// Load an image asset copied in by loop.mjs (shot.assets).
export function image(src) {
  return new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => no(new Error(`image failed: ${src}`));
    im.src = src;
  });
}

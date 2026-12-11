// A satellite re-entry seen from the ground at night: a slow fireball that has already broken into
// a string of glowing fragments, crossing the sky over a dark landscape.
//
// What real re-entries of Starlink-class satellites look like from the ground (witness videos,
// AMS reports): not a meteor's half-second flash but a slow, multi-fragment train that crosses a
// large part of the sky in 10–60 s, yellow-orange, with fragments that flicker, split and fade.
// This draws that, deterministically (seeded noise, no rAF): t → frame.
//
// 2D canvas, no three.js. config (window.SCENE):
//   seed, path: { x0, y0, x1, y1, bend }   fractions of the frame; the lead fragment's track over the clip
//   frags (default 7), spread (px), tail (px), split: [t, …] times fragments peel off the lead
//   start (0..1, how far along the track the lead is at t=0), speed (track fraction per second)
//   push: [s0, s1] slow camera push, horizon (0..1 of height), stars (count), town (0..1 glow)
//   fade: { in, out } seconds of fade on the fireball (default none); appear: second it enters (sky only before)
const CFG = window.SCENE || {};
const W = CFG.width || 1080;
const H = CFG.height || 1920;
const DUR = CFG.duration || 6;

const canvas = document.getElementById('scene');
const ctx = canvas.getContext('2d');

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const R = rng(CFG.seed ?? 11);
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth = (u) => u * u * (3 - 2 * u);
// value noise, deterministic
const NT = Array.from({ length: 512 }, () => R());
const noise1 = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return NT[i & 511] * (1 - u) + NT[(i + 1) & 511] * u; };

const HOR = (CFG.horizon ?? 0.80) * H;
const P = { x0: 0.08, y0: 0.18, x1: 0.86, y1: 0.47, bend: 0.06, ...(CFG.path || {}) };
const START = CFG.start ?? 0.18, SPEED = CFG.speed ?? 0.07;
const NF = CFG.frags ?? 9;
const SPREAD = CFG.spread ?? 60;
const TAIL = CFG.tail ?? 300;

// track point at parameter s (0..1) and its tangent
function track(s) {
  const x = P.x0 + (P.x1 - P.x0) * s;
  const y = P.y0 + (P.y1 - P.y0) * s + P.bend * Math.sin(Math.PI * s);
  return [x * W, y * H];
}
function tangent(s) { const a = track(s - 0.002), b = track(s + 0.002); const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dx / l, dy / l]; }

// stars
const NS = CFG.stars ?? 1400;
const stars = Array.from({ length: NS }, () => ({ x: R() * W, y: R() * HOR * 1.02, b: Math.pow(R(), 3), tw: R() * 6.28, f: 0.6 + R() * 2.4, r: 0.6 + R() * 1.4 }));
// a faint Milky Way band: a few thousand dim points along a diagonal
const mw = Array.from({ length: 2600 }, () => { const u = R(), v = (R() + R() + R() - 1.5) * 0.11; return { x: (0.1 + 0.9 * u) * W + v * W * 0.6, y: (0.02 + 0.55 * u) * HOR + v * H * 0.2, b: Math.pow(R(), 2) * 0.35 }; }).filter((p) => p.y < HOR);

// fragments: lead (0) + trailing pieces at growing offsets behind it, a little to each side
const frags = Array.from({ length: NF }, (_, i) => ({
  lag: i === 0 ? 0 : i * (0.03 + R() * 0.018),
  side: i === 0 ? 0 : (R() - 0.5) * SPREAD * 0.5,
  size: i === 0 ? 1 : 0.4 + R() * 0.5,
  ph: R() * 100,
  split: (CFG.split && CFG.split[i - 1] !== undefined) ? CFG.split[i - 1] : -99,
  life: 0.7 + R() * 0.6,
}));

// landscape silhouette: three ridgelines + a farm (house, barn, a few trees, a power line)
function ridge(seed, base, amp, freq) { const pts = []; for (let x = 0; x <= W; x += 6) pts.push([x, base - amp * (noise1(seed + x * freq) * 0.7 + noise1(seed * 2 + x * freq * 3) * 0.3)]); return pts; }
const R1 = ridge(3.1, HOR + 10, 120, 0.004), R2 = ridge(17.7, HOR + 70, 80, 0.007), R3 = ridge(41.3, HOR + 150, 40, 0.012);
const trees = Array.from({ length: 22 }, () => ({ x: R() * W, h: 30 + R() * 70, w: 14 + R() * 20 }));

function drawSky(t) {
  const g = ctx.createLinearGradient(0, 0, 0, HOR);
  g.addColorStop(0, '#01030a'); g.addColorStop(0.55, '#040a1c'); g.addColorStop(1, '#0d1a36');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const town = CFG.town ?? 0.5;
  if (town > 0) {   // warm glow of a distant town on the horizon
    const tg = ctx.createRadialGradient(W * 0.72, HOR + 20, 0, W * 0.72, HOR + 20, W * 0.7);
    tg.addColorStop(0, `rgba(255,150,70,${0.20 * town})`); tg.addColorStop(1, 'rgba(255,150,70,0)');
    ctx.fillStyle = tg; ctx.fillRect(0, 0, W, H);
  }
  ctx.globalCompositeOperation = 'lighter';
  for (const p of mw) { ctx.fillStyle = `rgba(170,185,230,${p.b * 0.25})`; ctx.fillRect(p.x, p.y, 1.6, 1.6); }
  for (const s of stars) {
    const tw = 0.75 + 0.25 * Math.sin(s.tw + t * s.f);
    const a = (0.18 + 0.82 * s.b) * tw * (s.y > HOR * 0.85 ? 0.6 : 1);
    ctx.fillStyle = `rgba(225,232,255,${a})`;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r * (0.6 + s.b), 0, 6.283); ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
}

function glow(x, y, r, inner, outer, a) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, inner.replace('A', a)); g.addColorStop(0.25, outer.replace('A', a * 0.55)); g.addColorStop(1, outer.replace('A', 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
}

function drawFireball(t) {
  const F = CFG.fade || {};
  const fin = F.in ? clamp01(t / F.in) : 1, fout = F.out ? clamp01((DUR - t) / F.out) : 1;
  const vis = fin * fout * (CFG.appear ? clamp01((t - CFG.appear) / 0.35) : 1);   // appear: the fireball enters at this second
  if (vis <= 0) return;
  const s0 = START + SPEED * Math.max(0, t - (CFG.appear || 0));
  ctx.globalCompositeOperation = 'lighter';
  // sky lit faintly by the fireball
  const [hx, hy] = track(s0);
  glow(hx, hy, 420, 'rgba(255,170,90,A)', 'rgba(255,120,60,A)', 0.045 * vis);
  for (let i = NF - 1; i >= 0; i--) {
    const f = frags[i];
    const age = t - f.split;                       // seconds since it peeled off (negative = still in the lead)
    const lag = f.lag * (1 + (CFG.drift ?? 0.06) * t);   // pieces slow down at different rates, so the train stretches
    let s = s0 - (f.split > -50 ? clamp01(age / 1.5) * lag : lag);
    if (f.split > -50 && age < 0) s = s0;
    const [tx, ty] = tangent(s);
    const nx = -ty, ny = tx;
    const sideOff = (f.split > -50 ? clamp01(age / 1.5) : 1) * f.side;
    let [x, y] = track(s); x += nx * sideOff; y += ny * sideOff;
    const fl = 0.72 + 0.28 * noise1(f.ph + t * 9) + 0.15 * noise1(f.ph * 3 + t * 23);
    const fadeLife = i === 0 ? 1 : clamp01(1.25 - (s0 - START) / (f.life * 1.4));
    const a = vis * fl * fadeLife * (i === 0 ? 1 : 0.85);
    if (a <= 0.01) continue;
    const sz = f.size;
    // tail: a run of soft blobs back along the track, cooling from yellow to red
    const tl = TAIL * (0.55 + 0.6 * sz);
    for (let k = 1; k <= 70; k++) {
      const u = k / 70;
      const px = x - tx * tl * u, py = y - ty * tl * u;
      const r = (4 + 6 * sz) * (CFG.scale ?? 1) * (1 - u * 0.7);
      const hot = 1 - u;
      ctx.fillStyle = `rgba(${255},${Math.round(120 + 110 * hot)},${Math.round(40 + 90 * hot * hot)},${a * 0.11 * (1 - u)})`;
      ctx.beginPath(); ctx.arc(px, py, r, 0, 6.283); ctx.fill();
    }
    // sparks shed behind it
    for (let k = 0; k < 10; k++) {
      const sa = (k + noise1(f.ph + k * 7.3 + Math.floor(t * 3))) / 10;
      const px = x - tx * tl * 1.2 * sa + nx * (noise1(f.ph + k * 3.1 + t * 2) - 0.5) * 30;
      const py = y - ty * tl * 1.2 * sa + ny * (noise1(f.ph + k * 5.7 + t * 2) - 0.5) * 30 + sa * 12;
      ctx.fillStyle = `rgba(255,200,120,${a * 0.5 * (1 - sa)})`;
      ctx.fillRect(px, py, 1.8, 1.8);
    }
    // head
    const K = CFG.scale ?? 1;
    glow(x, y, (46 * sz + 18) * K, 'rgba(255,214,150,A)', 'rgba(255,140,60,A)', a * 0.45);
    glow(x, y, (9 * sz + 4) * K, 'rgba(255,255,245,A)', 'rgba(255,225,170,A)', a);
  }
  ctx.globalCompositeOperation = 'source-over';
}

function drawLand(t) {
  const fill = (pts, col) => { ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(0, H); for (const [x, y] of pts) ctx.lineTo(x, y); ctx.lineTo(W, H); ctx.closePath(); ctx.fill(); };
  fill(R1, '#070b14'); fill(R2, '#05080f');
  // trees on the middle ridge
  ctx.fillStyle = '#04060c';
  for (const tr of trees) {
    const yb = R2[Math.min(R2.length - 1, Math.round(tr.x / 6))][1] + 6;
    ctx.beginPath(); ctx.moveTo(tr.x - tr.w / 2, yb); ctx.lineTo(tr.x, yb - tr.h); ctx.lineTo(tr.x + tr.w / 2, yb); ctx.fill();
  }
  // a farmhouse with one lit window, a barn, a power line
  const fx = W * 0.22, fy = R3[Math.round(fx / 6)][1] + 8;
  ctx.fillStyle = '#030509';
  ctx.fillRect(fx, fy - 70, 120, 70); ctx.beginPath(); ctx.moveTo(fx - 10, fy - 70); ctx.lineTo(fx + 60, fy - 115); ctx.lineTo(fx + 130, fy - 70); ctx.fill();
  ctx.fillRect(fx + 170, fy - 95, 150, 95); ctx.beginPath(); ctx.moveTo(fx + 160, fy - 95); ctx.lineTo(fx + 245, fy - 150); ctx.lineTo(fx + 330, fy - 95); ctx.fill();
  const lit = 0.85 + 0.15 * noise1(t * 0.7);
  ctx.fillStyle = `rgba(255,190,110,${lit})`; ctx.fillRect(fx + 22, fy - 48, 22, 18);
  ctx.globalCompositeOperation = 'lighter'; glow(fx + 33, fy - 39, 60, 'rgba(255,170,80,A)', 'rgba(255,140,60,A)', 0.25); ctx.globalCompositeOperation = 'source-over';
  fill(R3, '#020306');
  ctx.strokeStyle = 'rgba(0,0,0,0.9)'; ctx.lineWidth = 3;
  for (const px of [W * 0.62, W * 0.9]) { const by = R3[Math.round(px / 6)][1] + 4; ctx.beginPath(); ctx.moveTo(px, by); ctx.lineTo(px, by - 190); ctx.stroke(); ctx.beginPath(); ctx.moveTo(px - 26, by - 176); ctx.lineTo(px + 26, by - 176); ctx.stroke(); }
  ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(W * 0.62, R3[Math.round(W * 0.62 / 6)][1] - 182); ctx.quadraticCurveTo(W * 0.76, R3[Math.round(W * 0.76 / 6)][1] - 150, W * 0.9, R3[Math.round(W * 0.9 / 6)][1] - 182); ctx.stroke();
}

function renderAt(t) {
  const [p0, p1] = CFG.push || [1, 1.05];
  const sc = p0 + (p1 - p0) * smooth(clamp01(t / DUR));
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.setTransform(sc, 0, 0, sc, (W - W * sc) / 2, (H - H * sc) * 0.45);
  drawSky(t);
  drawFireball(t);
  drawLand(t);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  // film grain-free; a soft vignette
  const v = ctx.createRadialGradient(W / 2, H * 0.45, H * 0.25, W / 2, H * 0.45, H * 0.8);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
}

window.addEventListener('hf-seek', (e) => renderAt(e.detail.time));
renderAt(0);
window.__hf = window.__hf || {};
window.__hf.buildReady = window.__hf.buildReady || {};
window.__hf.buildReady.scene = Promise.resolve(true);

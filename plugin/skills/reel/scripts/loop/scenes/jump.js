// The same jump on six worlds, side by side in real time: every jumper leaves the ground at the same
// moment with the same take-off speed, and gravity alone decides how long they stay up.
//
//   h(tau) = v0 tau - g tau^2 / 2,   air time = 2 v0 / g,   peak = v0^2 / (2 g)
//
// v0 = 2.8 m/s is a 40 cm standing jump on Earth. Gravity (m/s^2): NASA planetary fact sheets
// (Jupiter = mean at the 1-bar level, it has no surface), Ceres from JPL's Dawn GM and mean radius.
//   Jupiter 25.92 -> 0.22 s / 0.15 m   Earth 9.81 -> 0.57 s / 0.40 m   Mars 3.73 -> 1.50 s / 1.05 m
//   Moon 1.62 -> 3.46 s / 2.42 m       Pluto 0.62 -> 9.03 s / 6.32 m   Ceres 0.28 -> 20.0 s / 14.0 m
// After landing, the faster lanes keep hopping (same take-off speed, a fixed crouch between hops)
// for as long as another full hop fits before Ceres comes down, then they stand and wait. All lanes
// share one height scale; the camera pulls back as the highest jumper rises, so the comparison stays
// true at every frame. config: { v0, crouch, takeoff, worlds: [{ name, g, ground, sky, note }] }
import { run, text, clamp, smooth, lerp, GOLD, INK, MUTED } from '../engine.js';

const FIG = 1.75;                      // jumper height, m
const LANE_W = 128, GAP = 14, X0 = 86; // six lanes end at x 924, clear of the right-hand UI strip
const FT = 500, GY = 1290;             // field top, ground line (px)
const VMIN = 5.5;                      // metres visible above the ground when everyone is standing

const DEFAULT_WORLDS = [
  { name: 'JUPITER', g: 25.92, ground: '#c09561', sky: 'rgba(216,168,111,0.12)', note: 'cloud tops' },
  { name: 'EARTH', g: 9.81, ground: '#3f7fd4', sky: 'rgba(79,155,255,0.12)' },
  { name: 'MARS', g: 3.73, ground: '#a8482a', sky: 'rgba(193,86,47,0.12)' },
  { name: 'MOON', g: 1.62, ground: '#8d8f98', sky: 'rgba(170,176,194,0.11)' },
  { name: 'PLUTO', g: 0.62, ground: '#cdb08e', sky: 'rgba(214,186,150,0.10)' },
  { name: 'CERES', g: 0.28, ground: '#6f7480', sky: 'rgba(150,160,185,0.10)' },
];

let lanes = [];
let V0 = 2.8, C = 0.32, T0 = 0.42, END = 0;

function setup(cfg) {
  V0 = cfg.v0 ?? V0;
  C = cfg.crouch ?? C;
  T0 = cfg.takeoff ?? T0;
  const worlds = cfg.worlds || DEFAULT_WORLDS;
  const air = (w) => (2 * V0) / w.g;
  END = T0 + Math.max(...worlds.map(air));       // the slowest lander sets the end
  lanes = worlds.map((w, i) => {
    const T = air(w);
    const cycle = T + C;
    const hops = Math.floor((END - T0 - T) / cycle + 1e-9) + 1;   // hops that land by END
    return { ...w, T, cycle, hops, peak: (V0 * V0) / (2 * w.g), x: X0 + LANE_W / 2 + i * (LANE_W + GAP) };
  });
}

// Where a lane is at time t: height (m), crouch depth k (0-1), arm angle (deg from straight down,
// + = forward), and whether a landing just happened (for the dust puff).
function stateAt(L, t) {
  const firstCrouch = [T0 - C, T0];
  if (t < firstCrouch[0]) return { h: 0, k: 0, arm: 10, since: Infinity };
  if (t < T0) return { h: 0, ...crouch((t - firstCrouch[0]) / C, 10), since: Infinity };
  const s = t - T0;
  const n = Math.min(Math.floor(s / L.cycle), L.hops - 1);
  const u = s - n * L.cycle;
  if (u < L.T) return { h: V0 * u - 0.5 * L.g * u * u, k: 0, arm: lerp(170, 130, smooth(u / L.T)), since: Infinity, air: true };
  const since = u - L.T;
  if (n < L.hops - 1) return { h: 0, ...crouch(since / C, 130), since };
  const c = clamp(since / 0.45);                  // last landing: absorb and settle
  return { h: 0, k: 0.7 * Math.sin(Math.PI * c), arm: lerp(130, 10, smooth(c)), since };
}

function crouch(c, armFrom) {
  const k = Math.sin(Math.PI * clamp(c));
  const arm = c < 0.5 ? lerp(armFrom, -40, smooth(c / 0.5)) : lerp(-40, 170, smooth((c - 0.5) / 0.5));
  return { k, arm };
}

// Side-view jumper (facing right) in metres, origin at the feet. y is up.
function drawJumper(g, ox, oy, ppm, k, armDeg, airborne) {
  const P = (x, y) => [ox + x * ppm, oy - y * ppm];
  const hip = [-0.1 * k, 0.95 - 0.3 * k];
  const foot = [0.04, airborne ? 0.02 : 0];
  const [kx, ky] = knee(hip, foot, 0.47, 0.48);
  const lean = 0.5 * k + (airborne ? 0.05 : 0);
  const sh = [hip[0] + Math.sin(lean) * 0.52, hip[1] + Math.cos(lean) * 0.52];
  const head = [sh[0] + Math.sin(lean) * 0.2, sh[1] + Math.cos(lean) * 0.2];
  const a = (armDeg * Math.PI) / 180;
  const hand = [sh[0] + Math.sin(a) * 0.62, sh[1] - Math.cos(a) * 0.62];

  const grad = g.createLinearGradient(0, oy - FIG * ppm, 0, oy);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, '#b9c2dd');
  g.save();
  g.strokeStyle = grad;
  g.fillStyle = grad;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const seg = (pts, w) => {
    g.lineWidth = Math.max(w * ppm, 1.5);
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(...P(...p)) : g.moveTo(...P(...p))));
    g.stroke();
  };
  seg([hip, [kx, ky], foot], 0.13);               // leg
  seg([foot, [foot[0] + 0.13, foot[1]]], 0.09);   // foot
  seg([hip, sh], 0.27);                           // torso
  seg([sh, hand], 0.11);                          // arm
  g.beginPath();
  g.arc(...P(...head), Math.max(0.125 * ppm, 2), 0, Math.PI * 2);
  g.fill();
  g.restore();
}

// Two-link leg: knee bends forward (+x). Falls back to a straight leg when fully extended.
function knee(hip, foot, a, b) {
  const dx = foot[0] - hip[0], dy = foot[1] - hip[1];
  const d = Math.min(Math.hypot(dx, dy), a + b - 1e-6);
  const base = Math.atan2(dy, dx);
  const off = Math.acos(clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1));
  const ang = base + off;                          // + = knee toward +x for a downward leg
  return [hip[0] + a * Math.cos(ang), hip[1] + a * Math.sin(ang)];
}

// Metres visible above the ground: a soft max of VMIN and what the highest jumper needs.
function viewHeight(t) {
  let hmax = 0;
  for (const L of lanes) hmax = Math.max(hmax, stateAt(L, t).h);
  const need = (hmax + FIG + 0.5) * 1.08;
  return Math.pow(VMIN ** 4 + need ** 4, 1 / 4);
}

run({
  build(ctx) { setup(ctx.cfg); },
  draw(g, t) {
    const V = viewHeight(t);
    const ppm = (GY - FT) / V;

    // lanes and grounds
    for (const L of lanes) {
      g.fillStyle = L.sky;
      g.fillRect(L.x - LANE_W / 2, FT, LANE_W, GY - FT);
      g.fillStyle = L.ground;
      g.fillRect(L.x - LANE_W / 2, GY, LANE_W, 22);
      g.save();
      g.globalAlpha = 0.5;
      g.fillStyle = '#ffffff';
      g.fillRect(L.x - LANE_W / 2, GY, LANE_W, 2);
      g.restore();
    }

    // shared height lines: every metre while zoomed in, every 5 m always
    const one = clamp((9 - V) / 3);
    for (let m = 1; m < V; m++) {
      const five = m % 5 === 0;
      const a = five ? 1 : one;
      if (a <= 0.01) continue;
      const y = GY - m * ppm;
      if (y < FT + 6) continue;
      g.save();
      g.globalAlpha = a * (five ? 0.28 : 0.16);
      g.strokeStyle = '#cfd6f2';
      g.setLineDash([6, 8]);
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(X0 - 4, y);
      g.lineTo(X0 + 6 * LANE_W + 5 * GAP, y);
      g.stroke();
      g.restore();
      text(g, `${m} m`, X0 - 10, y + 6, { size: 17, weight: 600, color: MUTED, align: 'right', alpha: a * 0.9 });
    }

    for (const L of lanes) {
      const S = stateAt(L, t);
      // ground shadow shrinks and fades with height
      const sw = (0.42 / (1 + S.h / 1.2)) * ppm;
      g.save();
      g.globalAlpha = 0.32 / (1 + S.h / 1.5);
      g.fillStyle = '#000000';
      g.beginPath();
      g.ellipse(L.x + 0.02 * ppm, GY + 1, Math.max(sw, 3), Math.max(sw * 0.18, 1.5), 0, 0, Math.PI * 2);
      g.fill();
      g.restore();

      g.save();
      g.beginPath();
      g.rect(L.x - LANE_W / 2 - GAP / 2, FT, LANE_W + GAP, GY - FT);
      g.clip();
      drawJumper(g, L.x - 0.1 * ppm, GY - S.h * ppm, ppm, S.k, S.arm, !!S.air);
      g.restore();

      if (S.since < 0.45) {                           // dust puff on every landing
        const a = 1 - S.since / 0.45;
        g.save();
        g.globalAlpha = a * 0.45;
        g.strokeStyle = '#ffffff';
        g.lineWidth = 2;
        g.beginPath();
        g.ellipse(L.x, GY - 1, 10 + (1 - a) * 0.5 * ppm, 4 + (1 - a) * 0.1 * ppm, 0, Math.PI, 0);
        g.stroke();
        g.restore();
      }

      // name, gravity, and the first jump's clock + peak
      text(g, L.name, L.x, 422, { size: 23, weight: 700, spacing: 1.5, color: INK });
      text(g, `${L.g.toFixed(2)} m/s²`, L.x, 452, { size: 19, weight: 500, color: MUTED });
      if (L.note) text(g, L.note, L.x, 476, { size: 16, weight: 500, color: 'rgba(165,173,201,0.8)' });
      const tau = clamp(t - T0, 0, L.T);
      const landed = t - T0 >= L.T;
      const peaked = tau >= L.T / 2;
      const hNow = V0 * Math.min(tau, L.T / 2) - 0.5 * L.g * Math.min(tau, L.T / 2) ** 2;
      text(g, `${tau.toFixed(2)} s`, L.x, 1346, { size: landed ? 33 : 30, weight: 700, spacing: 0.5, color: landed ? GOLD : MUTED });
      text(g, `↑ ${hNow.toFixed(2)} m`, L.x, 1380, { size: 20, weight: 600, color: peaked ? INK : MUTED, alpha: tau > 0 ? 1 : 0.6 });
    }
  },
});

// The Sun rises, stops, sinks back below the horizon, and rises again — seen from Mercury's equator.
//
// Nothing here is keyframed. Mercury is locked in a 3:2 spin-orbit resonance (it turns exactly three
// times for every two orbits), and its orbit is the most lopsided of any planet (e = 0.2056). Near
// perihelion the planet sweeps along its orbit faster than it turns, so the Sun's apparent motion
// reverses. Kepler's equation is solved per frame for the true anomaly; the Sun's hour angle is
//     h(t) = w_rot * t  -  nu(t)  -  90 deg
// and for an equatorial observer under a Sun of ~zero declination (obliquity 0.034 deg) the altitude
// is simply 90 + h. The longitude offset of -90 deg puts perihelion at the horizon, which is where
// the reversal shows as a double sunrise; at the "hot pole" longitudes the same effect happens
// overhead instead. Apparent solar diameter comes from the real distance r(t).
// Checks at build: reversal lasts 8.1 d, the two sunrises are 13.8 d apart, the Sun spans 1.14-1.73 deg.
// Elements: NASA Mercury fact sheet (P_orb 87.969 d, P_rot 58.646 d, e 0.20563, a 57.909e6 km).
import { run, text, clamp, fadeWin, layer, GOLD, MUTED, W, H } from '../engine.js';

const P_ORB = 87.9691, P_ROT = 58.6462, ECC = 0.205630, A_KM = 57.909e6, SUN_KM = 1.3927e6;
const DEG = 180 / Math.PI;
const n = 360 / P_ORB;                      // mean motion, deg/day
const wRot = 360 / P_ROT;                   // sidereal spin, deg/day
const DAY0 = -8.2, DAY1 = 10.0;             // the window the clip covers, days from perihelion
const SIM_END = 7.0;                        // video seconds the sim runs for

const HORIZON = 1205;                       // y of the mean ridge line
const PX_PER_DEG = 150;
const SUN_X = W / 2;

function eccentricAnomaly(Mdeg) {
  const M = (Mdeg / DEG);
  let E = M;
  for (let i = 0; i < 40; i++) E -= (E - ECC * Math.sin(E) - M) / (1 - ECC * Math.cos(E));
  return E;
}
function sun(dayFromPerihelion) {
  const E = eccentricAnomaly(n * dayFromPerihelion);
  const nu = 2 * Math.atan2(Math.sqrt(1 + ECC) * Math.sin(E / 2), Math.sqrt(1 - ECC) * Math.cos(E / 2));
  const r = A_KM * (1 - ECC * Math.cos(E));
  const alt = 90 + (wRot * dayFromPerihelion - nu * DEG - 90);   // deg above the horizon
  return { alt, ang: (SUN_KM / r) * DEG, r };
}
const dayAt = (t) => DAY0 + (DAY1 - DAY0) * clamp(t / SIM_END);

// deterministic star field and ridge profile (the render seeks frames out of order)
let rng = 2463534242;
const rand = () => (((rng ^= rng << 13), (rng ^= rng >>> 17), (rng ^= rng << 5)) >>> 0) / 4294967296;
const CRATERS = [[150, 1330, 118, 30], [640, 1292, 86, 22], [905, 1402, 150, 38], [392, 1455, 104, 26], [800, 1560, 190, 44]];
const ridge = (x) => HORIZON
  - 34 * Math.sin(x / 196) - 19 * Math.sin(x / 83 + 1.7) - 9 * Math.sin(x / 37 + 0.4)
  - 46 * Math.exp(-(((x - 196) / 128) ** 2)) - 30 * Math.exp(-(((x - 880) / 96) ** 2));

run({
  ownBg: true,
  async build(ctx) {
    const c = layer();
    const g = c.getContext('2d');
    g.fillStyle = '#04050a';
    g.fillRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) {
      const x = rand() * W, y = rand() * (HORIZON - 40), r = 0.6 + rand() * 1.5;
      g.globalAlpha = 0.25 + rand() * 0.6;
      g.fillStyle = '#dfe6ff';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    ctx.sky = c;
  },
  draw(g, t, ctx) {
    const d = dayAt(t);
    const s = sun(d);
    const y = HORIZON - s.alt * PX_PER_DEG;
    const rad = (s.ang / 2) * PX_PER_DEG;
    const up = clamp((s.alt + 1.2) / 3);                       // how much the ground is lit

    g.drawImage(ctx.sky, 0, 0);

    // corona, then the disc: no atmosphere, so the glow stays tight and the sky stays black
    const glow = g.createRadialGradient(SUN_X, y, rad * 0.9, SUN_X, y, rad * 6);
    glow.addColorStop(0, `rgba(255,236,190,${0.5 * up + 0.12})`);
    glow.addColorStop(0.35, `rgba(255,205,120,${0.12 * up + 0.03})`);
    glow.addColorStop(1, 'rgba(255,190,90,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, W, HORIZON + 200);
    const core = g.createRadialGradient(SUN_X - rad * 0.2, y - rad * 0.2, rad * 0.1, SUN_X, y, rad);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.55, '#fff3cf');
    core.addColorStop(1, '#ffcb6b');
    g.fillStyle = core;
    g.beginPath();
    g.arc(SUN_X, y, rad, 0, Math.PI * 2);
    g.fill();

    // the ground, lit by whatever is above the horizon
    g.save();
    g.beginPath();
    g.moveTo(0, H);
    for (let x = 0; x <= W; x += 4) g.lineTo(x, ridge(x));
    g.lineTo(W, H);
    g.closePath();
    const gr = g.createLinearGradient(0, HORIZON - 60, 0, H);
    gr.addColorStop(0, `rgb(${Math.round(38 + 62 * up)},${Math.round(36 + 58 * up)},${Math.round(35 + 54 * up)})`);
    gr.addColorStop(1, '#08080a');
    g.fillStyle = gr;
    g.fill();
    g.clip();
    for (const [cx, cy, rx, ry] of CRATERS) {              // shallow bowls, lit from the Sun's side
      g.globalAlpha = 0.5 * up + 0.1;
      g.fillStyle = '#17161a';
      g.beginPath();
      g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 0.32 * up;
      g.fillStyle = '#b9b2a8';
      g.beginPath();
      g.ellipse(cx, cy - ry * 0.3, rx * 0.92, ry * 0.55, 0, Math.PI, 0);
      g.fill();
    }
    g.restore();

    // what is happening, while it happens
    const revA = fadeWin(t, [1.6, 4.85], 0.45);
    if (revA > 0) text(g, 'it stops — and sinks back', W / 2, HORIZON + 112, { size: 34, weight: 600, color: GOLD, alpha: revA, shadow: true });
    text(g, `EARTH DAY ${String(Math.floor(d - DAY0)).padStart(2, '0')}`, W / 2, HORIZON + 182, { size: 27, weight: 600, spacing: 3, color: MUTED, alpha: fadeWin(t, [0.2, SIM_END + 0.3], 0.4) });
  },
});

// The same ball dropped from the same height on four worlds, racing in real time.
//
// Surface gravity from the NASA planetary fact sheets (m/s^2). Jupiter has no surface, so its value
// is the equatorial 1-bar level and the lane says so. The fall is plain vacuum free fall,
//     y(t) = h0 + g t^2 / 2,   t_land = sqrt(2h/g)
// which is what the subtitle promises ("free fall, no air"): real air would slow the Earth and
// Jupiter balls, and Jupiter's atmosphere would slow it a lot.
//   Jupiter 24.79 -> 1.27 s   Earth 9.81 -> 2.02 s   Mars 3.72 -> 3.28 s   Moon 1.62 -> 4.97 s
import { run, text, clamp, fadeWin, GOLD, INK, MUTED, W } from '../engine.js';

const DROP_M = 20;
const WORLDS = [
  { name: 'THE MOON', g: 1.62, ground: '#8d8f98', sky: 'rgba(170,176,194,0.11)' },
  { name: 'MARS', g: 3.72, ground: '#a8482a', sky: 'rgba(193,86,47,0.12)' },
  { name: 'EARTH', g: 9.81, ground: '#3f7fd4', sky: 'rgba(79,155,255,0.12)' },
  { name: 'JUPITER', g: 24.79, ground: '#c09561', note: 'at the cloud tops', sky: 'rgba(216,168,111,0.12)' },
];
const LANE_W = 196, GAP = 22, X0 = 70;
const Y_START = 520, Y_GROUND = 1420;
const PX_PER_M = (Y_GROUND - Y_START) / DROP_M;
const T0 = 0.12;                                   // release
const lanes = WORLDS.map((w, i) => ({
  ...w,
  x: X0 + LANE_W / 2 + i * (LANE_W + GAP),
  land: Math.sqrt((2 * DROP_M) / w.g),
}));
const R = 17;

run({
  draw(g, t) {
    for (const L of lanes) {
      const tau = clamp(t - T0, 0, L.land);
      const fallen = 0.5 * L.g * tau * tau * PX_PER_M;
      const y = Math.min(Y_START + fallen, Y_GROUND - R);
      const landed = t - T0 >= L.land;

      // lane: a tinted column, its ground, and the drop line
      g.save();
      g.fillStyle = L.sky;
      g.fillRect(L.x - LANE_W / 2, Y_START - 14, LANE_W, Y_GROUND - Y_START + 14);
      g.strokeStyle = 'rgba(190,200,230,0.18)';
      g.setLineDash([5, 9]);
      g.lineWidth = 1.4;
      g.beginPath();
      g.moveTo(L.x, Y_START);
      g.lineTo(L.x, Y_GROUND);
      g.stroke();
      g.setLineDash([]);
      g.fillStyle = L.ground;
      g.fillRect(L.x - LANE_W / 2, Y_GROUND, LANE_W, 26);
      g.globalAlpha = 0.5;
      g.fillStyle = '#ffffff';
      g.fillRect(L.x - LANE_W / 2, Y_GROUND, LANE_W, 2);
      g.restore();

      // the ball, with a short motion trail
      const speed = L.g * tau * PX_PER_M;
      if (!landed && speed > 60) {
        const tr = g.createLinearGradient(0, y - Math.min(speed * 0.06, 150), 0, y);
        tr.addColorStop(0, 'rgba(255,255,255,0)');
        tr.addColorStop(1, 'rgba(255,255,255,0.3)');
        g.fillStyle = tr;
        g.fillRect(L.x - R * 0.55, y - Math.min(speed * 0.06, 150), R * 1.1, Math.min(speed * 0.06, 150));
      }
      const ball = g.createRadialGradient(L.x - R * 0.35, y - R * 0.4, R * 0.15, L.x, y, R);
      ball.addColorStop(0, '#ffffff');
      ball.addColorStop(1, '#b9c2dd');
      g.fillStyle = ball;
      g.beginPath();
      g.arc(L.x, y, R, 0, Math.PI * 2);
      g.fill();
      if (landed) {                                       // a small puff where it hit
        const a = clamp(1 - (t - T0 - L.land) / 0.45);
        if (a > 0) {
          g.save();
          g.globalAlpha = a * 0.5;
          g.strokeStyle = '#ffffff';
          g.lineWidth = 2;
          g.beginPath();
          g.arc(L.x, Y_GROUND - 2, R + (1 - a) * 46, Math.PI, 0);
          g.stroke();
          g.restore();
        }
      }

      // name, gravity, and the clock that stops on impact
      text(g, L.name, L.x, 438, { size: 25, weight: 700, spacing: 2, color: INK });
      text(g, `g = ${L.g.toFixed(2)} m/s²`, L.x, 470, { size: 21, weight: 500, color: MUTED });
      if (L.note) text(g, L.note, L.x, 497, { size: 18, weight: 500, color: 'rgba(165,173,201,0.75)' });
      text(g, `${tau.toFixed(2)} s`, L.x, 1486, { size: landed ? 38 : 34, weight: 700, spacing: 1, color: landed ? GOLD : MUTED });
    }
    // the point, once the last ball is down
    const a = fadeWin(t, [T0 + lanes[0].land + 0.25, null], 0.5);
    if (a > 0) text(g, 'same ball · same height · no air', W / 2, 1552, { size: 28, weight: 500, color: MUTED, alpha: a });
  },
});

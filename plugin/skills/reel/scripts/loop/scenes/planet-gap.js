// Every other planet, at true relative size, stacked into the Earth-Moon gap.
//
// Real numbers (NASA planetary fact sheets, equatorial diameters in km) drive the geometry; nothing
// here is eyeballed. The gap is measured surface to surface at the Moon's mean apogee, which is the
// only case where the planets honestly fit:
//   405,500 (apogee, centre to centre) - 6,378 (Earth radius) - 1,737 (Moon radius) = 397,385 km
//   sum of the seven equatorial diameters                                           = 387,941 km
//   left over                                                                       =   9,444 km
// At the Moon's mean distance (384,400 km) they do not fit, so the clip says "at apogee" on screen.
import { run, text, clamp, easeOut, fadeWin, GOLD, MUTED, W } from '../engine.js';

const PLANETS = [                                     // stacked outward from Earth, in solar order
  { name: 'Mercury', d: 4879, c: '#9a9690' },
  { name: 'Venus', d: 12104, c: '#e8c98a' },
  { name: 'Mars', d: 6792, c: '#c1562f' },
  { name: 'Jupiter', d: 142984, c: '#d8a86f', bands: '#b2824f' },
  { name: 'Saturn', d: 120536, c: '#e3c489', bands: '#c0a068' },
  { name: 'Uranus', d: 51118, c: '#8fd3dd' },
  { name: 'Neptune', d: 49528, c: '#4a6ddc' },
];
const EARTH_D = 12756, MOON_D = 3475, APOGEE = 405500;
const GAP_KM = APOGEE - EARTH_D / 2 - MOON_D / 2;
const SUM_KM = PLANETS.reduce((a, p) => a + p.d, 0);
const SPARE_KM = GAP_KM - SUM_KM;

const Y_EARTH_SURF = 1440, Y_MOON_SURF = 470;         // the gap, in pixels
const PX = (Y_EARTH_SURF - Y_MOON_SURF) / GAP_KM;
const CX = W / 2;
const SLIDE_IN = 0.9, STAGGER = 0.62, FIRST_AT = -0.5;
const km = (v) => Math.round(v).toLocaleString('en-US');

// stack the discs upward from Earth's surface
let edge = Y_EARTH_SURF;
const slots = PLANETS.map((p, i) => {
  const r = (p.d * PX) / 2;
  const y = edge - r;
  edge -= r * 2;
  return { ...p, r, y, from: FIRST_AT + i * STAGGER };
});
const Y_TOP = edge;                                    // top of the stack: the leftover gap

function disc(g, x, y, r, p, alpha) {
  g.save();
  g.globalAlpha = alpha;
  const grad = g.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
  grad.addColorStop(0, p.c);
  grad.addColorStop(1, shade(p.c, 0.45));
  g.fillStyle = grad;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  if (p.bands && r > 20) {
    g.save();
    g.clip();
    g.globalAlpha = alpha * 0.5;
    g.fillStyle = p.bands;
    for (let i = -3; i <= 3; i++) {
      const h = r * 0.16;
      g.fillRect(x - r, y + (i * r) / 3.4 - h / 2, r * 2, h * (i % 2 ? 0.7 : 1));
    }
    g.restore();
  }
  g.globalAlpha = alpha * 0.5;
  g.lineWidth = Math.max(1, r * 0.03);
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}

function leader(g, x0, y0, x1, y1, alpha, color = 'rgba(190,200,230,0.55)') {
  g.save();
  g.globalAlpha = alpha;
  g.strokeStyle = color;
  g.lineWidth = 1.6;
  g.beginPath();
  g.moveTo(x0, y0);
  g.lineTo(x1 + 26, y0);
  g.lineTo(x1, y1);
  g.stroke();
  g.restore();
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${Math.round(((n >> 16) & 255) * k)},${Math.round(((n >> 8) & 255) * k)},${Math.round((n & 255) * k)})`;
}

run({
  draw(g, t) {
    const er = (EARTH_D * PX) / 2, mr = (MOON_D * PX) / 2;
    const yEarth = Y_EARTH_SURF + er, yMoon = Y_MOON_SURF - mr;

    // Earth and the Moon, at the same scale as everything else: Earth really is 1/11 of Jupiter
    disc(g, CX, yEarth, er, { c: '#4f9bff' }, 1);
    g.save();
    g.globalAlpha = 0.5;
    g.fillStyle = '#c9ccd6';
    g.beginPath();
    g.arc(CX, yMoon, mr + 7, 0, Math.PI * 2);
    g.fill();
    g.restore();
    disc(g, CX, yMoon, mr, { c: '#c9ccd6' }, 1);
    text(g, 'THE MOON', CX + mr + 18, yMoon + 8, { size: 24, weight: 600, align: 'left', spacing: 2, color: '#d8dbe6' });

    // the small worlds are only a few pixels tall, so their names go in a column with leader lines
    const small = [];
    for (const s of slots) {
      const k = easeOut(clamp((t - s.from) / SLIDE_IN));
      if (k <= 0) continue;
      const x = CX + (1 - k) * (W + 420);
      disc(g, x, s.y, s.r, s, Math.min(1, k * 2.2));
      const a = fadeWin(t, [s.from + SLIDE_IN - 0.1, null], 0.35);
      if (s.r >= 40) text(g, s.name, CX + s.r + 16, s.y + 8, { size: 23, weight: 500, align: 'left', color: MUTED, alpha: a });
      else small.push({ ...s, a });
    }
    small.unshift({ name: 'EARTH', y: yEarth, r: er, a: 1, bold: true });   // lowest label, under the rest
    let ly = yEarth + 14;
    for (const s of small) {
      if (s.a <= 0) continue;
      ly -= 40;
      leader(g, CX - s.r - 6, s.y, CX - 62, ly, s.a);
      text(g, s.name, CX - 74, ly + 8, { size: s.bold ? 25 : 23, weight: s.bold ? 600 : 500, align: 'right', spacing: s.bold ? 2 : 0, color: s.bold ? '#cfe0ff' : MUTED, alpha: s.a });
    }

    // what is left over, called out where it is
    const a = fadeWin(t, [slots[slots.length - 1].from + SLIDE_IN + 0.45, null], 0.5);
    if (a > 0) {
      const gy = (Y_TOP + Y_MOON_SURF) / 2;
      g.save();
      g.globalAlpha = a * 0.95;
      g.fillStyle = GOLD;
      g.fillRect(CX - 34, Y_MOON_SURF, 68, Y_TOP - Y_MOON_SURF);
      g.restore();
      leader(g, CX - 40, gy, CX - 150, gy - 52, a, GOLD);
      text(g, `${km(Math.round(SPARE_KM / 100) * 100)} km`, CX - 162, gy - 58, { size: 34, weight: 700, align: 'right', color: GOLD, alpha: a });
      text(g, 'to spare', CX - 162, gy - 24, { size: 26, weight: 500, align: 'right', color: MUTED, alpha: a });
    }
  },
});

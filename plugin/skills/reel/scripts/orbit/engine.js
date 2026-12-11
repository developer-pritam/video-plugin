// Browser side of orbit.mjs: draws the exact frame HyperFrames asks for (hf-seek) from window.ORBIT
// (config + events) and window.ORBIT_POS (one [x,y,z] per simulated day per body). Every pixel is a
// function of the time, so it is seek-safe.
(() => {
  const O = window.ORBIT;
  const P = window.ORBIT_POS;
  const W = O.width;
  const H = O.height;
  const N = O.days;
  const FONT = O.font ? 'OrbitFont' : 'Montserrat, Helvetica, Arial, sans-serif';
  const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  const PALETTE = O.palette || ['#3d7bff', '#7468ff', '#b25cff', '#ec7bd8'];
  const KM = O.frame === 'sun-earth' ? 1000 : 149597870.7;
  const LOOP = O.loop ?? 0;
  const bodies = Object.fromEntries(O.bodies.map((b) => [b.key, b]));
  const canvas = document.getElementById('orbit');
  const main = canvas.getContext('2d');

  // ───────────── time: video seconds → simulated day (monotone cubic through the keys) ─────────────
  const keys = (O.time || [[0, 0], [O.duration * 0.88, 'end']]).map(([t, d]) => [t, d === 'end' ? N - 1 : Math.min(d, N - 1)]);
  const dayAt = monotone(keys.map((k) => k[0]), keys.map((k) => k[1]));
  function monotone(xs, ys) {
    const n = xs.length;
    if (n < 2) return () => ys[0];
    const d = [];
    const m = new Array(n);
    for (let i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    m[0] = d[0];
    m[n - 1] = d[n - 2];
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = m[i + 1] = 0; continue; }
      const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
      if (s > 9) { const k = 3 / Math.sqrt(s); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; }
    }
    return (x) => {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      let i = 0;
      while (x > xs[i + 1]) i++;
      const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
    };
  }
  // first video second at which the sim reaches a given day (for fades keyed to events)
  const tOfDay = (day) => {
    let lo = 0, hi = O.duration;
    for (let k = 0; k < 40; k++) { const mid = (lo + hi) / 2; if (dayAt(mid) < day) lo = mid; else hi = mid; }
    return hi;
  };

  function pos(key, d) {
    const a = P[key];
    const c = Math.max(0, Math.min(N - 1, d));
    const i = Math.min(N - 2, Math.floor(c));
    const f = c - i;
    const j = i * 3;
    return [a[j] + (a[j + 3] - a[j]) * f, a[j + 1] + (a[j + 4] - a[j + 1]) * f, a[j + 2] + (a[j + 5] - a[j + 2]) * f];
  }

  // ───────────── camera ─────────────
  const cam = O.camera || { mode: 'top', fit: 1.2 };
  const [CX, CY] = cam.center || [W / 2, 900];
  let rot = 0;
  if (cam.mode === 'top' && cam.rotateTo) {
    const p = pos(cam.rotateTo, 0);
    rot = Math.PI / 2 - Math.atan2(p[1], p[0]);
  }
  const smooth = (x) => x * x * (3 - 2 * x);
  function cameraAt(t) {
    const ks = cam.keys;
    if (t <= ks[0].t) return ks[0];
    for (let i = 0; i < ks.length - 1; i++) {
      const a = ks[i], b = ks[i + 1];
      if (t <= b.t) {
        const u = smooth((t - a.t) / (b.t - a.t));
        const mix = (p, q) => p.map((v, k) => v + (q[k] - v) * u);
        return { pos: mix(a.pos, b.pos), target: mix(a.target, b.target), fov: a.fov + (b.fov - a.fov) * u };
      }
    }
    return ks[ks.length - 1];
  }
  function projector(t) {
    if (cam.mode !== 'persp') {
      const s = (cam.radiusPx || 430) / cam.fit;
      const c = Math.cos(rot), sn = Math.sin(rot);
      return (p) => [CX + s * (p[0] * c - p[1] * sn), CY - s * (p[0] * sn + p[1] * c), 1];
    }
    const k = cameraAt(t);
    const f = norm3(sub3(k.target, k.pos));
    const r = norm3(cross3(f, cam.up || [0, 0, 1]));
    const u = cross3(r, f);
    const focal = H / 2 / Math.tan((k.fov * Math.PI) / 360);
    return (p) => {
      const v = sub3(p, k.pos);
      const z = dot3(v, f);
      if (z <= 1e-6) return null;
      return [CX + (dot3(v, r) / z) * focal, CY - (dot3(v, u) / z) * focal, (cam.sizeRef || 1500) / z];
    };
  }
  const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return [a[0] / l, a[1] / l, a[2] / l]; };

  // ───────────── colour ─────────────
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const PAL = PALETTE.map(hex);
  function paletteAt(u) {
    const x = Math.max(0, Math.min(1, u)) * (PAL.length - 1);
    const i = Math.min(PAL.length - 2, Math.floor(x));
    const f = x - i;
    return PAL[i].map((v, k) => Math.round(v + (PAL[i + 1][k] - v) * f));
  }
  const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

  // ───────────── static layers ─────────────
  function mulberry32(a) {
    return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function layer() {
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    return c;
  }
  const bg = layer();
  {
    const g = bg.getContext('2d');
    const grad = g.createRadialGradient(W / 2, CY, 0, W / 2, CY, H * 0.78);
    grad.addColorStop(0, O.bg?.[0] || '#0f1736');
    grad.addColorStop(0.55, O.bg?.[1] || '#080c1d');
    grad.addColorStop(1, O.bg?.[2] || '#04060d');
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    const rnd = mulberry32(7);
    for (let i = 0; i < 320; i++) {
      g.fillStyle = `rgba(220,228,255,${0.08 + rnd() * 0.42})`;
      g.beginPath();
      g.arc(rnd() * W, rnd() * H, 0.4 + rnd() * 1.1, 0, Math.PI * 2);
      g.fill();
    }
  }
  let staticLayer = null; // bg + orbit rings, only when the camera never moves
  let badgeImg = null;

  // ───────────── drawing ─────────────
  function drawPath(g, proj, key, from, to, style) {
    g.beginPath();
    let pen = false;
    const step = style.step || 1;
    for (let d = from; d <= to; d += step) {
      const s = proj(pos(key, Math.min(d, to)));
      if (!s) { pen = false; continue; }
      if (pen) g.lineTo(s[0], s[1]); else g.moveTo(s[0], s[1]);
      pen = true;
    }
    const s = proj(pos(key, to));
    if (s && pen) g.lineTo(s[0], s[1]);
    g.strokeStyle = style.color;
    g.lineWidth = style.width;
    g.stroke();
  }

  function drawOrbits(g, proj) {
    for (const key of O.orbits || []) {
      const b = bodies[key];
      const span = Math.min(N - 1, b.orbitDays || N - 1);
      drawPath(g, proj, key, 0, span, { color: b.orbitColor || 'rgba(170,190,255,0.16)', width: b.orbitWidth || 1.3, step: 1 });
    }
  }

  function drawLinks(g, proj, d) {
    const L = O.link;
    if (!L) return;
    const every = L.everyDays || 3;
    const total = Math.floor((N - 1) / every);
    const shown = Math.floor(d / every);
    const BUCKETS = 40;
    g.save();
    g.globalCompositeOperation = 'lighter';
    g.lineWidth = L.width || 1.1;
    for (let k = 0; k < BUCKETS; k++) {
      const i0 = Math.ceil((k * (total + 1)) / BUCKETS);
      const i1 = Math.min(shown, Math.ceil(((k + 1) * (total + 1)) / BUCKETS) - 1);
      if (i0 > i1) continue;
      g.beginPath();
      for (let i = i0; i <= i1; i++) {
        const a = proj(pos(L.a, i * every));
        const b = proj(pos(L.b, i * every));
        if (!a || !b) continue;
        g.moveTo(a[0], a[1]);
        g.lineTo(b[0], b[1]);
      }
      g.strokeStyle = rgba(paletteAt((k + 0.5) / BUCKETS), L.alpha ?? 0.26);
      g.stroke();
    }
    g.restore();
  }

  function drawCurrentLink(g, proj, d, alpha) {
    const L = O.link;
    if (!L || alpha <= 0) return;
    const a = proj(pos(L.a, d));
    const b = proj(pos(L.b, d));
    if (!a || !b) return;
    g.save();
    g.strokeStyle = `rgba(255,255,255,${0.9 * alpha})`;
    g.lineWidth = L.currentWidth || 2.2;
    g.beginPath();
    g.moveTo(a[0], a[1]);
    g.lineTo(b[0], b[1]);
    g.stroke();
    g.restore();
  }

  function glowDot(g, x, y, r, color, k = 1) {
    const c = hex(color);
    const grd = g.createRadialGradient(x, y, 0, x, y, r * 3.4);
    grd.addColorStop(0, rgba(c, 0.55 * k));
    grd.addColorStop(1, rgba(c, 0));
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r * 3.4, 0, Math.PI * 2);
    g.fill();
    const core = g.createRadialGradient(x - r * 0.3, y - r * 0.3, 0, x, y, r);
    core.addColorStop(0, `rgba(255,255,255,${k})`);
    core.addColorStop(0.35, rgba(c, k));
    core.addColorStop(1, rgba(c.map((v) => v * 0.7), k));
    g.fillStyle = core;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  function drawSun(g, x, y, r) {
    const grd = g.createRadialGradient(x, y, 0, x, y, r * 5);
    grd.addColorStop(0, 'rgba(255,214,140,0.55)');
    grd.addColorStop(0.4, 'rgba(255,190,90,0.16)');
    grd.addColorStop(1, 'rgba(255,170,60,0)');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, r * 5, 0, Math.PI * 2);
    g.fill();
    const core = g.createRadialGradient(x - r * 0.25, y - r * 0.25, 0, x, y, r);
    core.addColorStop(0, '#fffbe8');
    core.addColorStop(0.5, '#ffd27a');
    core.addColorStop(1, '#f2a43a');
    g.fillStyle = core;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  const fadeWin = (t, [a, b], f = 0.4) => Math.max(0, Math.min(1, (t - a) / f, b == null ? 1 : (b - t) / f));

  function text(g, s, x, y, { size = 30, weight = 600, color = '#fff', align = 'center', spacing = 0, alpha = 1, shadow = false } = {}) {
    if (alpha <= 0) return;
    g.save();
    g.globalAlpha = alpha;
    if (shadow) {
      g.shadowColor = 'rgba(3,5,14,0.9)';
      g.shadowBlur = 8;
    }
    g.font = `${weight} ${size}px ${FONT}`;
    g.letterSpacing = `${spacing}px`;
    g.textAlign = align;
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(s, align === 'center' ? x + spacing / 2 : x, y);
    g.restore();
  }

  function counterText(d) {
    const fmt = O.counter || 'elapsed-years';
    if (fmt === 'elapsed-years') return `YEAR ${(d / 365.25).toFixed(1)}`;
    const dt = new Date((O.jd0 + d - 2440587.5) * 86400000);
    if (fmt === 'month-year') return `${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
    return `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]} ${dt.getUTCFullYear()}`;
  }

  function drawMarkers(g, proj, t) {
    for (const m of O.markers || []) {
      const a = fadeWin(t, [m.from ?? -1, m.to ?? null], 0.6);
      if (a <= 0) continue;
      if (m.style === 'ring') {
        g.save();
        g.globalAlpha = a;
        g.beginPath();
        for (let i = 0; i <= 160; i++) {
          const th = (i / 160) * Math.PI * 2;
          const s = proj([m.pos[0] + m.radius * Math.cos(th), m.pos[1] + m.radius * Math.sin(th), m.pos[2]]);
          if (!s) continue;
          if (i) g.lineTo(s[0], s[1]); else g.moveTo(s[0], s[1]);
        }
        g.strokeStyle = m.color || 'rgba(200,210,255,0.35)';
        g.lineWidth = m.width || 1.4;
        g.setLineDash(m.dash || []);
        g.stroke();
        g.restore();
      }
      const s = proj(m.pos);
      if (!s) continue;
      if (m.style === 'sun') drawSun(g, s[0], s[1], m.radius || 15);
      if (m.style === 'cross') {
        g.save();
        g.globalAlpha = a;
        g.strokeStyle = m.color || 'rgba(255,255,255,0.8)';
        g.lineWidth = 2;
        const r = m.size || 12;
        g.beginPath();
        g.moveTo(s[0] - r, s[1]); g.lineTo(s[0] + r, s[1]);
        g.moveTo(s[0], s[1] - r); g.lineTo(s[0], s[1] + r);
        g.stroke();
        g.setLineDash([4, 6]);
        g.beginPath();
        g.arc(s[0], s[1], r * 2.2, 0, Math.PI * 2);
        g.stroke();
        g.restore();
      }
      if (m.label) {
        const [ox, oy] = m.labelOffset || [34, 0];
        text(g, m.label, s[0] + ox, s[1] + oy, { size: m.labelSize || 26, weight: 600, color: m.labelColor || '#e8ecff', align: m.labelAlign || 'left', alpha: a });
      }
      if (m.sublabel) {
        const [ox, oy] = m.labelOffset || [34, 0];
        text(g, m.sublabel, s[0] + ox, s[1] + oy + 32, { size: 22, weight: 500, color: '#9aa4c4', align: m.labelAlign || 'left', alpha: a });
      }
    }
  }

  function drawEvents(g, proj, t, d) {
    for (const e of O.events || []) {
      if (!e.show) continue;
      const best = e.highlight === 'min' ? e.list.reduce((m, x) => (x.km < m.km ? x : m), e.list[0]) : null;
      for (const x of e.list) {
        if (x.day > d) continue;
        const te = tOfDay(x.day);
        const age = t - te;
        const a = Math.min(1, age / 0.35);
        const hot = best && x === best;
        if (e.line) {
          const A = proj(pos(O.link.a, x.day));
          const B = proj(pos(O.link.b, x.day));
          if (A && B) {
            g.save();
            g.strokeStyle = hot ? `rgba(255,214,120,${0.95 * a})` : `rgba(255,255,255,${0.75 * a})`;
            g.lineWidth = hot ? 3 : 2;
            g.beginPath();
            g.moveTo(A[0], A[1]);
            g.lineTo(B[0], B[1]);
            g.stroke();
            g.restore();
          }
        }
        const s = proj(pos(x.at, x.day));
        if (!s) continue;
        if (age < 1.2) {
          const k = age / 1.2;
          g.save();
          g.strokeStyle = `rgba(255,255,255,${0.8 * (1 - k)})`;
          g.lineWidth = 2;
          g.beginPath();
          g.arc(s[0], s[1], 8 + 46 * k, 0, Math.PI * 2);
          g.stroke();
          g.restore();
        }
        g.save();
        g.fillStyle = hot ? `rgba(255,214,120,${a})` : `rgba(255,255,255,${a})`;
        g.beginPath();
        g.arc(s[0], s[1], hot ? 6 : 4.5, 0, Math.PI * 2);
        g.fill();
        g.restore();
        if (x.label) {
          const dx = s[0] - CX, dy = s[1] - CY, l = Math.hypot(dx, dy) || 1;
          const off = e.labelOffset || 30;
          const lines = x.label.split('\n');
          const size = hot ? 28 : 24;
          let lx = s[0] + (dx / l) * off;
          const ly = s[1] + (dy / l) * (off + (lines.length - 1) * size * 0.5);
          const align = Math.abs(dx / l) < 0.35 ? 'center' : dx > 0 ? 'left' : 'right';
          // keep the block inside the frame and clear of the app's right-hand buttons
          g.font = `700 ${size}px ${FONT}`;
          const w = Math.max(...lines.map((s2) => g.measureText(s2).width));
          const left = align === 'left' ? lx : align === 'right' ? lx - w : lx - w / 2;
          const maxRight = ly > (O.rightRailFromY ?? 1050) ? W - 150 : W - 36;
          lx += Math.max(36, Math.min(maxRight - w, left)) - left;
          lines.forEach((s2, k) => {
            const yy = ly + (k - (lines.length - 1) / 2) * size * 1.18;
            text(g, s2, lx, yy, { size: k ? size * 0.86 : size, weight: k ? 500 : hot ? 700 : 600, color: hot ? '#ffd678' : k ? '#b9c2e6' : '#eef1ff', align, alpha: a, shadow: true });
          });
        }
      }
    }
  }

  function drawBodies(g, proj, t, d) {
    for (const b of O.bodies) {
      if (b.hidden) continue;
      const vis = b.visible ? fadeWin(t, b.visible, 0.5) : 1;
      if (vis <= 0) continue;
      const s = proj(pos(b.key, d));
      if (!s) continue;
      g.save();
      g.globalAlpha = vis;
      const r = (b.radius || 10) * (cam.mode === 'persp' && b.perspective !== false ? Math.max(0.55, Math.min(1.6, s[2])) : 1);
      glowDot(g, s[0], s[1], r, b.color || '#ffffff');
      if (b.label) {
        const a = fadeWin(t, b.label, 0.5);
        const [ox, oy] = b.labelOffset || [r + 12, 0];
        text(g, b.name, s[0] + ox, s[1] + oy, { size: b.labelSize || 28, weight: 500, color: '#eef1ff', align: b.labelAlign || 'left', alpha: a * vis, shadow: true });
      }
      g.restore();
    }
  }

  function drawTrails(g, proj, d) {
    for (const key of O.trails || []) {
      const b = bodies[key];
      if (d <= 0) continue;
      drawPath(g, proj, key, 0, d, { color: b.trailColor || 'rgba(255,214,140,0.7)', width: b.trailWidth || 2, step: 1 });
    }
  }

  function subcounterText(t, d) {
    const S = O.subcounter;
    if (!S) return '';
    let n = 0;
    if (S.event != null) n = O.events[S.event].list.filter((x) => x.day <= d).length;
    let dist = '';
    if (O.link) {
      const a = pos(O.link.a, d), b = pos(O.link.b, d);
      const km = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * KM;
      dist = km >= 1e8 ? String(Math.round(km / 1e6)) : (km / 1e6).toFixed(1);
    }
    return S.text.replace('{n}', n).replace('{s}', n === 1 ? '' : 's').replace('{dist}', dist);
  }

  // One centred line where *starred* parts are drawn in the accent colour.
  function rich(g, line, x, y, { size, weight, color = '#fff', accent = '#ffd678', spacing = 0, alpha = 1 }) {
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

  function drawUI(g, t, d) {
    const ty = O.titleY || 226;
    const lines = String(O.title).split('\n');
    const ts = O.titleSize || 62;
    const lh = ts * 1.2;
    lines.forEach((ln, i) => rich(g, ln, W / 2, ty + i * lh, { size: ts, weight: O.titleWeight || 600, spacing: O.titleSpacing ?? 5 }));
    if (O.subtitle) text(g, O.subtitle, W / 2, ty + (lines.length - 1) * lh + (O.subtitleGap || 62), { size: O.subtitleSize || 30, weight: 500, color: '#a5adc9', shadow: true });
    const cy = O.counterY || 1424;
    text(g, counterText(d), W / 2, cy, { size: O.counterSize || 42, weight: 700, spacing: 1 });
    // punch: the payoff line that replaces the sub-counter once the pattern is complete
    const PU = O.punch;
    const pa = PU ? fadeWin(t, [PU.from, null], 0.6) : 0;
    const S = O.subcounter;
    if (S) {
      // hideZero: wait for the first event, so the count never reads "0 …"
      const first = S.hideZero && S.event != null ? O.events[S.event].list[0] : null;
      const from = Math.max(S.from ?? 0, first ? tOfDay(first.day) : 0);
      text(g, subcounterText(t, d), W / 2, cy + 56, { size: 28, weight: 500, color: '#a5adc9', alpha: fadeWin(t, [from, S.to ?? null], 0.5) * (1 - pa) });
    }
    if (PU) rich(g, PU.text, W / 2, cy + 60, { size: PU.size || 32, weight: 700, alpha: pa });
    if (badgeImg) {
      const [bx, by] = O.badgePos || [118, 1452];
      const r = O.badgeRadius || 44;
      g.save();
      g.beginPath();
      g.arc(bx, by, r, 0, Math.PI * 2);
      g.clip();
      g.drawImage(badgeImg, bx - r, by - r, r * 2, r * 2);
      g.restore();
      g.save();
      g.strokeStyle = 'rgba(255,255,255,0.55)';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(bx, by, r, 0, Math.PI * 2);
      g.stroke();
      g.restore();
    }
  }

  function drawState(g, t) {
    const d = dayAt(t);
    const proj = projector(t);
    if (staticLayer) g.drawImage(staticLayer, 0, 0);
    else {
      g.drawImage(bg, 0, 0);
      drawOrbits(g, proj);
    }
    drawLinks(g, proj, d);
    drawTrails(g, proj, d);
    drawMarkers(g, proj, t);
    drawEvents(g, proj, t, d);
    const holdFrom = keys[keys.length - 1][0];
    drawCurrentLink(g, proj, d, O.link?.keepCurrent ? 1 : Math.max(0, Math.min(1, (holdFrom + 0.6 - t) / 0.6)));
    drawBodies(g, proj, t, d);
    drawUI(g, t, d);
  }

  let first = null;
  function renderAt(t) {
    const T = Math.max(0, Math.min(t, O.duration - 1e-4));
    drawState(main, T);
    if (LOOP > 0 && T > O.duration - LOOP) {
      main.save();
      main.globalAlpha = smooth((T - (O.duration - LOOP)) / LOOP);
      main.drawImage(first, 0, 0);
      main.restore();
    }
  }

  async function build() {
    if (O.font) await document.fonts.load(`600 40px ${FONT}`);
    if (O.badge) {
      badgeImg = new Image();
      badgeImg.src = O.badge;
      await badgeImg.decode();
    }
    if (cam.mode !== 'persp') {
      staticLayer = layer();
      const g = staticLayer.getContext('2d');
      g.drawImage(bg, 0, 0);
      drawOrbits(g, projector(0));
    }
    first = layer();
    drawState(first.getContext('2d'), 0);
    window.addEventListener('hf-seek', (e) => renderAt(e.detail.time));
    renderAt(window.__hfThreeTime || 0);
  }

  window.__hf = window.__hf || {};
  window.__hf.buildReady = window.__hf.buildReady || {};
  window.__hf.buildReady.orbit = build();
})();

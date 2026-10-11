// Effects for /skit: cartoon explosions, jets, missiles, drone swarms, fire, a reddening sky, screen flash
// and shake, plus pop-up badges. Everything is keyed to absolute times on the one paused timeline, seeded,
// and set invisible at frame 0, so any frame renders the same whatever the seek order.
//
//   const fx = buildFx(skit.fx, { at, D });   // → { far, near, screen, js, sounds }
//
// Layers: far = behind the set's scenery (needs a set with `far`), near = in front of the set but behind
// the characters, screen = fixed to the frame (not moved by the camera). World coordinates are 1080×1920.
//
// skit.json "fx": [{ at: "s9@brahmos", offset: 0.9, kind, ...options }]   (or t: seconds instead of at)
//   boom      x, y, size=1, layer=far, shake=0 (px), flash=0 (0–1), plume=false, sound=boom, volume
//   jets      dir=right|left, y=600, count=3, dur=1.1, sound=jet
//   missiles  from=[x,y] | [[x,y]…], to=[[x,y]…], dur=0.6, burst=true, sound=missile
//   drones    dir=right|left, y=620, count=14, dur=2.6, sound=drones
//   fire      spots=[[x, baseY, scale, layer?]…], sound=fire (loops to the end)
//   sky       level=0–1, dur=0.6   (needs #sky-war in the set)
//   pop       flag (fr|cn|ru|tr|il|us|in|pk) or text, x, y (screen px), size=96 (height), until (ref, default
//             end), dim (ref: fade to 35%), sound. Flags are drawn SVG, so they never depend on an emoji font.
// Every kind takes volume (sound gain) and sound=null to stay silent.

const r3 = (n) => Math.round(n * 1000) / 1000;

function seeded(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 3:2 flags, 150×100, simplified but faithful at badge size.
const starPath = (cx, cy, r, rot = -Math.PI / 2) =>
  Array.from({ length: 10 }, (_, i) => {
    const a = rot + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.4 : r;
    return `${i ? 'L' : 'M'}${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`;
  }).join(' ') + ' Z';
const FLAGS = {
  fr: '<rect width="50" height="100" fill="#0055a4"/><rect x="50" width="50" height="100" fill="#fff"/><rect x="100" width="50" height="100" fill="#ef4135"/>',
  ru: '<rect width="150" height="34" fill="#fff"/><rect y="33" width="150" height="34" fill="#0039a6"/><rect y="66" width="150" height="34" fill="#d52b1e"/>',
  cn: `<rect width="150" height="100" fill="#de2910"/><path d="${starPath(25, 25, 15)}" fill="#ffde00"/>${[[50, 10], [60, 20], [60, 35], [50, 45]].map(([x, y]) => `<path d="${starPath(x, y, 5, Math.atan2(25 - y, 25 - x))}" fill="#ffde00"/>`).join('')}`,
  tr: `<rect width="150" height="100" fill="#e30a17"/><circle cx="56" cy="50" r="25" fill="#fff"/><circle cx="62" cy="50" r="20" fill="#e30a17"/><path d="${starPath(90, 50, 12, Math.PI)}" fill="#fff"/>`,
  il: '<rect width="150" height="100" fill="#fff"/><rect y="10" width="150" height="15" fill="#0038b8"/><rect y="75" width="150" height="15" fill="#0038b8"/><path d="M75,32 L90,58 L60,58 Z M75,68 L60,42 L90,42 Z" fill="none" stroke="#0038b8" stroke-width="5" stroke-linejoin="round"/>',
  us: `${Array.from({ length: 13 }, (_, i) => `<rect y="${((i * 100) / 13).toFixed(2)}" width="150" height="${(100 / 13 + 0.3).toFixed(2)}" fill="${i % 2 ? '#fff' : '#b22234'}"/>`).join('')}<rect width="62" height="54" fill="#3c3b6e"/>${Array.from({ length: 20 }, (_, i) => `<circle cx="${8 + (i % 5) * 11.5 + (Math.floor(i / 5) % 2) * 5}" cy="${8 + Math.floor(i / 5) * 12.5}" r="2.6" fill="#fff"/>`).join('')}`,
  in: '<rect width="150" height="34" fill="#ff9933"/><rect y="33" width="150" height="34" fill="#fff"/><rect y="66" width="150" height="34" fill="#138808"/><circle cx="75" cy="50" r="12" fill="none" stroke="#000080" stroke-width="3"/>',
  pk: `<rect width="150" height="100" fill="#01411c"/><rect width="38" height="100" fill="#fff"/><circle cx="96" cy="51" r="27" fill="#fff"/><circle cx="104" cy="44" r="23" fill="#01411c"/><path d="${starPath(112, 38, 9)}" fill="#fff"/>`,
};
const flagSvg = (code) =>
  `<svg viewBox="0 0 150 100" style="width:100%;height:100%;display:block;border-radius:10px;overflow:hidden;outline:5px solid #fff">${FLAGS[code]}</svg>`;

const DEFAULT_SOUND = { boom: 'boom', jets: 'jet', missiles: 'missile', drones: 'drones', fire: 'fire' };
const DEFAULT_VOL = { boom: 0.7, 'boom-far': 0.5, 'boom-huge': 0.95, jet: 0.5, missile: 0.45, drones: 0.4, fire: 0.22, kaching: 0.7 };

export function buildFx(events = [], { at, D }) {
  const rng = seeded(97);
  const layers = { far: [], near: [], screen: [] };
  const js = [];
  const sounds = [];
  let n = 0;
  const id = (p) => `fx-${p}${n++}`;
  const sound = (ev, t, until) => {
    const name = ev.sound === undefined ? DEFAULT_SOUND[ev.kind] : ev.sound;
    if (!name) return;
    sounds.push({ name, t: r3(Math.max(0, t)), volume: ev.volume ?? DEFAULT_VOL[name] ?? 0.6, ...(until ? { until: r3(until) } : {}) });
  };

  const boom = (ev, t) => {
    const s = ev.size ?? 1;
    const el = id('boom');
    const pts = (r0, r1, k) =>
      Array.from({ length: k * 2 }, (_, i) => {
        const a = (i * Math.PI) / k + rng() * 0.12;
        const r = (i % 2 ? r1 : r0) * (0.85 + rng() * 0.3);
        return `${i ? 'L' : 'M'}${(r * Math.cos(a)).toFixed(0)},${(r * Math.sin(a)).toFixed(0)}`;
      }).join(' ') + ' Z';
    const puffs = Array.from({ length: 7 }, (_, i) => {
      const a = (i / 7) * Math.PI * 2 + rng();
      const d = 120 + rng() * 60;
      return `<circle cx="${(d * Math.cos(a)).toFixed(0)}" cy="${(d * Math.sin(a) * 0.8 - 30).toFixed(0)}" r="${(70 + rng() * 40).toFixed(0)}" fill="${i % 2 ? '#5d5553' : '#76706d'}"/>`;
    }).join('');
    const debris = Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2 + rng() * 0.3;
      return `M${(150 * Math.cos(a)).toFixed(0)},${(150 * Math.sin(a)).toFixed(0)} L${(215 * Math.cos(a)).toFixed(0)},${(215 * Math.sin(a)).toFixed(0)}`;
    }).join(' ');
    const w = 600 * s;
    // Each part is its own HTML-level <svg>, scaled with a CSS transform-origin at its centre (GSAP's
    // svgOrigin drifts when several tweens share an element, which threw the fireball off-screen).
    const part = (cls, body) => `<svg class="${cls}" viewBox="-300 -300 600 600" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible">${body}</svg>`;
    layers[ev.layer || 'far'].push(`<div class="fx" id="${el}" style="left:${r3(ev.x - w / 2)}px;top:${r3(ev.y - w / 2)}px;width:${r3(w)}px;height:${r3(w)}px">
      ${part('bk-smoke', puffs)}
      ${part('bk-fire', `<path d="${pts(250, 150, 9)}" fill="#ff5a1f" stroke="#1a1414" stroke-width="8" stroke-linejoin="round"/><path d="${pts(180, 110, 8)}" fill="#ffb02e"/><circle r="72" fill="#fff4c9"/>`)}
      ${part('bk-ring', '<circle r="150" fill="none" stroke="#fff4c9" stroke-width="16"/>')}
      ${part('bk-debris', `<path d="${debris}" stroke="#1a1414" stroke-width="12" stroke-linecap="round"/>`)}
    </div>`);
    const T = r3(t);
    const O = "transformOrigin: '50% 50%'";
    js.push(`tl.set('#${el}', { opacity: 1 }, ${T}); tl.set('#${el}', { opacity: 0 }, ${r3(t + 2.8)});
    tl.fromTo('#${el} .bk-fire', { scale: 0.12, opacity: 1 }, { scale: 1, duration: 0.16, ease: 'power3.out', ${O}, immediateRender: false }, ${T});
    tl.to('#${el} .bk-fire', { scale: 1.2, opacity: 0, duration: 0.55, ease: 'power1.in', ${O} }, ${r3(t + 0.32)});
    tl.fromTo('#${el} .bk-ring', { scale: 0.3, opacity: 1 }, { scale: 1.8, opacity: 0, duration: 0.45, ease: 'power2.out', ${O}, immediateRender: false }, ${T});
    tl.fromTo('#${el} .bk-debris', { scale: 0.4, opacity: 1 }, { scale: 1.9, opacity: 0, duration: 0.7, ease: 'power2.out', ${O}, immediateRender: false }, ${T});
    tl.fromTo('#${el} .bk-smoke', { scale: 0.45, opacity: 0, y: 0 }, { scale: 1, opacity: 0.95, duration: 0.38, ease: 'power2.in', ${O}, immediateRender: false }, ${T});
    tl.to('#${el} .bk-smoke', { scale: 1.4, opacity: 0, y: ${r3(-110 * s)}, duration: 2.3, ease: 'power1.out', ${O} }, ${r3(t + 0.42)});`);
    if (ev.flash) js.push(`tl.set('#fx-flash', { opacity: ${ev.flash} }, ${T}); tl.to('#fx-flash', { opacity: 0, duration: 0.22, ease: 'power2.out' }, ${r3(t + 0.04)});`);
    if (ev.shake) {
      const steps = 9;
      const seq = Array.from({ length: steps }, (_, i) => {
        const k = ev.shake * (1 - i / steps);
        return `tl.to('#shake', { x: ${r3((rng() - 0.5) * 2 * k)}, y: ${r3((rng() - 0.5) * 2 * k)}, duration: 0.05, ease: 'none' }, ${r3(t + i * 0.055)});`;
      });
      seq.push(`tl.to('#shake', { x: 0, y: 0, duration: 0.06, ease: 'none' }, ${r3(t + steps * 0.055)});`);
      js.push(seq.join(' '));
    }
    if (ev.plume) {
      const pl = id('plume');
      const pw = 260 * s;
      layers.far.push(`<svg class="fx" id="${pl}" viewBox="-130 -520 260 540" style="left:${r3(ev.x - pw / 2)}px;top:${r3(ev.y - 520 * s)}px;width:${r3(pw)}px;height:${r3(540 * s)}px;overflow:visible">
        <path d="M-60,0 C-90,-120 -20,-200 -70,-300 C-110,-380 -40,-470 20,-500 C90,-460 60,-380 90,-300 C120,-210 50,-120 60,0 Z" fill="#3b3434" opacity="0.72"/>
        <path d="M-30,0 C-50,-110 10,-190 -30,-280 C-50,-340 0,-400 30,-420 C60,-380 30,-320 50,-260 C70,-180 20,-100 30,0 Z" fill="#524a48" opacity="0.8"/>
      </svg>`);
      js.push(`tl.set('#${pl}', { opacity: 1 }, ${r3(t + 0.4)});
    tl.fromTo('#${pl}', { scaleY: 0.15, scaleX: 0.6, transformOrigin: '50% 100%' }, { scaleY: 1, scaleX: 1, duration: 3.5, ease: 'power1.out', immediateRender: false }, ${r3(t + 0.4)});
    tl.to('#${pl}', { skewX: 4, duration: 1.6, ease: 'sine.inOut', yoyo: true, repeat: ${Math.max(1, Math.floor((D - t - 4) / 1.6)) | 1}, transformOrigin: '50% 100%' }, ${r3(t + 3.9)});`);
    }
    sound(ev, t);
  };

  const jetSvg = `<svg viewBox="0 0 460 60" style="width:460px;height:60px;overflow:visible">
      <defs><linearGradient id="trail" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff" stop-opacity="0.7"/></linearGradient></defs>
      <rect x="0" y="29" width="296" height="6" rx="3" fill="url(#trail)"/>
      <path d="M290,32 L400,26 L452,30 L400,37 L290,37 Z" fill="#26262e"/>
      <path d="M350,31 L318,58 L340,58 L384,33 Z" fill="#26262e"/>
      <path d="M294,33 L282,8 L302,8 L316,31 Z" fill="#26262e"/>
    </svg>`;
  const jets = (ev, t) => {
    const count = ev.count ?? 3;
    const dur = ev.dur ?? 1.1;
    const right = (ev.dir || 'right') === 'right';
    for (let i = 0; i < count; i++) {
      const el = id('jet');
      const y = (ev.y ?? 600) + i * 30 - (count - 1) * 12;
      layers[ev.layer || 'far'].push(`<div class="fx" id="${el}" style="left:0;top:${r3(y)}px;width:460px;height:60px;${right ? '' : 'transform:scaleX(-1)'}">${jetSvg}</div>`);
      const x0 = right ? -480 - i * 70 : 1100 + i * 70;
      const x1 = right ? 1180 - i * 70 : -560 + i * 70;
      const ti = r3(t + i * 0.08);
      js.push(`tl.set('#${el}', { opacity: 1 }, ${ti}); tl.fromTo('#${el}', { x: ${x0} }, { x: ${x1}, duration: ${dur}, ease: 'none', immediateRender: false }, ${ti}); tl.set('#${el}', { opacity: 0 }, ${r3(t + i * 0.08 + dur)});`);
    }
    sound(ev, t - 0.15);
  };

  const missiles = (ev, t) => {
    const targets = ev.to || [[540, 580]];
    const froms = Array.isArray(ev.from?.[0]) ? ev.from : targets.map(() => ev.from || [120, 820]);
    const dur = ev.dur ?? 0.6;
    const el = id('msl');
    const paths = targets.map(([x1, y1], i) => {
      const [x0, y0] = froms[i % froms.length];
      const cx = (x0 + x1) / 2 + (x1 > x0 ? -60 : 60);
      const cy = Math.min(y0, y1) - 60;
      let len = 0;
      let px = x0;
      let py = y0;
      for (let k = 1; k <= 40; k++) {
        const u = k / 40;
        const qx = (1 - u) ** 2 * x0 + 2 * (1 - u) * u * cx + u * u * x1;
        const qy = (1 - u) ** 2 * y0 + 2 * (1 - u) * u * cy + u * u * y1;
        len += Math.hypot(qx - px, qy - py);
        px = qx;
        py = qy;
      }
      return { d: `M${x0},${y0} Q${r3(cx)},${r3(cy)} ${x1},${y1}`, len: Math.ceil(len), x1, y1, delay: i * 0.12 };
    });
    layers[ev.layer || 'far'].push(`<svg class="fx" id="${el}" viewBox="0 0 1080 1920" style="left:0;top:0;width:1080px;height:1920px;overflow:visible">
      ${paths.map((p, i) => `<path class="m${i}" d="${p.d}" fill="none" stroke="#fff1c9" stroke-width="8" stroke-linecap="round" stroke-dasharray="${p.len}" stroke-dashoffset="${p.len}" style="filter:drop-shadow(0 0 8px #ffb02e)"/>`).join('')}
    </svg>`);
    js.push(`tl.set('#${el}', { opacity: 1 }, ${r3(t)}); tl.set('#${el}', { opacity: 0 }, ${r3(t + dur + 1.4)});`);
    paths.forEach((p, i) => {
      js.push(`tl.fromTo('#${el} .m${i}', { strokeDashoffset: ${p.len}, opacity: 1 }, { strokeDashoffset: 0, duration: ${dur}, ease: 'power1.in', immediateRender: false }, ${r3(t + p.delay)});
    tl.to('#${el} .m${i}', { opacity: 0, duration: 0.9 }, ${r3(t + p.delay + dur + 0.1)});`);
      if (ev.burst !== false) boom({ kind: 'boom', x: p.x1, y: p.y1, size: ev.burstSize ?? 0.4, layer: ev.layer || 'far', sound: i === 0 ? 'boom-far' : null }, t + p.delay + dur);
    });
    sound(ev, t - 0.1);
  };

  const droneSvg = `<svg viewBox="0 0 40 20" style="width:40px;height:20px;overflow:visible"><path d="M2,6 L16,6 M24,6 L38,6" stroke="#1d1d24" stroke-width="3"/><rect x="12" y="7" width="16" height="8" rx="3" fill="#1d1d24"/><circle cx="20" cy="17" r="2.5" fill="#ff3b30"/></svg>`;
  const drones = (ev, t) => {
    const count = ev.count ?? 14;
    const dur = ev.dur ?? 2.6;
    const right = (ev.dir || 'right') === 'right';
    for (let i = 0; i < count; i++) {
      const el = id('drn');
      const y = (ev.y ?? 620) + (rng() - 0.5) * 120;
      const lag = rng() * 0.7;
      const sc = 0.8 + rng() * 0.7;
      layers[ev.layer || 'far'].push(`<div class="fx" id="${el}" style="left:0;top:${r3(y)}px;width:40px;height:20px;transform:scale(${r3(sc)})">${droneSvg}</div>`);
      const x0 = right ? -80 - rng() * 200 : 1120 + rng() * 200;
      const x1 = right ? 1160 : -120;
      js.push(`tl.set('#${el}', { opacity: 1 }, ${r3(t + lag)}); tl.fromTo('#${el}', { x: ${r3(x0)}, y: 0 }, { x: ${x1}, duration: ${dur}, ease: 'none', immediateRender: false }, ${r3(t + lag)});
    tl.to('#${el}', { y: ${r3(10 + rng() * 14)}, duration: ${r3(0.25 + rng() * 0.2)}, ease: 'sine.inOut', yoyo: true, repeat: ${Math.floor(dur / 0.45) | 1} }, ${r3(t + lag)}); tl.set('#${el}', { opacity: 0 }, ${r3(t + lag + dur)});`);
    }
    sound(ev, t);
  };

  const fire = (ev, t) => {
    (ev.spots || []).forEach(([x, y, sc = 1, layer], i) => {
      const el = id('fire');
      const w = 120 * sc;
      const h = 180 * sc;
      layers[layer || ev.layer || 'near'].push(`<svg class="fx" id="${el}" viewBox="0 0 120 180" style="left:${r3(x - w / 2)}px;top:${r3(y - h)}px;width:${r3(w)}px;height:${r3(h)}px;overflow:visible">
        <g class="fl"><path d="M60,180 C12,180 0,140 14,104 C22,84 30,92 32,70 C36,44 52,30 50,0 C74,24 92,52 90,86 C98,76 102,66 100,54 C120,86 122,120 108,150 C100,168 84,180 60,180 Z" fill="#ff4e1a" stroke="#1a1414" stroke-width="6" stroke-linejoin="round"/>
        <path d="M60,178 C30,178 22,150 32,126 C40,108 50,112 52,90 C68,108 80,124 78,146 C84,140 88,132 88,124 C98,146 94,178 60,178 Z" fill="#ffae2b"/>
        <path d="M60,176 C46,176 42,162 48,150 C52,142 58,142 60,130 C68,142 74,152 72,164 C70,172 66,176 60,176 Z" fill="#fff1b8"/></g>
      </svg>`);
      const t0 = t + i * 0.12;
      const per = 0.16 + rng() * 0.1;
      js.push(`tl.set('#${el}', { opacity: 1 }, ${r3(t0)});
    tl.fromTo('#${el} .fl', { scale: 0 }, { scale: 1, duration: 0.35, ease: 'back.out(2)', transformOrigin: '50% 100%', immediateRender: false }, ${r3(t0)});
    tl.to('#${el} .fl', { scaleY: 1.14, scaleX: 0.93, skewX: ${r3((rng() - 0.5) * 8)}, duration: ${r3(per)}, ease: 'sine.inOut', yoyo: true, repeat: ${Math.max(1, Math.floor((D - t0 - 0.4) / per) - 1) | 1}, transformOrigin: '50% 100%' }, ${r3(t0 + 0.37)});`);
    });
    sound(ev, t, D);
  };

  const pop = (ev, t) => {
    const el = id('pop');
    const size = ev.size ?? 96;
    if (ev.flag && !FLAGS[ev.flag]) throw new Error(`pop: no flag "${ev.flag}" (have: ${Object.keys(FLAGS).join(', ')})`);
    const w = ev.flag ? size * 1.5 : size * 2;
    const body = ev.flag ? flagSvg(ev.flag) : ev.text;
    layers.screen.push(`<div class="fx fx-pop" id="${el}" style="left:${r3(ev.x - w / 2)}px;top:${r3(ev.y - size / 2)}px;width:${r3(w)}px;height:${size}px;font-size:${size}px">${body}</div>`);
    const end = ev.until ? at(ev.until) : D - 0.35;
    js.push(`tl.set('#${el}', { opacity: 1 }, ${r3(t)}); tl.fromTo('#${el}', { scale: 0, rotation: -14 }, { scale: 1, rotation: 0, duration: 0.3, ease: 'back.out(2.4)', immediateRender: false }, ${r3(t)});
    tl.to('#${el}', { scale: 0, opacity: 0, duration: 0.2, ease: 'power2.in' }, ${r3(end)});`);
    if (ev.dim) js.push(`tl.to('#${el}', { opacity: 0.35, duration: 0.2 }, ${r3(at(ev.dim))});`);
    sound(ev, t);
  };

  const KINDS = {
    boom,
    jets,
    missiles,
    drones,
    fire,
    pop,
    sky: (ev, t) => js.push(`tl.to('#sky-war', { opacity: ${ev.level ?? 0.5}, duration: ${ev.dur ?? 0.6}, ease: 'power1.out' }, ${r3(t)});`),
  };
  for (const ev of events) {
    const f = KINDS[ev.kind];
    if (!f) throw new Error(`unknown fx kind "${ev.kind}"`);
    const t = (ev.t ?? at(ev.at)) + (ev.offset || 0);
    f(ev, Math.max(0, t));
  }

  return {
    far: layers.far.join('\n        '),
    near: layers.near.join('\n        '),
    screen: layers.screen.join('\n      '),
    js: js.join('\n    '),
    sounds,
  };
}

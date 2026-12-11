#!/usr/bin/env node
// "Run the sim" orbit clips: real JPL Horizons positions drawn as one continuous, generative 2D/3D
// simulation (a line between two bodies every N days, real paths, closest approaches), rendered as
// a 9:16 MP4 that can be posted as-is (no voice; music added in the app) or cut into a reel.
//
//   render  node orbit.mjs render --shot shot.json --out out/orbit.mp4 [--draft]
//   stills  node orbit.mjs stills --shot shot.json --out out/orbit.mp4 --at 0.1,20,60
//   data    node orbit.mjs data   --shot shot.json --out out/orbit.mp4   → events + ranges, no render
//
// shot.json (see references/step-4-visuals.md "Orbit sims" for a worked example):
//   { "title": "EARTH & JUPITER", "subtitle": "a line between them every 3 days",
//     "duration": 72, "fps": 60, "size": "1080x1920",
//     "start": "2026-10-15", "stop": "2038-10-15",
//     "frame": "heliocentric" | "sun-earth",          // sun-earth: Earth at 0, +x away from the Sun, z ecliptic north, units 1000 km
//     "bodies": [{ "key": "earth", "horizons": "399", "name": "Earth", "color": "#4f9bff", "radius": 11, "label": [0, 4.5] }],
//     "link": { "a": "earth", "b": "jupiter", "everyDays": 3, "alpha": 0.26, "width": 1.1 },
//     "orbits": ["earth", "jupiter"],                  // faint full-orbit rings (heliocentric)
//     "trails": ["jwst"],                              // the path flown so far
//     "markers": [{ "pos": [1501, 0, 0], "style": "cross", "label": "L2", "from": 14 }],
//     "events": [{ "type": "closest", "a": "earth", "b": "mars", "label": "{year} · {mkm}M km", "show": true },
//                { "type": "revolutions", "body": "jwst", "around": [1501, 0, 0], "plane": [1, 2], "after": "2022-02-01" },
//                { "type": "date", "date": "2022-01-24", "label": "arrives" }],
//     "counter": "elapsed-years" | "month-year" | "date",
//     "subcounter": { "text": "{n} loop{s}", "event": 0, "from": 3, "hideZero": true } | { "text": "{dist}M km apart", "from": 3 },
//     "camera": { "mode": "top", "fit": 5.6, "center": [540, 900], "rotateTo": "earth" }
//             | { "mode": "persp", "center": [540, 900], "keys": [{ "t": 0, "pos": [x,y,z], "target": [x,y,z], "fov": 40 }] },
//     "time": [[0, 0], [64, "end"]],                   // video seconds → simulated day (monotone cubic); holds after the last key
//     "loop": 1.4,                                     // last N seconds crossfade back into frame 0, so the clip loops
//     "badge": "logo.png", "font": "Montserrat.ttf", "palette": ["#3d7bff", "#7468ff", "#b25cff", "#ec7bd8"],
//     "bitrate": "16M" }                               // hairline strokes need a high bitrate; the default render is ~1.5 Mbps
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { done, ensureDir, fail, fetchWithRetry, hyperframes, log, parseArgs } from './lib/common.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = join(process.env.REEL_SIM_CACHE || join(homedir(), '.cache', 'reel-sim'), 'horizons');
const AU_KM = 149597870.7;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const args = parseArgs();
const cmd = args._[0];

async function horizons(command, center, start, stop, units) {
  const q = { format: 'text', COMMAND: `'${command}'`, EPHEM_TYPE: "'VECTORS'", CENTER: `'${center}'`, START_TIME: `'${start}'`, STOP_TIME: `'${stop}'`, STEP_SIZE: "'1 d'", REF_PLANE: "'ECLIPTIC'", VEC_TABLE: "'1'", OUT_UNITS: `'${units}'`, CSV_FORMAT: "'YES'" };
  const url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + new URLSearchParams(q).toString();
  const file = join(ensureDir(CACHE), createHash('sha1').update(url).digest('hex').slice(0, 16) + '.txt');
  if (!existsSync(file)) {
    log(`Horizons ${command} @${center} ${start} → ${stop}`);
    const res = await fetchWithRetry(url, {}, { retries: 3, timeoutMs: 120000 });
    const text = await res.text();
    if (!res.ok || !text.includes('$$SOE')) fail(`Horizons returned no vectors for ${command}`, { url, head: text.slice(0, 600) });
    writeFileSync(file, text);
  }
  const body = readFileSync(file, 'utf8').split('$$SOE')[1].split('$$EOE')[0].trim().split('\n');
  return body.map((l) => {
    const c = l.split(',');
    return { jd: +c[0], v: [+c[2], +c[3], +c[4]] };
  });
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => a.map((x) => x / norm(a));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function jdToDate(jd) {
  const d = new Date((jd - 2440587.5) * 86400000);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate() };
}

async function prepare() {
  const shotFile = resolve(args.shot || fail('--shot shot.json is required'));
  const shot = JSON.parse(readFileSync(shotFile, 'utf8'));
  const outFile = resolve(args.out || fail('--out clip.mp4 is required'));
  const frame = shot.frame || 'heliocentric';
  const center = frame === 'sun-earth' ? '500@399' : '500@10';
  const units = frame === 'sun-earth' ? 'KM-S' : 'AU-D';
  const raw = {};
  for (const b of shot.bodies) {
    if (b.horizons) raw[b.key] = await horizons(b.horizons, center, shot.start, shot.stop, units);
  }
  let days = Math.min(...Object.values(raw).map((r) => r.length));
  const jd0 = Object.values(raw)[0][0].jd;

  // Sun–Earth rotating frame: x points from Earth away from the Sun (towards L2), z = ecliptic north.
  let toFrame = (v) => v;
  let scaleKm = AU_KM;
  if (frame === 'sun-earth') {
    const sun = await horizons('10', center, shot.start, shot.stop, units);
    days = Math.min(days, sun.length);
    const basis = sun.map((s) => {
      const x = unit(s.v.map((c) => -c));
      const y = unit(cross([0, 0, 1], x));
      return [x, y, cross(x, y)];
    });
    toFrame = (v, i) => basis[i].map((ax) => dot(v, ax) / 1000);
    scaleKm = 1000;
  }
  const pos = {};
  for (const b of shot.bodies) {
    if (b.horizons) pos[b.key] = raw[b.key].slice(0, days).map((r, i) => toFrame(r.v, i));
    else pos[b.key] = Array.from({ length: days }, () => b.pos || [0, 0, 0]);
  }
  const events = (shot.events || []).map((e) => findEvents(e, pos, jd0, days, scaleKm));
  const [W, H] = String(shot.size || '1080x1920').split('x').map(Number);
  return { shot, shotFile, outFile, frame, pos, jd0, days, events, W, H, fps: Number(shot.fps || 60), duration: Number(shot.duration || 60) };
}

function findEvents(e, pos, jd0, days, scaleKm) {
  const out = [];
  const stamp = (day, extra = {}) => {
    const dt = jdToDate(jd0 + day);
    const vars = { year: dt.y, month: MONTHS[dt.m], day: dt.d, ...extra };
    return { day, date: `${dt.y}-${String(dt.m + 1).padStart(2, '0')}-${String(dt.d).padStart(2, '0')}`, ...extra, label: e.label ? e.label.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '') : '' };
  };
  if (e.type === 'closest') {
    const d = pos[e.a].map((p, i) => norm(sub(p, pos[e.b][i])));
    for (let i = 1; i < days - 1; i++) {
      if (!(d[i] < d[i - 1] && d[i] <= d[i + 1])) continue;
      const den = d[i - 1] - 2 * d[i] + d[i + 1];
      const off = den > 0 ? (0.5 * (d[i - 1] - d[i + 1])) / den : 0;
      const km = (d[i] - (0.25 * (d[i - 1] - d[i + 1]) * off)) * scaleKm;
      out.push(stamp(i + off, { km: Math.round(km), mkm: (km / 1e6).toFixed(km < 1e8 ? 1 : 0), at: e.b }));
    }
  } else if (e.type === 'revolutions') {
    const [i0, i1] = e.plane || [1, 2];
    const start = e.after ? Math.max(0, Math.round(dateToJd(e.after) - jd0)) : 0;
    let prev = null;
    let acc = 0;
    for (let i = start; i < days; i++) {
      const r = sub(pos[e.body][i], e.around);
      const a = Math.atan2(r[i1], r[i0]);
      if (prev !== null) {
        let da = a - prev;
        if (da > Math.PI) da -= 2 * Math.PI;
        if (da < -Math.PI) da += 2 * Math.PI;
        acc += da;
        if (Math.abs(acc) >= 2 * Math.PI) {
          acc -= Math.sign(acc) * 2 * Math.PI;
          out.push(stamp(i, { at: e.body }));
        }
      }
      prev = a;
    }
  } else if (e.type === 'date') {
    out.push(stamp(dateToJd(e.date) - jd0, { at: e.at }));
  } else fail(`unknown event type "${e.type}"`);
  return { ...e, list: out };
}

function dateToJd(s) {
  return Date.parse(s + 'T00:00:00Z') / 86400000 + 2440587.5;
}

function writeComposition(ctx) {
  const { shot, outFile, pos, jd0, days, events, W, H, fps, duration } = ctx;
  const dir = ensureDir(outFile.replace(/\.mp4$/, '') + '.orbit');
  copyFileSync(join(HERE, 'orbit', 'engine.js'), join(dir, 'engine.js'));
  const base = dirname(ctx.shotFile);
  const asset = (p, name) => {
    if (!p) return null;
    const src = resolve(base, p);
    if (!existsSync(src)) fail(`missing file ${src}`);
    const file = name + extname(src);
    copyFileSync(src, join(dir, file));
    return file;
  };
  const font = asset(shot.font, 'font');
  const badge = asset(shot.badge, 'badge');
  const round = (v) => Math.round(v * 1e5) / 1e5;
  const data = Object.fromEntries(Object.entries(pos).map(([k, arr]) => [k, arr.flatMap((p) => p.map(round))]));
  const cfg = { ...shot, width: W, height: H, fps, duration, days, jd0, events, badge, font: font ? 'OrbitFont' : null };
  writeFileSync(join(dir, 'orbit-data.js'), `window.ORBIT = ${JSON.stringify(cfg)};\nwindow.ORBIT_POS = ${JSON.stringify(data)};\n`);
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>orbit sim</title>
    <style>
      ${font ? `@font-face { font-family: 'OrbitFont'; src: url('${font}'); font-weight: 100 900; }` : ''}
      * { margin: 0; padding: 0; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #05070f; }
      #root { position: relative; width: 100%; height: 100%; }
      #orbit { width: 100%; height: 100%; display: block; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="orbit" data-no-timeline data-start="0" data-duration="${duration}" data-fps="${fps}" data-width="${W}" data-height="${H}">
      <canvas id="orbit" width="${W}" height="${H}" data-layout-allow-overflow></canvas>
    </div>
    <script src="orbit-data.js"></script>
    <script src="engine.js"></script>
  </body>
</html>
`,
  );
  return dir;
}

function summary(ctx) {
  return {
    days: ctx.days,
    start: ctx.shot.start,
    events: ctx.events.map((e) => ({ type: e.type, n: e.list.length, list: e.list.map((x) => ({ date: x.date, day: +x.day.toFixed(2), label: x.label, km: x.km })) })),
  };
}

async function render() {
  const ctx = await prepare();
  const dir = writeComposition(ctx);
  log(`rendering ${ctx.duration}s @ ${ctx.fps} fps → ${ctx.outFile}`);
  const r = hyperframes(['render', dir, '--output', ctx.outFile, '--quality', args.draft ? 'draft' : 'delivery', '--fps', String(ctx.fps), '--video-bitrate', String(ctx.shot.bitrate || args.bitrate || '16M'), '--browser-gpu', '--player-ready-timeout', '180000', '--browser-timeout', '180'], { stdio: 'inherit' });
  if (r.code !== 0) fail('hyperframes render failed', { composition: dir });
  done({ clip: ctx.outFile, composition: dir, ...summary(ctx) });
}

async function stills() {
  const ctx = await prepare();
  const dir = writeComposition(ctx);
  const outDir = ensureDir(ctx.outFile.replace(/\.mp4$/, '') + '.stills');
  const at = String(args.at || [0.1, ctx.duration / 2, ctx.duration - 0.1].map((v) => v.toFixed(2)).join(','));
  const r = hyperframes(['snapshot', dir, '--at', at, '--no-end', '--output', outDir, '--timeout', '120000', '--browser-gpu', '--describe', 'false'], { stdio: 'inherit' });
  if (r.code !== 0) fail('hyperframes snapshot failed', { composition: dir });
  done({ stills: readdirSync(outDir).filter((f) => f.endsWith('.png')).map((f) => join(outDir, f)), composition: dir, ...summary(ctx) });
}

try {
  if (cmd === 'render') await render();
  else if (cmd === 'stills') await stills();
  else if (cmd === 'data') done(summary(await prepare()));
  else fail('usage: orbit.mjs render|stills|data --shot shot.json --out clip.mp4');
} catch (err) {
  fail(err.message, { stack: err.stack?.split('\n').slice(1, 4).join(' | ') });
}

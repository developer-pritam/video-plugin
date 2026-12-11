#!/usr/bin/env node
// Simulated 3D shots on real terrain: landings (parachute, sky crane) and rover drives along the
// rover's real traverse, rendered as an MP4 clip the reel composition plays like any footage.
//
//   render  node sim.mjs render --shot shot.json --out out/sim/s4-skycrane.mp4 [--draft]
//             → the clip + <out>.telemetry.json sidecar (per frame: altitude/speed/sol/odometry + pins)
//   stills  node sim.mjs stills --shot shot.json --out out/sim/s4-skycrane.mp4 --at 1,4,8
//             → PNG frames in <out>.stills/ to check framing before the full render
//   sites   node sim.mjs sites            → built-in sites
//
// shot.json:
//   { "site": "jezero",                       // or a custom site object (see SITES below for the fields)
//     "preset": "skycrane" | "chute" | "drive" | "flyover",
//     "duration": 10, "fps": 30, "size": "1080x1920",
//     "options": { … preset options, see sim/presets.js; drive: "sols": [100, 140] },
//     "camera": { "mode": "side"|"below"|"orbit"|"hover" (skycrane) | "side"|"downlook"|"up"|"wide" (chute)
//                 | "chase"|"orbit"|"top"|"pullback" (drive), "keys": [{ "t":0, "pos":[x,y,z], "target":[x,y,z], "fov":50 }] },
//     "sun": { "azimuth": 250, "elevation": 32 }, "pins": [{ "name":"Octavia E. Butler", "lonlat":[77.4509,18.4447] }],
//     "trail": { "future": true, "color": "#ffb020" }, "rocks": 9000, "exposure": 1.0 }
//
// Terrain: USGS/JPL DEM + orthoimage cut into patches by sim/terrain.py and cached in ~/.cache/reel-sim.
// Coordinates in camera keys are metres: x east, y up (0 = landing-site ground), z south.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { done, download, ensureDir, fail, hyperframes, log, parseArgs, run } from './lib/common.mjs';
import { groundFrom, makeShot, projectToScreen, projector } from './sim/presets.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const CACHE = process.env.REEL_SIM_CACHE || join(homedir(), '.cache', 'reel-sim');
const THREE_VERSION = '0.181.2';
const TERRAIN_VERSION = 2; // bump when terrain.py output changes, so cached patches are rebuilt

// Built-in sites. Custom sites take the same fields inline in shot.json ("site": { … }).
export const SITES = {
  jezero: {
    body: 'mars',
    tint: 'mars',
    landing: [77.45088573, 18.44462715], // Octavia E. Butler Landing, 18 Feb 2021
    dem: 'https://planetarymaps.usgs.gov/mosaic/mars2020_trn/CTX/ScienceInvestigationMaps_JPL/M20_JezeroCrater_CTXDEM_20m.tif',
    ortho: 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/mars2020_trn/CTX/ScienceInvestigationMaps_JPL/M20_JezeroCrater_CTXortho_mosaic_5m.tif',
    model: 'https://assets.science.nasa.gov/content/dam/science/psd/mars/resources/gltf_files/25042_Perseverance.glb',
    heli: 'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/3D%20Models/Ingenuity%20Mars%20Helicopter/Ingenuity%20Mars%20Helicopter.glb',
    traverse: 'https://mars.nasa.gov/mmgis-maps/M20/Layers/json/M20_traverse.json',
    credits: [
      'Terrain: NASA/JPL-Caltech/USGS/MSSS (Mars 2020 CTX DEM 20 m + orthomosaic 5 m, public domain)',
      'Rover and helicopter models: NASA/JPL-Caltech (NASA 3D Resources)',
      'Rover path: NASA/JPL-Caltech MMGIS M20 traverse',
      'Simulation: rendered with Three.js; parachute, aeroshell and descent stage are simplified models',
    ],
  },
};

const args = parseArgs();
const cmd = args._[0];

function siteOf(shot) {
  if (typeof shot.site === 'object') return { id: 'custom-' + hash(shot.site).slice(0, 8), ...shot.site };
  const s = SITES[shot.site || 'jezero'];
  if (!s) fail(`unknown site "${shot.site}" (have: ${Object.keys(SITES).join(', ')}, or pass a site object)`);
  return { id: shot.site || 'jezero', ...s };
}

function hash(v) {
  return createHash('sha1').update(JSON.stringify(v)).digest('hex');
}

async function cached(site, key, url) {
  if (!url) return null;
  if (!/^https?:/.test(url)) return resolve(url);
  const dir = ensureDir(join(CACHE, site.id));
  const file = join(dir, `${key}-${hash(url).slice(0, 8)}${(url.match(/\.(tif|tiff|glb|json|jpg|png)(\?|$)/i) || ['', '.bin'])[0].replace(/\?$/, '')}`);
  if (!existsSync(file)) {
    log(`downloading ${key} → ${file}`);
    await download(url, file, {}, { maxBytes: 2 * 1024 ** 3, timeoutMs: 3600000 });
  }
  return file;
}

// Real traverse → [{ x, z, sol, d }] with d = odometry (metres) using each drive's reported length.
function loadPath(file, site, sols) {
  const fc = JSON.parse(readFileSync(file, 'utf8'));
  const proj = projector(site.landing, site.radius);
  const feats = fc.features
    .filter((f) => f.geometry?.type === 'LineString')
    .sort((a, b) => a.properties.sol - b.properties.sol || (a.properties.SCLK_START || 0) - (b.properties.SCLK_START || 0));
  const [s0, s1] = sols || [-Infinity, Infinity];
  const out = [];
  let odo = 0;
  for (const f of feats) {
    const pts = f.geometry.coordinates.map(([lon, lat]) => proj(lon, lat));
    const segs = pts.slice(1).map((p, i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1]));
    const geo = segs.reduce((a, b) => a + b, 0);
    const k = geo > 0 ? (f.properties.length ?? geo) / geo : 1;
    const inRange = f.properties.sol >= s0 && f.properties.sol <= s1;
    let d = odo;
    pts.forEach((p, i) => {
      if (i > 0) d += segs[i - 1] * k;
      if (!inRange) return;
      const last = out[out.length - 1];
      if (last && Math.hypot(last.x - p[0], last.z - p[1]) < 0.05) return;
      out.push({ x: p[0], z: p[1], sol: f.properties.sol, d });
    });
    odo = d;
  }
  if (out.length < 2) fail(`no traverse points for sols ${s0}–${s1}`);
  return out;
}

// Which terrain patches a shot needs: a wide one for the horizon and a finer one around the action.
function planPatches(shot, site, path) {
  if (shot.patches) return shot.patches;
  const unproject = (x, z) => {
    const R = site.radius, [lon0, lat0] = site.landing;
    return [lon0 + (x / (R * Math.cos((lat0 * Math.PI) / 180))) * (180 / Math.PI), lat0 - (z / R) * (180 / Math.PI)];
  };
  if (shot.preset === 'chute') return [{ center: site.landing, sizeKm: 70, grid: 1024, tex: 4096 }, { center: site.landing, sizeKm: 16, grid: 1024, tex: 4096 }];
  if (shot.preset === 'heli') return [{ center: site.landing, sizeKm: 30, grid: 768, tex: 4096 }, { center: site.landing, sizeKm: 0.8, grid: 1024, tex: 2048, detail: 0.25, ripples: shot.options?.ripples || null }];
  if (shot.preset === 'skycrane') return [{ center: site.landing, sizeKm: 30, grid: 768, tex: 4096 }, { center: site.landing, sizeKm: 2.4, grid: 768, tex: 2048, detail: 0.35 }];
  if (shot.preset === 'drive') {
    const xs = path.map((p) => p.x), zs = path.map((p) => p.z);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
    const ext = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs));
    const c = unproject(cx, cz);
    const near = Math.max(0.8, (ext * 1.5) / 1000);
    const list = [{ center: c, sizeKm: Math.max(30, near * 4), grid: 768, tex: 4096 }, { center: c, sizeKm: near, grid: 1024, tex: 4096, detail: near < 3 ? 0.3 : 0 }];
    return list;
  }
  return [{ center: site.landing, sizeKm: 40, grid: 1024, tex: 4096 }];
}

async function buildPatches(site, specs) {
  const proj = projector(site.landing, site.radius);
  const out = [];
  for (const p of specs) {
    const key = hash({ v: TERRAIN_VERSION, dem: site.dem, ortho: site.ortho, ...p, center: p.center.map((v) => +v.toFixed(5)) }).slice(0, 12);
    const dir = join(CACHE, site.id, 'patches', key);
    if (!existsSync(join(dir, 'meta.json'))) {
      log(`terrain patch ${p.sizeKm} km @ ${p.center.map((v) => v.toFixed(4)).join(',')} → ${dir}`);
      const a = ['run', '--script', join(HERE, 'sim', 'terrain.py'), '--dem', site.demFile, '--center', p.center.join(','), '--size-km', String(p.sizeKm), '--grid', String(p.grid), '--tex', String(p.tex), '--tint', site.tint || 'mars', '--out', dir];
      if (site.orthoFile) a.push('--ortho', site.orthoFile);
      if (p.detail) a.push('--detail', String(p.detail));
      if (p.ripples) a.push('--ripples', p.ripples.join(','));
      const r = run('uv', a, { stdio: ['ignore', 'pipe', 'inherit'] });
      if (r.code !== 0) fail('terrain.py failed');
    }
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'));
    const [ox, oz] = proj(...meta.center);
    const buf = readFileSync(join(dir, 'height.bin'));
    out.push({ id: key, dir, meta, offset: [ox, oz], heights: new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4) });
  }
  // world y = 0 at the landing site's ground (patch heights are relative to each patch's centre)
  out.forEach((p) => (p.lift = p.meta.elev0));
  const g0 = groundFrom(out)(0, 0);
  out.forEach((p) => (p.lift -= g0));
  return out;
}

async function prepare() {
  const shotFile = args.shot && resolve(String(args.shot));
  if (!shotFile || !existsSync(shotFile)) fail('--shot shot.json is required');
  const shot = JSON.parse(readFileSync(shotFile, 'utf8'));
  const outFile = resolve(String(args.out || shotFile.replace(/\.json$/, '.mp4')));
  ensureDir(dirname(outFile));
  if (shot.preset === 'xray') {
    // blueprint stage: no terrain; models are files next to the shot (shot.models: { name: path })
    const models = Object.fromEntries(Object.entries(shot.models || {}).map(([k, v]) => [k, resolve(dirname(shotFile), v)]));
    const sim = makeShot(shot, {});
    const [W, H] = String(shot.size || '1080x1920').split('x').map(Number);
    return { shot, shotFile, outFile, site: { id: 'xray', credits: shot.credits || [] }, models, path: null, patches: [], ground: () => 0, sim, W, H, fps: Number(shot.fps || 30), duration: +(shot.duration ?? sim.duration).toFixed(3) };
  }
  const site = siteOf(shot);
  if (shot.origin) site.landing = shot.origin; // world origin (and terrain centre) somewhere other than the landing site
  site.demFile = await cached(site, 'dem', site.dem);
  site.orthoFile = await cached(site, 'ortho', site.ortho);
  site.modelFile = await cached(site, 'model', site.model);
  if (shot.preset === 'heli') site.heliFile = await cached(site, 'heli', site.heli);
  site.radius = site.radius || readRadius(site.demFile);
  let path = null;
  if (shot.preset === 'drive') {
    const tf = await cached(site, 'traverse', site.traverse);
    if (!tf) fail('this site has no traverse; drive needs one');
    path = loadPath(tf, site, shot.options?.sols);
  }
  const patches = await buildPatches(site, planPatches(shot, site, path));
  const ground = groundFrom(patches);
  const world = { ground, landing: [0, 0], path, body: site.body };
  const sim = makeShot(shot, world);
  const [W, H] = String(shot.size || '1080x1920').split('x').map(Number);
  const fps = Number(shot.fps || 30);
  const duration = +(shot.duration ?? sim.duration).toFixed(3);
  return { shot, shotFile, outFile, site, path, patches, ground, sim, W, H, fps, duration };
}

function readRadius(demFile) {
  const r = run('uv', ['run', '--no-project', '--with', 'rasterio', 'python', '-c', `import rasterio,re;print(re.search(r'(?:SPHEROID|ELLIPSOID)\\["[^"]*",\\s*([0-9.]+)', rasterio.open(${JSON.stringify(demFile)}).crs.to_wkt()).group(1))`], { stdio: ['ignore', 'pipe', 'inherit'] });
  const v = Number(String(r.stdout || '').trim());
  if (!v) fail('could not read the body radius from the DEM');
  return v;
}

function writeTelemetry(ctx) {
  const { sim, fps, duration, W, H, shot, site } = ctx;
  const proj = site.landing ? projector(site.landing, site.radius) : null;
  const pins = (proj ? shot.pins || [] : []).map((p) => {
    const [x, z] = proj(...p.lonlat);
    return { name: p.name, pt: [x, ctx.ground(x, z) + (p.height ?? 2), z] };
  });
  const frames = [];
  for (let f = 0; f <= Math.round(duration * fps); f++) {
    const t = Math.min(f / fps, duration - 1e-4);
    const st = sim.at(t);
    const row = { t: +t.toFixed(3), ...st.telemetry };
    if (pins.length) row.pins = Object.fromEntries(pins.map((p) => [p.name, projectToScreen(st.camera, p.pt, W, H)]));
    if (st.anchors) row.anchors = Object.fromEntries(Object.entries(st.anchors).map(([k, pt]) => [k, projectToScreen(st.camera, pt, W, H)]));
    frames.push(row);
  }
  const file = ctx.outFile.replace(/\.mp4$/, '') + '.telemetry.json';
  writeFileSync(file, JSON.stringify({ fps, duration, size: [W, H], preset: shot.preset, events: sim.events || {}, credits: site.credits || [], frames }, null, 1));
  return file;
}

function writeComposition(ctx) {
  const { shot, site, path, patches, W, H, fps, duration, outFile } = ctx;
  const dir = ensureDir(outFile.replace(/\.mp4$/, '') + '.sim');
  const assets = ensureDir(join(dir, 'assets'));
  for (const f of ['engine.js', 'presets.js', 'parts.js', 'xray.js']) copyFileSync(join(HERE, 'sim', f), join(dir, f));
  const pat = patches.map((p) => {
    copyFileSync(join(p.dir, 'height.bin'), join(assets, `${p.id}-height.bin`));
    copyFileSync(join(p.dir, 'texture.jpg'), join(assets, `${p.id}-texture.jpg`));
    return { id: p.id, meta: p.meta, offset: p.offset, lift: p.lift, height: `assets/${p.id}-height.bin`, texture: `assets/${p.id}-texture.jpg` };
  });
  const models = {};
  for (const [k, file] of Object.entries(ctx.models || {})) {
    copyFileSync(file, join(assets, `${k}.glb`));
    models[k] = `assets/${k}.glb`;
  }
  if (site.modelFile && ['skycrane', 'drive', 'heli'].includes(shot.preset)) {
    copyFileSync(site.modelFile, join(assets, 'model.glb'));
    models.rover = 'assets/model.glb';
  }
  if (site.heliFile && shot.preset === 'heli') {
    copyFileSync(site.heliFile, join(assets, 'heli.glb'));
    models.heli = 'assets/heli.glb';
  }
  const cfg = { width: W, height: H, body: site.body || 'mars', landing: [0, 0], shot: { ...shot, duration }, patches: pat, models, dracoPath: `https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/examples/jsm/libs/draco/gltf/`, path, sun: shot.sun, look: shot.look, trail: shot.trail, rocks: shot.rocks, exposure: shot.exposure };
  writeFileSync(join(dir, 'sim-config.js'), `window.SIM = ${JSON.stringify(cfg)};\n`);
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>sim ${shot.preset}</title>
    <style>
      * { margin: 0; padding: 0; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
      #root { position: relative; width: 100%; height: 100%; }
      #sim { width: 100%; height: 100%; display: block; }
    </style>
    <script type="importmap">
      { "imports": {
          "three": "https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/build/three.module.js",
          "three/addons/": "https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/examples/jsm/" } }
    </script>
  </head>
  <body>
    <div id="root" data-composition-id="sim" data-no-timeline data-start="0" data-duration="${duration}" data-fps="${fps}" data-width="${W}" data-height="${H}">
      <canvas id="sim" width="${W}" height="${H}"></canvas>
    </div>
    <script src="sim-config.js"></script>
    <script type="module" src="${shot.preset === 'xray' ? 'xray.js' : 'engine.js'}"></script>
  </body>
</html>
`,
  );
  return dir;
}

async function render() {
  const ctx = await prepare();
  const tele = writeTelemetry(ctx);
  const dir = writeComposition(ctx);
  ensureDir(dirname(ctx.outFile));
  log(`rendering ${ctx.duration}s @ ${ctx.fps} fps → ${ctx.outFile}`);
  const r = hyperframes(['render', dir, '--output', ctx.outFile, '--quality', args.draft ? 'draft' : 'delivery', '--fps', String(ctx.fps), '--browser-gpu', '--player-ready-timeout', '180000', '--browser-timeout', '180'], { stdio: 'inherit' });
  if (r.code !== 0) fail('hyperframes render failed', { composition: dir });
  done({ clip: ctx.outFile, telemetry: tele, composition: dir, duration: ctx.duration, events: ctx.sim.events || {}, credits: ctx.site.credits || [] });
}

async function stills() {
  const ctx = await prepare();
  writeTelemetry(ctx);
  const dir = writeComposition(ctx);
  const outDir = ensureDir(ctx.outFile.replace(/\.mp4$/, '') + '.stills');
  const at = String(args.at || [0.1, ctx.duration / 2, ctx.duration - 0.1].map((v) => v.toFixed(2)).join(','));
  const r = hyperframes(['snapshot', dir, '--at', at, '--no-end', '--output', outDir, '--timeout', '120000', '--browser-gpu', '--describe', 'false'], { stdio: 'inherit' });
  if (r.code !== 0) fail('hyperframes snapshot failed', { composition: dir });
  done({ stills: readdirSync(outDir).filter((f) => f.endsWith('.png')).map((f) => join(outDir, f)), composition: dir });
}

try {
  if (cmd === 'render') await render();
  else if (cmd === 'stills') await stills();
  else if (cmd === 'sites') done({ sites: Object.fromEntries(Object.entries(SITES).map(([k, v]) => [k, { body: v.body, landing: v.landing, traverse: !!v.traverse, model: basename(v.model || '') }])) });
  else fail('usage: sim.mjs render|stills|sites --shot shot.json --out clip.mp4');
} catch (err) {
  fail(err.message, { stack: err.stack?.split('\n').slice(1, 4).join(' | ') });
}

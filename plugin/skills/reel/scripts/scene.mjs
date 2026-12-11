#!/usr/bin/env node
// Custom 3D shots: render any seek-safe Three.js scene module to an MP4 the reel plays as footage.
// Use it when the shot is something no camera filmed and no terrain preset covers (a black hole,
// a cutaway planet, a molecule). For Mars landings and rover drives use sim.mjs instead.
//
//   render  node scene.mjs render --scene blackhole --out out/sim/s1-bh.mp4 --duration 8 [--draft]
//             [--size 1080x1920] [--fps 30] [--config '{"inclination":12}'] [--config-file cfg.json]
//   stills  node scene.mjs stills --scene blackhole --out out/sim/s1-bh.mp4 --at 0,3,7
//             → PNG frames in <out>.stills/ to check quality before the full render
//   list    node scene.mjs list            → built-in scene modules
//
// A scene module lives in sim/scenes/<name>.js and follows the same contract as sim/engine.js:
//   - reads window.SCENE (config, including duration/width/height)
//   - renders the exact frame HyperFrames asks for via the `hf-seek` event (no rAF animation loop,
//     no Date.now, no unseeded RNG — the render seeks frames out of order)
//   - sets window.__hf.buildReady.scene to a promise that resolves when assets are ready
//   - config.assets = { name: path } is copied into the scene folder; the module loads SCENE.assets.name
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { done, ensureDir, fail, hyperframes, log, parseArgs } from './lib/common.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCENES = join(HERE, 'sim', 'scenes');
const THREE_VERSION = '0.181.2';

const args = parseArgs();
const cmd = args._[0];

try {
  if (cmd === 'list') list();
  else if (cmd === 'render' || cmd === 'stills') await shoot(cmd);
  else fail('usage: scene.mjs <render|stills|list> --scene <name> --out file.mp4 [--duration 8] [--fps 30] [--size 1080x1920] [--config JSON] [--at 0,3,7]');
} catch (err) {
  fail(err.message);
}

function list() {
  const names = existsSync(SCENES) ? readdirSync(SCENES).filter((f) => f.endsWith('.js')).map((f) => f.replace(/\.js$/, '')) : [];
  done({ scenes: names, dir: SCENES });
}

function prepare() {
  const name = String(args.scene || '');
  if (!name) fail('--scene is required (see: scene.mjs list)');
  if (!/^[a-z0-9-]+$/.test(name)) fail('--scene must be a plain name like "blackhole"');
  const module = join(SCENES, `${name}.js`);
  if (!existsSync(module)) fail(`no scene module ${name} (see: scene.mjs list)`);
  const outFile = resolve(String(args.out || `${name}.mp4`));
  if (!outFile.endsWith('.mp4')) fail('--out must end in .mp4');
  const [W, H] = String(args.size || '1080x1920').split('x').map(Number);
  if (!W || !H) fail('--size must look like 1080x1920');
  const fps = Number(args.fps ?? 30);
  const duration = Number(args.duration ?? 8);
  if (!(duration > 0)) fail('--duration must be positive');

  let config = {};
  if (args['config-file']) config = JSON.parse(readFileSync(resolve(String(args['config-file'])), 'utf8'));
  if (args.config) config = { ...config, ...JSON.parse(String(args.config)) };

  const dir = ensureDir(outFile.replace(/\.mp4$/, '') + '.scene');
  copyFileSync(module, join(dir, 'scene.js'));
  // Shared helpers, copied when the scene module imports them.
  for (const f of ['parts.js']) {
    const src = join(HERE, 'sim', f);
    if (existsSync(src)) copyFileSync(src, join(dir, f));
  }
  // config.assets = { name: path } → copied into <dir>/assets/, the module sees SCENE.assets.name = 'assets/<file>'
  if (config.assets) {
    const adir = ensureDir(join(dir, 'assets'));
    config.assets = Object.fromEntries(Object.entries(config.assets).map(([k, p]) => {
      const src = resolve(String(p));
      if (!existsSync(src)) fail(`asset ${k} not found: ${src}`);
      const base = src.split('/').pop();
      copyFileSync(src, join(adir, base));
      return [k, `assets/${base}`];
    }));
  }
  const cfg = { ...config, width: W, height: H, fps, duration };
  writeFileSync(join(dir, 'scene-config.js'), `window.SCENE = ${JSON.stringify(cfg)};\n`);
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>scene ${name}</title>
    <style>
      * { margin: 0; padding: 0; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #000; }
      #root { position: relative; width: 100%; height: 100%; }
      #scene { width: 100%; height: 100%; display: block; }
    </style>
    <script type="importmap">
      { "imports": {
          "three": "https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/build/three.module.js",
          "three/addons/": "https://cdn.jsdelivr.net/npm/three@${THREE_VERSION}/examples/jsm/" } }
    </script>
  </head>
  <body>
    <div id="root" data-composition-id="scene" data-no-timeline data-start="0" data-duration="${duration}" data-fps="${fps}" data-width="${W}" data-height="${H}">
      <canvas id="scene" width="${W}" height="${H}"></canvas>
    </div>
    <script src="scene-config.js"></script>
    <script type="module" src="scene.js"></script>
  </body>
</html>
`,
  );
  return { name, dir, outFile, W, H, fps, duration };
}

async function shoot(mode) {
  const ctx = prepare();
  ensureDir(dirname(ctx.outFile));
  if (mode === 'stills') {
    const outDir = ensureDir(ctx.outFile.replace(/\.mp4$/, '') + '.stills');
    const at = String(args.at || [0.05, ctx.duration / 2, ctx.duration - 0.05].map((v) => v.toFixed(2)).join(','));
    const r = hyperframes(['snapshot', ctx.dir, '--at', at, '--no-end', '--output', outDir, '--timeout', '120000', '--browser-gpu', '--describe', 'false'], { stdio: 'inherit' });
    if (r.code !== 0) fail('hyperframes snapshot failed', { composition: ctx.dir });
    done({ stills: outDir, composition: ctx.dir, at });
  }
  log(`rendering ${ctx.name} ${ctx.duration}s @ ${ctx.fps} fps → ${ctx.outFile}`);
  const r = hyperframes(['render', ctx.dir, '--output', ctx.outFile, '--quality', args.draft ? 'draft' : 'delivery', '--fps', String(ctx.fps), '--browser-gpu', '--player-ready-timeout', '180000', '--browser-timeout', '300'], { stdio: 'inherit' });
  if (r.code !== 0) fail('hyperframes render failed', { composition: ctx.dir });
  done({ clip: ctx.outFile, composition: ctx.dir, duration: ctx.duration, scene: ctx.name });
}

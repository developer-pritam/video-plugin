#!/usr/bin/env node
// Short silent loops: a 5-10 s 9:16 clip built from one idea, posted as-is (no voice; the song is
// added in the app). Sibling to orbit.mjs — same house look (dark field, Montserrat, gold accent,
// logo badge), but the motion comes from a scene module instead of an ephemeris.
//
//   render  node loop.mjs render --shot shot.json --out out/clip.mp4 [--draft]
//   stills  node loop.mjs stills --shot shot.json --out out/clip.mp4 --at 0,4,7.5
//   list    node loop.mjs list                      → built-in scene modules
//
// shot.json (paths are relative to the shot file):
//   { "scene": "planet-gap",                 // loop/scenes/<name>.js
//     "duration": 9, "fps": 30, "size": "1080x1920",
//     "title": "The other 7 planets fit\nbetween *Earth and the Moon*",   // *gold*, \n = line break
//     "subtitle": "when the Moon is at its farthest",
//     "punch": { "text": "It spins *3 times* for every *2 orbits*", "from": 6.8 },
//     "loop": 0.8,                           // last N s crossfade back into frame 0, so it replays clean
//     "badge": "logo.png", "font": "Montserrat.ttf",
//     "assets": { "early": "media/sunset-early.png" },   // copied in; the scene reads ctx.assets.early
//     "config": { ... } }                    // passed through to the scene module
import { copyFileSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { done, ensureDir, fail, hyperframes, log, parseArgs } from './lib/common.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCENES = join(HERE, 'loop', 'scenes');
const args = parseArgs();
const cmd = args._[0];

try {
  if (cmd === 'list') {
    const names = readdirSync(SCENES).filter((f) => f.endsWith('.js')).map((f) => f.replace(/\.js$/, ''));
    done({ scenes: names, dir: SCENES });
  } else if (cmd === 'render' || cmd === 'stills') await shoot(cmd);
  else fail('usage: loop.mjs <render|stills|list> --shot shot.json --out clip.mp4 [--at 0,4,7] [--draft]');
} catch (err) {
  fail(err.message);
}

function build() {
  const shotFile = resolve(String(args.shot || ''));
  if (!existsSync(shotFile)) fail('--shot <shot.json> is required');
  const shot = JSON.parse(readFileSync(shotFile, 'utf8'));
  const outFile = resolve(String(args.out || 'loop.mp4'));
  if (!outFile.endsWith('.mp4')) fail('--out must end in .mp4');

  const name = String(shot.scene || '');
  if (!/^[a-z0-9-]+$/.test(name)) fail('shot.scene must be a plain name like "planet-gap"');
  const module = join(SCENES, `${name}.js`);
  if (!existsSync(module)) fail(`no scene module ${name} (see: loop.mjs list)`);

  const [W, H] = String(shot.size || '1080x1920').split('x').map(Number);
  const fps = Number(shot.fps || 30);
  const duration = Number(shot.duration || 8);
  if (!(duration > 0) || !W || !H) fail('duration must be positive and size must look like 1080x1920');

  const dir = ensureDir(outFile.replace(/\.mp4$/, '') + '.loop');
  copyFileSync(join(HERE, 'loop', 'engine.js'), join(dir, 'engine.js'));
  copyFileSync(module, join(dir, 'scene.js'));

  const base = dirname(shotFile);
  const asset = (p, as) => {
    if (!p) return null;
    const src = resolve(base, p);
    if (!existsSync(src)) fail(`missing file ${src}`);
    const file = as + extname(src);
    copyFileSync(src, join(dir, file));
    return file;
  };
  const font = asset(shot.font, 'font');
  const badge = asset(shot.badge, 'badge');
  const assets = Object.fromEntries(Object.entries(shot.assets || {}).map(([k, p]) => [k, asset(p, `asset-${k}`)]));

  const cfg = { ...shot, width: W, height: H, fps, duration, badge, assets, font: font ? 'LoopFont' : null };
  writeFileSync(join(dir, 'loop-config.js'), `window.LOOP = ${JSON.stringify(cfg)};\n`);
  writeFileSync(
    join(dir, 'index.html'),
    `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=${W}, height=${H}" />
    <title>loop ${name}</title>
    <style>
      ${font ? `@font-face { font-family: 'LoopFont'; src: url('${font}'); font-weight: 100 900; }` : ''}
      * { margin: 0; padding: 0; }
      html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: #05070f; }
      #root { position: relative; width: 100%; height: 100%; }
      #loop { width: 100%; height: 100%; display: block; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="loop" data-no-timeline data-start="0" data-duration="${duration}" data-fps="${fps}" data-width="${W}" data-height="${H}">
      <canvas id="loop" width="${W}" height="${H}" data-layout-allow-overflow></canvas>
    </div>
    <script src="loop-config.js"></script>
    <script type="module" src="scene.js"></script>
  </body>
</html>
`,
  );
  return { dir, outFile, duration, fps, name };
}

async function shoot(mode) {
  const ctx = build();
  ensureDir(dirname(ctx.outFile));
  if (mode === 'stills') {
    const outDir = ensureDir(ctx.outFile.replace(/\.mp4$/, '') + '.stills');
    const at = String(args.at || [0.05, ctx.duration / 2, ctx.duration - 0.05].map((v) => v.toFixed(2)).join(','));
    const r = hyperframes(['snapshot', ctx.dir, '--at', at, '--no-end', '--output', outDir, '--timeout', '120000', '--browser-gpu', '--describe', 'false'], { stdio: 'inherit' });
    if (r.code !== 0) fail('hyperframes snapshot failed', { composition: ctx.dir });
    done({ stills: outDir, composition: ctx.dir, at });
  }
  log(`rendering ${ctx.name} ${ctx.duration}s @ ${ctx.fps} fps → ${ctx.outFile}`);
  const r = hyperframes(['render', ctx.dir, '--output', ctx.outFile, '--quality', args.draft ? 'draft' : 'delivery', '--fps', String(ctx.fps), '--video-bitrate', String(args.bitrate || '16M'), '--browser-gpu', '--player-ready-timeout', '180000', '--browser-timeout', '300'], { stdio: 'inherit' });
  if (r.code !== 0) fail('hyperframes render failed', { composition: ctx.dir });
  done({ clip: ctx.outFile, composition: ctx.dir, duration: ctx.duration, scene: ctx.name });
}

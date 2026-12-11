#!/usr/bin/env node
// Designed thumbnails for a finished reel: vertical Shorts thumbnails (default) or landscape ones for
// long-form uploads, 2–3 variants for A/B testing, plus an optional designed Instagram cover for reels
// whose opening frame is not already a title card.
//
//   node thumbnail.mjs --spec <run>/build/thumbnail.json --out-dir <run> [--review-dir <run>/build] [--name beagle-2]
//
// Writes into --out-dir:
//   <name>-thumb.jpg       variant a (others: <name>-thumb-<id>.jpg); without --name: yt-thumb-<id>.jpg.
//                          1080x1920 for Shorts (default), 1280x720 with "format": "landscape"
//   cover-designed.jpg     1080x1920, only when the spec has a `cover` block (upload as the custom cover)
//   thumb-review.jpg       every design at the sizes people actually see it — read this before shipping
//   thumb-notes.txt        the paired title and what each variant is testing (into --review-dir). It never
//                          writes youtube.txt: a title-only stub there looked finished and shipped empty.
//
// Rules for writing the spec live in references/thumbnails.md. Words wrapped in *asterisks* get the accent.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromeBinary, done, ensureDir, fail, loadEnv, log, parseArgs, probe, run } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const HERE = dirname(fileURLToPath(import.meta.url));
const FONTS = join(HERE, '..', 'assets', 'fonts');

// short: a Shorts shelf tile is ~180px wide, so text goes big in the top half with the subject below it.
//   The bottom quarter carries YouTube's own title and view count on shelf tiles — nothing to read there.
// landscape: text left, subject right; the bottom-right corner carries the duration stamp.
const FORMATS = {
  short: { w: 1080, h: 1920, box: { left: 70, top: 260, w: 940, h: 800 }, place: [0.5, 0.66], fitMax: 260,
           minPx: 150, review: [[180, 320], [120, 213]] },
  landscape: { w: 1280, h: 720, box: { left: 58, top: 70, w: 700, h: 560 }, place: [0.74, 0.5], fitMax: 190,
               minPx: 120, review: [[360, 202], [168, 94]] },
};
const IG = { w: 1080, h: 1920 };
const YT_MAX_WORDS = 5;
const MAX_ZOOM = 2.0;           // past this a typical stock photo goes soft at 1280 wide
const warnings = [];

try {
  if (!args.spec) fail('usage: thumbnail.mjs --spec thumbnail.json --out-dir out');
  const specPath = resolve(String(args.spec));
  if (!existsSync(specPath)) fail(`spec not found: ${specPath}`);
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  const base = dirname(specPath);
  const outDir = resolve(String(args['out-dir'] || join(base, 'out')));
  ensureDir(outDir);

  const bin = chromeBinary();
  if (!bin) fail('no headless Chrome found; run `npx -y hyperframes doctor` once (it installs one) or set REEL_CHROME');
  if (run('ffmpeg', ['-version']).code !== 0) fail('ffmpeg is required');

  const palette = { ink: spec.ink || '#0d1117', paper: spec.paper || '#f4f1ea', accent: spec.accent || '#ff9f1c' };
  const fontCss = fontFaces();
  const made = [];

  // ── YouTube variants ────────────────────────────────────────────────────────
  const formatName = String(spec.youtube?.format || 'short');
  const F = FORMATS[formatName];
  if (!F) fail(`unknown youtube.format "${formatName}" — use "short" (Shorts, the default) or "landscape"`);
  const variants = spec.youtube?.variants || [];
  if (!variants.length) fail('spec.youtube.variants is empty — write 2–3 variants (see references/thumbnails.md)');
  if (variants.length > 3) warnings.push('YouTube Test & Compare takes at most 3 thumbnails; only the first 3 are useful');
  for (const v of variants.slice(0, 3)) {
    const id = String(v.id || String.fromCharCode(97 + made.length));
    const hero = heroPath(base, v.hero || spec.hero);
    const words = (v.lines || []).map(lineText).join(' ').replace(/\*/g, '').split(/\s+/).filter(Boolean).length;
    if (words > YT_MAX_WORDS) warnings.push(`yt ${id}: ${words} words — a thumbnail carries ${YT_MAX_WORDS} at most; the title does the rest`);
    const place = v.place || F.place;
    const L = heroLayout(hero, F.w, F.h, v.focus, place, v.zoom);
    if (L.miss > 0.01 * F.w) warnings.push(`yt ${id}: could not place the subject at ${JSON.stringify(place)} without leaving the frame uncovered; it landed at [${L.at.map((n) => n.toFixed(2))}]`);
    if (L.upscale > 1.5) warnings.push(`yt ${id}: ${hero.rel} is upscaled ${L.upscale.toFixed(2)}x and will look soft — pick a larger photo or a smaller zoom`);
    const symbols = symbolsIn((v.lines || []).map(lineText).join(' ') + ' ' + (v.kicker || ''));
    if (symbols) warnings.push(`yt ${id}: uses "${symbols}" — thumbnails are words only. Symbols read badly at feed size, and fonts can draw them wrong (Anton's ≠ is drawn as =, which inverted a thumbnail once). Spell it out.`);
    if (formatName === 'landscape' && L.at[0] > 0.82 && L.at[1] > 0.78) warnings.push(`yt ${id}: the subject sits under YouTube's duration stamp (bottom right)`);
    if (formatName === 'short' && L.at[1] < 0.55) warnings.push(`yt ${id}: the subject sits at y=${L.at[1].toFixed(2)}, behind the text — place it lower (y ≈ 0.66)`);
    if (formatName === 'short' && v.ring && L.at[1] + v.ring * Math.min(F.w, F.h) / F.h > 0.8) warnings.push(`yt ${id}: the ring dips into the bottom band where YouTube draws the title on shelf tiles — raise the subject or shrink the ring`);
    log(`yt ${id}: rendering (${v.angle || 'no angle'})…`);
    const html = ytHtml(v, hero, L, palette, fontCss, F);
    const out = join(outDir, thumbName(id));
    const shot = shoot(bin, html, F, out, outDir);
    if (shot.missing) warnings.push(`yt ${id}: the font has no glyph for "${shot.missing}" — it rendered in a fallback and may read wrong (≠ once came out as =). Spell it out.`);
    if (shot.px && shot.px < F.minPx) warnings.push(`yt ${id}: text fitted to ${shot.px}px — under ${F.minPx}px it will not read at shelf size; cut words or scale one line up`);
    made.push({ kind: 'youtube', id, angle: v.angle || '', file: out, titlePx: shot.px });
  }

  // ── Designed IG cover (only for reels without a title-card opening) ────────
  if (spec.cover) {
    const hero = heroPath(base, spec.cover.hero || spec.hero);
    const out = join(outDir, 'cover-designed.jpg');
    const coverSymbols = symbolsIn([...(spec.cover.lines || []).map(lineText), spec.cover.sub || '', spec.cover.kicker || ''].join(' '));
    if (coverSymbols) warnings.push(`cover: uses "${coverSymbols}" — spell it out; symbols misrender and misread at grid size.`);
    const L = heroLayout(hero, IG.w, IG.h, spec.cover.focus, spec.cover.place, spec.cover.zoom);
    log('instagram cover: rendering…');
    const shot = shoot(bin, coverHtml(spec.cover, hero, L, palette, fontCss), IG, out, outDir);
    if (shot.missing) warnings.push(`cover: the font has no glyph for "${shot.missing}" — spell it out.`);
    ff(['-i', out, '-vf', 'crop=1080:1440:0:240', '-q:v', '2', join(outDir, 'cover-designed-grid.jpg')]);
    made.push({ kind: 'instagram-cover', file: out, titlePx: shot.px });
  }

  // ── What the viewer actually sees ──────────────────────────────────────────
  const review = join(resolve(String(args['review-dir'] || outDir)), 'thumb-review.jpg');
  reviewSheet(made, review, F);

  // ── Paired title + test notes ──────────────────────────────────────────────
  const yt = spec.youtube || {};
  const lines = [
    `Title: ${yt.title || '(write one — it must not repeat the thumbnail text)'}`,
    '',
    formatName === 'short'
      ? `Shorts thumbnails, 1080x1920 (${made.filter((m) => m.kind === 'youtube').length} variants). If Studio lets you set a custom Shorts thumbnail, upload your pick; if it only lets you choose a frame, choose frame 0 — the reel's title card.`
      : 'Thumbnails, 1280x720 (upload all to YouTube Studio → Test & Compare; it picks the winner by watch time, not clicks):',
    ...made.filter((m) => m.kind === 'youtube').map((m) => `  ${m.id}: ${thumbName(m.id)} — ${m.angle || 'no angle noted'}`),
  ];
  if (yt.description) lines.push('', 'Description:', yt.description);
  const notes = join(dirname(review), 'thumb-notes.txt');
  writeFileSync(notes, lines.join('\n') + '\n');
  const todo = existsSync(join(outDir, 'youtube.txt')) ? null : 'write youtube.txt in full (title, description, sources, credits, tags, pinned comment); copy the thumbnail lines from thumb-notes.txt';

  done({ ok: true, format: formatName, files: made.map((m) => m.file), review, notes, todo, fitted: made.map(({ kind, id, titlePx }) => ({ kind, id, titlePx })), warnings });
} catch (e) {
  fail(e.message || String(e));
}

// ── rendering ────────────────────────────────────────────────────────────────

function shoot(bin, html, size, outJpg, outDir) {
  const page = join(outDir, `.thumb-${Date.now()}-${Math.round(Math.random() * 1e6)}.html`);
  const png = page.replace(/\.html$/, '.png');
  writeFileSync(page, html);
  const r = run(bin, [
    '--headless', '--disable-gpu', '--hide-scrollbars', '--no-sandbox', '--allow-file-access-from-files',
    `--window-size=${size.w},${size.h}`, '--force-device-scale-factor=1', '--virtual-time-budget=5000',
    '--dump-dom', `--screenshot=${png}`, pathToFileURL(page).href,
  ], { timeout: 60000 });
  if (!existsSync(png)) { rmSync(page, { force: true }); throw new Error(`render failed: ${(r.stderr || '').slice(-300)}`); }
  ff(['-i', png, '-q:v', '2', outJpg]);
  rmSync(png, { force: true }); rmSync(page, { force: true });
  const dom = r.stdout || '';
  const fit = dom.match(/data-fit="(\d+)"/);                  // the size the text settled on
  const miss = dom.match(/data-missing="([^"]*)"/);
  return { px: fit ? Number(fit[1]) : null, missing: miss ? [...new Set(decodeURIComponent(miss[1]))].join('') : '' };
}

function reviewSheet(made, out, F) {
  const yts = made.filter((m) => m.kind === 'youtube');
  const cover = made.find((m) => m.kind === 'instagram-cover');
  const [[bw, bh], [sw, sh]] = F.review;
  const inputs = [], parts = [];
  if (F.h > F.w) {
    // Shorts: every variant side by side at shelf size (top row) and at the small tile size (bottom row).
    const col = bw + 16;
    const top = [], bottom = [];
    yts.forEach((m, i) => {
      inputs.push('-i', m.file);
      parts.push(`[${i}:v]split[a${i}][b${i}];[a${i}]scale=${bw}:${bh},pad=${col}:${bh + 16}:8:8:color=0x0d1117[t${i}];[b${i}]scale=${sw}:${sh},pad=${col}:${sh + 16}:8:8:color=0x0d1117[u${i}]`);
      top.push(`[t${i}]`); bottom.push(`[u${i}]`);
    });
    if (cover) {
      const i = yts.length;
      inputs.push('-i', cover.file);
      parts.push(`[${i}:v]split[a${i}][b${i}];[a${i}]crop=1080:1440:0:240,scale=${bw}:${Math.round(bw * 4 / 3)},pad=${col}:${bh + 16}:8:8:color=0x0d1117[t${i}];[b${i}]scale=${sw}:${sh},pad=${col}:${sh + 16}:8:8:color=0x0d1117[u${i}]`);
      top.push(`[t${i}]`); bottom.push(`[u${i}]`);
    }
    const n = top.length;
    const row = (tiles, name) => (n === 1 ? `${tiles[0]}copy[${name}]` : `${tiles.join('')}hstack=inputs=${n}[${name}]`);
    ff([...inputs, '-filter_complex', `${parts.join(';')};${row(top, 'r1')};${row(bottom, 'r2')};[r1][r2]vstack[out]`, '-map', '[out]', '-q:v', '2', out]);
    return;
  }
  // Landscape: one row per variant — home feed size with the sidebar size beside it.
  let n = 0;
  for (const m of yts) {
    inputs.push('-i', m.file);
    parts.push(`[${n}:v]scale=${bw}:${bh},pad=548:${bh + 28}:10:14:color=0x0d1117[h${n}];[${n}:v]scale=${sw}:${sh}[s${n}];[h${n}][s${n}]overlay=${bw + 12}:14[t${n}]`);
    n++;
  }
  if (cover) {
    inputs.push('-i', cover.file);
    parts.push(`[${n}:v]crop=1080:1440:0:240,scale=180:240,pad=548:268:10:14:color=0x0d1117[t${n}]`);
    n++;
  }
  if (!n) return;
  const stack = n === 1 ? `[t0]copy[out]` : `${Array.from({ length: n }, (_, i) => `[t${i}]`).join('')}vstack=inputs=${n}[out]`;
  ff([...inputs, '-filter_complex', `${parts.join(';')};${stack}`, '-map', '[out]', '-q:v', '2', out]);
}

function ff(a) {
  const r = run('ffmpeg', ['-y', '-v', 'error', ...a]);
  if (r.code !== 0) throw new Error(`ffmpeg: ${(r.stderr || '').slice(-300)}`);
}

// ── inputs ───────────────────────────────────────────────────────────────────

function heroPath(base, rel) {
  if (!rel) throw new Error('every design needs a hero image (a real photo from the reel)');
  const p = resolve(base, rel);
  if (!existsSync(p)) throw new Error(`hero not found: ${rel}`);
  const info = probe(p);
  if (!info?.width) throw new Error(`cannot read image size: ${rel}`);
  return { url: pathToFileURL(p).href, w: info.width, h: info.height, rel };
}

// Put the subject (`focus`, fractions of the photo) at `place` (fractions of the frame) while the
// photo still covers the frame edge to edge. Zooms in only as far as that needs, and reports where
// the subject actually landed so a ring can circle the real thing.
function heroLayout(hero, W, H, focus = [0.5, 0.5], place = [0.5, 0.5], zoom = 1) {
  const s0 = Math.max(W / hero.w, H / hero.h);
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  let best = null;
  for (let z = Math.max(1, zoom); z <= MAX_ZOOM + 1e-9; z += 0.05) {
    const rw = hero.w * s0 * z, rh = hero.h * s0 * z;
    const ox = place[0] * W - focus[0] * rw, oy = place[1] * H - focus[1] * rh;
    const left = clamp(ox, W - rw, 0), top = clamp(oy, H - rh, 0);
    best = { left, top, width: rw, height: rh, zoom: z, miss: Math.hypot(left - ox, top - oy) };
    if (best.miss <= 0.01 * W) break;
  }
  best.at = [(best.left + focus[0] * best.width) / W, (best.top + focus[1] * best.height) / H];
  best.upscale = best.width / hero.w;
  return best;
}

function heroTag(hero, L, filter) {
  const px = (n) => `${n.toFixed(1)}px`;
  return `<img class="hero" src="${hero.url}" style="left:${px(L.left)};top:${px(L.top)};width:${px(L.width)};height:${px(L.height)};filter:${filter}">`;
}

function fontFaces() {
  const face = (family, file, weight) => {
    const p = join(FONTS, file);
    if (!existsSync(p)) throw new Error(`missing bundled font ${file} in assets/fonts`);
    const b64 = readFileSync(p).toString('base64');
    return `@font-face{font-family:"${family}";src:url(data:font/ttf;base64,${b64}) format("truetype");font-weight:${weight};}`;
  };
  return [face('Anton', 'Anton.ttf', '400'), face('Space Grotesk', 'SpaceGrotesk.ttf', '300 700'), face('JetBrains Mono', 'JetBrainsMono.ttf', '100 800')].join('\n');
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// *word* → accent span
function accent(line, cls) {
  return esc(line).replace(/\*([^*]+)\*/g, `<span class="${cls}">$1</span>`);
}

// Anything that is not a letter, digit, or ordinary punctuation. *…* is the accent marker, not text.
function symbolsIn(text) {
  const hits = String(text).replace(/\*/g, '').match(/[^\p{L}\p{N}\s.,!?'’"“”\-–—%$₹€£#:&+()\/]/gu) || [];
  return [...new Set(hits)].join('');
}

// A line is "text" or { text, scale } — scale sizes that line relative to the others (a number, say).
function lineDivs(lines, cls) {
  return (lines || []).map((l) => {
    const text = typeof l === 'string' ? l : l.text;
    const scale = typeof l === 'string' ? 1 : Number(l.scale || 1);
    return `<div class="ln"${scale !== 1 ? ` style="font-size:${scale}em"` : ''}>${accent(text, cls)}</div>`;
  }).join('');
}
function lineText(l) { return typeof l === "string" ? l : l.text; }

// Shrinks the text block until it fits its box, then writes the size into the DOM for the caller.
function fitJs(id, max, min, maxW, maxH) {
  return `
<script>
  // A glyph the display font lacks silently falls back to another font — "≠" rendered as "=" once and
  // flipped a thumbnail's meaning. Compare each character against two fallbacks: if the display font
  // changes neither width, it has no glyph for that character.
  function missing(el) {
    var fam = getComputedStyle(el).fontFamily.split(',')[0].trim(), c = document.createElement('canvas').getContext('2d');
    var seen = {}, out = '';
    (el.textContent || '').split('').forEach(function (ch) {
      if (/\s/.test(ch) || seen[ch]) return; seen[ch] = 1;
      var same = ['monospace', 'serif'].every(function (fb) {
        c.font = '100px ' + fb; var a = c.measureText(ch).width;
        c.font = '100px ' + fam + ',' + fb; return Math.abs(c.measureText(ch).width - a) < 0.01;
      });
      if (same) out += ch;
    });
    return out;
  }
  document.fonts.ready.then(function () {
    var el = document.getElementById(${JSON.stringify(id)}), s = ${max};
    el.style.fontSize = s + 'px';
    while (s > ${min} && (el.scrollWidth > ${maxW} || el.scrollHeight > ${maxH})) { s -= 2; el.style.fontSize = s + 'px'; }
    document.body.setAttribute('data-fit', s);
    var m = '';
    document.querySelectorAll('.txt, .sub, .kick').forEach(function (e) { m += missing(e); });
    document.body.setAttribute('data-missing', encodeURIComponent(m));
  });
</script>`;
}

// ── templates ────────────────────────────────────────────────────────────────

function ytHtml(v, hero, L, c, fontCss, F) {
  const tall = F.h > F.w;
  const dim = v.dim ?? (tall ? 0.7 : 0.62);
  const lines = lineDivs(v.lines, 'hl');
  const R = Math.min(F.w, F.h);   // ring radius is a fraction of the short side, so one value works in both formats
  const ring = v.ring
    ? `<svg class="ring" viewBox="0 0 ${F.w} ${F.h}"><circle cx="${(L.at[0] * F.w).toFixed(1)}" cy="${(L.at[1] * F.h).toFixed(1)}" r="${(v.ring * R).toFixed(1)}" fill="none" stroke="${c.accent}" stroke-width="${tall ? 20 : 16}"/></svg>`
    : '';
  // Dark behind the text, clear over the subject: top-down on a Short, left-to-right on landscape.
  const shade = tall
    ? `linear-gradient(180deg,${c.ink}f2 0%,${c.ink}e0 30%,${c.ink}99 46%,${c.ink}00 62%)`
    : `linear-gradient(90deg,${c.ink} 0%,${c.ink}e6 30%,${c.ink}80 52%,${c.ink}00 70%)`;
  const B = F.box;
  const kicker = v.kicker ? `<div class="kick">${esc(v.kicker)}</div>` : '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontCss}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${F.w}px;height:${F.h}px;overflow:hidden;background:${c.ink}}
.hero{position:absolute;max-width:none}
.shade{position:absolute;inset:0;background:${shade}}
.ring{position:absolute;inset:0;width:100%;height:100%;filter:drop-shadow(0 6px 18px rgba(0,0,0,.6))}
.txt{position:absolute;left:${B.left}px;top:${B.top}px;width:${B.w}px;height:${B.h}px;display:flex;flex-direction:column;justify-content:center;
  font-family:"Anton";text-transform:uppercase;line-height:.98;letter-spacing:.005em;color:${c.paper};
  text-shadow:0 5px 0 rgba(0,0,0,.55),0 12px 40px rgba(0,0,0,.7)}
.ln{white-space:nowrap;width:max-content}
.hl{background:${c.accent};color:${c.ink};padding:0 .12em;margin-left:-.04em;text-shadow:none;display:inline-block;transform:rotate(-1.5deg)}
.kick{position:absolute;left:${B.left + 4}px;top:${tall ? 170 : 44}px;font:700 ${tall ? 38 : 26}px "JetBrains Mono";letter-spacing:.06em;color:${c.accent};text-transform:uppercase}
</style></head><body>
${heroTag(hero, L, `brightness(${dim}) contrast(1.08) saturate(1.05)`)}<div class="shade"></div>${ring}${kicker}
<div class="txt" id="t">${lines}</div>
${fitJs('t', F.fitMax, 80, B.w, B.h)}
</body></html>`;
}

function coverHtml(cv, hero, L, c, fontCss) {
  const dim = cv.dim ?? 0.55;
  const lines = lineDivs(cv.lines, 'ac');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${fontCss}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${IG.w}px;height:${IG.h}px;overflow:hidden;background:${c.ink}}
.hero{position:absolute;max-width:none}
.shade{position:absolute;inset:0;background:linear-gradient(180deg,${c.ink}00 18%,${c.ink}b3 40%,${c.ink}b3 66%,${c.ink}00 86%)}
.kick{position:absolute;left:90px;top:560px;font:700 34px "JetBrains Mono";letter-spacing:.06em;text-transform:uppercase;
  background:${c.accent};color:${c.ink};padding:10px 20px 12px;border-radius:10px}
.txt{position:absolute;left:90px;top:660px;width:840px;height:420px;display:flex;flex-direction:column;justify-content:flex-start;
  font-family:"Space Grotesk";font-weight:700;line-height:1.02;letter-spacing:-.03em;color:${c.paper};text-shadow:0 6px 32px rgba(0,0,0,.7)}
.ln{white-space:nowrap;width:max-content}
.ac{color:${c.accent}}
.sub{position:absolute;left:90px;right:150px;top:1120px;font:500 52px "Space Grotesk";line-height:1.15;color:${c.paper};opacity:.9;
  text-shadow:0 4px 20px rgba(0,0,0,.7)}
</style></head><body>
${heroTag(hero, L, `brightness(${dim})`)}<div class="shade"></div>
${cv.kicker ? `<div class="kick">${esc(cv.kicker)}</div>` : ''}
<div class="txt" id="t">${lines}</div>
${cv.sub ? `<div class="sub">${accent(cv.sub, 'ac')}</div>` : ''}
${fitJs('t', 150, 70, 840, 420)}
</body></html>`;
}

function thumbName(id) {
  return args.name ? `${args.name}-thumb${id === 'a' ? '' : `-${id}`}.jpg` : `yt-thumb-${id}.jpg`;
}

#!/usr/bin/env node
// Instagram carousel slides from a spec: one JPEG per slide, in the brand kit's colours and fonts, plus a review
// sheet at phone size. The still-image sibling of the reel: same research and sourcing, no voice, no video.
//
//   node carousel.mjs --spec <run>/build/carousel.json --out-dir <run> --name yc-pricing [--brand tech] [--review-dir <run>/build]
//
// Writes into --out-dir:
//   <name>-01.jpg … <name>-NN.jpg   1080x1350 (4:5, the default) — post them in this order. Older <name>-NN.jpg
//                                   files from a previous run of the same name are removed first.
//   carousel-review.jpg             every slide side by side at feed size (into --review-dir) — read it before shipping
//
// Spec (rules for writing it: references/carousel.md). *word* gets the accent; "\n" breaks a line.
//   { "size": "4:5" | "3:4" | "1:1", "theme": "dark" | "light", "handle": "@name", "accent": "#hex",
//     "slides": [
//       { "kind": "cover",   "kicker": "", "lines": ["…"], "sub": "", "image": "media/x.jpg", "focus": [0.5, 0.4], "dim": 0.5 },
//       { "kind": "point",   "n": "01", "title": "", "body": "" | ["…"], "bullets": ["…"], "image": "…", "credit": "" },
//       { "kind": "capture", "url": "site.com/page", "image": "media/shot.png", "title": "", "body": "", "credit": "" },
//       { "kind": "code",    "file": "deploy.sh", "code": "…", "hl": [2], "title": "", "body": "" },
//       { "kind": "stat",    "number": "4.8%", "label": "", "body": "" },
//       { "kind": "quote",   "text": "", "by": "" },
//       { "kind": "end",     "lines": ["…"], "sub": "" },
//       { "kind": "html",    "file": "slides/custom.html" }          // your own page, shot as is at slide size
//     ] }
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromeBinary, done, ensureDir, fail, loadEnv, log, parseArgs, probe, run } from './lib/common.mjs';
import { loadBrand } from './lib/brand.mjs';

loadEnv();
const args = parseArgs();
const HERE = dirname(fileURLToPath(import.meta.url));
const FONTS = join(HERE, '..', 'assets', 'fonts');
const BUNDLED = { Anton: 'Anton.ttf', 'Space Grotesk': 'SpaceGrotesk.ttf', 'JetBrains Mono': 'JetBrainsMono.ttf' };

const SIZES = { '4:5': [1080, 1350], '3:4': [1080, 1440], '1:1': [1080, 1080] };
const API_MAX = 10;             // Instagram's publishing API takes 10 items; the app takes 20
const APP_MAX = 20;
const MAX_WORDS = 45;           // per slide, past this nobody reads it at feed size
const MIN_BODY_PX = 36;         // 1080 wide is shown ~390pt wide: 36px lands near 13pt
const MIN_IMAGE_PX = 300;
const KINDS = ['cover', 'point', 'capture', 'code', 'stat', 'quote', 'end', 'html'];
const warnings = [];

try {
  if (!args.spec) fail('usage: carousel.mjs --spec carousel.json --out-dir out --name <name> [--brand slug]');
  const specPath = resolve(String(args.spec));
  if (!existsSync(specPath)) fail(`spec not found: ${specPath}`);
  const spec = JSON.parse(readFileSync(specPath, 'utf8'));
  const base = dirname(specPath);
  const outDir = resolve(String(args['out-dir'] || join(base, 'out')));
  const reviewDir = resolve(String(args['review-dir'] || outDir));
  ensureDir(outDir);
  ensureDir(reviewDir);

  const bin = chromeBinary();
  if (!bin) fail('no headless Chrome found; run `npx -y hyperframes doctor` once (it installs one) or set REEL_CHROME');
  if (run('ffmpeg', ['-version']).code !== 0) fail('ffmpeg is required');

  const size = SIZES[String(spec.size || '4:5')];
  if (!size) fail(`unknown size "${spec.size}" — use ${Object.keys(SIZES).join(', ')}`);
  const [W, H] = size;
  if (spec.size === '3:4') warnings.push('3:4 (1080x1440) posts from the app only; the publishing API documents 4:5 as its tallest ratio');

  const slides = spec.slides || [];
  if (slides.length < 2) fail('a carousel needs at least 2 slides');
  if (slides.length > APP_MAX) fail(`${slides.length} slides — Instagram takes ${APP_MAX} at most`);
  if (slides.length > API_MAX) warnings.push(`${slides.length} slides — the publishing API takes ${API_MAX}; more than that posts from the app only`);
  if (slides[0].kind !== 'cover' && slides[0].kind !== 'html') warnings.push('slide 1 is not a cover — it is the only slide most people see, so it has to carry the promise');

  const brand = loadBrand(args);
  const look = lookFor(brand, spec);
  const name = args.name ? String(args.name) : 'slide';
  const stale = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-\\d\\d\\.jpg$`);
  for (const f of readdirSync(outDir)) if (stale.test(f)) rmSync(join(outDir, f));

  const made = [];
  slides.forEach((s, i) => {
    const no = String(i + 1).padStart(2, '0');
    const tag = `slide ${i + 1}`;
    if (!KINDS.includes(s.kind)) throw new Error(`${tag}: unknown kind "${s.kind}" — use ${KINDS.join(', ')}`);
    const out = join(outDir, `${name}-${no}.jpg`);
    log(`${tag}/${slides.length}: ${s.kind}…`);
    if (s.kind === 'html') {
      const page = resolve(base, String(s.file || ''));
      if (!existsSync(page)) throw new Error(`${tag}: html file not found: ${s.file}`);
      shoot(bin, pathToFileURL(page).href, W, H, out);
      made.push({ slide: i + 1, kind: s.kind, file: out });
      return;
    }
    const words = wordsIn(s);
    if (words > MAX_WORDS) warnings.push(`${tag}: ${words} words — over ${MAX_WORDS} nobody reads it; split it into two slides`);
    const image = s.image ? imagePath(base, s.image, tag, W) : null;
    const page = join(outDir, `.carousel-${process.pid}-${no}.html`);
    writeFileSync(page, slideHtml(s, { i, n: slides.length, W, H, look, image }));
    let shot;
    try {
      shot = shoot(bin, pathToFileURL(page).href, W, H, out);
    } finally {
      rmSync(page, { force: true });
    }
    if (shot.missing) warnings.push(`${tag}: the font has no glyph for "${shot.missing}" — it rendered in a fallback; spell it out`);
    if (shot.overflow) warnings.push(`${tag}: the text does not fit even at the smallest size — cut words or split the slide`);
    else if (shot.bodyPx && shot.bodyPx < MIN_BODY_PX) warnings.push(`${tag}: text shrank to ${shot.bodyPx}px (under ${MIN_BODY_PX}px is hard to read on a phone) — cut words or split the slide`);
    if (shot.imagePx !== null && shot.imagePx < MIN_IMAGE_PX) warnings.push(`${tag}: the image is only ${shot.imagePx}px tall — the text is crowding it out`);
    made.push({ slide: i + 1, kind: s.kind, file: out, words, scale: shot.k, bodyPx: shot.bodyPx });
  });

  const review = join(reviewDir, 'carousel-review.jpg');
  reviewSheet(made.map((m) => m.file), review, W, H);
  done({ ok: true, size: `${W}x${H}`, brand: brand?.slug ?? null, slides: made.length, files: made.map((m) => m.file), review, fitted: made.map(({ slide, kind, words, scale, bodyPx }) => ({ slide, kind, words, scale, bodyPx })), warnings });
} catch (e) {
  fail(e.message || String(e));
}

// ── the look: brand kit first, spec overrides, bundled defaults last ─────────────────────────────

function lookFor(brand, spec) {
  const t = brand?.tokens ?? {};
  const c = t.colors ?? {};
  const light = spec.theme === 'light';
  const fam = (f) => (typeof f === 'string' ? { family: f } : f || null);
  const head = fam(t.fonts?.headline) ?? { family: 'Space Grotesk', weight: 700 };
  const body = fam(t.fonts?.sub) ?? (head.family === 'Anton' ? { family: 'Space Grotesk' } : head);
  const mono = fam(t.fonts?.mono) ?? { family: 'JetBrains Mono' };
  const faces = new Map();
  for (const f of [head, body, mono]) {
    const file = (f.file && brand?.asset(f.file)) || (BUNDLED[f.family] && join(FONTS, BUNDLED[f.family]));
    if (file && existsSync(file)) faces.set(f.family, file);
    else warnings.push(`font "${f.family}" has no file in the kit or the bundled fonts — the slides will fall back to a system font`);
  }
  const fontCss = [...faces].map(([family, file]) => `@font-face{font-family:"${family}";src:url(data:font/ttf;base64,${readFileSync(file).toString('base64')}) format("truetype");font-weight:100 900;}`).join('\n');

  const ink = spec.ink || c.ink || '#0d1117';
  const paper = spec.paper || c.paper || '#f4f1ea';
  const accent = spec.accent || (light ? c.deep || c.accent : c.accent) || '#ff9f1c';
  const g = t.ground ?? {};
  let ground = light ? paper : g.base ? `${g.base}, ${ink}` : ink;
  let groundSize = 'auto';
  const kind = spec.ground ?? (light ? 'plain' : g.kind ?? 'plain');
  if (kind === 'dot-grid' || kind === 'dots') {
    const step = g.step ?? 44, r = g.r ?? 2.6;
    const dot = light ? 'rgba(0,0,0,0.10)' : g.dot ?? 'rgba(255,255,255,0.10)';
    ground = `radial-gradient(circle, ${dot} ${r}px, transparent ${r + 0.6}px), ${ground}`;
    groundSize = `${step}px ${step}px, auto`;
  } else if (kind === 'star-dots' || kind === 'stars') {
    ground = `url("${stars()}"), ${ground}`;
  }
  const logoRel = typeof t.logo === 'string' ? t.logo : t.logo && (t.logo['240'] || t.logo['512'] || t.logo.dark || Object.values(t.logo).find((v) => typeof v === 'string' && /\.(png|jpe?g|svg|webp)$/i.test(v)));
  const logo = (spec.logo && existsSync(resolve(dirname(resolve(String(args.spec))), spec.logo)) && resolve(dirname(resolve(String(args.spec))), spec.logo)) || (logoRel && brand?.asset(logoRel)) || null;
  const handle = spec.handle ?? t.endCard?.handles?.instagram ?? t.endCard?.handle ?? t.handles?.instagram ?? t.handle ?? '';
  return {
    light, ink, paper, accent, ground, groundSize, fontCss, logo: logo ? pathToFileURL(logo).href : null, handle,
    text: light ? ink : c.text || '#ffffff',
    head, body, mono, caps: head.family === 'Anton',
    win: { bar: t.capture?.bar?.bg ?? '#1c222b', pill: t.capture?.bar?.pill ?? '#2a313b', page: t.capture?.page ?? '#0d1117', text: t.capture?.text ?? '#e6e9ee', border: t.capture?.border ?? '2px solid rgba(255,255,255,0.14)' },
  };
}

// The same faint star field every run: a fixed seed, so re-rendering one slide does not move the sky.
function stars() {
  let s = 20261204;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  let dots = '';
  for (let i = 0; i < 150; i++) dots += `<circle cx="${(rnd() * 1080).toFixed(0)}" cy="${(rnd() * 1440).toFixed(0)}" r="${(0.8 + rnd() * 1.8).toFixed(1)}" fill="white" opacity="${(0.12 + rnd() * 0.4).toFixed(2)}"/>`;
  return `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1440">${dots}</svg>`).toString('base64')}`;
}

// ── inputs ───────────────────────────────────────────────────────────────────────────────────────

function imagePath(base, rel, tag, W) {
  const p = resolve(base, rel);
  if (!existsSync(p)) throw new Error(`${tag}: image not found: ${rel}`);
  const info = probe(p);
  if (info?.width && info.width < W * 0.6) warnings.push(`${tag}: ${rel} is ${info.width}px wide and will look soft — pick a larger image`);
  return pathToFileURL(p).href;
}

function wordsIn(s) {
  if (s.kind === 'code') return [s.title, s.body].flat().filter(Boolean).join(' ').split(/\s+/).filter(Boolean).length;
  return [s.kicker, s.lines, s.sub, s.title, s.body, s.bullets, s.number, s.label, s.text, s.by].flat().filter(Boolean).join(' ').replace(/\*/g, '').split(/\s+/).filter(Boolean).length;
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
// *word* → accent, newline → line break
function rich(s) {
  return esc(s).replace(/\*([^*\n]+)\*/g, '<span class="ac">$1</span>').replace(/\n/g, '<br>');
}
function paras(b, cls) {
  return b ? [b].flat().map((p) => `<p class="${cls}">${rich(p)}</p>`).join('') : '';
}

// ── templates ────────────────────────────────────────────────────────────────────────────────────

function slideHtml(s, { i, n, W, H, look: L, image }) {
  const last = i === n - 1;
  const focus = s.focus ? `${(s.focus[0] * 100).toFixed(1)}% ${(s.focus[1] * 100).toFixed(1)}%` : null;
  const credit = s.credit ? `<div class="credit">${esc(s.credit)}</div>` : '';
  let bleed = '', inner = '', cls = s.kind, kMax = 1.5;

  if (s.kind === 'cover') {
    if (image) {
      const dim = s.dim ?? 0.62;
      bleed = `<img class="bleed" src="${image}" style="object-position:${focus || '50% 40%'};filter:brightness(${dim}) contrast(1.06)"><div class="shade"></div>`;
      cls += ' onimage';
    }
    inner = `${s.kicker ? `<div class="kick">${rich(s.kicker)}</div>` : ''}<h1>${(s.lines || []).map((l) => `<span class="ln">${rich(l)}</span>`).join('')}</h1>${s.sub ? `<p class="sub">${rich(s.sub)}</p>` : ''}`;
  } else if (s.kind === 'point' || s.kind === 'capture' || s.kind === 'code') {
    const head = `${s.n !== undefined && s.n !== '' ? `<div class="num">${esc(s.n)}</div>` : ''}${s.title ? `<h2>${rich(s.title)}</h2>` : ''}`;
    const text = `${paras(s.body, 'body')}${s.bullets ? `<ul>${s.bullets.map((b) => `<li>${rich(b)}</li>`).join('')}</ul>` : ''}`;
    let media = '';
    if (s.kind === 'capture') {
      if (!image) throw new Error(`slide ${i + 1}: a capture slide needs an image (the real page, cropped to the part that matters)`);
      media = `<div class="win media${s.fit === 'width' ? ' fitw' : ''}"><div class="bar"><i></i><i></i><i></i>${s.url ? `<span class="url">${esc(s.url)}</span>` : ''}</div><div class="pane"><img src="${image}" style="object-position:${focus || '50% 0%'}"></div></div>${credit}`;
      kMax = 1;
    } else if (s.kind === 'code') {
      const hl = new Set(s.hl || []);
      const rows = String(s.code || '').replace(/\s+$/, '').split('\n').map((ln, j) => `<div class="row${hl.has(j + 1) ? ' hl' : ''}${/^\s*(#|\/\/|--)/.test(ln) ? ' cm' : ''}">${esc(ln) || ' '}</div>`).join('');
      media = `<div class="win code"><div class="bar"><i></i><i></i><i></i>${s.file ? `<span class="url">${esc(s.file)}</span>` : ''}</div><pre>${rows}</pre></div>`;
      kMax = 1.15;
    } else if (image) {
      media = `<div class="photo media"><img src="${image}" style="object-position:${focus || '50% 50%'}"></div>${credit}`;
      kMax = 1;
    }
    inner = `${head}${media}${text}`;
    if (media && s.kind !== 'code') cls += s.fit === 'width' ? ' hasfit' : ' hasmedia';
  } else if (s.kind === 'stat') {
    inner = `${s.label ? `<div class="kick">${rich(s.label)}</div>` : ''}<div class="big">${rich(s.number ?? '')}</div>${s.title ? `<h2>${rich(s.title)}</h2>` : ''}${paras(s.body, 'body')}`;
  } else if (s.kind === 'quote') {
    inner = `<blockquote>${rich(s.text ?? '')}</blockquote>${s.by ? `<div class="by">${rich(s.by)}</div>` : ''}`;
  } else if (s.kind === 'end') {
    inner = `${L.logo ? `<img class="mark" src="${L.logo}">` : ''}<h1>${(s.lines || []).map((l) => `<span class="ln">${rich(l)}</span>`).join('')}</h1>${s.sub ? `<p class="sub">${rich(s.sub)}</p>` : ''}${L.handle ? `<div class="who">${esc(L.handle)}</div>` : ''}`;
  }

  // Footer: whose post this is, where you are in it, and (until the last slide) that there is more.
  const segs = Array.from({ length: n }, (_, j) => `<b class="${j === i ? 'on' : ''}"></b>`).join('');
  const foot = s.footer === false ? '' : `<div class="foot${cls.includes('onimage') ? ' onimage' : ''}">
  <div class="me">${L.logo && s.kind !== 'end' ? `<img src="${L.logo}">` : ''}${s.kind !== 'end' ? esc(L.handle) : ''}</div>
  <div class="nav"><div class="segs">${segs}</div>${last ? '' : '<svg class="chev" viewBox="0 0 24 24"><path d="M8 4l8 8-8 8" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'}</div>
</div>`;

  const soft = L.light ? 'rgba(0,0,0,.62)' : 'rgba(255,255,255,.80)';
  const faint = L.light ? 'rgba(0,0,0,.45)' : 'rgba(255,255,255,.55)';
  const line = L.light ? 'rgba(0,0,0,.16)' : 'rgba(255,255,255,.20)';
  return `<!doctype html><html><head><meta charset="utf-8"><style>
${L.fontCss}
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:${W}px;height:${H}px;overflow:hidden}
body{--k:1;background:${L.ground};background-size:${L.groundSize};color:${L.text};font-family:"${L.body.family}",system-ui,sans-serif;font-weight:500}
.ac{color:${L.accent}}
.bleed{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.shade{position:absolute;inset:0;background:linear-gradient(180deg,${L.ink}00 22%,${L.ink}b8 54%,${L.ink}f5 100%)}
.slide{position:absolute;left:84px;right:84px;top:104px;bottom:156px;display:flex;flex-direction:column;justify-content:center;gap:calc(34px*var(--k));overflow:hidden}
.slide.hasmedia{justify-content:flex-start}
.slide.onimage{justify-content:flex-end;color:#fff}
.slide.end{align-items:flex-start}
h1,h2,.big{font-family:"${L.head.family}",system-ui,sans-serif;font-weight:${L.head.weight ?? 800};letter-spacing:${L.caps ? '.005em' : '-.025em'};${L.caps ? 'text-transform:uppercase;' : ''}text-wrap:balance}
h1{font-size:calc(${L.caps ? 124 : 104}px*var(--k));line-height:${L.caps ? 1.0 : 1.0}}
h1 .ln{display:block}
h2{font-size:calc(${L.caps ? 86 : 74}px*var(--k));line-height:1.04}
.kick,.num,.by,.who,.credit,.me,.url{font-family:"${L.mono.family}",ui-monospace,monospace;font-weight:${L.mono.weight ?? 700}}
.kick{font-size:calc(30px*var(--k));letter-spacing:.08em;text-transform:uppercase;color:${L.accent}}
.onimage .kick{align-self:flex-start;background:${L.accent};color:${L.ink};padding:.3em .6em;border-radius:10px}
.num{font-size:calc(40px*var(--k));letter-spacing:.04em;color:${L.accent}}
.sub{font-size:calc(46px*var(--k));line-height:1.25;color:${soft}}
.onimage .sub{color:rgba(255,255,255,.86)}
.body{font-size:calc(46px*var(--k));line-height:1.32;color:${soft};text-wrap:pretty}
.body+.body{margin-top:calc(-10px*var(--k))}
ul{list-style:none;display:flex;flex-direction:column;gap:calc(20px*var(--k))}
li{font-size:calc(44px*var(--k));line-height:1.26;color:${soft};padding-left:calc(44px*var(--k));position:relative}
li::before{content:"";position:absolute;left:0;top:.5em;width:calc(18px*var(--k));height:calc(18px*var(--k));background:${L.accent}}
.big{font-size:calc(300px*var(--k));line-height:.9;color:${L.accent};white-space:nowrap}
blockquote{font-family:"${L.head.family}",system-ui,sans-serif;font-weight:${L.caps ? 400 : 700};font-size:calc(72px*var(--k));line-height:1.12;letter-spacing:${L.caps ? '.005em' : '-.02em'};padding-left:calc(36px*var(--k));border-left:8px solid ${L.accent};text-wrap:balance}
.by{font-size:calc(30px*var(--k));letter-spacing:.04em;color:${faint};padding-left:calc(44px*var(--k))}
.media{flex:1 1 0;min-height:0;border-radius:26px;overflow:hidden;position:relative}
.photo img,.pane img{width:100%;height:100%;object-fit:cover;display:block}
.photo{border:2px solid ${line}}
.win{border:${L.win.border};border-radius:26px;overflow:hidden;background:${L.win.page};display:flex;flex-direction:column;flex-shrink:0}
.win.media{flex:1 1 0}
.bar{height:68px;flex:none;background:${L.win.bar};display:flex;align-items:center;gap:12px;padding:0 26px}
.bar i{width:16px;height:16px;border-radius:50%;background:rgba(255,255,255,.22)}
.url{margin-left:14px;flex:1;height:40px;border-radius:20px;background:${L.win.pill};color:rgba(255,255,255,.72);font-size:24px;font-weight:500;line-height:40px;padding:0 22px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pane{flex:1;min-height:0}
.win.fitw{flex:none}
.fitw .pane{flex:none}
.fitw .pane img{height:auto}
.slide.hasfit{justify-content:center}
pre{font-family:"${L.mono.family}",ui-monospace,monospace;font-weight:500;font-size:calc(32px*var(--k));line-height:1.5;color:${L.win.text};padding:calc(30px*var(--k)) 0;white-space:pre}
.row{padding:0 34px;border-left:6px solid transparent;width:max-content;min-width:100%}
.row.cm{color:rgba(255,255,255,.42)}
.row.hl{background:${L.accent}24;border-left-color:${L.accent}}
.credit{font-size:20px;font-weight:500;color:${faint};margin-top:calc(-22px*var(--k))}
.mark{width:calc(132px*var(--k));height:calc(132px*var(--k));border-radius:50%;object-fit:cover}
.who{font-size:calc(38px*var(--k));color:${L.accent};letter-spacing:.02em}
.foot{position:absolute;left:84px;right:84px;bottom:58px;height:48px;display:flex;align-items:center;justify-content:space-between;color:${faint}}
.foot.onimage{color:rgba(255,255,255,.7)}
.foot.onimage .segs b:not(.on){background:rgba(255,255,255,.3)}
.me{display:flex;align-items:center;gap:14px;font-size:26px;font-weight:500}
.me img{width:44px;height:44px;border-radius:50%;object-fit:cover}
.nav{display:flex;align-items:center;gap:18px}
.segs{display:flex;gap:6px}
.segs b{display:block;width:${n > 12 ? 14 : 22}px;height:6px;background:${line}}
.segs b.on{background:${L.accent}}
.chev{width:34px;height:34px;color:${L.accent}}
</style></head><body>
${bleed}<div class="slide ${cls}" id="s">${inner}</div>
${foot}
<script>
  // A glyph the font lacks silently falls back to another font. Compare each character against two
  // fallbacks: if the named font changes neither width, it has no glyph for that character.
  function missing(el) {
    var fam = getComputedStyle(el).fontFamily.split(',')[0].trim(), c = document.createElement('canvas').getContext('2d');
    var seen = {}, out = '';
    (el.textContent || '').split('').forEach(function (ch) {
      if (/\\s/.test(ch) || seen[ch]) return; seen[ch] = 1;
      var same = ['monospace', 'serif'].every(function (fb) {
        c.font = '100px ' + fb; var a = c.measureText(ch).width;
        c.font = '100px ' + fam + ',' + fb; return Math.abs(c.measureText(ch).width - a) < 0.01;
      });
      if (same) out += ch;
    });
    return out;
  }
  function settle() {
    var s = document.getElementById('s'), media = s.querySelector('.media:not(.fitw)'), k = ${kMax}, floor = 0.55;
    // With a picture, the picture takes what the text leaves, so the text only shrinks once the picture
    // is down to its minimum. Without one, the text grows to use the slide and stops short of the edges.
    var room = media ? 1 : 0.9;
    // A short snippet (a search query, one command) is the slide's content: size it to fill the window
    // width, up to 64px, on its own scale so the title and body fitting below does not shrink it.
    var pre = s.querySelector('pre');
    if (pre && pre.querySelectorAll('.row').length <= 4) {
      var px = 64;
      pre.style.fontSize = px + 'px';
      while (px > 30 && pre.scrollWidth > pre.clientWidth + 1) { px -= 2; pre.style.fontSize = px + 'px'; }
      pre.style.padding = Math.round(px * 0.7) + 'px 0';
    }
    function over() {
      if (media && media.clientHeight < ${MIN_IMAGE_PX}) return true;
      var kids = s.children, wide = false;
      if (!kids.length) return false;
      for (var i = 0; i < kids.length; i++) if (kids[i].scrollWidth > s.clientWidth + 1) wide = true;
      var used = kids[kids.length - 1].getBoundingClientRect().bottom - kids[0].getBoundingClientRect().top;
      return wide || s.scrollHeight > s.clientHeight + 1 || used > s.clientHeight * room + 1;
    }
    document.body.style.setProperty('--k', k);
    while (k > floor && over()) { k = Math.round((k - 0.02) * 100) / 100; document.body.style.setProperty('--k', k); }
    var body = s.querySelector('.body, li, .sub, blockquote, pre');
    document.body.setAttribute('data-k', k);
    document.body.setAttribute('data-over', over() ? '1' : '0');
    document.body.setAttribute('data-body', body ? Math.round(parseFloat(getComputedStyle(body).fontSize)) : 0);
    document.body.setAttribute('data-img', media ? Math.round(media.clientHeight) : -1);
    var m = '';
    s.querySelectorAll('h1, h2, .big, .kick, .num, .body, li, .sub, blockquote, .by').forEach(function (e) { m += missing(e); });
    document.body.setAttribute('data-missing', encodeURIComponent(m));
  }
  var imgs = [].slice.call(document.images).map(function (im) { return im.complete ? null : new Promise(function (r) { im.onload = im.onerror = r; }); });
  Promise.all([document.fonts.ready].concat(imgs)).then(settle);
</script>
</body></html>`;
}

// ── rendering ────────────────────────────────────────────────────────────────────────────────────

function shoot(bin, url, W, H, outJpg) {
  const png = outJpg.replace(/\.jpg$/, '.tmp.png');
  const r = run(bin, [
    '--headless', '--disable-gpu', '--hide-scrollbars', '--no-sandbox', '--allow-file-access-from-files',
    `--window-size=${W},${H}`, '--force-device-scale-factor=1', '--virtual-time-budget=6000',
    '--dump-dom', `--screenshot=${png}`, url,
  ], { timeout: 90000 });
  if (!existsSync(png)) throw new Error(`render failed: ${(r.stderr || '').slice(-300)}`);
  ff(['-i', png, '-q:v', '2', '-pix_fmt', 'yuvj444p', outJpg]);
  rmSync(png, { force: true });
  const dom = r.stdout || '';
  const num = (re) => { const m = dom.match(re); return m ? Number(m[1]) : null; };
  const miss = dom.match(/data-missing="([^"]*)"/);
  const img = num(/data-img="(-?\d+)"/);
  return {
    k: num(/data-k="([\d.]+)"/), overflow: num(/data-over="(\d)"/) === 1, bodyPx: num(/data-body="(\d+)"/) || null,
    imagePx: img === null || img < 0 ? null : img,
    missing: miss ? [...new Set(decodeURIComponent(miss[1]))].join('') : '',
  };
}

// Every slide in order at roughly the size a phone shows it, five to a row.
function reviewSheet(files, out, W, H) {
  const tw = 324, th = Math.round((tw * H) / W), per = 5, cell = tw + 16;
  const inputs = [], parts = [], rows = [];
  files.forEach((f, i) => {
    inputs.push('-i', f);
    parts.push(`[${i}:v]scale=${tw}:${th},pad=${cell}:${th + 16}:8:8:color=0x0d1117[t${i}]`);
  });
  for (let r = 0; r * per < files.length; r++) {
    const tiles = files.slice(r * per, r * per + per).map((_, j) => `[t${r * per + j}]`);
    const full = cell * Math.min(per, files.length);
    parts.push(`${tiles.join('')}${tiles.length > 1 ? `hstack=inputs=${tiles.length},` : ''}pad=${full}:${th + 16}:0:0:color=0x0d1117[r${r}]`);
    rows.push(`[r${r}]`);
  }
  parts.push(rows.length > 1 ? `${rows.join('')}vstack=inputs=${rows.length}[out]` : `${rows[0]}copy[out]`);
  ff([...inputs, '-filter_complex', parts.join(';'), '-map', '[out]', '-frames:v', '1', '-q:v', '2', out]);
}

function ff(a) {
  const r = run('ffmpeg', ['-y', '-v', 'error', ...a]);
  if (r.code !== 0) throw new Error(`ffmpeg: ${(r.stderr || '').slice(-300)}`);
}

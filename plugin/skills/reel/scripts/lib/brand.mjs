// Which brand a run is for, and its kit (tokens.json), so scripts read colours, fonts, logo and voice from the kit
// instead of Claude copying them by hand.
//
//   loadBrand(args)  →  { slug, dir, tokens, asset(rel) }  or null when no brand can be found
//
// Resolution: --brand-dir <dir> › --brand <slug> › REEL_BRAND › brand/index.json "default" › the only brand › null.
// Roots searched for <slug>: REEL_BRAND_ROOT (a Studio pack: $CLAUDE_PLUGIN_DATA/brand, kept fresh by its hook) ›
// <plugin root>/brand (the pack as installed) › ./channels/<slug>/branding (this repo's private layout).
//
//   node lib/brand.mjs show [--brand x]        the resolved brand as JSON
//   node lib/brand.mjs css  [--brand x]        :root { --accent … } + @font-face for the kit's fonts
//   node lib/brand.mjs copy --to <dir>         logo, fonts and sting into <dir>/assets/brand/
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { key, parseArgs } from './common.mjs';

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');

function roots() {
  const out = [];
  if (key('REEL_BRAND_ROOT')) out.push({ root: resolve(key('REEL_BRAND_ROOT')), layout: 'pack' });
  out.push({ root: join(PLUGIN_ROOT, 'brand'), layout: 'pack' });
  out.push({ root: resolve('channels'), layout: 'channels' });
  return out.filter((r) => existsSync(r.root));
}

const dirFor = (r, slug) => (r.layout === 'pack' ? join(r.root, slug) : join(r.root, slug, 'branding'));

function index(r) {
  if (r.layout === 'pack') {
    const f = join(r.root, 'index.json');
    if (existsSync(f)) {
      try {
        return JSON.parse(readFileSync(f, 'utf8'));
      } catch {}
    }
    return { brands: readdirSync(r.root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => ({ slug: d.name })) };
  }
  return { brands: readdirSync(r.root, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(r.root, d.name, 'branding', 'tokens.json'))).map((d) => ({ slug: d.name })) };
}

export function loadBrand(args = parseArgs()) {
  if (args['brand-dir']) return read(resolve(String(args['brand-dir'])), basename(String(args['brand-dir'])));
  const want = (args.brand && String(args.brand)) || key('REEL_BRAND') || null;
  for (const r of roots()) {
    const idx = index(r);
    const slug = want ?? idx.default ?? (idx.brands.length === 1 ? idx.brands[0].slug : null);
    if (!slug) continue;
    const dir = dirFor(r, slug);
    if (existsSync(join(dir, 'tokens.json'))) return read(dir, slug);
  }
  return null;
}

function read(dir, slug) {
  let tokens = {};
  try {
    tokens = JSON.parse(readFileSync(join(dir, 'tokens.json'), 'utf8'));
  } catch {}
  return { slug: tokens.brand || slug, dir, tokens, asset: (rel) => (rel && existsSync(join(dir, rel)) ? join(dir, rel) : null) };
}

// Every brand the current machine knows, for "which brand?" prompts.
export function listBrands() {
  const seen = new Map();
  for (const r of roots()) for (const b of index(r).brands) if (!seen.has(b.slug) && existsSync(join(dirFor(r, b.slug), 'tokens.json'))) seen.set(b.slug, { slug: b.slug, name: b.name ?? b.slug, dir: dirFor(r, b.slug) });
  return [...seen.values()];
}

const FONT_FILES = /\.(ttf|otf|woff2?)$/i;

export function brandCss(b) {
  const c = b.tokens.colors ?? {};
  const f = b.tokens.fonts ?? {};
  const lines = [':root {'];
  for (const [k, v] of Object.entries(c)) if (typeof v === 'string') lines.push(`  --${k}: ${v};`);
  if (f.headline) lines.push(`  --font-headline: "${f.headline}", system-ui, sans-serif;`);
  if (f.sub) lines.push(`  --font-sub: "${f.sub}", system-ui, sans-serif;`);
  if (f.mono) lines.push(`  --font-mono: "${f.mono}", ui-monospace, monospace;`);
  lines.push('}');
  const fontsDir = join(b.dir, 'fonts');
  if (existsSync(fontsDir))
    for (const file of readdirSync(fontsDir).filter((n) => FONT_FILES.test(n)))
      lines.push(`@font-face { font-family: "${file.replace(FONT_FILES, '').replace(/[-_](Regular|Bold|Medium|SemiBold|Light)$/i, '')}"; src: url("assets/brand/fonts/${file}"); }`);
  return lines.join('\n');
}

// Logo, fonts and the sting into <to>/assets/brand/, returning what was placed.
export function copyAssets(b, to) {
  const dest = join(to, 'assets', 'brand');
  mkdirSync(join(dest, 'fonts'), { recursive: true });
  const placed = [];
  const put = (src, rel) => {
    if (src && existsSync(src)) {
      copyFileSync(src, join(dest, rel));
      placed.push(rel);
    }
  };
  if (b.tokens.logo) put(b.asset(b.tokens.logo), basename(b.tokens.logo));
  if (b.tokens.sting) put(b.asset(b.tokens.sting), basename(b.tokens.sting));
  const fontsDir = join(b.dir, 'fonts');
  if (existsSync(fontsDir)) for (const f of readdirSync(fontsDir).filter((n) => FONT_FILES.test(n))) put(join(fontsDir, f), join('fonts', f));
  return { dir: dest, placed };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs();
  const cmd = args._[0] || 'show';
  const b = loadBrand(args);
  if (cmd === 'show') {
    const all = listBrands();
    console.log(JSON.stringify(b ? { ok: true, brand: b.slug, dir: b.dir, name: b.tokens.name ?? b.slug, voice: b.tokens.voice ?? null, colors: b.tokens.colors ?? null, fonts: b.tokens.fonts ?? null, logo: b.tokens.logo ?? null, others: all.filter((x) => x.slug !== b.slug).map((x) => x.slug) } : { ok: false, reason: all.length > 1 ? `several brands, pass --brand: ${all.map((x) => x.slug).join(', ')}` : 'no brand kit found (no --brand, REEL_BRAND, brand/index.json or channels/<slug>/branding/tokens.json)', brands: all.map((x) => x.slug) }));
  } else if (cmd === 'css') {
    if (!b) process.exit(1);
    console.log(brandCss(b));
  } else if (cmd === 'copy') {
    if (!b || !args.to) {
      console.log(JSON.stringify({ ok: false, reason: 'usage: brand.mjs copy --to <composition dir> [--brand x]' }));
      process.exit(1);
    }
    console.log(JSON.stringify({ ok: true, ...copyAssets(b, resolve(String(args.to))) }));
  }
}

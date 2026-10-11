#!/usr/bin/env node
// Capture real product UI for SaaS / tech reels, plus official brand logos.
// Uses the headless Chrome that Hyperframes already downloads (no extra install).
//
//   page   node capture.mjs page --url https://linear.app --out out/media/s2-linear.png
//            [--width 1280] [--height 900] [--dpr 2] [--wait 6000] [--dark] [--credits out/media/credits.json]
//   phone  node capture.mjs page --url https://linear.app --phone --out out/media/s2-app.png
//            → 430x932 @3x, mobile user agent: a portrait screen that fills a 9:16 frame
//   tall   node capture.mjs page --url https://linear.app --height 3600 --out out/media/s2-page.png
//            → one tall image the composition pans down (deterministic; no screen recording needed)
//   logo   node capture.mjs logo --brand linear --out out/media/logo-linear.svg [--theme dark]
//
// Screenshots are third-party content: they are recorded in credits.json as "screenshot for commentary"
// with the page URL and capture date. Show the product name on screen and keep the crop tight.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { chromeBinary, done, download, ensureDir, fail, fetchJson, loadEnv, log, parseArgs, probe, run } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const cmd = args._[0];

async function page() {
  const url = args.url && String(args.url);
  if (!url) fail('--url is required');
  if (!/^https?:\/\//i.test(url)) fail('--url must start with http(s)://');
  const phone = !!args.phone;
  const width = Number(args.width ?? (phone ? 430 : 1280));
  const height = Number(args.height ?? (phone ? 932 : 900));
  const dpr = Number(args.dpr ?? (phone ? 3 : 2));
  const wait = Number(args.wait ?? 6000);
  const out = resolve(String(args.out || 'capture.png'));
  ensureDir(dirname(out));

  const bin = chromeBinary();
  if (!bin) fail('no headless Chrome found; run `npx -y hyperframes doctor` once (it installs one) or set REEL_CHROME');

  const argv = [
    '--headless',
    '--disable-gpu',
    '--hide-scrollbars',
    '--no-sandbox',
    '--disable-lcd-text',
    `--window-size=${width},${height}`,
    `--force-device-scale-factor=${dpr}`,
    `--virtual-time-budget=${wait}`,
    `--screenshot=${out}`,
  ];
  if (phone) argv.push('--user-agent=Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1');
  if (args.dark) argv.push('--force-dark-mode', '--enable-features=WebContentsForceDark');
  argv.push(url);

  log(`Capturing ${url} at ${width}x${height} @${dpr}x…`);
  const r = run(bin, argv, { timeout: Math.max(30000, wait + 25000) });
  if (!existsSync(out)) fail(`capture failed: ${(r.stderr || r.stdout).slice(-300)}`);
  const info = probe(out);

  const host = new URL(url).host.replace(/^www\./, '');
  const entry = {
    file: basename(out),
    scene: args.scene ? String(args.scene) : null,
    type: 'image',
    source: 'screenshot',
    title: `${args.label ? String(args.label) : host} — screenshot`,
    author: host,
    pageUrl: url,
    license: `Screenshot of ${host} for commentary/reporting; product UI and marks belong to their owner`,
    licenseClass: 'screenshot',
    attribution: `Screenshot: ${host}, ${new Date().toISOString().slice(0, 10)}`,
    attributionRequired: true,
    aiGenerated: false,
    width: info?.width,
    height: info?.height,
    fetchedAt: new Date().toISOString(),
  };
  if (args.credits) addCredit(resolve(String(args.credits)), entry);
  done({ ok: true, file: out, width: info?.width, height: info?.height, host, note: 'Name the product on screen; keep the crop tight; never imply endorsement.' });
}

async function logo() {
  const brand = args.brand && String(args.brand);
  if (!brand) fail('--brand is required');
  const out = resolve(String(args.out || `logo-${brand.toLowerCase()}.svg`));
  ensureDir(dirname(out));
  const list = await fetchJson(`https://api.svgl.app?search=${encodeURIComponent(brand)}`);
  const hit = Array.isArray(list) ? list[0] : null;
  if (!hit) {
    done({ ok: false, skipped: true, reason: `no logo for "${brand}" on svgl; try the brand's own press kit, or use the product name as type` });
  }
  const route = typeof hit.route === 'string' ? hit.route : args.theme === 'light' ? hit.route?.light : hit.route?.dark || hit.route?.light;
  if (!route) fail(`no downloadable svg for "${brand}"`);
  await download(route, out);
  const entry = {
    file: basename(out),
    scene: args.scene ? String(args.scene) : null,
    type: 'image',
    source: 'svgl',
    title: `${hit.title} logo`,
    author: hit.title,
    pageUrl: hit.url || 'https://svgl.app',
    license: 'Brand mark, property of its owner — nominative use only (identify the product; no endorsement implied)',
    licenseClass: 'trademark',
    attribution: null,
    attributionRequired: false,
    aiGenerated: false,
    fetchedAt: new Date().toISOString(),
  };
  if (args.credits) addCredit(resolve(String(args.credits)), entry);
  done({ ok: true, file: out, brand: hit.title, category: hit.category });
}

function addCredit(file, entry) {
  let list = [];
  try {
    list = JSON.parse(readFileSync(file, 'utf8'));
  } catch {}
  list = list.filter((c) => c.file !== entry.file);
  list.push(entry);
  ensureDir(dirname(file));
  writeFileSync(file, JSON.stringify(list, null, 2));
}

try {
  if (cmd === 'page') await page();
  else if (cmd === 'logo') await logo();
  else fail('usage: capture.mjs <page|logo> … (see header comment)');
} catch (err) {
  fail(err.message);
}

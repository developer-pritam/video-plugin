#!/usr/bin/env node
// The brand kits of a Studio pack, kept in step with the service.
//
//   node brand-sync.mjs pull --to <dir>                 every brand → <dir>/<slug>/{tokens.json, brand.md, assets…} + <dir>/index.json
//   node brand-sync.mjs push --brand <slug> --set key=value [--set …]   identity fields back to the service (marked as yours)
//   node brand-sync.mjs push --brand <slug> --file <local file> [--as fonts/x.ttf]   one asset up
//
// Needs STUDIO_URL + STUDIO_TOKEN (a key with the brand scope). Pull compares shas and only downloads what changed;
// tokens.json and brand.md are rendered by the service from the identity, so edit those on the dashboard or with
// push --set, not in the pulled copy.
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { done, fail, key, loadEnv, parseArgs } from '../../skills/reel/scripts/lib/common.mjs';

loadEnv();
const args = parseArgs();
const BASE = (key('STUDIO_URL') || '').replace(/\/+$/, '');
const TOKEN = key('STUDIO_TOKEN');
const auth = { Authorization: `Bearer ${TOKEN}` };

async function api(method, path, body, raw) {
  const res = await fetch(BASE + path, { method, headers: { ...auth, ...(body && !raw ? { 'content-type': 'application/json' } : {}) }, body: body == null ? undefined : raw ? body : JSON.stringify(body), signal: AbortSignal.timeout(60000) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: HTTP ${res.status}${json.reason ? ` (${json.reason})` : ''}`);
  return json;
}

const enc = (p) => p.split('/').map(encodeURIComponent).join('/');

async function pull(to) {
  const { brands } = await api('GET', '/api/brands');
  const changed = [];
  const index = { default: null, brands: [] };
  for (const b of brands) {
    const dir = join(to, b.slug);
    mkdirSync(dir, { recursive: true });
    const stamp = join(dir, '.rev');
    const had = existsSync(stamp) ? readFileSync(stamp, 'utf8').trim() : '';
    index.brands.push({ slug: b.slug, name: b.name, rev: b.rev });
    if (had === String(b.rev)) continue;
    const full = await api('GET', `/api/brands/${enc(b.slug)}`);
    writeFileSync(join(dir, 'tokens.json'), JSON.stringify(full.tokens, null, 2) + '\n');
    writeFileSync(join(dir, 'brand.md'), full.brandMd);
    changed.push(`${b.slug}/tokens.json`, `${b.slug}/brand.md`);
    for (const f of full.files) {
      const local = join(dir, f.path);
      const shaFile = `${local}.sha`;
      if (existsSync(local) && existsSync(shaFile) && readFileSync(shaFile, 'utf8').trim() === f.sha) continue;
      mkdirSync(dirname(local), { recursive: true });
      const res = await fetch(`${BASE}/api/brands/${enc(b.slug)}/files/${enc(f.path)}`, { headers: auth });
      if (!res.ok || !res.body) continue;
      await pipeline(Readable.fromWeb(res.body), createWriteStream(local));
      writeFileSync(shaFile, f.sha);
      changed.push(`${b.slug}/${f.path}`);
    }
    writeFileSync(stamp, String(b.rev));
  }
  index.default = brands.length === 1 ? brands[0].slug : (key('REEL_BRAND') && brands.some((b) => b.slug === key('REEL_BRAND')) ? key('REEL_BRAND') : null);
  writeFileSync(join(to, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  return { ok: true, dir: to, brands: brands.map((b) => b.slug), changed };
}

function parseSet(values) {
  const out = {};
  for (const kv of [].concat(values ?? [])) {
    const i = String(kv).indexOf('=');
    if (i < 1) continue;
    const k = kv.slice(0, i);
    let v = kv.slice(i + 1);
    try {
      v = JSON.parse(v);
    } catch {}
    out[k] = v;
  }
  return out;
}

try {
  const cmd = args._[0];
  if (!BASE || !TOKEN) done({ ok: false, reason: 'STUDIO_URL / STUDIO_TOKEN not set' });
  if (cmd === 'pull') done(await pull(resolve(String(args.to || 'brand'))));
  if (cmd === 'push') {
    const slug = String(args.brand || '');
    if (!slug) fail('push needs --brand <slug>');
    if (args.file) {
      const file = resolve(String(args.file));
      const as = String(args.as || file.split('/').pop());
      const r = await api('PUT', `/api/brands/${enc(slug)}/files/${enc(as)}?by=pack`, readFileSync(file), true);
      done({ ok: true, uploaded: as, ...r });
    }
    const fields = parseSet(args.set);
    if (!Object.keys(fields).length) fail('push needs --set key=value (e.g. --set closer="Follow for more." --set colors.accent=#ff9f1c) or --file');
    // "colors.accent=#fff" → {colors: {accent: "#fff"}}
    const identity = {};
    for (const [k, v] of Object.entries(fields)) {
      const [a, b] = k.split('.');
      if (b) (identity[a] ??= {})[b] = v;
      else identity[a] = v;
    }
    done(await api('PUT', `/api/brands/${enc(slug)}/identity`, { identity }));
  }
  fail('usage: brand-sync.mjs pull --to <dir> · push --brand <slug> --set key=value … · push --brand <slug> --file <path> [--as name]');
} catch (err) {
  fail(err.message);
}

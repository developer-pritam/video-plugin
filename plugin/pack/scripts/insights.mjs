#!/usr/bin/env node
// What past reels did, from Studio: hook, format, tone, pace, script, and each upload's engaged rate, swipe estimate,
// avg % viewed, views/day, plus the brand's medians to beat. Read before writing a new script.
//
//   node insights.mjs [--posted] [--brand <slug>] [--include script,plan,research,caption,youtube] [--limit 50] [--out insights.json]
//   node insights.mjs --id <reel-folder>          (one reel with every text)
//
// Needs STUDIO_URL and STUDIO_TOKEN (a key with the insights scope). Without them it reports and exits 0.
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { done, fail, fetchJson, key, loadEnv, parseArgs } from '../../skills/reel/scripts/lib/common.mjs';

loadEnv();
const args = parseArgs();
const BASE = (key('STUDIO_URL') || '').replace(/\/+$/, '');
const KEY = key('STUDIO_INSIGHTS_KEY') || key('STUDIO_TOKEN');

try {
  if (!BASE || !KEY) done({ ok: true, skipped: true, reason: 'STUDIO_URL / STUDIO_TOKEN not set; no past-reel data' });
  const qs = new URLSearchParams();
  if (args.posted) qs.set('posted', '1');
  if (args.include) qs.set('include', String(args.include));
  if (args.limit) qs.set('limit', String(args.limit));
  const brand = args.brand || args.channel || key('REEL_BRAND');
  if (brand) qs.set('brand', String(brand));
  const path = args.id ? `/api/insights/${encodeURIComponent(String(args.id))}` : `/api/insights?${qs}`;
  const data = await fetchJson(`${BASE}${path}`, { headers: { Authorization: `Bearer ${KEY}` } });
  if (args.out) {
    writeFileSync(resolve(String(args.out)), JSON.stringify(data, null, 2));
    done({ ok: true, out: resolve(String(args.out)), brand: data.brand, reels: data.reels.length, analyticsThrough: data.analyticsThrough, benchmarks: data.benchmarks });
  }
  done(data);
} catch (err) {
  fail(err.message);
}

#!/usr/bin/env node
// Fetch real datasets for chart scenes, normalized to one JSON shape the composition can draw.
//
//   node fetch-data.mjs owid --chart life-expectancy --entities IND,CHN,USA [--from 1950 --to 2023] --out out/data/life-expectancy.json [--credits out/media/credits.json]
//   node fetch-data.mjs worldbank --indicator SP.POP.TOTL --entities IND,CHN --from 2000 --to 2023 --out out/data/population.json [--credits …]
//
// Find OWID chart slugs with a web search ("site:ourworldindata.org/grapher <topic>"); the slug is the last URL segment.
// Find World Bank indicator codes at https://data.worldbank.org/indicator (e.g. SP.POP.TOTL, NY.GDP.PCAP.CD).
//
// Output: { source, title, unit, citation, license, url, series: [{ entity, code, points: [{ x, y }] }], stats }
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { done, ensureDir, fail, fetchJson, fetchWithRetry, loadEnv, parseArgs } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const provider = args._[0];
const entities = String(args.entities || '')
  .split(/[,;~]/)
  .map((s) => s.trim())
  .filter(Boolean);
const from = args.from ? Number(args.from) : null;
const to = args.to ? Number(args.to) : null;

try {
  let data;
  if (provider === 'owid') data = await owid();
  else if (provider === 'worldbank') data = await worldbank();
  else fail('usage: fetch-data.mjs <owid|worldbank> … (see header comment)');

  data.stats = stats(data.series);
  const out = resolve(String(args.out || `data/${provider}.json`));
  ensureDir(dirname(out));
  writeFileSync(out, JSON.stringify(data, null, 2));
  if (args.credits) addCredit(resolve(String(args.credits)), data, out);
  done({
    ok: true,
    file: out,
    title: data.title,
    unit: data.unit,
    citation: data.citation,
    series: data.series.map((s) => ({ entity: s.entity, points: s.points.length, first: s.points[0], last: s.points.at(-1) })),
    stats: data.stats,
  });
} catch (err) {
  fail(err.message);
}

async function owid() {
  const slug = args.chart && String(args.chart);
  if (!slug) fail('--chart <slug> is required (e.g. life-expectancy)');
  const params = new URLSearchParams({ v: '1', csvType: 'filtered', useColumnShortNames: 'true' });
  if (entities.length) params.set('country', entities.join('~'));
  if (from || to) params.set('time', `${from ?? ''}..${to ?? ''}`);
  const base = `https://ourworldindata.org/grapher/${encodeURIComponent(slug)}`;
  const res = await fetchWithRetry(`${base}.csv?${params}`);
  if (res.status === 404) throw new Error(`OWID chart "${slug}" not found; check the slug at ${base}`);
  if (!res.ok) throw new Error(`OWID HTTP ${res.status}`);
  const rows = parseCsv(await res.text());
  const meta = await fetchJson(`${base}.metadata.json?${params}`).catch(() => ({}));
  const header = rows.shift();
  const [entityCol, codeCol, yearCol] = [header.indexOf('entity'), header.indexOf('code'), header.indexOf('year')];
  const valueCols = header.map((h, i) => i).filter((i) => ![entityCol, codeCol, yearCol].includes(i));
  const col = args.column ? header.indexOf(String(args.column)) : valueCols[0];
  if (col < 0) throw new Error(`column not found; available: ${valueCols.map((i) => header[i]).join(', ')}`);
  const colMeta = meta.columns?.[header[col]] || Object.values(meta.columns || {})[0] || {};

  const byEntity = new Map();
  for (const r of rows) {
    const y = Number(r[col]);
    if (r[col] === '' || !Number.isFinite(y)) continue;
    const e = r[entityCol];
    if (!byEntity.has(e)) byEntity.set(e, { entity: e, code: r[codeCol] || null, points: [] });
    byEntity.get(e).points.push({ x: Number(r[yearCol]), y });
  }
  return {
    source: 'owid',
    title: meta.chart?.title || colMeta.titleShort || slug,
    subtitle: meta.chart?.subtitle || null,
    column: header[col],
    unit: colMeta.unit || colMeta.shortUnit || null,
    description: colMeta.descriptionShort || null,
    citation: `Our World in Data – ${colMeta.citationShort || meta.chart?.citation || 'see chart page'}`,
    license: 'CC BY 4.0',
    url: base,
    series: [...byEntity.values()],
  };
}

async function worldbank() {
  const indicator = args.indicator && String(args.indicator);
  if (!indicator) fail('--indicator <code> is required (e.g. SP.POP.TOTL)');
  const countries = entities.length ? entities.join(';') : 'WLD';
  const date = from || to ? `&date=${from ?? 1960}:${to ?? new Date().getFullYear()}` : '';
  const d = await fetchJson(`https://api.worldbank.org/v2/country/${countries}/indicator/${encodeURIComponent(indicator)}?format=json&per_page=20000${date}`);
  if (!Array.isArray(d) || !d[1]) throw new Error(`World Bank returned no data: ${JSON.stringify(d).slice(0, 200)}`);
  const byEntity = new Map();
  let name = indicator;
  for (const r of d[1]) {
    name = r.indicator?.value || name;
    if (r.value == null) continue;
    const e = r.country?.value;
    if (!byEntity.has(e)) byEntity.set(e, { entity: e, code: r.countryiso3code || r.country?.id, points: [] });
    byEntity.get(e).points.push({ x: Number(r.date), y: Number(r.value) });
  }
  for (const s of byEntity.values()) s.points.sort((a, b) => a.x - b.x);
  return {
    source: 'worldbank',
    title: name,
    indicator,
    unit: null,
    citation: `World Bank, World Development Indicators (${indicator}), last updated ${d[0]?.lastupdated || 'n/a'}`,
    license: 'CC BY 4.0',
    url: `https://data.worldbank.org/indicator/${indicator}`,
    series: [...byEntity.values()],
  };
}

function stats(series) {
  return series.map((s) => {
    const ys = s.points.map((p) => p.y);
    const first = s.points[0];
    const last = s.points.at(-1);
    return {
      entity: s.entity,
      min: Math.min(...ys),
      max: Math.max(...ys),
      first,
      last,
      change: first && last ? last.y - first.y : null,
      changePct: first && last && first.y ? Math.round(((last.y - first.y) / Math.abs(first.y)) * 1000) / 10 : null,
    };
  });
}

function addCredit(file, data, out) {
  let list = [];
  try {
    list = JSON.parse(readFileSync(file, 'utf8'));
  } catch {}
  const entry = {
    file: `../data/${basename(out)}`,
    type: 'data',
    source: data.source,
    title: data.title,
    pageUrl: data.url,
    license: data.license,
    licenseClass: 'attribution',
    attribution: `Data: ${data.citation} (${data.license})`,
    attributionRequired: true,
    aiGenerated: false,
    fetchedAt: new Date().toISOString(),
  };
  list = list.filter((c) => c.file !== entry.file);
  list.push(entry);
  ensureDir(dirname(file));
  writeFileSync(file, JSON.stringify(list, null, 2));
}

// RFC 4180-ish CSV parser (quoted fields, escaped quotes, commas inside quotes).
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') (field += '"'), i++;
      else if (ch === '"') q = false;
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') row.push(field), (field = '');
    else if (ch === '\n') row.push(field), rows.push(row), (row = []), (field = '');
    else if (ch !== '\r') field += ch;
  }
  if (field || row.length) row.push(field), rows.push(row);
  return rows.filter((r) => r.length > 1 || r[0]);
}

#!/usr/bin/env node
// Mapbox static map stills for map scenes, plus the pixel position of every named point so the
// composition can animate pins, labels, and routes on top (the static image carries no markers by default).
//
//   node map.mjs --points "Perth, Australia|Campion, Western Australia" --out out/maps/s3-wa.jpg [--style satellite-streets-v12]
//   node map.mjs --center 118.4,-31.3 --zoom 6.5 --out out/maps/s3.jpg
//   node map.mjs --bbox 113,-35,129,-13 --out out/maps/s3.jpg [--padding 120]
//   options: --size 640x1138 (CSS px, rendered @2x → 1280x2276), --bearing 0, --bake-markers, --route, --credits out/media/credits.json, --dry-run
//
// --points entries are "Label:lon,lat" or a place name to geocode (Mapbox geocoding with a token, else OpenStreetMap Nominatim).
// Output JSON (also written to <out>.json): { file, center, zoom, width, height, points: [{ name, lon, lat, x, y }], attribution }
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { done, download, ensureDir, fail, fetchJson, key, loadEnv, log, parseArgs, redact } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const token = key('MAPBOX_TOKEN');
const style = String(args.style || 'satellite-streets-v12');
const [W, H] = String(args.size || '640x1138').split('x').map(Number);
const padding = Number(args.padding ?? 140);
const bearing = Number(args.bearing || 0);
const TILE = 512; // Mapbox GL / Static Images zoom levels use 512px tiles
const ATTRIBUTION = '© Mapbox © OpenStreetMap';

try {
  if (W > 1280 || H > 1280) fail('--size max is 1280 on each side (the image is rendered @2x)');
  const points = await resolvePoints(String(args.points || ''));
  let center;
  let zoom;
  if (args.center) {
    center = String(args.center).split(',').map(Number);
    zoom = Number(args.zoom ?? 5);
  } else {
    const box = args.bbox ? String(args.bbox).split(',').map(Number) : bboxOf(points);
    if (!box) fail('give --points, --center (+ --zoom), or --bbox');
    ({ center, zoom } = fitBbox(box, W, H, padding, points.length === 1 ? Number(args.zoom ?? 9) : null));
    if (args.zoom != null && points.length !== 1) zoom = Number(args.zoom);
  }
  zoom = Math.max(0, Math.min(20, Math.round(zoom * 100) / 100));

  const projected = points.map((p) => ({ ...p, ...project(p.lon, p.lat, center, zoom) }));
  const out = resolve(String(args.out || 'maps/map.jpg'));
  const overlay = overlayFor(projected);
  const url = `https://api.mapbox.com/styles/v1/mapbox/${style}/static/${overlay}${center[0].toFixed(5)},${center[1].toFixed(5)},${zoom},${bearing},0/${W}x${H}@2x?attribution=false&logo=false&access_token=${token}`;
  const meta = {
    file: out,
    style,
    center,
    zoom,
    bearing,
    width: W * 2,
    height: H * 2,
    // `label` is what the geocoder actually matched — check it before trusting the map.
    points: projected.map((p) => ({ name: p.name, label: p.label || null, lon: p.lon, lat: p.lat, x: Math.round(p.x), y: Math.round(p.y), inFrame: p.x >= 0 && p.y >= 0 && p.x <= W * 2 && p.y <= H * 2 })),
    attribution: ATTRIBUTION,
    note: bearing ? 'point x/y assume bearing 0; recompute or keep bearing 0 for overlays' : undefined,
  };

  if (args['dry-run']) done({ ok: true, dryRun: true, url: redact(url), ...meta });
  if (!token) {
    done({
      ok: false,
      skipped: true,
      reason: 'no MAPBOX_TOKEN; use an archival map from Wikimedia (fetch-media search --q "<place> map <year>") or a designed SVG map, or add a token',
      ...meta,
    });
  }

  ensureDir(dirname(out));
  log(`Mapbox ${style} @ ${center.map((n) => n.toFixed(3))} z${zoom}`);
  await download(url, out);
  writeFileSync(`${out}.json`, JSON.stringify(meta, null, 2));
  if (args.credits) addCredit(resolve(String(args.credits)), out, meta);
  done({ ok: true, ...meta });
} catch (err) {
  fail(err.message.replace(token || '\u0000', '***'));
}

async function resolvePoints(spec) {
  const items = spec.split('|').map((s) => s.trim()).filter(Boolean);
  const out = [];
  for (const item of items) {
    const m = item.match(/^(.*?):\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (m) {
      out.push({ name: m[1].trim(), lon: Number(m[2]), lat: Number(m[3]) });
      continue;
    }
    const g = await geocode(item);
    if (!g) throw new Error(`could not geocode "${item}"; pass it as "Label:lon,lat"`);
    out.push({ name: item.split(',')[0].trim(), ...g });
  }
  return out;
}

async function geocode(q) {
  // The place name must actually appear in the match: Mapbox answers an unknown small town with the
  // enclosing region's centroid ("Campion, Western Australia" → "Western Australia"), which silently
  // puts the pin hundreds of km away. OpenStreetMap knows many of those small places.
  const head = q.split(',')[0].trim().toLowerCase();
  const matchesName = (label) => !head || String(label || '').toLowerCase().includes(head);
  if (token) {
    // Restrict to settlement/region types so a same-named street or POI doesn't win.
    const types = 'country,region,district,place,locality,neighborhood';
    const d = await fetchJson(`https://api.mapbox.com/search/geocode/v6/forward?q=${encodeURIComponent(q)}&limit=1&types=${types}&access_token=${token}`);
    const f = d.features?.[0];
    const label = f && (f.properties?.full_address || f.properties?.name || q);
    if (f && matchesName(label)) return { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], label };
    if (f) log(`Mapbox matched "${label}" for "${q}" — falling back to OpenStreetMap`);
  }
  // Nominatim usage policy: identify the app (UA set in common.mjs) and stay under 1 request/second.
  await new Promise((r) => setTimeout(r, 1100));
  const d = await fetchJson(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`);
  const f = d?.[0];
  return f ? { lon: Number(f.lon), lat: Number(f.lat), label: f.display_name } : null;
}

// Web Mercator (function declarations so they are hoisted above the top-level run).
function lonToX(lon, z) {
  return ((lon + 180) / 360) * TILE * 2 ** z;
}
function latToY(lat, z) {
  const r = (Math.max(-85.0511, Math.min(85.0511, lat)) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(Math.PI / 4 + r / 2)) / Math.PI) / 2) * TILE * 2 ** z;
}
function xToLon(x, z) {
  return (x / (TILE * 2 ** z)) * 360 - 180;
}
function yToLat(y, z) {
  return (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / (TILE * 2 ** z)))) * 180) / Math.PI;
}

// Pixel position in the @2x output image.
function project(lon, lat, center, zoom) {
  const x = (lonToX(lon, zoom) - lonToX(center[0], zoom) + W / 2) * 2;
  const y = (latToY(lat, zoom) - latToY(center[1], zoom) + H / 2) * 2;
  return { x, y };
}

function bboxOf(points) {
  if (!points.length) return null;
  const lons = points.map((p) => p.lon);
  const lats = points.map((p) => p.lat);
  return [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)];
}

function fitBbox([minLon, minLat, maxLon, maxLat], w, h, pad, singleZoom) {
  const x1 = lonToX(minLon, 0);
  const x2 = lonToX(maxLon, 0);
  const y1 = latToY(maxLat, 0);
  const y2 = latToY(minLat, 0);
  const center = [xToLon((x1 + x2) / 2, 0), yToLat((y1 + y2) / 2, 0)];
  if (x2 - x1 < 1e-9 && y2 - y1 < 1e-9) return { center, zoom: singleZoom ?? 9 };
  const zx = Math.log2(Math.max(1, w - 2 * pad) / Math.max(1e-9, x2 - x1));
  const zy = Math.log2(Math.max(1, h - 2 * pad) / Math.max(1e-9, y2 - y1));
  return { center, zoom: Math.min(zx, zy) };
}

function overlayFor(points) {
  const features = [];
  if (args['bake-markers']) for (const p of points) features.push({ type: 'Feature', properties: { 'marker-color': '#e4572e', 'marker-size': 'medium' }, geometry: { type: 'Point', coordinates: [p.lon, p.lat] } });
  if (args.route && points.length > 1)
    features.push({ type: 'Feature', properties: { stroke: '#e4572e', 'stroke-width': 4, 'stroke-opacity': 0.9 }, geometry: { type: 'LineString', coordinates: points.map((p) => [p.lon, p.lat]) } });
  if (!features.length) return '';
  return `geojson(${encodeURIComponent(JSON.stringify({ type: 'FeatureCollection', features }))})/`;
}

function addCredit(file, out, meta) {
  let list = [];
  try {
    list = JSON.parse(readFileSync(file, 'utf8'));
  } catch {}
  const entry = {
    file: `../maps/${basename(out)}`,
    type: 'map',
    source: 'mapbox',
    title: `Map (${meta.style}) centered ${meta.center.map((n) => n.toFixed(3)).join(',')}`,
    license: 'Mapbox Terms of Service (attribution required)',
    licenseClass: 'attribution',
    attribution: ATTRIBUTION,
    attributionRequired: true,
    aiGenerated: false,
    width: meta.width,
    height: meta.height,
    fetchedAt: new Date().toISOString(),
  };
  list = list.filter((c) => c.file !== entry.file);
  list.push(entry);
  ensureDir(dirname(file));
  writeFileSync(file, JSON.stringify(list, null, 2));
}

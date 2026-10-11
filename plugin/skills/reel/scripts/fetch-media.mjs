#!/usr/bin/env node
// Search real visuals, preview them, then download the chosen ones with license + attribution.
//
//   search   node fetch-media.mjs search --q "Titanic 1912 Southampton" --type image --scene s1 --dir out/media [--source auto|wikimedia,met,…] [--count 6] [--orientation portrait|any]
//            → previews in out/media/candidates/s1/*.jpg + entries in out/media/candidates.json
//   get      node fetch-media.mjs get --id wikimedia-12345 --dir out/media [--as s1-hero] [--start 12 --duration 6  (videos: clip remotely)]
//            → full-res file in out/media/ + entry in out/media/credits.json
//   add      node fetch-media.mjs add --file ~/face.mp4 --dir out/media --as s1-face --license "Own work" --author "Me"
//   credits  node fetch-media.mjs credits --dir out/media   → caption-ready credit line + markdown table
//
// Sources: pexels, pixabay (keys), wikimedia, smithsonian, met, nasa, loc (no key). Missing keys are skipped, not errors.
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { done, download, ensureDir, fail, fetchJson, fetchWithRetry, key, loadEnv, log, parseArgs, probe, run, slugify, stripHtml } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const cmd = args._[0];
const dir = resolve(String(args.dir || 'media'));
const MAX_IMAGE_SIDE = 2560;

const IMAGE_SOURCES = ['wikimedia', 'smithsonian', 'met', 'nasa', 'pexels', 'pixabay', 'loc'];
const VIDEO_SOURCES = ['pexels', 'pixabay', 'nasa'];

// ───────────────────────────── search ─────────────────────────────

async function search() {
  const q = args.q && String(args.q);
  if (!q) fail('--q is required');
  const type = String(args.type || 'image');
  const scene = slugify(String(args.scene || 'misc'));
  const count = Math.max(1, Number(args.count || 6));
  const orientation = String(args.orientation || 'portrait');
  const requested = String(args.source || 'auto');
  const pool = type === 'video' ? VIDEO_SOURCES : type === 'any' ? [...new Set([...VIDEO_SOURCES, ...IMAGE_SOURCES])] : IMAGE_SOURCES;
  const sources = requested === 'auto' ? pool : requested.split(',').map((s) => s.trim());

  const skipped = [];
  const results = [];
  const perSource = requested === 'auto' ? Math.max(2, Math.ceil(count / 2)) : count;
  await Promise.all(
    sources.map(async (src) => {
      const provider = PROVIDERS[src];
      if (!provider) return skipped.push({ source: src, reason: 'unknown source' });
      if (provider.needs && !key(provider.needs)) return skipped.push({ source: src, reason: `no ${provider.needs}` });
      try {
        const found = await provider.search({ q, type, count: perSource, orientation });
        results.push(...found);
      } catch (err) {
        skipped.push({ source: src, reason: err.message.slice(0, 160) });
      }
    }),
  );

  // Rank within each source (portrait/high-res first, source relevance order breaks ties), then round-robin across sources for variety.
  results.forEach((c, i) => (c.score = scoreCandidate(c, orientation) - i * 1e-6));
  const bySource = new Map();
  for (const c of results) bySource.set(c.source, [...(bySource.get(c.source) || []), c]);
  const queues = [...bySource.values()].map((list) => list.sort((a, b) => b.score - a.score));
  queues.sort((a, b) => b[0].score - a[0].score);
  const picked = [];
  while (picked.length < count && queues.some((q) => q.length)) for (const q of queues) if (q.length && picked.length < count) picked.push(q.shift());

  const previewDir = ensureDir(join(dir, 'candidates', scene));
  const store = readJson(join(dir, 'candidates.json'), {});
  await mapLimit(picked, 4, async (c) => {
    c.scene = scene;
    c.query = q;
    const file = join(previewDir, `${c.id}.jpg`);
    try {
      if (c.previewUrl) {
        await download(c.previewUrl, file, c.headers ? { headers: c.headers } : {});
        c.preview = file;
      }
    } catch (err) {
      c.previewError = err.message.slice(0, 120);
    }
    const { headers, ...rest } = c;
    store[c.id] = rest;
  });
  writeFileSync(join(dir, 'candidates.json'), JSON.stringify(store, null, 2));

  done({
    ok: true,
    query: q,
    type,
    scene,
    candidates: picked.map((c) => ({
      id: c.id,
      source: c.source,
      type: c.type,
      title: c.title?.slice(0, 90),
      size: c.width && c.height ? `${c.width}x${c.height}` : null,
      duration: c.duration ?? undefined,
      fit: fitNote(c),
      license: c.license,
      preview: c.preview || null,
    })),
    skipped,
    next: 'Look at the previews (Read the .jpg files), then: fetch-media.mjs get --id <id> --dir <dir> --as <scene>-<name>',
  });
}

function scoreCandidate(c, orientation) {
  const w = c.width || 0;
  const h = c.height || 0;
  let s = 0;
  if (!w || !h) return 2; // size unknown until download (Met, NASA): neutral
  if (orientation === 'portrait') s += h > w ? 3 : h === w ? 1 : 0;
  const long = Math.max(w, h);
  s += long >= 2400 ? 2 : long >= 1600 ? 1.5 : long >= 1080 ? 1 : -2;
  if (c.type === 'video' && c.duration) s += c.duration >= 5 && c.duration <= 40 ? 1 : 0;
  if (c.licenseClass === 'cc0' || c.licenseClass === 'pd') s += 0.5;
  return s;
}

function fitNote(c) {
  const w = c.width || 0;
  const h = c.height || 0;
  if (!w || !h) return 'unknown size';
  if (h > w) return h >= 1920 ? 'full-bleed portrait' : h >= 1280 ? 'portrait, slight upscale' : 'portrait, low-res';
  // Landscape into 9:16: a full-bleed crop needs height ≥ 1920; otherwise use it framed (card/pan) rather than cropped.
  if (h >= 1920) return 'landscape, crop OK';
  return c.type === 'video' ? 'landscape: frame it or crop with upscale' : 'landscape: pan across or frame as a card';
}

// ───────────────────────────── get ─────────────────────────────

async function get() {
  const id = args.id && String(args.id);
  if (!id) fail('--id is required');
  const store = readJson(join(dir, 'candidates.json'), {});
  const c = store[id];
  if (!c) fail(`candidate ${id} not found in ${join(dir, 'candidates.json')}; run search first`);
  const provider = PROVIDERS[c.source];
  const full = provider.resolveFull ? await provider.resolveFull(c) : { url: c.fullUrl };
  if (!full?.url) fail(`no downloadable file for ${id}`);

  const name = slugify(String(args.as || `${c.scene}-${c.source}-${c.sourceId}`));
  const ext = c.type === 'video' ? '.mp4' : guessImageExt(full.url, full.mime);
  const raw = join(dir, `${name}.download${ext}`);
  let file = join(dir, `${name}${ext}`);
  const urls = [full.url, ...(full.alternates || [])];
  const clip = c.type === 'video' && (args.start != null || args.duration != null);

  if (clip) {
    // Cut only the needed seconds straight from the remote file (ffmpeg uses range requests).
    const start = Number(args.start || 0);
    const dur = Number(args.duration || 8);
    log(`Clipping ${dur}s from ${start}s of ${c.source} video → ${name}.mp4`);
    const r = run('ffmpeg', ['-y', '-v', 'error', '-ss', String(start), '-i', urls[0], '-t', String(dur), '-an', '-c:v', 'libx264', '-crf', '18', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', file]);
    if (r.code !== 0) fail(`ffmpeg clip failed: ${r.stderr.slice(-300)}`);
  } else {
    let lastErr;
    for (const url of urls) {
      try {
        log(`Downloading ${c.source} ${c.type} → ${name}${ext}`);
        await download(url, raw); // CDN file URLs need no API key; never forward keys to download hosts
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
        log(`  ${err.message}`);
      }
    }
    if (lastErr) fail(`${lastErr.message}${c.type === 'video' ? ' — retry with --start <s> --duration <s> to clip only the part you need' : ''}`);
    if (c.type === 'image') file = normalizeImage(raw, join(dir, name), ext);
    else renameSync(raw, file);
  }
  const info = probe(file);

  const entry = {
    file: basename(file),
    scene: c.scene,
    type: c.type,
    source: c.source,
    sourceId: c.sourceId,
    title: c.title,
    author: c.author || null,
    pageUrl: c.pageUrl,
    license: c.license,
    licenseUrl: c.licenseUrl || null,
    licenseClass: c.licenseClass,
    attribution: c.attribution,
    attributionRequired: !!c.attributionRequired,
    aiGenerated: false,
    width: info?.width ?? c.width,
    height: info?.height ?? c.height,
    duration: c.type === 'video' ? info?.duration ?? c.duration : undefined,
    fetchedAt: new Date().toISOString(),
  };
  upsertCredit(entry);
  done({ ok: true, file, ...entry });
}

function guessImageExt(url, mime) {
  if (mime?.includes('png')) return '.png';
  const e = extname(new URL(url).pathname).toLowerCase();
  return e === '.png' ? '.png' : '.jpg';
}

// Downscale huge originals so compositions stay light; keep PNG (may carry transparency), else JPEG.
function normalizeImage(raw, base, ext) {
  const out = `${base}${ext === '.png' ? '.png' : '.jpg'}`;
  const vf = `scale=w='min(iw,${MAX_IMAGE_SIDE})':h='min(ih,${MAX_IMAGE_SIDE})':force_original_aspect_ratio=decrease`;
  const argv = ['-y', '-v', 'error', '-i', raw, '-vf', vf, '-frames:v', '1'];
  if (out.endsWith('.jpg')) argv.push('-q:v', '2');
  const r = run('ffmpeg', [...argv, out]);
  if (r.code !== 0) {
    // Keep the original if ffmpeg cannot read it (rare formats); the composition may still load it.
    renameSync(raw, out);
    return out;
  }
  rmSync(raw, { force: true });
  return out;
}

// ───────────────────────────── add / credits ─────────────────────────────

function add() {
  const src = args.file && resolve(String(args.file));
  if (!src || !existsSync(src)) fail('--file must point to an existing file');
  ensureDir(dir);
  const name = slugify(String(args.as || basename(src, extname(src))));
  const file = join(dir, `${name}${extname(src).toLowerCase()}`);
  copyFileSync(src, file);
  const info = probe(file);
  const isVideo = info?.hasVideo && (info?.duration ?? 0) > 0.2 && !/\.(jpe?g|png|webp|gif)$/i.test(file);
  const entry = {
    file: basename(file),
    scene: args.scene ? slugify(String(args.scene)) : name.split('-')[0],
    type: args['media-type'] || (isVideo ? 'video' : 'image'),
    source: String(args.source || 'user'),
    title: String(args.title || name),
    author: args.author ? String(args.author) : null,
    pageUrl: args.url ? String(args.url) : null,
    license: String(args.license || 'Own work'),
    licenseClass: String(args['license-class'] || 'own'),
    attribution: args.attribution ? String(args.attribution) : null,
    attributionRequired: !!args.attribution,
    aiGenerated: !!args.ai,
    width: info?.width,
    height: info?.height,
    duration: isVideo ? info?.duration : undefined,
    fetchedAt: new Date().toISOString(),
  };
  upsertCredit(entry);
  done({ ok: true, file, ...entry });
}

function credits() {
  const list = readJson(join(dir, 'credits.json'), []);
  const required = list.filter((c) => c.attributionRequired && c.attribution).map((c) => c.attribution);
  const courtesy = [...new Set(list.filter((c) => !c.attributionRequired && c.attribution).map((c) => c.attribution))];
  // Say what was actually generated: generated SFX are not "visuals".
  const isSound = (c) => /\.(mp3|wav|ogg|m4a)$/i.test(c.file || '') || /sound-generation|sfx/i.test(c.source || '');
  const aiVisual = list.some((c) => c.aiGenerated && !isSound(c));
  const aiSound = list.some((c) => c.aiGenerated && isSound(c));
  const line = [...new Set(required), ...courtesy].join(' · ');
  // Caption-sized version: required attributions as "Author (License)" grouped by source; full TASL stays in sources.md.
  const SOURCE_LABEL = { wikimedia: 'Wikimedia Commons', pexels: 'Pexels', pixabay: 'Pixabay', loc: 'Library of Congress', smithsonian: 'Smithsonian', met: 'The Met' };
  const bySource = new Map();
  for (const c of list) {
    if (c.aiGenerated) continue;
    if (c.type === 'data' || c.type === 'map' || c.source === 'nasa') {
      bySource.set(c.attribution || c.source, []);
      continue;
    }
    const label = SOURCE_LABEL[c.source] || c.source;
    const who = c.attributionRequired ? `${String(c.author || c.title).replace(/[.\s]+$/, '')} (${c.license})` : null;
    bySource.set(label, [...(bySource.get(label) || []), ...(who ? [who] : [])]);
  }
  const compactLine = [...bySource.entries()]
    .map(([label, who]) => (who.length ? `${label}: ${[...new Set(who)].join(', ')}` : label))
    .join(' · ');
  const table = [
    '| File | Scene | Source | Title | Author | License | Link |',
    '|---|---|---|---|---|---|---|',
    ...list.map(
      (c) =>
        `| ${c.file} | ${c.scene || ''} | ${c.source}${c.aiGenerated ? ' (AI-generated)' : ''} | ${(c.title || '').replace(/\|/g, '/').slice(0, 80)} | ${(c.author || '').replace(/\|/g, '/').slice(0, 60)} | ${c.license || ''} | ${c.pageUrl || ''} |`,
    ),
  ].join('\n');
  done({ ok: true, count: list.length, creditLine: line || null, compactLine: compactLine || null, aiDisclosure: aiVisual && aiSound ? 'Some visuals and sound effects are AI-generated.' : aiVisual ? 'Some visuals are AI-generated.' : aiSound ? 'Sound effects are AI-generated; no visuals are.' : null, table });
}

function upsertCredit(entry) {
  const file = join(dir, 'credits.json');
  const list = readJson(file, []).filter((c) => c.file !== entry.file);
  list.push(entry);
  writeFileSync(file, JSON.stringify(list, null, 2));
}

// ───────────────────────────── providers ─────────────────────────────

const PROVIDERS = {
  pexels: {
    needs: 'PEXELS_API_KEY',
    async search({ q, type, count, orientation }) {
      const headers = { Authorization: key('PEXELS_API_KEY') };
      const orient = orientation === 'any' ? '' : `&orientation=${orientation}`;
      const out = [];
      if (type !== 'image') {
        const d = await fetchJson(`https://api.pexels.com/videos/search?query=${encodeURIComponent(q)}&per_page=${count}${orient}`, { headers });
        for (const v of d.videos || []) {
          const file = pickVideoFile(v.video_files.map((f) => ({ url: f.link, width: f.width, height: f.height, fps: f.fps, type: f.file_type })));
          if (!file) continue;
          out.push({
            id: `pexels-v${v.id}`,
            sourceId: String(v.id),
            source: 'pexels',
            type: 'video',
            title: titleFromPexelsUrl(v.url) || q,
            author: v.user?.name,
            pageUrl: v.url,
            width: file.width,
            height: file.height,
            duration: v.duration,
            previewUrl: v.image || v.video_pictures?.[0]?.picture,
            fullUrl: file.url,
            ...pexelsLicense(v.user?.name, 'Video'),
          });
        }
      }
      if (type !== 'video') {
        const d = await fetchJson(`https://api.pexels.com/v1/search?query=${encodeURIComponent(q)}&per_page=${count}${orient}`, { headers });
        for (const p of d.photos || []) {
          out.push({
            id: `pexels-p${p.id}`,
            sourceId: String(p.id),
            source: 'pexels',
            type: 'image',
            title: p.alt || q,
            author: p.photographer,
            pageUrl: p.url,
            width: p.width,
            height: p.height,
            previewUrl: p.src?.medium,
            fullUrl: p.src?.original,
            ...pexelsLicense(p.photographer, 'Photo'),
          });
        }
      }
      return out;
    },
  },

  pixabay: {
    needs: 'PIXABAY_API_KEY',
    async search({ q, type, count, orientation }) {
      const k = key('PIXABAY_API_KEY');
      const per = Math.min(200, Math.max(3, count));
      const out = [];
      if (type !== 'image') {
        const d = await fetchJson(`https://pixabay.com/api/videos/?key=${k}&q=${encodeURIComponent(q.slice(0, 100))}&per_page=${per}&safesearch=true`);
        for (const v of d.hits || []) {
          const files = Object.values(v.videos || {}).filter((f) => f?.url);
          const file = pickVideoFile(files);
          if (!file) continue;
          if (orientation === 'portrait' && file.width > file.height && out.length >= count) continue;
          const thumb = v.videos?.medium?.thumbnail || v.videos?.small?.thumbnail;
          out.push({
            id: `pixabay-v${v.id}`,
            sourceId: String(v.id),
            source: 'pixabay',
            type: 'video',
            title: v.tags || q,
            author: v.user,
            pageUrl: v.pageURL,
            width: file.width,
            height: file.height,
            duration: v.duration,
            previewUrl: thumb,
            fullUrl: file.url,
            ...pixabayLicense(v.user, 'Video'),
          });
        }
      }
      if (type !== 'video') {
        const orient = orientation === 'portrait' ? '&orientation=vertical' : '';
        const d = await fetchJson(`https://pixabay.com/api/?key=${k}&q=${encodeURIComponent(q.slice(0, 100))}&image_type=photo&per_page=${per}&safesearch=true${orient}`);
        for (const p of d.hits || []) {
          // largeImageURL is max 1280px on the long side (full-size needs approved full API access).
          const scale = Math.min(1, 1280 / Math.max(p.imageWidth, p.imageHeight));
          out.push({
            id: `pixabay-p${p.id}`,
            sourceId: String(p.id),
            source: 'pixabay',
            type: 'image',
            title: p.tags || q,
            author: p.user,
            pageUrl: p.pageURL,
            width: Math.round(p.imageWidth * scale),
            height: Math.round(p.imageHeight * scale),
            previewUrl: p.webformatURL,
            fullUrl: p.largeImageURL,
            ...pixabayLicense(p.user, 'Image'),
          });
        }
      }
      return out.slice(0, count * (type === 'any' ? 2 : 1));
    },
  },

  wikimedia: {
    async search({ q, type, count }) {
      if (type === 'video') return [];
      const params = new URLSearchParams({
        action: 'query',
        format: 'json',
        generator: 'search',
        gsrsearch: `${q} filetype:bitmap`,
        gsrnamespace: '6',
        gsrlimit: String(Math.min(50, count * 3)),
        prop: 'imageinfo',
        iiprop: 'url|size|mime|extmetadata',
        iiurlwidth: '640',
        iiextmetadatafilter: 'LicenseShortName|UsageTerms|Artist|Credit|LicenseUrl|AttributionRequired|ImageDescription|ObjectName|DateTimeOriginal',
      });
      const d = await fetchJson(`https://commons.wikimedia.org/w/api.php?${params}`);
      const pages = Object.values(d.query?.pages || {}).sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
      const out = [];
      for (const p of pages) {
        const ii = p.imageinfo?.[0];
        if (!ii || !/^image\/(jpeg|png|webp|tiff)/.test(ii.mime || '')) continue;
        const md = ii.extmetadata || {};
        const lic = stripHtml(md.LicenseShortName?.value || '');
        const cls = classifyLicense(lic);
        if (cls === 'restricted') continue; // NC / ND / fair use — not safe for a public reel
        const artist = shortAuthor(stripHtml(md.Artist?.value || ''));
        const title = stripHtml(md.ObjectName?.value || '') || p.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '');
        const attrRequired = cls !== 'pd' && cls !== 'cc0';
        out.push({
          id: `wikimedia-${p.pageid}`,
          sourceId: String(p.pageid),
          source: 'wikimedia',
          type: 'image',
          title,
          description: stripHtml(md.ImageDescription?.value || '').slice(0, 200),
          date: stripHtml(md.DateTimeOriginal?.value || '') || null,
          author: artist,
          pageUrl: ii.descriptionurl,
          width: ii.width,
          height: ii.height,
          mime: ii.mime,
          fileTitle: p.title,
          originalUrl: ii.url,
          previewUrl: ii.thumburl || ii.url,
          license: lic || 'see file page',
          licenseUrl: md.LicenseUrl?.value || null,
          licenseClass: cls,
          attributionRequired: attrRequired,
          attribution: `${title}${artist ? ` by ${artist}` : ''}, ${lic || 'license on file page'}, via Wikimedia Commons`,
        });
        if (out.length >= count) break;
      }
      return out;
    },
    async resolveFull(c) {
      if ((c.width || 0) <= MAX_IMAGE_SIDE && (c.height || 0) <= MAX_IMAGE_SIDE && !/tiff/.test(c.mime || '')) return { url: c.originalUrl, mime: c.mime };
      // Ask the API for a scaled rendition (also converts TIFF to JPEG).
      const params = new URLSearchParams({
        action: 'query',
        format: 'json',
        titles: c.fileTitle,
        prop: 'imageinfo',
        iiprop: 'url|mime',
        ...(c.width >= c.height ? { iiurlwidth: String(MAX_IMAGE_SIDE) } : { iiurlheight: String(MAX_IMAGE_SIDE) }),
      });
      const d = await fetchJson(`https://commons.wikimedia.org/w/api.php?${params}`);
      const ii = Object.values(d.query?.pages || {})[0]?.imageinfo?.[0];
      return { url: ii?.thumburl || ii?.url || c.originalUrl, mime: /tiff/.test(c.mime || '') ? 'image/jpeg' : c.mime };
    },
  },

  smithsonian: {
    async search({ q, type, count }) {
      if (type === 'video') return [];
      const k = key('SMITHSONIAN_API_KEY') || 'DEMO_KEY';
      const query = `${q} AND online_media_type:Images AND media_usage:CC0`;
      const d = await fetchJson(`https://api.si.edu/openaccess/api/v1.0/search?q=${encodeURIComponent(query)}&rows=${Math.min(50, count * 2)}&api_key=${k}`);
      const out = [];
      for (const row of d.response?.rows || []) {
        const dn = row.content?.descriptiveNonRepeating || {};
        const media = (dn.online_media?.media || []).find((m) => m.type === 'Images' && m.usage?.access === 'CC0');
        if (!media) continue;
        const idsId = (media.content || '').match(/[?&]id=([^&]+)/)?.[1] || media.idsId;
        if (!idsId) continue;
        const hi = (media.resources || []).find((r) => /High-resolution JPEG/i.test(r.label || ''));
        const unit = dn.data_source || dn.unit_code || 'Smithsonian Institution';
        out.push({
          id: `smithsonian-${slugify(idsId, 80)}`,
          sourceId: idsId,
          source: 'smithsonian',
          type: 'image',
          title: row.title,
          author: unit,
          pageUrl: dn.record_link || dn.guid,
          width: hi?.width || null,
          height: hi?.height || null,
          previewUrl: `https://ids.si.edu/ids/deliveryService?id=${encodeURIComponent(idsId)}&max=640`,
          fullUrl: `https://ids.si.edu/ids/deliveryService?id=${encodeURIComponent(idsId)}&max=${MAX_IMAGE_SIDE}`,
          license: 'CC0 (Smithsonian Open Access)',
          licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
          licenseClass: 'cc0',
          attributionRequired: false,
          attribution: `${row.title}, ${unit}, Smithsonian Open Access (CC0)`,
        });
        if (out.length >= count) break;
      }
      return out;
    },
  },

  met: {
    async search({ q, type, count }) {
      if (type === 'video') return [];
      const s = await fetchJson(`https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&q=${encodeURIComponent(q)}`);
      const ids = (s.objectIDs || []).slice(0, Math.min(40, count * 5));
      const objs = [];
      await mapLimit(ids, 5, async (oid) => {
        try {
          const o = await fetchJson(`https://collectionapi.metmuseum.org/public/collection/v1/objects/${oid}`, {}, { retries: 1, timeoutMs: 15000 });
          if (o.isPublicDomain && o.primaryImage) objs.push({ o, rank: ids.indexOf(oid) });
        } catch {}
      });
      objs.sort((a, b) => a.rank - b.rank);
      return objs.slice(0, count).map(({ o }) => ({
        id: `met-${o.objectID}`,
        sourceId: String(o.objectID),
        source: 'met',
        type: 'image',
        title: o.title,
        date: o.objectDate || null,
        author: o.artistDisplayName || null,
        pageUrl: o.objectURL,
        width: null,
        height: null,
        previewUrl: o.primaryImageSmall || o.primaryImage,
        fullUrl: o.primaryImage,
        license: 'Public Domain (Met Open Access, CC0)',
        licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
        licenseClass: 'cc0',
        attributionRequired: false,
        attribution: `${o.title}${o.artistDisplayName ? `, ${o.artistDisplayName}` : ''}${o.objectDate ? ` (${o.objectDate})` : ''}, The Metropolitan Museum of Art (CC0)`,
      }));
    },
  },

  nasa: {
    async search({ q, type, count }) {
      const mediaType = type === 'video' ? 'video' : type === 'any' ? 'image,video' : 'image';
      const d = await fetchJson(`https://images-api.nasa.gov/search?q=${encodeURIComponent(q)}&media_type=${mediaType}&page_size=${Math.min(100, count * 2)}`);
      const out = [];
      for (const it of d.collection?.items || []) {
        const m = it.data?.[0];
        if (!m) continue;
        const credit = m.secondary_creator || m.photographer || m.center || 'NASA';
        out.push({
          id: `nasa-${slugify(m.nasa_id, 80)}`,
          sourceId: m.nasa_id,
          source: 'nasa',
          type: m.media_type === 'video' ? 'video' : 'image',
          title: m.title,
          date: m.date_created?.slice(0, 10) || null,
          author: credit,
          pageUrl: `https://images.nasa.gov/details/${encodeURIComponent(m.nasa_id)}`,
          width: null,
          height: null,
          previewUrl: it.links?.find((l) => l.render === 'image')?.href || it.links?.[0]?.href,
          manifestUrl: it.href,
          license: 'NASA media (generally not copyrighted in the US; no endorsement implied)',
          licenseUrl: 'https://www.nasa.gov/nasa-brand-center/images-and-media/',
          licenseClass: 'pd',
          attributionRequired: false,
          attribution: `${m.title}, ${/^NASA\b/i.test(credit) ? credit : `NASA/${credit}`}`,
        });
        if (out.length >= count) break;
      }
      return out;
    },
    async resolveFull(c) {
      const files = await fetchJson(c.manifestUrl);
      const pick = (re) => files.find((u) => re.test(u));
      // ~orig video masters can be several GB; take the web renditions first.
      const order =
        c.type === 'video'
          ? [/~large\.mp4$/i, /~medium\.mp4$/i, /~mobile\.mp4$/i, /~orig\.mp4$/i]
          : [/~large\.(jpe?g|png)$/i, /~orig\.(jpe?g|png)$/i, /~medium\.(jpe?g|png)$/i];
      const urls = order.map(pick).filter(Boolean).map((u) => u.replace(/^http:/, 'https:'));
      return { url: urls[0], alternates: urls.slice(1) };
    },
  },

  loc: {
    async search({ q, type, count }) {
      if (type === 'video') return [];
      const res = await fetchWithRetry(`https://www.loc.gov/photos/?q=${encodeURIComponent(q)}&fo=json&c=${Math.min(50, count * 2)}`, {}, { retries: 0 });
      const ctype = res.headers.get('content-type') || '';
      if (!res.ok || !ctype.includes('json')) {
        throw new Error(
          `loc.gov JSON API blocked (HTTP ${res.status}, likely a Cloudflare challenge; see github.com/LibraryOfCongress/data-exploration/issues/88). Use wikimedia/smithsonian instead.`,
        );
      }
      const d = await res.json();
      const out = [];
      for (const r of d.results || []) {
        const imgs = (r.image_url || []).filter(Boolean);
        if (!imgs.length) continue;
        const largest = imgs[imgs.length - 1].split('#')[0];
        const preview = (imgs.find((u) => /_150px|\/150|pct:25/.test(u)) || imgs[0]).split('#')[0];
        out.push({
          id: `loc-${slugify(r.id || r.url || r.title, 80)}`,
          sourceId: r.id || r.url,
          source: 'loc',
          type: 'image',
          title: r.title,
          date: r.date || null,
          author: 'Library of Congress',
          pageUrl: r.url || r.id,
          width: null,
          height: null,
          previewUrl: preview.startsWith('//') ? `https:${preview}` : preview,
          fullUrl: largest.startsWith('//') ? `https:${largest}` : largest,
          license: 'Check rights statement on item page (often "No known restrictions")',
          licenseUrl: r.url || null,
          licenseClass: 'check',
          attributionRequired: true,
          attribution: `${r.title}, Library of Congress`,
        });
        if (out.length >= count) break;
      }
      return out;
    },
  },
};

// Wikimedia "Artist" fields can be whole paragraphs; keep the first name-like chunk.
function shortAuthor(a) {
  if (!a) return null;
  const first = a.split(/(?<=[a-z]{3}[.;])\s|;\s|\s\(|\n/)[0].replace(/[.;,]+$/, '').trim();
  return first.length > 60 ? `${first.slice(0, 57).trim()}…` : first || null;
}

function pickVideoFile(files) {
  const usable = files.filter((f) => f.url && f.width && f.height);
  if (!usable.length) return null;
  // Prefer the smallest file that fills a 1080×1920 portrait crop without upscaling: 1080 wide once
  // cropped to 9:16, i.e. height ≥ 1920 (a landscape clip needs its 4K file). Else the largest available.
  const fillsPortrait = (f) => f.height >= 1920 && Math.min(f.width, f.height * 9 / 16) >= 1080;
  const good = usable.filter(fillsPortrait).sort((a, b) => a.width * a.height - b.width * b.height);
  return good[0] || usable.sort((a, b) => b.width * b.height - a.width * a.height)[0];
}

function titleFromPexelsUrl(url) {
  const m = String(url || '').match(/\/video\/([a-z0-9-]+)-\d+\/?$/i);
  return m ? m[1].replace(/-/g, ' ') : null;
}

function pexelsLicense(author, kind) {
  return {
    license: 'Pexels License (free to use; attribution appreciated)',
    licenseUrl: 'https://www.pexels.com/license/',
    licenseClass: 'stock',
    attributionRequired: false,
    attribution: `${kind} by ${author || 'unknown'} on Pexels`,
  };
}

function pixabayLicense(author, kind) {
  return {
    license: 'Pixabay Content License',
    licenseUrl: 'https://pixabay.com/service/license-summary/',
    licenseClass: 'stock',
    attributionRequired: false,
    attribution: `${kind} by ${author || 'unknown'} from Pixabay`,
  };
}

export function classifyLicense(lic) {
  const l = lic.toLowerCase();
  if (!l) return 'check';
  if (/\bnc\b|non-?commercial|\bnd\b|no ?deriv|fair use|all rights reserved|non-free/.test(l)) return 'restricted';
  if (/cc0|public domain zero/.test(l)) return 'cc0';
  if (/public domain|^pd\b|pd-/.test(l)) return 'pd';
  if (/cc[ -]by|creative commons|gfdl|attribution/.test(l)) return 'attribution';
  return 'check';
}

// ───────────────────────────── utils ─────────────────────────────

function readJson(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function mapLimit(items, limit, fn) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (i < items.length) await fn(items[i++]);
    }),
  );
}

// Dispatch last so every provider/const above is initialized.
try {
  if (cmd === 'search') await search();
  else if (cmd === 'get') await get();
  else if (cmd === 'add') add();
  else if (cmd === 'credits') credits();
  else fail('usage: fetch-media.mjs <search|get|add|credits> … (see header comment)');
} catch (err) {
  fail(err.message);
}

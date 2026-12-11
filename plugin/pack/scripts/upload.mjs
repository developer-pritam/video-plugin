#!/usr/bin/env node
// Send a finished /reel or /duo output folder to Reel Studio (R2 + the analytics web app), and optionally free the disk.
//
//   node upload.mjs push --dir <brand>/output/<folder> [--brand <slug>] [--prune] [--dry-run]
//   node upload.mjs push --all <brand>/output [--prune] [--dry-run]
//   node upload.mjs restore --id <folder> [--to <brand>/output/<folder>]
//
// Needs STUDIO_URL and STUDIO_TOKEN (environment, .env, ~/.config/studio/env or ~/.config/reel/env). Without them it reports and exits 0.
//
// Channel: the brand slug in the folder's path, <brand>/<output|uploaded|rejected>/<folder> (symlinks resolved; a
// <folder>/build/… path uploads its run folder). Only when the path doesn't say: --brand / --channel <slug>, then
// STUDIO_CHANNEL, then REEL_BRAND. With none, it warns loudly: the reel would land in Studio with no channel.
//
// What goes up:
//   deliverables  every file at the folder root, plus files directly in thumbs/, long/, out*/ — uploaded one by one,
//                 so the web app can play, show, and link them (reel.mp4, cover.jpg, youtube.txt, …)
//   project.tar   everything else (media/, composition/, voice/, music/, …) in one archive, for restore/re-render
// Re-running skips files already uploaded with the same size, and the archive when its contents have not changed.
//
// --prune (only after every file is verified on the server): deletes the archived files and any deliverable over 1 MB,
// except the final video with music (reel.mp4, long/*.mp4), thumbnails and youtube*.txt, which always stay; small text
// files and studio.json (what went where) stay too. `restore` brings it all back —
// until Studio deletes the reel's heavy files, 30 days after its YouTube publish. After that the local copy is the
// only copy, so push skips those reels and never prunes them.
import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmdirSync, statSync, unlinkSync, writeFileSync, createWriteStream } from 'node:fs';
import { basename, extname, join, resolve } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { done, ensureDir, fail, fetchWithRetry, key, loadEnv, log, parseArgs, probe, run } from '../../skills/reel/scripts/lib/common.mjs';

loadEnv();
const args = parseArgs();
const BASE = (key('STUDIO_URL') || '').replace(/\/+$/, '');
const TOKEN = key('STUDIO_TOKEN');
const SINGLE_MAX = 90 * 1024 * 1024; // Workers accept request bodies up to 100 MB
const PART = 64 * 1024 * 1024; // multipart part size (R2: ≥ 5 MB, all but the last equal)
const KEEP_UNDER = 1024 * 1024; // --prune keeps deliverables smaller than this
const KEEP_ALWAYS = /^((?![^/]*no-music)[^/]+\.mp4|long\/(?!.*no-music)[^/]+\.mp4|youtube[^/]*\.txt|(thumbs\/)?[^/]+\.(jpe?g|png|webp))$/; // final video (any root .mp4 but no-music), thumbnails, YouTube text
const SKIP = new Set(['.DS_Store', 'studio.json', 'node_modules', '.venv', '__pycache__']);
const DELIVERABLE_DIR = /^(thumbs|long|out|out-[\w-]+)$/;
// <brand>/<output|uploaded|rejected>/<folder>[/build/…] (the pack's layout; channels/<brand>/… in the private repo). Brand
// slugs are channel keys, e.g. ch_ab12cd34ef56.
const PLACED = /^(.*?(?:^|\/)([\w-]+)\/(output|uploaded|rejected)\/[^/]+)(\/build(?:\/.*)?)?$/;
const STAGE_STATUS = { output: 'todo', uploaded: 'posted', rejected: 'rejected' };
const CHANNEL_KEY = /^[a-z0-9][\w-]*$/i;
// Run folders keep only <name>.mp4, <name>-thumb.jpg and youtube.txt at the root; the rest lives in build/. Reel Studio reads
// these texts by their root name, so they go up under that name (and restore puts them back in build/).
const STUDIO_TEXTS = ['script.txt', 'reel-plan.md', 'research.md', 'sources.md', 'input.txt', 'caption.txt'];
const TEXT_EXT = /\.(md|txt|json|csv|mjs|js|py|sh|html|css|srt|vtt)$/i;
const TYPES = {
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.json': 'application/json', '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.py': 'text/x-python; charset=utf-8', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.tar': 'application/x-tar',
};

try {
  const cmd = args._[0];
  if (cmd !== 'push' && cmd !== 'restore') fail('usage: upload.mjs push --dir <output-dir> | --all <channel output dir> [--prune] [--dry-run] · restore --id <folder> [--to <dir>]');
  if ((!BASE || !TOKEN) && !args['dry-run']) done({ ok: true, skipped: true, reason: 'STUDIO_URL / STUDIO_TOKEN not set; nothing uploaded' });
  for (const flag of ['brand', 'channel']) if (args[flag] !== undefined && (args[flag] === true || !CHANNEL_KEY.test(String(args[flag])))) fail(`--${flag}: a channel's brand slug, not "${args[flag]}"`);
  if (cmd === 'restore') done(await restore());

  const dirs = args.all
    ? readdirSync(resolve(String(args.all)), { withFileTypes: true }).filter((d) => d.isDirectory() && /\d{4}-\d{2}-\d{2}-\d{6}$/.test(d.name)).map((d) => join(resolve(String(args.all)), d.name))
    : [runDir(String(args.dir || fail('--dir or --all is required')))];
  const results = [];
  for (const dir of dirs) {
    try {
      results.push(await push(dir));
    } catch (err) {
      log(`${basename(dir)}: ${err.message}`);
      results.push({ id: basename(dir), ok: false, reason: err.message });
    }
  }
  const failed = results.filter((r) => !r.ok);
  const out = { ok: failed.length === 0, url: BASE || null, reels: results };
  if (failed.length) fail(`${failed.length} of ${results.length} folders failed`, out);
  done(out);
} catch (err) {
  fail(err.message);
}

// ---- push ----------------------------------------------------------------------------------------

async function push(dir) {
  if (!existsSync(dir)) throw new Error(`no such folder: ${dir}`);
  const id = basename(dir);
  const all = walk(dir);
  const deliver = all.filter((f) => isDeliverable(f.rel));
  const work = all.filter((f) => !isDeliverable(f.rel));
  for (const name of STUDIO_TEXTS) {
    const b = all.find((f) => f.rel === `build/${name}`);
    if (b && !deliver.some((f) => f.rel === name)) deliver.push({ ...b, rel: name, alias: true });
  }
  const workBytes = work.reduce((s, f) => s + f.size, 0);
  const meta = describe(dir, id, all);

  if (args['dry-run']) {
    return { id, ok: true, dryRun: true, dir, channel: meta.channel ?? null, status: meta.status ?? null, title: meta.title, kind: meta.kind, ytTitles: meta.ytTitles, deliverables: deliver.map((f) => `${f.rel} (${mb(f.size)})`), archive: { files: work.length, bytes: workBytes } };
  }

  log(`${id}: ${deliver.length} deliverables, ${work.length} files to archive (${mb(workBytes)})`);
  const before = await api('GET', `/api/reels/${enc(id)}`);
  const have = new Map((before.files || []).map((f) => [f.name, f.size]));
  // Reel Studio deletes a reel's heavy files 30 days after its YouTube publish (or on request). Don't send them back.
  if (before.reel?.purged_at) {
    await api('PUT', `/api/reels/${enc(id)}`, { ...meta, meta: { ...meta.meta, archive: before.reel.meta?.archive } });
    let sent = 0;
    for (const f of deliver.filter((d) => !heavy(d) && have.get(d.rel) !== d.size)) {
      await uploadFile(id, f);
      sent += f.size;
    }
    log(`${id}: large files were deleted from Studio on ${before.reel.purged_at.slice(0, 10)}; sent only small files, did not prune`);
    return { id, ok: true, url: `${BASE}/reels/${id}`, uploaded: mb(sent), purgedOnServer: before.reel.purged_at, pruned: null };
  }
  const prevArchive = before.reel?.meta?.archive;
  await api('PUT', `/api/reels/${enc(id)}`, { ...meta, meta: { ...meta.meta, archive: prevArchive } });

  let sent = 0;
  for (const f of deliver) {
    if (have.get(f.rel) === f.size) continue;
    await uploadFile(id, f);
    sent += f.size;
  }

  let archive = prevArchive;
  const archiveCurrent = work.length && have.get('project.tar') > 0 && prevArchive?.files === work.length && prevArchive?.bytes === workBytes;
  if (work.length && !archiveCurrent) {
    const size = await uploadArchive(id, dir, work);
    archive = { files: work.length, bytes: workBytes, tar: size, list: work.map((f) => f.rel) };
    sent += size;
    await api('PUT', `/api/reels/${enc(id)}`, { ...meta, meta: { ...meta.meta, archive } });
  }

  // Verify against what the server recorded before anything local is touched.
  const after = await api('GET', `/api/reels/${enc(id)}`);
  const remote = new Map(after.files.map((f) => [f.name, f.size]));
  const missing = deliver.filter((f) => remote.get(f.rel) !== f.size).map((f) => f.rel);
  if (work.length && !(remote.get('project.tar') > 0 && after.reel?.meta?.archive?.bytes === workBytes)) missing.push('project.tar');
  if (missing.length) throw new Error(`not on the server after upload: ${missing.join(', ')}`);
  const channel = after.reel?.channel ?? null;
  const warning = channel
    ? null
    : meta.channel
      ? `Reel Studio did not take channel "${meta.channel}" (not one of this workspace's channels); the reel has NO channel`
      : 'the reel is in Reel Studio with NO channel (pick one on its page, or re-push with --brand <slug>)';
  if (warning) log(`WARNING: ${id}: ${warning}`);

  const record = { id, url: `${BASE}/reels/${id}`, uploadedAt: new Date().toISOString(), channel, files: [...remote.keys()] };
  let freed = 0;
  if (args.prune) {
    for (const f of [...work.filter((w) => !(w.size < KEEP_UNDER && TEXT_EXT.test(w.rel))), ...deliver.filter((d) => !d.alias && d.size >= KEEP_UNDER && !KEEP_ALWAYS.test(d.rel))]) {
      unlinkSync(f.abs);
      freed += f.size;
    }
    removeEmptyDirs(dir, dir);
    Object.assign(record, { prunedAt: new Date().toISOString(), freedBytes: freed });
    log(`${id}: pruned ${mb(freed)}`);
  }
  writeFileSync(join(dir, existsSync(join(dir, 'build')) ? 'build/studio.json' : 'studio.json'), JSON.stringify(record, null, 2));
  return { id, ok: true, url: record.url, channel, ...(warning ? { warning } : {}), uploaded: mb(sent), pruned: args.prune ? mb(freed) : null };
}

function walk(root, rel = '') {
  const out = [];
  for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...walk(root, r));
    else if (e.isFile()) out.push({ rel: r, abs: join(root, r), size: statSync(join(root, r)).size });
  }
  return out;
}

// Mirrors Reel Studio's purge rule: videos, audio, archives, and anything 1 MB or larger.
function heavy(f) {
  return /^(video|audio)\//.test(TYPES[extname(f.rel).toLowerCase()] || '') || extname(f.rel).toLowerCase() === '.tar' || f.size >= 1_000_000;
}

function isDeliverable(rel) {
  const parts = rel.split('/');
  return parts.length === 1 || (parts.length === 2 && DELIVERABLE_DIR.test(parts[0]));
}

function describe(dir, id, all) {
  const names = new Set(all.map((f) => f.rel));
  const at = (n) => (existsSync(join(dir, n)) ? join(dir, n) : join(dir, 'build', n));
  const slug = id.replace(/-\d{4}-\d{2}-\d{2}-\d{6}$/, '');
  const m = id.match(/(\d{4})-(\d{2})-(\d{2})-(\d{2})(\d{2})(\d{2})$/);
  const createdAt = m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]).toISOString() : statSync(dir).birthtime.toISOString();
  const ytTitles = [...new Set(['youtube.txt', 'youtube.md', 'youtube-short.txt', 'out/youtube.txt', 'long/youtube-long.txt'].filter((n) => names.has(n)).flatMap((n) => titlesIn(readFileSync(join(dir, n), 'utf8'))))];
  const kind = names.has('cast.json') || /-duo$/.test(slug) ? 'duo' : 'reel';

  let duration = null;
  try {
    duration = JSON.parse(readFileSync(at('deliver-result.json'), 'utf8')).video?.duration ?? null;
  } catch {}
  const main = ['reel.mp4', 'out/reel.mp4', 'long/youtube-long.mp4'].find((n) => names.has(n)) ?? [...names].find((n) => !n.includes('/') && n.endsWith('.mp4') && !n.includes('no-music'));
  if (duration == null && main) duration = probe(join(dir, main))?.duration ?? null;

  const title = ytTitles[0] || heading(at('reel-plan.md')) || slug.replace(/-duo$/, '').replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const { channel, status } = placement(dir, id);
  const placed = { ...(channel ? { channel } : {}), ...(status ? { status } : {}) };
  return { slug, title, kind, createdAt, duration, ytTitles, ...placed, meta: { source: 'upload.mjs', input: readSmall(at('input.txt')) } };
}

// The path as given and as it really is (symlinks resolved), so either spelling can name the channel.
function spellings(p) {
  const abs = resolve(p).replace(/(.)\/+$/, '$1');
  let real = abs;
  try {
    real = realpathSync(abs);
  } catch {
    /* missing: push() says so */
  }
  return [...new Set([abs, real])];
}

// --dir pointed at <folder>/build (or deeper) uploads the run folder itself, so the reel keeps its folder name as its id.
function runDir(given) {
  for (const p of spellings(given)) {
    const m = p.match(PLACED);
    if (!m) continue;
    if (m[4]) log(`${given} is inside the run folder ${m[1]}; uploading the run folder`);
    return m[1];
  }
  return resolve(given);
}

// <brand>/<output|uploaded|rejected>/<folder> → which channel (Studio's PUT reads `channel`; the brand slug is the channel
// key), and whether it's posted (Studio only uses the status to fill a blank one). The folder's brand always wins.
function placement(dir, id) {
  const asked = String(args.brand || args.channel || key('STUDIO_CHANNEL') || key('REEL_BRAND') || '').trim() || null;
  for (const p of spellings(dir)) {
    const m = p.match(PLACED);
    if (!m) continue;
    if (asked && asked !== m[2] && (args.brand || args.channel)) log(`${id}: --brand says ${asked} but the folder is under ${m[2]}/; using ${m[2]}`);
    return { channel: m[2], status: STAGE_STATUS[m[3]] };
  }
  if (asked && CHANNEL_KEY.test(asked)) return { channel: asked, status: null };
  log('');
  log('WARNING ' + '='.repeat(100));
  log(`WARNING: ${id} WILL LAND IN REEL STUDIO WITH NO CHANNEL.`);
  log(`WARNING: ${dir} is not under <brand>/<output|uploaded|rejected>/<folder>, and no --brand, STUDIO_CHANNEL or REEL_BRAND was given.`);
  log('WARNING: move the folder to <brand>/output/ or re-run with --brand <slug>.');
  log('WARNING ' + '='.repeat(100));
  log('');
  return { channel: null, status: null };
}

// Titles from the formats youtube*.txt / .md have used: "Title: X", a TITLE banner or "# YouTube title" heading
// followed by the title, or a numbered list of options under a title heading.
function titlesIn(text) {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const inline = lines[i].match(/^\s*title\s*(?:\([^)]*\))?\s*:\s*(\S.*)$/i);
    if (inline) {
      out.push(clean(inline[1]));
      continue;
    }
    const bare = lines[i].replace(/[─#*]/g, '').trim();
    if (!/^(youtube\s+)?title\s*(\([^)]*\))?\s*:?$/i.test(bare)) continue;
    let j = i + 1;
    while (j < lines.length && !lines[j].trim()) j++;
    while (j < lines.length && lines[j].trim() && !/^[─#]/.test(lines[j].trim())) {
      out.push(clean(lines[j]));
      if (!/^\s*(\d+\.|-)\s/.test(lines[j])) break;
      j++;
    }
  }
  return out.filter((t) => t.length > 3 && t.length <= 110);
}

function clean(s) {
  return s.replace(/^\s*(\d+\.|-)\s*/, '').replace(/\*\*/g, '').replace(/\s*←.*$/, '').replace(/^["“]|["”]$/g, '').trim();
}

function heading(file) {
  const h = readSmall(file)?.match(/^#\s+(.+)$/m)?.[1];
  return h && !/plan|storyboard/i.test(h) ? h.trim() : null;
}

function readSmall(file) {
  try {
    return statSync(file).size < 20000 ? readFileSync(file, 'utf8').trim() : null;
  } catch {
    return null;
  }
}

async function uploadFile(id, f) {
  const type = TYPES[extname(f.rel).toLowerCase()] || 'application/octet-stream';
  log(`  ↑ ${f.rel} (${mb(f.size)})`);
  if (f.size <= SINGLE_MAX) {
    await api('PUT', `/api/reels/${enc(id)}/files?name=${enc(f.rel)}`, readFileSync(f.abs), type);
    return;
  }
  const fd = openSync(f.abs, 'r');
  try {
    let pos = 0;
    await multipart(id, f.rel, type, async function* () {
      while (pos < f.size) {
        const buf = Buffer.alloc(Math.min(PART, f.size - pos));
        readSync(fd, buf, 0, buf.length, pos);
        pos += buf.length;
        yield buf;
      }
    });
  } finally {
    closeSync(fd);
  }
}

// tar streams straight into multipart parts, so no temporary archive is written to disk.
async function uploadArchive(id, dir, work) {
  log(`  ↑ project.tar (${work.length} files, ${mb(work.reduce((s, f) => s + f.size, 0))})`);
  const bsd = run('tar', ['--version']).stdout.includes('bsdtar');
  const tar = spawn('tar', ['-cf', '-', ...(bsd ? ['--no-mac-metadata'] : []), '-C', dir, '-T', '-'], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, COPYFILE_DISABLE: '1' } });
  // Start reading tar's output now: multipart() awaits an API round trip before its first read, and by then a small
  // archive's process has exited and an unread stdout came back empty (project.tar uploaded as 0 bytes).
  const out = tar.stdout.pipe(new PassThrough({ highWaterMark: PART }));
  let stderr = '';
  tar.stderr.on('data', (d) => (stderr += d));
  const exited = new Promise((res) => tar.on('close', res));
  tar.stdin.end(work.map((f) => f.rel).join('\n') + '\n');

  const size = await multipart(id, 'project.tar', TYPES['.tar'], async function* () {
    let chunks = [];
    let held = 0;
    for await (const chunk of out) {
      chunks.push(chunk);
      held += chunk.length;
      while (held >= PART) {
        const all = Buffer.concat(chunks);
        yield all.subarray(0, PART);
        chunks = [all.subarray(PART)];
        held = all.length - PART;
      }
    }
    if (held) yield Buffer.concat(chunks);
  });
  const code = await exited;
  if (code !== 0) throw new Error(`tar failed (${code}): ${stderr.slice(0, 300)}`);
  return size;
}

async function multipart(id, name, type, parts) {
  const { uploadId } = await api('POST', `/api/reels/${enc(id)}/multipart?name=${enc(name)}&type=${enc(type)}`);
  const done = [];
  let size = 0;
  try {
    for await (const buf of parts()) {
      const n = done.length + 1;
      const part = await api('PUT', `/api/reels/${enc(id)}/multipart/${enc(uploadId)}/${n}?name=${enc(name)}`, buf, 'application/octet-stream');
      done.push({ partNumber: part.partNumber, etag: part.etag });
      size += buf.length;
      log(`    part ${n} (${mb(size)})`);
    }
    await api('POST', `/api/reels/${enc(id)}/multipart/${enc(uploadId)}/complete?name=${enc(name)}`, { parts: done, type });
    return size;
  } catch (err) {
    await api('DELETE', `/api/reels/${enc(id)}/multipart/${enc(uploadId)}?name=${enc(name)}`).catch(() => {});
    throw err;
  }
}

function removeEmptyDirs(dir, root) {
  for (const e of readdirSync(dir, { withFileTypes: true })) if (e.isDirectory()) removeEmptyDirs(join(dir, e.name), root);
  const left = readdirSync(dir).filter((n) => n !== '.DS_Store');
  if (!left.length && dir !== root) {
    if (existsSync(join(dir, '.DS_Store'))) unlinkSync(join(dir, '.DS_Store'));
    rmdirSync(dir);
  }
}

// ---- restore -------------------------------------------------------------------------------------

async function restore() {
  const id = String(args.id || fail('--id is required'));
  const to = resolve(String(args.to || join(key('REEL_BRAND') || 'output', 'output', id)));
  const { reel, files } = await api('GET', `/api/reels/${enc(id)}`);
  if (!reel) fail(`not on the server: ${id}`);
  ensureDir(to);
  let got = 0;
  for (const f of files) {
    const dest = join(to, f.name);
    if (f.name !== 'project.tar' && existsSync(dest) && statSync(dest).size === f.size) continue;
    log(`  ↓ ${f.name} (${mb(f.size)})`);
    ensureDir(join(dest, '..'));
    const res = await fetchWithRetry(`${BASE}/f/${enc(id)}/${f.name.split('/').map(enc).join('/')}`, { headers: { Authorization: `Bearer ${TOKEN}` } }, { retries: 2, timeoutMs: 30 * 60 * 1000 });
    if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${f.name}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
    got += f.size;
  }
  if (existsSync(join(to, 'project.tar'))) {
    const x = run('tar', ['-xf', 'project.tar'], { cwd: to });
    if (x.code !== 0) throw new Error(`tar -xf failed: ${x.stderr.slice(0, 300)}`);
    unlinkSync(join(to, 'project.tar'));
  }
  for (const name of STUDIO_TEXTS) if (existsSync(join(to, 'build', name)) && existsSync(join(to, name))) unlinkSync(join(to, name));
  return { ok: true, id, to, downloaded: mb(got) };
}

// ---- http ----------------------------------------------------------------------------------------

async function api(method, path, body, type) {
  const isJson = body !== undefined && !Buffer.isBuffer(body);
  const res = await fetchWithRetry(
    `${BASE}${path}`,
    {
      method,
      headers: { Authorization: `Bearer ${TOKEN}`, ...(body !== undefined ? { 'Content-Type': isJson ? 'application/json' : type } : {}) },
      body: isJson ? JSON.stringify(body) : body,
    },
    { retries: 3, timeoutMs: 15 * 60 * 1000 },
  );
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`${method} ${path}: HTTP ${res.status} ${text.slice(0, 160)}`);
  }
  if (!res.ok || json.ok === false) throw new Error(`${method} ${path}: ${json.reason || res.status}`);
  return json;
}

function enc(s) {
  return encodeURIComponent(s);
}

function mb(n) {
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

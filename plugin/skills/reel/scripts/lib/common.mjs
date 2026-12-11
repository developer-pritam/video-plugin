// Shared helpers for /reel scripts. Zero dependencies (Node 22+).
import { spawnSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const UA =
  process.env.REEL_USER_AGENT ||
  `reel-skill/0.1 (Instagram reel research tool; ${process.env.REEL_CONTACT || 'https://github.com/latent-spaces/brag'})`;

export const CONFIG_DIR = join(homedir(), '.config', 'reel');
// A Studio pack (the hosted service's plugin) keeps its settings here; its setup hook writes the file.
export const STUDIO_CONFIG_DIR = join(homedir(), '.config', 'studio');

// Load KEY=value lines, without overriding the real environment.
// Order (first wins): process env → ./.env and up to 6 parent dirs → ~/.config/studio/env → ~/.config/reel/env.
// Keep project .env files out of git (this repo's .gitignore already covers .env).
export function loadEnv() {
  const files = [];
  let dir = process.cwd();
  for (let i = 0; i < 7; i++) {
    files.push(join(dir, '.env'));
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  files.push(join(STUDIO_CONFIG_DIR, 'env'), join(CONFIG_DIR, 'env'));
  for (const file of files) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = line.match(/^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
      if (!m) continue;
      const value = m[2].replace(/^(['"])(.*)\1$/, '$2');
      if (value && !process.env[m[1]]) process.env[m[1]] = value;
    }
  }
}

export function key(name) {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : null;
}

// Where a vendor's API lives: <NAME>_API_BASE when set (a Studio pack points it at the service's proxy, which
// meters the call against the customer's plan and answers 402 when it's used up), else the vendor itself.
export function apiBase(name, dflt) {
  return (key(`${name}_API_BASE`) || dflt).replace(/\/+$/, '');
}

// The body of a 402 from the proxy, as one line for an error message.
export function quotaReason(text) {
  try {
    const j = JSON.parse(text);
    if (j.reason === 'quota_exceeded') return `your ${j.kind} allowance is used up (${j.used}/${j.limit}); it resets on ${String(j.resetsAt).slice(0, 10)}`;
  } catch {}
  return null;
}

// Minimal argv parser: positional args in `_`, `--flag value`, `--flag=value`, bare `--flag` → true.
export function parseArgs(argv = process.argv.slice(2)) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      out._.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    if (eq !== -1) {
      out[a.slice(2, eq)] = a.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
      out[a.slice(2)] = argv[++i];
    } else {
      out[a.slice(2)] = true;
    }
  }
  return out;
}

export const log = (...args) => console.error('[reel]', ...args);

// Every script ends by printing exactly one JSON line to stdout.
export function done(result) {
  process.stdout.write(JSON.stringify(result) + '\n');
  process.exit(0);
}

export function fail(reason, extra = {}) {
  process.stdout.write(JSON.stringify({ ok: false, reason, ...extra }) + '\n');
  process.exit(1);
}

export function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
  return dir;
}

export function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...opts });
  return { code: r.status ?? 1, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error };
}

export function hasCmd(cmd) {
  return run('which', [cmd]).code === 0;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The headless Chrome that Hyperframes downloads into the puppeteer cache (no extra install).
// REEL_CHROME overrides. Returns null when none is installed.
export function chromeBinary() {
  if (process.env.REEL_CHROME && existsSync(process.env.REEL_CHROME)) return process.env.REEL_CHROME;
  const base = join(homedir(), '.cache', 'puppeteer');
  const found = [];
  for (const dir of [join(base, 'chrome-headless-shell'), join(base, 'chrome')]) {
    if (!existsSync(dir)) continue;
    const r = run('find', [dir, '-maxdepth', '3', '-type', 'f', '-name', 'chrome-headless-shell', '-o', '-maxdepth', '4', '-type', 'f', '-name', 'Google Chrome for Testing']);
    for (const line of r.stdout.split('\n').filter(Boolean)) found.push(line);
  }
  // newest version directory last
  return found.sort().at(-1) || null;
}

export async function fetchWithRetry(url, opts = {}, { retries = 2, timeoutMs = 30000 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...opts,
        headers: { 'User-Agent': UA, ...(opts.headers || {}) },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status} for ${redact(url)}`);
        await sleep(800 * (attempt + 1));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      await sleep(800 * (attempt + 1));
    }
  }
  throw lastErr;
}

export async function fetchJson(url, opts = {}, retryOpts) {
  const res = await fetchWithRetry(url, opts, retryOpts);
  const text = await res.text();
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${redact(url)}: ${text.slice(0, 200)}`);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Non-JSON response from ${redact(url)}: ${text.slice(0, 120)}`);
  }
}

// Refuses files over maxBytes (default 400 MB) and never leaves a partial file behind.
export async function download(url, dest, opts = {}, { maxBytes = 400 * 1024 * 1024, timeoutMs = 300000 } = {}) {
  ensureDir(dirname(dest));
  const res = await fetchWithRetry(url, opts, { timeoutMs });
  if (!res.ok || !res.body) throw new Error(`Download failed (HTTP ${res.status}) for ${redact(url)}`);
  const len = Number(res.headers.get('content-length') || 0);
  if (len > maxBytes) {
    await res.body.cancel();
    throw new Error(`File too large (${Math.round(len / 1e6)} MB > ${Math.round(maxBytes / 1e6)} MB) at ${redact(url)}`);
  }
  try {
    await pipeline(Readable.fromWeb(res.body), createWriteStream(dest));
  } catch (err) {
    rmSync(dest, { force: true });
    throw err;
  }
  return dest;
}

// Hide API keys/tokens that providers expect in the query string.
export function redact(url) {
  return String(url).replace(/((?:key|api_key|access_token|token)=)[^&]+/gi, '$1***');
}

export function slugify(s, max = 60) {
  return String(s)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

export function probe(file) {
  const r = run('ffprobe', ['-v', 'error', '-show_format', '-show_streams', '-of', 'json', file]);
  if (r.code !== 0) return null;
  const j = JSON.parse(r.stdout);
  const v = (j.streams || []).find((s) => s.codec_type === 'video');
  const a = (j.streams || []).find((s) => s.codec_type === 'audio');
  return {
    duration: Number(j.format?.duration) || null,
    width: v?.width ?? null,
    height: v?.height ?? null,
    hasAudio: !!a,
    hasVideo: !!v,
    fps: v?.r_frame_rate ? evalFraction(v.r_frame_rate) : null,
  };
}

function evalFraction(f) {
  const [n, d] = String(f).split('/').map(Number);
  return d ? Math.round((n / d) * 100) / 100 : n;
}

// Resolve `npx hyperframes` once so every script uses the same CLI.
export function hyperframes(args, opts = {}) {
  return run('npx', ['-y', 'hyperframes', ...args], opts);
}

// Strip HTML tags and collapse whitespace (Wikimedia/SI metadata comes as HTML).
export function stripHtml(s) {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

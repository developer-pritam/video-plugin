#!/usr/bin/env node
// Generate the one-off hits a reel needs (boom on the punchline, whoosh on a whip, riser into a reveal)
// with ElevenLabs sound generation, cached so the same prompt is never paid for twice.
//
//   node sfx.mjs make --prompt "deep bass boom impact, short tail" --out out/media/sfx/boom.mp3 [--duration 2] [--influence 0.4] [--credits out/media/credits.json]
//   node sfx.mjs list     → what is already cached
//
// Why generate instead of downloading "meme sounds": the well-known clips (vine boom, airhorn stings,
// TV stabs) are almost always someone's copyright. Ripping them from YouTube breaks that platform's terms
// and gets reels muted or struck. A generated hit does the same job and is yours to post.
// The ElevenLabs key needs the `sound_generation` permission.
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve } from 'node:path';
import { CONFIG_DIR, apiBase, done, ensureDir, fail, fetchWithRetry, key, loadEnv, log, parseArgs, probe, run } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const CACHE = join(CONFIG_DIR, 'sfx-cache');

async function make() {
  const prompt = args.prompt && String(args.prompt);
  if (!prompt) fail('--prompt is required');
  const duration = Math.min(22, Math.max(0.5, Number(args.duration ?? 2)));
  const influence = Math.min(1, Math.max(0, Number(args.influence ?? 0.45)));
  const out = resolve(String(args.out || 'sfx.mp3'));
  ensureDir(dirname(out));
  mkdirSync(CACHE, { recursive: true });

  const id = createHash('sha256').update(`${prompt}|${duration}|${influence}`).digest('hex').slice(0, 16);
  const cached = join(CACHE, `${id}.mp3`);

  if (existsSync(cached)) {
    copyFileSync(cached, out);
    log(`cache hit for "${prompt.slice(0, 40)}…"`);
  } else {
    if (!key('ELEVENLABS_API_KEY')) {
      done({ ok: false, skipped: true, reason: 'no ELEVENLABS_API_KEY; use the bundled Kenney SFX or the HeyGen catalog via media-use' });
    }
    log(`generating "${prompt.slice(0, 50)}" (${duration}s)…`);
    const res = await fetchWithRetry(
      `${apiBase('ELEVENLABS', 'https://api.elevenlabs.io')}/v1/sound-generation`,
      {
        method: 'POST',
        headers: { 'xi-api-key': key('ELEVENLABS_API_KEY'), 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: prompt, duration_seconds: duration, prompt_influence: influence }),
      },
      { retries: 1, timeoutMs: 120000 },
    );
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok || buf[0] === 0x7b /* '{' */) {
      const msg = buf.toString('utf8').slice(0, 300);
      fail(`sound generation failed (HTTP ${res.status}): ${msg}${/sound_generation/.test(msg) ? ' — add the sound_generation permission to the key' : ''}`);
    }
    writeFileSync(cached, buf);
    copyFileSync(cached, out);
  }

  normalize(out);
  const info = probe(out);
  if (args.credits) {
    const file = resolve(String(args.credits));
    let list = [];
    try {
      list = JSON.parse(readFileSync(file, 'utf8'));
    } catch {}
    list = list.filter((c) => c.file !== basename(out));
    list.push({
      file: basename(out),
      type: 'audio',
      source: 'elevenlabs-sound-generation',
      title: `Generated SFX: ${prompt.slice(0, 80)}`,
      license: 'Generated output (ElevenLabs terms)',
      licenseClass: 'ai',
      attribution: null,
      attributionRequired: false,
      aiGenerated: true,
      duration: info?.duration,
      fetchedAt: new Date().toISOString(),
    });
    ensureDir(dirname(file));
    writeFileSync(file, JSON.stringify(list, null, 2));
  }
  done({ ok: true, file: out, cached: existsSync(cached), duration: info?.duration, prompt });
}


// Generated sounds come back at wildly different levels (measured: -0.4 dB to -18 dB peak) and often
// with leading silence, which would make the hit land late. Trim the head and peak-normalize so one
// volume setting in the composition behaves the same for every sound.
function normalize(file) {
  const meas = run('ffmpeg', ['-v', 'info', '-i', file, '-af', 'volumedetect', '-f', 'null', '-']);
  const peak = Number((meas.stderr.match(/max_volume:\s*(-?[\d.]+) dB/) || [])[1]);
  const gain = Number.isFinite(peak) ? Math.min(24, -1 - peak) : 0;
  const tmp = file.replace(/(\.[a-z0-9]+)$/i, '.norm$1');
  const filters = `silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.01,volume=${gain.toFixed(2)}dB`;
  const r = run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-af', filters, tmp]);
  if (r.code === 0) {
    copyFileSync(tmp, file);
    rmSync(tmp, { force: true });
    log(`normalized: peak ${peak} dB → -1 dB (gain ${gain.toFixed(1)} dB), leading silence trimmed`);
  }
}

function list() {
  const files = existsSync(CACHE) ? readdirSync(CACHE).filter((f) => f.endsWith('.mp3')) : [];
  done({ ok: true, cache: CACHE, count: files.length, files });
}

try {
  if (args._[0] === 'make') await make();
  else if (args._[0] === 'list') list();
  else fail('usage: sfx.mjs <make|list> --prompt "…" --out file.mp3 [--duration 2] [--credits credits.json]');
} catch (err) {
  fail(err.message);
}

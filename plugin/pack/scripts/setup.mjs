#!/usr/bin/env node
// The Studio pack's session hook. Runs at the start of every Claude Code session (hooks/hooks.json) and never fails it:
//   1. keeps ~/.config/studio/env in step with the plugin's user config (the API token Claude Code stores for us),
//      so the reel scripts find STUDIO_URL, the key and the proxy bases through loadEnv();
//   2. pulls the brand kits into $CLAUDE_PLUGIN_DATA/brand (the live copy; the zip's copy is the fallback), printing a
//      line per changed file so Claude knows what moved;
//   3. optional shared-memory sync when the user turned it on.
//
//   node setup.mjs --hook session     (the hook)
//   node setup.mjs --write-env        (just the env file; the installer uses it)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { key, loadEnv, parseArgs } from '../../skills/reel/scripts/lib/common.mjs';

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = parseArgs();
const CONFIG = join(homedir(), '.config', 'studio');
const ENV_FILE = join(CONFIG, 'env');
const DATA = process.env.CLAUDE_PLUGIN_DATA || join(homedir(), '.claude', 'plugins', 'data', 'studio');

function pack() {
  try {
    return JSON.parse(readFileSync(join(PLUGIN_ROOT, 'pack.json'), 'utf8'));
  } catch {
    return {};
  }
}

function currentEnv() {
  const out = {};
  if (!existsSync(ENV_FILE)) return out;
  for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

// STUDIO_URL and the proxy bases come from the pack; the token from Claude Code's config (or stays as it was).
function writeEnv() {
  const p = pack();
  const cur = currentEnv();
  const token = process.env.CLAUDE_PLUGIN_OPTION_API_TOKEN || cur.STUDIO_TOKEN || '';
  if (!p.url) return { ok: false, reason: 'pack.json has no url' };
  const next = {
    STUDIO_URL: p.url,
    STUDIO_TOKEN: token,
    STUDIO_INSIGHTS_KEY: token,
    ELEVENLABS_API_BASE: `${p.url}/v1/elevenlabs`,
    ELEVENLABS_API_KEY: token,
    FAL_API_BASE: `${p.url}/v1/fal`,
    FAL_KEY: token,
    REEL_BRAND_ROOT: join(DATA, 'brand'),
    REEL_BRAND: p.defaultBrand || cur.REEL_BRAND || '',
    MEMORY_HOST: cur.MEMORY_HOST || require_hostname(),
  };
  for (const [k, v] of Object.entries(cur)) if (!(k in next)) next[k] = v; // keep anything the user added
  const text = `# Written by the Studio pack (${p.name ?? 'studio'}); edit STUDIO_TOKEN only if you rotated your key.\n` + Object.entries(next).map(([k, v]) => `${k}=${v}`).join('\n') + '\n';
  mkdirSync(CONFIG, { recursive: true });
  writeFileSync(ENV_FILE, text, { mode: 0o600 });
  return { ok: true, file: ENV_FILE, hasToken: !!token };
}

function require_hostname() {
  try {
    return spawnSync('hostname', ['-s'], { encoding: 'utf8' }).stdout.trim() || 'mac';
  } catch {
    return 'mac';
  }
}

function run(script, extra) {
  const r = spawnSync(process.execPath, [join(PLUGIN_ROOT, 'pack', 'scripts', script), ...extra], { encoding: 'utf8', timeout: 25000 });
  return (r.stdout || '').trim().split('\n').pop() || '';
}

if (args['write-env'] || args.hook === 'session') {
  // Started by the Reel Studio agent on a linked computer: it hands over the address, the token and the proxy bases
  // in the environment, so there is no file to write and no token to ask for.
  const handed = !!(process.env.STUDIO_URL && process.env.STUDIO_TOKEN) && !args['write-env'];
  const env = handed ? { ok: true, hasToken: true } : writeEnv();
  if (args['write-env']) {
    console.log(JSON.stringify(env));
    process.exit(0);
  }
  loadEnv();
  const lines = [];
  if (!env.ok || !env.hasToken) lines.push(`Studio pack: no API token yet. Run: claude plugin configure studio --values-stdin <<< '{"api_token":"rs_live_…"}' (from ${pack().url ?? 'the Studio settings page'}).`);
  else {
    try {
      const r = JSON.parse(run('brand-sync.mjs', ['pull', '--to', process.env.REEL_BRAND_ROOT || join(DATA, 'brand')]));
      if (r.ok && r.changed?.length) lines.push(`Brand kit changed: ${r.changed.join(', ')}`);
      else if (!r.ok) lines.push(`Studio pack: brand sync failed (${r.reason})`);
    } catch {}
    if ((process.env.CLAUDE_PLUGIN_OPTION_MEMORY_SYNC || key('STUDIO_MEMORY_SYNC')) === 'true') {
      try {
        const r = run('memory-sync.mjs', ['--hook', 'session']);
        if (r) lines.push(r);
      } catch {}
    }
  }
  if (lines.length) console.log(lines.join('\n'));
}

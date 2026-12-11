#!/usr/bin/env node
// Keep this machine's Claude memory in step with Reel Studio, so every computer linked to a workspace works from one
// memory and the workspace sees it on Studio's Memory page. The pack's copy of channels/tools/memory-sync.mjs: the
// same sync, for the project Claude Code is running in rather than the plugin repo.
//
//   node memory-sync.mjs              two-way sync, one JSON line
//   node memory-sync.mjs --dry-run    what a sync would do; changes nothing
//   node memory-sync.mjs --hook session|stop   run from .claude/settings.local.json (below)
//
// Memory folder: ~/.claude/projects/<this repo's path, non-alphanumerics → '-'>/memory (MEMORY_DIR overrides).
// Machine name: MEMORY_HOST, else the hostname. Needs STUDIO_URL + STUDIO_TOKEN (.env); without them it does nothing.
//
// memory-sync.json, next to the memory folder, remembers each file's sha at the last sync, so:
//   - changed on one side only → that side wins, deletes included
//   - changed on both → MEMORY.md merges entry by entry (each "- [..](file.md)" line is one entry); any other file
//     keeps the newer version; the older one is not lost (Studio keeps it in history, or it goes to memory-trash/)
// A file deleted on the other machine is moved to memory-trash/ next to the memory folder, never deleted.
//
// Hooks: session start → sync, and print what came in from the other machine (Claude reads it as context);
// stop (end of every turn) → sync only when a local memory file changed since the last sync, so quiet turns cost nothing.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { key, loadEnv, parseArgs } from '../../skills/reel/scripts/lib/common.mjs';

// The project Claude Code is working in: its memory folder is named after that path.
const ROOT = resolve(process.env.CLAUDE_PROJECT_DIR || process.cwd());
loadEnv();
const args = parseArgs();
const HOOK = args.hook ? String(args.hook) : null;
const DRY = !!args['dry-run'];
const DIR = resolve(key('MEMORY_DIR') || join(homedir(), '.claude', 'projects', ROOT.replace(/[^A-Za-z0-9]/g, '-'), 'memory'));
const STATE = join(dirname(DIR), 'memory-sync.json');
const TRASH = join(dirname(DIR), 'memory-trash');
const BASE = (key('STUDIO_URL') || '').replace(/\/+$/, '');
const TOKEN = key('STUDIO_TOKEN');
const HOST = key('MEMORY_HOST') || hostname().split('.')[0];
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.md$/;
const INDEX = 'MEMORY.md';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

function readLocal() {
  const files = new Map();
  if (!existsSync(DIR)) return files;
  for (const name of readdirSync(DIR)) {
    if (!NAME.test(name)) continue;
    const path = join(DIR, name);
    const body = readFileSync(path, 'utf8');
    files.set(name, { body, sha: sha(body), mtime: statSync(path).mtime.toISOString() });
  }
  return files;
}

function readState() {
  try {
    const s = JSON.parse(readFileSync(STATE, 'utf8'));
    return { base: s.base || {}, index: s.index || '' };
  } catch {
    return { base: {}, index: '' };
  }
}

async function api(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 409) throw new Error(`${method} ${path}: HTTP ${res.status}${json.reason ? ` (${json.reason})` : ''}`);
  return { status: res.status, ...json };
}

// MEMORY.md, three ways: one entry per line, keyed by the file it links to, so an edited hook is the same entry.
// Both sides keep their additions; an entry one side deleted goes, unless the other side changed it.
const entryKey = (line) => /\]\(([^)]+\.md)\)/.exec(line)?.[1] ?? line;
function mergeIndex(baseBody, mine, theirs) {
  const parse = (s) => new Map(s.split('\n').filter((l) => l.trim()).map((l) => [entryKey(l), l]));
  const b = parse(baseBody);
  const l = parse(mine);
  const r = parse(theirs);
  const out = [];
  for (const k of [...r.keys(), ...[...l.keys()].filter((k) => !r.has(k))]) {
    if (l.has(k) && r.has(k)) out.push(l.get(k) !== b.get(k) ? l.get(k) : r.get(k));
    else if (r.has(k)) (!b.has(k) || r.get(k) !== b.get(k)) && out.push(r.get(k));
    else (!b.has(k) || l.get(k) !== b.get(k)) && out.push(l.get(k));
  }
  return out.join('\n') + '\n';
}

function writeLocal(name, body) {
  if (DRY) return;
  mkdirSync(DIR, { recursive: true });
  writeFileSync(join(DIR, name), body);
}

function trashLocal(name) {
  if (DRY || !existsSync(join(DIR, name))) return;
  mkdirSync(TRASH, { recursive: true });
  renameSync(join(DIR, name), join(TRASH, `${stamp()}-${name}`));
}

async function push(name, body, remote) {
  if (DRY) return true;
  const r = body === null
    ? await api('DELETE', `/api/memory/${encodeURIComponent(name)}?base=${remote.sha}&by=${encodeURIComponent(HOST)}`)
    : await api('PUT', `/api/memory/${encodeURIComponent(name)}`, { body, base: remote?.sha ?? null, by: HOST });
  return r.ok; // false = someone wrote it in between; the next sync picks it up
}

async function sync() {
  const state = readState();
  const local = readLocal();
  const remote = new Map((await api('GET', '/api/memory?body=1')).memories.map((m) => [m.name, m]));
  const base = { ...state.base };
  let index = state.index;
  const out = { pulled: [], pushed: [], merged: [], conflicts: [], trashed: [], retry: [], same: 0 };

  for (const name of [...new Set([...local.keys(), ...remote.keys(), ...Object.keys(state.base)])].sort()) {
    const L = local.get(name) ?? null;
    const R = remote.get(name) ?? null;
    const live = R && !R.deleted ? R : null;
    const B = state.base[name] ?? null;
    const agreed = (s) => {
      if (s) base[name] = s;
      else delete base[name];
      if (name === INDEX) index = s ? (local.get(INDEX)?.sha === s ? local.get(INDEX).body : live?.body ?? '') : '';
    };

    if ((L?.sha ?? null) === (live?.sha ?? null)) {
      agreed(L?.sha ?? null);
      out.same++;
      continue;
    }
    const mineChanged = (L?.sha ?? null) !== B;
    const theirsChanged = (live?.sha ?? null) !== B;

    if (!mineChanged) {
      // Only the other machine changed it: take theirs.
      if (live) {
        writeLocal(name, live.body);
        out.pulled.push({ name, by: live.updated_by });
      } else {
        trashLocal(name);
        out.trashed.push({ name, by: R?.updated_by });
      }
      base[name] = live?.sha;
      if (!live) delete base[name];
      if (name === INDEX) index = live?.body ?? '';
      continue;
    }
    if (!theirsChanged) {
      // Only this machine changed it: send ours (a deletion too; `live` exists, or the two would match above).
      if (await push(name, L ? L.body : null, R)) {
        out.pushed.push(name);
        agreed(L?.sha ?? null);
        if (name === INDEX && L) index = L.body;
      } else out.retry.push(name);
      continue;
    }

    // Changed on both since the last sync.
    if (name === INDEX && L && live) {
      const merged = mergeIndex(state.index, L.body, live.body);
      if (await push(name, merged, R)) {
        writeLocal(name, merged);
        out.merged.push(name);
        base[name] = sha(merged);
        index = merged;
      } else out.retry.push(name);
    } else if (live && (!L || live.updated_at > L.mtime)) {
      // Theirs is newer, or this machine deleted what they edited: take theirs; ours goes to memory-trash/.
      if (L) trashLocal(name);
      writeLocal(name, live.body);
      out.conflicts.push({ name, kept: live.updated_by, setAside: L ? `memory-trash/ (${HOST})` : null });
      base[name] = live.sha;
      if (name === INDEX) index = live.body;
    } else if (await push(name, L.body, R)) {
      // Ours is newer: send it; Studio moves theirs to memory_history.
      out.conflicts.push({ name, kept: HOST, setAside: R && !R.deleted ? `Studio history (${R.updated_by})` : null });
      agreed(L.sha);
      if (name === INDEX) index = L.body;
    } else out.retry.push(name);
  }

  if (!DRY) writeFileSync(STATE, JSON.stringify({ host: HOST, at: new Date().toISOString(), base, index }, null, 1));
  return out;
}

// What the other machine sent, as a line Claude can act on at session start.
function sessionNote(out, local) {
  const describe = (name) => /^description:\s*"?(.*?)"?\s*$/m.exec(local.get(name)?.body ?? '')?.[1];
  const parts = [];
  const pulled = out.pulled.filter((p) => p.name !== INDEX);
  if (pulled.length) parts.push(`new or updated from ${[...new Set(pulled.map((p) => p.by))].join('/')}: ${pulled.map((p) => `${p.name}${describe(p.name) ? ` (${describe(p.name)})` : ''}`).join('; ')}`);
  if (out.trashed.length) parts.push(`deleted on the other machine: ${out.trashed.map((t) => t.name).join(', ')}`);
  if (out.conflicts.length) parts.push(`edited on both machines: ${out.conflicts.map((c) => `${c.name} (kept ${c.kept}'s)`).join(', ')}`);
  if (!parts.length) return '';
  return `Shared memory (Reel Studio) changed since your last session — ${parts.join(' · ')}. Read those files in ${DIR} before relying on what MEMORY.md says about them.`;
}

try {
  if (!BASE || !TOKEN) {
    if (HOOK) process.exit(0);
    console.log(JSON.stringify({ ok: true, skipped: true, reason: 'STUDIO_URL / STUDIO_TOKEN not set' }));
    process.exit(0);
  }
  if (HOOK === 'stop') {
    // Nothing written here since the last sync → no network call.
    const { base } = readState();
    const local = readLocal();
    const changed = local.size !== Object.keys(base).length || [...local].some(([n, f]) => base[n] !== f.sha);
    if (!changed) process.exit(0);
  }
  const out = await sync();
  if (HOOK === 'session') {
    const note = sessionNote(out, readLocal());
    if (note) console.log(note);
  } else if (!HOOK) {
    console.log(JSON.stringify({ ok: true, host: HOST, dir: DIR, dryRun: DRY || undefined, ...out }));
  }
} catch (err) {
  // A hook must never break the session; report and move on.
  if (HOOK) process.stderr.write(`memory-sync: ${err.message}\n`);
  else console.log(JSON.stringify({ ok: false, reason: err.message }));
  process.exit(0);
}

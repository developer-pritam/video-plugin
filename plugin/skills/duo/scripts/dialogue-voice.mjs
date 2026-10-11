#!/usr/bin/env node
// Two voices, one timeline. Synthesizes each turn with its speaker's voice (via /reel's voice.mjs),
// trims the clips, and joins them with short conversational gaps.
//
//   node dialogue-voice.mjs synth --script out/script.txt --out-dir out/voice [--cast out/cast.json]
//        [--provider auto|elevenlabs|kokoro] [--gap 0.25] [--tempo 1.1] [--lang en]
//
// Writes to --out-dir:
//   voice.wav     the whole conversation, 48 kHz mono
//   words.json    [{ id, text, start, end, scene, speaker }]        (script spelling, voice timing)
//   timing.json   { duration, scenes: [{ id, speaker, start, end, … }] }
//   turns.json    [{ id, speaker, start, end, speechStart, speechEnd, text }]
//   turns/tNN/    per-turn clip + its own timings (cached: unchanged turns are not re-synthesized)
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { round, sceneTiming } from '../../reel/scripts/lib/align.mjs';
import { done, ensureDir, fail, key, loadEnv, log, parseArgs, probe, run } from '../../reel/scripts/lib/common.mjs';
import { groupTurns, isInterjection, parseDialogue } from './lib/dialogue.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const VOICE_MJS = join(HERE, '..', '..', 'reel', 'scripts', 'voice.mjs');
const DEFAULT_CAST = {
  A: { name: 'Sage', role: 'explainer', character: 'sage', voice: { kokoro: 'af_heart' } },
  B: { name: 'Pip', role: 'asker', character: 'pip', voice: { kokoro: 'am_michael' } },
};

loadEnv();
const args = parseArgs();
const outDir = resolve(String(args['out-dir'] || 'voice'));
const warnings = [];

try {
  if (args._[0] !== 'synth') fail('usage: dialogue-voice.mjs synth --script script.txt --out-dir voice/ [--cast cast.json] [--provider auto|elevenlabs|kokoro] [--gap 0.25] [--tempo 1]');
  synth();
} catch (err) {
  fail(err.message);
}

function synth() {
  if (!args.script) fail('--script is required');
  const scenes = parseDialogue(readFileSync(resolve(String(args.script)), 'utf8'));
  const cast = loadCast();
  const turns = groupTurns(scenes);
  const gap = Number(args.gap ?? 0.25);
  ensureDir(join(outDir, 'turns'));

  const clips = turns.map((turn) => synthTurn(turn, cast[turn.speaker]));

  // Lay the clips end to end: trimmed speech, then a gap sized to the next turn.
  const parts = [];
  const words = [];
  const turnsOut = [];
  let cursor = 0;
  clips.forEach((clip, k) => {
    const turn = turns[k];
    if (k > 0) {
      const g = isInterjection(turn.scenes[0].text) ? Math.min(gap, 0.12) : gap;
      parts.push({ silence: g });
      cursor += g;
    }
    parts.push({ file: clip.wav, from: clip.from, to: clip.to });
    const offset = cursor - clip.from;
    for (const w of clip.words) {
      words.push({ text: w.text, start: round(w.start + offset), end: round(w.end + offset), scene: w.scene, speaker: turn.speaker });
    }
    turnsOut.push({
      id: turn.id,
      speaker: turn.speaker,
      scenes: turn.scenes.map((s) => s.id),
      speechStart: round(clip.words[0].start + offset),
      speechEnd: round(clip.words.at(-1).end + offset),
      text: turn.scenes.map((s) => s.text).join(' '),
    });
    cursor += clip.to - clip.from;
  });

  const wav = join(outDir, 'voice.wav');
  concat(parts, wav);
  const audioDuration = probe(wav)?.duration ?? cursor;
  const wordsOut = words.map((w, i) => ({ id: `w${i}`, ...w }));
  const timing = sceneTiming(scenes, wordsOut, audioDuration, { tail: Number(args.tail ?? 0.5) });
  timing.scenes.forEach((s, i) => (s.speaker = scenes[i].speaker));
  // A turn's window runs from its first scene's start to its last scene's end (cuts land in the gaps).
  for (const t of turnsOut) {
    const own = timing.scenes.filter((s) => t.scenes.includes(s.id));
    t.start = own[0].start;
    t.end = own.at(-1).end;
  }

  const providers = [...new Set(clips.map((c) => c.provider))];
  writeFileSync(join(outDir, 'words.json'), JSON.stringify(wordsOut, null, 2));
  writeFileSync(join(outDir, 'turns.json'), JSON.stringify(turnsOut, null, 2));
  writeFileSync(
    join(outDir, 'timing.json'),
    JSON.stringify({ provider: providers.join('+'), voices: Object.fromEntries(clips.map((c, k) => [turns[k].speaker, c.voice])), audioDuration, ...timing }, null, 2),
  );
  const matchRatio = Math.min(...clips.map((c) => c.matchRatio ?? 1));
  if (matchRatio < 0.8) warnings.push(`a turn matched only ${Math.round(matchRatio * 100)}% of its words; check names/numbers in the audio`);
  done({
    ok: true,
    provider: providers.join('+'),
    duration: timing.duration,
    turns: turnsOut.map((t) => ({ id: t.id, speaker: t.speaker, start: t.start, end: t.end, words: wordsOut.filter((w) => t.scenes.includes(w.scene)).length })),
    words: wordsOut.length,
    matchRatio: round(matchRatio, 2),
    files: { voice: wav, words: join(outDir, 'words.json'), timing: join(outDir, 'timing.json'), turns: join(outDir, 'turns.json') },
    warnings,
  });
}

function loadCast() {
  if (!args.cast) return DEFAULT_CAST;
  const cast = JSON.parse(readFileSync(resolve(String(args.cast)), 'utf8'));
  for (const sp of ['A', 'B']) cast[sp] = { ...DEFAULT_CAST[sp], ...cast[sp], voice: { ...DEFAULT_CAST[sp].voice, ...(cast[sp]?.voice || {}) } };
  return cast;
}

// Which provider and voice id this speaker gets. ElevenLabs only when a key exists and the cast names a voice.
function pickVoice(member) {
  const requested = String(args.provider || 'auto');
  const eleven = member.voice.elevenlabs;
  if (requested === 'elevenlabs') {
    if (!eleven) fail(`cast member ${member.name} has no voice.elevenlabs id`);
    return { provider: 'elevenlabs', voice: eleven };
  }
  if (requested === 'auto' && eleven && key('ELEVENLABS_API_KEY')) return { provider: 'elevenlabs', voice: eleven };
  return { provider: 'kokoro', voice: member.voice.kokoro };
}

function synthTurn(turn, member) {
  const dir = join(outDir, 'turns', `${turn.id}-${turn.speaker}`);
  ensureDir(dir);
  // Local scene numbering inside the clip; mapped back to the global ids afterwards.
  const script = turn.scenes.map((s, i) => `[s${i + 1}] ${s.text}`).join('\n') + '\n';
  const { provider, voice } = pickVoice(member);
  const extra = ['speed', 'stability', 'style', 'model', 'lang', 'tempo'].flatMap((k) => (args[k] != null ? [`--${k}`, String(args[k])] : []));
  const hash = createHash('sha1').update(JSON.stringify({ script, provider, voice, extra })).digest('hex').slice(0, 12);
  const hashFile = join(dir, 'hash');
  const cached = existsSync(hashFile) && readFileSync(hashFile, 'utf8').trim() === hash && existsSync(join(dir, 'words.json'));

  let result = null;
  if (cached) {
    log(`${turn.id} (${turn.speaker}) cached`);
  } else {
    writeFileSync(join(dir, 'script.txt'), script);
    log(`${turn.id} (${turn.speaker}, ${provider} ${voice}): ${script.trim().slice(0, 70)}`);
    const r = run('node', [VOICE_MJS, 'synth', '--script', join(dir, 'script.txt'), '--out-dir', dir, '--provider', provider, '--voice', voice, '--tail', '0', ...extra]);
    const line = r.stdout.trim().split('\n').pop() || '{}';
    try {
      result = JSON.parse(line);
    } catch {}
    if (!result?.ok) throw new Error(`voice for ${turn.id} failed: ${result?.reason || r.stderr.slice(-300)}`);
    for (const w of result.warnings || []) warnings.push(`${turn.id}: ${w}`);
    writeFileSync(hashFile, hash);
  }

  const local = JSON.parse(readFileSync(join(dir, 'words.json'), 'utf8'));
  const words = local.map((w) => ({ ...w, scene: turn.scenes[Number(w.scene.slice(1)) - 1].id }));
  const wav = join(dir, 'voice.wav');
  const dur = probe(wav)?.duration ?? words.at(-1).end;
  // Trim the synth's own lead-in and tail so the conversation's gaps are ours, not the TTS engine's.
  // The tail is cut where the audio actually goes quiet: eleven_v3 alignment can end ~0.8s early after a
  // [pause] tag, and cutting at the aligned end chopped "-forest" off "rainforest" (amazon-no-bridges run).
  const from = Math.max(0, words[0].start - 0.06);
  const to = Math.min(dur, Math.max(words.at(-1).end, speechEndOf(wav, dur)) + 0.14);
  const timing = JSON.parse(readFileSync(join(dir, 'timing.json'), 'utf8'));
  return { wav, words, from, to, provider: timing.provider || provider, voice, matchRatio: result?.matchRatio };
}

// Start of the clip's trailing silence (the last silence that runs to the end of the file), or its duration.
function speechEndOf(wav, dur) {
  const r = run('ffmpeg', ['-v', 'info', '-i', wav, '-af', 'silencedetect=noise=-40dB:d=0.15', '-f', 'null', '-']);
  const log = `${r.stderr || ''}${r.stdout || ''}`;
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const last = starts.at(-1);
  if (last == null) return dur;
  const closed = ends.length === starts.length ? ends.at(-1) : null;
  return closed == null || closed >= dur - 0.05 ? last : dur;
}

function concat(parts, out) {
  const inputs = [];
  const labels = [];
  let n = 0;
  for (const p of parts) {
    if (p.silence) {
      inputs.push('-f', 'lavfi', '-t', String(p.silence), '-i', 'anullsrc=r=48000:cl=mono');
    } else {
      inputs.push('-ss', String(round(p.from)), '-t', String(round(p.to - p.from)), '-i', p.file);
    }
    labels.push(`[${n++}:a]`);
  }
  const filter = `${labels.map((l, i) => `${l}aresample=48000,aformat=channel_layouts=mono[a${i}]`).join(';')};${labels.map((_, i) => `[a${i}]`).join('')}concat=n=${labels.length}:v=0:a=1[out]`;
  const r = run('ffmpeg', ['-y', '-v', 'error', ...inputs, '-filter_complex', filter, '-map', '[out]', '-ar', '48000', '-ac', '1', out]);
  if (r.code !== 0) throw new Error(`ffmpeg concat failed: ${r.stderr.slice(-300)}`);
}

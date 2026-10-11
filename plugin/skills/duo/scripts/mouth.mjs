#!/usr/bin/env node
// Lip-sync track for /duo characters.
//
//   node mouth.mjs --voice out/voice [--fps 30] [--out out/voice/mouth.json]
//
// Reads voice.wav, words.json, turns.json from --voice. For every frame it picks one of five mouth shapes
// for the speaker — rest, mbp (lips pressed), ee (wide/teeth), aa (open), oh (round) — from the letters of
// the word being spoken, gated by the audio's loudness so quiet frames close the mouth. The listener stays at rest.
//
// Output: { fps, duration, A: [{t, shape}], B: [...],            change events only
//           questions: [{speaker, start, end}],                    spans of sentences that end in "?"
//           sentenceEnds: [{speaker, t}],                          where the listener can nod
//           expressions: [{speaker, t, tag}] }                     leading [tags] of each scene
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { done, fail, parseArgs, run } from '../../reel/scripts/lib/common.mjs';

const args = parseArgs();
const dir = resolve(String(args.voice || 'voice'));
const fps = Number(args.fps || 30);
const RATE = 16000;
const MIN_HOLD = 2; // frames; shorter runs flicker

try {
  const words = JSON.parse(readFileSync(join(dir, 'words.json'), 'utf8'));
  const turns = JSON.parse(readFileSync(join(dir, 'turns.json'), 'utf8'));
  const timing = JSON.parse(readFileSync(join(dir, 'timing.json'), 'utf8'));
  const rms = loudness(join(dir, 'voice.wav'));
  const frames = Math.ceil(timing.duration * fps);
  const gate = threshold(rms, words);

  const tracks = { A: [], B: [] };
  for (const sp of ['A', 'B']) {
    const own = words.filter((w) => w.speaker === sp);
    const seq = [];
    let wi = 0;
    for (let f = 0; f < frames; f++) {
      const t = (f + 0.5) / fps;
      while (wi < own.length && own[wi].end <= t) wi++;
      const w = own[wi];
      let shape = 'rest';
      if (w && w.start <= t) {
        shape = shapeAt(w, (t - w.start) / Math.max(0.04, w.end - w.start));
        if ((rms[f] ?? 0) < gate) shape = shape === 'mbp' ? 'mbp' : 'rest';
      } else if (w && wi > 0 && t - own[wi - 1].end < 0.07 && w.start - t < 0.07) {
        shape = seq.at(-1) || 'rest'; // hold through tiny inter-word gaps instead of snapping shut
      }
      seq.push(shape);
    }
    tracks[sp] = toEvents(smooth(seq));
  }

  const questions = [];
  const sentenceEnds = [];
  let sentenceStart = null;
  words.forEach((w, i) => {
    if (sentenceStart == null || words[i - 1]?.speaker !== w.speaker) sentenceStart = w.start;
    if (/[.?!…]["”')]*$/.test(w.text) || words[i + 1]?.speaker !== w.speaker) {
      sentenceEnds.push({ speaker: w.speaker, t: w.end });
      if (/\?["”')]*$/.test(w.text)) questions.push({ speaker: w.speaker, start: sentenceStart, end: w.end });
      sentenceStart = null;
    }
  });

  const expressions = [];
  for (const s of timing.scenes) {
    const tags = (s.text.match(/^(\s*\[[^\]]*\]\s*)+/)?.[0].match(/\[([^\]]*)\]/g) || []).map((x) => x.slice(1, -1).trim().toLowerCase());
    for (const tag of tags) expressions.push({ speaker: s.speaker, t: s.speechStart, tag });
  }

  const out = resolve(String(args.out || join(dir, 'mouth.json')));
  writeFileSync(out, JSON.stringify({ fps, duration: timing.duration, A: tracks.A, B: tracks.B, turns: turns.map(({ id, speaker, speechStart, speechEnd }) => ({ id, speaker, speechStart, speechEnd })), questions, sentenceEnds, expressions }, null, 1));
  done({ ok: true, file: out, frames, changes: { A: tracks.A.length, B: tracks.B.length }, questions: questions.length, expressions: expressions.length });
} catch (err) {
  fail(err.message);
}

// Per-frame RMS of the mono voice track.
function loudness(wav) {
  const r = run('ffmpeg', ['-v', 'error', '-i', wav, '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], { encoding: 'buffer', maxBuffer: 1 << 30 });
  if (r.code !== 0) throw new Error(`ffmpeg decode failed: ${String(r.stderr).slice(-200)}`);
  const buf = Buffer.isBuffer(r.stdout) ? r.stdout : Buffer.from(r.stdout, 'binary');
  const samples = new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2));
  const per = Math.round(RATE / fps);
  const out = [];
  for (let i = 0; i < samples.length; i += per) {
    let sum = 0;
    const end = Math.min(samples.length, i + per);
    for (let j = i; j < end; j++) sum += (samples[j] / 32768) ** 2;
    out.push(Math.sqrt(sum / Math.max(1, end - i)));
  }
  return out;
}

// Mouth closes below ~18% of the typical speaking level.
function threshold(rms, words) {
  const speaking = [];
  for (const w of words) for (let f = Math.floor(w.start * fps); f < Math.ceil(w.end * fps); f++) if (rms[f] != null) speaking.push(rms[f]);
  speaking.sort((a, b) => a - b);
  const typical = speaking[Math.floor(speaking.length * 0.6)] || 0.05;
  return typical * 0.18;
}

// Letters → a short run of shapes spread across the word. Consonants other than m/b/p/f/v ride the vowels.
function shapeAt(word, progress) {
  const letters = word.text.toLowerCase().replace(/[^a-z]/g, '');
  const seq = [];
  for (let i = 0; i < letters.length; i++) {
    const c = letters[i];
    let s = null;
    if ('mbp'.includes(c)) s = 'mbp';
    else if ('ou'.includes(c) || c === 'w') s = 'oh';
    else if (c === 'a') s = 'aa';
    else if ('eiy'.includes(c)) s = 'ee';
    else if ('fv'.includes(c)) s = 'ee';
    if (s && s !== seq.at(-1)) seq.push(s);
  }
  if (!seq.length) seq.push(letters.length ? 'ee' : 'aa'); // digits, "hmm" → a generic open
  return seq[Math.min(seq.length - 1, Math.floor(Math.max(0, Math.min(0.999, progress)) * seq.length))];
}

// Merge runs shorter than MIN_HOLD frames into their neighbour.
function smooth(seq) {
  const out = seq.slice();
  for (let pass = 0; pass < 2; pass++) {
    let i = 0;
    while (i < out.length) {
      let j = i;
      while (j < out.length && out[j] === out[i]) j++;
      if (j - i < MIN_HOLD && i > 0) for (let k = i; k < j; k++) out[k] = out[i - 1];
      i = j;
    }
  }
  return out;
}

function toEvents(seq) {
  const ev = [];
  seq.forEach((s, f) => {
    if (!ev.length || ev.at(-1).shape !== s) ev.push({ t: Math.round((f / fps) * 1000) / 1000, shape: s });
  });
  return ev;
}

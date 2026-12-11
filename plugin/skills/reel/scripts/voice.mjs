#!/usr/bin/env node
// Voice-first timing for /reel.
//
//   synth       script.txt → voice.wav + words.json + timing.json   (ElevenLabs, else Kokoro)
//   transcribe  your recording → voice.wav + transcript.json         (then write script.txt from it and run `align`)
//   align       script.txt + transcript.json → words.json + timing.json
//
// Examples:
//   node voice.mjs synth --script out/script.txt --out-dir out/voice
//   node voice.mjs synth --script out/script.txt --out-dir out/voice --provider kokoro --voice bm_george --speed 0.95
//   node voice.mjs transcribe --audio ~/memo.m4a --out-dir out/voice
//   node voice.mjs align --script out/script.txt --out-dir out/voice
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { TAG_RE, align, norm, parseScript, round, sceneTiming, scriptTokens, stripTags } from './lib/align.mjs';
import { loadBrand } from './lib/brand.mjs';
import { apiBase, done, ensureDir, fail, fetchWithRetry, hyperframes, key, loadEnv, log, parseArgs, probe, quotaReason, run } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const mode = args._[0];
const outDir = resolve(args['out-dir'] || 'voice');
const lang = String(args.lang || 'en');
const tail = Number(args.tail ?? 0.5);
const warnings = [];
let rawScriptText = ''; // kept for the audio-tag report

const KOKORO_VOICES = ['af_heart', 'af_nova', 'af_sky', 'am_adam', 'am_michael', 'bf_emma', 'bf_isabella', 'bm_george', 'ef_dora', 'ff_siwis', 'jf_alpha', 'zf_xiaobei'];
// ElevenLabs "River" (relaxed, neutral, informative) — used when a key exists but no voice id is set.
const DEFAULT_ELEVEN_VOICE = 'SAz9YHcvj6GT2YYXdXww';

try {
  if (mode === 'synth') await synth();
  else if (mode === 'transcribe') await transcribeRecording();
  else if (mode === 'align') alignOnly();
  else fail('usage: voice.mjs <synth|transcribe|align> --script script.txt --out-dir voice/ [--audio file] [--provider auto|elevenlabs|kokoro] [--voice id] [--speed 1] [--lang en]');
} catch (err) {
  fail(err.message);
}

async function synth() {
  if (!args.script) fail('--script is required');
  const raw = readFileSync(args.script, 'utf8');
  rawScriptText = raw;
  const scenes = parseScript(raw);
  const text = scenes.map((s) => s.text).join(' ');
  ensureDir(outDir);

  const requested = String(args.provider || 'auto');
  const voiceArg = args.voice ? String(args.voice) : null;
  const wantsKokoroVoice = voiceArg && KOKORO_VOICES.includes(voiceArg);
  let provider = requested;
  if (provider === 'auto') provider = key('ELEVENLABS_API_KEY') && !wantsKokoroVoice ? 'elevenlabs' : 'kokoro';

  let timed = null;
  let voiceUsed = null;
  if (provider === 'elevenlabs') {
    if (!key('ELEVENLABS_API_KEY')) fail('provider elevenlabs requested but ELEVENLABS_API_KEY is not set');
    try {
      // The brand kit's voice wins over the global default; --voice overrides both. --voice-role picks the kit's alternate.
      const kit = loadBrand(args)?.tokens.voice ?? null;
      const role = args['voice-role'] ? String(args['voice-role']) : null;
      const alt = kit?.alt ?? (kit?.second ? { id: kit.second, role: 'second' } : null); // the private kits say "second"
      const kitVoice = kit && role && alt && (alt.role === role || role === 'alt' || role === 'second') ? alt : kit;
      if (kitVoice?.model && !args.model && !key('ELEVENLABS_MODEL')) process.env.ELEVENLABS_MODEL = String(kitVoice.model);
      voiceUsed = voiceArg || kitVoice?.id || key('ELEVENLABS_VOICE_ID') || DEFAULT_ELEVEN_VOICE;
      timed = await elevenlabs(text, voiceUsed);
    } catch (err) {
      if (requested === 'elevenlabs') throw err;
      warnings.push(`ElevenLabs failed (${err.message}); fell back to Kokoro`);
      log(warnings.at(-1));
      provider = 'kokoro';
    }
  }
  if (provider === 'kokoro') {
    voiceUsed = wantsKokoroVoice ? voiceArg : defaultKokoroVoice();
    kokoro(text, voiceUsed);
    timed = transcribe(join(outDir, 'voice.wav'));
  }
  finish(scenes, timed, { provider, voice: voiceUsed });
}

async function elevenlabs(text, voiceId) {
  // v3 understands inline [audio tags]; override with ELEVENLABS_MODEL or --model.
  const model = String(args.model || key('ELEVENLABS_MODEL') || 'eleven_v3');
  const body = {
    text,
    model_id: model,
    voice_settings: {
      stability: Number(args.stability ?? 0.5),
      similarity_boost: Number(args.similarity ?? 0.75),
      style: Number(args.style ?? 0.2),
      use_speaker_boost: true,
      speed: Number(args.speed ?? 1),
    },
  };
  if (lang !== 'en') body.language_code = lang;
  log(`ElevenLabs TTS (voice ${voiceId}, model ${model})…`);
  const res = await fetchWithRetry(
    `${apiBase('ELEVENLABS', 'https://api.elevenlabs.io')}/v1/text-to-speech/${encodeURIComponent(voiceId)}/with-timestamps?output_format=mp3_44100_128`,
    { method: 'POST', headers: { 'xi-api-key': key('ELEVENLABS_API_KEY'), 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
    { retries: 1, timeoutMs: 120000 },
  );
  const raw = await res.text();
  if (!res.ok) throw new Error(quotaReason(raw) || `ElevenLabs HTTP ${res.status}: ${raw.slice(0, 200)}`);
  const data = JSON.parse(raw);
  const mp3 = join(outDir, 'elevenlabs.mp3');
  writeFileSync(mp3, Buffer.from(data.audio_base64, 'base64'));
  writeFileSync(join(outDir, 'elevenlabs-alignment.json'), JSON.stringify(data.alignment, null, 2));
  toVoiceWav(mp3);
  rmSync(mp3, { force: true });
  return charsToWords(data.alignment);
}

// ElevenLabs returns per-character timings; group them into whitespace-delimited words.
function charsToWords(al) {
  const words = [];
  let cur = null;
  al.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) {
      if (cur) words.push(cur), (cur = null);
      return;
    }
    const s = al.character_start_times_seconds[i];
    const e = al.character_end_times_seconds[i];
    if (!cur) cur = { text: '', start: s, end: e };
    cur.text += ch;
    cur.end = e;
  });
  if (cur) words.push(cur);
  return words
    .filter((w) => !TAG_RE.test(w.text)) // audio tags consume a slice of the alignment; they are not words
    .map((w) => ({ ...w, norm: norm(w.text) }))
    .filter((w) => w.norm);
}

function defaultKokoroVoice() {
  if (lang === 'es') return 'ef_dora';
  if (lang === 'fr') return 'ff_siwis';
  if (lang === 'ja') return 'jf_alpha';
  if (lang === 'zh') return 'zf_xiaobei';
  return 'am_michael';
}

function kokoroPython() {
  const candidates = [process.env.HYPERFRAMES_PYTHON, process.env.REEL_KOKORO_PYTHON, join(homedir(), '.venvs', 'kokoro', 'bin', 'python')];
  return candidates.find((p) => p && existsSync(p)) || null;
}

function kokoro(text, voice) {
  text = stripTags(text); // Kokoro would read "[excited]" out loud
  const py = kokoroPython();
  const env = { ...process.env };
  if (py) env.HYPERFRAMES_PYTHON = py;
  const txt = join(outDir, 'tts-input.txt');
  writeFileSync(txt, text);
  const raw = join(outDir, 'kokoro.wav');
  const argv = ['tts', txt, '--voice', voice, '--output', raw, '--json'];
  if (args.speed) argv.push('--speed', String(args.speed));
  log(`Kokoro TTS (voice ${voice})…`);
  const r = hyperframes(argv, { env });
  const last = r.stdout.trim().split('\n').pop() || '{}';
  let info = {};
  try {
    info = JSON.parse(last);
  } catch {}
  if (r.code !== 0 || info.ok === false || !existsSync(raw)) {
    const why = info.error || r.stderr.slice(-400);
    throw new Error(
      `Kokoro TTS failed: ${why}. Install once with: uv venv ~/.venvs/kokoro --python 3.12 && VIRTUAL_ENV=~/.venvs/kokoro uv pip install kokoro-onnx soundfile`,
    );
  }
  toVoiceWav(raw);
  rmSync(raw, { force: true });
  rmSync(txt, { force: true });
}

// Normalize any input to 48 kHz mono WAV at about -16 LUFS; the final mix is normalized again in deliver.mjs.
function toVoiceWav(input) {
  const out = join(outDir, 'voice.wav');
  const tmp = join(outDir, 'voice.tmp.wav');
  const r = run('ffmpeg', ['-y', '-v', 'error', '-i', input, '-af', 'highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=11', '-ar', '48000', '-ac', '1', tmp]);
  if (r.code !== 0) throw new Error(`ffmpeg failed normalizing voice: ${r.stderr.slice(-300)}`);
  renameSync(tmp, out);
  return out;
}

function transcribe(wav) {
  const model = String(args.model || (lang === 'en' ? 'small.en' : 'small'));
  const argv = ['transcribe', wav, '--model', model, '-d', outDir, '--json'];
  if (lang !== 'en') argv.push('--language', lang);
  log(`Transcribing for word timings (${model})…`);
  const r = hyperframes(argv);
  const transcript = join(outDir, 'transcript.json');
  if (r.code !== 0 || !existsSync(transcript)) throw new Error(`transcribe failed: ${r.stderr.slice(-400) || r.stdout.slice(-400)}`);
  return readTranscript(transcript);
}

function readTranscript(file) {
  const words = JSON.parse(readFileSync(file, 'utf8'));
  return words.map((w) => ({ text: w.text, start: Number(w.start), end: Number(w.end), norm: norm(w.text) })).filter((w) => w.norm);
}

async function transcribeRecording() {
  if (!args.audio) fail('--audio is required');
  ensureDir(outDir);
  toVoiceWav(resolve(String(args.audio)));
  const words = transcribe(join(outDir, 'voice.wav'));
  const info = probe(join(outDir, 'voice.wav'));
  done({
    ok: true,
    mode: 'transcribe',
    duration: info?.duration,
    words: words.length,
    text: words.map((w) => w.text).join(' '),
    files: { voice: join(outDir, 'voice.wav'), transcript: join(outDir, 'transcript.json') },
    next: 'Write script.txt from this exact text with [sN] scene markers at sentence boundaries, then run: voice.mjs align --script script.txt --out-dir <dir>',
  });
}

function alignOnly() {
  if (!args.script) fail('--script is required');
  const scenes = parseScript(readFileSync(args.script, 'utf8'));
  const transcriptFile = args.words ? resolve(String(args.words)) : join(outDir, 'transcript.json');
  if (!existsSync(transcriptFile)) fail(`no transcript at ${transcriptFile}`);
  finish(scenes, readTranscript(transcriptFile), { provider: 'recording', voice: 'user' });
}

// eleven_v3 ignores voice_settings.speed (it paces from tags), so --tempo stretches the rendered
// audio and scales every timing by the same factor, keeping captions and scene windows exact.
function applyTempo(tempo) {
  const wav = join(outDir, 'voice.wav');
  const tmp = join(outDir, 'voice.tempo.wav');
  const r = run('ffmpeg', ['-y', '-v', 'error', '-i', wav, '-filter:a', `atempo=${tempo}`, tmp]);
  if (r.code !== 0) throw new Error(`ffmpeg atempo failed: ${r.stderr.slice(-200)}`);
  renameSync(tmp, wav);
  log(`tempo ${tempo}× applied to the voice and its timings`);
}

function finish(scenes, timed, meta) {
  const tempo = Number(args.tempo ?? 1);
  if (tempo !== 1) {
    if (tempo < 0.5 || tempo > 2) fail('--tempo must be between 0.5 and 2');
    applyTempo(tempo);
    timed = timed.map((w) => ({ ...w, start: w.start / tempo, end: w.end / tempo }));
  }
  const wav = join(outDir, 'voice.wav');
  const audioDuration = probe(wav)?.duration ?? null;
  const tokens = scriptTokens(scenes);
  const { words, matchRatio } = align(tokens, timed, audioDuration);
  if (matchRatio < 0.75) {
    warnings.push(
      `Only ${Math.round(matchRatio * 100)}% of script words matched the audio closely; check for mispronounced names/numbers or a script that differs from the recording.`,
    );
  }
  const wordsOut = words.map((w, i) => ({ id: `w${i}`, text: w.text, start: round(w.start), end: round(w.end), scene: w.scene }));
  const timing = sceneTiming(scenes, wordsOut, audioDuration, { tail });
  writeFileSync(join(outDir, 'words.json'), JSON.stringify(wordsOut, null, 2));
  writeFileSync(join(outDir, 'timing.json'), JSON.stringify({ ...meta, audioDuration, ...timing }, null, 2));
  const tags = [...new Set((rawScriptText.match(/\[[^\]]*\]/g) || []))].filter((t) => !/^\[s\d+\]$/i.test(t));
  done({
    ok: true,
    mode: args._[0],
    audioTags: tags,
    tempo: Number(args.tempo ?? 1),
    provider: meta.provider,
    voice: meta.voice,
    duration: timing.duration,
    scenes: timing.scenes.map((s) => ({ id: s.id, start: s.start, end: s.end, duration: s.duration })),
    words: wordsOut.length,
    matchRatio: round(matchRatio, 2),
    files: { voice: wav, words: join(outDir, 'words.json'), timing: join(outDir, 'timing.json') },
    warnings,
  });
}

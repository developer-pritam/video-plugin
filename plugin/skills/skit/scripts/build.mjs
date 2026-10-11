#!/usr/bin/env node
// Builds <project>/composition/index.html for a /skit from skit.json + the voice timings.
//
//   node build.mjs --project reel-output/<slug>
//
// Needs in <project>:  skit.json, voice/{voice.wav, words.json, timing.json, mouth.json}
// Writes:              composition/index.html (+ assets/ copies of fonts, rig, voice)
//
// skit.json:
//   pov        the pinned top line, e.g. "POV: You finally figured out how gym memberships work 💀"
//   scene      a set from scripts/lib/scenes.mjs ("cafe")
//   cast       { A: { look: {...stickFigure opts} }, B: { look } }   A sits left, B right
//   shots      { "s1": "wide", "s7@twelve": "B" }    extra/override cuts; every other scene opens on its
//              speaker's close-up. Keys are a scene id, or "scene@word" to cut on a word. Values: wide | A | B.
//   moods      [{ speaker, from, to, tag }]   held faces/props. from/to: "s4", "s7@twelve", "tail", "end".
//              Script [tags] become moods automatically (scene speech → scene end) unless a listed mood
//              already covers that scene for that speaker.
//   gestures   { "s4": "none" | "present" | "beat" | "point" | "shrug" }  per-scene override of the auto pick
//   tail       { seconds: 0.9, shot: "wide" }   silent reaction beat after the last line; then it loops
//   fx         [{ at: "s9@half", offset, kind: boom | jets | missiles | drones | fire | sky | pop, ... }]
//              explosions and friends, see scripts/lib/fx.mjs. Sounds come from <project>/sfx/<name>.mp3
//              and are mixed into one track that ducks under the voices.
//   Moods tagged soot/singed layer over the others (they don't block the script's [tag] moods).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseArgs } from '../../reel/scripts/lib/common.mjs';
import { stickFigure } from './lib/characters.mjs';
import { scene } from './lib/scenes.mjs';
import { buildFx } from './lib/fx.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL = join(HERE, '..');
const args = parseArgs();
const PROJECT = resolve(String(args.project || '.'));
const COMP = join(PROJECT, 'composition');
const r3 = (n) => Math.round(n * 1000) / 1000;

const skit = JSON.parse(readFileSync(join(PROJECT, 'skit.json'), 'utf8'));
const timing = JSON.parse(readFileSync(join(PROJECT, 'voice/timing.json'), 'utf8'));
const words = JSON.parse(readFileSync(join(PROJECT, 'voice/words.json'), 'utf8'));
const mouth = JSON.parse(readFileSync(join(PROJECT, 'voice/mouth.json'), 'utf8'));
const scenes = timing.scenes;
const S = Object.fromEntries(scenes.map((s) => [s.id, s]));
const SPEECH_END = scenes.at(-1).speechEnd;
const tail = { seconds: 0.9, shot: 'wide', ...(skit.tail || {}) };
const D = r3(SPEECH_END + tail.seconds);

// ── time lookups ──
function at(ref) {
  if (ref === 'tail') return SPEECH_END + 0.15;
  if (ref === 'end') return D;
  const [sid, word] = String(ref).split('@');
  if (!S[sid]) throw new Error(`unknown scene "${sid}" in "${ref}"`);
  if (!word) return S[sid].speechStart;
  const w = words.find((x) => x.scene === sid && x.text.toLowerCase().replace(/[^a-z0-9']/g, '').startsWith(word.toLowerCase()));
  if (!w) throw new Error(`no word "${word}" in ${sid}`);
  return w.start;
}
function until(ref) {
  if (ref === 'tail' || ref === 'end') return D - 0.35;
  if (String(ref).includes('@')) return at(ref);
  return S[ref].end;
}

// ── camera ──
const set = scene(skit.scene || 'cafe');
const seatHead = (sp) => ({ x: set.seats[sp].x, y: set.seats[sp].top + 245 * set.seats[sp].scale });
const FRAMES = {
  wide: { z: 1.3, focus: { x: 540, y: 950 }, screen: { x: 540, y: 900 } },
  A: { z: 1.75, focus: seatHead('A'), screen: { x: 500, y: 640 } },
  B: { z: 1.75, focus: seatHead('B'), screen: { x: 580, y: 640 } },
};
const cam = (name, grow = 1) => {
  const f = FRAMES[name];
  const z = f.z * grow;
  return { scale: r3(z), x: r3(f.screen.x - f.focus.x * z), y: r3(f.screen.y - f.focus.y * z) };
};
const cuts = new Map();
let prevSpeaker = null;
for (const s of scenes) {
  if (s.speaker !== prevSpeaker) cuts.set(r3(s.start), s.speaker);
  prevSpeaker = s.speaker;
}
for (const [k, shot] of Object.entries(skit.shots || {})) {
  const t = k.includes('@') ? at(k) - 0.04 : S[k].start;
  cuts.set(r3(t), shot);
}
cuts.set(r3(SPEECH_END + 0.15), tail.shot);
const shots = [...cuts.entries()].sort((a, b) => a[0] - b[0]).map(([t, shot]) => ({ t, shot }));
shots[0].t = 0;
shots.forEach((s, i) => (s.end = i + 1 < shots.length ? shots[i + 1].t : D));
const camJs = shots
  .map((s, i) => {
    const last = i === shots.length - 1;
    // The tail drifts back into frame 0's framing so the loop point is seamless.
    const from = last && s.shot === shots[0].shot ? cam(s.shot, 1.025) : cam(s.shot);
    const to = last && s.shot === shots[0].shot ? cam(s.shot) : cam(s.shot, 1.025);
    return `tl.set('#world', ${JSON.stringify(from)}, ${r3(s.t)});\n    tl.to('#world', { ...${JSON.stringify(to)}, duration: ${r3(s.end - s.t)}, ease: 'none' }, ${r3(s.t)});`;
  })
  .join('\n    ');

// ── gestures (auto per scene, overridable) ──
const gestures = { A: [], B: [] };
let alt = 0;
for (const s of scenes) {
  const len = s.speechEnd - s.speechStart;
  const text = s.text.replace(/^(\s*\[[^\]]*\]\s*)+/, '').replace(/^[AB]\s*:\s*/, '');
  let kind = skit.gestures?.[s.id];
  if (!kind) {
    if (len < 0.7) continue;
    kind = /\?\s*$/.test(text) ? 'shrug' : /^wait\b/i.test(text) ? 'point' : alt++ % 2 ? 'beat' : 'present';
  }
  if (kind === 'none') continue;
  const t0 = s.speechStart + 0.04;
  gestures[s.speaker].push({ t0: r3(t0), t1: r3(Math.min(s.speechEnd + 0.15, t0 + 2.4)), kind });
}

// ── moods ──
const moods = { A: [], B: [] };
for (const m of skit.moods || []) moods[m.speaker].push({ t0: r3(at(m.from)), t1: r3(until(m.to)), tag: m.tag });
for (const x of mouth.expressions || []) {
  const s = scenes.find((sc) => sc.speaker === x.speaker && Math.abs(sc.speechStart - x.t) < 0.05);
  if (!s) continue;
  if (moods[x.speaker].some((m) => !/soot|singe|burnt/.test(m.tag) && m.t0 <= s.speechStart + 0.01 && m.t1 >= s.speechStart)) continue;
  moods[x.speaker].push({ t0: r3(s.speechStart), t1: r3(s.end + 0.3), tag: x.tag });
}

// ── captions: whole phrases, like the reference (≤7 words, never across a sentence or a scene) ──
const sentences = [];
for (const w of words) {
  const s = sentences.at(-1);
  const clean = w.text.replace(/\[[^\]]*\]/g, '').trim();
  if (!clean) continue;
  if (s && s.scene === w.scene && !s.closed) s.words.push({ ...w, text: clean });
  else sentences.push({ scene: w.scene, words: [{ ...w, text: clean }] });
  if (/[.?!…]["”')]*$/.test(clean)) sentences.at(-1).closed = true;
}
// A long sentence splits into even chunks (8 words → 4+4), so no word is left alone on screen.
const groups = sentences.flatMap((s) => {
  const n = Math.ceil(s.words.length / 7);
  const size = Math.ceil(s.words.length / n);
  return Array.from({ length: n }, (_, i) => ({ scene: s.scene, words: s.words.slice(i * size, (i + 1) * size) })).filter((g) => g.words.length);
});
groups.forEach((g, i) => {
  g.start = r3(Math.max(0, g.words[0].start - 0.03));
  const next = groups[i + 1];
  g.end = r3(next ? next.words[0].start - 0.03 : Math.min(D - 0.3, g.words.at(-1).end + 0.5));
});
const capHtml = groups.map((g, i) => `<div class="cap" id="cap${i}">${g.words.map((w) => w.text).join(' ')}</div>`).join('\n      ');
const capJs = groups.map((g, i) => `tl.set('#cap${i}', { opacity: 1 }, ${g.start}); tl.set('#cap${i}', { opacity: 0 }, ${g.end});`).join('\n    ');

// ── characters ──
const figure = (sp) => {
  const seat = set.seats[sp];
  const w = 600 * seat.scale;
  const h = 1100 * seat.scale;
  return `<div class="char" id="char-${sp}" style="left:${r3(seat.x - w / 2)}px;top:${seat.top}px;width:${r3(w)}px;height:${r3(h)}px;${sp === 'B' ? 'transform:scaleX(-1);' : ''}">${stickFigure(skit.cast?.[sp]?.look || {})}</div>`;
};

// ── effects ──
const fx = buildFx(skit.fx || [], { at, D });
const hasFlags = set.svg.includes('set-flag');

// ── assets ──
mkdirSync(join(COMP, 'assets', 'fonts'), { recursive: true });
mkdirSync(join(COMP, 'assets', 'voice'), { recursive: true });
mkdirSync(join(COMP, 'assets', 'rig'), { recursive: true });
if (!existsSync(join(COMP, 'hyperframes.json'))) {
  spawnSync('npx', ['-y', 'hyperframes', 'init', COMP, '--non-interactive', '--example=blank', '--resolution', 'portrait'], {
    env: { ...process.env, HYPERFRAMES_SKIP_SKILLS: '1' },
    stdio: 'ignore',
  });
}
for (const f of ['Poppins-Bold.ttf', 'Poppins-SemiBoldItalic.ttf']) copyFileSync(join(SKILL, 'assets/fonts', f), join(COMP, 'assets/fonts', f));
copyFileSync(join(SKILL, 'assets/rig/skit-rig.js'), join(COMP, 'assets/rig/skit-rig.js'));
copyFileSync(join(PROJECT, 'voice/voice.wav'), join(COMP, 'assets/voice/voice.wav'));
const ambience = skit.ambience && existsSync(join(PROJECT, skit.ambience.file)) ? skit.ambience : null;
if (ambience) copyFileSync(join(PROJECT, ambience.file), join(COMP, 'assets/voice/ambience' + ambience.file.slice(ambience.file.lastIndexOf('.'))));

// One SFX track: every cue delayed to its time, fire looped to the end, then ducked under the voice.
let sfxTrack = null;
const cues = fx.sounds.filter((c) => existsSync(join(PROJECT, 'sfx', c.name + '.mp3')));
for (const c of fx.sounds) if (!cues.includes(c)) console.error(`fx: no sfx/${c.name}.mp3, cue at ${c.t}s is silent`);
if (cues.length) {
  const argv = ['-loglevel', 'error', '-y'];
  const chains = [];
  cues.forEach((c, i) => {
    if (c.until) argv.push('-stream_loop', '-1');
    argv.push('-i', join(PROJECT, 'sfx', c.name + '.mp3'));
    const ms = Math.round(c.t * 1000);
    const trim = c.until ? `,atrim=0:${r3(c.until - c.t)},afade=t=in:d=0.6,afade=t=out:st=${r3(Math.max(0, c.until - c.t - 0.4))}:d=0.4` : '';
    chains.push(`[${i}:a]aresample=48000,aformat=channel_layouts=mono,volume=${c.volume}${trim},adelay=${ms}:all=1[c${i}]`);
  });
  argv.push('-i', join(PROJECT, 'voice/voice.wav'));
  const v = cues.length;
  chains.push(`${cues.map((_, i) => `[c${i}]`).join('')}amix=inputs=${cues.length}:normalize=0:duration=longest,apad=whole_dur=${D},atrim=0:${D}[mix]`);
  chains.push(`[${v}:a]aresample=48000,aformat=channel_layouts=mono,apad=whole_dur=${D}[key]`);
  chains.push(`[mix][key]sidechaincompress=threshold=0.02:ratio=8:attack=5:release=400:makeup=1,apad=whole_dur=${D},atrim=0:${D}[out]`);
  argv.push('-filter_complex', chains.join(';'), '-map', '[out]', '-ar', '48000', '-ac', '1', join(COMP, 'assets/voice/sfx.wav'));
  const r = spawnSync('ffmpeg', argv, { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`sfx mix failed: ${r.stderr.slice(-600)}`);
  sfxTrack = { file: 'assets/voice/sfx.wav', volume: skit.sfxVolume ?? 1 };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
const html = `<!doctype html>
<html lang="en" data-resolution="portrait">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=1080, height=1920" />
    <title>${esc(skit.title || skit.pov)}</title>
    <script src="https://cdn.jsdelivr.net/npm/gsap@3.14.2/dist/gsap.min.js"></script>
    <script src="assets/rig/skit-rig.js"></script>
    <style>
      @font-face { font-family: 'Poppins'; src: url('assets/fonts/Poppins-Bold.ttf') format('truetype'); font-weight: 700; font-style: normal; }
      @font-face { font-family: 'Poppins'; src: url('assets/fonts/Poppins-SemiBoldItalic.ttf') format('truetype'); font-weight: 600; font-style: italic; }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      html, body { width: 1080px; height: 1920px; overflow: hidden; background: #2a2320; }
      #root { position: relative; width: 1080px; height: 1920px; overflow: hidden; }
      #shake { position: absolute; inset: 0; }
      #world { position: absolute; left: 0; top: 0; width: 1080px; height: 1920px; transform-origin: 0 0; will-change: transform; }
      #set, #set > svg { position: absolute; inset: 0; width: 1080px; height: 1920px; display: block; }
      .char { position: absolute; }
      #set-far, #fx-far, #fx-near { position: absolute; inset: 0; width: 1080px; height: 1920px; }
      #set-far > svg { position: absolute; inset: 0; width: 1080px; height: 1920px; display: block; }
      .fx { position: absolute; opacity: 0; will-change: transform; }
      .fx-pop { display: flex; align-items: center; justify-content: center; line-height: 1; font-family: 'Poppins', sans-serif;
                filter: drop-shadow(0 8px 12px rgba(0,0,0,0.5)); }
      #fx-flash { position: absolute; inset: 0; background: #fff6de; opacity: 0; }
      .char svg { width: 100%; height: 100%; display: block; overflow: visible; }
      #pov { position: absolute; left: 50%; top: 186px; transform: translateX(-50%); width: max-content; max-width: 960px;
             background: #fff; color: #111; border-radius: 22px; padding: 12px 28px 14px; text-align: center;
             font: 700 54px/1.18 'Poppins', 'Apple Color Emoji', sans-serif; letter-spacing: -0.5px;
             box-shadow: 0 6px 18px rgba(0,0,0,0.25); text-wrap: balance; }
      .cap { position: absolute; left: 110px; right: 110px; top: 1390px; text-align: center; opacity: 0;
             font: italic 600 50px/1.22 'Poppins', sans-serif; color: #fff; letter-spacing: -0.5px;
             -webkit-text-stroke: 7px #111; paint-order: stroke fill; text-shadow: 0 4px 10px rgba(0,0,0,0.45); text-wrap: balance; }
    </style>
  </head>
  <body>
    <div id="root" data-composition-id="main" data-start="0" data-duration="${D}" data-width="1080" data-height="1920">
      <div id="shake"><div id="world">
        ${set.far ? `<div id="set-far">${set.far}</div>` : ''}
        <div id="fx-far">${fx.far}</div>
        <div id="set">${set.svg}</div>
        <div id="fx-near">${fx.near}</div>
        ${figure('A')}
        ${figure('B')}
      </div></div>
      ${fx.screen}
      <div id="fx-flash"></div>
      <div id="pov">${esc(skit.pov)}</div>
      ${capHtml}
      <audio id="voice" src="assets/voice/voice.wav" data-start="0" data-duration="${r3(timing.audioDuration ?? D)}" data-track-index="39" data-volume="1"></audio>
      ${sfxTrack ? `<audio id="sfx" src="${sfxTrack.file}" data-start="0" data-duration="${D}" data-track-index="37" data-volume="${sfxTrack.volume}"></audio>` : ''}
      ${ambience ? `<audio id="ambience" src="assets/voice/ambience${ambience.file.slice(ambience.file.lastIndexOf('.'))}" data-start="0" data-duration="${D}" data-track-index="38" data-volume="${ambience.volume ?? 0.12}"></audio>` : ''}
    </div>
    <script type="application/json" id="mouth-data">${JSON.stringify(mouth)}</script>
    <script>
    const D = ${D};
    const MOUTH = JSON.parse(document.getElementById('mouth-data').textContent);
    gsap.set('#world', ${JSON.stringify(cam(shots[0].shot))});
    const tl = gsap.timeline({ paused: true });

    SkitRig.attach(tl, document.getElementById('char-A'), { speaker: 'A', mouth: MOUTH, duration: D, seed: 17,
      gestures: ${JSON.stringify(gestures.A)}, moods: ${JSON.stringify(moods.A)} });
    SkitRig.attach(tl, document.getElementById('char-B'), { speaker: 'B', mouth: MOUTH, duration: D, seed: 41,
      gestures: ${JSON.stringify(gestures.B)}, moods: ${JSON.stringify(moods.B)} });

    // camera: hard cuts between the two-shot and close-ups, with a slow push inside each shot
    ${camJs}

    // captions
    ${capJs}

    // effects
    ${fx.js}
    ${hasFlags ? `document.querySelectorAll('.set-flag').forEach(function (f, i) {
      tl.to(f, { skewY: 4, scaleX: 0.95, duration: 0.55 + i * 0.07, ease: 'sine.inOut', yoyo: true, repeat: (Math.floor((D - 0.2) / (0.55 + i * 0.07)) - 1) | 1, transformOrigin: '0% 50%' }, 0);
    });` : ''}

    tl.set({}, {}, D);
    window.__timelines = window.__timelines || {};
    window.__timelines['main'] = tl;
    </script>
  </body>
</html>
`;
writeFileSync(join(COMP, 'index.html'), html);
console.log(JSON.stringify({ ok: true, file: join(COMP, 'index.html'), duration: D, shots, captions: groups.map((g) => [g.start, g.words.map((w) => w.text).join(' ')]), gestures, moods }, null, 1));

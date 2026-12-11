#!/usr/bin/env node
// Report which /reel providers are active and which fallbacks will be used.
//   node doctor.mjs            → one JSON line (summary + details)
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { CONFIG_DIR, done, hasCmd, hyperframes, key, loadEnv, run } from './lib/common.mjs';

loadEnv();

const nodeMajor = Number(process.versions.node.split('.')[0]);
const hf = hyperframes(['--version']);
const hfVersion = hf.code === 0 ? hf.stdout.trim().split('\n').pop() : null;
const kokoroPy = [process.env.HYPERFRAMES_PYTHON, process.env.REEL_KOKORO_PYTHON, join(homedir(), '.venvs', 'kokoro', 'bin', 'python')].find(
  (p) => p && existsSync(p),
);
const mediaUse = [join(homedir(), '.claude', 'skills', 'media-use'), join(homedir(), '.agents', 'skills', 'media-use')].find((p) =>
  existsSync(join(p, 'scripts', 'resolve.mjs')),
);
const heygen = hasCmd('heygen');
const musicDir = join(CONFIG_DIR, 'music');
const userMusic = existsSync(musicDir) ? readdirSync(musicDir).filter((f) => /\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(f)).length : 0;

const tools = {
  node: { ok: nodeMajor >= 22, detail: process.versions.node },
  ffmpeg: { ok: hasCmd('ffmpeg') && hasCmd('ffprobe') },
  hyperframes: { ok: !!hfVersion, detail: hfVersion || 'not runnable via npx' },
  uv: { ok: hasCmd('uv'), detail: 'optional: music cue analysis, sim.mjs terrain' },
};

const eleven = !!key('ELEVENLABS_API_KEY');
const voice = eleven
  ? { provider: 'elevenlabs', detail: key('ELEVENLABS_VOICE_ID') ? `voice ${key('ELEVENLABS_VOICE_ID')}` : 'default voice River (set ELEVENLABS_VOICE_ID for your own/cloned voice)' }
  : kokoroPy
    ? { provider: 'kokoro', detail: 'local Kokoro (set ELEVENLABS_API_KEY for a more natural voice)' }
    : { provider: 'none', detail: 'no ElevenLabs key and Kokoro not installed: uv venv ~/.venvs/kokoro --python 3.12 && VIRTUAL_ENV=~/.venvs/kokoro uv pip install kokoro-onnx soundfile' };

const sources = {
  pexels: { ok: !!key('PEXELS_API_KEY'), kind: 'stock video + photos', need: 'PEXELS_API_KEY (free)' },
  pixabay: { ok: !!key('PIXABAY_API_KEY'), kind: 'stock video + photos', need: 'PIXABAY_API_KEY (free)' },
  wikimedia: { ok: true, kind: 'archival photos, maps, artworks (per-file license)' },
  smithsonian: { ok: true, kind: 'CC0 museum images', detail: key('SMITHSONIAN_API_KEY') ? 'own key' : 'DEMO_KEY (rate-limited; free key at api.data.gov)' },
  met: { ok: true, kind: 'public-domain artworks and artifacts' },
  nasa: { ok: true, kind: 'space and Earth imagery/video' },
  loc: { ok: true, kind: 'Library of Congress (JSON API may be behind a Cloudflare challenge)' },
  owid: { ok: true, kind: 'datasets for charts (CC BY)' },
  worldbank: { ok: true, kind: 'indicators for charts (CC BY 4.0)' },
  mapbox: { ok: !!key('MAPBOX_TOKEN'), kind: 'satellite/street map stills', need: 'MAPBOX_TOKEN (free tier)' },
  fal: { ok: !!key('FAL_KEY'), kind: 'AI image / clip (what-ifs, fiction, impossible angles)', need: 'FAL_KEY' },
  codex: {
    ok: [process.env.CODEX_BIN, join(homedir(), '.codex/plugins/.plugin-appserver/codex'), '/Applications/ChatGPT.app/Contents/Resources/codex'].some((p) => p && existsSync(p)) || hasCmd('codex'),
    kind: 'AI stills on the ChatGPT subscription (genai.mjs --use character | self | whatif)',
    need: 'ChatGPT app (bundles the codex CLI), logged in',
  },
  heygenCatalog: { ok: !!mediaUse && heygen, kind: 'music + images via media-use', need: mediaUse ? 'heygen CLI + `heygen auth login --oauth`' : 'media-use skill + heygen CLI' },
};

const music = userMusic
  ? `your library (${userMusic} tracks in ~/.config/reel/music)`
  : sources.heygenCatalog.ok
    ? 'HeyGen catalog via media-use'
    : 'none available: deliver reel-no-music.mp4 and add a track in the Instagram app';

const footage = ['pexels', 'pixabay'].filter((s) => sources[s].ok);
const archives = ['wikimedia', 'smithsonian', 'met', 'nasa', 'loc'];
const summary = [
  `Voice: ${voice.provider === 'elevenlabs' ? 'ElevenLabs' : voice.provider === 'kokoro' ? 'Kokoro (local)' : 'UNAVAILABLE'}`,
  `Stock: ${footage.length ? footage.join(', ') : 'none (add PEXELS_API_KEY / PIXABAY_API_KEY)'}`,
  `Archives: ${archives.join(', ')}`,
  `Data: OWID, World Bank`,
  `Maps: ${sources.mapbox.ok ? 'Mapbox' : 'off (no MAPBOX_TOKEN)'}`,
  `AI: ${sources.fal.ok ? 'fal.ai (sparingly)' : sources.codex.ok ? 'Codex stills (character / self / whatif only)' : 'off'}`,
  `Music: ${music}`,
].join(' · ');

const blockers = [];
if (!tools.node.ok) blockers.push('Node 22+ required');
if (!tools.ffmpeg.ok) blockers.push('ffmpeg/ffprobe missing (brew install ffmpeg)');
if (!tools.hyperframes.ok) blockers.push('Hyperframes CLI not runnable (npx -y hyperframes --version)');
if (voice.provider === 'none') blockers.push('no voice provider (see voice.detail) — or run with --no-voice / --voice-file');

const configured = existsSync(join(CONFIG_DIR, 'env'));
done({
  ok: blockers.length === 0,
  summary,
  blockers,
  voice,
  music,
  tools,
  sources,
  config: configured ? `${CONFIG_DIR}/env` : `not found (optional): put KEY=value lines in ${CONFIG_DIR}/env`,
  ffmpegVersion: run('ffmpeg', ['-version']).stdout.split('\n')[0] || null,
});

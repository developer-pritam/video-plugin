#!/usr/bin/env node
// AI visuals via fal.ai, for scenes that never happened (what-ifs, fiction, impossible angles) or where no real
// photo, footage, data, or map exists. Every output is labeled AI-generated in credits.json.
//
//   node genai.mjs image --prompt "hand-drawn illustration of wheat fields at dusk, 1930s" --out out/media/s4-ai.png --scene s4 --credits out/media/credits.json
//        [--style digital_illustration/hand_drawn | vector_illustration | …] [--model fal-ai/recraft/v3/text-to-image]
//   node genai.mjs video --prompt "slow drift over golden wheat field at dusk, film grain" --out out/media/s4-ai.mp4 --scene s4 --credits …
//        [--image out/media/s4-ai.png  (animate a still)] [--duration 5] [--model fal-ai/kling-video/v2.5-turbo/pro/text-to-video]
//
//
// No FAL_KEY → images come from the Codex CLI on the user's ChatGPT subscription (stills only, ~1–2 min each),
// and only for three uses:
//   node genai.mjs image --use character --prompt "Pip blinking, eyes closed" --image media/pip.png --transparent --out …
//   node genai.mjs image --use self --image channels/tech/branding/source/src/me-selfie.png --prompt "waving" --transparent --out …
//   node genai.mjs image --use whatif --prompt "the Moon with a fresh crater, seen from Earth" --out …
//        [--size 1024x1536] [--provider codex|fal]  (--image = edit target / reference to keep the subject consistent)
//
// Rules enforced here: no photoreal image style unless --unreal (or --allow-photoreal); prompts naming real people are refused;
// Codex needs --use, and --use self needs the user's own photo as --image.
// Rules enforced by the skill: never depict a real event or a real person as if photographed (the user's own face,
// with --use self, is the one exception). Scenes that never happened have no cap — pass --unreal for those.
import { copyFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { apiBase, done, download, ensureDir, fail, fetchJson, fetchWithRetry, hasCmd, key, loadEnv, log, parseArgs, probe, run } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const kind = args._[0];
const FAL = key('FAL_KEY');
const DEFAULTS = {
  image: 'fal-ai/recraft/v3/text-to-image',
  video: 'fal-ai/kling-video/v2.5-turbo/pro/text-to-video',
  i2v: 'fal-ai/kling-video/v2.5-turbo/pro/image-to-video',
};
const CODEX_USES = ['character', 'self', 'whatif'];

try {
  if (!['image', 'video'].includes(kind)) fail('usage: genai.mjs <image|video> --prompt "…" --out file [--scene sN] [--credits credits.json]');
  const prompt = args.prompt && String(args.prompt);
  if (!prompt) fail('--prompt is required');
  const provider = String(args.provider || (FAL ? 'fal' : 'codex'));
  if (provider === 'fal' && !FAL) done({ ok: false, skipped: true, reason: 'no FAL_KEY; use designed typography, a 3D build, or a real source instead' });
  if (provider === 'codex') {
    if (kind !== 'image') done({ ok: false, skipped: true, reason: 'no FAL_KEY, and Codex makes stills only; for a loop, make pose frames with `genai.mjs image --image <frame>` and swap them in the composition' });
    if (!CODEX_USES.includes(args.use)) fail('Codex images need --use character (Pip, /skit figures, cartoon explainers) | self (the user\'s own photo) | whatif (a scene that never happened)');
    if (args.use === 'self' && !args.image) fail('--use self needs --image <the user\'s own photo>, e.g. channels/tech/branding/source/src/me-selfie.png');
    if (!codexBin()) done({ ok: false, skipped: true, reason: 'no FAL_KEY and no Codex CLI (install the ChatGPT app or set CODEX_BIN)' });
  }
  if (!args['allow-named'] && /\b(photo|portrait|picture) of [A-Z][a-z]+ [A-Z][a-z]+/.test(prompt)) {
    fail('prompt appears to depict a real named person; use a real archival photo instead (or pass --allow-named for a clearly fictional character)');
  }
  const out = resolve(String(args.out || (kind === 'image' ? 'ai.png' : 'ai.mp4')));
  ensureDir(dirname(out));
  const result = kind === 'video' ? await video(prompt, out) : provider === 'codex' ? await codexImage(prompt, out) : await image(prompt, out);
  if (args.credits) addCredit(resolve(String(args.credits)), out, prompt, result);
  const info = probe(out);
  done({ ok: true, file: out, aiGenerated: true, model: result.model, width: info?.width, height: info?.height, duration: kind === 'video' ? info?.duration : undefined });
} catch (err) {
  fail(err.message);
}

async function image(prompt, out) {
  const model = String(args.model || DEFAULTS.image);
  const style = String(args.style || 'digital_illustration');
  if (/^realistic_image/.test(style) && !args['allow-photoreal'] && !args.unreal) fail('photoreal style refused by default (it can be mistaken for a record of something real); pass --unreal when the scene never happened — a what-if, a film premise, an impossible camera angle');
  const input = model.includes('recraft') ? { prompt, image_size: 'portrait_16_9', style } : { prompt, image_size: 'portrait_16_9' };
  const res = await runFal(model, input, 180);
  const url = res.images?.[0]?.url;
  if (!url) throw new Error(`no image in fal response: ${JSON.stringify(res).slice(0, 200)}`);
  await download(url, out);
  return { model };
}

async function video(prompt, out) {
  const fromImage = args.image && resolve(String(args.image));
  const model = String(args.model || (fromImage ? DEFAULTS.i2v : DEFAULTS.video));
  const input = {
    prompt,
    duration: String(args.duration || '5'),
    aspect_ratio: '9:16',
    negative_prompt: 'text, watermark, logo, distorted faces, extra fingers, morphing, blur, low quality',
  };
  if (fromImage) {
    const mime = extname(fromImage).toLowerCase() === '.png' ? 'image/png' : 'image/jpeg';
    input.image_url = `data:${mime};base64,${readFileSync(fromImage).toString('base64')}`;
  }
  const res = await runFal(model, input, 900);
  const url = res.video?.url;
  if (!url) throw new Error(`no video in fal response: ${JSON.stringify(res).slice(0, 200)}`);
  await download(url, out);
  return { model };
}

// fal queue API: submit → poll status → fetch result.
async function runFal(model, input, timeoutSec) {
  const headers = { Authorization: `Key ${FAL}`, 'Content-Type': 'application/json' };
  log(`fal.ai ${model} …`);
  const submitRes = await fetchWithRetry(`${apiBase('FAL', 'https://queue.fal.run')}/${model}`, { method: 'POST', headers, body: JSON.stringify(input) }, { retries: 1, timeoutMs: 60000 });
  const submit = await submitRes.json();
  if (!submitRes.ok || !submit.request_id) throw new Error(`fal submit failed (HTTP ${submitRes.status}): ${JSON.stringify(submit).slice(0, 300)}`);
  const statusUrl = submit.status_url || `${apiBase('FAL', 'https://queue.fal.run')}/${model}/requests/${submit.request_id}/status`;
  const resultUrl = submit.response_url || `${apiBase('FAL', 'https://queue.fal.run')}/${model}/requests/${submit.request_id}`;
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    const st = await fetchJson(statusUrl, { headers });
    if (st.status === 'COMPLETED') return fetchJson(resultUrl, { headers });
    if (st.status && !['IN_QUEUE', 'IN_PROGRESS'].includes(st.status)) throw new Error(`fal status ${st.status}: ${JSON.stringify(st).slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`fal request timed out after ${timeoutSec}s (request ${submit.request_id})`);
}

// One built-in image_gen call through `codex exec`. The image lands in $CODEX_HOME/generated_images/<thread id>/.
async function codexImage(rawPrompt, out) {
  const prompt = rawPrompt.replace(/[.\s]+$/, '');
  const ref = args.image && resolve(String(args.image));
  if (ref && !existsSync(ref)) fail(`--image not found: ${ref}`);
  const task = ref
    ? `edit the attached image (edit target). Keep the subject exactly as it is: same face or character design, colours and style. Change only this: ${prompt}`
    : `generate a new image: ${prompt}`;
  const instruction = `Use the built-in image_gen tool exactly once to ${task}. Size ${args.size || '1024x1536'}${args.transparent ? ', transparent background' : ''}. Do not run shell commands and do not write files. When the image is generated, reply with just DONE.`;
  const cwd = mkdtempSync(join(tmpdir(), 'genai-codex-'));
  log(`codex image_gen (--use ${args.use}) … ~1–2 min`);
  const cmd = ['exec', '--skip-git-repo-check', '--ephemeral', '--sandbox', 'read-only', '-C', cwd, '--json', instruction];
  if (ref) cmd.push('-i', ref); // after the prompt: -i takes several values and would swallow it
  const r = run(codexBin(), cmd, { stdio: ['ignore', 'pipe', 'pipe'], timeout: 600000 });
  rmSync(cwd, { recursive: true, force: true });
  const events = r.stdout.split('\n').flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
  const thread = events.find((e) => e.type === 'thread.started')?.thread_id;
  const said = events.filter((e) => e.item?.type === 'agent_message').map((e) => e.item.text).join(' ');
  const dir = thread ? join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'generated_images', thread) : null;
  const made = dir && existsSync(dir) ? readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)).map((f) => join(dir, f)) : [];
  made.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!made.length) throw new Error(`codex made no image (exit ${r.code}): ${(said || r.stderr).slice(-300)}`);
  if (extname(made[0]).toLowerCase() === extname(out).toLowerCase()) copyFileSync(made[0], out);
  else if (run('ffmpeg', ['-v', 'error', '-y', '-i', made[0], out]).code !== 0) throw new Error(`could not convert ${made[0]} to ${out}`);
  return { model: 'openai/image_gen (Codex)', source: 'OpenAI via Codex', license: 'Generated output (see OpenAI terms)' };
}

// The ChatGPT app bundles the CLI; it is usually not on PATH.
function codexBin() {
  const bundled = [process.env.CODEX_BIN, join(homedir(), '.codex/plugins/.plugin-appserver/codex'), '/Applications/ChatGPT.app/Contents/Resources/codex'];
  return bundled.find((p) => p && existsSync(p)) || (hasCmd('codex') ? 'codex' : null);
}

function addCredit(file, out, prompt, { model, source = 'fal.ai', license = 'Generated output (see fal.ai and model provider terms)' }) {
  let list = [];
  try {
    list = JSON.parse(readFileSync(file, 'utf8'));
  } catch {}
  const info = probe(out);
  const entry = {
    file: basename(out),
    scene: args.scene ? String(args.scene) : null,
    type: kind,
    source,
    use: args.use ? String(args.use) : null,
    title: `AI-generated: ${prompt.slice(0, 120)}`,
    author: model,
    license,
    licenseClass: 'ai',
    attribution: null,
    attributionRequired: false,
    aiGenerated: true,
    width: info?.width,
    height: info?.height,
    duration: kind === 'video' ? info?.duration : undefined,
    fetchedAt: new Date().toISOString(),
  };
  list = list.filter((c) => c.file !== entry.file);
  list.push(entry);
  ensureDir(dirname(file));
  writeFileSync(file, JSON.stringify(list, null, 2));
}

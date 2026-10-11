#!/usr/bin/env node
// LAST-RESORT AI visuals via fal.ai, for scenes where no real photo, footage, data, or map exists.
// Defaults are deliberately non-photoreal (illustration), and every output is labeled AI-generated in credits.json.
//
//   node genai.mjs image --prompt "hand-drawn illustration of wheat fields at dusk, 1930s" --out out/media/s4-ai.png --scene s4 --credits out/media/credits.json
//        [--style digital_illustration/hand_drawn | vector_illustration | …] [--model fal-ai/recraft/v3/text-to-image]
//   node genai.mjs video --prompt "slow drift over golden wheat field at dusk, film grain" --out out/media/s4-ai.mp4 --scene s4 --credits …
//        [--image out/media/s4-ai.png  (animate a still)] [--duration 5] [--model fal-ai/kling-video/v2.5-turbo/pro/text-to-video]
//
// Rules enforced here: no photoreal image style unless --allow-photoreal; prompts mentioning real named people are refused.
// Rules enforced by the skill: ≤ 2 AI shots per reel; never depict real historical events or real people as if photographed.
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, resolve } from 'node:path';
import { done, download, ensureDir, fail, fetchJson, fetchWithRetry, key, loadEnv, log, parseArgs, probe } from './lib/common.mjs';

loadEnv();
const args = parseArgs();
const kind = args._[0];
const FAL = key('FAL_KEY');
const DEFAULTS = {
  image: 'fal-ai/recraft/v3/text-to-image',
  video: 'fal-ai/kling-video/v2.5-turbo/pro/text-to-video',
  i2v: 'fal-ai/kling-video/v2.5-turbo/pro/image-to-video',
};

try {
  if (!['image', 'video'].includes(kind)) fail('usage: genai.mjs <image|video> --prompt "…" --out file [--scene sN] [--credits credits.json]');
  const prompt = args.prompt && String(args.prompt);
  if (!prompt) fail('--prompt is required');
  if (!FAL) done({ ok: false, skipped: true, reason: 'no FAL_KEY; use designed typography or a real source instead (AI is last resort anyway)' });
  if (!args['allow-named'] && /\b(photo|portrait|picture) of [A-Z][a-z]+ [A-Z][a-z]+/.test(prompt)) {
    fail('prompt appears to depict a real named person; use a real archival photo instead (or pass --allow-named for a clearly fictional character)');
  }
  const out = resolve(String(args.out || (kind === 'image' ? 'ai.png' : 'ai.mp4')));
  ensureDir(dirname(out));
  const result = kind === 'image' ? await image(prompt, out) : await video(prompt, out);
  if (args.credits) addCredit(resolve(String(args.credits)), out, prompt, result.model);
  const info = probe(out);
  done({ ok: true, file: out, aiGenerated: true, model: result.model, width: info?.width, height: info?.height, duration: kind === 'video' ? info?.duration : undefined });
} catch (err) {
  fail(err.message);
}

async function image(prompt, out) {
  const model = String(args.model || DEFAULTS.image);
  const style = String(args.style || 'digital_illustration');
  if (/^realistic_image/.test(style) && !args['allow-photoreal']) fail('photoreal style refused by default (it reads as AI and can mislead); pass --allow-photoreal only for clearly non-factual b-roll');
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
  const submitRes = await fetchWithRetry(`https://queue.fal.run/${model}`, { method: 'POST', headers, body: JSON.stringify(input) }, { retries: 1, timeoutMs: 60000 });
  const submit = await submitRes.json();
  if (!submitRes.ok || !submit.request_id) throw new Error(`fal submit failed (HTTP ${submitRes.status}): ${JSON.stringify(submit).slice(0, 300)}`);
  const statusUrl = submit.status_url || `https://queue.fal.run/${model}/requests/${submit.request_id}/status`;
  const resultUrl = submit.response_url || `https://queue.fal.run/${model}/requests/${submit.request_id}`;
  const deadline = Date.now() + timeoutSec * 1000;
  while (Date.now() < deadline) {
    const st = await fetchJson(statusUrl, { headers });
    if (st.status === 'COMPLETED') return fetchJson(resultUrl, { headers });
    if (st.status && !['IN_QUEUE', 'IN_PROGRESS'].includes(st.status)) throw new Error(`fal status ${st.status}: ${JSON.stringify(st).slice(0, 200)}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`fal request timed out after ${timeoutSec}s (request ${submit.request_id})`);
}

function addCredit(file, out, prompt, model) {
  let list = [];
  try {
    list = JSON.parse(readFileSync(file, 'utf8'));
  } catch {}
  const info = probe(out);
  const entry = {
    file: basename(out),
    scene: args.scene ? String(args.scene) : null,
    type: kind,
    source: 'fal.ai',
    title: `AI-generated: ${prompt.slice(0, 120)}`,
    author: model,
    license: 'Generated output (see fal.ai and model provider terms)',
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

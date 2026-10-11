#!/usr/bin/env node
// Group timed words into readable caption chunks for the composition.
//
//   node captions.mjs --words out/voice/words.json --out out/voice/captions.json [--max 3] [--skip-scenes s1] [--tail 0.35]
//
// Rules: never cross a scene boundary; always break after sentence punctuation; split each phrase into
// balanced chunks of 1..max words (max+1 only to avoid an orphan), preferring 2–3 and avoiding chunks that end on a function word ("the", "it's", …).
// Output: { words: [{ text, start, end, scene }], groups: [{ from, to, start, end, text, scene }] }
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { done, fail, parseArgs } from './lib/common.mjs';

const args = parseArgs();
const max = Math.max(1, Number(args.max || 3));
const tail = Number(args.tail ?? 0.35);
const skip = new Set(String(args['skip-scenes'] || '').split(',').filter(Boolean));
const FUNCTION_WORDS = new Set(
  "a an the to of at in on by for with and but or so as up than from into is are was were be it's its that this these those your my our their his her every much why how what isn't aren't don't didn't".split(' '),
);

try {
  if (!args.words) fail('--words is required');
  const words = JSON.parse(readFileSync(resolve(String(args.words)), 'utf8'));
  const idx = words.map((w, i) => i).filter((i) => !skip.has(words[i].scene));

  // Phrases: split at scene changes and after , . ? ! ; :
  const phrases = [];
  let cur = [];
  for (const i of idx) {
    if (cur.length && words[cur[0]].scene !== words[i].scene) phrases.push(cur), (cur = []);
    cur.push(i);
    if (/[.,?!;:…]$/.test(words[i].text)) phrases.push(cur), (cur = []);
  }
  if (cur.length) phrases.push(cur);

  const chunks = phrases.flatMap((ph) => split(ph, words));
  const groups = chunks.map((c, k) => {
    const next = chunks[k + 1];
    const end = Math.min(words[c.at(-1)].end + tail, next ? words[next[0]].start - 0.03 : Infinity);
    return {
      from: c[0],
      to: c.at(-1),
      start: round(words[c[0]].start),
      end: round(Math.max(end, words[c.at(-1)].end)),
      text: c.map((i) => words[i].text).join(' '),
      scene: words[c[0]].scene,
    };
  });

  const out = resolve(String(args.out || 'captions.json'));
  writeFileSync(out, JSON.stringify({ words: words.map(({ text, start, end, scene }) => ({ text, start, end, scene })), groups }, null, 2));
  done({ ok: true, file: out, groups: groups.length, preview: groups.map((g) => g.text).join(' | ') });
} catch (err) {
  fail(err.message);
}

// Best split of one phrase into chunks via DP: size cost + penalty for ending on a function word.
function split(phrase, words) {
  const n = phrase.length;
  const best = new Array(n + 1).fill(Infinity);
  const prev = new Array(n + 1).fill(-1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    // max+1 is allowed at a high cost, so "from the whole sky." beats a dangling "from the".
    for (let size = 1; size <= Math.min(max + 1, j); size++) {
      const i = j - size;
      const lastWord = phrase[j - 1];
      const endsOnFunction = j < n && FUNCTION_WORDS.has(words[lastWord].text.toLowerCase().replace(/[^a-z']/g, ''));
      const sizeCost = size === 1 ? (n === 1 ? 0 : 3) : size === 2 ? 0 : size <= max ? 0.3 : 1.5;
      const cost = best[i] + sizeCost + (endsOnFunction ? 2 : 0);
      if (cost < best[j]) (best[j] = cost), (prev[j] = i);
    }
  }
  const out = [];
  for (let j = n; j > 0; j = prev[j]) out.unshift(phrase.slice(prev[j], j));
  return out;
}

function round(x) {
  return Math.round(x * 1000) / 1000;
}

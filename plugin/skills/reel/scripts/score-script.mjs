#!/usr/bin/env node
// Score a reel script against the measured voice rules in references/voice/style.md.
// Mechanical checks only — rhythm, density, banned constructions. Judgement stays with the writer.
//
//   node score-script.mjs --script out/script.txt --payoff s4 [--length 50] [--wps 3.15] [--json]
//
// --payoff names the scene where the twist / the title's promise lands; it must arrive early (see style.md §15).
//
// Exit code is always 0; read `ok` in the JSON line. Run this before showing a draft to the user.

import { readFileSync } from "node:fs";

// Two registers — see references/voice/style.md.
// `teach` is the explainer voice: even on purpose, high second person, pause-driven.
// `argue` is the news/commentary voice: violent contrast, a long cascade to build with.
const PROFILES = {
  teach: {
    meanMin: 8.5, meanMax: 11.5,
    stdevMin: 2.5, stdevMax: 6,
    longPctMin: 0.04, longPctMax: 0.15,
    shortPctMax: 0.20,
    longestMin: 13,
    maxShortRun: 3,
    maxNumbers: 2,
    hookMaxWords: 14,
    secondPersonMin: 0.06,   // share of all words
    wps: 2.7,
  },
  argue: {
    meanMin: 9, meanMax: 13,
    stdevMin: 6, stdevMax: 99,
    longPctMin: 0.12, longPctMax: 0.25,
    shortPctMax: 0.30,
    longestMin: 18,
    maxShortRun: 3,
    maxNumbers: 2,
    hookMaxWords: 14,
    secondPersonMin: 0,
    wps: 3.15,
  },
};

const FILLER = [
  "in today's fast-paced world", "let's dive in", "game-changer", "game changer",
  "unlock", "delve", "here's the thing", "at the end of the day", "needless to say",
  "revolutionize", "seamlessly", "in this video", "stay tuned", "without further ado",
];

function args() {
  const a = {};
  for (let i = 2; i < process.argv.length; i++) {
    const k = process.argv[i];
    if (k.startsWith("--")) {
      const n = k.slice(2);
      const v = process.argv[i + 1];
      if (v === undefined || v.startsWith("--")) a[n] = true;
      else { a[n] = v; i++; }
    }
  }
  return a;
}

function spokenText(raw) {
  return raw
    .replace(/\[s\d+\]/g, " ")        // scene markers
    .replace(/^\s*[A-Z]:/gm, " ")     // duo speaker labels (after the marker is gone)
    .replace(/\[[a-z ]+\]/gi, " ")    // v3 expression tags
    .replace(/\s+/g, " ")
    .trim();
}

function sentences(text) {
  return text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter(Boolean);
}

function stdev(xs) {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
}

// [{ id: "s3", speaker: "A" | null, words }] in script order. Speaker is set only in duo scripts.
function sceneList(raw) {
  const out = [];
  for (const line of raw.split("\n")) {
    const parts = line.split(/\[(s\d+)\]/);
    for (let i = 1; i < parts.length; i += 2) {
      const body = parts[i + 1] || "";
      const speaker = (body.match(/^\s*([A-Z]):/) || [])[1] || null;
      const words = spokenText(body).split(/\s+/).filter(Boolean).length;
      out.push({ id: parts[i], speaker, words });
    }
  }
  return out;
}

// The longest stretch the viewer spends on one thing: a same-speaker run in a duo, one scene solo.
function longestStretch(scenes) {
  const duo = scenes.some((s) => s.speaker);
  let best = { words: 0, from: null, to: null }, cur = null;
  for (const s of scenes) {
    if (duo && cur && cur.speaker === s.speaker) { cur.words += s.words; cur.to = s.id; }
    else cur = { speaker: s.speaker, words: s.words, from: s.id, to: s.id };
    if (cur.words > best.words) best = { ...cur };
  }
  return { duo, ...best };
}

function longestShortRun(lens) {
  let run = 0, best = 0;
  for (const l of lens) { run = l < 6 ? run + 1 : 0; if (run > best) best = run; }
  return best;
}

const a = args();
if (!a.script) {
  console.log(JSON.stringify({ ok: false, reason: "usage: score-script.mjs --script <file> [--profile teach|argue] [--length 50] [--wps]" }));
  process.exit(0);
}
const profile = String(a.profile || "teach");
if (!PROFILES[profile]) {
  console.log(JSON.stringify({ ok: false, reason: `unknown --profile "${profile}" (teach|argue)` }));
  process.exit(0);
}
const TARGETS = PROFILES[profile];

const raw = readFileSync(a.script, "utf8");
const text = spokenText(raw);
const sents = sentences(text);
const lens = sents.map((s) => s.split(/\s+/).length);
const words = text.split(/\s+/).filter(Boolean);
const scenes = (raw.match(/\[s\d+\]/g) || []).length;

const mean = lens.reduce((x, y) => x + y, 0) / lens.length;
const sd = stdev(lens);
const longPct = lens.filter((l) => l > 15).length / lens.length;
const shortPct = lens.filter((l) => l < 5).length / lens.length;
const longest = Math.max(...lens);
const shortRun = longestShortRun(lens);

// hard numbers: digits, or spelled-out quantities that carry a figure
const numberHits = (text.match(/\b\d[\d,.]*\s*(%|percent|crore|lakh|million|billion|trillion)?\b/gi) || [])
  .map((m) => m.trim().replace(/[.,;:]$/, ""))
  .filter((m) => !/^(1[6-9]|20)\d\d$/.test(m));      // bare years are context, not stats
const fillerHits = FILLER.filter((f) => text.toLowerCase().includes(f));
const properNouns = new Set(
  words.filter((w, i) => i > 0 && /^[A-Z][a-z']{2,}/.test(w) && !/[.!?]$/.test(words[i - 1] || ""))
       .map((w) => w.replace(/[^A-Za-z']/g, ""))
);
const secondPerson = (text.match(/\b(you|your|you're|you've|yourself)\b/gi) || []).length;
const emDashes = (text.match(/—/g) || []).length;

const wps = Number(a.wps ?? TARGETS.wps);
const estDuration = words.length / wps;
const target = a.length ? Number(a.length) : null;

const checks = [];
const add = (id, pass, detail, hint) => checks.push({ id, pass, detail, ...(pass ? {} : { hint }) });

add("mean_sentence_length", mean >= TARGETS.meanMin && mean <= TARGETS.meanMax,
  `${mean.toFixed(1)} words (target ${TARGETS.meanMin}–${TARGETS.meanMax})`,
  mean < TARGETS.meanMin ? "Too clipped. Join related beats into flowing sentences; short only works against long."
                         : "Too dense. Break the longest beats and add a short marker between them.");

add("rhythm_variation", sd >= TARGETS.stdevMin && sd <= TARGETS.stdevMax,
  `stdev ${sd.toFixed(1)} (target ${TARGETS.stdevMin}\u2013${TARGETS.stdevMax === 99 ? "\u221e" : TARGETS.stdevMax})`,
  sd < TARGETS.stdevMin ? "Sentences are too uniform for this register. The hit lands because of what preceded it."
                        : "Too jagged for a teaching register. Uniformity is patience \u2014 even it out and put the variance in an authored [pause].");

add("has_a_cascade", longest >= TARGETS.longestMin,
  `longest sentence ${longest} words (target ${TARGETS.longestMin}+)`,
  profile === "argue" ? "No build. Write one long accumulating sentence \u2014 a thing in motion, described without stopping."
                      : "Every sentence is short. Let at least one run long enough to carry a full idea.");

add("long_sentence_share", longPct >= TARGETS.longPctMin && longPct <= TARGETS.longPctMax,
  `${(longPct * 100).toFixed(0)}% over 15 words (target ${TARGETS.longPctMin * 100}–${TARGETS.longPctMax * 100}%)`,
  longPct < TARGETS.longPctMin ? "Not enough long sentences to build with."
                               : "Too many long sentences; the shorts have stopped functioning as punctuation.");

add("short_sentence_share", shortPct <= TARGETS.shortPctMax,
  `${(shortPct * 100).toFixed(0)}% under 5 words (max ${TARGETS.shortPctMax * 100}%)`,
  "Everything is a punchline, so nothing is. Cut the fragments or fold them into the sentence before.");

add("no_staccato_run", shortRun <= TARGETS.maxShortRun,
  `longest run of short sentences: ${shortRun} (max ${TARGETS.maxShortRun})`,
  "A run of short sentences reads as a list out loud. Break it with a long one.");

add("hook_length", lens[0] <= TARGETS.hookMaxWords,
  `hook is ${lens[0]} words (max ${TARGETS.hookMaxWords})`,
  "The hook has to work muted, as text, in about a second.");

add("number_budget", numberHits.length <= TARGETS.maxNumbers,
  `${numberHits.length} hard numbers (max ${TARGETS.maxNumbers}): ${numberHits.slice(0, 6).join(", ")}`,
  "Stats support, they don't carry. Replace the extras with a scenario the viewer can picture.");

add("named_entities", properNouns.size >= 1,
  `${properNouns.size} named ${properNouns.size === 1 ? "entity" : "entities"}: ${[...properNouns].slice(0, 6).join(", ")}`,
  "Nobody to watch. Name the person, the company, the place — not 'developers' or 'the industry'.");

add("no_filler", fillerHits.length === 0,
  fillerHits.length ? `found: ${fillerHits.join(", ")}` : "none",
  "Banned filler phrasing — see the creative laws in SKILL.md.");

add("second_person", words.length === 0 || secondPerson / words.length >= TARGETS.secondPersonMin,
  `${secondPerson} second-person words (${((secondPerson / words.length) * 100).toFixed(1)}% of ${words.length}, target ${(TARGETS.secondPersonMin * 100).toFixed(0)}%+)`,
  "Not addressed to anyone. Make it *your* system, *your* key, *your* defense.");

add("em_dash_restraint", emDashes <= 2,
  `${emDashes} em dashes (max 2)`,
  "Em dashes are a written device; spoken, the model renders the pause unevenly. Use a full stop or a conjunction.");

// Retention: viewers leave during a long one-speaker monologue that follows the answer, before the
// promised "catch" arrives. See style.md §15.
const sceneRows = sceneList(raw);
const stretch = longestStretch(sceneRows);
const stretchMax = stretch.duo ? 8 : 6.5;
const stretchSecs = stretch.words / wps;
add("longest_stretch", stretchSecs <= stretchMax,
  `${stretch.duo ? "one speaker" : "one scene"} for ~${stretchSecs.toFixed(1)}s (${stretch.from}${stretch.to !== stretch.from ? `–${stretch.to}` : ""}, max ${stretchMax}s)`,
  stretch.duo ? "A lecture, not a conversation. Break it with the other voice: an objection, a guess, a 'wait, so…'."
              : "Too long on one beat. Split it into two scenes, each with its own picture.");

const payoffId = typeof a.payoff === "string" ? a.payoff : null;
const payoffIdx = payoffId ? sceneRows.findIndex((s) => s.id === payoffId) : -1;
if (payoffIdx < 0) {
  add("payoff_early", false, payoffId ? `scene ${payoffId} not found` : "no --payoff scene named",
    "Name the scene where the twist (or the title's promise) lands: --payoff sN.");
} else {
  const payoffAt = sceneRows.slice(0, payoffIdx).reduce((n, s) => n + s.words, 0) / wps;
  const limit = Math.min(20, 0.45 * estDuration);
  add("payoff_early", payoffAt <= limit,
    `${payoffId} starts at ~${payoffAt.toFixed(1)}s of ~${estDuration.toFixed(0)}s (must be by ${limit.toFixed(1)}s)`,
    "The twist arrives after most viewers have left. Move it up and spend the back half on what it implies.");
}

if (target) {
  const drift = Math.abs(estDuration - target) / target;
  add("length_budget", drift <= 0.15,
    `~${estDuration.toFixed(1)}s at ${wps} wps vs target ${target}s (${(drift * 100).toFixed(0)}% off)`,
    "Over or under budget. Cut facts, not pace.");
}

const failed = checks.filter((c) => !c.pass);
const out = {
  ok: failed.length === 0,
  script: a.script,
  profile,
  stats: {
    words: words.length, sentences: sents.length, scenes,
    meanSentence: Number(mean.toFixed(1)), stdev: Number(sd.toFixed(1)), longest,
    pctOver15: Number((longPct * 100).toFixed(0)), pctUnder5: Number((shortPct * 100).toFixed(0)),
    longestShortRun: shortRun, secondPerson, estDuration: Number(estDuration.toFixed(1)),
  },
  rhythm: lens,
  passed: checks.length - failed.length,
  total: checks.length,
  failures: failed,
};
console.log(a.json ? JSON.stringify(out) : JSON.stringify(out, null, 1));

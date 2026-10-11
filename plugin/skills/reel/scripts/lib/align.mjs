// Script parsing and word alignment for /reel.
// Captions always use the script's own words (correct spelling, digits, names);
// timings come from the voice (ElevenLabs character alignment or an ASR transcript).

// Parse script.txt: lines starting with [sN] begin a scene; other non-empty lines continue the previous scene.
export function parseScript(text) {
  const scenes = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^\[s(\d+)\]\s*(.*)$/i);
    if (m) {
      scenes.push({ id: `s${Number(m[1])}`, n: Number(m[1]), text: m[2].trim() });
    } else if (scenes.length) {
      scenes[scenes.length - 1].text += ' ' + line;
    } else {
      throw new Error('script.txt must start with a [s1] scene marker');
    }
  }
  if (!scenes.length) throw new Error('script.txt has no [sN] scene markers');
  scenes.forEach((s, i) => {
    if (s.n !== i + 1) throw new Error(`Scene markers must be contiguous from [s1]; found [s${s.n}] at position ${i + 1}`);
    if (!s.text) throw new Error(`Scene [s${s.n}] is empty`);
  });
  return scenes;
}

export function norm(token) {
  return String(token)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

// ElevenLabs v3 audio tags ("[excited]", "[laughs]") steer delivery; they are spoken direction,
// not words, so they never reach captions or the alignment.
export const TAG_RE = /^\[[^\]]*\]$/;
export const stripTags = (text) => String(text).replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

// Split into display tokens; punctuation-only tokens (—, …, -) attach to the previous word.
export function tokenize(text) {
  const out = [];
  for (const t of String(text).split(/\s+/).filter(Boolean)) {
    if (TAG_RE.test(t)) continue;
    if (!norm(t) && out.length) out[out.length - 1] += ' ' + t;
    else if (norm(t)) out.push(t);
  }
  return out;
}

export function scriptTokens(scenes) {
  const tokens = [];
  for (const s of scenes) for (const t of tokenize(s.text)) tokens.push({ text: t, norm: norm(t), scene: s.id });
  return tokens;
}

function similarity(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  if ((a.length >= 3 && b.startsWith(a)) || (b.length >= 3 && a.startsWith(b))) return 0.8;
  const d = levenshtein(a, b);
  return 1 - d / Math.max(a.length, b.length);
}

function levenshtein(a, b) {
  const prev = new Array(b.length + 1).fill(0).map((_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

// Global alignment (Needleman-Wunsch) of script tokens onto timed tokens.
// Returns script tokens with start/end, plus the share that matched closely.
export function align(script, timed, totalDuration) {
  const n = script.length;
  const m = timed.length;
  const GAP = -0.6;
  const score = (i, j) => {
    const s = similarity(script[i].norm, timed[j].norm);
    return s >= 0.99 ? 2 : s >= 0.7 ? 1 : -0.4;
  };
  const H = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const T = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1)); // 1 diag, 2 up (script gap), 3 left (timed gap)
  for (let i = 1; i <= n; i++) (H[i][0] = i * GAP), (T[i][0] = 2);
  for (let j = 1; j <= m; j++) (H[0][j] = j * GAP), (T[0][j] = 3);
  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      const d = H[i - 1][j - 1] + score(i - 1, j - 1);
      const u = H[i - 1][j] + GAP;
      const l = H[i][j - 1] + GAP;
      if (d >= u && d >= l) (H[i][j] = d), (T[i][j] = 1);
      else if (u >= l) (H[i][j] = u), (T[i][j] = 2);
      else (H[i][j] = l), (T[i][j] = 3);
    }
  }
  const assigned = new Array(n).fill(null);
  let close = 0;
  for (let i = n, j = m; i > 0 || j > 0; ) {
    const t = T[i][j];
    if (i > 0 && j > 0 && t === 1) {
      const sim = similarity(script[i - 1].norm, timed[j - 1].norm);
      // Substitutions still carry positional timing (e.g. "20,000" ↔ "twenty").
      assigned[i - 1] = { start: timed[j - 1].start, end: timed[j - 1].end };
      if (sim >= 0.7) close++;
      i--, j--;
    } else if (i > 0 && (t === 2 || j === 0)) i--;
    else j--;
  }
  const words = interpolate(script, assigned, totalDuration);
  return { words, matchRatio: n ? close / n : 1 };
}

// Fill unmatched script tokens by spreading them across the neighbouring gap, weighted by length.
function interpolate(script, assigned, totalDuration) {
  const out = script.map((t, i) => ({ ...t, ...(assigned[i] || {}) }));
  let i = 0;
  while (i < out.length) {
    if (out[i].start != null) {
      i++;
      continue;
    }
    let k = i;
    while (k < out.length && out[k].start == null) k++;
    const prev = i > 0 ? out[i - 1] : null;
    const next = k < out.length ? out[k] : null;
    let lo = prev ? prev.end : 0;
    const hi = next ? next.start : totalDuration ?? lo + 0.35 * (k - i);
    if (hi - lo < 0.06 * (k - i) && prev) {
      lo = (prev.start + prev.end) / 2;
      prev.end = lo;
    }
    const weights = out.slice(i, k).map((t) => Math.max(1, t.norm.length));
    const total = weights.reduce((a, b) => a + b, 0);
    let cursor = lo;
    for (let x = i; x < k; x++) {
      const dur = ((hi - lo) * weights[x - i]) / total;
      out[x].start = cursor;
      out[x].end = cursor + dur;
      cursor += dur;
    }
    i = k;
  }
  // Enforce monotonic, non-overlapping timings.
  for (let x = 1; x < out.length; x++) {
    if (out[x].start < out[x - 1].start) out[x].start = out[x - 1].start;
    if (out[x - 1].end > out[x].start) out[x - 1].end = out[x].start;
    if (out[x].end < out[x].start) out[x].end = out[x].start;
  }
  return out;
}

// Scene windows: cuts land just before the first word of the next scene.
export function sceneTiming(scenes, words, audioDuration, { tail = 0.5, lead = 0.1 } = {}) {
  const lastEnd = words.length ? words[words.length - 1].end : 0;
  const total = round(Math.max(audioDuration || 0, lastEnd + tail));
  const out = scenes.map((s) => {
    const idx = words.map((w, i) => (w.scene === s.id ? i : -1)).filter((i) => i >= 0);
    return { id: s.id, text: s.text, firstWord: idx[0], lastWord: idx[idx.length - 1] };
  });
  for (let k = 0; k < out.length; k++) {
    const s = out[k];
    if (k === 0) s.start = 0;
    if (k < out.length - 1) {
      const gapStart = words[s.lastWord].end;
      const gapEnd = words[out[k + 1].firstWord].start;
      const cut = gapEnd >= gapStart ? Math.max(gapStart, gapEnd - lead) : gapEnd;
      s.end = round(cut);
      out[k + 1].start = s.end;
    } else {
      s.end = total;
    }
    s.start = round(s.start);
    s.duration = round(s.end - s.start);
    s.speechStart = round(words[s.firstWord].start);
    s.speechEnd = round(words[s.lastWord].end);
  }
  return { duration: total, scenes: out };
}

export const round = (x, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

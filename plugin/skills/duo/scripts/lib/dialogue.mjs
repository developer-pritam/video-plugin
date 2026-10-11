// Two-speaker script parsing for /duo.
//
//   [s1] B: [curious] Okay, why is the sky blue?
//   [s2] A: Because sunlight is every colour at once…
//   [s3] …and the air scatters the short ones hardest.     ← no prefix: same speaker as s2
//
// Scenes are /reel scenes (visual cuts); turns are runs of consecutive scenes by one speaker (one voice clip).
import { parseScript } from '../../../reel/scripts/lib/align.mjs';

export const SPEAKERS = ['A', 'B'];
const PREFIX_RE = /^([AB])\s*:\s*/;
const LEADING_TAGS_RE = /^(\s*\[[^\]]*\]\s*)+/;

export function parseDialogue(text) {
  const scenes = parseScript(text);
  let current = null;
  for (const s of scenes) {
    const m = s.text.match(PREFIX_RE);
    if (m) {
      current = m[1];
      s.text = s.text.slice(m[0].length).trim();
    }
    if (!current) throw new Error(`[${s.id}] needs a speaker prefix ("A:" or "B:") — the first scene sets who opens`);
    if (!s.text) throw new Error(`[${s.id}] is empty after its speaker prefix`);
    s.speaker = current;
    s.tags = (s.text.match(LEADING_TAGS_RE)?.[0].match(/\[([^\]]*)\]/g) || []).map((t) => t.slice(1, -1).trim().toLowerCase());
  }
  return scenes;
}

export function groupTurns(scenes) {
  const turns = [];
  for (const s of scenes) {
    const last = turns.at(-1);
    if (last && last.speaker === s.speaker) last.scenes.push(s);
    else turns.push({ id: `t${String(turns.length + 1).padStart(2, '0')}`, speaker: s.speaker, scenes: [s] });
  }
  return turns;
}

// Quick interjections ("Wait—", "But…", "So…") come in tighter than an ordinary reply.
export function isInterjection(text) {
  return /^(wait|but|so|hold on|hang on|okay so|oh|huh|what)\b/i.test(String(text).replace(LEADING_TAGS_RE, '').trim());
}

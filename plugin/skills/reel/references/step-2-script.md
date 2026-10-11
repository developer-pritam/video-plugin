# Step 2: Script and storyboard

Write two files:

- `<output-dir>/script.txt`: the exact words that will be spoken, one scene per line, with scene markers.
- `<output-dir>/reel-plan.md`: the angle, hook, and scene-by-scene storyboard.

The plan says **what** the reel must communicate and **which material** to use. It does not prescribe Hyperframes implementation (no GSAP, no selectors, no HTML).

## Length budget

Narration pace is ≈150–160 words per minute (≈2.6 words/second) for ElevenLabs narrators and human recordings, slower for `calm`/`documentary`, faster for `punchy`. **Kokoro voices are faster: ≈3.1 words/second at speed 1.0** (measured: 85 words → 27s with `af_heart`), so with Kokoro budget ~20% more words for the same length, or accept a shorter reel. The real duration from Step 3 always wins.

| Target | Words (voiced) | Scenes |
|---|---|---|
| 20s | 45–55 | 6–8 |
| 30s | 70–85 | 9–12 |
| 45s | 105–120 | 13–17 |
| 60s | 140–160 | 18–22 |

Count the words. Over budget → cut facts, not pace. A scene is 1.5–4s of speech (usually one short sentence or half a long one).

Budget against the **spoken** length: Step 5 adds a 2–2.5s silent tail after the last word for the end card and the loop, so a 30s target means ~27.5s of narration.

## script.txt format

```
[s1] In 1932, Australia went to war with birds.
[s2] Twenty thousand emus were flattening wheat farms in Western Australia.
[s3] So the army sent two soldiers, two machine guns, and ten thousand bullets.
…
```

Rules:
- One `[sN]` marker per scene, at the start of the line, numbered from 1 with no gaps. Everything after the marker is spoken.
- Captions are built from these exact words, so spell things the way they should appear on screen. Use digits for years and short numbers ("1932", "20,000"); write large or ambiguous numbers the way they are spoken ("a million", "three and a half").
- Write for the ear: short sentences, one idea per sentence, active voice, concrete nouns. No parentheses, no semicolons, no abbreviations the voice would read wrong ("vs." → "versus", "e.g." → "like").
- Contractions sound human ("it's", "didn't"). Vary sentence length. A two-word sentence after a long one is a beat.
- Punctuation is direction: a comma is a short breath, a period a full stop, an em dash a sudden turn, "…" a held pause. Use them deliberately.
- Every factual sentence maps to a numbered fact in `research.md`. Nothing new enters here.
- `--verbatim`: copy the user's script exactly; only add scene markers at sentence boundaries.

## The first 2–3 seconds: establish, then hook

By 2.5 seconds a muted viewer must know **what this reel is about and why to stay**. Two channels do two jobs at once:

- **On screen — the establishing card.** Kicker, topic, promise, over the hero photo, fully visible at frame 0 and held for the first 2–3 seconds. The topic is stated plainly ("Why the sky is blue"), the promise says what they'll get ("and why sunsets aren't"). This card is also the Instagram cover — see `thumbnails.md`.
- **Spoken — the hook.** A question that indicts the viewer, a contradiction, a stakes claim, or a cold open at the story's peak (`formats.md` has formulas per format). It opens the gap the rest of the reel closes.

The spoken hook still never announces the topic: no greetings, no "in this video", no "today we're talking about". That's what the card is for. If the spoken hook happens to name the topic, the card and the voice agree — fine.

The spoken hook should take ≤ 3 seconds. When the establishing card is up, the voice can ask its question over it; the card carries the answer to "what is this?", the voice carries "why should I care?".

## On-screen text vs captions

- **Captions** transcribe the voice (built automatically from `words.json`).
- **On-screen labels** add information: a name, a year, a number, a place, a step count. 1–5 words each, placed away from the caption band.
- Never put a full sentence on screen that is also being spoken; the caption already carries it.
- For `--no-voice` reels, on-screen text carries the story: 3–9 words per card, each held ≥ 0.3s per word.

## reel-plan.md template

```markdown
# Reel Plan: [Title]

## The one thing
[What the viewer learns. One sentence.]

## Angle
[Why this is interesting now; the gap the hook opens; what makes this reel specific.]

## Format / Tone / Length
- Format: [explainer / story / listicle (+variant)]
- Tone: [preset] — direction: [freeform phrase] — interpretation: [how it changes voice, pace, look]
- Target length: [s] · Words: [n]

## Establishing card (0–2.5s) — also the Instagram cover
- Kicker: "[category, 1–3 words — e.g. SECURITY 101]"
- Topic: "[the subject, plainly, 2–4 words]"
- Promise: "[what they'll get, ≤ 7 words]"
- Hero: [the strongest real photo; where its subject is (focus) and where it sits under the text (place)]

## Hook (spoken over the card)
- Spoken: "[line]" — does not announce the topic; the card does that

## Thumbnails (Shorts, vertical)
- Title: "[searchable, names the topic plainly]"
- a: [curiosity angle] · b: [clarity angle] · c: [stakes angle] — each paid off by a named moment in the reel

## Retention map
- Twist / title promise lands: s[n] at ~[x]s (must be ≤ 20s, or ≤ 45% of a shorter reel)
- Loops: [each answered question → the question it opens, in one line]
- Interrupts: [the ~[x]s mark of every cut, new shot, or second voice after 10s — no gap over ~6s]

## Loop / payoff
[Last line and how it hands back to the hook.]

## Look
- Palette: [2–3 colors that suit the subject — e.g. sepia + off-white + one red accent for WWI archives]
- Type: [display font + caption font, from tones.md or brief]
- Texture/finish: [film grain amount, grade, paper texture, none]
- Caption style: [from tones.md; position; highlight color]

## Audio
- Voice: [provider / voice id / speed / delivery notes]
- Music mood: [mood + energy arc, or none]; music source: [media-use catalog / user library / none — add trending audio in-app]
- SFX posture: [sparse / moderate / dense]

## Storyboard

### s1 — Hook — ~[x]s
VO: "[exact line from script.txt]"
Visual: [source type: archive / stock / data / map / screenshot / type / face / ai] — [what exactly] — query: "[search]"
On screen: "[label]" (or none)
Motion: [slow push-in / pan across / hard cut on "war" / highlight stroke on the year / count-up]
Sound: [whoosh on cut / typewriter tick / none]
Transition → s2: [hard cut / whip / match cut / dissolve]

### s2 — [role] — ~[x]s
…

## Fact trace
s1 → fact 1 · s2 → fact 2 · s3 → facts 3, 4 · …
```

Every scene needs a **specific** visual. If the only honest option is typography, say so ("type: giant '10,000 bullets' in stencil font") and make it a designed moment, not filler.

## Pacing rules

- The picture changes every 1.5–3s. In a 4s scene, plan a second beat (push-in, a label appearing, a highlight stroke, a cut to a detail of the same image).
- Alternate scale: wide → detail → wide. Alternate source types so it is not six stock clips in a row.
- Put the strongest visual in s1 and the second-strongest at the twist.
- Numbers are moments: count-ups, stacks, comparisons, a chart line drawing on. Give them 1.5–2.5s.
- Lists: each item gets the same visual structure so the viewer learns the pattern (number + label + visual); vary only the content.

## Score it before anyone reads it

```bash
node <skill-dir>/scripts/score-script.mjs --script <output-dir>/script.txt --profile teach --payoff <sN> --length <target-seconds>
```

Mechanical checks drawn from `references/voice/style.md`: sentence-length mean and variance, whether there is a long accumulating sentence to build with, runs of clipped fragments, the hard-number budget, named entities, banned filler, em-dash restraint, hook length, the length budget, and two retention checks (§15): the `--payoff` scene must start by ~20s, and no single speaker (duo) or scene (solo) may run past ~8s / ~6.5s.

It is a rhythm check, not a taste check. A pass does not mean the script is good; a fail almost always means it is not. Rewrite and re-run until it passes, or until you can say out loud why a specific failure is right for this script — then tell the user that when you show it.

**Pass `--profile`.** `teach` (the default) wants even sentences and high second-person; `argue` wants violent contrast and a long cascade. Scoring a teaching script against `argue` will tell you to break exactly what makes it work.

In the `argue` register the most common failure is **everything is too short**. Clipped fragments feel punchy while writing and read as a list out loud. The fix is never to add more short lines; it is to fold beats together into one sentence that moves, and let the short lines work against it.

## Script review

Runs only with `--review-script` (alias `--review`), between Step 2 and Step 3. This is the last checkpoint before the run starts costing ElevenLabs credits, bandwidth and render minutes, and before every later artifact is timed to these exact words.

**Show the script in the chat.** Do not just point at `script.txt` and ask "look good?" — the user should be able to read and judge it without opening a file:

```
**"[Title]"** — [format], [tone], ~[n]s · [n] words

[s1] From October 15th, UPI stops being free. Not for you — for shops.
[s2] 0.4% on merchant payments above 2,000 rupees, capped at 300.
…
```

Keep the scene markers visible: they are how the user says "cut s4" or "s7 is flat". Under the script, add at most four short lines — the hook as it appears on screen at frame 0, the loop/payoff line, anything you had to interpret (a freeform tone, an ambiguous topic), and anything you deliberately left out and why (a fact you could not source, a claim that was too contested). Do not paste `reel-plan.md`; offer it.

**Then ask.** Use `AskUserQuestion` with these as the options:

- **Approve** — record it as written.
- **Revise** — they say what to change in their own words; rewrite and show it again.
- **Tighter** / **Looser** — cut to the shortest version that still lands, or use the headroom for one more beat. (Only offer the one that applies: `Tighter` when the word count is at or over budget, `Looser` when it is well under.)
- **I'll edit it** — they edit `script.txt` directly; when they say go, **re-read the file from disk**, re-derive the scene list from its markers, and continue from what is actually there, not from what you wrote.

**Revision rules.** A revision re-runs Step 2's gate, not just the words: if a rewrite adds a claim, it needs a source in `research.md` first — say so and go find one rather than writing an unsourced line. If it changes length materially, recheck the word budget. If it changes the hook, recheck that the hook still works muted at frame 0. Rewrite the whole script, not a patch, so the pacing stays even; show it again and keep asking until approved.

Keep `reel-plan.md` in sync with the approved script before moving on — the storyboard, scene VO lines and fact trace all have to match the words that will actually be recorded.

## Gate

- With `--review-script`: the user approved the script, and `script.txt` + `reel-plan.md` match what they approved.
- `script.txt` has contiguous `[s1]…[sN]` markers and the word count fits the budget.
- `reel-plan.md` has every section filled; every scene has VO, a specific visual with a source type, and a transition.
- Every factual line appears in the fact trace.
- The hook works muted and is ≤ 2s spoken.

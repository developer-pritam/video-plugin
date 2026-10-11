# Voice: measured rules

Rhythm and structure rules for spoken reel scripts. **Read this before writing any script.** These override the generic guidance in `step-2-script.md` wherever they conflict.

---

## Two registers — pick one first

There are two registers, and the rhythm targets differ.

| | `teach` | `argue` |
|---|---|---|
| Feels like | patiently walking you through it | someone who can't believe this |
| Mean sentence | 9–11 words | 10–13 words |
| **Stdev** | **3–5 (even on purpose)** | **6+ (violent contrast)** |
| Longest sentence | 14–18 | 25+, a real cascade |
| Over 15 words | 5–12% | 12–25% |
| Second person | **~10% of all words** | moderate |
| Pace | ~2.7 wps | 3.0–3.4 wps |
| Profanity | never | sparse, `--spicy` only |
| Closer | symmetric maxim, then a trap | a consequence |

**Default to `teach`.** It needs no attitude to work, and it reaches people who do not already care about the subject. Use `argue` for news, feuds, launches and anything with a villain — subjects where the viewer already has a stake.

In `teach`, **do not "fix" even sentence lengths.** Uniformity is patience. The variance lives in the authored pause, not in word count.

Pass the register to the scorer: `score-script.mjs --profile teach|argue`.

---

## 1. Rhythm is the whole game — but it is not only word count

The failure mode is writing everything short. Clipped fragments feel punchy in isolation and read as a list out loud — when every sentence is a punchline, none of them is. The hit lands *because* of what preceded it.

**Targets for a 45–60s script in the `argue` register** (see the table above for `teach`):

| Metric | Target | Fail |
|---|---|---|
| Mean sentence length | 9–13 words | under 8 |
| Standard deviation | 6 or more | under 5 |
| Sentences over 15 words | 12–25% | under 8% |
| Sentences under 5 words | 10–22% | over 30% |
| Longest sentence | at least 18 words | under 16 |
| Consecutive sentences under 6 words | at most 3 | 4 or more |

`scripts/score-script.mjs` checks all of these. Run it before showing the user a draft.

## 2. Build, then hit

The signature move is a **short setup followed by a long cascade**, or a long claim followed by a short gut-punch. Never a run of same-length beats.

```
[2 words]   setup
[38 words]  one sentence that accumulates verbs — it does this, and then this,
            and then this, and it still hasn't stopped
```

The long sentence is not a run-on by accident. It is a **demonstration through accumulation**: one thing in motion, described without stopping, so the viewer feels the momentum rather than reading a list. If the script has no sentence over 18 words, it has no build.

## 3. The hook is a long→short one-two

Pattern: a flat claim that contradicts what the viewer assumes, naming a real entity, then a very short correction.

```
[9–14 words]  <Named entity> is not the <expected thing>.
[2–4 words]   <Other named entity> is.
```

Or: a long setup that states the whole thesis in one breath, with the surprising *because* inside it. Do not open with a definition, and do not open with the topic's name as a label.

## 4. Re-aim at beat 4–5 with a question

After the setup, ask the question the reel actually answers, in the narrator's voice:

> But why is <entity> really doing <thing>?

This is not filler. It tells the viewer what they are now watching for, and it earns the evidence that follows.

## 5. Name people

Abstractions — "developers", "merchants", "traders", "the industry" — have no skin in the game and give the viewer nobody to watch.

If a fact involves a person, name them. If it involves a company, name it. If it genuinely involves a category, find the specific instance the research turned up and use that instead.

## 6. Evidence is a scenario, not a stat

Statistics support; they do not carry. A 4-sentence micro-story beats a chart: someone tries something, the unexpected happens, a beat of disbelief, then the payoff. One concrete thing happening, no numbers.

Use at most **two hard numbers** in a 50s script, and give each its own beat. Everything else should be something the viewer can picture.

## 7. React in the narrator's voice

The narrator is a person watching this with you, not a documentary voice. Short interjections — a beat of disbelief, an aside, an eye-roll — are what make it sound human.

Place them **after** the thing they react to, never before, and never inside a factual claim.

## 8. "But" is the workhorse

Turns are made with plain connectives — "But", "And", "Because", "Except", "Well" — at the start of sentences. Not "However", not "That said", not an em-dash doing the work of a conjunction.

Watch the em-dash habit: it is a written device. Spoken, it becomes a pause that the voice model renders unevenly. Prefer a full stop or a conjunction.

## 9. Close on a consequence, not an aphorism

Aphorisms ("X isn't the lock, it's the clock") feel like endings and close the thought. Strong reels end on what the viewer now has to live with:

- an implication they hadn't considered
- a question they now carry — is this worth a fight with <entity>?
- a reframe that recontextualises the hook

Rule: the last line should make the viewer think about **something outside the video**. If it only summarises the video, rewrite it.

## 10. Profanity, if `--spicy`

Sparse, and always on the *hype* word or the *absurdity* — never on a number, a person, or a source. At most one instance per script. It reads as exasperation with nonsense, not as edge.

---

## 11. Write the beat in

A pause is a rhythm event. Author it: `[pause]` after the hook question, after a reveal, before a correction. ElevenLabs v3 reads the tag; the scorer cannot see it, so a script that measures "flat" may be correctly paced.

One beat in the hook is close to mandatory in `teach`. It is the gap the viewer fills with "…yes, actually" before you name the thing.

## 12. Analogy before technology

Reach for a physical everyday object before the technical instance. History gives authority; an everyday analogy gives comprehension, and comprehension travels further.

Structure: the object → the false comfort it creates → the moment it collapses → *then* the technical version of the same thing.

## 13. Put the viewer's rationalization in their own mouth

A strong move:

> You might think: `<the wrong belief, quoted, in their words>`.

Name the excuse before dismantling it. The viewer feels caught rather than lectured, and the refutation lands on a belief they have already admitted to.

## 14. Closers: a maxim, or a trap

`argue` closes on a consequence. `teach` closes on one of:

- a **symmetric maxim** — two clauses in parallel construction ("Easy to start, hard to stop")
- a **logical trap** — collapse the position using its own words ("if it only works when nobody checks, it doesn't really work")

Best is both, maxim first. What is still banned in either register is a closer that only *summarises* the video.

## 15. Retention: pay the twist off early, then open the next loop

A common retention failure: most viewers stay past the hook, but the average view ends right after the reel answers the hook's question and starts a long one-speaker explanation over a single held shot. The title's promise ("the catch", the reveal) arrives in the back half, after most viewers have left.

Three rules come from that:

- **Pay the twist off by ~20s** (by 45% of runtime in a shorter reel). The twist is whatever the title or hook promised: "the catch", the reason, the reveal. Spend the back half on what the twist *implies*, not on getting to it. Scorer: `--payoff sN`, check `payoff_early`.
- **Never close a loop without opening the next one in the same beat.** Once the viewer has the answer, they have a reason to leave. The answer should arrive with "…which is exactly why <the next problem>." A question from the asker, a "but", a stake: anything that keeps something unresolved.
- **No stretch over ~8s for one voice (duo) or ~6.5s for one scene (solo).** In a duo, the asker interrupts: an objection, a wrong guess, a "wait, so…". Those interruptions are also the pattern interrupts the edit needs: each one is a cut, a new shot, a sound. Scorer: `longest_stretch`.

Cut the side-fact before you cut the pace. A true, sourced tangent at the wrong moment costs more than it adds.

## Checklist before showing a draft

- [ ] `score-script.mjs` passes, or every failure is deliberate and explained to the user.
- [ ] At least one sentence over 18 words that accumulates rather than lists.
- [ ] Hook is a long→short one-two naming a real entity.
- [ ] A re-aiming question lands by beat 5.
- [ ] At most two hard numbers, each on its own beat.
- [ ] At least one beat is a scenario the viewer can picture, not a statistic.
- [ ] The closer points outside the video.
- [ ] The twist lands by ~20s, and every answered question opens the next one.

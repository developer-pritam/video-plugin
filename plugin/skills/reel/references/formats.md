# Formats

Three core formats plus variants. Each gives a starting shape. The facts decide the actual beats: merge, cut, or reorder when the material asks for it.

---

## `explainer`

For "why / how does X" topics: science, money, psychology, "the real reason…".

**Shape (30s):**
```
s1  Hook: the question or the counterintuitive claim        0–2s
s2  Why it matters / what people assume                     2–6s
s3–5 Mechanism: 2–3 cause→effect beats, one idea each        6–22s
s6  The twist: the detail that reframes it                  22–27s
s7  Loop line: hands back to the hook                       27–30s
```

**Hook formulas:**
- Contradiction: "The sky isn't blue. Your eyes are just bad at purple."
- Stakes question: "Why does a plane full of fuel weigh less at landing?"
- Myth flip: "You've been told we use 10% of our brain. We use all of it, just not at once."
- Specific number: "Your body replaces 330 billion cells a day."

**Visuals that work:** real footage of the phenomenon (stock), diagrams built as designed type + arrows over real footage, real charts for numbers, macro detail shots.

**Twist ideas:** the edge case, the human cost, the "which is why…" that connects to daily life.

---

## `story`

For history, true stories, people, disasters, heists, discoveries.

**Shape (40s):**
```
s1  Cold open at the peak moment (in medias res)            0–3s
s2  Who / where / when: the setup                           3–9s
s3–5 Escalation: each beat raises stakes or absurdity        9–28s
s6  The turn: what nobody expected                          28–34s
s7  Resolution + echo of the opening image                  34–40s
```

**Hook formulas:**
- Peak moment: "Two soldiers. One machine gun. Twenty thousand emus. The emus won."
- Impossible fact: "In 1518, hundreds of people in Strasbourg danced until they died."
- Character + stakes: "This man was fired for washing his hands. He was right."
- Date + place stamp: "April 14th, 1912. 11:40 PM. The North Atlantic."

**Visuals that work:** archival photos with slow push-ins and pans, period maps with a route drawing on, newspaper clippings with a highlighted line, date/place stamps in a typewriter or stencil face, a real portrait at the character reveal.

**Rules:** tell it in scenes, not summaries. One concrete detail per beat (a name, an object, a number). Use present tense in the cold open for immediacy.

**Loop:** end on the image or line from s1, now understood differently.

---

## `listicle`

For tips, tools, habits, mistakes, places, facts about X.

**Shape (30s, 4 items):**
```
s1  Count promise + payoff: "4 habits that fix your sleep"  0–2s
s2  Item 1 (strong)                                          2–8s
s3  Item 2                                                   8–14s
s4  Item 3                                                   14–20s
s5  Item 4 (strongest; save the best for last)               20–27s
s6  Loop: "…and number 1 is the one nobody does."           27–30s
```

**Hook formulas:**
- Count + outcome: "3 tricks that make people trust you in 10 seconds."
- Count + enemy: "5 foods marketed as healthy that aren't."
- Count + insider: "4 things pilots know that passengers don't."

**Rules:**
- 3–5 items for 30s, up to 7 for 60s. Each item: number + short label on screen + one visual + 1–2 spoken sentences (what + why, with one sourced specific).
- Same visual structure for every item (number position, label style) so the viewer learns the pattern.
- Order: strong, good, good, strongest. Never lead with the weakest.
- Label stays on screen for the whole item (the viewer screenshots lists).

---

## Variants

### `myth-vs-fact` (explainer variant)
"MYTH" stamped over the common belief with a real image → hard cut → "FACT" with the sourced correction and evidence. 2–3 pairs, or one myth told in depth.

### `timeline` (story variant)
A moving date axis; each beat is a year + one image + one line. Great for "the history of X in 30 seconds". Keep it to 5–7 dates.

### `versus` (explainer variant)
Split screen or alternating cards comparing two things across 3–4 attributes with real numbers. End on the surprising winner.

### `news-flash` (explainer/listicle variant — SaaS, AI tools, tech)
"X just shipped Y, and here's why it matters." Built on **real product UI**, captured with `capture.mjs`.

**Shape (25s):**
```
s1  Hook: the product + what changed, on the actual UI     0–3s
s2  What it is, in one line (for people who don't know it)  3–7s
s3  The change itself, shown on screen (the new panel,      7–16s
    the pricing row, the setting) — 2–3 beats
s4  Why it matters / who it's for / the catch              16–22s
s5  Verdict + loop line                                    22–25s
```

**Hook formulas:** "Notion just added X." · "This shipped Tuesday and nobody noticed." · "Your $20/month tool just got Y for free." · "Three AI tools that replaced my [workflow]."

**Rules:**
- **Show the product, not a logo on a gradient.** Every claim about the UI is a screenshot of that UI.
- **Date it.** Say or stamp when it shipped; news reels rot. Re-check before reposting.
- **Sourced:** link the changelog / release post / pricing page in `sources.md`, and name it on screen.
- **Say the catch.** Price, waitlist, region lock, or "beta". Credibility is the channel's asset.
- **No fake urgency**, no "you won't believe", no invented numbers. Never imply the product endorses you.
- Keep the product's own name and mark accurate; a wrong logo or old UI is the fastest way to look automated.

### `one-number` (explainer variant)
Built around a single striking statistic: reveal it, make it tangible with a comparison ("that's every person in Tokyo, twice"), explain where it comes from, end on what it means for the viewer. Uses a real chart from OWID / World Bank.

---

## Choosing a format

| Input looks like | Format |
|---|---|
| A "why/how" question, a concept, a phenomenon | `explainer` |
| An event, a person, a date, "the history of…" | `story` (or `timeline` for long spans) |
| "N ways/tips/things/mistakes", a set of items | `listicle` |
| A product launch, update, pricing change, new AI tool | `news-flash` |
| A common belief the facts contradict | `myth-vs-fact` |
| Two things people compare | `versus` |
| One big statistic | `one-number` |

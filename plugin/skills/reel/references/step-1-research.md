# Step 1: Research

Turn the input into a sourced fact sheet at `<output-dir>/research.md`. This is the only place facts enter the pipeline: later steps may reshape and cut, never add.

## Input modes

| Input | What to do |
|---|---|
| A bare topic ("why the Titanic sank") | Full web research (below). |
| A URL | Fetch it (WebFetch). Treat it as the primary source, then verify its 2–3 most surprising claims elsewhere. |
| Pasted notes | Notes are the primary source. Research only to verify surprising claims and fill obvious gaps; tag each fact with `source: user notes` or a URL. With `--no-research`, trust the notes and skip verification. |
| Pasted script + `--verbatim` | Keep the words. Still extract facts into the sheet and verify them; if a claim is wrong, tell the user and propose a fix — never silently change a verbatim script. |

Save the user's raw input verbatim to `<output-dir>/input.txt` first.

## Research procedure (bare topic or verification)

1. Run 3–6 WebSearch queries from different angles: the plain question, the key named entity, "myth" / "misconception", and a primary-source angle ("site:.gov", "site:.edu", museum, original paper, contemporary newspaper).
2. Prefer primary and authoritative sources: original papers, government/statistical agencies, museums and archives, encyclopedias with citations, reputable newspapers. Avoid content farms, AI-written listicles, and unsourced social posts.
3. WebFetch the 2–4 best pages and extract facts with the exact numbers, dates, names, and units.
4. Cross-check every **surprising** fact (the ones that will carry the hook or the twist) against a second independent source. If sources disagree, say so in the sheet and use the conservative figure or phrasing ("around", "at least").
5. Stop when you can answer the rubric. A 30–45s reel uses 5–10 facts; do not over-research.

## Fact hygiene

- Numbers get a unit and a year ("1.4 billion people (2023)").
- Record who said a quote, where, and when; never paraphrase a quote inside quote marks.
- Mark contested or popular-but-wrong claims explicitly (`contested:` / `myth:`); these are great hooks when framed correctly ("You've been told X. It's actually Y.").
- Never state medical, legal, or financial advice as fact. Frame as information and note "not advice" in the caption when relevant.
- If the topic is breaking news or changes fast, note the date of each source.

## Visual evidence inventory

While researching, collect what can be **shown**, because real visuals are what make the reel feel human-made. For each item note the likely source:

| Evidence | Likely source |
|---|---|
| Named people, artifacts, ships, buildings, artworks | Wikimedia Commons, The Met, Smithsonian, Library of Congress, NASA |
| Historical events and eras | Wikimedia Commons (period photos, newspapers, maps), Smithsonian |
| Places, routes, borders, spread over geography | Mapbox (satellite / streets / dark), archival maps on Wikimedia |
| Numbers, trends, comparisons | Our World in Data, World Bank (real charts) |
| Everyday actions, nature, cities, science processes | Pexels / Pixabay stock video |
| Space, Earth from orbit, rockets | NASA Images |
| Real headlines, papers, posts | Screenshot of the actual page (credit the outlet) |

Write concrete search queries for each (`"Titanic 1912 departure Southampton photograph"`, not `"ship"`).

## research.md template

```markdown
# Research: [Topic]

## One-line answer
[What the viewer will know after watching. One sentence.]

## Facts
1. [Fact with number/unit/year.] — source: [URL] ([publisher], [date])
2. …
(5–10 facts. Mark `★` on the 1–2 most surprising. Mark `contested:` / `myth:` where relevant.)

## Hook candidates
- [Surprising fact phrased as a hook] — uses fact #[n]
- [Question or claim that creates a gap] — uses fact #[n]

## Visual evidence
- [What] → [source] → query: "[search query]"
- …

## Rubric
1. What is the one thing the viewer learns?
2. What is the most surprising sourced fact?
3. What is the hook (first 1–2 seconds, works as text alone)?
4. Which format fits: explainer, story, or listicle? Why?
5. What real visuals exist (people, places, objects, data)?
6. What is the shortest reel that lands it (20 / 30 / 45 / 60s)?
7. What tone fits (preset + freeform direction)?
8. What is the payoff or twist at the end, and how does it loop back to the hook?
9. What should the caption's first line say?

## Sources
- [URL] — [publisher], [title], [date accessed]
```

## Gate

- All 9 rubric questions answered.
- Every fact that will be spoken has a source (URL or `user notes`).
- At least one ★ surprising fact, cross-checked.
- Format chosen.

# Carousels (`--carousel`)

An Instagram carousel: 5–10 swipeable stills instead of a video. Same research and sourcing as a reel; no voice, no composition, no render. Carousels are judged on **saves and shares**, not watch time, so they suit content people want to keep: steps, lists, comparisons, commands, cheat sheets.

## What changes in the pipeline

| Step | Reel | Carousel |
|---|---|---|
| 1 Research | same | same (every number on a slide is sourced) |
| 2 Script | `script.txt` + storyboard | `build/carousel.json`: the slides, written as text you read, not text you hear |
| 3 Voice | voice.mjs | **skipped** |
| 4 Visuals | per scene | per slide: real photos, real page captures, real code. Many slides need none |
| 5 Compose | Hyperframes | **skipped**: `carousel.mjs` renders the slides |
| 6 Deliver | deliver.mjs + thumbnail.mjs + youtube.txt | `carousel.mjs` + `instagram.txt` |

## The shape

```
1  Cover      the promise. The only slide most people see. A real photo + 4–9 big words, or a stat
2  Re-hook    the payoff starts here. Instagram re-shows slide 2 to people who scrolled past slide 1,
              so slide 2 must also work as an opener (never "Let's start", never a table of contents)
3…n-1  Body   one idea per slide: a point, a capture, a code block, a stat, a quote
n  End        the ask: one question or one action (save / share / follow), the mark and the handle
```

- **Length:** 6–10 slides. Up to 10 if it may be posted through the API (Studio); the app takes 20.
- **Words:** ≤ 45 per slide (the script warns). A slide that needs more is two slides.
- **Each slide earns the next swipe.** End a body slide on something unresolved when you can (number "01 / 05", a half-finished list, "but the third one…").
- **Text is read, not heard.** Shorter than a script line, and no "you'll see" or "as I said". Specific beats general, same as reels: names, years, numbers with units.
- **Bring evidence onto the slide.** A real capture of the doc, the tweet, the pricing page beats a sentence about it. Capture slides go in the brand's dark browser window, never a full-bleed page of text.
- Laws from `SKILL.md` still apply: sourced claims, real before generated, plain statements, no AI tells.

## carousel.json

```json
{
  "size": "4:5",
  "theme": "dark",
  "slides": [
    { "kind": "cover", "kicker": "5 git commands", "lines": ["Seniors use these.", "*Juniors never do.*"], "sub": "Save this for your next bad merge.", "image": "media/office.jpg", "focus": [0.5, 0.35] },
    { "kind": "code", "n": "01", "title": "Undo the last commit, keep the work", "file": "terminal", "code": "git reset --soft HEAD~1", "hl": [1], "body": "Your changes stay staged." },
    { "kind": "capture", "n": "02", "title": "Find the commit that *broke it*", "url": "git-scm.com/docs/git-bisect", "image": "media/bisect.png", "focus": [0.5, 0.1], "credit": "git-scm.com" },
    { "kind": "point", "n": "03", "title": "Three things reflog saves you from", "bullets": ["A hard reset you regret", "A deleted branch"] },
    { "kind": "stat", "label": "git reflog keeps", "number": "90 days", "body": "of every place HEAD has been, by default." },
    { "kind": "quote", "text": "…", "by": "Linus Torvalds, 2005" },
    { "kind": "end", "lines": ["Which one", "*saved you* today?"], "sub": "Save this for later." }
  ]
}
```

- Paths are relative to the spec. `*word*` takes the accent (one or two per slide); `\n` breaks a line.
- `size`: `4:5` (1080×1350, the default and the API's tallest), `3:4` (1080×1440, app-only, warns), `1:1`.
- `theme`: `dark` (the kit's ground: tech dot grid, space star dots) or `light` (paper). One theme per carousel.
- `capture` fills the space left by the text and crops to `focus`. For a short, wide crop (one paragraph of a page), set `"fit": "width"` to show it whole at full width.
- `point` takes `body` (string or list of paragraphs), `bullets`, and an optional `image` + `credit`.
- `stat`: `number` is the hero (keep it to ~7 characters), `label` above, `body` under.
- `html`: `{ "kind": "html", "file": "slides/x.html" }` for a slide no template covers (a chart, a diagram). The page is shot at slide size as is; follow the kit's colours and fonts.
- `"footer": false` on any slide hides the handle + progress bar (they are on by default).
- `handle`, `accent`, `ink`, `paper`, `ground`, `logo` at the top override the brand kit for an experiment (note it in `reel-plan.md` as `Brand: experiment, …`).

## Render

```bash
node <skill-dir>/scripts/carousel.mjs --spec <output-dir>/build/carousel.json --name <name> \
  --out-dir <output-dir> --review-dir <output-dir>/build [--brand <slug>]
```

Every warning is a blocker: too many words, text shrunk under 36px, text that does not fit, a photo crowded under 300px, a missing glyph, a soft image. Fix the spec and re-run. Then **read `build/carousel-review.jpg`**: every slide in order at phone size. Check that slide 1 alone says what this is, that slide 2 works as an opener, and that nothing reads as a wall of text.

## instagram.txt (root)

```
CAPTION
[Line 1 ≤ 125 characters, visible before "more". Not the cover's words: add the reason to swipe.]

[1–2 lines of context.]

[One ask: "Save this for your next …" / "Send this to the friend who …"]

[3–5 hashtags]

ALT TEXT
1: …  2: …  (one line per slide that carries information; Instagram reads it to screen-reader users)

SOURCES
[the facts' sources, short; credits from `fetch-media.mjs credits` → compactLine]

POSTING
Upload <name>-01.jpg … in order. Optional: add a quiet track in the app (carousels can carry music).
```

## Folder

```
<output-dir>/
  <name>-01.jpg … <name>-NN.jpg   instagram.txt
  build/  input.txt research.md reel-plan.md sources.md carousel.json carousel-review.jpg media/
```

**Gate:** `carousel.mjs` printed `ok: true` with no warnings; `carousel-review.jpg` was read; `instagram.txt` has CAPTION, ALT TEXT and SOURCES; every number on a slide traces to `research.md`.

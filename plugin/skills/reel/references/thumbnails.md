# Covers and thumbnails

Two different jobs, two different images.

| | Instagram cover | Shorts thumbnail |
|---|---|---|
| Size | 1080×1920, judged in a 1080×1440 grid crop | **1080×1920**, judged at 120–180px wide (a shelf tile) |
| Where it comes from | **frame 0 of the reel** — the establishing card | a separate design, `thumbnail.mjs` |
| Its job | say what this reel is about | make someone curious enough to tap |
| Text | the topic, plainly | 2–5 huge words that open a question |
| Variants | one | two or three, so you can pick |

Thumbnails are **vertical by default** — these are Shorts. For a long-form landscape upload, set `"format": "landscape"` (1280×720, text left, subject right, judged at 168–360px).

---

## Instagram: the establishing card is the cover

The first 2–3 seconds of every reel are a title card: kicker, topic, promise, over the hero photo. That frame is:

- what a muted scroller sees first,
- what every auto-thumbnailer grabs (frame 0),
- the cover you upload in the app,
- the tile on the profile grid.

One design, four jobs. So deliver with `--cover-at 0`, and never design a separate Instagram cover for a new reel — if frame 0 isn't good enough to be the cover, fix frame 0. How to build the card is in `step-5-compose.md` → "The establishing card".

**Cover checklist**

- [ ] The topic is readable in the 180px-wide grid tile (`cover-grid.jpg`, and the bottom tile of `thumb-review.jpg` when a designed cover exists).
- [ ] Kicker, title and promise all sit inside the grid crop, y 240–1680.
- [ ] The hero subject is visible — not buried under the caption scrim.
- [ ] Nothing animates in on frame 0.

**Older reels without an establishing card:** add a `cover` block to `thumbnail.json` and `thumbnail.mjs` renders `cover-designed.jpg` in the same layout. Upload it as the custom cover in the app. Do not bake it into the video: it would flash for one frame against a different opening.

---

## Shorts thumbnails: honest curiosity

A thumbnail's job is to open a question the video answers. The line is simple: **if the video pays it off, it's a hook; if it doesn't, it's clickbait.** Clickbait loses anyway — YouTube ranks on what people do after the tap, and a Short people swipe away from in two seconds stops being shown.

### The patterns that work (and stay honest)

| Pattern | Example | Paid off by |
|---|---|---|
| **The knowing statement** | "It's not *blue* light" + a ring on the sunset | the video explains which light it is |
| **The flat correction** | "Hiding / isn't / *securing*" | the whole video |
| **The number** | "*28M* / secrets / leaked" | the sourced stat, said out loud |
| **The circled thing** | a ring or arrow on something real in the photo | the reel explains why it matters |
| **You're doing it** | "Your app / *already* / leaks this" | the reel shows how |

**Never:** a claim the video does not make, a number the research doesn't support, a shocked face, an arrow pointing at nothing, or text that repeats the title.

### Rules the script enforces

`thumbnail.mjs` warns when a variant breaks these. Treat every warning as a blocker.

- **5 words, maximum.** The title does the rest.
- **Words only — no symbols.** `≠`, `→`, `✓` read badly at feed size, and fonts can draw them wrong. Anton's `≠` glyph is drawn identically to `=`; a thumbnail once read "Hiding = securing" — the exact opposite of the video — and nothing flagged it, because the glyph *exists*. Spell it out.
- **Every glyph must exist in the font.** JetBrains Mono (kickers) has no `₹`.
- **Text fits at 150px or more** (120px on landscape). A Shorts shelf tile is ~180px wide, so 150px text shows at ~25px; smaller stops reading. Cut words, or scale one line up with `{ "text": "*28M*", "scale": 1.6 }` so the number dominates and the rest stays readable.
- **The subject lands where you asked.** The script zooms only as far as placing it needs; it warns if the subject couldn't reach `place` or the photo is upscaled past 1.5× (soft).
- **The bottom band stays clear.** On a Shorts shelf tile YouTube draws the video's title and view count over roughly the bottom quarter; the script warns if a ring dips into it. (Landscape: the bottom-right corner, where the duration goes.)
- **The subject sits below the text,** not behind it — the script warns if it lands above y = 0.55.

### Rules the script can't enforce

- **Read `thumb-review.jpg`.** It shows every variant side by side the way a Shorts shelf does — at 180px and 120px wide. If you have to squint at 120px, so will everyone else.
- **Give each variant a different angle,** not the same idea in three colours. Curiosity, clarity, stakes is a good default set — that's what the test is testing.
- **Write the paired title.** It names the topic plainly (people search for it); the thumbnail supplies the intrigue. `youtube.title` goes into `youtube.txt`.
- **Use a real photo from the reel as the hero.** Same honesty rule as the reel: no AI imagery of real things.

### Layout

**Short (default):** text in the top half — Anton, uppercase, auto-fitted to a 940×800 box starting at y 260 — and the subject centred below it at y ≈ 0.66. A top-down shade darkens behind the text and clears over the subject. Accent words (`*like this*`) get an amber box. An optional `ring` circles the subject wherever it actually landed.

**Landscape:** text left in a 700×560 box, subject right at x ≈ 0.74, left-to-right shade.

Tell the script where the subject is in the photo, and — only if the default isn't right — where it should land:

```json
"focus": [0.575, 0.625],   // subject position in the photo (fractions)
"place": [0.5, 0.63]       // optional; where it lands in the thumbnail (default 0.5, 0.66 on a Short)
```

The script zooms only as far as the placement needs. To find `focus`, look at the photo with a quarter grid:

```bash
ffmpeg -i media/photo.jpg -vf "scale=240:-1,drawgrid=w=iw/4:h=ih/4:t=1:c=yellow@0.8" /tmp/grid.jpg
```

---

## thumbnail.json

Written in Step 6, next to `caption.txt`. Everything is relative to the run directory.

```json
{
  "accent": "#ff9f1c",
  "youtube": {
    "format": "short",
    "title": "Why Is the Sky Blue? Explained in 60 Seconds",
    "variants": [
      { "id": "a", "angle": "curiosity — the sunset contradiction, paid off at 0:12",
        "hero": "media/sunset.jpg", "focus": [0.55, 0.6], "place": [0.5, 0.63], "ring": 0.25,
        "lines": ["Then why", "is sunset *red*?"] },
      { "id": "b", "angle": "clarity — the answer outright, for search",
        "hero": "media/blue-sky.jpg", "focus": [0.5, 0.45],
        "lines": ["Air", "scatters", "*blue*"] },
      { "id": "c", "angle": "stakes — sourced number, said at 0:35",
        "hero": "media/prism.jpg", "focus": [0.45, 0.55],
        "lines": [{ "text": "*5×*", "scale": 1.6 }, "more blue", "scattered"] }
    ]
  }
}
```

Optional per variant: `place`, `zoom` (minimum zoom, default 1), `dim` (hero brightness; 0.7 on a Short, 0.62 landscape), `ring` (radius as a fraction of the short side), `kicker` (small mono label).

```bash
node <skill-dir>/scripts/thumbnail.mjs --spec <output-dir>/thumbnail.json --out-dir <output-dir>
```

With `--name <name>`: writes `<name>-thumb.jpg` (`-thumb-b`, `-thumb-c` for extra variants) to `--out-dir`, and `thumb-review.jpg` + `thumb-notes.txt` (the title and per-variant angles) to `--review-dir` (`build/`). It never writes `youtube.txt`; you write that in full and copy the thumbnail lines in from `thumb-notes.txt`.

## Uploading

- **YouTube Shorts:** if Studio lets you set a custom thumbnail for the Short, upload the variant you'd bet on. If it only lets you pick a frame from the video, pick frame 0 — the establishing card is built to be that frame. Either way, keep the other variants: swap them in if the first one underperforms.
- **Long-form (landscape):** add every variant to YouTube Studio's **Test & Compare**. It serves them to different viewers and keeps the one with the most watch time.
- **Instagram:** "Edit cover" → "Add from camera roll" → `cover.jpg`. Check the grid tile after posting.

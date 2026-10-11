# Step 5: Compose with Hyperframes

## Create the composition brief

Write `<output-dir>/composition-brief.md` before touching HTML. It is the contract: `/reel` decides *what* and *why*; Hyperframes decides *how*.

```markdown
# Hyperframes Composition Brief: [Title]

## Objective
A [length]s vertical Instagram Reel ([format], [tone]) that teaches: [the one thing].

## Output
- Composition directory: `<output-dir>/composition/`
- Canvas: 1080×1920, 30 fps, duration = `voice/timing.json` → `duration` ([x]s)
- Render: `<output-dir>/composition/render.mp4` (packaging happens in /reel Step 6)

## Timing contract (from voice/timing.json — do not change)
| Scene | Start | End | Spoken line | Asset | Treatment |
|---|---|---|---|---|---|
| s1 | 0.00 | 2.31 | "In 1932, Australia went to war with birds." | assets/media/s1-emu.jpg | push-in 1.00→1.08, hook text at frame 0 |
| s2 | 2.31 | … | … | assets/media/s2-farm.mp4 | … |

## The establishing card (0–2.5s)

The first scene is a title card over the hero photo. It tells a muted scroller what this reel is about before they decide to leave, and it is frame 0, so it is also the cover (`thumbnails.md`).

- **Kicker** — mono, uppercase, accent background, `top: 560px`. A category, not a teaser.
- **Title** — the topic, 2–4 words over 2–3 lines, weight 700, ~130px, `top: 660px`. One accent word.
- **Promise** — ≤ 7 words, ~52px, `top: 1120px`.
- **Hero** — a real photo with its subject placed *below* the text (y ≈ 0.70–0.75), dimmed ~0.7, with a vertical shade behind the text. Place it with the same focus→place maths `thumbnail.mjs` uses, so it can be pushed down without guessing at `object-position`.
- **Everything visible at frame 0.** No entrance animation on anything in this scene; only a slow push on the photo.
- **Caption scrim off.** Captions don't run over the card, so turn the bottom scrim off for this scene — otherwise it buries the hero.
- **All of it inside the grid crop,** y 240–1680.

Hold it 2–3 seconds, for as long as the spoken hook runs. Then cut — a punch-in on the same subject is the strongest move, because it keeps the picture continuous while the reel changes gear.


## Ending (never stop on the last word)

A reel that ends when the narration ends feels like it was cut off. After the last story line comes the **end card + spoken subscribe callback**, then the video ends:

- **Land the closing clause on its own visual.** The last spoken idea gets its own shot or graphic, not the tail end of the previous one.
- **Make the closing idea literal.** If the line names a threshold, a number or a direction, draw it — a rule across the frame with both sides labelled beats the words alone.
- **End card:** a question the viewer can answer in the comments + a red Subscribe pill, shown ~0.15s after the last story word.
- **Spoken callback:** the narrator reads the card as one line ("Which … should I find next? Comment, and subscribe."). Record it on its own (`voice.mjs synth --script build/voice-cta/cta.txt --out-dir build/voice-cta`, same voice, same `--tempo` as the story), append it ~0.4s after the last word into `composition/assets/voice/voice.wav`, and keep its word times in `cta.json`. No captions for it — the card is the caption. Pop the Subscribe pill on the word "subscribe".
- **One SFX hit** on the end card. The music keeps playing and resolves under it (`deliver.mjs` fades the last 1.5s).
- **End there.** Hold the card ~1s after the callback's last word, then the video ends on it. No loop tail back to frame 0.

## Visual identity
- Palette: [hex values with roles: ground, text, accent, highlight]
- Display font: [family] · Caption font: [family] · Label font: [family] (ship local font files; see hyperframes-core font rules)
- Finish: [grain amount, grade, vignette, paper texture] — use Hyperframes media treatments / registry blocks, not hand-rolled CSS noise
- Hand-drawn accents: [highlighter stroke on key numbers, circled word, arrow] in [accent]

## Captions
- Source: `assets/voice/words.json` (script spelling, voice timing). One caption group visible at a time.
- Grouping: [1–2 | 2–3 | 3–4] words; break at scene boundaries, sentence ends, and pauses ≥ 150ms.
- Style: [from tones.md] — active word [color/box/scale]; numbers and names get the accent.
- Position: caption band y ≈ 1150–1450 (inside x 60–940). Never over a face or the key detail; move up for that scene if needed.
- Follow the caption authoring guide in the `media-use` skill (`audio/references/captions/`) for grouping, fit-to-width, and motion.

## On-screen labels
- [scene] "[label]" — [position], [entrance], holds ≥ 0.8s settled
- …

## Safe zones
All text inside x 60–940, y 250–1470. Imagery may bleed full-frame.

## Motion direction
- Every shot moves: slow push-in / pan on stills (Ken Burns, 3–8% scale over the shot), subtle drift on video.
- Cuts land on the scene boundaries above (hard cut by default; [tone] allows [whip / dissolve / match cut]).
- Something changes every 1.5–3s inside long scenes (second beat: detail crop, label, highlight, counter).
- Data: [chart spec from data/<name>.json — e.g. line draws on over 1.5s, end value counts up, source line bottom-left].
- Maps: [maps/<name>.jpg + .json — pins drop at the listed pixel x/y in order, route draws between them; © Mapbox © OpenStreetMap small].

## Audio (in the composition)
- Voice: `assets/voice/voice.wav` from 0s, volume 1.0, its own track.
- SFX: [moments + intent, from audio.md]; exact files/timing chosen by Hyperframes after the motion exists; volume 0.35–0.7 under the voice.
- **No music in the composition.** /reel mixes and ducks music in Step 6 (so a no-music version exists).

## Must / must not
- Must show the chosen real assets; must keep every spoken fact's visual honest (no AI stand-ins for real events).
- Must not: glowing AI imagery, gradient blobs, particle fields, waveform/equalizer graphics, emoji walls, text outside the safe zone, text that exits before it can be read.
- `npx hyperframes check` must pass with zero errors.
```

## Set up the project

```bash
cd <output-dir>
# HYPERFRAMES_SKIP_SKILLS=1 stops init from silently updating the user's global skills mid-run.
HYPERFRAMES_SKIP_SKILLS=1 npx -y hyperframes init composition --non-interactive --example=blank --resolution portrait --skill=reel
mkdir -p composition/assets/voice composition/assets/media composition/assets/sfx
cp voice/voice.wav voice/words.json voice/timing.json composition/assets/voice/
cp media/<chosen files> composition/assets/media/          # only the files you use
cp maps/*.jpg maps/*.json data/*.json composition/assets/media/ 2>/dev/null || true
cp <skill-dir>/assets/sfx/<family>/<file>.ogg composition/assets/sfx/   # after choosing SFX (audio.md)
```

Confirm the root is `data-width="1080" data-height="1920"`. All asset paths in HTML are **relative to `composition/`** (`assets/media/s1-emu.jpg`). Never absolute paths.

## Build

Load `hyperframes-core`, `hyperframes-animation`, `hyperframes-creative`, `hyperframes-keyframes`, `hyperframes-cli`, and `hyperframes-audio`, then build the composition from the brief:

- Structure: one root composition; scenes as timed clips (or sub-compositions for complex scenes) whose `data-start`/`data-duration` come **exactly** from `timing.json`.
- Search the registry before hand-building a look: `npx hyperframes catalog --query "<film grain | highlighter stroke | map pin drop | line chart draw on | paper texture | typewriter date stamp>" --json`. Install what fits with `npx hyperframes add <name> --no-clipboard` (without the flag it overwrites the user's clipboard), then paste the snippet into `index.html`.
- Stills: `object-fit: cover` for full-bleed; framed cards for landscape archival photos; Ken Burns via seek-safe keyframes (`hyperframes-keyframes`).
- Videos: muted `<video>` clips trimmed to the scene window; the voice is the only dialogue track.
- Captions: group words first with `node <skill-dir>/scripts/captions.mjs --words voice/words.json --out voice/captions.json [--skip-scenes s1] [--max 3]` (never crosses scenes, breaks at punctuation, avoids chunks ending on "the"/"it's"), then render the groups per the caption guide; keep them the top layer. Skip captions during the hook scene when the hook text is already on screen.
- Ken Burns / pan images intentionally exceed their scene box: mark each such `<img>` with `data-layout-allow-overflow` (narrowest scope) so `check` doesn't flag it.
- Set each `<audio>` `data-duration` to the file's real length (SFX are 0.05–1s), or `check` warns `clip_media_fit`.
- Big display numerals: give them `line-height: 1` and keep companion text in the same element; glyph boxes of 150px text overflow their line box and trip `content_overlap`.
- Frame 0: the hook frame must already be composed at t=0 (image + hook text visible). Entrances start at 0.0 only for secondary elements.
- Fonts: ship local font files with `@font-face` (lint requires it). Download Google Fonts `.woff2` files into `composition/assets/fonts/` if needed.

Do not copy stale snippets from anywhere; follow the current Hyperframes skills.

## Pattern: scene clips (the default)

One `<section class="scene clip">` per beat, cutting hard on the beat boundaries from `voice/timing.json`. Full-bleed photos (`object-fit: cover`) with `object-position` tuned so the subject, not the middle of the file, is what fills the frame; a Ken Burns scale tween on every still; solid-background scenes for graphics (bars, cards, stamps, pull-quotes) so the reel breathes between photographs.

This is the default for every format. It reads as *edited* rather than generated, and it is far easier to fix one beat at a time.

Split a scene when one spoken clause deserves its own image — a 1.5s punch-in on a new subject lands harder than letting the clause ride the previous shot. Scene windows come from word timings, so a mid-scene split is just a second `<section>` starting at that word's `start`.

## Pattern: canvas collage (no cuts)

An alternative "evidence board" look for `news-flash` and commentary: instead of scenes that cut, build **one big world** of receipts and move a camera across it. Nothing cuts; the picture is always moving.

Tried against scene clips on the same script and **rejected** — it reads busy and machine-made. Use it only if the user asks for it by name.

```bash
# 1. place elements in world coordinates in your composition, then describe the camera target per scene
#    layout.json: { "world": {"width":7000,"height":22000},
#                   "scenes": [ { "id":"s2", "target": {"x":1000,"y":4800,"w":3600,"h":2520} }, … ] }
node <skill-dir>/scripts/camera.mjs plan --layout layout.json --timing voice/timing.json --out camera.json
```

It returns, per scene, the world transform that frames that target (`start`) plus a gentle drift (`end`), and it **warns** when a target sits so close to the world edge that the camera would see past the canvas, or when a move is faster than 2.5 frame-widths/second.

Composition shape:

```html
<div id="root" data-composition-id="main" data-duration="…" data-width="1080" data-height="1920">
  <div id="world" style="position:absolute; width:7000px; height:22000px; transform-origin:0 0">…cards, type, highlights…</div>
  <div id="captions"><!-- screen space, not on the board --></div>
</div>
```

Animate `#world` with `x`/`y`/`scale` from `camera.json`: move into each beat during the **tail of the previous beat** (≈0.5s, `power2.inOut`), then drift `start → end` for the rest. That is what removes the cuts.

**Frame every beat portrait.** A landscape screenshot centred in a 9:16 frame leaves dead bands top and bottom — the single most common way a canvas reel looks unfinished. Build each beat's target rect at 9:16 (`h = w / 0.5625`) around a *cluster* (card + label, or type + the next card peeking in). `camera.mjs` reports `coverage` per beat and warns below 34%. Capture product pages with `capture.mjs page --phone`: a 1290×2796 screenshot fills the frame with no crop.

**A zoom needs a subject smaller than the page.** Text lines run the full width of a screenshot, so framing one fills the frame with the whole page and reads as no zoom at all. Crop the subject into a strip card and pair it with a type block (the number, the date, the implication): the camera frames that cluster, the evidence is legible, and the frame is full.

**A text block must be narrower than the beat that frames it**, or the camera crops the words (a ~2400px block inside a 2150px target loses its first letters). Leave ≥ 10% margin.

**Transitions:** `"transition": "move"` (default, continuous), `"cut"` (instant — use it where the script turns, 2–4 times in 40s), `"whip"` (0.36s hard-eased move for a jump to new evidence). Cuts are exempt from the camera-speed check because they have no travel.

**Captions follow the picture.** `camera.mjs` reports a `caption` band per beat: below the content when there is ≥380px free, above when there isn't, and low over the image on full-frame beats (where a pill background carries legibility, and the caption layer is marked `data-layout-allow-overlap` because that overlay is deliberate).

Hard-won rules:
- **The board is always live.** A zoomed-out beat reveals neighbouring elements, so fade each type block in ~0.45s before its own beat, or it shows up early and collides with the captions.
- **Type beats need no caption pills** — the big type is the caption. Running both is a layout error and reads as clutter.
- **Accent color for text ≠ accent color for highlighter.** Bright orange/lime fills fail WCAG as text; keep a darker `--accent-text` for type and the bright tone for highlight fills (`mix-blend-mode: multiply` over screenshots).
- **Source label above each card**, not below: below puts it in the caption band.
- Big display type: `line-height` ≥ 1.2 and one block per line, or glyph boxes overlap and `check` fails.
- Keep every element inside the world with a margin of at least half a viewport at the zoom you use.

## Iterate

```bash
cd <output-dir>/composition
npx hyperframes lint          # fast, after the first pass and structural edits
npx hyperframes check         # the gate: lint + runtime + layout + contrast
npx hyperframes snapshot --at <scene midpoints, comma-separated>
```

Keep any helper templates or build scripts **outside** `composition/`: a second HTML file with `data-composition-id` there is a `multiple_root_compositions` error.

Look at the snapshots (Read the images). Check against the brief: hook legible at frame 0, text inside the safe zone, captions not covering faces or key details, every scene showing its real asset, no dead static moments. Fix and re-run `check` until it is clean.

## Self-review checklist

- [ ] `composition-brief.md` exists and scene windows match `voice/timing.json`.
- [ ] Establishing card at t=0: kicker, topic and promise fully visible, hero subject readable, nothing animating in, caption scrim off.
- [ ] By 2.5s a muted viewer knows what the reel is about.
- [ ] Every scene shows its planned real asset (or its designed type moment).
- [ ] Captions synced to `words.json`, one group at a time, inside the caption band.
- [ ] All text within x 60–940, y 250–1470.
- [ ] Every still moves; nothing static > 3s.
- [ ] The reel does not stop on the last word: end card + spoken subscribe callback, a closing SFX hit, and the final frame is the subscribe card (no loop back to frame 0).
- [ ] SFX support motion without competing with the voice; no music in the composition.
- [ ] Map scenes show © Mapbox © OpenStreetMap; data scenes show their source line.
- [ ] `npx hyperframes check` passes with zero errors.

## Gate

`npx hyperframes check` passes inside `composition/`, and the snapshots were reviewed against the brief.

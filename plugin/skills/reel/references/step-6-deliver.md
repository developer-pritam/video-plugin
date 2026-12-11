# Step 6: Render and deliver

## Preview (collaborative runs)

```bash
cd <output-dir>/composition
npx hyperframes preview --background
```

Give the user the preview URL and ask: render now, or what should change? Music is not in the preview (it is mixed in below); say so. In a non-interactive or "just make it" run, skip straight to render.

## Render

Render only after `npx hyperframes check` passed on the **current** file. Never chain render after check unconditionally; gate it:

```bash
cd <output-dir>/composition
npx hyperframes check && npx hyperframes render --quality delivery --output render.mp4     # use --quality draft while iterating
ffprobe -v error -show_entries stream=width,height,r_frame_rate:format=duration -of compact render.mp4
```

Expect 1080×1920, 30 fps, duration = `timing.json` duration.

## Frame 0

Frame 0 is what auto-thumbnailers grab and what a viewer sees first, so check it before packaging (no `cover.jpg` is delivered unless the user asks; then pass `--extras --cover-at <t>`):

```bash
ffmpeg -v error -y -i composition/render.mp4 -frames:v 1 /tmp/cover-check.jpg   # Read it
```

Kicker, topic and promise readable; hero subject visible; everything inside the 3:4 grid crop (y 240–1680). If frame 0 is not good enough to be the cover, fix the establishing card and re-render — do not pick a later frame to paper over it.

*Older reels without an establishing card:* pick the strongest settled frame with `--cover-at <t>` as before, and render a designed cover with `thumbnail.mjs` (see below) to upload in the app.

## Choose music

In priority order:
1. User's library: a track in `~/.config/reel/music/` that fits the tone.
2. HeyGen catalog via the `media-use` skill (if installed and signed in): `node <media-use-dir>/scripts/resolve.mjs --type bgm --intent "<mood from tones.md>" --project <output-dir>/composition`.
3. None: deliver without `--music` and tell the user (a no-music version is only made when asked: `--extras`).

Optional beat sync for `punchy` reels: analyze the track (`uv run --project <skill-dir>/scripts python <skill-dir>/scripts/analyze_music_cues.py <track> --output-json … --output-md …`) and use `--music-start` to align a strong cue with the twist. Keep it subtle; the voice leads.

## Package

```bash
node <skill-dir>/scripts/deliver.mjs --render <output-dir>/build/composition/render.mp4 \
  --name <name> --out-dir <output-dir> --work-dir <output-dir>/build [--music <track>] [--music-volume 0.22] [--music-start 0] [--duck 10]
```

Music volume by tone: `punchy` 0.26 · `curious` 0.22 · `storyteller` 0.2 · `documentary` 0.16 · `calm` 0.16 · `deadpan` 0.12. The script ducks music under the voice automatically (sidechain), fades in/out, and normalizes both files to about −14 LUFS.

It writes only `<name>.mp4` to the folder root; the cover and no-music intermediates are deleted. With `--extras` (only when the user asks) it keeps `cover.jpg`, `cover-grid.jpg` and `reel-no-music.mp4` in `build/`.

## caption.txt (only when asked)

Not delivered by default. When the user asks for an Instagram caption, follow `instagram.md` → caption.txt and put it in `build/`. Get the credit line:

```bash
node <skill-dir>/scripts/fetch-media.mjs credits --dir <output-dir>/media
```

Use its `compactLine` in `caption.txt` (caption-sized: required attributions grouped by source) and its `aiDisclosure` if present; the full `creditLine`/`table` go in `sources.md`. Add an `Alt text:` line at the end.

## Write build/sources.md

```markdown
# Sources: [Title]

## Facts
1. [Fact as spoken] — [URL] ([publisher], [date])
…

## Media
[the `table` from `fetch-media.mjs credits`]

## Tools
Voice: [ElevenLabs voice / Kokoro voice / user recording] · Built with Hyperframes
```

## Thumbnails

Write `thumbnail.json` (format and rules in `thumbnails.md`): the paired YouTube title and 2–3 **vertical Shorts** variants — curiosity, clarity, stakes — each paid off by a named moment in the reel. Then:

```bash
node <skill-dir>/scripts/thumbnail.mjs --spec <output-dir>/build/thumbnail.json --name <name> --out-dir <output-dir> --review-dir <output-dir>/build
```

Every warning is a blocker: too many words, a symbol instead of a word, a missing glyph, text too small for a shelf tile, a subject behind the text or under YouTube's title band, a subject that couldn't be placed. Fix the spec and re-run until it is clean.

Then **read `thumb-review.jpg`** — every variant side by side at Shorts-shelf size (180px and 120px wide). The script checks what it can measure; only looking tells you whether it reads, and whether it says what you meant. (A font once drew `≠` as `=` and a thumbnail said the opposite of the video. The script now blocks symbols, but the habit of looking is the real fix.)

## Tell the user

- The folder: `<name>.mp4`, `<name>-thumb.jpg`, `youtube.txt` at the root; everything else is in `build/`.
- One sentence on the creative angle and what real material it uses.
- The thumbnail angles, and which one you would bet on and why.
- Which fallbacks were used (e.g. "Kokoro voice because no ElevenLabs key; no music, so add a trending track in-app").
- The posting checklist from `instagram.md`.
- Offer: re-cut a scene, change tone, swap the voice, or make a 15s cut-down.

## Gate

The folder root holds exactly `<name>.mp4` (1080×1920), `<name>-thumb*.jpg`, `youtube.txt` and `build/`; `youtube.txt` has every section (TITLE, DESCRIPTION with sources + credits, TAGS, PINNED COMMENT, OTHER UPLOAD SETTINGS), not just a title; the reel ends on the subscribe card after the spoken callback; `build/sources.md` exists; `thumbnail.mjs` ran with no warnings and `build/thumb-review.jpg` was read.

## Final output structure

```
reel-output/<slug>-<timestamp>/
  <name>.mp4  <name>-thumb.jpg  youtube.txt
  build/
    research.md  reel-plan.md  script.txt  sources.md  composition-brief.md  input.txt
    thumbnail.json  thumb-review.jpg  deliver-result.json
    voice/  voice-cta/  media/  data/  maps/  music/  composition/
```

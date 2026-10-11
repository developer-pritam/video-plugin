# Step 4: Visuals

Every scene gets a specific, real visual. Real photos, footage, data, and maps are what separate a made-by-a-person reel from an AI slideshow. AI generation is the last resort.

## Priority ladder (per scene)

1. **The actual subject:** a real photo or footage of the person, object, place, or event (archives, NASA, museums, Wikimedia).
2. **Real evidence:** a chart from a real dataset, a map of the real place, a screenshot of the real headline/paper/post.
3. **Relevant stock footage:** the phenomenon or action itself (Pexels, Pixabay), not a vague mood.
4. **Designed typography:** a big number, a date stamp, a quote card. It is a deliberate design moment, not filler.
5. **The user's own clip:** `--face` hook or supplied footage.
6. **AI illustration / b-roll:** only when 1–5 have nothing honest to show. Max 2 per reel. Never photoreal people or depictions of real events.

## Fetch → look → choose

For each scene in `reel-plan.md`:

```bash
# 1. Search (downloads small previews only)
node <skill-dir>/scripts/fetch-media.mjs search --q "<specific query>" --type image|video|any \
  --scene s3 --dir <output-dir>/media [--source auto|wikimedia,smithsonian,met,nasa,pexels,pixabay,loc] [--count 6] [--orientation portrait|any]

# 2. LOOK at the preview .jpg files it lists (Read them). Reject anything off-topic, generic, watermarked,
#    low-res for its use, or visually weak. Search again with a better query if nothing fits.

# 3. Download the chosen one at full resolution (records license + attribution in media/credits.json)
node <skill-dir>/scripts/fetch-media.mjs get --id <candidate-id> --dir <output-dir>/media --as s3-<name>
#    Long videos: clip only what you need, straight from the source:
node <skill-dir>/scripts/fetch-media.mjs get --id <id> --dir <output-dir>/media --as s3-launch --start 12 --duration 6
```

**Zoom to a subject, not a region.** If a beat zooms into an image, decide *what* the viewer should read or see, and crop the source to that subject (`ffmpeg -vf "crop=w:h:x:y"`), then place the crop as its own card. A "zoom" onto a full-width line of body text is not a zoom — the frame just shows the whole page again. Crops also cut out what you don't want on screen: ads, cookie banners, unrelated sidebars.

**Check the capture actually worked.** Open every screenshot before using it. Real failures seen in practice: a 404 page returned for a statistics URL, a cookie banner covering the quote, and an ad block sitting between the headline and the standfirst. A screenshot of an error page presented as evidence is worse than no screenshot.

Looking at the previews is not optional. Search ranking is keyword-based; museum and archive results are often near-misses ("flight" → "The Flight into Egypt"). Pick what a thoughtful editor would pick.

### Query craft

- Name the thing: `"Titanic 1912 Southampton departure"`, not `"old ship"`.
- For archives, add the era or a period word: `"1932 emu"`, `"Wright Flyer 1903 photograph"`, `"Great Depression breadline"`.
- For stock video, describe the shot: `"slow motion water droplet macro"`, `"aerial wheat field sunset"`, `"hands typing laptop close up"`.
- Try 2–3 phrasings before settling. Try `--source wikimedia` alone for historical subjects.
- `--orientation any` when a landscape archival photo is the only honest option. Plan it as a pan across or a framed card, not a blurry crop.

### Fit notes from `search`

- `full-bleed portrait`: fills 1080×1920 cleanly.
- `landscape, crop OK`: enough height to crop to 9:16.
- `landscape: pan across or frame as a card`: use a slow horizontal pan (Ken Burns) or place it as a framed photo on a textured background with a caption label. Do not blow it up.
- `low-res`: only small, framed use (a polaroid-style card), or reject.

## Data scenes

```bash
node <skill-dir>/scripts/fetch-data.mjs owid --chart <slug> --entities IND,CHN,USA --from 1950 --to 2023 \
  --out <output-dir>/data/<name>.json --credits <output-dir>/media/credits.json
node <skill-dir>/scripts/fetch-data.mjs worldbank --indicator SP.POP.TOTL --entities IND,CHN --from 2000 \
  --out <output-dir>/data/<name>.json --credits <output-dir>/media/credits.json
```

Find OWID slugs by searching `site:ourworldindata.org/grapher <topic>` (the slug is the URL's last segment). The JSON includes `stats` (first, last, change, changePct) so the script can quote exact numbers. Charts are drawn in the composition (a line drawing on, bars growing, a counter) in the reel's palette, with the source line visible small on screen ("Source: Our World in Data").

## Map scenes

```bash
node <skill-dir>/scripts/map.mjs --points "Perth, Western Australia|Campion, Western Australia" \
  --out <output-dir>/maps/s3-wa.jpg --credits <output-dir>/media/credits.json [--style satellite-streets-v12|dark-v11|light-v11|outdoors-v12]
```

Check each point's `label` in the output: it is what the geocoder actually matched, and a small town Mapbox doesn't know resolves to its region's centre (the script falls back to OpenStreetMap and says so). Pass `"Label:lon,lat"` when in doubt. The image is 1280×2276 (slightly larger than the frame, room for a slow push-in). The JSON gives each point's pixel `x`/`y` in that image, so the composition can drop animated pins, labels, and route lines exactly on the places. Put `© Mapbox © OpenStreetMap` small on screen in map scenes. No `MAPBOX_TOKEN` → the script says so; use an archival map from Wikimedia (`"<place> map 1930"`) or a designed SVG map instead.

## Product UI (SaaS / AI / tech reels)

```bash
# phone-shaped screenshot: 430x932 @3x — fills a 9:16 frame with no crop
node <skill-dir>/scripts/capture.mjs page --url https://<product>.com --phone \
  --out <output-dir>/media/s2-app.png --scene s2 --label "<Product>" --credits <output-dir>/media/credits.json

# desktop shot (1280x900 @2x) for a framed browser card
node <skill-dir>/scripts/capture.mjs page --url https://<product>.com/pricing \
  --out <output-dir>/media/s4-pricing.png --credits <output-dir>/media/credits.json

# one tall image the composition pans down (no screen recording needed, stays seek-safe)
node <skill-dir>/scripts/capture.mjs page --url https://<product>.com --height 3600 \
  --out <output-dir>/media/s3-page.png --credits <output-dir>/media/credits.json

# official brand mark (svgl)
node <skill-dir>/scripts/capture.mjs logo --brand "<Product>" --out <output-dir>/media/logo.svg --credits <output-dir>/media/credits.json
```

It drives the headless Chrome that Hyperframes already installs — no extra browser. `--dark` forces dark mode, `--wait` raises the render budget for slow pages (default 6s). Always **look at the result**: cookie banners, empty hero states, and A/B variants are common. If a banner blocks the shot, capture a deeper page (`/pricing`, `/changelog`, docs) instead.

Rules: name the product on screen, crop tight to the part you're talking about, keep the UI current (an old screenshot reads as automated), and never imply endorsement. Logos are nominative use only — identify the product, don't decorate with it.

## Screenshots of real sources

For "receipts" (a real headline, paper abstract, tweet), capture the page with a headless browser (for example `npx -y playwright install chromium` once, then `npx -y playwright screenshot --viewport-size=1080,1600 <url> shot.png`), crop to the relevant part with ffmpeg, and register it:

```bash
node <skill-dir>/scripts/fetch-media.mjs add --file shot.png --dir <output-dir>/media --as s5-headline \
  --source "The Guardian" --url "<page url>" --license "Screenshot for commentary; © The Guardian" --attribution "The Guardian, 12 Mar 2024"
```

Show the outlet name and date on screen. Crop tight; never present a screenshot as your own content.

## The user's own media

```bash
node <skill-dir>/scripts/fetch-media.mjs add --file <path> --dir <output-dir>/media --as s1-face --license "Own work" --author "<name>"
```

## AI (last resort)

```bash
node <skill-dir>/scripts/genai.mjs image --prompt "<illustrated scene>" --style digital_illustration/hand_drawn \
  --out <output-dir>/media/s6-ai.png --scene s6 --credits <output-dir>/media/credits.json
node <skill-dir>/scripts/genai.mjs video --image <output-dir>/media/s6-ai.png --prompt "<gentle camera move>" \
  --out <output-dir>/media/s6-ai.mp4 --scene s6 --credits <output-dir>/media/credits.json
```

- Style must read as illustration (hand-drawn, engraving, paper-cut, vector). The script refuses photoreal styles and named real people by default.
- Match the reel's palette and grain in the prompt so it sits with the real material.
- It is labeled `aiGenerated: true` in credits, and the caption gets an AI disclosure line.

## Record the picks

In `reel-plan.md`, under each scene, add `Asset: media/<file>` (or `type-only`), plus the fit/treatment ("pan L→R across landscape photo", "framed polaroid card, 6° tilt").

## Gate

- Every scene has a chosen asset or is intentionally typographic.
- `media/credits.json` has an entry with license and attribution for every file used (data and maps included).
- No `restricted` licenses (NC/ND/fair use), at most 2 AI shots, none photoreal people/events.

# Step 4: Visuals

Every scene gets a specific, deliberate visual.

Split by what the scene depicts. **Did it happen?** Then show the real thing — photos, footage, data, maps. A real event rendered by a model is a fake, and it reads as one. **Did it never happen?** A what-if, a scene from a film, a camera angle no camera could hold, an abstract idea — then nothing real exists to find, and generated imagery or a 3D build is the honest way to show it. Those scenes carry no cap.

## Priority ladder (per scene)

1. **The actual subject:** a real photo or footage of the person, object, place, or event (archives, NASA, museums, Wikimedia).
2. **Real evidence:** a chart from a real dataset, a map of the real place, a screenshot of the real headline/paper/post.
   **Simulation from real data:** when no camera could have filmed it (a landing seen from outside, a rover driving its real route), render it with `sim.mjs` on real terrain along the real path. See "Simulation scenes" below. Prefer it over an artist's concept and over AI. For planets and spacecraft paths, `orbit.mjs` draws real JPL ephemerides (see "Orbit sims").
3. **Relevant stock footage:** the phenomenon or action itself (Pexels, Pixabay), not a vague mood.
4. **Designed typography:** a big number, a date stamp, a quote card. It is a deliberate design moment, not filler.
5. **The user's own clip:** `--face` hook or supplied footage.
6. **AI image / clip:** for scenes that never happened, and when 1–5 have nothing honest to show. No cap on never-happened scenes. Never a real person or a real event.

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

## Simulation scenes (landings, rover drives)

`sim.mjs` renders a 3D shot as an MP4 clip, using real orbital terrain, NASA's own rover model, and the rover's real traverse. Drop the clip into the composition like any footage. Use it for moments nobody filmed: the parachute and heat-shield drop, the sky crane lowering the rover, the rover driving, or the whole mission route drawing itself across the crater.

```bash
node <skill-dir>/scripts/sim.mjs stills --shot <output-dir>/sim/s4.json --out <output-dir>/sim/s4.mp4 --at 1,5,9   # check framing first (seconds)
node <skill-dir>/scripts/sim.mjs render --shot <output-dir>/sim/s4.json --out <output-dir>/sim/s4.mp4 [--draft]
node <skill-dir>/scripts/sim.mjs sites                                                                          # built-in sites
```

```json
{ "site": "jezero", "preset": "skycrane", "duration": 12, "options": { "speed": 1.6 }, "camera": { "mode": "side" } }
```

| preset | what it shows (real numbers baked in) | camera modes | key options |
|---|---|---|---|
| `chute` | capsule under the disk-gap-band parachute ("Dare Mighty Things" gore pattern), heat shield dropping away | `downlook` (the rover's own down-look view), `side`, `over` (crater fills the frame), `up`, `wide` | `alt` (m), `heatshieldAt` (s), `vz`, `vx`, `heading` |
| `skycrane` | Mars 2020 numbers: stage at 20 m spools the rover down on 7.6 m cords at 0.75 m/s, dust, touchdown, cut 0.5 s later (cords stay on the stage and trail), flyaway, crash with a dust burst | `side`, `orbit`, `hover`, `below`, `track` (`at`, `aim` 0 rover…1 stage) | `speed` (<1 = slow motion), `from` (real seconds to start at), `startAlt`/`approachV` (a gentler approach for slow-mo), `roverYaw`, `flyDir`, `crash` |
| `xray` | no terrain: a dark blueprint stage with a glowing grid, ghosted (fresnel) models and yellow-highlighted parts, for "how it works" close-ups | `keys` | `props: [{ id, kind: rover/viking/model/descentStage/polarLander/bucket/cutter/water/ring/flash/box, style: solid/ghost, keys, hiParts, hiBelow, fitHeight, throttle/hi/deploy/sensor/blade/opacity/size curves }]`, `cords`, `anchors`, `clock`; `models: { name: path }` next to the shot |
| `drive` | rover on the terrain following its real traverse; wheel ruts close up, a glowing path from above | `chase`, `orbit`, `top`, `pullback` (`heights: [from, to]` m, `tilt`) | `sols: [from, to]`; shot-level `trail: { future: true }` |
| `heli` | a rotorcraft (Ingenuity glTF) on a keyframed path: spin-up, hover, the Flight 6 `wobble`, a `crash` that snaps the blades and throws a piece, `broken` aftermath; optional parked `rover`; rotor dust | `orbit`, `chase`, `fixed` (`at: [x, h, z]`), `keys` | `path: [{ t, x, z, alt, yaw, pitch, roll }]`, `rotor: [{ t, k }]`, `wobble`, `crash: { t, dir }`, `broken`, `ripples: [amp, wavelength, azimuth]`; shot-level `origin: [lon, lat]` moves the world (and terrain) anywhere on the site |
| `flyover` | free camera over the terrain | `keys: [{ t, pos, target, fov }]` (metres: x east, y up, z south, 0 = landing site) | |

- **Sites:** `jezero` (Perseverance + Ingenuity) is built in. It uses the USGS/JPL CTX DEM (20 m) and orthomosaic (5 m), NASA's Perseverance glTF, and the MMGIS traverse (sol 14 onward, ~46 km). Any other place works as a site object in shot.json: `{ "body": "mars"|"moon", "tint": "mars"|"moon", "landing": [lon, lat], "dem": "<GeoTIFF url/path>", "ortho": "<GeoTIFF>", "model": "<.glb>", "traverse": "<GeoJSON LineStrings with properties.sol>" }`. Examples: Gale crater + Curiosity (`MSL_traverse.json` from the same MMGIS server), or an Apollo site with an LRO NAC DTM.
- **The first run per site downloads ~450 MB** (cached in `~/.cache/reel-sim`). Every new framing cuts terrain patches with `uv run sim/terrain.py`, about 5–20 s each, also cached. Rendering runs on the GPU: a 10 s clip takes about 10–30 s.
- **Telemetry sidecar** `<clip>.telemetry.json`: per frame `altitude_m` / `speed_kmh` / `phase` (landings), `sol` / `odometry_km` (drives), plus the screen `x,y` of any `pins: [{ name, lonlat }]` and of the preset's `anchors` (skycrane: ds, pod, radar, cords, rover, wheel, crash; xray: whatever the shot names), so leader-line callouts can follow a moving part. skycrane also writes `clock` (seconds since the stage started lowering) for an on-screen event timer. Overlay chips can show the real changing number or pin a label to a crater, frame-accurate. `events` gives the times of heat-shield separation, touchdown and bridle cut, for placing SFX.
- **Honesty:** the terrain, rover model and path are real; the parachute, aeroshell and descent stage are simplified shapes at real sizes, and helicopter motion/crashes are recreations. **Nothing about simulation goes on screen** (no badge, no credit line on sim shots; the user's call, 2026-10-12). Disclose it in the description instead: an "About the 3D scenes" paragraph that lists every simulated range with timestamps, and add the sidecar's `credits` to `media/credits.json`. Never present a sim as real footage in the script or title. Where real footage exists (Perseverance's EDL cameras, Ingenuity), cut to it and use the sim for what the cameras couldn't see.
- **Look before rendering:** run `stills` at 2–3 times. Common fixes: a model floating or sinking (it stands on its legs' lowest point), the camera faces into the sun (set `sun.azimuth`, or pick a camera `azimuth` on the sun's side), or the subject is too small (move the camera in, or shorten `duration` so the motion is brisk).

## Orbit sims (planets and spacecraft from JPL ephemerides)

`orbit.mjs` draws real positions from JPL Horizons (daily state vectors, cached in `~/.cache/reel-sim/horizons`) as one continuous generative sim: a line between two bodies every N days (the "Rose of Venus" pattern), the path a spacecraft really flew, and closest approaches found in the data. It renders a whole 9:16 video on its own: title, rule line, a date or year counter, a sub-counter, and an optional crossfade back to frame 0 so the clip loops. It can also render a clip to cut into a reel.

```bash
node <skill-dir>/scripts/orbit.mjs data   --shot shot.json --out sim/x.mp4             # event dates/distances, no render
node <skill-dir>/scripts/orbit.mjs stills --shot shot.json --out sim/x.mp4 --at 0,20,64
node <skill-dir>/scripts/orbit.mjs render --shot shot.json --out sim/x.mp4             # 72 s @ 60 fps ≈ 2 min
```

- **Frames:** `heliocentric` (AU, top-down; `camera: { mode: "top", fit: <AU at radiusPx>, rotateTo: "earth" }`) or `sun-earth` (Earth fixed, +x away from the Sun, units 1000 km; `camera: { mode: "persp", up, keys: [{ t, pos, target, fov }] }`). The full field list is in the `orbit.mjs` header.
- **Patterns that close:** run for a near-whole number of both orbits. Points/petals = the number of times the inner planet laps the outer: Earth–Venus 8 yr (5), Earth–Mars 15 yr (7, lopsided because of Mars's eccentric orbit), Earth–Jupiter 12 yr (11). Check the end state with `stills` before rendering.
- **Spacecraft:** Horizons ids (`-170` JWST, `-31`/`-32` Voyager 1/2, …) start a few minutes after launch, and the `stop` date should stay inside the as-flown (definitive) part of the trajectory, not the prediction. A curl error from Horizons prints the trajectory table.
- **3D framing:** fit the plane of the path (SVD of the points) and look at it nearly face-on, blended toward the anchor body so both fit. A camera `up` of `[0,0,-1]` flips the view when the anchor would otherwise sit above the pattern.
- **Text:** event labels take `\n` (year over distance). They are kept inside the frame and clear of the right-hand app buttons below `rightRailFromY`.

## Custom 3D scenes (no terrain)

`scene.mjs` renders a seek-safe three.js scene module from `scripts/sim/scenes/` to a 1080×1920 MP4 you cut in like footage. `node <skill-dir>/scripts/scene.mjs list` shows them; `stills --at 0,2,4` before `render`.

| scene | what it shows | key config |
|---|---|---|
| `horizon` | telephoto sea sunset from any eye height: the horizon drops as you climb, and a sun that has set comes back. NOAA sun position for a real place/date; dip = 1.76′√h | `lat`, `lon`, `date`, `tz`, `vfov`; `keys: [{ t, h, dt, pitch }]` (`dt` = real seconds after the street sunset); `panels: [{ y0, y1, pitch, keys }]` for stacked comparisons |
| `earth-cutaway` | Earth cut open with a fall down a tunnel, integrated from PREM | `mode` (`prem`/`uniform`/`both`), `camStart`, `camEnd`, `startHold` |
| `blackhole` | Schwarzschild lensing by per-pixel geodesics | `camStart`, `camEnd`, `discIn`, `discOut`, `beaming`, `planet` |
| `dna-decay` | B-DNA fragmenting at a measured decay rate | `bp`, `years`, `timeMap`, `camStart`, `camEnd` |
| `sat-swarm` | a real constellation around a day/night Earth: every dot at its real orbit (CelesTrak GP → common epoch, see the Starlink run's `prep-orbits.py`), real GMST + Sun; one focus satellite (picked by lat/lon) with trail, optional orbit ring, retro-burn flash and an illustrative de-orbit + flare | `assets: {elements, day, night}`, `timeScale`, `cam: [{t, lat, lon, dist, fov, shiftY}]`, `focus: {lat, lon, color, size, trail, ring, deorbit: {t0, t1}, thrust: [t0, t1]}` |
| `fireball` | a satellite re-entry seen from the ground at night: a slow train of glowing fragments over a dark farm (2D canvas) | `path: {x0, y0, x1, y1, bend}`, `start`, `speed`, `scale`, `frags`, `tail`, `appear`, `fade`, `horizon`, `push` |

Textures and data files go in `config.assets` (`{ name: path }`): scene.mjs copies them next to the scene and the module reads `SCENE.assets.name`. Keep the subject (a sun at the horizon, a moving dot) above y≈1340, or the captions cover it; set `pitch` per shot. No "simulation" text on screen; list the ranges in the description.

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

## AI (for what never happened)

```bash
node <skill-dir>/scripts/genai.mjs image --prompt "<illustrated scene>" --style digital_illustration/hand_drawn \
  --out <output-dir>/media/s6-ai.png --scene s6 --credits <output-dir>/media/credits.json
node <skill-dir>/scripts/genai.mjs video --image <output-dir>/media/s6-ai.png --prompt "<gentle camera move>" \
  --out <output-dir>/media/s6-ai.mp4 --scene s6 --credits <output-dir>/media/credits.json
```

- For a real subject that simply lacks footage, keep the style clearly illustrative (hand-drawn, engraving, paper-cut, vector) so it never reads as a record.
- For a scene that never happened — a what-if, a film's premise, an impossible angle — pass `--unreal` to allow photoreal styles. Nothing is being faked, and photoreal carries these scenes better.
- Named real people are refused either way.
- Match the reel's palette and grain in the prompt so it sits with the real material.
- It is labeled `aiGenerated: true` in credits, and the caption gets an AI disclosure line.

With no `FAL_KEY`, images come from Codex on the user's ChatGPT subscription. It makes stills only, and only for three uses:

```bash
node <skill-dir>/scripts/genai.mjs image --use character --image <output-dir>/media/pip.png --transparent \
  --prompt "eyes closed mid-blink" --out <output-dir>/media/pip-blink.png --scene s3 --credits <output-dir>/media/credits.json
node <skill-dir>/scripts/genai.mjs image --use self --image channels/tech/branding/source/src/me-selfie.png --transparent \
  --prompt "raises their right hand beside their face in a friendly wave" --out <output-dir>/media/end-wave-a.png …
node <skill-dir>/scripts/genai.mjs image --use whatif --prompt "<scene that never happened>" --out <output-dir>/media/s5-ai.png …
```

- **Loops from stills.** Make the next pose by passing the previous frame as `--image` ("the raised hand tilts 25° outward, everything else identical"). Then swap the frames on the timeline: a blink is about 0.12 s, a wave alternates A/B every 0.2–0.25 s and then holds. The face and framing stay put, the swap is seek-safe, and it stays sharp at 1080×1920, unlike an upscaled GIF.
- `self` is only ever the user's own photo, kept as it is (glasses, clothes). Use it for small moves: a wave, a nod, a point at the end card. Never use it for words or actions that matter to the story.

## Record the picks

In `reel-plan.md`, under each scene, add `Asset: media/<file>` (or `type-only`), plus the fit/treatment ("pan L→R across landscape photo", "framed polaroid card, 6° tilt").

## Gate

- Every scene has a chosen asset or is intentionally typographic.
- `media/credits.json` has an entry with license and attribution for every file used (data and maps included).
- No `restricted` licenses (NC/ND/fair use). No AI depiction of a real person (except the user's own face via `--use self`) or a real event. AI shots labeled and disclosed.
- Every video with `sim.mjs` clips has the "About the 3D scenes" note with timestamps in its description (no on-screen label).

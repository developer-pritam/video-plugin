# Sources: providers, keys, licenses

Every provider is optional except the free archives. Keys are read from real environment variables first, then a project `.env` (current dir and up to 3 parents — keep it gitignored), then `~/.config/reel/env` (`KEY=value` lines). `node <skill-dir>/scripts/doctor.mjs` shows what is active.

## Visual providers (`fetch-media.mjs`)

| Source | Key | What it's best for | License handling |
|---|---|---|---|
| `wikimedia` | none | Historical photos, period maps, artworks, newspapers, public-domain scans, landmarks | Per-file. The script reads `LicenseShortName` and **drops NC/ND/fair-use files**. `CC BY`/`CC BY-SA` → attribution required (goes in the caption credit line). PD/CC0 → no attribution needed (courtesy credit still listed). |
| `smithsonian` | `SMITHSONIAN_API_KEY` (free at api.data.gov; falls back to `DEMO_KEY`) | Air & space, American history, natural history, design objects | Only `CC0` media is returned. |
| `met` | none | Artworks, artifacts, antiquities, historical photographs | Only `isPublicDomain` objects (Open Access, CC0). |
| `nasa` | none | Space, Earth from orbit, rockets, astronauts, science imagery + video | NASA media is generally not copyrighted in the US. Do not imply NASA endorsement. Some items include third-party content; check the page for anything with a named non-NASA creator. |
| `loc` | none | US history photos (FSA, Civil War, early aviation…) | The loc.gov JSON API is currently behind a Cloudflare challenge for scripts (reported 2026-09-08); the script detects it and skips. Many LoC photos are mirrored on Wikimedia Commons. Rights vary per item ("No known restrictions" is common); attribution recorded as required. |
| `pexels` | `PEXELS_API_KEY` (free) | Modern stock video + photos: nature, cities, people, processes, abstract textures | Pexels License: free, no attribution required (courtesy credit listed). Show "Photos/videos from Pexels" in credits. Don't use identifiable people in a way that implies endorsement or is sensitive. |
| `pixabay` | `PIXABAY_API_KEY` (free) | Stock video + photos | Pixabay Content License. Images from the API are max 1280px (small, framed use). Files are downloaded, never hotlinked. |

## Data (`fetch-data.mjs`)

| Source | Key | Use | License |
|---|---|---|---|
| Our World in Data | none | Long-run trends: health, population, energy, economy, environment | CC BY 4.0 → on-screen "Source: Our World in Data" + citation in caption/sources.md |
| World Bank | none | Country indicators: population, GDP, emissions, education | CC BY 4.0 → "Source: World Bank" |

## Maps (`map.mjs`)

| Source | Key | Use | License |
|---|---|---|---|
| Mapbox Static Images | `MAPBOX_TOKEN` (free tier) | Satellite / street / dark / light / outdoors base maps | Attribution required: `© Mapbox © OpenStreetMap` on screen (small) in map scenes and in the caption credit line. |

**Geocoding check.** `map.mjs` verifies that the place name appears in the geocoder's match, because Mapbox answers an unknown small town with the enclosing region's centroid (e.g. "Campion, Western Australia" → "Western Australia", hundreds of km off). When the name doesn't match it falls back to OpenStreetMap Nominatim (≤ 1 request/second) and logs the switch. **Always read the `label` in the output** — if it isn't the place you meant, pass exact coordinates as `"Label:lon,lat"`.

## Product UI and brand marks (`capture.mjs`)

| Source | Key | Use | License handling |
|---|---|---|---|
| Website screenshot | none (uses Hyperframes' headless Chrome) | Real product UI for SaaS/tech reels | Third-party content used for commentary/reporting: recorded in `credits.json` with the page URL and capture date, product named on screen, crop kept tight, no endorsement implied |
| svgl (brand logos) | none | Official product marks | Trademarks of their owners; nominative use only (identify the product). Never restyle a mark or use it as decoration |

## Voice (`voice.mjs`)

| Provider | Key | Notes |
|---|---|---|
| ElevenLabs | `ELEVENLABS_API_KEY`, optional `ELEVENLABS_VOICE_ID`, `ELEVENLABS_MODEL` | `/v1/text-to-speech/{voice}/with-timestamps` gives exact character timings. Default model `eleven_multilingual_v2`. Clone the user's voice in the ElevenLabs dashboard and put its id in `ELEVENLABS_VOICE_ID`. The user is responsible for having rights to any cloned voice (their own only). |
| User recording | none | `--voice-file`. The most human option. |
| Kokoro (local) | none | Installed once into `~/.venvs/kokoro` (see doctor output). Timings via `hyperframes transcribe`. |

## AI (`genai.mjs`, for what never happened)

| Provider | Key | Defaults |
|---|---|---|
| fal.ai | `FAL_KEY` | Image: `fal-ai/recraft/v3/text-to-image` (illustration styles). Video: `fal-ai/kling-video/v2.5-turbo/pro/text-to-video` or `…/image-to-video` (9:16, 5s). Override with `--model`. Model ids change; check fal.ai if a call 404s. |
| Codex (ChatGPT subscription) | none (the ChatGPT app's logged-in `codex` CLI) | Used when there is no `FAL_KEY`, or with `--provider codex`. Stills only, ~75 s each, 1024×1536, `--transparent` for cutouts, `--image` to edit or keep a subject consistent. Only for `--use character` (Pip, /skit figures, cartoon explainers), `--use self` (the user's own photo) or `--use whatif`. ChatGPT's GIF maker is app-only so far: convert a GIF to MP4 (WebM if it has transparency) before it goes in a composition, because a GIF plays on its own clock instead of the render's. |

## License rules for every reel

1. No NC (non-commercial), ND (no-derivatives), fair-use, or "all rights reserved" media. Reels are public and often monetized.
2. Everything used appears in `media/credits.json` with license + attribution; `caption.txt` carries the required attributions; `sources.md` carries the full table.
3. Screenshots of articles/posts are used for commentary with the outlet named on screen, tightly cropped, never as the reel's main visual for long.
4. People in stock footage are not used for sensitive claims (health conditions, crime, politics) about "them".
5. AI-generated visuals are disclosed in the description/caption, never labeled on screen. They may depict what never happened (what-ifs, fiction, impossible angles) but never a real person or a real event. The one exception is the user's own face from their own photo (`--use self`), for small moves like an end-card wave.
6. Music is never ripped from commercial releases. Use the user's licensed library, the HeyGen catalog, or Instagram's in-app audio.

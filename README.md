# /reel

**Topic in. Reel out.** A Claude Code skill that turns any topic, article, notes, or your own voice memo into a researched, narrated, captioned 9:16 Instagram Reel, built from **real** footage, archival images, data, and maps so it doesn't look AI-generated.

```text
/reel the great emu war --format story --tone deadpan
/reel why is the sky blue
/reel 4 habits that actually fix your sleep --length 40
/reel --voice-file ~/Desktop/memo.m4a
```

Built on [Hyperframes](https://hyperframes.heygen.com/). Architecture inspired by [latent-spaces/brag](https://github.com/latent-spaces/brag).

## What you get

```
reel-output/great-emu-war-2026-09-20-101500/
  reel.mp4            1080×1920, voice + captions + SFX + ducked music, −14 LUFS
  reel-no-music.mp4   same without music (add a trending track in the Instagram app)
  cover.jpg           frame 0: the opening title card (topic + promise), which is also the cover
  cover-grid.jpg      the 3:4 profile-grid crop, to check it still reads
  yt-thumb-a/b/c.jpg  2–3 vertical Shorts thumbnails (1080×1920), each a different angle
  youtube.txt         the paired title and what each thumbnail is testing
  thumb-review.jpg    every thumbnail at the sizes people actually see it
  caption.txt         hook line, value lines, CTA, hashtags, required credits, alt text
  sources.md          every fact with its source, every asset with its license
  research.md  reel-plan.md  script.txt  composition-brief.md  voice/  media/  composition/
```

## How it works

```
1 RESEARCH ─► 2 SCRIPT ─► 3 VOICE FIRST ─► 4 REAL VISUALS ─► 5 COMPOSE ─► 6 DELIVER
 sourced       formats +    ElevenLabs /      archives, stock,    Hyperframes   cover=frame 0,
 fact sheet    tones        your memo /       data, maps; AI      1080×1920 +   music ducked,
                            Kokoro → word     only as last        word-synced   captions,
                            timings           resort              captions      credits
```

- **Every claim is sourced.** Research builds a fact sheet with URLs; the script can only use those facts.
- **The voice sets the pace.** Scenes are cut on real word timings, not guesses.
- **Real beats generated.** Wikimedia, Smithsonian, the Met, NASA, Pexels, Pixabay, Our World in Data, World Bank, Mapbox. Claude looks at every candidate before choosing.
- **Captions use your script's spelling** with the voice's timing (names and numbers are always right).
- **Licenses are tracked.** Non-commercial / no-derivatives media is filtered out; required credits land in the caption automatically.
- **Nothing breaks without keys.** Every paid or keyed service has a free fallback.
- **The first 2–3 seconds say what it is.** Every reel opens on a title card — topic and promise over a real photo — while the spoken hook runs. Muted scrollers know what they're watching; that card is also the cover.
- **Thumbnails that earn the tap.** 2–3 vertical Shorts thumbnails (curiosity, clarity, stakes), each paid off in the video, checked for readability at shelf-tile size. Landscape on request. No symbols: one font drew `≠` as `=`.
- **You can read the script first.** `--review-script` shows it in the chat and waits for your approval (or your edits to `script.txt`) before anything is recorded or downloaded.

## Install

**Claude Code plugin:**

```bash
/plugin marketplace add <your-github-user>/reel
/plugin install reel@reel
```

**Any other agent** (Cursor, Codex, Copilot, Gemini CLI, opencode…) via the [`skills`](https://github.com/vercel-labs/skills) CLI:

```bash
npx skills add https://github.com/<your-github-user>/reel --skill reel
```

**Manual:** `rsync -a --exclude '.DS_Store' plugin/skills/reel/ ~/.claude/skills/reel/` and restart Claude Code.

The repo also exposes the skill at `.claude/skills/reel`, `.agents/skills/reel`, and `.opencode/skills/reel` (symlinks), so Codex, opencode, and Antigravity find it automatically. See [`plugin/docs/other-agents.md`](plugin/docs/other-agents.md).

## Setup

**Required:** Node 22+, FFmpeg (`brew install ffmpeg`), and the Hyperframes CLI (`npx -y hyperframes doctor`). Install the Hyperframes skills once with `npx hyperframes skills update`.

**Local voice fallback (free, one time):**

```bash
uv venv ~/.venvs/kokoro --python 3.12 && VIRTUAL_ENV=~/.venvs/kokoro uv pip install kokoro-onnx soundfile
```

**Keys (all optional).** Put them in a project `.env` (gitignored here) or in `~/.config/reel/env` for every project, same format as [`.env.example`](.env.example). Real environment variables win, then `.env` (searched up to 3 parent dirs), then `~/.config/reel/env`:

| Key | Unlocks | Without it |
|---|---|---|
| `ELEVENLABS_API_KEY` (+ `ELEVENLABS_VOICE_ID` for your cloned voice) | Natural narration with exact word timings | Kokoro local voice |
| `PEXELS_API_KEY`, `PIXABAY_API_KEY` | Modern stock video + photos | Archives only (Wikimedia, Smithsonian, Met, NASA) |
| `SMITHSONIAN_API_KEY` (api.data.gov) | Higher rate limit | `DEMO_KEY` |
| `MAPBOX_TOKEN` | Satellite/street map scenes with animated pins | Archival maps or designed SVG maps |
| `FAL_KEY` | Last-resort AI illustration / b-roll | Typography instead |

**Music (optional):** drop licensed tracks in `~/.config/reel/music/`, or install the `media-use` skill + `heygen auth login --oauth` for the HeyGen catalog. With neither, use `reel-no-music.mp4` and add a trending track in the Instagram app.

Check everything: `node plugin/skills/reel/scripts/doctor.mjs`.

## Options

| Option | Values | Default |
|---|---|---|
| `--format` | `explainer`, `story`, `listicle` (+ `myth-vs-fact`, `timeline`, `versus`, `one-number`) | inferred |
| `--tone` | `documentary`, `curious`, `storyteller`, `punchy`, `calm`, `deadpan`, or freeform | inferred |
| `--length` | seconds (15–90) | 30–40 |
| `--voice-file` | your recording | none |
| `--voice` | ElevenLabs voice id or Kokoro voice | env / `am_michael` |
| `--no-voice`, `--no-music`, `--no-captions`, `--no-research`, `--verbatim` | flags | off |
| `--review-script` | show the script and wait for approval before recording | off |
| `--face` | a short selfie clip used as the hook | none |
| `--lang` | `en`, `es`, `fr`, `hi`, … | `en` |

## Scripts (usable on their own)

| Script | Does |
|---|---|
| `doctor.mjs` | Which providers/fallbacks are active |
| `voice.mjs synth\|transcribe\|align` | Voice + `words.json` + `timing.json` (scene windows) |
| `fetch-media.mjs search\|get\|add\|credits` | Search 7 visual sources, preview, download with license, credit line |
| `captions.mjs` | Groups timed words into readable 1–3 word caption chunks |
| `fetch-data.mjs owid\|worldbank` | Real datasets normalized for charts |
| `capture.mjs page\|logo` | Real product UI screenshots (desktop/phone/tall) + official brand logos |
| `sfx.mjs make\|list` | Generated, cached, level-normalized hits (boom/whoosh/tick) — no copyright risk |
| `camera.mjs plan` | Camera waypoints for the canvas-collage pattern (one continuous move, no cuts) |
| `map.mjs` | Mapbox stills + pixel positions of places for animated pins/routes |
| `genai.mjs image\|video` | fal.ai illustration / b-roll with guardrails (no photoreal people/events) |
| `deliver.mjs` | Cover (frame 0 by default), music ducking, −14 LUFS, both exports |
| `thumbnail.mjs` | Vertical Shorts thumbnails (or landscape) + shelf-size review sheet; optional designed cover for older reels |
| `score-script.mjs` | Mechanical rhythm checks on a script, per register (`teach` / `argue`) |

Every script prints one JSON line on stdout and never fails because a key is missing.

## Repo layout

- `plugin/skills/reel/`: the skill (`SKILL.md`, `references/`, `scripts/`, bundled CC0 SFX); `/duo` and `/skit` sit beside it
- `plugin/examples/`: benchmark topics (one per format) with pass criteria
- `plugin/.claude-plugin/plugin.json`: plugin manifest; `.claude-plugin/marketplace.json` (root) points at `./plugin`
- `channels/REEL.md` (optional, not in this repo): your own setup — output folders, extra steps before scripting or after delivery. `/reel` reads it when present
- `.claude/skills/reel`, `.agents/skills/reel`, `.opencode/skills/reel`: symlinks → `plugin/skills/reel/`

> **Windows:** symlinks need `git config core.symlinks true` and Developer Mode; otherwise copy `plugin/skills/reel/` manually.

## Credits

- Architecture, music-cue script, and SFX analysis adapted from [latent-spaces/brag](https://github.com/latent-spaces/brag) (MIT)
- Sound effects: [Kenney](https://kenney.nl/) (CC0), keypresses by unicae_games (CC0)
- Rendering: [Hyperframes](https://hyperframes.heygen.com/)

See [NOTICE.md](NOTICE.md). MIT License.

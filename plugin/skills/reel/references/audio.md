# Audio

A reel's sound is three layers: **voice** (the lead, always on top), **SFX** (support motion, in the composition), **music** (mixed and ducked in Step 6 by `deliver.mjs`, never in the composition).

## Voice

- `assets/voice/voice.wav` at volume 1.0, starting at 0s, on its own track. Nothing else competes with it.
- It is already loudness-normalized (~−16 LUFS); the final mix is normalized to ~−14 LUFS.

## SFX library (bundled, CC0)

All paths relative to `<skill-dir>/assets/sfx/`. **Read `sfx-analysis.md` before choosing**: it ranks files by high-frequency risk. Prefer low/medium risk for anything repeated or under the voice.

| Folder | Files | Good for |
|---|---|---|
| `impact/` | `impactSoft_medium_000–004` (safest), `impactSoft_heavy_*`, `impactBell_heavy_000/003/004`, `impactWood_*`, `impactPlate_*`, `impactPunch_*`, `impactGlass_*`, `footstep_*` | Hard cuts, reveals, the twist, a stamp/date landing, number slams |
| `interface/` | `click_001–005`, `drop_001–003`, `bong_001`, `switch_*`, `select_008`, `glitch_002/004`, `error_005/006` | Labels popping, list items, toggles, subtle UI-like reveals, comedic "wrong" |
| `ui/` | `click1–5`, `mouseclick1`, `rollover1/2/4/5`, `switch1–38` | Softer clicks and ticks |
| `casino/` | `card-slide-*`, `card-place-*`, `card-fan-*`, `chips-*`, `dice-*` | Photos/cards sliding in, stacking counters, "dealing" list items |
| `keyboard/` | `keypress-001–032.wav` | Typewriter date stamps and typed text (randomize per character; thin out for long strings) |

Copy only the files you use into `composition/assets/sfx/`.

## SFX posture by tone

| Tone | Density | Typical palette |
|---|---|---|
| `documentary` | 2–4 per reel | One soft impact on the twist; keypress ticks on date stamps; a card slide when a photo enters |
| `curious` | 4–8 | `drop_*` on labels, soft impacts on cuts, a bell on the payoff |
| `storyteller` | 3–6 | Typewriter on stamps, soft heavy impact on the reveal, a card place for evidence photos |
| `punchy` | 8–15 | Punch/plate impacts on number slams, clicks on list items, glitch sparingly |
| `calm` | 0–2 | Nothing sharp; a single soft drop at most |
| `deadpan` | 1–2 | One dry click or stamp at the punchline |

## SFX timing rules

- Hit at the **start** of the motion (0–0.05s before the first visible frame of the element).
- Never land an SFX on top of a stressed word; nudge it into the nearest gap in `words.json`.
- Volume 0.35–0.7 under the voice (0.25–0.4 for repeated ticks). One track index per overlapping SFX.
- For list items, score the first and last items (and the best one), not every item.

## Music

Chosen in Step 6 (`step-6-deliver.md`). Mood by tone:

| Tone | Music mood |
|---|---|
| `documentary` | Sparse piano, strings, slow ambient pulse |
| `curious` | Light plucks, marimba, lo-fi beat |
| `storyteller` | Tension bed: low strings, heartbeat pulse; drops out for the reveal |
| `punchy` | Driving beat, confident percussion |
| `calm` | Ambient pads, soft piano |
| `deadpan` | Very low, dry, or none |

`deliver.mjs` loops/trims the track, fades in (0.4s) and out (1.5s), ducks it under the voice with a sidechain compressor, and normalizes the final mix. If the storyteller tone needs music to *drop out* for the reveal, pick a `--music-start` so a natural break in the track lands there, or accept the duck and let the voice carry it.

## Meme-style hits (`sfx.mjs`)

The punchline hit, the whoosh into a whip, the dry click on a cut. **Generate them; don't download "meme sounds".** The recognisable clips (vine boom, airhorn stings, TV stabs) are nearly always someone's copyright — ripping them from YouTube breaks that platform's terms and gets reels muted or struck on Instagram. A generated hit does the same job and is yours to post.

```bash
node <skill-dir>/scripts/sfx.mjs make --prompt "deep sub-bass boom impact, short punchy tail, no music" \
  --duration 2 --out <output-dir>/media/sfx/boom.mp3 --credits <output-dir>/media/credits.json
node <skill-dir>/scripts/sfx.mjs list    # what is already cached
```

Needs the `sound_generation` permission on the ElevenLabs key (a scoped key without it returns 401). Results are cached by prompt in `~/.config/reel/sfx-cache/`, so the same hit is never paid for twice, and each one is **trimmed of leading silence and peak-normalized to −1 dBFS** — raw generations came back anywhere from −0.4 to −18 dB, which makes one composition volume setting meaningless. Every generated sound is recorded as `aiGenerated` in credits.

Use them sparingly: one hit per turn in the script, three or four in a 40s reel. Place them **on** the cut, not after it.

## Music from the HeyGen catalog

With `heygen auth login --oauth` done and the `media-use` skill installed:

```bash
node <media-use-dir>/scripts/resolve.mjs --type bgm \
  --intent "<mood, instrumentation, and that it sits under a voiceover>" --project <output-dir>/composition
```

It writes the track to `.media/audio/bgm/` and records provider + track id in `.media/manifest.jsonl` — copy that into `sources.md`.

## Landing the music on your cuts

The voice sets the cuts, so sync the *music* to them rather than moving a cut off a word:

1. Analyse the track (below) for `strongCues`.
2. Pick the cue you want on your biggest cut (usually the punchline) and set `--music-start` to `cueTime − cutTime`.
3. Check a second cue against another cut; a good offset lands both within ±0.2s.

Worked example: cues at 49.03s and 57.60s, cuts at 28.02s and 36.22s → offset ≈ 21.2s puts the drop on the punchline and the next hit on the closing cut, both within 0.19s.

## Optional: music cue analysis

For beat-aware choices (punchy reels, the story twist landing on a strong hit):

```bash
uv run --project <skill-dir>/scripts python <skill-dir>/scripts/analyze_music_cues.py <track> \
  --output-json <output-dir>/music-cues.json --output-md <output-dir>/music-cues.md --window-duration 60
```

It lists the beat grid and strong cues (onset + contrast + RMS + bass). Use a strong cue to pick `--music-start` so the drop meets the twist. Never retime scenes away from the voice to chase a beat.

---
name: reel
description: Turn any topic, article, notes, or script into a researched, narrated, captioned 9:16 Instagram Reel (also works for TikTok / YouTube Shorts) built from real footage, archival images, data, and maps using Hyperframes, or with --carousel into an Instagram carousel of branded slides. Use when someone says "/reel", "make a reel about…", "turn this into a reel/short", "explain X in a reel", "reel on the history of…", "5 tips reel", "make a carousel about…", or pastes notes and wants a short vertical video or swipeable slides. Not for product launch videos of the current codebase.
---

# /reel

Topic in. Postable Reel out. Researched, voiced, captioned, and built from real material so it does not look AI-generated.

## Invocation dispatch (must happen first)

Parse the complete `/reel` invocation before doing anything else. Everything that is not a flag is the **input**: a topic ("why the Titanic sank"), a URL, pasted notes, or a pasted script.

```
/reel why is the sky blue
/reel the great emu war --format story --tone deadpan
/reel 5 habits that fix your sleep --length 40
/reel --voice-file ~/Desktop/memo.m4a      (build the reel around your own recording)
/reel <pasted script> --verbatim            (keep my exact words)
/reel upi mdr charges --review-script       (show me the script before you record it)
```

| Option | Values | Default |
|---|---|---|
| `--format` | `explainer`, `story`, `listicle` (+ variants in `formats.md`) | inferred from input |
| `--tone` | preset in `tones.md` or freeform ("like a 1950s newsreel") | inferred |
| `--length` | seconds, 15–90 | 30–40 (auto) |
| `--voice-file` | path to your own recording (m4a/mp3/wav) | none |
| `--voice` | ElevenLabs voice id or Kokoro voice name | `ELEVENLABS_VOICE_ID`, else `am_michael` |
| `--no-voice` | flag → music + on-screen text only | voice on |
| `--verbatim` | flag → use the pasted script word for word | restructure |
| `--face` | path to a short selfie/talking clip used as the hook | none |
| `--no-music` | flag | music on |
| `--no-captions` | flag | captions on |
| `--lang` | language code (`en`, `es`, `hi`, …) | `en` |
| `--no-research` | flag → trust pasted notes, skip web research | research on |
| `--spicy` | flag → allow occasional profanity (see `informed-friend` in `tones.md`) | clean language |
| `--review-script` | flag (alias `--review`) → stop after Step 2 and get the script approved before spending on voice | run straight through |
| `--register` | `teach` (calm, second-person, analogy-first) or `argue` (contrast, cascade, a villain) | `teach` |
| `--carousel` | flag → an Instagram carousel (5–10 stills) instead of a video; see below | video |

Freeform tone direction is mapped to the nearest preset for pacing, but the user's words are preserved in the plan and brief.

**Carousels.** With `--carousel` (or "make a carousel about…", "turn this into slides for Insta"), read [references/carousel.md](references/carousel.md) after Step 1. Steps 0–1 run as usual; Step 2 writes `build/carousel.json` instead of a script; Steps 3 and 5 are skipped; Step 4 sources only the slides that need an image; Step 6 is `carousel.mjs` + `instagram.txt`. The root holds `<name>-01.jpg …` and `instagram.txt`, no video, no thumbnail, no `youtube.txt`.

## What this skill does

1. Researches the topic and builds a sourced fact sheet (or uses the user's notes).
2. Writes a spoken script and a scene-by-scene storyboard in one of three formats — and with `--review-script`, gets it approved before spending anything.
3. Records the voice first (ElevenLabs → user recording → Kokoro) and times every scene to it.
4. Sources visuals per scene: stock video, archives, data charts, maps for what was really filmed; generated imagery for what never happened.
5. Hands a focused brief to Hyperframes, which builds the 1080×1920 composition with word-synced captions.
6. Renders, makes the opening title card the cover, designs 2–3 vertical Shorts thumbnails to choose between, mixes and ducks music, and writes the caption, credits, and sources.

## Output directory

`reel-output/<slug>-<YYYY-MM-DD-HHmmss>/` in the current working directory, where `<slug>` is the topic in kebab-case (`great-emu-war`). Generate the timestamp once at the start and use it for every path in the run. `<name>` is the video's short kebab name, 1–3 words (`beagle-2`, `apollo-13-tape`), picked in Step 2 and passed as `--name` to `deliver.mjs` and `thumbnail.mjs`. The folder root holds **only what the user posts**; everything else the run makes lives in `build/` (kept so a later "fix/change something" can rebuild without starting over):

```
reel-output/great-emu-war-2026-09-20-101500/
  beagle-2.mp4            — the final video, with music, named after the video (`<name>.mp4`)
  beagle-2-thumb.jpg      — the Shorts thumbnail (`<name>-thumb.jpg`; `-thumb-b`, `-thumb-c` only if more variants were asked for)
  youtube.txt             — title, description, tags, pinned comment
  comment-dm.json         — only for a comment → DM reel: the keyword and what gets DM'd (references/comment-dm.md)
  build/
    input.txt  research.md  reel-plan.md  script.txt  sources.md  composition-brief.md
    voice/ (voice.wav, words.json, timing.json)  voice-cta/ (the spoken subscribe line)
    media/ (downloads + credits.json)  data/  maps/  music/
    composition/          — the Hyperframes project
    thumbnail.json  thumb-review.jpg  deliver-result.json  build scripts
```

Do **not** make `caption.txt`, `cover.jpg`, `cover-grid.jpg` or `reel-no-music.mp4` unless the user asks for them (`deliver.mjs --extras` keeps the cover and the no-music version). Everywhere below, a working file path means `<output-dir>/build/…`.

**Local setup.** If the working directory has `channels/REEL.md`, read it before Step 0; otherwise, if this plugin ships a `PACK.md` at its root (a Studio pack: `${CLAUDE_PLUGIN_ROOT}/PACK.md`), read that. Either is the user's own setup (brands, a different output root, extra steps before scripting or after delivery) and overrides this file wherever the two disagree. Everywhere below, read `reel-output/` as whichever root the run uses. When a brand kit is available (`node scripts/lib/brand.mjs show`), pass `--brand <slug>` to voice.mjs, deliver.mjs and thumbnail.mjs so they read its voice, colours, fonts and logo.

## Skill directory

`<skill-dir>` is the directory containing this `SKILL.md`. Claude Code prints it as "Base directory for this skill" when the skill loads; other agents: wherever the skill was installed. Scripts live in `<skill-dir>/scripts/`, bundled SFX in `<skill-dir>/assets/sfx/`. Never guess an install path.

All scripts are zero-dependency Node 22 ESM (`sim.mjs` also needs `uv` for its terrain cutter). Each prints exactly one JSON line to stdout (`{"ok":true,...}` or `{"ok":false,"reason":...}`) and progress to stderr. A missing API key is never an error: the script reports the fallback and exits 0.

---

## Step 0: Environment

Run `node <skill-dir>/scripts/doctor.mjs`. It reports which providers are active (keys found in the environment or `~/.config/reel/env`) and which fallbacks will be used. Tell the user in one line, e.g. "Voice: Kokoro (no ElevenLabs key) · Footage: Wikimedia, NASA, Met, Smithsonian · Maps: off (no Mapbox token)". Do not stop to ask for keys; continue with what is available.

**Gate:** doctor ran; you know the voice provider and the visual sources for this run.

---

## Step 1: Research

**Read:** [references/step-1-research.md](references/step-1-research.md)

Build `research.md`: a sourced fact sheet, a hook candidate, a visual-evidence inventory, and the 9-question rubric.

**Gate:** all 9 rubric questions answered; every fact that will be spoken has a source URL; the format is chosen.

---

## Step 2: Script and storyboard

**Read:** [references/voice/style.md](references/voice/style.md) **first**; it overrides the generic guidance below wherever they conflict. Pick the **register** before writing a line: `teach` is the default.

**Read:** [references/step-2-script.md](references/step-2-script.md), [references/formats.md](references/formats.md), [references/tones.md](references/tones.md), [references/instagram.md](references/instagram.md)

Write `reel-plan.md` (angle, hook, storyboard) and `script.txt` (the spoken words with `[s1]`, `[s2]` … scene markers).

**Comment → DM reels** (the user asks for one, or the video promises a link/repo/guide to send): read [references/comment-dm.md](references/comment-dm.md), pick the keyword and what gets sent now, write it with `scripts/comment-dm.mjs`, and end the script on the keyword ask. Show the keyword and the DM text with the script for approval.

**Gate:** `node <skill-dir>/scripts/score-script.mjs --script <output-dir>/script.txt --profile <register> --payoff <twist-scene> --length <target>` reports `ok: true`, or every remaining failure is deliberate and named to the user. Plus: every factual line traces to `research.md`; the plan names the establishing card (kicker, topic, promise, hero) and 2–3 thumbnail angles; every scene names a visual source type.

---

## Step 2.5: Script review (only with `--review-script`)

**Read:** [references/step-2-script.md](references/step-2-script.md) → "Script review"

Show the script in the chat, ask for approval, and do not run Step 3 until you have it. Everything after this point costs money and time; the script is the last free place to change direction.

Offer this checkpoint unprompted — one line, no pause — when the run is likely to need a second pass anyway: a first reel on an unfamiliar subject, a contested or political topic, a paid ElevenLabs voice, or freeform tone direction you had to interpret. Suggesting it is not the same as taking it; if the user does not ask for it, keep going.

**Gate:** with `--review-script`, the user has approved the script (or approved a revision of it). Without the flag, this step does not exist.

---

## Step 3: Voice first

**Read:** [references/step-3-voice.md](references/step-3-voice.md)

Run `voice.mjs` to produce `voice/voice.wav`, `voice/words.json` (word timings), and `voice/timing.json` (scene start/end derived from the words). The voice sets the pace; scene durations come from `timing.json`, never from estimates.

**Gate:** `timing.json` exists and every scene has a start and end; total duration is within ±15% of the target (or rewrite and re-run).

---

## Step 4: Visuals

**Read:** [references/step-4-visuals.md](references/step-4-visuals.md), [references/sources.md](references/sources.md)

For each scene, fetch candidates with `fetch-media.mjs` / `fetch-data.mjs` / `map.mjs` (and `genai.mjs` for scenes that depict something that never happened), **look at the candidates**, and choose. For moments no camera filmed (a landing seen from outside, a rover driving its real route), render a simulation on real terrain with `sim.mjs`. Record the pick per scene in `reel-plan.md`.

**Gate:** every scene has a chosen asset (or is intentionally typographic); every chosen asset has license + attribution in `media/credits.json`; no AI depiction of a real person or a real event; AI shots are all labeled `aiGenerated` and disclosed in the description.

---

## Step 5: Compose with Hyperframes

**Read:** the Hyperframes domain skills: `hyperframes-core`, `hyperframes-animation`, `hyperframes-creative`, `hyperframes-keyframes`, `hyperframes-cli` (and `hyperframes-audio` for the voice/SFX mix). /reel is its own workflow: do **not** enter the `hyperframes` entry-point intent interview and do not route into `faceless-explainer` or any other workflow.
**Read:** [references/step-5-compose.md](references/step-5-compose.md), [references/audio.md](references/audio.md)

Write `composition-brief.md`, then build `composition/` (1080×1920) with the voice track, word-synced captions, the chosen visuals, and SFX. Music is **not** placed in the composition; it is mixed and ducked in Step 6 so a no-music version comes for free.

`/reel` owns facts, script, format, tone, asset choices, caption style, safe zones, and pacing. Hyperframes owns composition structure, animation mechanics, runtime choices, and the render workflow.

**Gate:** `npx hyperframes check` passes with zero errors inside `composition/`.

---

## Step 6: Render and deliver

**Read:** [references/step-6-deliver.md](references/step-6-deliver.md), [references/thumbnails.md](references/thumbnails.md)

Render, then run `deliver.mjs --name <name> --out-dir <output-dir> --work-dir <output-dir>/build` to mix + duck music, loudness-normalize, and write `<name>.mp4` to the folder root (intermediates are deleted). Write `build/thumbnail.json` and run `thumbnail.mjs --name <name> --out-dir <output-dir> --review-dir <output-dir>/build`; read `build/thumb-review.jpg`. Write `youtube.txt` (root) and `build/sources.md`.

**Gate:** the folder root holds exactly `<name>.mp4` (1080×1920), `<name>-thumb*.jpg` and `youtube.txt` (+ `build/`); `youtube.txt` has every section (TITLE, DESCRIPTION with sources + credits, TAGS, PINNED COMMENT, OTHER UPLOAD SETTINGS), not just a title; the reel ends on the subscribe card after the spoken callback; `build/sources.md` exists; `thumbnail.mjs` ran with no warnings and its review sheet was read.

---

## Formats and tones

| Format | Shape | Use for |
|---|---|---|
| `explainer` | Question hook → context → 2–3 mechanism beats → twist → loop line | "Why/how does X…", facts, science, money |
| `story` | Cold open at the peak → setup → escalation → twist → resolution | History, true stories, people, events |
| `listicle` | Count promise → items (best last) → loop | Tips, tools, habits, "N things…" |
| `news-flash` | Product + what changed, on real UI → why it matters → verdict | SaaS/AI launches, updates, pricing changes |

Tone presets (full definitions in `tones.md`): `documentary`, `curious`, `storyteller`, `punchy`, `calm`, `deadpan`. Presets are defaults, not limits.

---

## Creative laws

These apply to every reel regardless of format or tone.

**The first 2–3 seconds say what this is.** Frame 0 is a title card over the hero photo — kicker, topic, promise — fully visible, no fade from black, no logo, no "hey guys". Reels autoplay muted, so by 2.5s a silent viewer must know what the reel is about and why to stay. The spoken hook runs over the card and does the hooking; the card does the announcing.

**End on the subscribe card.** After the last story line, the end card (comment question + Subscribe pill) comes up and the narrator reads it as one short spoken callback ("…? Comment, and subscribe."), recorded separately so the story's timing never shifts. Hold the card ~1s after the callback, then end. No loop back to frame 0: after the subscribe card the viewer knows it's over.

**Every claim is sourced.** If a fact cannot be traced to a source in `research.md`, it is not said. Numbers carry units and a year. No invented quotes, no fake precision.

**Real beats generated.** Prefer, in order: a real photo/footage of the actual subject → a real dataset or map → relevant stock footage → designed typography → AI imagery. Archival and real footage is what makes a reel feel made by a person.

**The voice sets the pace.** Scene cuts land on word boundaries from `timing.json`. The picture changes every 1.5–3 seconds (a cut, a push-in, a highlight, a new label); nothing sits still for more than 3 seconds.

**Readable.** Captions: 1–4 words at a time, the spoken word highlighted, inside the safe zone. On-screen labels are short (1–5 words) and add information the voice does not; they are not a second copy of the captions. A label holds at least 0.8s after it settles; a sentence ~0.3s per word.

**Safe zones.** Nothing important in the top ~250px, bottom ~420px, or right ~140px of the 1080×1920 frame (Instagram UI). See `instagram.md`.

**Specific over generic.** Name the person, the place, the year, the number. "In 1932, Australia sent soldiers with machine guns after 20,000 emus" beats "a strange war happened".

**Loop it.** The last line should hand back to the first (a callback, an unanswered half, or a reveal that recontextualizes the hook) so the reel replays.

**No AI tells.** Banned: glowing brain/circuit imagery, gradient blobs, generic particle fields, uncanny photoreal AI people, AI images of real historical events, default white-pill captions on every word, robotic even pacing, and filler phrases ("In today's fast-paced world", "Let's dive in", "game-changer", "unlock", "delve", "Here's the thing"). Humor and surprise come from the facts, not from forced jokes.

**Pattern:**
```
Hook (0–2s) → Context (2–8s) → Payoff beats (8–28s) → Twist/loop (last 3–5s)
```
Adapt it. The format file gives the shape; the facts decide the beats.

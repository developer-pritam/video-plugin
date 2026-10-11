# Step 3: Voice first

The voice is recorded before any visual is chosen, because the voice sets the pace. Every scene's start and end come from real word timings, never from estimates.

> If the run was invoked with `--review-script`, do not synthesize until the user has approved the script. Synthesis spends credits and locks the timing every later step is built on.

## Pick the voice path

| Situation | Command |
|---|---|
| Default (`ELEVENLABS_API_KEY` set) | `voice.mjs synth` → ElevenLabs with exact per-character timings |
| No ElevenLabs key | `voice.mjs synth` falls back to local Kokoro + transcription automatically |
| `--voice-file` given (the user's own recording) | `voice.mjs transcribe` → write `script.txt` from the transcript → `voice.mjs align` |
| `--no-voice` | Skip this step; build `voice/timing.json` by hand from the storyboard durations (see below) |

All commands run from anywhere; paths are explicit.

### Synthesized voice

```bash
node <skill-dir>/scripts/voice.mjs synth \
  --script <output-dir>/script.txt --out-dir <output-dir>/voice \
  [--voice <elevenlabs-voice-id | kokoro-name>] [--speed 1.0] [--stability 0.5] [--style 0.2] [--lang en]
```

- Voice settings come from the tone (`tones.md`): e.g. `documentary` → `--stability 0.55 --style 0.15 --speed 0.95`.
- ElevenLabs voice: `--voice` or `ELEVENLABS_VOICE_ID` (the user's cloned voice, if they have one), else the default narrator. Kokoro: `--voice am_michael | bm_george | af_heart | bf_emma | am_adam | af_sky | …`.
- If ElevenLabs fails (quota, network), the script falls back to Kokoro and says so in `warnings`. Tell the user.

**ElevenLabs v3 expression tags.** The default model is `eleven_v3`, which reads inline direction tags:

```
[s1] [excited] This actually shipped.
[s3] [sarcastic] Shocking. [pause] Nobody noticed.
```

Useful tags: `[excited] [sarcastic] [deadpan] [whispers] [laughs] [sighs] [rushed] [pause]`. Rules: one tag per beat at most, place it at the start of the line, and never inside a factual claim (the delivery should not editorialise a number). Tags are stripped from captions automatically — they steer the voice, they are not words. `voice.mjs` reports which tags it used. Kokoro cannot read tags, so they are removed before it speaks.

### The user's own recording (`--voice-file`)

```bash
node <skill-dir>/scripts/voice.mjs transcribe --audio <file> --out-dir <output-dir>/voice [--lang en]
```

The output includes the transcribed `text`. Then:
1. Research and fact-check what they said (Step 1 still applies; flag any wrong claim to the user rather than silently cutting it).
2. Write `script.txt` from the transcript **word for word** (fix only obvious transcription errors in names and numbers), inserting `[sN]` markers at sentence boundaries that make good visual cuts.
3. Align:

```bash
node <skill-dir>/scripts/voice.mjs align --script <output-dir>/script.txt --out-dir <output-dir>/voice
```

## Outputs

- `voice/voice.wav`: 48 kHz mono, loudness-normalized narration.
- `voice/words.json`: `[{ id, text, start, end, scene }]`. Words are the script's own spelling (for captions), timed to the audio.
- `voice/timing.json`: `{ duration, scenes: [{ id, start, end, duration, speechStart, speechEnd, text }] }`. **Scene windows for the composition.** Cuts land ~0.1s before the first word of the next scene.

## Check the result

- `duration` within ±15% of the target length. Too long → cut words in `script.txt` and re-run. Too short → fine if the story is complete; do not pad.
- `matchRatio` ≥ 0.75. Lower means the audio diverged from the script (a mispronounced name, a number read differently). Listen/inspect, then fix spelling in the script (e.g. write the name phonetically **only** in the TTS input, not the caption; simplest is to rephrase) and re-run.
- Any scene shorter than ~1.2s: merge it with a neighbor in the storyboard (keep the words; just one visual across both).
- Update `reel-plan.md` with the real durations.

## `--no-voice`

Write `voice/timing.json` yourself with the same shape (`duration`, `scenes[].start/end`), using reading-time rules: on-screen text holds ≥ 0.3s per word plus ~0.6s for the entrance. No `words.json`; the composition shows on-screen text cards instead of captions.

## Gate

`voice/timing.json` exists, every scene has `start`/`end`, the total is within ±15% of target (or the user accepted it), and `matchRatio` ≥ 0.75 or the mismatch is understood.

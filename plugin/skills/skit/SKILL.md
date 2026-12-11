---
name: skit
description: Turn a premise into a 9:16 animated stick-figure comedy skit — two cartoon characters on bar stools in a flat vector set, a pinned "POV:" line on top, small italic subtitles, hard cuts between a two-shot and close-ups, lip-synced voices. Use when someone says "/skit", "make a skit about…", "POV reel", "stick figure / cartoon dialogue video", or shares a reference like the anima.honey reels. Not for explainers with footage (use /reel) or the two-presenter explainer format (/duo).
---

# /skit — two-character cartoon comedy

The format (from `reference/saasflash/anima.honey_*.mp4`): one joke, told as a conversation. There's no
footage, graphics or narrator. The whole frame is a drawn set, and the camera cuts to whoever is talking.

Output goes to `reel-output/<slug>-skit-<timestamp>/` (or the root `channels/REEL.md` names, when it exists, else the plugin's `PACK.md`). The pieces are:
- **Voice + lip-sync** come from `/duo` (`skills/duo/scripts/dialogue-voice.mjs`, `mouth.mjs`), used as they are. Don't edit `/duo` for skit needs.
- **Characters**: `scripts/lib/characters.mjs`. Generated SVG stick figures (hair: `messy | ponytail | quiff`, plus hairColor, skin, shirt, lashes, collar).
- **Sets**: `scripts/lib/scenes.mjs`. Flat vector 1080×1920 worlds (`cafe`). A new set must keep the shared seat geometry.
- **Rig**: `assets/rig/skit-rig.js`. Mouths, blinks, head bobs, listener nods, arm gestures (`present | beat | point | shrug`), moods (`smug` = shades, `confused`, `nervous` = sweat drop, `surprised`, `laugh`). Every part is loop-safe.
- **Builder**: `scripts/build.mjs`. Reads `skit.json` and writes `composition/index.html` (camera cuts, captions, POV card).

## Workflow

1. **Premise.** If you are choosing the topic, first offer 2–4 premises (a POV line and the final twist for each) and wait for a pick.
2. **Script** → `script.txt`, in /duo format (`[s1] A: …`, `[s2] B: …`, no prefix = same speaker). Rules:
   - **15s ≈ 40 words; 60s ≈ 150.** Keep lines short and spoken ("Fifty bucks a month."), 1–12 words each.
   - Structure: an innocent opener → a straight question → an absurd answer delivered as fact → escalate → a **twist that flips it onto the other character** (or a deadpan non-sequitur). The last line must land on its final word.
   - Use one leading `[tag]` per line only where the delivery matters (`[proudly]`, `[confused]`, `[nervous]`). eleven_v3 performs it, and the rig turns it into a face. Avoid `[pause]` (~1.2s).
   - A sits left, B sits right. The opener is usually the straight one.
3. **Cast** → `cast.json` (voices). Verified ElevenLabs voices on this account: Liam `TX3LPaxmHKxFdv7VOQHJ`, Jessica `cgSgspJ2msm6clMCkdW9`, Matilda `XrExE9yKIg1WjnnlVkGX`. Kokoro is the fallback.
4. **Voice**: `node skills/duo/scripts/dialogue-voice.mjs synth --script script.txt --out-dir voice --cast cast.json --gap 0.2`
   - If it runs long, use `atempo` (≤1.15× reads fine for comedy) and divide every start/end/duration in `words/timing/turns.json` by the factor. Keep `*.orig.*` copies.
5. **Lip-sync**: `node skills/duo/scripts/mouth.mjs --voice voice`
6. **skit.json** (full field docs are at the top of `scripts/build.mjs`):
   ```json
   { "pov": "POV: You finally figured out how gym memberships work 💀", "scene": "cafe",
     "cast": { "A": { "look": { "hair": "messy", "shirt": "#2f6b64" } }, "B": { "look": { "hair": "ponytail", "hairColor": "#b24a2a", "lashes": true, "collar": false } } },
     "shots": { "s1": "wide", "s7@twelve": "B" },
     "moods": [{ "speaker": "A", "from": "s4", "to": "s7", "tag": "smug" }, { "speaker": "B", "from": "s8", "to": "end", "tag": "nervous" }],
     "gestures": { "s4": "none" }, "tail": { "seconds": 1.0, "shot": "wide" } }
   ```
   - Open on the **wide** shot. By default every speaker change cuts to that speaker's close-up.
   - Add one or two **reaction cuts** to the listener on the key word of the absurd line (`"s7@twelve": "B"`). This is where the laugh is.
   - End on a short silent **wide tail** where both reactions are visible (smug vs. sweating). It then loops back to frame 0.
7. **Build + check**: `node skills/skit/scripts/build.mjs --project <dir>`, then in `composition/`: `npx hyperframes check` and `npx hyperframes snapshot --at <one time per shot>`. Look at the snapshots, especially the faces on reaction cuts and the captions.
8. **Render + deliver**: `npx hyperframes render -o render.mp4` (a 16s skit renders in ~20s), then `node skills/reel/scripts/deliver.mjs --render composition/render.mp4 --out-dir <dir> --cover-at 0`.

## Look rules (from the reference)
- **POV card:** white rounded box at the top with bold black text and one emoji. It stays on screen the whole time.
- **Subtitles:** white semibold italic with a dark outline, at ~72% height, a whole phrase at a time (≤7 words). Don't highlight individual words.
- **Cuts:** hard cuts only, with a barely visible push-in inside each shot. Don't use transitions or on-screen names.
- **Faces carry the joke.** Every punchline needs a visible reaction: shades, sweat, wide eyes.

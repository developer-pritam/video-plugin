# Benchmark topics

One topic per core format. Run each after any change to the skill and compare against its pass criteria.

| Folder | Invocation | Format / tone |
|---|---|---|
| `why-is-the-sky-blue/` | `/reel why is the sky blue` | explainer / curious |
| `great-emu-war/` | `/reel the great emu war --format story --tone deadpan --length 35` | story / deadpan |
| `sleep-habits/` | `/reel 4 science-backed habits that fix your sleep --format listicle --tone punchy` | listicle / punchy |

Universal pass criteria (every topic):
- `reel.mp4` is 1080×1920, 30 fps, within ±15% of the target length; `frame0Psnr` ≥ 30.
- Hook text readable at frame 0 with sound off.
- Every spoken fact appears in `research.md` with a source URL.
- Every asset in `media/credits.json` has a license; no NC/ND; ≤ 2 AI shots.
- `npx hyperframes check` passed; captions match the voice; no text outside the safe zone.

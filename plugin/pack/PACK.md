# Reel Studio pack

This plugin was installed by the Reel Studio agent on a computer linked to a workspace. Read this before Step 0 of /reel (and /duo, /skit). It replaces a `channels/REEL.md`.

## Settings

Everything arrives in the environment; there is no `.env` to write.

- `STUDIO_URL`, `STUDIO_TOKEN`: the workspace's Reel Studio and this computer's token.
- `ELEVENLABS_API_BASE`, `ELEVENLABS_API_KEY`: voice and sound effects go through Reel Studio, which counts them against the workspace's monthly allowance. A 402 means the allowance is used up: say so and stop; do not retry.
- `REEL_BRAND_ROOT`: where the workspace's brand kits are, one folder per channel, pulled fresh before each chat turn.

Stock, archive and map sources that need their own key (Pexels, Pixabay, Mapbox, fal) work only if the person has put that key in `~/.config/reel/env`. `node ${CLAUDE_PLUGIN_ROOT}/skills/reel/scripts/doctor.mjs` says what is available; build from what is.

## Channels and brand kits

A channel is a brand: its slug is the folder name under `$REEL_BRAND_ROOT` (for example `ch_ab12cd34ef56`), holding `tokens.json` (colours, fonts, voice, closer, layout zones) and `brand.md` (who watches, tone, openers, do and don't).

- `node ${CLAUDE_PLUGIN_ROOT}/skills/reel/scripts/lib/brand.mjs show` prints the resolved brand, or lists the slugs when there are several.
- With several channels and none named in the request, ask which one before Step 1, by the channel's name (`name` in tokens.json), not its slug.
- Pass `--brand <slug>` to every script that takes it (voice, deliver, thumbnail, upload, insights).
- No kit at all: tell the person to create the channel's brand kit on the Brand page of Reel Studio, and stop.

## Output

Write each run to `./<slug>/output/<folder>/` under the working directory.

## Workflow additions

- **Step 0:** `brand.mjs show --brand <slug>`, then read `$REEL_BRAND_ROOT/<slug>/brand.md`.
- **Step 2:** `node ${CLAUDE_PLUGIN_ROOT}/pack/scripts/insights.mjs --posted --brand <slug> --out build/insights.json` for how past videos did and the medians to beat. A new channel has none; carry on without.
- **Step 3:** the voice comes from the kit (`tokens.voice.id`); `voice.mjs --brand <slug>` uses it unless `--voice` overrides. When the kit names no voice id, voice.mjs falls back to its default.
- **Step 4:** `brand.mjs css --brand <slug>` gives the CSS variables; `brand.mjs copy --to <composition>` places the logo and fonts when the kit has them. The kit's fonts are Google Fonts: load them by family name.
- **Step 7:** `node ${CLAUDE_PLUGIN_ROOT}/pack/scripts/upload.mjs push --dir <output folder>` sends the finished video to the workspace's Library. Give its page in your answer: `$STUDIO_URL/reels/<folder-name>`. Don't post to YouTube, Instagram or TikTok from here; that happens on the reel's page.

## Memory

This workspace's memory is shared between its computers and shown on Reel Studio's Memory page. It syncs by itself at the start and end of a session; write memories as usual.

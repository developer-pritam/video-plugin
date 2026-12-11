# Comment → DM reels

A reel that ends on **"Comment GUIDE and I'll send it to you"**. The automation is decided while scripting and saved with the reel, so nothing has to be set up after posting: once the Instagram post is up and Reel Studio links it to the reel, the rule is live.

Use this only when the user asks for a comment-for-link / comment-for-DM video, or the topic promises a thing worth sending (a repo, a guide, a tool list, a template). Never invent the link: the user gives it, or the research found the official page.

## What gets decided at script time

| Field | What | Rule |
|---|---|---|
| `keyword` | the word they comment | one short word, written in capitals in the script and caption (`GUIDE`, `REPO`, `PROMPTS`); unique to this video; comma-separate a second spelling only if people will obviously use it (`REPO, GITHUB`) |
| `message` | the DM with what they asked for | one or two plain lines; names the thing; no hashtags; ≤ 640 characters with a link |
| `link` + `button` | the thing itself | https only; the button label says what opens (`Github`, `Open guide`), ≤ 20 characters |
| `followGate` | followers only | on by default: non-followers are asked to follow first, then get it |
| `opener`, `followAsk`, `sendLabel`, `followedLabel` | the in-between DMs and their buttons | leave out to use the defaults below |
| `reply` | public reply under the comment | optional; 2–3 short variants ("Sent! Check your DMs 📩") so they don't look copy-pasted |

The DMs people see, with the follow gate (Studio's defaults):

1. **Opener** (private reply to their comment): "Hey @{username}, thanks for the comment! Tap below and I'll send you the link 👇" · button **Send me the link**
2. Not following yet: "Nearly there! The link is for my followers ✨ Follow @{account}, tap "Following", and I'll send it right away." · button **Following**
3. Following: the `message` · button `button` → `link`

`{username}` (the commenter) and `{account}` (the Instagram account) are filled in.

## In the script and caption

- The ask lands at the end, inside the end card: "Comment **GUIDE** and I'll send it to you." Then the usual close. Never in the hook.
- **Optional second ask, right before the payoff the hook promised** (listicles with a teased best item): "Comment **GUIDE** for the cheat sheet, and save this." Viewers who stayed for the payoff hear it while they wait. Keep it ≤ 3 s, with the keyword on screen as a sticker over the dimmed scene; then the payoff lands immediately.
- The video must stand on its own. The DM brings the extra thing (the repo, the full list), never the payoff the video promised.
- The keyword is on screen in the end card exactly as spelled in `keyword`.
- The Instagram caption (youtube.txt → INSTAGRAM section) includes "Comment GUIDE and I'll DM you the link." YouTube can't DM, so the YouTube description gives the link directly instead.

## Writing the file

```bash
node <skill-dir>/scripts/comment-dm.mjs --dir <output-dir> --keyword GUIDE \
  --message "Here's the full guide 👇" --link https://example.com/guide --button "Open guide" \
  --reply "Sent! Check your DMs 📩|Just sent it to your DMs 👀"
```

It writes `<output-dir>/comment-dm.json` (next to the video, it's part of what gets posted) and warns when `script.txt` or `youtube.txt` doesn't say the keyword yet. Before delivery, `--check` must report `ok: true`.

Add `--no-follow-gate` only when the user wants everyone to get it.

## After delivery

Upload to Reel Studio as usual; the file goes with the reel. When the reel is posted on Instagram, Studio links the post to the reel (by caption, or directly when posted from Studio) and makes the rule within about 10 minutes. It shows on Studio's Comments page as "from reel", where it can be turned off. Re-uploading an edited `comment-dm.json` updates the live rule.

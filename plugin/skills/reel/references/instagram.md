# Instagram Reels specs and packaging

Also valid for TikTok and YouTube Shorts (same 9:16 canvas; their UI overlays are similar).

## Video spec

| Property | Value |
|---|---|
| Canvas | 1080×1920 (9:16) |
| Frame rate | 30 fps |
| Codec | H.264, yuv420p, `+faststart`; AAC 48 kHz stereo |
| Loudness | ≈ −14 LUFS integrated, true peak ≤ −1.5 dBTP (`deliver.mjs` normalizes) |
| Length | Instagram allows up to 3 minutes; aim for **20–45s** for topic reels, 60s max unless the story truly needs it |

## Safe zones (1080×1920)

Instagram's UI covers the edges: the header at the top; username, caption, audio label at the bottom; like/comment/share buttons down the right side. Published guides disagree by a few dozen pixels, so /reel uses a conservative zone:

```
x: 0 ─────────────────────────────── 1080
┌──────────────────────────────────────┐ y=0
│  top 250px: no text                   │
├──────────────────────────────────────┤ y=250
│                                ┊ right│
│   TITLE-SAFE AREA              ┊ 140px│
│   x 60–940, y 250–1470         ┊ no   │
│                                ┊ text │
│   caption band: y 1150–1450    ┊      │
├──────────────────────────────────────┤ y=1470
│  bottom 450px: no text                │
└──────────────────────────────────────┘ y=1920
```

- Hook text, labels, numbers, and captions stay inside x 60–940, y 250–1470.
- Full-bleed imagery and footage should still fill the whole 1080×1920 frame; only text and key details (faces, the object being discussed) must respect the zone.
- Captions sit in the caption band (y ≈ 1150–1450). For `punchy`, captions may sit higher (y ≈ 900–1150). Keep labels out of the caption band.

## Cover

- The cover is **frame 0**: the establishing card (kicker, topic, promise over the hero photo). `deliver.mjs --cover-at 0` writes it as `cover.jpg`, so the opening frame, every platform's auto-thumbnail, and the uploaded cover are one image.
- The profile grid crops the cover to **3:4 (center 1080×1440, y 240–1680)**. Everything on the card sits inside that crop. Check `cover-grid.jpg`.
- In the app: "Edit cover" → "Add from camera roll" → `cover.jpg`.
- Design rules, and the separate YouTube thumbnails, are in `thumbnails.md`.

## Audio strategy

- Instagram's trending audio can only be added inside the app. `reel-no-music.mp4` (voice + SFX only) is for that: upload it and pick a trending track at low volume under the voice.
- `reel.mp4` has music already mixed and ducked under the voice (royalty-free/catalog music only).
- Never mix copyrighted commercial music into the file. Instagram mutes or blocks it.

## caption.txt

```
[Hook line — ≤ 125 characters, visible before "more"; not the same words as the on-screen hook]

[2–3 short lines of value: the fact, the why, the takeaway]

[Question or CTA that invites comments: "Which one did you not know?" / "Follow for one weird history story a day."]

Sources: [short source list, or "in comments"]
Credits: [required attributions from credits.json, e.g. "Photo: Wikimedia Commons / John Doe, CC BY-SA 4.0 · Map © Mapbox © OpenStreetMap"]

#[topic] #[subtopic] #[format-tag] (3–5 specific hashtags; no hashtag walls)
```

- Write like a person: no "🚀 Dive into…", no emoji walls. One or two emoji at most, if the tone allows.
- Mark AI-generated shots if any were used ("Some illustrations are AI-generated."). Instagram may also apply its own AI label.
- Accessibility: also write a one-sentence **alt text** at the end of `caption.txt` under `Alt text:` for the Advanced Settings field.

## Posting checklist (tell the user)

1. Upload `reel.mp4` (or `reel-no-music.mp4` + a trending track in-app).
2. Set `cover.jpg` as the cover (it is the opening title card); check the grid crop.
3. Paste `caption.txt`; add alt text in Advanced Settings.
4. Keep `sources.md` handy for replies ("source?").

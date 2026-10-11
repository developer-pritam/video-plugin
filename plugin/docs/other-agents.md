# Using /reel with other AI coding agents

Agents with native Agent Skills discovery (Claude Code, Codex CLI, opencode, Google Antigravity) find the skill through the symlinks in this repo or via `npx skills add`. For agents without skill discovery (Cursor, Aider, any LLM with custom instructions):

1. **Paste** the contents of [`skills/reel/SKILL.md`](../skills/reel/SKILL.md) into the agent's custom instructions, or
2. **Point** the agent at `path/to/skills/reel/SKILL.md` if it can load instruction files, or
3. **Copy** the folder: `cp -r skills/reel/ ~/.your-agent/skills/reel/`.

The agent must be able to run shell commands (the scripts in `skills/reel/scripts/`) and read images (to review media previews and snapshots).

Also install the Hyperframes companion skills (`npx hyperframes skills update`); /reel's compose step loads `hyperframes-core`, `hyperframes-animation`, `hyperframes-creative`, `hyperframes-keyframes`, `hyperframes-cli`, and `hyperframes-audio`.

## Prerequisites

- Node.js 22+, FFmpeg on `PATH`, Hyperframes CLI (`npx -y hyperframes doctor`)
- Optional: Kokoro venv for the free local voice, API keys in `~/.config/reel/env` (see the README)

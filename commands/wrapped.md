---
description: Make your Claude Wrapped, a silly story-style recap of your year with Claude Code, with a shareable image at the end
argument-hint: "[--name YourName] [--deep] [--year 2026] [--tool codex] [--tool claude,codex]"
---

# Claude Wrapped

Make the user's Claude Wrapped by running the bundled script. It reads their local Claude Code history, counts things, and writes a single HTML page. Nothing is uploaded anywhere.

1. Tell the user, in one line: "Making your Claude Wrapped from your local Claude Code history. Nothing leaves your computer. This takes about a minute." If they asked for another assistant, name that one instead (a Codex Wrapped from their Codex history), not Claude. If they asked for several added up, name them all (a Claude and Codex Wrapped from both histories).

2. Run this, passing along any arguments the user gave ($ARGUMENTS). Write the page into a `wrapped` folder in their home folder so it isn't dropped inside whatever project they're in:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/bin/claude-wrapped.mjs" --out "$HOME/wrapped/" $ARGUMENTS
   ```

   Keep the slash at the end: it tells the script `--out` is a folder, and the script names the page after the assistant (`claude-wrapped-2026.html`, `codex-wrapped-2026.html`...). On Windows PowerShell, use `$env:USERPROFILE\wrapped\` instead. The script opens the page in the browser when it's done; it can take a minute or two on big histories, so give it a generous timeout.

3. When it finishes, tell the user their archetype and the headline numbers from the script's output, and where the page was saved. Mention that the last card has buttons to download or copy the shareable image, and that "Share page & video" there lets them pick which cards friends see (personal ones start unticked), then save a share copy of the page or a short upright video for stories. Both are made on their computer; nothing is uploaded.

4. If the script printed the "Heads up" note about deleted logs, pass it on in plain words: Claude Code deletes session logs after 30 days by default, so the oldest months were pieced together from other traces. Offer `--deep` if they didn't use it. Then ask whether they'd like Claude Code to keep its logs from now on, so next year's wrapped has the whole year. Only if they say yes, run the same command again with `--keep-logs` added. That sets `"cleanupPeriodDays": 99999` in `~/.claude/settings.json` and saves a copy of the old file. Don't change their settings without asking.

Options the script understands:
- `--name <name>`: put their name on the page and image
- `--deep`: also check when files changed in their Claude project folders to fill in days whose logs were deleted (slower)
- `--year <yyyy>`: wrap a different year
- `--no-git`: skip reading git history
- `--tool <name>`: make the same story from another assistant's logs: `codex`, or experimentally `gemini`, `copilot`, `opencode`, `qwen`, `cursor` or `continue`. Use it if the user asks for one of those. `--tool all` makes a separate wrapped for each assistant they have logs for, each named after its assistant. Name several, comma-separated (`--tool claude,codex`), to add them up into one wrapped named after all of them; use that if the user wants their total across assistants. If the script says it also found logs from other assistants, offer both: separate pages (`--tool all`) or one page that adds them up (`--combine`). Experimental ones may get some numbers wrong; the script says so, and you should pass that on.
- `--combine`: add up every assistant they have logs for into one wrapped
- `--claude-dir <folder>`: also read Claude Code logs from another config folder, if the user keeps a second Claude account in its own folder (`CLAUDE_CONFIG_DIR`). Folders in the home folder named like `.claude-work` are read anyway, and the script lists every folder it read.
- `--keep-logs`: also stop Claude Code deleting old session logs (only when the user has said yes)

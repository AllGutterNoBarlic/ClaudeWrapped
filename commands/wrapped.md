---
description: Make your Claude Wrapped, a silly story-style recap of your year with Claude Code, with a shareable image at the end
argument-hint: "[--name YourName] [--deep] [--year 2026]"
---

# Claude Wrapped

Make the user's Claude Wrapped by running the bundled script. It reads their local Claude Code history, counts things, and writes a single HTML page. Nothing is uploaded anywhere.

1. Tell the user, in one line: "Making your Claude Wrapped from your local Claude Code history. Nothing leaves your computer. This takes about a minute."

2. Run this, passing along any arguments the user gave ($ARGUMENTS). Write the page to their home folder so it isn't dropped inside whatever project they're in:

   ```
   node "${CLAUDE_PLUGIN_ROOT}/bin/claude-wrapped.mjs" --out "$HOME/claude-wrapped/claude-wrapped-<year>.html" $ARGUMENTS
   ```

   Use the current year for `<year>` unless the user passed `--year`. On Windows PowerShell, use `$env:USERPROFILE` instead of `$HOME`. The script opens the page in the browser when it's done; it can take a minute or two on big histories, so give it a generous timeout.

3. When it finishes, tell the user their archetype and the headline numbers from the script's output, and where the page was saved. Mention that the last card has buttons to download or copy the shareable image, and that "Share page & video" there lets them pick which cards friends see (personal ones start unticked), then save a share copy of the page or a short upright video for stories. Both are made on their computer; nothing is uploaded.

4. If the script printed the "Heads up" note about deleted logs, pass it on in plain words: Claude Code deletes session logs after 30 days by default, and adding `"cleanupPeriodDays": 99999` to `~/.claude/settings.json` keeps them for next year. Offer `--deep` if they didn't use it. Don't change their settings unless they ask.

Options the script understands:
- `--name <name>`: put their name on the page and image
- `--deep`: also check when files changed in their Claude project folders to fill in days whose logs were deleted (slower)
- `--year <yyyy>`: wrap a different year
- `--no-git`: skip reading git history

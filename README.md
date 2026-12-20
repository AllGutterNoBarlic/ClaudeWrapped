# ClaudeWrapped

Your year with Claude Code, wrapped. A silly, story-style recap of everything you and Claude got up to, ending with an image (or a short video) you can share.

It runs entirely on your computer. It reads your local Claude Code history, counts things, and writes one HTML file. Nothing is uploaded, and there's no server, so nobody (including whoever made this tool) ever sees your data. You decide what, if anything, leaves your computer.

It also works with Codex, and experimentally with Gemini CLI, Copilot CLI, opencode, Qwen Code, Cursor and Continue (see [Other assistants](#other-assistants)).

An unofficial fan project, not made by or affiliated with Anthropic.

<p align="center">
  <img src="docs/preview.webp" width="270" alt="A Claude Wrapped video playing through its cards: hours together, peak hour, the API bill, the biggest and smallest projects, famous last words, the Night Owl personality and the share image">
</p>
<p align="center"><sub>Everything here is made from invented demo data. <a href="https://github.com/AllGutterNoBarlic/ClaudeWrapped/releases/download/v0.2.0/claude-wrapped-demo.mp4">Download the full 42-second video</a> (MP4, 16 MB), or <a href="https://github.com/AllGutterNoBarlic/ClaudeWrapped/releases/download/v0.2.0/codex-wrapped-demo.mp4">the Codex one</a> (39 seconds, 14 MB).</sub></p>

## Make yours

You need [Node.js](https://nodejs.org) 18 or newer and some Claude Code history.

```sh
npx github:AllGutterNoBarlic/ClaudeWrapped --name "Your Name"
```

Or download it and run it yourself:

```sh
git clone https://github.com/AllGutterNoBarlic/ClaudeWrapped
cd ClaudeWrapped
node bin/claude-wrapped.mjs --name "Your Name"
```

The page opens in your browser when it's done. Click or use the arrow keys to move through the cards. The last card has your shareable image, with buttons to download or copy it, and **Share page & video** for sending the whole story (see [Sharing](#sharing)).

### Or ask Claude Code

Paste this into a Claude Code session, and Claude runs it for you:

```
Make my Claude Wrapped: run npx -y github:AllGutterNoBarlic/ClaudeWrapped --out ~/wrapped/ and tell me what it says. It can take a few minutes.
```

Claude asks before running it, since it downloads the tool from GitHub. `--out ~/wrapped/` saves the page in a `wrapped` folder in your home folder instead of the project you have open. You can also type it yourself with a `!` in front (`! npx -y github:AllGutterNoBarlic/ClaudeWrapped`), which runs it straight away. If you use Codex too, add `--tool claude,codex` for one wrapped that adds up both. Two Claude accounts you switch between with `/login` are already in it; for one kept in its own folder, see [Two Claude accounts](#two-claude-accounts). On a big history it takes a few minutes, longer than the 2 minutes Claude Code waits for a command by default, so it's best run in the background or with a longer timeout.

### Or as a Claude Code plugin

```
/plugin marketplace add AllGutterNoBarlic/ClaudeWrapped
/plugin install claude-wrapped
/claude-wrapped:wrapped
```

The plugin does the same thing with a few extras: Claude tells you your personality and headline numbers, points you to the share buttons, and asks whether you'd like Claude Code to keep its logs for next year.

## Options

| Option | What it does |
|---|---|
| `--name <name>` | Puts your name on the page and the share image |
| `--deep` | Also checks when files changed in your Claude project folders, to fill in days whose session logs were deleted. Slower. |
| `--year <yyyy>` | Wraps a different year (default: this year) |
| `--tool <name>` | Reads another assistant's logs instead: `codex`, `gemini`, `copilot`, `opencode`, `qwen`, `cursor` or `continue`. `all` makes a separate wrapped for every assistant you have logs for. Name several, like `claude,codex`, to add them up into one wrapped (see [Other assistants](#other-assistants)). |
| `--combine` | Adds up every assistant you have logs for into one wrapped |
| `--claude-dir <folder>` | Also reads Claude Code logs from this folder, for a second account kept in its own config folder (see [Two Claude accounts](#two-claude-accounts)). Use it more than once for more folders. |
| `--keep-logs` | Also sets Claude Code to stop deleting old session logs, so next year's wrapped covers the whole year (see [below](#where-the-numbers-come-from)) |
| `--out <file>` | Where to write the page (default: `./claude-wrapped-<year>.html`, or `./codex-wrapped-<year>.html` and so on). A folder works too. |
| `--no-git` | Doesn't read git history |
| `--json <file>` | Also saves the computed stats as JSON |
| `--no-open` | Doesn't open the page when done |
| `--demo` | Makes a page from fake data, for previews. With `--tool codex` (or another), the demo is about that assistant instead. |
| `--share` | Makes a share copy instead, without the personal cards (see [Sharing](#sharing)) |
| `--show <cards>` | With `--share`, puts personal cards back in, comma-separated |
| `--no-folders` | Doesn't add up how big your project folders are |
| `--hide <cards>` | With `--share`, also leaves out these cards, comma-separated. `name` leaves out your name. Run `--help` for the card names. |

## Other assistants

ClaudeWrapped can read other coding assistants' local logs too, and makes the same story about them (a Codex Wrapped, a Gemini Wrapped...). Pick one with `--tool`:

```sh
npx github:AllGutterNoBarlic/ClaudeWrapped --tool codex
```

Each one is its own wrapped, named after its assistant: the page, the share image, the video and the files all say "Codex Wrapped", not Claude, and it wears that assistant's colors where Claude's has Claude's orange. If you use several, `--tool all` makes a separate wrapped for each one you have logs for, side by side in one folder:

```sh
npx github:AllGutterNoBarlic/ClaudeWrapped --tool all --out wrapped/
```

That writes `wrapped/claude-wrapped-2026.html`, `wrapped/codex-wrapped-2026.html` and so on. To see one first, the [Codex demo video](https://github.com/AllGutterNoBarlic/ClaudeWrapped/releases/download/v0.2.0/codex-wrapped-demo.mp4) is the same invented person's year with Codex. Without `--tool`, it wraps Claude Code, or whichever assistant you have the most logs for if you don't use Claude Code.

### All of them in one

To add them up instead, name them together. `--combine` does the same for every assistant you have logs for.

```sh
npx github:AllGutterNoBarlic/ClaudeWrapped --tool claude,codex
```

That makes one "Claude + Codex Wrapped" with every prompt, hour, token and commit from both, in sentences like "You sent Claude and Codex 1,234 messages". Days and projects you used both on count once. It wears the first assistant's colors and the second one's on the code card, so Claude's orange opens it and Codex's navy and lavender show up later. Experimental readers still say so on the page. If one you name has no logs on this computer, it's left out, and the run says where it looked.

| `--tool` | Reads | Status |
|---|---|---|
| `codex` | Codex CLI, IDE extension and desktop app: `~/.codex/sessions` | Tested on real logs |
| `gemini` | Gemini CLI: `~/.gemini/tmp/*/chats` | Experimental: written from Gemini CLI's source code, not tried on real logs yet |
| `copilot` | GitHub Copilot CLI: `~/.copilot/session-state` | Experimental: written from the published event format, not tried on real logs yet |
| `opencode` | opencode: `~/.local/share/opencode` | Experimental: written from opencode's source code, not tried on real logs yet |
| `qwen` | Qwen Code: `~/.qwen/projects/*/chats` | Experimental: tried on a few short chats |
| `cursor` | Cursor's agent chats, from Cursor's own database | Experimental: tried on one short chat. Cursor doesn't save token counts locally, so the token cards stay empty. |
| `continue` | Continue for VS Code and JetBrains: `~/.continue/sessions` | Experimental: tried on a few short chats. Continue doesn't save message times, so they're pieced together from its usage log. |

"Experimental" means some numbers may be off or missing, and the page says so on its first and last cards. If one of them gets something wrong for you, an [issue](https://github.com/AllGutterNoBarlic/ClaudeWrapped/issues) with the numbers that look off (not your logs) helps a lot.

A few things differ from Claude Code:

- **The bill card is Claude Code only.** It prices tokens with Claude's API prices and compares them with Anthropic's published Claude Code spending, and there's nothing like that to compare against for the others. In a wrapped that adds Claude up with others, it prices only the Claude models.
- **Commits** count when the assistant ran `git commit` itself or the commit message credits it (`Co-Authored-By: Codex` and so on).
- **Prompts** are what was typed into the assistant's chat. Codex counts messages queued into it as yours, including ones sent by another program.
- **Old logs:** Codex, Copilot CLI, opencode, Qwen Code, Cursor and Continue keep their logs until you delete them. Gemini CLI deletes sessions 30 days after you last used them; to keep them, add `"general": { "sessionRetention": { "enabled": false } }` to `~/.gemini/settings.json`.
- Cursor and opencode keep their chats in a database, and reading it needs Node.js 22.13 or newer.

## What's in it

Each card leads with one big number, chart or quote. Tap the button at the bottom of a card to see the rest of its stats.

<p align="center">
  <img src="docs/cards/intro.jpg" width="190" alt="The first card: Demo, your year with Claude was a lot. 2026">
  <img src="docs/cards/clock.jpg" width="190" alt="The clock card: a bar chart of prompts by hour, peaking at 10 PM">
  <img src="docs/cards/bill.jpg" width="190" alt="The bill card: a receipt for $7,235 at API prices, stamped Top 10%">
  <img src="docs/cards/extremes.jpg" width="190" alt="The heavyweights card: GooseKart at 21 GB, StickyNotes at 3.4 KB">
</p>
<p align="center">
  <img src="docs/cards/files.jpg" width="190" alt="The files card: 61 GB of project folders, counted in DVDs">
  <img src="docs/cards/lastwords.jpg" width="190" alt="Famous last words: Claude said This should work now 412 times, you said still not working 190 times">
  <img src="docs/cards/archetype.jpg" width="190" alt="The personality card: you are a Night Owl">
  <img src="docs/cards/share.jpg" width="190" alt="The last card: the share image, with buttons to save, copy, customize and share">
</p>

- **The texts:** how many prompts you sent (only ones you typed, not automatic messages), sessions, active days, projects
- **Time served:** hours together, measured in Shreks and in full-time jobs (2,080 hours a year)
- **The clock:** prompts by hour, your peak hour, the latest you've ever been up prompting
- **Every single day:** a calendar heatmap, how many of the days since you started had Claude in them ("2 of every 3 days"), your longest and current streaks, your busiest day
- **Suspicious timestamps:** your most unhinged hour, prompts sent at 11:11, 4:20 and 3:33, holidays you spent with Claude, how many full moons you were online for, Friday the 13th
- **Tokens:** total tokens, how many *War and Peace*s Claude wrote you, how much was Claude re-reading, how long it spent thinking
- **The bill:** what your tokens would have cost at Claude API prices, as a receipt with your top models, and how that compares to what Anthropic says developers spend (see [How the bill works](#how-the-bill-works))
- **In other units:** your tokens as tonnes of rice (and blue whales), your hours as a walk around the Earth, everything Claude wrote you read out loud, your prompts as tweets
- **The lineup:** which Claude models answered you
- **Claude's toolbelt:** tool calls, its favorite shell command and git move, how many times it `cd`'d
- **The danger zone:** `rm -rf`s, force pushes, hard resets, processes killed, packages installed, print statements, TODOs left behind, files named like `final_v2`, your favorite localhost port
- **The code:** lines Claude typed (and how tall the printout would be), languages, your most-edited file
- **The files:** how big your project folders are, builds and packaged games included (as a pile of floppies, CDs or DVDs), what's taking up the space, your biggest project, and how many files Claude made from scratch
- **Shipped:** commits, lines of code, your biggest commit, your favorite commit word, commits after midnight
- **The projects:** project count, your recurring theme (it noticed the geese), top projects, a timeline of new projects
- **You, as a prompter:** your catchphrase, pleases and thank-yous, swears (censored), ALL-CAPS prompts, interruptions, screenshots pasted
- **Unfiltered you:** what you call Claude ("bro"?), "why" prompts, times you said you were tired, your most-mentioned food, "love it" vs "hate it", your most stretched-out word ("sooooo"), your usual reply time, the longest you left Claude on read, your longest break
- **Claude's catchphrases:** "You're absolutely right!", "Let me…", apologies, how often its context filled up
- **Famous last words:** how often Claude said "This should work now" (next to how often you said "still not working"), "Found it!", exclamation marks (Claude vs you), its favorite emoji
- **Personal records:** most tool calls in a row without a word from you, its longest reply, its longest think, the biggest file it wrote in one go, screenshots, pop quizzes, its most-visited website, and something it looked up for you
- **Your Claude personality:** one archetype plus a few badges
- **Share it:** a 1080×1350 image to save or copy. **Simple** (the default) shows your personality, your hourly chart and three numbers. **All stats** packs in more. Under Customize you can add a weird fact, your catchphrase or your project theme. **Share page & video** makes a copy of the whole page to send, or a video of it.

### Archetypes

The first one that fits is yours. The next few become badges.

| | Archetype | You get it when |
|---|---|---|
| 🦉 | Night Owl | 35%+ of prompts between 10pm and 5am |
| 🐓 | Early Bird | 30%+ of prompts between 5am and 9am |
| 📋 | Middle Manager | 100+ sub-agents sent out |
| 🧪 | Mad Scientist | 20+ projects |
| 👺 | Commit Goblin | 200+ commits, about 4+ per active day |
| 🧑‍🍳 | Yes Chef | 15%+ of prompts are basically "yes" |
| 🧼 | Potty Mouth | 2+ swears per 100 prompts |
| 👑 | Polite Royalty | 10+ pleases and thank-yous per 100 prompts |
| 🏃 | Marathoner | average session of 3+ hours |
| ⚡ | Speedrunner | average session under 20 minutes, 50+ sessions |
| 🪳 | Bug Exterminator | 30%+ of prompts are about bugs |
| 🔥 | Streak Freak | 21+ days in a row |
| 🛡️ | Weekend Warrior | 40%+ of prompts on weekends |
| 🧨 | Chaos Gremlin | 100+ `rm -rf`s, force pushes and hard resets |
| 🚂 | Token Furnace | 1 billion+ tokens |
| 🎧 | Vibe Coder | none of the above |

## Where the numbers come from

- **Session logs** in `~/.claude/projects` (including sub-agent logs), and the Claude desktop app's Cowork sessions. Messages copied into resumed or forked sessions are only counted once.
- **Git history** in every folder Claude Code has worked in. A commit counts if Claude made it (it's in a session log) or it's credited to Claude (`Co-Authored-By: Claude`). Lines of code skip lockfiles, minified and vendored files, and any single file with more than 5,000 lines changed in one commit (usually generated data).
- **Other traces:** leftover file-edit backups (`~/.claude/file-history`), the desktop app's session records, `.claude/` folders and `CLAUDE.md` files in your projects, and, with `--deep`, when files changed in those project folders.

**Why the other traces matter:** Claude Code deletes a session's log 30 days after it goes quiet, unless you change `cleanupPeriodDays`. Without them, a December wrapped would mostly cover November. Prompts, tokens and tool counts can only come from logs that still exist, so for those months they're undercounts. To keep everything for next year, run it with `--keep-logs`, or add this to `~/.claude/settings.json` yourself:

```json
{ "cleanupPeriodDays": 99999 }
```

`--keep-logs` only changes that one setting, saves a copy of the old file next to it (`settings.json.before-keep-logs`), and leaves the file alone if it isn't plain JSON. Logs that are already gone can't come back.

### Two Claude accounts

Claude Code keeps its sessions in its config folder, whichever account is logged in, so if you switch accounts with `/login` they're all in one wrapped already. If you keep a second account in its own folder with `CLAUDE_CONFIG_DIR`, folders in your home folder named like `.claude-work` or `.claude2` are read too, and `--claude-dir` adds one anywhere else. A copy of the same sessions in two folders counts once. Sessions on another computer, or in Claude Code on the web, aren't on this one, so they can't be counted. The run names every Claude folder it read.

Codex keeps every account's sessions in `~/.codex` too. It reads one Codex folder: `CODEX_HOME` if that's set, otherwise `~/.codex`.

### How the bill works

Every reply in your logs records how many tokens it used, split into new input, output, cache reads and cache writes. The bill prices each kind at that model's Claude API list price (cache writes at 1.25× or 2× input, depending on how long they last; fast mode at 2×), using the table in `src/prices.mjs`. Models it doesn't have a price for are left out, and the details panel says how many tokens that was.

It's what the same work would have cost on the API, not what you paid: a Pro or Max subscription is a flat fee.

The comparison comes from Anthropic's [Claude Code costs page](https://code.claude.com/docs/en/costs), which says that across company deployments developers average about $13 per active day, and 90% spend under $30. Your daily figure is the total divided by the days Claude did any work for you. Over $30 a day gets a "Top 10%" stamp, over $13 "Above average", and under that "Thrifty". Nobody publishes a finer breakdown, so the bill doesn't guess at "top 1%". The other cards don't claim a rank at all, because there's no public data on how much other people prompt; they compare against everyday things instead, like a full-time job's hours.

**About files:** project folders are measured the way a folder's Properties window would: every file in every folder Claude worked in this year, as it is today, with folders inside other project folders counted once. Links and junctions aren't followed. Sizes are sorted into builds and packaged games (`build`, `dist`, `obj`, `.exe`, `.dll`, `.pck`, `.apk`...), dependencies and engine caches (`node_modules`, `.venv`, Unity's `Library`, `.godot`...), git history, AI models and data (`.safetensors`, `.ckpt`, `.gguf`, `.npy`..., and anything that isn't code inside folders like `models` or `data`), video, images, audio and 3D files (including `.dds` textures and `.ply` scans), and everything else. Files the OS drops in folders (`desktop.ini`, `Thumbs.db`, `.DS_Store`) don't count.

The **Heavyweights & featherweights** card picks your biggest and smallest project folders (empty ones don't count) and says what each is, guessed from the files that give it away (`project.godot`, a Unity `ProjectSettings` folder, a `.uproject`, `package.json` and what's in it, `Cargo.toml`...) or else its main language, and what makes it that size. On huge drives it stops after 3 minutes and says so; `--no-folders` skips it.

Claude's own files count when Claude creates them with its Write tool (the logs mark new files apart from rewrites). Its size is the last version Claude wrote in full. "Still on this computer" checks those paths when you run the tool, so files made in cloud sessions, WSL or on another machine show up as gone. Files made by commands, like builds and downloads, aren't counted.

**About hours:** hours count the time between messages in a session, ignoring gaps over 2 hours. Sessions running side by side each count, so heavy multitaskers can rack up more hours than the calendar has.

## Sharing

The page you get is for you. Its data includes project names, file names, commit messages, Claude's web searches and a few of your own words, even in places the cards don't show. To share the whole story, send a **share copy** or a **video** instead:

1. On the last card, tap **Share page & video**.
2. It lists every card and what it shows about you. Cards with your own words or project names are marked *personal* and start unticked; tick the ones you're happy to share. Untick anything else you'd rather keep to yourself, and your name if you like.
3. Tap **Save share copy** for one HTML file that opens in any browser, or **Make a video** for an upright 1080×1920 MP4 (sized for stories, TikTok and Reels) of the same cards, about 2.6 seconds each with their animations.

Unticked cards aren't just hidden: they're left out of the copy, the video and the share image, along with any names or words they carried. Every share copy also leaves out Claude's web searches, the websites it visited, file names, commit messages and slash commands, whatever is ticked.

The video is made in your browser: the share copy plays in a hidden frame, each frame is drawn onto a canvas, and the browser's own H.264 encoder writes the MP4. Nothing is uploaded. It takes about as long as a short loading screen and works in Chrome, Edge and Firefox. Safari can't turn web pages into video frames, so use one of those for the video.

From the command line, `--share` makes the same copy. It leaves out the personal cards unless you `--show` them, and `--hide` leaves out more:

```sh
node bin/claude-wrapped.mjs --share --show projects --hide danger,name
```

## Privacy

- Everything is read and counted on your machine. The tool makes no network requests.
- The page doesn't keep your prompts. The only things you typed that it keeps are very short ones you repeat a lot (your catchphrase, like "yes" or "try again") and single words (your most-used words, what you call Claude). Treat the full page as private, and send a [share copy](#sharing) instead.
- The bill is worked out from token counts on your machine, with a price table that ships with the tool. Nothing is looked up online.
- The share image only includes totals, your archetype, your peak hour, and (if you tick those cards when sharing) your project theme word and catchphrase.
- Sharing is opt-in. Cards with your own words or project names start unticked, and the share copy, video and image only ever contain what you ticked.

## Development

There are no dependencies. `node bin/claude-wrapped.mjs --demo` builds a page from fake data, which is handy for working on the design. The code:

- `src/tools/` has one reader per assistant. Each finds its logs and turns them into Claude Code-style events, so everything after it works the same for every assistant. `shape.mjs` has the shared helpers.
- `src/collect.mjs` tallies everything from those events
- `src/recover.mjs` finds projects, git commits and other traces
- `src/weird.mjs` counts the odd stuff (timestamps, units, danger zone, records)
- `src/stats.mjs` turns tallies into stats, comparisons and archetypes
- `src/folders.mjs` adds up how big your project folders are
- `src/prices.mjs` has the API price table and Anthropic's published spending numbers, for the bill
- `src/template.html` is the story page and share image (plain HTML, CSS and JS)
- `src/render.mjs` puts the stats into the page
- `src/keeplogs.mjs` is `--keep-logs`
- `src/privacy.mjs` decides what each card reveals and what a share copy leaves out. The page's privacy check uses it too.
- `scripts/privacy-scan.mjs` checks the project before you publish it or a fork of it (below)

**Before publishing a fork:** your own wrapped pages, stats and screenshots are git-ignored, but it's easy to paste a real project name into demo data or a comment. Make your stats file, then scan everything git would publish for anything from it, plus home-folder paths, emails and API keys:

```sh
node bin/claude-wrapped.mjs --json out/stats.json --no-open --out out/me.html
node scripts/privacy-scan.mjs out/stats.json --extra "Your Name"
```

Not affiliated with Anthropic.

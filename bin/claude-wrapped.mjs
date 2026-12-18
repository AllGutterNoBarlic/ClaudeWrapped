#!/usr/bin/env node
// ClaudeWrapped: your year with Claude Code (or Codex, or another assistant), as a silly story page with a shareable image.
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { collectTranscripts } from "../src/collect.mjs";
import { recover } from "../src/recover.mjs";
import { buildStats, demoStats } from "../src/stats.mjs";
import { writeHtml } from "../src/render.mjs";
import { redact, SHARE_CARDS, PERSONAL_CARDS } from "../src/privacy.mjs";
import { measureFolders } from "../src/folders.mjs";
import { TOOLS, toolById, detectTools } from "../src/tools/index.mjs";
import { keepLogs } from "../src/keeplogs.mjs";

const TOOL_LIST = TOOLS.map((t) => `                    ${t.id.padEnd(9)} ${t.label || t.app}${t.experimental ? " (experimental)" : ""}`).join("\n");

const HELP = `
claude-wrapped: your year with Claude Code, wrapped.

Usage: claude-wrapped [options]

  --year <yyyy>   Year to wrap (default: this year)
  --name <name>   Put your name on the page and the share image
  --tool <name>   Which assistant's logs to read. The default is Claude Code, or the tool
                  with the most logs if there are no Claude Code logs. Tools:
${TOOL_LIST}
                    all       A separate wrapped for every assistant with logs here,
                              each named after its assistant
                  Experimental ones have been tried on few or no real logs, so some
                  numbers may be off or missing.
  --keep-logs     Also set Claude Code to stop deleting old session logs, so next year's
                  wrapped covers the whole year. It adds "cleanupPeriodDays": 99999 to
                  ~/.claude/settings.json and keeps a copy of the old file.
  --out <file>    Where to write the page (default: ./<tool>-wrapped-<year>.html).
                  A folder works too (end it with a slash), and with --tool all it's
                  always the folder to write the pages in.
  --deep          Also look at when files changed in your project folders,
                  to fill in days whose session logs were deleted (slower)
  --no-git        Don't read git history in your project folders
  --no-folders    Don't add up how big your project folders are (builds, games,
                  dependencies and all). Skipping it is faster on huge folders.
  --json <file>   Also save the computed stats as JSON. With --tool all, the folder
                  to save them in.
  --share         Make a copy that's safe to send. It always leaves out the assistant's web
                  searches, websites it visited, file names, commit messages and
                  slash commands, and the personal cards unless you --show them:
                  ${PERSONAL_CARDS.join(", ")}
  --show <cards>  With --share, put these personal cards back in, comma-separated
  --hide <cards>  With --share, also leave out these cards and any names or words on them,
                  comma-separated. Use "name" to leave out your name. Cards:
                  ${SHARE_CARDS.map((c) => c.id).join(", ")}
  --no-open       Don't open the page when it's done
  --demo          Make a page from fake data (for previews). With --tool, make it
                  about that assistant instead.
  -h, --help      Show this help

Everything is read and counted on your computer. Nothing is uploaded.
`;

function parseArgs(argv) {
  const o = { year: new Date().getFullYear(), git: true, folders: true, open: true, deep: false, demo: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === "-h" || a === "--help") o.help = true;
    else if (a === "--year") o.year = parseInt(next(), 10);
    else if (a === "--name") o.name = next();
    else if (a === "--out") o.out = home(next());
    else if (a === "--json") o.json = home(next());
    else if (a === "--tool") o.tool = String(next() || "");
    else if (a === "--keep-logs") o.keepLogs = true;
    else if (a === "--deep") o.deep = true;
    else if (a === "--no-git") o.git = false;
    else if (a === "--no-folders") o.folders = false;
    else if (a === "--no-open") o.open = false;
    else if (a === "--demo") o.demo = true;
    else if (a === "--share") o.share = true;
    else if (a === "--hide") { o.share = true; o.hide = String(next() || "").split(",").map((x) => x.trim()).filter(Boolean); }
    else if (a === "--show") { o.share = true; o.show = String(next() || "").split(",").map((x) => x.trim()).filter(Boolean); }
    else { console.error(`Unknown option: ${a}\n${HELP}`); process.exit(1); }
  }
  if (!Number.isInteger(o.year) || o.year < 2024 || o.year > 2100) { console.error("--year needs a year like 2026"); process.exit(1); }
  const ids = new Set(SHARE_CARDS.map((c) => c.id).concat("name"));
  const bad = [...(o.hide || []), ...(o.show || [])].filter((x) => !ids.has(x));
  if (bad.length) { console.error(`Unknown card: ${bad.join(", ")}. Cards: ${[...ids].join(", ")}`); process.exit(1); }
  if (o.tool && o.tool !== "all" && !toolById(o.tool)) { console.error(`Unknown tool: ${o.tool}. Tools: ${TOOLS.map((t) => t.id).join(", ")}, or all`); process.exit(1); }
  return o;
}

// "~/wrapped/" means the home folder, even where the shell doesn't expand ~ (Windows PowerShell, cmd)
function home(p) { return typeof p === "string" ? p.replace(/^~(?=$|[\\/])/, os.homedir()) : p; }

function openFile(file) {
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", file]]
    : process.platform === "darwin" ? ["open", [file]] : ["xdg-open", [file]];
  try { spawn(cmd, args, { detached: true, stdio: "ignore" }).unref(); } catch {}
}

const o = parseArgs(process.argv.slice(2));
if (o.help) { console.log(HELP); process.exit(0); }
const log = (m) => console.log(m);
const t0 = Date.now();

// Which assistant: the one asked for, else Claude Code, else whichever tool has the most logs here.
// --tool all makes a separate page for every assistant with logs, each named after its own assistant.
let tools;
if (o.tool === "all" && !o.demo) {
  tools = detectTools().map((f) => f.tool);
  if (!tools.length) noLogs();
  log(`Found logs from ${tools.map((t) => t.app).join(", ")}. Making a separate wrapped for each.`);
} else if (o.tool && o.tool !== "all") {
  tools = [toolById(o.tool)];
} else if (o.demo) {
  tools = [toolById(o.tool) || toolById("claude")]; // --demo --tool codex: the invented demo, as a Codex Wrapped
} else {
  const found = detectTools();
  const tool = found.find((f) => f.tool.id === "claude")?.tool || found[0]?.tool;
  if (!tool) noLogs();
  if (tool.id !== "claude") log(`No Claude Code logs here, so this is your ${tool.ai} Wrapped.`);
  const others = found.filter((f) => f.tool !== tool);
  if (others.length) log(`Also found logs from ${others.map((f) => f.tool.app).join(", ")}. Run with --tool ${others[0].tool.id} to wrap ${others.length > 1 ? "one of those" : "that"} instead, or --tool all for a separate wrapped for each.`);
  tools = [tool];
}

function noLogs() {
  console.error(`No session logs found. Looked for:\n${TOOLS.map((t) => `  ${t.app}: ${t.where}`).join("\n")}`);
  process.exit(1);
}

// With several assistants, --out and --json name folders, and each page is <tool>-wrapped-<year>.html in them.
const many = tools.length > 1;
// --out and --json can also name a folder: one that exists, or a path ending in a slash
const isDir = (p) => !!p && (/[\\/]$/.test(p) || (fs.existsSync(p) && fs.statSync(p).isDirectory()));
const fileName = (tool) => `${tool.id}-wrapped-${o.year}${o.demo ? "-demo" : ""}${o.share ? "-share" : ""}.html`;
const made = [];
for (const tool of tools) {
  if (many) log(`\n— ${tool.label || tool.app} —`);
  const out = path.resolve(many || isDir(o.out) ? path.join(o.out || ".", fileName(tool)) : o.out || fileName(tool));
  let stats;
  if (o.demo) {
    stats = demoStats(o.year, tool);
  } else {
    log(`${tool.ai} Wrapped ${o.year}: counting things. Nothing leaves your computer.`);
    if (tool.experimental) log(`Heads up: ${tool.experimental}`);
    const R = await collectTranscripts({ year: o.year, log, tool });
    if (!R.files.main) {
      console.error(`No ${tool.app} session logs found for ${o.year} (looked in ${tool.where}).`);
      if (many) continue;
      process.exit(1);
    }
    const X = await recover(R, { year: o.year, git: o.git, deep: o.deep, log, tool });
    X.deep = o.deep;
    if (o.folders) {
      log("Adding up how big your project folders are...");
      X.folders = measureFolders(X.projects.flatMap((p) => p.paths), { log });
    }
    stats = buildStats(R, X, { year: o.year, name: o.name, tool });
  }
  if (o.share) {
    // personal cards stay out unless --show puts them back; --hide leaves out more
    const hide = new Set([...PERSONAL_CARDS.filter((id) => !(o.show || []).includes(id)), ...(o.hide || [])]);
    hide.delete("name");
    stats = redact(stats, { hide: [...hide], hideName: (o.hide || []).includes("name") });
  }
  writeHtml(stats, out);
  if (o.json) {
    const json = path.resolve(many || isDir(o.json) ? path.join(o.json, `${tool.id}-stats-${o.year}.json`) : o.json);
    fs.mkdirSync(path.dirname(json), { recursive: true });
    fs.writeFileSync(json, JSON.stringify(stats, null, 2));
  }
  made.push(out);

  const T = stats.totals;
  log(`
  ${stats.archetype.emoji}  You're a${/^[AEIOU]/.test(stats.archetype.name) ? "n" : ""} ${stats.archetype.name}!
  ${T.prompts.toLocaleString()} prompts · ${T.hours.toLocaleString()} hours · ${T.activeDays} active days · ${T.projects} projects · ${T.commits.toLocaleString()} commits

  Your ${tool.ai} Wrapped${o.share ? " (share copy)" : ""}: ${out}
  (done in ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  if (stats.meta.logsTrimmed && !o.demo && tool.id !== "claude") log(`
  Heads up: ${tool.app} ${tool.retentionTip || "deletes old logs, so the oldest months may be missing."}`);
  else if (stats.meta.logsTrimmed && !o.demo) log(`
  Heads up: Claude Code deletes session logs ${stats.meta.cleanupDays} days after a session goes quiet, so older sessions
  were rebuilt from git and other traces.${o.keepLogs ? "" : ` Run again with --keep-logs (or add "cleanupPeriodDays": 99999 to
  ~/.claude/settings.json) to keep them from now on, so next year's wrapped has the whole year.`}${o.deep ? "" : "\n  Try --deep to fill in more of the missing days from your project folders."}`);
}

if (o.keepLogs && !o.demo) {
  if (tools.some((t) => t.id === "claude")) { log(""); keepLogs({ log }); }
  else log(`\n  --keep-logs is for Claude Code, which deletes old logs. ${tools.map((t) => `${t.app} ${t.retentionTip || "keeps its logs, so there's nothing to change."}`).join("\n  ")}`);
}
if (o.open) for (const f of made) openFile(f);


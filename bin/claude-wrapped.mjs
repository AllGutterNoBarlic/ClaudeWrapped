#!/usr/bin/env node
// ClaudeWrapped: your year with Claude Code, as a silly story page with a shareable image.
import path from "node:path";
import fs from "node:fs";
import { spawn } from "node:child_process";
import { collectTranscripts } from "../src/collect.mjs";
import { recover } from "../src/recover.mjs";
import { buildStats, demoStats } from "../src/stats.mjs";
import { writeHtml } from "../src/render.mjs";
import { redact, SHARE_CARDS, PERSONAL_CARDS } from "../src/privacy.mjs";
import { measureFolders } from "../src/folders.mjs";

const HELP = `
claude-wrapped: your year with Claude Code, wrapped.

Usage: claude-wrapped [options]

  --year <yyyy>   Year to wrap (default: this year)
  --name <name>   Put your name on the page and the share image
  --out <file>    Where to write the page (default: ./claude-wrapped-<year>.html)
  --deep          Also look at when files changed in your Claude project folders,
                  to fill in days whose session logs were deleted (slower)
  --no-git        Don't read git history in your project folders
  --no-folders    Don't add up how big your project folders are (builds, games,
                  dependencies and all). Skipping it is faster on huge folders.
  --json <file>   Also save the computed stats as JSON
  --share         Make a copy that's safe to send. It always leaves out Claude's web
                  searches, websites it visited, file names, commit messages and
                  slash commands, and the personal cards unless you --show them:
                  ${PERSONAL_CARDS.join(", ")}
  --show <cards>  With --share, put these personal cards back in, comma-separated
  --hide <cards>  With --share, also leave out these cards and any names or words on them,
                  comma-separated. Use "name" to leave out your name. Cards:
                  ${SHARE_CARDS.map((c) => c.id).join(", ")}
  --no-open       Don't open the page when it's done
  --demo          Make a page from fake data (for previews)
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
    else if (a === "--out") o.out = next();
    else if (a === "--json") o.json = next();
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
  return o;
}

function openFile(file) {
  const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", file]]
    : process.platform === "darwin" ? ["open", [file]] : ["xdg-open", [file]];
  try { spawn(cmd, args, { detached: true, stdio: "ignore" }).unref(); } catch {}
}

const o = parseArgs(process.argv.slice(2));
if (o.help) { console.log(HELP); process.exit(0); }
const log = (m) => console.log(m);
const t0 = Date.now();
const out = path.resolve(o.out || `claude-wrapped-${o.year}${o.demo ? "-demo" : ""}${o.share ? "-share" : ""}.html`);

let stats;
if (o.demo) {
  stats = demoStats(o.year);
} else {
  log(`ClaudeWrapped ${o.year}: counting things. Nothing leaves your computer.`);
  const R = await collectTranscripts({ year: o.year, log });
  if (!R.files.main) { console.error("No Claude Code session logs found (looked in ~/.claude/projects). Have you used Claude Code yet?"); process.exit(1); }
  const X = await recover(R, { year: o.year, git: o.git, deep: o.deep, log });
  X.deep = o.deep;
  if (o.folders) {
    log("Adding up how big your project folders are...");
    X.folders = measureFolders(X.projects.flatMap((p) => p.paths), { log });
  }
  stats = buildStats(R, X, { year: o.year, name: o.name });
}
if (o.share) {
  // personal cards stay out unless --show puts them back; --hide leaves out more
  const hide = new Set([...PERSONAL_CARDS.filter((id) => !(o.show || []).includes(id)), ...(o.hide || [])]);
  hide.delete("name");
  stats = redact(stats, { hide: [...hide], hideName: (o.hide || []).includes("name") });
}
writeHtml(stats, out);
if (o.json) fs.writeFileSync(path.resolve(o.json), JSON.stringify(stats, null, 2));

const T = stats.totals;
log(`
  ${stats.archetype.emoji}  You're a ${stats.archetype.name}!
  ${T.prompts.toLocaleString()} prompts · ${T.hours.toLocaleString()} hours · ${T.activeDays} active days · ${T.projects} projects · ${T.commits.toLocaleString()} commits

  Your wrapped${o.share ? " (share copy)" : ""}: ${out}
  (done in ${((Date.now() - t0) / 1000).toFixed(0)}s)`);
if (stats.meta.logsTrimmed && !o.demo) log(`
  Heads up: Claude Code deletes session logs ${stats.meta.cleanupDays} days after a session goes quiet, so older sessions
  were rebuilt from git and other traces. Add "cleanupPeriodDays": 99999 to ~/.claude/settings.json to keep them${o.deep ? "." : ",\n  and try --deep to fill in more of the missing days from your project folders."}`);
if (o.open) openFile(out);

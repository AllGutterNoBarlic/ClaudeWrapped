#!/usr/bin/env node
// Before you publish this project (or a fork of it), check that none of your own wrapped data got into it:
// your project names, the things you typed, your searches, your name, your file paths.
//
//   node scripts/privacy-scan.mjs out/stats-2026.json [--extra "Your Name,you@example.com"]
//
// It reads your stats file (made with --json), picks out everything personal in it, and looks for each
// of those in the files that git would publish. It also looks for home-folder paths, emails and API keys
// in any case. Nothing is sent anywhere. Exits with 1 if it finds something.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { demoStats } from "../src/stats.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const extra = [];
const statsFiles = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--extra") extra.push(...String(args[++i] || "").split(",").map((s) => s.trim()).filter(Boolean));
  else statsFiles.push(args[i]);
}

// The files that would be published: what git tracks plus new files it doesn't ignore.
function publishable() {
  try {
    const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: ROOT, encoding: "utf8" });
    return out.split("\0").filter(Boolean);
  } catch {
    console.error("Couldn't ask git which files it would publish. Run this inside the project's git folder.");
    process.exit(2);
  }
}

// Text a stats file holds that is about you rather than about everyone.
const PERSONAL = [
  (s) => s.meta?.name,
  (s) => (s.projects?.births || []).map((p) => p.name),
  (s) => (s.projects?.top || []).map((p) => p.name),
  (s) => s.projects?.theme?.examples,
  (s) => [...(s.files?.folders?.top || []), ...(s.files?.folders?.bottom || [])].map((p) => p.name),
  (s) => [s.git?.biggest?.project, s.git?.biggest?.subject],
  (s) => s.weird?.danger?.searches,
  (s) => (s.weird?.danger?.domains || []).map((d) => d.domain),
  (s) => s.weird?.danger?.oddFiles?.example,
  (s) => s.weird?.records?.longestWrite?.file,
  (s) => [s.weird?.unfiltered?.longestWord, s.weird?.unfiltered?.stretched?.word],
  (s) => (s.code?.topFiles || []).map((f) => f.name),
  (s) => (s.you?.slash || []).map((c) => c.name),
];
// Things anyone's stats could say, so finding them in the code means nothing.
const COMMON = new Set(["readme.md", "index.html", "app.js", "main.js", "main.py", "app.py", "index.js", "index.ts", "package.json", "styles.css", "style.css", "github.com", "stackoverflow.com", "claude.md", "/model", "/compact", "/init", "/review", "/clear", "/help", "/config", "/cost", "/resume"]);

// This project is one of your projects too, so its own name doesn't count.
const SELF = new Set([path.basename(ROOT), "claude-wrapped", "claudewrapped"].map((s) => s.toLowerCase()));

function needles(stats) {
  const demo = JSON.stringify(demoStats(stats.meta?.year || new Date().getFullYear())).toLowerCase();
  const out = new Map();
  for (const pick of PERSONAL) {
    let v;
    try { v = pick(stats); } catch { continue; }
    for (const x of [v].flat()) {
      if (typeof x !== "string") continue;
      const t = x.trim();
      if (t.length < 5 || COMMON.has(t.toLowerCase()) || SELF.has(t.toLowerCase()) || demo.includes(t.toLowerCase())) continue;
      out.set(t.toLowerCase(), t);
    }
  }
  // the big numbers that would give a page away, written the way the page writes them
  const nums = [stats.prompts?.total, stats.time?.hours, stats.git?.commits, stats.cost && Math.round(stats.cost.total), stats.files?.folders?.files, stats.files?.created];
  for (const n of nums) if (Number.isFinite(n) && n >= 1000) out.set(n.toLocaleString("en-US"), n.toLocaleString("en-US"));
  return out;
}

const want = new Map();
for (const f of statsFiles) {
  let s;
  try { s = JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { console.error(`Couldn't read ${f}: ${e.message}`); process.exit(2); }
  for (const [k, v] of needles(s)) want.set(k, v);
}
for (const x of extra) want.set(x.toLowerCase(), x);

// Found in any project, whoever's stats: home folders, emails, keys.
const ALWAYS = [
  [/[A-Za-z]:[\\/]+Users[\\/]+(?!Public\b|Default\b|<|\$|%|you\b|name\b)[A-Za-z0-9._-]+/g, "a Windows home folder"],
  [/\/(?:Users|home)\/(?!<|\$|you\b|name\b|runner\b)[a-z0-9._-]+/g, "a Mac or Linux home folder"],
  [/[A-Za-z0-9._%+-]+@(?!example\.|anthropic\.com|users\.noreply\.github\.com)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "an email address"],
  [/sk-ant-[A-Za-z0-9_-]{10,}|ghp_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}/g, "an API key"],
];

const BINARY = /\.(png|jpe?g|gif|webp|ico|mp4|webm|mov|zip|gz|pdf|woff2?|ttf|otf)$/i;
const files = publishable();
const hits = [];
const binaries = [];
for (const rel of files) {
  if (BINARY.test(rel)) { binaries.push(rel); continue; }
  if (rel === "scripts/privacy-scan.mjs") continue;
  let text;
  try { text = fs.readFileSync(path.join(ROOT, rel), "utf8"); } catch { continue; }
  const lower = text.toLowerCase();
  const word = /[a-z0-9]/;
  for (const [k, v] of want) {
    // whole words only: "/folder" in "project/folder" isn't your /folder command
    for (let i = lower.indexOf(k); i >= 0; i = lower.indexOf(k, i + 1)) {
      if (word.test(lower[i - 1] || "") || word.test(lower[i + k.length] || "")) continue;
      hits.push({ rel, line: text.slice(0, i).split("\n").length, what: `"${v}" from your stats` });
      break;
    }
  }
  for (const [re, label] of ALWAYS) {
    for (const m of text.matchAll(re)) hits.push({ rel, line: text.slice(0, m.index).split("\n").length, what: `${label}: ${m[0]}` });
  }
}

console.log(`Checked ${files.length - binaries.length} files that would be published, for ${want.size} personal things${statsFiles.length ? "" : " (no stats file given, so only paths, emails and keys)"}.`);
if (binaries.length) console.log(`Look at these yourself, the scan can't read them: ${binaries.join(", ")}`);
if (!hits.length) { console.log("Nothing personal found."); process.exit(0); }
console.log(`\nFound ${hits.length}:`);
for (const h of hits) console.log(`  ${h.rel}:${h.line}  ${h.what}`);
process.exit(1);

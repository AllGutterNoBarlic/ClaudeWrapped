// Where Claude Code and the Claude desktop app keep their files, on every OS.
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

export const HOME = os.homedir();

export function claudeDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(HOME, ".claude");
}

// More Claude Code config folders to read, from --claude-dir.
const extraClaudeDirs = [];
export function addClaudeDir(dir) { extraClaudeDirs.push(path.resolve(dir)); }

// Every Claude Code config folder with sessions in it: the usual one, any given with --claude-dir, and other
// folders in the home folder named like one (".claude-work" and the like). People keep a second account's
// sessions apart that way, with CLAUDE_CONFIG_DIR. One account's copy of another's logs is counted once.
export function claudeDirs() {
  const dirs = new Map();
  const add = (d) => { if (d && !dirs.has(normKey(d))) dirs.set(normKey(d), d); };
  add(claudeDir());
  for (const d of extraClaudeDirs) add(d);
  add(path.join(HOME, ".claude"));
  try { for (const e of fs.readdirSync(HOME, { withFileTypes: true })) if (e.isDirectory() && /^\.claude[-_.]?[a-z0-9]/i.test(e.name)) add(path.join(HOME, e.name)); } catch {}
  return [...dirs.values()].filter((d, i) => i === 0 || fs.existsSync(path.join(d, "projects")));
}

// Each of those folders' .claude.json (the list of folders Claude Code was trusted in), where there is one.
export function claudeJsonPaths() {
  const files = new Map();
  for (const f of [claudeJsonPath(), path.join(HOME, ".claude.json"), ...claudeDirs().map((d) => path.join(d, ".claude.json"))]) {
    if (fs.existsSync(f) && !files.has(normKey(f))) files.set(normKey(f), f);
  }
  return [...files.values()];
}

export function claudeJsonPath() {
  const inConfigDir = path.join(claudeDir(), ".claude.json");
  if (process.env.CLAUDE_CONFIG_DIR && fs.existsSync(inConfigDir)) return inConfigDir;
  return path.join(HOME, ".claude.json");
}

// The Claude desktop app's data folder (holds desktop session records and Cowork sessions).
export function desktopAppDir() {
  if (process.platform === "win32") return path.join(process.env.APPDATA || path.join(HOME, "AppData", "Roaming"), "Claude");
  if (process.platform === "darwin") return path.join(HOME, "Library", "Application Support", "Claude");
  return path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, ".config"), "Claude");
}

export const normPath = (p) => path.resolve(p).replace(/\\/g, "/").replace(/\/+$/, "");
export const normKey = (p) => normPath(p).toLowerCase();

export function walkFiles(dir, maxDepth, filter, out = [], depth = 0) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < maxDepth) walkFiles(p, maxDepth, filter, out, depth + 1); }
    else if (e.isFile() && filter(e.name, p)) out.push(p);
  }
  return out;
}

export function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; }
}

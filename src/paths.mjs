// Where Claude Code and the Claude desktop app keep their files, on every OS.
import os from "node:os";
import path from "node:path";
import fs from "node:fs";

export const HOME = os.homedir();

export function claudeDir() {
  return process.env.CLAUDE_CONFIG_DIR || path.join(HOME, ".claude");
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

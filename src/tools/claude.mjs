// Claude Code: session logs in ~/.claude/projects, plus Cowork sessions in the Claude desktop app's folder.
// These are already in the shape collect.mjs counts, so this reader only finds and parses them.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { claudeDirs, desktopAppDir, walkFiles } from "../paths.mjs";

export default {
  id: "claude", ai: "Claude", app: "Claude Code", maker: "Anthropic",
  label: "Claude Code (CLI, desktop app and IDE extensions)",
  experimental: null,
  where: "~/.claude/projects",
  nameRe: /\bclaude\b/gi,
  credit: /co-authored-by:\s*claude|generated with \[?claude code/i,

  find() {
    const main = [], side = [];
    for (const dir of claudeDirs()) { // usually just ~/.claude; more when a second account keeps its own folder
      const root = path.join(dir, "projects");
      for (const f of walkFiles(root, 8, (n) => n.endsWith(".jsonl"))) {
        const rel = path.relative(root, f).split(path.sep);
        const isSide = rel.length !== 2 || path.basename(f).startsWith("agent-");
        (isSide ? side : main).push(f);
      }
    }
    // Cowork / desktop agent-mode sessions keep their own copies of Claude Code logs.
    const cowork = path.join(desktopAppDir(), "local-agent-mode-sessions");
    for (const f of walkFiles(cowork, 12, (n) => n.endsWith(".jsonl"))) {
      const isSide = path.basename(f).startsWith("agent-") || /[\\/]subagents[\\/]/.test(f);
      (isSide ? side : main).push(f);
    }
    return { main, side };
  },

  async *events(file) {
    const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line.includes('"type":"user"') && !line.includes('"type":"assistant"')) continue;
      try { yield JSON.parse(line); } catch {}
    }
  },
};

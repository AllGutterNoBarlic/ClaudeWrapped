// Every assistant ClaudeWrapped can read. Claude Code is the default; the rest are picked with --tool,
// or automatically when there are no Claude Code logs on this computer.
// Claude Code and Codex are tested on real logs. The others are experimental: see each reader's notes.
import claude from "./claude.mjs";
import codex from "./codex.mjs";
import gemini from "./gemini.mjs";
import copilot from "./copilot.mjs";
import opencode from "./opencode.mjs";
import qwen from "./qwen.mjs";
import cursor from "./cursor.mjs";
import cont from "./continue.mjs";

export const TOOLS = [claude, codex, gemini, copilot, opencode, qwen, cursor, cont];

export const toolById = (id) => TOOLS.find((t) => t.id === String(id || "").toLowerCase());

// Which tools have logs here, most logs first. Cheap: it only lists files.
export function detectTools() {
  const found = [];
  for (const t of TOOLS) {
    let n = 0;
    try { n = t.find().main.length; } catch {}
    if (n) found.push({ tool: t, logs: n });
  }
  return found.sort((a, b) => b.logs - a.logs);
}

// What the page needs to know about the tool, kept small and free of anything personal.
export const toolMeta = (t) => ({ id: t.id, ai: t.ai, app: t.app, maker: t.maker, experimental: t.experimental || null, retentionTip: t.retentionTip || null, looks: t.looks || null });

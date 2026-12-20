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

const and = (xs) => (xs.length < 3 ? xs.join(" and ") : `${xs.slice(0, -1).join(", ")} and ${xs.at(-1)}`);

// Several assistants added up into one wrapped, named after all of them: "Claude and Codex" in sentences,
// "Claude + Codex" in titles. collect.mjs reads each part's logs with that part's own reader.
export function combineTools(list) {
  const parts = TOOLS.filter((t) => list.includes(t));
  if (parts.length < 2) return parts[0];
  const looksOf = (t) => (t.id === "claude" ? {} : t.looks || {}); // Claude's are the page's own colors
  const [first, second] = parts.map(looksOf);
  const credits = parts.map((t) => t.credit).filter(Boolean);
  const kept = parts.filter((t) => t.retentionTip);
  return {
    id: parts.map((t) => t.id).join("-"),
    ai: and(parts.map((t) => t.ai)), name: parts.map((t) => t.ai).join(" + "), names: parts.map((t) => t.ai), plural: true,
    app: and(parts.map((t) => t.app)), maker: and([...new Set(parts.map((t) => t.maker))]),
    experimental: parts.map((t) => t.experimental).filter(Boolean).join(" ") || null,
    where: parts.map((t) => t.where).join(", "),
    nameRe: new RegExp(parts.map((t) => t.nameRe.source).join("|"), "gi"),
    credit: credits.length ? new RegExp(credits.map((r) => r.source).join("|"), "i") : null,
    retentionNote: kept.map((t) => `${t.app} ${t.retentionTip}`).join(" ") || null,
    // the first assistant's colors, and the second's on the code card, so the page wears both
    looks: { intro: first.intro, births: first.births, colors: first.colors, code: second.code || first.code },
    parts,
  };
}

export const hasClaude = (t) => (t.parts || [t]).some((p) => p.id === "claude");

// What the page needs to know about the tool, kept small and free of anything personal.
export const toolMeta = (t) => ({
  id: t.id, ai: t.ai, app: t.app, maker: t.maker, experimental: t.experimental || null, retentionTip: t.retentionTip || null, looks: t.looks || null,
  ...(t.parts ? { name: t.name, names: t.names, plural: true, parts: t.parts.map((p) => p.id), retentionNote: t.retentionNote } : {}),
});

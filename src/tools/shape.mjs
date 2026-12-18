// Helpers for readers of other tools' logs. Each reader turns its tool's records into the same
// Claude Code-shaped entries collect.mjs already counts, so every card works the same way.
import fs from "node:fs";
import readline from "node:readline";

const iso = (t) => new Date(t).toISOString();

// A message you typed. `images` is how many pictures came with it.
export function prompt(t, id, cwd, text, images = 0) {
  let body = String(text || "");
  const slash = body.trim().match(/^\/([a-z][\w:-]*)(?=\s|$)/i); // "/review" -> a slash command, like Claude Code's
  if (slash && body.length < 300) body = `<command-name>/${slash[1]}</command-name>`;
  const content = [{ type: "text", text: body }];
  for (let i = 0; i < images; i++) content.push({ type: "image" });
  return { type: "user", timestamp: iso(t), uuid: id || undefined, cwd: cwd || undefined, message: { content } };
}

// Text the assistant wrote back. No message id, so it isn't counted as a model reply twice.
export function reply(t, id, text, cwd) {
  return { type: "assistant", timestamp: iso(t), uuid: id || undefined, cwd: cwd || undefined, message: { content: [{ type: "text", text: String(text || "") }] } };
}

// One model call and its tokens. `input` excludes cached input; `cacheRead` is the cached part.
export function usage(t, id, model, { input = 0, output = 0, cacheRead = 0, cacheWrite = 0 }) {
  return {
    type: "assistant", timestamp: iso(t), uuid: id ? "usage-" + id : undefined,
    message: { id: id ? "usage-" + id : undefined, model: model || "unknown", content: [],
      usage: { input_tokens: Math.max(0, input), output_tokens: Math.max(0, output), cache_read_input_tokens: Math.max(0, cacheRead), cache_creation_input_tokens: Math.max(0, cacheWrite) } },
  };
}

// The assistant using a tool. Names follow Claude Code's where one fits: Shell, Edit, Write, WebSearch, Agent, TodoWrite, mcp__server__tool.
export function toolUse(t, id, name, input = {}, cwd) {
  return { type: "assistant", timestamp: iso(t), uuid: id ? "tool-" + id : undefined, cwd: cwd || undefined, message: { content: [{ type: "tool_use", id, name, input }] } };
}

// What came back from a tool. `output` only matters for commits ("git commit" output is read for the commit subject).
export function toolResult(t, id, isError, output = "", made = null) {
  const e = { type: "user", timestamp: iso(t), uuid: id ? "result-" + id : undefined, message: { content: [{ type: "tool_result", tool_use_id: id, is_error: !!isError, content: String(output || "") }] } };
  if (made) e.toolUseResult = made; // { type: "create", filePath, content } for a brand-new file
  return e;
}

// The conversation was summarized to make room.
export function compaction(t) {
  return { type: "user", timestamp: iso(t), isCompactSummary: true, message: { content: "" } };
}

// ["pwsh.exe", "-Command", "git status"] -> "git status"; ["bash", "-lc", "ls"] -> "ls"
const SHELLS = /^(bash|sh|zsh|fish|dash|pwsh|powershell|cmd)(\.exe)?$/i;
export function shellCommand(cmd) {
  if (typeof cmd === "string") return cmd;
  if (!Array.isArray(cmd) || !cmd.length) return "";
  const head = String(cmd[0]).split(/[\\/]/).pop();
  if (SHELLS.test(head) && cmd.length >= 2) return String(cmd[cmd.length - 1]);
  return cmd.map(String).join(" ");
}

// Codex-style patches: "*** Add File: path" / "*** Update File: path" followed by +/- lines.
// Returns the files written, with the lines added (the deleted ones aren't counted, like Claude's Edit).
export function patchFiles(patch) {
  const out = [];
  let cur = null;
  for (const line of String(patch || "").split("\n")) {
    const m = line.match(/^\*\*\* (Add|Update|Delete) File: (.+)$/);
    if (m) { cur = m[1] === "Delete" ? null : { kind: m[1] === "Add" ? "add" : "update", file: m[2].trim(), lines: [] }; if (cur) out.push(cur); continue; }
    if (!cur || line.startsWith("*** ")) continue;
    if (line.startsWith("+")) cur.lines.push(line.slice(1));
    else if (cur.kind === "add" && !line.startsWith("-") && !line.startsWith("@@")) cur.lines.push(line);
  }
  return out.map((f) => ({ kind: f.kind, file: f.file, text: f.lines.join("\n") }));
}

// Lines added by a unified diff, without its headers.
export function addedLines(diff) {
  return String(diff || "").split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++")).map((l) => l.slice(1)).join("\n");
}

// Edit or Write tool uses for one changed file, plus the result that marks a brand-new file.
export function fileChange(t, id, file, kind, text, cwd) {
  const isNew = kind === "add";
  const use = toolUse(t, id, isNew ? "Write" : "Edit", isNew ? { file_path: file, content: text } : { file_path: file, new_string: text }, cwd);
  return [use, toolResult(t, id, false, "", isNew ? { type: "create", filePath: file, content: text } : null)];
}

export async function* jsonLines(file) {
  const rl = readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line || line.length < 2) continue;
    try { yield JSON.parse(line); } catch {}
  }
}

// The first line of a JSONL file, without reading the rest.
export function firstJsonLine(file, max = 4 << 20) {
  let fd;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(Math.min(max, 1 << 16));
    let text = "", pos = 0;
    while (pos < max) {
      const n = fs.readSync(fd, buf, 0, buf.length, pos);
      if (!n) break;
      text += buf.toString("utf8", 0, n);
      pos += n;
      const nl = text.indexOf("\n");
      if (nl >= 0) { text = text.slice(0, nl); break; }
    }
    return JSON.parse(text);
  } catch { return null; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch {} }
}

export const toMs = (v) => {
  if (v == null) return NaN;
  if (typeof v === "string" && /^\d{10,13}$/.test(v)) v = +v; // "1765000000000"
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v; // seconds or milliseconds
  return Date.parse(v);
};

// Tool calls named the Gemini CLI way (Gemini CLI, Qwen Code): run_shell_command, write_file, replace...
export function geminiTool(t, id, name, args, cwd) {
  const a = args && typeof args === "object" ? args : {};
  const file = a.file_path || a.absolute_path || a.path;
  switch (String(name || "")) {
    case "run_shell_command": case "shell": return toolUse(t, id, "Shell", { command: String(a.command || "") }, a.directory || cwd);
    case "write_file": return toolUse(t, id, "Write", { file_path: file, content: String(a.content || "") }, cwd);
    case "replace": case "edit": return toolUse(t, id, "Edit", { file_path: file, new_string: String(a.new_string ?? a.newString ?? "") }, cwd);
    case "read_file": case "read_many_files": return toolUse(t, id, "Read", {}, cwd);
    case "glob": return toolUse(t, id, "Glob", {}, cwd);
    case "search_file_content": case "grep_search": case "grep": return toolUse(t, id, "Grep", {}, cwd);
    case "list_directory": case "ls": return toolUse(t, id, "LS", {}, cwd);
    case "google_web_search": case "web_search": return toolUse(t, id, "WebSearch", { query: String(a.query || "") }, cwd);
    case "web_fetch": return toolUse(t, id, "WebFetch", { url: (String(a.url || a.prompt || "").match(/https?:\/\/[^\s"'<>]+/) || [])[0] }, cwd);
    case "write_todos": case "todo_write": return toolUse(t, id, "TodoWrite", { todos: Array.isArray(a.todos) ? a.todos : [] }, cwd);
    case "task": case "agent": case "delegate_to_agent": return toolUse(t, id, "Agent", {}, cwd);
    case "save_memory": return toolUse(t, id, "Memory", {}, cwd);
    default: return toolUse(t, id, String(name || "tool"), {}, cwd);
  }
}

// "file:///c%3A/code/app" -> "c:/code/app"; plain paths pass through
export function fromUri(u) {
  if (typeof u !== "string" || !u) return null;
  if (!/^file:/i.test(u)) return u;
  try { return decodeURIComponent(new URL(u).pathname).replace(/^\/([a-z]:)/i, "$1"); } catch { return null; }
}

// node:sqlite ships with Node 22.13+ and 23.4+. Older Node can't read database-backed tools.
// Node prints an "experimental feature" warning when it loads; that's noise here, so it's kept quiet.
let sqliteMod;
export function sqlite() {
  if (sqliteMod !== undefined) return sqliteMod;
  const warn = process.emitWarning;
  process.emitWarning = function (w, ...rest) { if (/sqlite/i.test(String(w?.message ?? w))) return; return warn.call(this, w, ...rest); };
  try { sqliteMod = process.getBuiltinModule?.("node:sqlite") || null; } catch { sqliteMod = null; } finally { process.emitWarning = warn; }
  return sqliteMod;
}

// An assistant's own colors, for the cards where Claude Code's page wears Claude's orange (the intro and
// the code card) and a highlight on the project births card. Each look is [background, text, highlight],
// and the intro's has a fourth: the color of the big year on its band.
// `lightIntro` is for black-and-white brands, so the intro isn't dark right before the dark texts card.
// `colors` swaps the page's orange accents (the alarm clock, stamps, the busiest-day ring) for the brand's:
// `accent`, or the strong color if there's none. A dark strong color needs a lighter accent to show on dark cards.
export function brandLooks(strong, soft, { lightIntro = false, accent = strong } = {}) {
  const PAPER = "#F4EEE3", INK = "#141414";
  return lightIntro
    ? { intro: [soft, INK, strong, PAPER], code: [strong, PAPER, soft], births: [null, null, strong], colors: { clay: strong } }
    : { intro: [strong, PAPER, soft, INK], code: [soft, INK, strong], births: [null, null, strong], colors: { clay: strong, tomato: accent } };
}

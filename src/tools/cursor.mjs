// Cursor's agent chats (experimental: tried on one short chat only, and Cursor changes this format often).
// They're in Cursor's own database, User/globalStorage/state.vscdb, table cursorDiskKV:
//   composerData:<chat id>          the chat: createdAt, modelConfig, fullConversationHeadersOnly (its messages in order)
//   bubbleId:<chat id>:<message id>  one message: type 1 (you) or 2 (Cursor), text, createdAt, toolFormerData
// Cursor doesn't keep token counts here, so the token cards stay empty. Needs Node 22.13 or newer (node:sqlite).
import path from "node:path";
import fs from "node:fs";
import { HOME } from "../paths.mjs";
import * as S from "./shape.mjs";

function dbPath() {
  const base = process.platform === "win32" ? path.join(process.env.APPDATA || path.join(HOME, "AppData", "Roaming"), "Cursor")
    : process.platform === "darwin" ? path.join(HOME, "Library", "Application Support", "Cursor")
    : path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, ".config"), "Cursor");
  return path.join(base, "User", "globalStorage", "state.vscdb");
}

let cache = null;
function open() {
  if (cache) return cache;
  cache = { db: null };
  const file = dbPath(), sql = S.sqlite();
  if (!sql || !fs.existsSync(file)) return cache;
  try { cache.db = new sql.DatabaseSync(file, { readOnly: true }); } catch {}
  return cache;
}
const json = (v) => { try { return JSON.parse(v); } catch { return null; } };
const get = (key) => { const r = open().db?.prepare("select value from cursorDiskKV where key = ?").get(key); return r ? json(r.value) : null; };

function* tool(t, id, tf, cwd) {
  const name = String(tf.name || "").replace(/_v\d+$/, "");
  const a = (typeof tf.params === "string" ? json(tf.params) : tf.params) || {};
  const res = (typeof tf.result === "string" ? json(tf.result) : tf.result) || {};
  const failed = /error|fail/i.test(tf.status || "") || res.rejected === true || (typeof res.exitCode === "number" && res.exitCode !== 0);
  switch (name) {
    case "run_terminal_command": case "run_terminal_cmd": {
      const command = String(a.command || "");
      yield S.toolUse(t, id, "Shell", { command }, a.cwd || cwd);
      yield S.toolResult(t, id, failed, /git\b.*\bcommit\b/.test(command) && typeof res.output === "string" ? res.output : "");
      return;
    }
    case "edit_file": case "search_replace": case "write": {
      const file = a.relativeWorkspacePath || a.target_file || a.targetFile || a.file_path;
      const text = String(a.streamingContent ?? a.code_edit ?? a.new_string ?? a.contents ?? "");
      if (file) yield* S.fileChange(t, id, path.resolve(cwd || ".", file), res.beforeContentId ? "update" : "add", text, cwd);
      return;
    }
    case "web_search": yield S.toolUse(t, id, "WebSearch", { query: String(a.searchTerm || a.search_term || a.query || "") }, cwd); break;
    case "web_fetch": yield S.toolUse(t, id, "WebFetch", { url: a.url }, cwd); break;
    case "todo_write": yield S.toolUse(t, id, "TodoWrite", { todos: Array.isArray(res.finalTodos) ? res.finalTodos : [] }, cwd); break;
    case "read_file": yield S.toolUse(t, id, "Read", {}, cwd); break;
    case "glob_file_search": case "file_search": yield S.toolUse(t, id, "Glob", {}, cwd); break;
    case "ripgrep_raw_search": case "grep_search": case "grep": case "codebase_search": yield S.toolUse(t, id, "Grep", {}, cwd); break;
    case "list_dir": yield S.toolUse(t, id, "LS", {}, cwd); break;
    default: yield S.toolUse(t, id, name.startsWith("mcp") ? `mcp__cursor__${name}` : name || "tool", {}, cwd);
  }
  yield S.toolResult(t, id, failed);
}

export default {
  id: "cursor", ai: "Cursor", app: "Cursor", maker: "Anysphere",
  label: "Cursor's agent chats",
  looks: S.brandLooks("#2A2A2A", "#D9D9D9", { lightIntro: true }), // Cursor is black and white
  experimental: "Reading Cursor chats is experimental: Cursor keeps them in an internal format that changes often, and it has only been tried on one short chat. Cursor doesn't save token counts on your computer.",
  where: "Cursor's User/globalStorage/state.vscdb",
  nameRe: /\bcursor\b/gi,
  credit: /co-authored-by:[^\n]*\bcursor\b/i,

  find() {
    const { db } = open();
    if (!db) return { main: [], side: [] };
    let rows = [];
    try { rows = db.prepare("select key from cursorDiskKV where key like 'composerData:%'").all(); } catch {}
    return { main: rows.map((r) => `cursor#${r.key.slice("composerData:".length)}`), side: [] };
  },

  async *events(entry) {
    const cid = entry.slice("cursor#".length);
    const c = get(`composerData:${cid}`);
    if (!c) return;
    const model = c.modelConfig?.modelName || "cursor";
    let cwd = null;
    const bubbles = Array.isArray(c.fullConversationHeadersOnly) && c.fullConversationHeadersOnly.length
      ? c.fullConversationHeadersOnly.map((h) => get(`bubbleId:${cid}:${h.bubbleId}`)).filter(Boolean)
      : Array.isArray(c.conversation) ? c.conversation : [];
    let t = S.toMs(c.createdAt);
    for (const b of bubbles) {
      const bt = S.toMs(b.createdAt);
      if (!Number.isNaN(bt)) t = bt;
      if (Number.isNaN(t)) continue;
      const id = b.bubbleId || undefined;
      const tf = b.toolFormerData;
      if (tf && !cwd) { const a = (typeof tf.params === "string" ? json(tf.params) : tf.params) || {}; if (typeof a.cwd === "string") cwd = a.cwd; }
      if (b.type === 1) { yield S.prompt(t, id, cwd, String(b.text || ""), (b.images || []).length); continue; }
      if (b.type !== 2) continue;
      if (b.text) yield S.reply(t, id, b.text, cwd);
      const k = b.tokenCount;
      if (k && (k.inputTokens || k.outputTokens)) yield S.usage(t, id, model, { input: k.inputTokens || 0, output: k.outputTokens || 0 });
      if (tf) yield* tool(t, tf.toolCallId || id, tf, cwd);
    }
  },
};

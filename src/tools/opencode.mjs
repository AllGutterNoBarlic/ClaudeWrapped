// opencode (experimental: written from opencode's source code, not tried on real logs yet).
// Data lives in $XDG_DATA_HOME/opencode (default ~/.local/share/opencode, on Windows too), in one of three layouts:
//   - opencode 2.x: opencode.db, tables session_v2 / session_message / session_part
//   - opencode 1.x: opencode.db, tables session / message / part, each row's data a JSON object
//   - before that: JSON files in storage/session, storage/message and storage/part
// Reading the database needs Node 22.13 or newer (node:sqlite).
import fs from "node:fs";
import path from "node:path";
import { HOME, walkFiles, readJson } from "../paths.mjs";
import * as S from "./shape.mjs";

const root = () => path.join(process.env.XDG_DATA_HOME || path.join(HOME, ".local", "share"), "opencode");
const json = (v) => { if (v && typeof v === "object") return v; try { return JSON.parse(v); } catch { return null; } };

function databases() {
  const out = [];
  if (process.env.OPENCODE_DB && fs.existsSync(process.env.OPENCODE_DB)) out.push(process.env.OPENCODE_DB);
  try { for (const n of fs.readdirSync(root())) if (/^opencode(-[\w.-]+)?\.db$/.test(n)) out.push(path.join(root(), n)); } catch {}
  return [...new Set(out)];
}

const opened = new Map();
function open(file) {
  if (opened.has(file)) return opened.get(file);
  const sql = S.sqlite();
  let db = null;
  if (sql) try { db = new sql.DatabaseSync(file, { readOnly: true }); } catch {}
  const tables = new Set();
  if (db) try { for (const r of db.prepare("select name from sqlite_master where type = 'table'").all()) tables.add(r.name); } catch {}
  const cols = (t) => { try { return new Set(db.prepare(`pragma table_info(${t})`).all().map((r) => r.name)); } catch { return new Set(); } };
  const it = { db, tables, cols };
  opened.set(file, it);
  return it;
}

// opencode's tool calls in Claude Code's terms
function* toolCall(t, id, name, input, state, cwd) {
  const a = input && typeof input === "object" ? input : {};
  const failed = state?.status === "error" || (typeof state?.metadata?.exit === "number" && state.metadata.exit !== 0);
  const file = a.filePath || a.path || a.file_path;
  switch (String(name || "")) {
    case "bash": case "shell": {
      const command = String(a.command || "");
      yield S.toolUse(t, id, "Shell", { command }, a.workdir || cwd);
      const out = typeof state?.output === "string" ? state.output : "";
      yield S.toolResult(t, id, failed, /git\b.*\bcommit\b/.test(command) ? out : "");
      return;
    }
    case "edit": yield* S.fileChange(t, id, file, "update", String(a.newString ?? a.new_string ?? ""), cwd); return;
    case "write": yield* S.fileChange(t, id, file, "add", String(a.content ?? ""), cwd); return;
    case "apply_patch": { let i = 0; for (const f of S.patchFiles(a.patchText || a.patch)) yield* S.fileChange(t, `${id}:${i++}`, path.resolve(cwd || ".", f.file), f.kind, f.text, cwd); return; }
    case "task": case "subagent": yield S.toolUse(t, id, "Agent", {}, cwd); break;
    case "webfetch": yield S.toolUse(t, id, "WebFetch", { url: a.url }, cwd); break;
    case "websearch": yield S.toolUse(t, id, "WebSearch", { query: String(a.query || "") }, cwd); break;
    case "todowrite": yield S.toolUse(t, id, "TodoWrite", { todos: Array.isArray(a.todos) ? a.todos : [] }, cwd); break;
    case "read": yield S.toolUse(t, id, "Read", {}, cwd); break;
    case "glob": yield S.toolUse(t, id, "Glob", {}, cwd); break;
    case "grep": yield S.toolUse(t, id, "Grep", {}, cwd); break;
    case "list": yield S.toolUse(t, id, "LS", {}, cwd); break;
    default: yield S.toolUse(t, id, String(name || "tool"), {}, cwd);
  }
  if (state?.status) yield S.toolResult(t, id, failed);
}

// One opencode 1.x / JSON-era message with its parts.
function* message(m, parts, cwd) {
  const t = S.toMs(m.time?.created);
  if (Number.isNaN(t)) return;
  if (m.role === "user") {
    const text = parts.filter((p) => p.type === "text" && !p.synthetic).map((p) => p.text || "").join("\n");
    yield S.prompt(t, m.id, cwd, text, parts.filter((p) => p.type === "file" && /^image\//.test(p.mime || "")).length);
    return;
  }
  if (m.role !== "assistant") return;
  const cwdHere = m.path?.cwd || cwd;
  const k = m.tokens;
  // input leaves out cache reads and writes; output leaves out reasoning
  if (k) yield S.usage(t, m.id, m.modelID, { input: k.input || 0, output: (k.output || 0) + (k.reasoning || 0), cacheRead: k.cache?.read || 0, cacheWrite: k.cache?.write || 0 });
  const text = parts.filter((p) => p.type === "text" && !p.synthetic).map((p) => p.text || "").join("\n");
  if (text) yield S.reply(t, `${m.id}:text`, text, cwdHere);
  for (const p of parts) {
    if (p.type === "tool") yield* toolCall(S.toMs(p.state?.time?.start) || t, p.callID || p.id, p.tool, p.state?.input, p.state, cwdHere);
    if (p.type === "compaction") yield S.compaction(t);
  }
  if (m.summary === true) yield S.compaction(t);
}

export default {
  id: "opencode", ai: "opencode", app: "opencode", maker: "SST",
  looks: S.brandLooks("#2A2A2A", "#D9D9D9", { lightIntro: true }), // opencode is black and white
  experimental: "Reading opencode logs is experimental: it was written from opencode's source code and hasn't been tried on real logs yet, so some numbers may be off or missing.",
  where: "~/.local/share/opencode",
  nameRe: /\bopencode\b/gi,
  credit: /co-authored-by:[^\n]*\bopencode\b/i,

  find() {
    const main = [], side = [], seen = new Set();
    for (const file of databases()) {
      const { db, tables } = open(file);
      if (!db) continue;
      const table = tables.has("session_v2") ? "session_v2" : tables.has("session") ? "session" : null;
      if (!table) continue;
      try {
        for (const r of db.prepare(`select id, parent_id from ${table}`).all()) {
          if (seen.has(r.id)) continue;
          seen.add(r.id);
          (r.parent_id ? side : main).push(`${file}#${table}#${r.id}`);
        }
      } catch {}
    }
    // the JSON files from before the database, for sessions it doesn't have
    for (const f of walkFiles(path.join(root(), "storage", "session"), 2, (n) => n.endsWith(".json"))) {
      const id = path.basename(f, ".json");
      if (seen.has(id)) continue;
      seen.add(id);
      (readJson(f)?.parentID ? side : main).push(f);
    }
    return { main, side };
  },

  async *events(entry) {
    const m = entry.match(/^(.*\.db)#(session_v2|session)#(.+)$/);
    if (!m) { // JSON era
      const s = readJson(entry) || {};
      const store = path.join(root(), "storage");
      const msgs = walkFiles(path.join(store, "message", s.id || path.basename(entry, ".json")), 1, (n) => n.endsWith(".json")).map(readJson).filter(Boolean)
        .sort((a, b) => (a.time?.created || 0) - (b.time?.created || 0));
      for (const msg of msgs) {
        const parts = walkFiles(path.join(store, "part", msg.id), 1, (n) => n.endsWith(".json")).map(readJson).filter(Boolean).sort((a, b) => String(a.id).localeCompare(String(b.id)));
        yield* message(msg, parts, s.directory);
      }
      return;
    }
    const [, file, table, sid] = m;
    const { db, tables, cols } = open(file);
    if (!db) return;
    if (table === "session") { // 1.x
      const s = db.prepare("select * from session where id = ?").get(sid) || {};
      const partsBy = new Map();
      for (const r of db.prepare("select id, message_id, data from part where session_id = ? order by id").all(sid)) {
        const p = json(r.data); if (!p) continue;
        p.id ||= r.id;
        if (!partsBy.has(r.message_id)) partsBy.set(r.message_id, []);
        partsBy.get(r.message_id).push(p);
      }
      const msgs = db.prepare("select id, data from message where session_id = ?").all(sid).map((r) => { const d = json(r.data); if (d) d.id ||= r.id; return d; }).filter(Boolean)
        .sort((a, b) => (a.time?.created || 0) - (b.time?.created || 0));
      for (const msg of msgs) yield* message(msg, partsBy.get(msg.id) || [], s.directory);
      return;
    }
    // 2.x: messages in session_message, the assistant's text and tools in session_part
    const s = db.prepare("select * from session_v2 where id = ?").get(sid) || {};
    const cwd = s.directory || null;
    const mc = cols("session_message");
    const order = mc.has("seq") ? "seq" : mc.has("time_created") ? "time_created" : "rowid";
    for (const r of db.prepare(`select * from session_message where session_id = ? order by ${order}`).all(sid)) {
      const d = json(r.data) || {};
      const type = r.type || d.type;
      const t = S.toMs(r.time_created ?? d.time?.created);
      if (Number.isNaN(t)) continue;
      const id = r.id || `${sid}:${r.seq}`;
      if (type === "user") yield S.prompt(t, id, cwd, String(d.text || ""), (d.files || []).filter((f) => /^image\//.test(f?.mime || "")).length);
      else if (type === "assistant") {
        const k = d.tokens;
        const model = typeof d.model === "string" ? d.model : d.model?.id;
        if (k) yield S.usage(t, id, model, { input: k.input || 0, output: (k.output || 0) + (k.reasoning || 0), cacheRead: k.cache?.read || 0, cacheWrite: k.cache?.write || 0 });
        if (typeof d.content === "string" && d.content) yield S.reply(t, `${id}:text`, d.content, cwd);
      } else if (type === "compaction") yield S.compaction(t);
    }
    if (!tables.has("session_part")) return;
    const pc = cols("session_part");
    if (!pc.has("session_id")) return;
    const porder = pc.has("ordinal") ? "ordinal" : "rowid";
    for (const r of db.prepare(`select * from session_part where session_id = ? order by ${porder}`).all(sid)) {
      const p = json(r.data) || {};
      const type = r.type || p.type;
      const t = S.toMs(p.time?.start ?? p.time?.created ?? r.time_created);
      if (Number.isNaN(t)) continue;
      if (type === "text" && typeof p.text === "string" && p.text) yield S.reply(t, `${r.id || p.id}:text`, p.text, cwd);
      if (type === "tool") yield* toolCall(t, p.id || r.id, p.name || p.tool, p.state?.input, p.state, cwd);
    }
  },
};

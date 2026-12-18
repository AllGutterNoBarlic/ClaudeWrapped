// Continue, the IDE extension (experimental: only tried on a few short chats so far).
// ~/.continue ($CONTINUE_GLOBAL_DIR moves it) keeps each chat in sessions/<id>.json, but its messages have no times.
// Times come from Continue's local dev_data/0.2.0/chatInteraction.jsonl (one line per model call, with the chat's id),
// and tokens from tokensGenerated.jsonl. If those files are missing, messages are spaced a minute apart from
// the chat's start, so the times are only a rough guess.
import fs from "node:fs";
import path from "node:path";
import { HOME, readJson } from "../paths.mjs";
import * as S from "./shape.mjs";

const home = () => process.env.CONTINUE_GLOBAL_DIR || path.join(HOME, ".continue");
const devData = (n) => path.join(home(), "dev_data", "0.2.0", n);

let calls = null; // chat id -> sorted model call times
function callTimes() {
  if (calls) return calls;
  calls = new Map();
  let raw = "";
  try { raw = fs.readFileSync(devData("chatInteraction.jsonl"), "utf8"); } catch { return calls; }
  for (const line of raw.split("\n")) {
    let o; try { o = JSON.parse(line); } catch { continue; }
    const t = S.toMs(o?.timestamp);
    if (!o?.sessionId || Number.isNaN(t)) continue;
    if (!calls.has(o.sessionId)) calls.set(o.sessionId, []);
    calls.get(o.sessionId).push(t);
  }
  for (const ts of calls.values()) ts.sort((a, b) => a - b);
  return calls;
}

const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.filter((p) => p?.type === "text").map((p) => p.text || "").join("\n") : "");
const parse = (a) => { if (a && typeof a === "object") return a; try { return JSON.parse(a); } catch { return {}; } };

function* tool(t, id, name, a, failed, cwd) {
  const file = a.filepath || a.filePath || a.path;
  switch (name) {
    case "run_terminal_command": yield S.toolUse(t, id, "Shell", { command: String(a.command || "") }, cwd); break;
    case "create_new_file": yield* S.fileChange(t, id, file, "add", String(a.contents ?? a.content ?? ""), cwd); return;
    case "edit_existing_file": case "single_find_and_replace": case "multi_edit": case "search_and_replace_in_file":
      yield* S.fileChange(t, id, file, "update", String(a.new_string ?? a.changes ?? a.replacement ?? ""), cwd); return;
    case "search_web": yield S.toolUse(t, id, "WebSearch", { query: String(a.query || "") }, cwd); break;
    case "fetch_url_content": yield S.toolUse(t, id, "WebFetch", { url: a.url }, cwd); break;
    case "read_file": case "read_currently_open_file": case "read_file_range": yield S.toolUse(t, id, "Read", {}, cwd); break;
    case "file_glob_search": yield S.toolUse(t, id, "Glob", {}, cwd); break;
    case "grep_search": yield S.toolUse(t, id, "Grep", {}, cwd); break;
    case "ls": case "view_subdirectory": yield S.toolUse(t, id, "LS", {}, cwd); break;
    default: yield S.toolUse(t, id, String(name || "tool"), {}, cwd);
  }
  yield S.toolResult(t, id, failed);
}

export default {
  id: "continue", ai: "Continue", app: "Continue", maker: "Continue",
  label: "Continue (VS Code and JetBrains extension)",
  looks: S.brandLooks("#2A2A2A", "#D9D9D9", { lightIntro: true }), // Continue is black and white
  experimental: "Reading Continue chats is experimental: it has only been tried on a few short chats, and Continue doesn't save when each message was sent, so times are pieced together from its usage log.",
  where: "~/.continue/sessions",
  nameRe: /(?!)/g, // "continue" is a common word ("ok, continue"), so typing it isn't counted as saying its name
  credit: null,
  sideLabel: "usage log",

  find() {
    let main = [];
    try { main = fs.readdirSync(path.join(home(), "sessions")).filter((n) => n.endsWith(".json") && n !== "sessions.json").map((n) => path.join(home(), "sessions", n)); } catch {}
    const side = fs.existsSync(devData("tokensGenerated.jsonl")) && main.length ? [devData("tokensGenerated.jsonl")] : [];
    return { main, side };
  },

  async *events(file) {
    if (path.basename(file) === "tokensGenerated.jsonl") { // tokens for every chat, by time and model
      let i = 0;
      for await (const o of S.jsonLines(file)) {
        const t = S.toMs(o.timestamp);
        if (Number.isNaN(t)) continue;
        yield S.usage(t, `continue:${o.timestamp}:${i++}`, o.model, { input: o.promptTokens || 0, output: o.generatedTokens || 0 });
      }
      return;
    }
    const s = readJson(file);
    if (!s || !Array.isArray(s.history)) return;
    const index = (readJson(path.join(home(), "sessions", "sessions.json")) || []).find((x) => x?.sessionId === s.sessionId);
    const start = S.toMs(index?.dateCreated);
    const cwd = S.fromUri(s.workspaceDirectory || index?.workspaceDirectory);
    const times = callTimes().get(s.sessionId) || [];
    let k = 0, last = Number.isNaN(start) ? (times[0] ?? NaN) : start;
    for (const [i, item] of s.history.entries()) {
      const m = item?.message || {};
      // a message happens at the model call it starts (you) or ends (Continue)
      let t = times[k] ?? (Number.isNaN(start) ? last : start + i * 60000);
      if (Number.isNaN(t)) continue;
      last = t;
      if (m.role === "user") { yield S.prompt(t, m.id, cwd, textOf(m.content), Array.isArray(m.content) ? m.content.filter((p) => /image/i.test(p?.type || "")).length : 0); continue; }
      if (m.role !== "assistant") continue;
      k++;
      const text = textOf(m.content);
      if (text) yield S.reply(t, m.id, text, cwd);
      const states = Array.isArray(item.toolCallStates) ? item.toolCallStates : [];
      for (const tc of Array.isArray(m.toolCalls) ? m.toolCalls : []) {
        const st = states.find((x) => x?.toolCallId === tc.id);
        yield* tool(t, tc.id, tc.function?.name, parse(tc.function?.arguments), /error|fail/i.test(st?.status || ""), cwd);
      }
    }
  },
};

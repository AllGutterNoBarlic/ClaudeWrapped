// OpenAI Codex (the CLI, the IDE extension and the desktop app): one JSONL "rollout" per conversation in
// $CODEX_HOME/sessions/YYYY/MM/DD (default ~/.codex), and in archived_sessions once archived.
// Each line is { timestamp, type, payload }. Newer versions log finished items (UserMessage,
// CommandExecution, FileChange...) and one token_usage_record per model call; older ones log
// user_message events, shell function calls and running token_count totals. Both are read here.
import path from "node:path";
import { HOME, walkFiles } from "../paths.mjs";
import * as S from "./shape.mjs";

const home = () => process.env.CODEX_HOME || path.join(HOME, ".codex");

// Auto-review ("guardian") threads and other sub-agents: their tokens and tools count, their prompts aren't yours.
function isChild(first) {
  const p = first?.type === "session_meta" ? first.payload || {} : {};
  return !!(p.parent_thread_id || (p.source && typeof p.source === "object" && p.source.subagent) || (p.thread_source && p.thread_source !== "user"));
}

const SHELL_CALLS = new Set(["shell", "container.exec", "local_shell", "shell_command", "exec_command", "unified_exec"]);
const QUIET_CALLS = /^(wait|write_stdin|request_user_input|send_message_to_user|exec$)/; // plumbing, not tools you'd recognize
const parseArgs = (a) => { if (a && typeof a === "object") return a; try { return JSON.parse(a); } catch { return {}; } };
const textOf = (content, kinds) => (Array.isArray(content) ? content : []).filter((c) => kinds.includes(c?.type)).map((c) => c.text || "").join("\n");

function* patch(t, id, text, cwd) {
  let i = 0;
  for (const f of S.patchFiles(text)) yield* S.fileChange(t, `${id}:${i++}`, path.resolve(cwd || ".", f.file), f.kind, f.text, cwd);
}

export default {
  id: "codex", ai: "Codex", app: "Codex", maker: "OpenAI",
  label: "Codex (CLI, IDE extension and desktop app)",
  looks: S.brandLooks("#1B2150", "#B1A7FF", { accent: "#7B6CF6" }), // navy, with the lavender of the Codex icon
  experimental: null,
  where: "~/.codex/sessions",
  nameRe: /\bcodex\b/gi,
  credit: /co-authored-by:[^\n]*\bcodex\b/i,

  find() {
    const files = [...walkFiles(path.join(home(), "sessions"), 5, (n) => n.endsWith(".jsonl")), ...walkFiles(path.join(home(), "archived_sessions"), 5, (n) => n.endsWith(".jsonl"))];
    const main = [], side = [];
    for (const f of files) (isChild(S.firstJsonLine(f)) ? side : main).push(f);
    return { main, side };
  },

  async *events(file) {
    const base = path.basename(file, ".jsonl");
    const st = { cwd: null, model: null, prompts: null, items: false, records: false, legacy: [], prev: null, trigger: null, calls: new Map(), n: 0 };
    for await (const e of S.jsonLines(file)) {
      const t = S.toMs(e.timestamp);
      if (Number.isNaN(t)) continue;
      const p = e.payload || {};
      st.n++;

      if (e.type === "session_meta") { st.cwd = p.cwd || st.cwd; continue; }
      if (e.type === "turn_context") { if (p.model) st.model = p.model; if (p.cwd) st.cwd = p.cwd; continue; }
      if (e.type === "compacted") { if (!st.items) yield S.compaction(t); continue; }

      if (e.type === "token_usage_record") { // one per model call, cached input included in input_tokens
        st.records = true;
        const u = p.usage || {}, cached = u.cached_input_tokens || 0, write = u.cache_write_input_tokens || 0;
        yield S.usage(t, p.response_id || `${base}:${st.n}`, p.model || st.model, { input: (u.input_tokens || 0) - cached - write, output: u.output_tokens || 0, cacheRead: cached, cacheWrite: write });
        continue;
      }

      if (e.type === "event_msg") {
        if (p.type === "task_started") { st.trigger = p.turn_attribution?.turn_trigger || null; continue; }
        if (p.type === "token_count") { // older logs: running totals, so count what each one adds
          const tot = p.info?.total_token_usage;
          if (!tot || !(tot.total_tokens >= 0)) continue;
          const prev = st.prev || {};
          if (st.prev && tot.total_tokens <= prev.total_tokens) { if (tot.total_tokens < prev.total_tokens) st.prev = tot; continue; } // repeat, or a reset
          st.prev = tot;
          const d = (k) => (tot[k] || 0) - (prev[k] || 0);
          st.legacy.push(S.usage(t, `tc:${e.timestamp}:${tot.total_tokens}`, st.model, { input: d("input_tokens") - d("cached_input_tokens") - d("cache_write_input_tokens"), output: d("output_tokens"), cacheRead: d("cached_input_tokens"), cacheWrite: d("cache_write_input_tokens") }));
          continue;
        }
        if (p.type === "user_message") { // older logs
          if (st.prompts === "items" || (p.kind && p.kind !== "plain")) continue;
          st.prompts = "legacy";
          const text = String(p.message || "");
          yield S.prompt(t, `${base}:u:${e.timestamp}:${text.length}`, st.cwd, text, (p.images?.length || 0) + (p.local_images?.length || 0));
          continue;
        }
        if (p.type !== "item_completed" || !p.item) continue;
        st.items = true;
        const it = p.item;
        switch (it.type) {
          case "UserMessage": {
            if (st.prompts === "legacy") break;
            st.prompts = "items";
            if (/^(automation|guardian)/.test(st.trigger || "")) break; // scheduled automations and reviews didn't come from you
            const parts = Array.isArray(it.content) ? it.content : [];
            yield S.prompt(t, it.id, st.cwd, textOf(parts, ["text"]), parts.filter((c) => /image/.test(c?.type || "")).length);
            break;
          }
          case "CommandExecution": {
            const cmd = S.shellCommand(it.command);
            yield S.toolUse(t, it.id, "Shell", { command: cmd }, it.cwd || st.cwd);
            yield S.toolResult(t, it.id, it.status === "failed" || (typeof it.exit_code === "number" && it.exit_code !== 0), /git\b.*\bcommit\b/.test(cmd) ? it.aggregated_output : "");
            break;
          }
          case "FileChange": {
            if (it.status !== "completed") { yield S.toolUse(t, it.id, "Edit", {}, st.cwd); yield S.toolResult(t, it.id, true); break; }
            const changes = Array.isArray(it.changes) ? it.changes.map((c) => [c.path, c]) : Object.entries(it.changes || {});
            let i = 0;
            for (const [file, ch] of changes) {
              const kind = ch?.type || ch?.kind;
              if (!file || kind === "delete") continue;
              const text = kind === "add" ? String(ch.content || "") : S.addedLines(ch.unified_diff);
              yield* S.fileChange(t, `${it.id}:${i++}`, ch.move_path || file, kind === "add" ? "add" : "update", text, st.cwd);
            }
            break;
          }
          case "McpToolCall":
            yield S.toolUse(t, it.id, `mcp__${it.server || "mcp"}__${it.tool || "tool"}`, {}, st.cwd);
            yield S.toolResult(t, it.id, it.status === "failed");
            break;
          case "Extension":
            if (/search/.test(it.kind || "")) yield S.toolUse(t, it.id, "WebSearch", { query: typeof it.query === "string" ? it.query : "" }, st.cwd);
            else if (/image_gen/.test(it.kind || "")) yield S.toolUse(t, it.id, "ImageGen", {}, st.cwd);
            break;
          case "ImageView": yield S.toolUse(t, it.id, "ViewImage", {}, st.cwd); break;
          case "ContextCompaction": yield S.compaction(t); break;
        }
        continue;
      }

      if (e.type === "response_item") {
        if (p.type === "message" && p.role === "assistant") {
          const text = textOf(p.content, ["output_text", "text"]);
          if (text) yield S.reply(t, p.id, text, st.cwd);
          continue;
        }
        const id = p.call_id || p.id;
        if (p.type === "function_call" || p.type === "custom_tool_call") {
          const name = String(p.name || "");
          const args = p.type === "function_call" ? parseArgs(p.arguments) : {};
          if (name === "apply_patch") { yield* patch(t, id, p.type === "custom_tool_call" ? p.input : args.input || args.patch, st.cwd); continue; }
          if (SHELL_CALLS.has(name)) {
            const cmd = S.shellCommand(args.command ?? args.cmd);
            st.calls.set(id, cmd);
            yield S.toolUse(t, id, "Shell", { command: cmd }, args.workdir || st.cwd);
            continue;
          }
          if (QUIET_CALLS.test(name)) continue;
          if (name === "update_plan") { yield S.toolUse(t, id, "TodoWrite", { todos: Array.isArray(args.plan) ? args.plan : [] }, st.cwd); continue; }
          if (name === "view_image") { yield S.toolUse(t, id, "ViewImage", {}, st.cwd); continue; }
          if (/^(spawn_agent|create_agent|delegate)/.test(name)) { yield S.toolUse(t, id, "Agent", {}, st.cwd); continue; }
          yield S.toolUse(t, id, name.startsWith("mcp__") || !p.namespace ? name : `mcp__${p.namespace}__${name}`, {}, st.cwd);
          continue;
        }
        if (p.type === "local_shell_call") {
          const cmd = S.shellCommand(p.action?.command);
          st.calls.set(id, cmd);
          yield S.toolUse(t, id, "Shell", { command: cmd }, p.action?.working_directory || st.cwd);
          continue;
        }
        if (p.type === "function_call_output" && st.calls.has(id)) {
          const cmd = st.calls.get(id);
          st.calls.delete(id);
          let out = p.output, exit = null;
          if (typeof out === "string") { const j = parseArgs(out); if (j && typeof j === "object" && "output" in j) { exit = j.metadata?.exit_code ?? null; out = j.output; } }
          else if (out && typeof out === "object") { exit = out.metadata?.exit_code ?? null; out = out.output ?? out.content ?? ""; }
          if (exit == null && typeof out === "string") { const m = out.match(/^Exit code: (\d+)|Process exited with code (\d+)/m); if (m) exit = +(m[1] ?? m[2]); }
          yield S.toolResult(t, id, exit != null && exit !== 0, /git\b.*\bcommit\b/.test(cmd) ? String(out || "") : "");
          continue;
        }
        if (p.type === "web_search_call") { const q = p.action?.query ?? p.action?.queries?.[0]; yield S.toolUse(t, id, "WebSearch", { query: typeof q === "string" ? q : "" }, st.cwd); continue; }
      }
    }
    // older logs only have running totals; newer ones have both, and the per-call records win
    if (!st.records) for (const u of st.legacy) yield u;
  },
};

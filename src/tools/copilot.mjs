// GitHub Copilot CLI (experimental: written from the public Copilot SDK's event schema, not tried on real logs yet).
// Each session is a folder in ~/.copilot/session-state/<id>/ ($COPILOT_HOME moves ~/.copilot) with an
// events.jsonl journal of { id, timestamp, type, data, agentId? }. Old journals are rotated to events.N.jsonl,
// and the new one starts with copies marked checkpoint: true, which are skipped here.
import fs from "node:fs";
import path from "node:path";
import { HOME } from "../paths.mjs";
import * as S from "./shape.mjs";

const home = () => process.env.COPILOT_HOME || path.join(HOME, ".copilot");
const isShell = (name, d) => !!d?.shellToolInfo || /^(bash|shell|powershell|pwsh|zsh|sh|run_in_terminal|terminal)$/i.test(name || "");

export default {
  id: "copilot", ai: "Copilot", app: "Copilot CLI", maker: "GitHub",
  looks: S.brandLooks("#8534F3", "#D8B9FF"), // Copilot purple
  experimental: "Reading Copilot CLI logs is experimental: it was written from the Copilot SDK's published event format and hasn't been tried on real logs yet, so some numbers may be off or missing.",
  where: "~/.copilot/session-state",
  nameRe: /\bcopilot\b/gi,
  credit: /co-authored-by:[^\n]*\bcopilot\b/i,

  find() {
    const root = path.join(home(), "session-state");
    let dirs = [];
    try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(root, d.name)); } catch {}
    return { main: dirs.filter((d) => fs.existsSync(path.join(d, "events.jsonl")) || fs.readdirSync(d).some((n) => /^events\.\d+\.jsonl$/.test(n))), side: [] };
  },

  async *events(dir) {
    // oldest rotated journal first, the live one last
    const files = fs.readdirSync(dir).filter((n) => /^events(\.\d+)?\.jsonl$/.test(n))
      .sort((a, b) => (+(a.match(/\.(\d+)\./)?.[1] ?? Infinity)) - (+(b.match(/\.(\d+)\./)?.[1] ?? Infinity)));
    let cwd = null, model = null;
    const tools = new Map(); // toolCallId -> { name, command }
    for (const f of files) {
      for await (const e of S.jsonLines(path.join(dir, f))) {
        if (e.checkpoint || e.data?.checkpoint) continue;
        const t = S.toMs(e.timestamp);
        if (Number.isNaN(t)) continue;
        const d = e.data || {};
        switch (e.type) {
          case "session.start": cwd = d.context?.cwd || cwd; model = d.selectedModel || model; break;
          case "session.model_change": model = d.newModel || d.model || model; break;
          case "user.message":
            if (e.agentId) break; // sub-agent instructions, not you
            yield S.prompt(t, e.id, cwd, typeof d.content === "string" ? d.content : "", (d.attachments || []).filter((a) => /image/i.test(a?.type || a?.mimeType || "")).length);
            break;
          case "assistant.message":
            if (typeof d.content === "string" && d.content) yield S.reply(t, d.messageId || e.id, d.content, cwd);
            if (d.model) model = d.model;
            break;
          case "assistant.usage": {
            const read = d.cacheReadTokens || 0, write = d.cacheWriteTokens || 0;
            yield S.usage(t, e.id, d.model || model, { input: (d.inputTokens || 0) - read - write, output: d.outputTokens || 0, cacheRead: read, cacheWrite: write });
            break;
          }
          case "tool.execution_start": {
            const a = d.arguments && typeof d.arguments === "object" ? d.arguments : {};
            const id = d.toolCallId || e.id;
            if (isShell(d.toolName, d)) {
              const command = S.shellCommand(a.command ?? a.cmd ?? d.shellToolInfo?.command ?? "");
              tools.set(id, { name: "Shell", command });
              yield S.toolUse(t, id, "Shell", { command }, a.cwd || cwd);
            } else if (/search/i.test(d.toolName || "") && /web/i.test(d.toolName || "")) {
              tools.set(id, { name: "WebSearch" });
              yield S.toolUse(t, id, "WebSearch", { query: String(a.query || "") }, cwd);
            } else {
              const edits = /^(edit|create|write|str_replace|apply_patch)/i.test(d.toolName || "");
              tools.set(id, { name: d.toolName, edits });
              if (!edits) yield S.toolUse(t, id, d.mcpServerName ? `mcp__${d.mcpServerName}__${d.toolName}` : String(d.toolName || "tool"), {}, cwd);
            }
            break;
          }
          case "tool.execution_complete": {
            const id = d.toolCallId || e.id;
            const call = tools.get(id) || {};
            // file edits are counted here, where the CLI says which files changed and how
            for (const [n, fe] of (Array.isArray(d.fileEdits) ? d.fileEdits : []).entries()) {
              if (!fe?.path || /delete|remove/i.test(fe.kind || "")) continue;
              yield* S.fileChange(t, `${id}:${n}`, fe.path, /create|add|new/i.test(fe.kind || "") ? "add" : "update", "", cwd);
            }
            if (call.edits) { // counted through fileEdits above; a failed edit still counts as a failed call
              if (d.success === false) { yield S.toolUse(t, id, "Edit", {}, cwd); yield S.toolResult(t, id, true); }
              break;
            }
            const exit = d.shellExecution?.exitCode;
            const failed = d.success === false || (typeof exit === "number" && exit !== 0);
            const out = call.command && /git\b.*\bcommit\b/.test(call.command) ? (typeof d.result?.content === "string" ? d.result.content : "") : "";
            yield S.toolResult(t, id, failed, out);
            break;
          }
          case "subagent.started": yield S.toolUse(t, e.id, "Agent", {}, cwd); break;
          case "session.compaction_complete": case "session.compacted": yield S.compaction(t); break;
        }
      }
    }
  },
};

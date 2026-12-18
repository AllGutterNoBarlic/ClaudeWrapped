// Qwen Code (experimental: only tried on a few short chats so far).
// Newer versions keep one JSONL per chat in ~/.qwen/projects/<project>/chats/<id>.jsonl, a lot like Claude Code's:
// { type: "user"|"assistant"|"system", uuid, timestamp, cwd, message: { role, parts: [...] }, model, usageMetadata }.
// Parts are Gemini-style: { text }, { text, thought: true }, { functionCall: { id, name, args } }, { functionResponse }.
// Older versions, forked from Gemini CLI, saved chats in ~/.qwen/tmp/<hash>/chats like Gemini CLI did.
import path from "node:path";
import { HOME, walkFiles } from "../paths.mjs";
import * as S from "./shape.mjs";
import { findChats, conversationEvents } from "./gemini.mjs";

const home = () => path.join(process.env.QWEN_HOME || HOME, ".qwen");

async function* projectEvents(file) {
  for await (const e of S.jsonLines(file)) {
    const t = S.toMs(e.timestamp);
    if (Number.isNaN(t)) continue;
    const parts = Array.isArray(e.message?.parts) ? e.message.parts : [];
    const cwd = e.cwd;
    if (e.type === "user") {
      const responses = parts.filter((p) => p?.functionResponse);
      for (const p of responses) {
        const r = p.functionResponse;
        yield S.toolResult(t, r.id || `${e.uuid}:${r.name}`, !!(r.response?.error || r.response?.isError), "");
      }
      const text = parts.filter((p) => typeof p?.text === "string" && !p.thought).map((p) => p.text).join("\n");
      if (text && (!e.provenance || e.provenance === "real_user")) yield S.prompt(t, e.uuid, cwd, text, parts.filter((p) => p?.inlineData || p?.fileData).length);
      continue;
    }
    if (e.type === "tool_result") {
      for (const p of parts) if (p?.functionResponse) yield S.toolResult(t, p.functionResponse.id || e.uuid, !!p.functionResponse.response?.error, "");
      continue;
    }
    if (e.type !== "assistant") continue;
    const text = parts.filter((p) => typeof p?.text === "string" && !p.thought).map((p) => p.text).join("\n");
    if (text) yield S.reply(t, e.uuid, text, cwd);
    const u = e.usageMetadata;
    if (u && typeof u === "object") {
      const cached = u.cachedContentTokenCount || 0;
      yield S.usage(t, e.uuid, e.model, { input: (u.promptTokenCount || 0) - cached, output: (u.candidatesTokenCount || 0) + (u.thoughtsTokenCount || 0), cacheRead: cached });
    }
    for (const [n, p] of parts.entries()) if (p?.functionCall) yield S.geminiTool(t, p.functionCall.id || `${e.uuid}:${n}`, p.functionCall.name, p.functionCall.args, cwd);
  }
}

export default {
  id: "qwen", ai: "Qwen", app: "Qwen Code", maker: "Alibaba",
  looks: S.brandLooks("#615CED", "#C9C6FF"), // Qwen purple
  experimental: "Reading Qwen Code logs is experimental: it has only been tried on a few short chats, so some numbers may be off or missing.",
  where: "~/.qwen/projects/*/chats",
  nameRe: /\bqwen\b/gi,
  credit: /co-authored-by:[^\n]*\bqwen\b/i,
  find() {
    const main = walkFiles(path.join(home(), "projects"), 3, (n, p) => n.endsWith(".jsonl") && /[\\/]chats[\\/]/.test(p));
    const old = findChats(path.join(home(), "tmp"));
    return { main: [...main, ...old.main], side: old.side };
  },
  events: (file) => (file.startsWith(path.join(home(), "tmp") + path.sep) ? conversationEvents(file) : projectEvents(file)),
};

// Gemini CLI (experimental: written from its source code, not tried on real logs yet).
// Chats live in ~/.gemini/tmp/<project>/chats/session-*.jsonl ($GEMINI_CLI_HOME moves ~). Each line is a header
// ({sessionId, projectHash, startTime}), a message ({id, timestamp, type: "user"|"gemini"|..., content}) that is
// written again whenever it changes (the last copy wins), or an edit: {$set}, {$patch}, {$rewindTo}.
// Older versions saved one whole .json conversation per session. Sub-agents sit in chats/<parent id>/.
// Gemini CLI deletes sessions 30 days after their last use unless general.sessionRetention says otherwise.
import fs from "node:fs";
import path from "node:path";
import { HOME, walkFiles, readJson } from "../paths.mjs";
import * as S from "./shape.mjs";

export const geminiHome = (dir = ".gemini") => path.join(process.env.GEMINI_CLI_HOME || HOME, dir);

const textOf = (c) => (typeof c === "string" ? c : Array.isArray(c) ? c.map((p) => (typeof p === "string" ? p : p?.text || "")).join("\n") : "");

// Rebuild a conversation from a .jsonl journal or an old .json file: [header, messages in order].
export function readConversation(file) {
  const raw = fs.readFileSync(file, "utf8");
  if (file.endsWith(".json")) {
    let j; try { j = JSON.parse(raw); } catch { return [null, []]; }
    return [j, Array.isArray(j?.messages) ? j.messages : []];
  }
  let header = null;
  const msgs = new Map();
  let order = [];
  const put = (m) => { if (!m?.id) return; if (!msgs.has(m.id)) order.push(m.id); msgs.set(m.id, { ...(msgs.get(m.id) || {}), ...m }); };
  for (const line of raw.split("\n")) {
    if (line.length < 2) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (!o || typeof o !== "object") continue;
    if (o.sessionId && o.projectHash && !o.type) { header = { ...(header || {}), ...o }; continue; }
    if (o.$set) {
      const { messages, ...rest } = o.$set;
      header = { ...(header || {}), ...rest };
      if (Array.isArray(messages)) { msgs.clear(); order = []; messages.forEach(put); }
      continue;
    }
    if (o.$patch) {
      const p = o.$patch;
      if (p.id && msgs.has(p.id)) {
        const m = msgs.get(p.id);
        if (p.content !== undefined) m.content = p.content;
        if (Array.isArray(p.toolCalls) && Array.isArray(m.toolCalls)) for (const tc of p.toolCalls) { const old = m.toolCalls.find((x) => x.id === tc.id); if (old) Object.assign(old, tc); }
      }
      if (Array.isArray(p.updates)) p.updates.forEach(put);
      if (Array.isArray(p.removeIds)) for (const id of p.removeIds) { msgs.delete(id); order = order.filter((x) => x !== id); }
      if (Array.isArray(p.orderIds)) order = p.orderIds.filter((id) => msgs.has(id)).concat(order.filter((id) => !p.orderIds.includes(id)));
      continue;
    }
    if (o.$rewindTo) { const i = order.indexOf(o.$rewindTo); if (i >= 0) { for (const id of order.slice(i)) msgs.delete(id); order = order.slice(0, i); } continue; }
    if (o.id) put(o);
  }
  return [header, order.map((id) => msgs.get(id)).filter(Boolean)];
}

// The project folder a tmp/<slug> folder belongs to.
function projectRoot(slugDir) {
  try { const p = fs.readFileSync(path.join(slugDir, ".project_root"), "utf8").trim(); if (p) return p; } catch {}
  const reg = readJson(path.join(path.dirname(path.dirname(slugDir)), "projects.json"));
  const slug = path.basename(slugDir);
  for (const [p, s] of Object.entries(reg?.projects || {})) if (s === slug) return p;
  return null;
}

// Shared by Gemini CLI and Qwen Code's older .gemini-style chats.
export function findChats(root) {
  const main = [], side = [];
  for (const f of walkFiles(root, 4, (n) => /\.jsonl?$/.test(n))) {
    const parts = f.split(/[\\/]/);
    const i = parts.lastIndexOf("chats");
    if (i < 0) continue;
    (parts.length - i > 2 ? side : main).push(f); // chats/<parent id>/<id>.jsonl is a sub-agent
  }
  return { main, side };
}

export async function* conversationEvents(file) {
  const [header, messages] = readConversation(file);
  const parts = file.split(/[\\/]/), i = parts.lastIndexOf("chats");
  const cwd = i > 0 ? projectRoot(parts.slice(0, i).join(path.sep)) : null;
  const start = S.toMs(header?.startTime);
  for (const m of messages) {
    let t = S.toMs(m.timestamp);
    if (Number.isNaN(t)) t = start;
    if (Number.isNaN(t)) continue;
    if (m.type === "user") { yield S.prompt(t, m.id, cwd, textOf(m.content)); continue; }
    if (m.type !== "gemini") continue;
    const text = textOf(m.content);
    if (text) yield S.reply(t, m.id, text, cwd);
    const k = m.tokens;
    if (k && typeof k === "object") {
      const cached = k.cached || 0;
      // input includes cached input; thoughts are counted apart from output
      yield S.usage(t, m.id, m.model, { input: (k.input || 0) - cached, output: (k.output || 0) + (k.thoughts || 0), cacheRead: cached });
    }
    for (const [n, tc] of (Array.isArray(m.toolCalls) ? m.toolCalls : []).entries()) {
      const id = tc.id || `${m.id}:${n}`;
      const tt = S.toMs(tc.timestamp);
      yield S.geminiTool(Number.isNaN(tt) ? t : tt, id, tc.name, tc.args, cwd);
      if (tc.status) yield S.toolResult(Number.isNaN(tt) ? t : tt, id, /error|fail/i.test(tc.status), "", tc.name === "write_file" ? { type: "create", filePath: tc.args?.file_path, content: String(tc.args?.content || "") } : null);
    }
  }
}

// "30d", "4w", "12h" -> days
const ageDays = (s) => { const m = String(s || "").match(/^(\d+(?:\.\d+)?)\s*([hdwmy])/i); if (!m) return null; return +m[1] * { h: 1 / 24, d: 1, w: 7, m: 30, y: 365 }[m[2].toLowerCase()]; };

export default {
  id: "gemini", ai: "Gemini", app: "Gemini CLI", maker: "Google",
  looks: S.brandLooks("#1A73E8", "#A8C7FA"), // Google blues
  experimental: "Reading Gemini CLI logs is experimental: it was written from Gemini CLI's source code and hasn't been tried on real logs yet, so some numbers may be off or missing.",
  where: "~/.gemini/tmp/*/chats",
  nameRe: /\bgemini\b/gi,
  credit: /co-authored-by:[^\n]*\bgemini\b/i,
  retentionDays() {
    const r = readJson(path.join(geminiHome(), "settings.json"))?.general?.sessionRetention;
    if (r && r.enabled === false) return null;
    return ageDays(r?.maxAge) ?? 30;
  },
  retentionTip: 'deletes sessions 30 days after you last used them, unless you turn that off: add "general": { "sessionRetention": { "enabled": false } } to ~/.gemini/settings.json.',
  find: () => findChats(path.join(geminiHome(), "tmp")),
  events: conversationEvents,
};

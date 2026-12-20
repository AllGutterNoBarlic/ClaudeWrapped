// Reads session logs and tallies everything ClaudeWrapped shows. Claude Code's logs are read as they are;
// other tools' readers (src/tools) turn their logs into the same shape first.
// Nothing leaves the machine: this only reads files and counts things.
import fs from "node:fs";
import path from "node:path";
import { newWeird, weirdPrompt, weirdReply, weirdText, weirdTool, commandOnly } from "./weird.mjs";
import claudeTool from "./tools/claude.mjs";
import { priceKey } from "./prices.mjs";

export const GAP_MS = 120 * 60 * 1000; // gaps longer than 2h don't count as session time

const STOP = new Set(`the and you that this for with are not but have was can its it's just like what all from they there will would should could been then them than into out about some when your which also more get got make sure one two use using want need does did don't doesn't i'm i've i'll let lets let's way now how why any see look over our only very can't isn't it'll that's there's here where who has had were these those him her his she yes okay too much many each other well back still even after before again because both same while though thing things something anything everything right really actually maybe know think going doing done able new take give tell said say says put set add try being yet own off per via etc i'd you're we're they're you've what's let me`.split(/\s+/));

const APPROVALS = new Set(["yes", "y", "yep", "yeah", "yup", "ya", "ok", "okay", "k", "kk", "sure", "go", "go ahead", "do it", "continue", "proceed", "lgtm", "ship it", "sounds good", "perfect", "great", "nice", "cool", "yes please", "yes do it", "keep going", "next", "approved", "approve", "fine", "alright", "go for it", "make it so", "send it", "yes go ahead", "ok do it", "ok go", "do both", "both", "all of them", "all", "1", "2", "3", "a", "b", "option 1", "option 2", "the first one", "yes go", "go on", "commit", "push", "yes commit", "commit it", "do that", "lets do it", "lets go", "yes lets do it", "ok lets do it", "ok cool", "awesome", "love it", "works", "it works", "thanks", "thank you", "ty"]);

const RE = {
  please: /\b(please|pls|plz)\b/gi,
  thanks: /\b(thanks|thank you|thx|tysm|ty|appreciate it)\b/gi,
  sorry: /\b(sorry|my bad|oops|whoops)\b/gi,
  lol: /\b(lol|lmao|lmfao|rofl|haha+|hehe+|hah)\b/gi,
  swear: /\b(fuck\w*|shit\w*|damn\w*|goddamn\w*|wtf|bullshit|crap|crappy|piss\w*|bitch\w*|asshole)\b/gi,
  frustrated: /\b(still (not|broken|doesn'?t|isn'?t|wrong|failing|the same)|not working|doesn'?t work|isn'?t working|didn'?t work|wtf|why (is|does|did|isn'?t|won'?t|doesn'?t) it|ugh+|come on|seriously)\b/i,
  bug: /\b(fix\w*|bug\w*|error\w*|broken|crash\w*|fail\w*|issue\w*)\b/i,
  emoji: /\p{Extended_Pictographic}/gu,
  absRight: /absolutely right/gi,
  youreRight: /\byou'?re (absolutely |totally |completely |exactly )?right\b/gi,
  apology: /\b(I apologi[sz]e|sorry about that|sorry for the|my apologies|I'm sorry)\b/gi,
  perfect: /^(perfect|excellent|great|done|beautiful)[!.]/i,
  letMe: /\blet me\b/gi,
  greatCall: /\bgreat (question|idea|catch|call|point)\b/gi,
};

const LANG = {
  ts: "TypeScript", tsx: "TypeScript", mts: "TypeScript", cts: "TypeScript", js: "JavaScript", jsx: "JavaScript", mjs: "JavaScript", cjs: "JavaScript",
  py: "Python", cs: "C#", gd: "GDScript", html: "HTML", htm: "HTML", css: "CSS", scss: "CSS", sass: "CSS", less: "CSS",
  md: "Markdown", mdx: "Markdown", json: "JSON", jsonc: "JSON", rs: "Rust", go: "Go", java: "Java", kt: "Kotlin", swift: "Swift",
  cpp: "C++", cc: "C++", cxx: "C++", hpp: "C++", hh: "C++", h: "C/C++", c: "C", lua: "Lua", sh: "Shell", bash: "Shell", zsh: "Shell",
  ps1: "PowerShell", psm1: "PowerShell", bat: "Batch", cmd: "Batch", sql: "SQL", yaml: "YAML", yml: "YAML", toml: "TOML", xml: "XML",
  vue: "Vue", svelte: "Svelte", rb: "Ruby", php: "PHP", dart: "Dart", glsl: "Shaders", hlsl: "Shaders", shader: "Shaders", wgsl: "Shaders",
  frag: "Shaders", vert: "Shaders", txt: "Text", csv: "CSV", ini: "Config", cfg: "Config", env: "Config", uss: "CSS", uxml: "XML",
  r: "R", jl: "Julia", zig: "Zig", ex: "Elixir", exs: "Elixir", erl: "Erlang", hs: "Haskell", ml: "OCaml", fs: "F#", scala: "Scala",
  svg: "SVG", astro: "Astro", nim: "Nim", m: "Objective-C", mm: "Objective-C", ipynb: "Jupyter", tf: "Terraform", proto: "Protobuf",
};

const AUTOMATED = /^<(task-notification|local-command-stdout|local-command-stderr|local-command-caveat|bash-stdout|bash-stderr|side-sessions-event|ci-monitor-event|user-memory-input|scheduled-task|automation)/;

const countMatches = (re, s) => { re.lastIndex = 0; let n = 0; while (re.exec(s)) n++; return n; };
const linesIn = (s) => (typeof s === "string" && s.length ? s.split("\n").length : 0);
const inc = (obj, k, n = 1) => { obj[k] = (obj[k] || 0) + n; };
const pad = (n) => String(n).padStart(2, "0");
export const localDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

export function cappedMinutes(ts) {
  const s = [...ts].sort((a, b) => a - b);
  let d = 0;
  for (let i = 1; i < s.length; i++) d += Math.min(s[i] - s[i - 1], GAP_MS);
  return d / 60000;
}

export function newRaw(year, tool = claudeTool) {
  return {
    year, files: { main: 0, side: 0, bytes: 0, oldest: null, mainIds: new Set() }, dupes: 0,
    skipped: { meta: 0, notHuman: 0, automated: 0, interrupt: 0, empty: 0, compact: 0 },
    prompts: 0, promptChars: 0, longestPrompt: 0, shortPrompts: {}, slash: {},
    hour: Array(24).fill(0), dow: Array(7).fill(0), perDay: {}, activeDays: new Set(), usageDays: new Set(), pricedDays: new Set(),
    please: 0, thanks: 0, sorry: 0, lol: 0, swears: 0, swearWords: {}, caps: 0, bangs: 0, questions: 0, emoji: 0,
    images: 0, pastes: 0, interrupts: 0, approvals: 0, frustrated: 0, bugPrompts: 0, words: new Map(),
    latestNight: null, earliestMorning: null,
    tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, models: {}, thinkingMs: 0, apiErrors: 0, compactions: 0,
    tools: {}, toolCalls: 0, toolErrors: 0, toolResults: 0, mcpServers: new Set(), commands: {}, gitSubs: {}, cd: 0,
    linesTyped: 0, langLines: {}, fileEdits: {}, filesWritten: new Set(),
    created: new Map(), createdOnDisk: { files: 0, bytes: 0 }, // files Claude made: path -> { bytes, lang }
    subagents: 0, webSearches: 0, webFetches: 0, plans: 0, todos: 0,
    claude: { absRight: 0, youreRight: 0, apologies: 0, perfect: 0, letMe: 0, greatCall: 0 },
    commits: new Map(), // short hash -> { t, lines, subject }
    sessions: [], // { id, start, end, minutes, prompts, cwd, ts }
    x: newWeird(tool.nameRe), // the odd stuff, see weird.mjs
  };
}

function cleanPrompt(text) {
  return text
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, " ")
    .replace(/<pasted_content[\s\S]*?<\/pasted_content>/g, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .trim();
}

function commandStats(R, cmd) {
  for (const seg of commandOnly(cmd).split(/&&|\|\||;|\||\r?\n/)) {
    const toks = seg.trim().replace(/^[&(]\s*/, "").split(/\s+/).filter(Boolean);
    while (toks.length && /^\w+=/.test(toks[0])) toks.shift(); // FOO=bar cmd
    if (!toks.length) continue;
    let head = toks[0].replace(/^["']|["']$/g, "");
    head = head.split(/[\\/]/).pop().toLowerCase().replace(/\.(exe|cmd|bat|ps1)$/, "");
    if (!/^[a-z0-9][a-z0-9._+-]*$/.test(head) || head.length > 30) continue;
    if (["cd", "set-location", "pushd", "popd", "sl"].includes(head)) { R.cd++; continue; }
    if (["then", "do", "done", "fi", "else", "elif", "esac", "true", "false", "exit", "return", "in", "if", "for", "while", "until", "foreach", "function", "try", "catch", "finally", "switch", "case", "param", "begin", "process", "end"].includes(head)) continue; // shell keywords, not commands
    inc(R.commands, head);
    if (head === "git") {
      for (let i = 1; i < toks.length; i++) {
        const t = toks[i];
        if (t === "-C" || t === "-c" || t === "--git-dir" || t === "--work-tree") { i++; continue; }
        if (t.startsWith("-")) continue;
        if (/^[a-z][a-z-]*$/.test(t)) inc(R.gitSubs, t);
        break;
      }
    }
  }
}

export const langOf = (filePath) => { const ext = path.extname(filePath).slice(1).toLowerCase(); return LANG[ext] || (ext ? ext.toUpperCase() : "No extension"); };

function noteFile(R, filePath, lines) {
  if (typeof filePath !== "string" || !filePath) return;
  inc(R.fileEdits, filePath);
  inc(R.langLines, langOf(filePath), lines);
}

function handleAssistant(R, e, seen, cmdById, t, st) {
  const m = e.message || {};
  if (m.id && !seen.msgIds.has(m.id)) {
    seen.msgIds.add(m.id);
    const u = m.usage || {};
    R.tokens.input += u.input_tokens || 0;
    R.tokens.output += u.output_tokens || 0;
    R.tokens.cacheRead += u.cache_read_input_tokens || 0;
    R.tokens.cacheWrite += u.cache_creation_input_tokens || 0;
    if (m.model && m.model !== "<synthetic>") {
      const md = (R.models[m.model] ||= { messages: 0, output: 0, input: 0, cacheRead: 0, write5m: 0, write1h: 0 });
      md.messages++;
      // per-model token kinds, so prices.mjs can say what this would have cost at API prices
      const w1 = u.cache_creation?.ephemeral_1h_input_tokens || 0;
      const tk = { input: u.input_tokens || 0, output: u.output_tokens || 0, cacheRead: u.cache_read_input_tokens || 0, write1h: w1, write5m: Math.max(0, (u.cache_creation_input_tokens || 0) - w1) };
      for (const k in tk) md[k] += tk[k];
      if (u.speed === "fast") { md.fast ||= { input: 0, output: 0, cacheRead: 0, write5m: 0, write1h: 0 }; for (const k in tk) md.fast[k] += tk[k]; }
      if (tk.input + tk.output + tk.cacheRead + tk.write1h + tk.write5m > 0) {
        R.usageDays.add(localDay(t));
        if (priceKey(m.model)) R.pricedDays.add(localDay(t)); // days with Claude models, for the bill's per-day number
      }
    }
    if (e.thinkingDurationMs > 0) R.thinkingMs += e.thinkingDurationMs;
    weirdReply(R.x, e, u, t, st);
  }
  if (e.isApiErrorMessage) R.apiErrors++;
  const content = m.content;
  if (!Array.isArray(content)) return;
  for (const b of content) {
    if (b?.type === "text" && typeof b.text === "string") {
      const txt = b.text;
      R.claude.absRight += countMatches(RE.absRight, txt);
      R.claude.youreRight += countMatches(RE.youreRight, txt);
      R.claude.apologies += countMatches(RE.apology, txt);
      R.claude.letMe += countMatches(RE.letMe, txt);
      R.claude.greatCall += countMatches(RE.greatCall, txt);
      if (RE.perfect.test(txt.trim())) R.claude.perfect++;
      weirdText(R.x, txt, t);
      continue;
    }
    if (b?.type !== "tool_use" || !b.name) continue;
    const isMcp = b.name.startsWith("mcp__");
    const name = isMcp ? "MCP" : b.name;
    if (isMcp) R.mcpServers.add(b.name.split("__")[1]);
    inc(R.tools, name);
    R.toolCalls++;
    weirdTool(R.x, b, t, st);
    const inp = b.input || {};
    switch (name) {
      case "Bash": case "PowerShell": case "Shell":
        if (typeof inp.command === "string") { commandStats(R, inp.command); if (b.id) cmdById.set(b.id, inp.command); }
        break;
      case "Edit": { const n = linesIn(inp.new_string); R.linesTyped += n; noteFile(R, inp.file_path, n); break; }
      case "MultiEdit": { let n = 0; for (const ed of inp.edits || []) n += linesIn(ed?.new_string); R.linesTyped += n; noteFile(R, inp.file_path, n); break; }
      case "Write": { const n = linesIn(inp.content); R.linesTyped += n; noteFile(R, inp.file_path, n); if (inp.file_path) R.filesWritten.add(inp.file_path); break; }
      case "NotebookEdit": { const n = linesIn(inp.new_source); R.linesTyped += n; noteFile(R, inp.notebook_path, n); break; }
      case "Agent": case "Task": R.subagents++; break;
      case "WebSearch": R.webSearches++; break;
      case "WebFetch": R.webFetches++; break;
      case "ExitPlanMode": R.plans++; break;
      case "TodoWrite": R.todos += Array.isArray(inp.todos) ? inp.todos.length : 0; break;
      case "TaskCreate": R.todos++; break;
    }
  }
}

function handleToolResults(R, e, content, cmdById) {
  // the Write tool says whether it made a new file ("create") or replaced one ("update")
  const w = e.toolUseResult;
  if (w && typeof w.filePath === "string" && (w.type === "create" || w.type === "update")) {
    const bytes = typeof w.content === "string" ? Buffer.byteLength(w.content, "utf8") : 0;
    const made = R.created.get(w.filePath);
    if (made) made.bytes = bytes; // rewritten later: keep its latest size
    else if (w.type === "create") R.created.set(w.filePath, { bytes, lang: langOf(w.filePath) });
  }
  for (const b of content) {
    if (b?.type !== "tool_result") continue;
    R.toolResults++;
    if (b.is_error) R.toolErrors++;
    const cmd = cmdById.get(b.tool_use_id);
    if (!cmd || !cmd.includes("git commit")) continue;
    let text = typeof e.toolUseResult?.stdout === "string" ? e.toolUseResult.stdout : "";
    if (!text) text = typeof b.content === "string" ? b.content : Array.isArray(b.content) ? b.content.map((x) => x?.text || "").join("\n") : "";
    const heads = [...text.matchAll(/^\[[^\]\n]* ([0-9a-f]{7,40})\] (.*)$/gm)];
    heads.forEach((h, i) => {
      const seg = text.slice(h.index, heads[i + 1]?.index ?? text.length);
      const m = seg.match(/(\d+) files? changed(?:, (\d+) insertions?\(\+\))?(?:, (\d+) deletions?\(-\))?/);
      R.commits.set(h[1], { t: Date.parse(e.timestamp), lines: m ? +(m[2] || 0) + +(m[3] || 0) : 0, subject: h[2].slice(0, 120) });
    });
  }
}

function handlePrompt(R, e, content, t, st) {
  if (e.isCompactSummary) { R.compactions++; R.skipped.compact++; return 0; }
  if (e.isMeta) { R.skipped.meta++; return 0; }
  if (e.origin?.kind && e.origin.kind !== "human") { R.skipped.notHuman++; return 0; }
  let raw = typeof content === "string" ? content : content.filter((b) => b?.type === "text").map((b) => b.text || "").join("\n");
  const images = Array.isArray(content) ? content.filter((b) => b?.type === "image").length : 0;
  raw = raw.trim();
  if (/^\[Request interrupted by user/.test(raw)) { R.interrupts++; R.skipped.interrupt++; return 0; }
  if (AUTOMATED.test(raw)) { R.skipped.automated++; return 0; }
  const slash = raw.match(/<command-name>\/?([^<\s]+)<\/command-name>/);
  let text;
  if (slash) {
    inc(R.slash, "/" + slash[1]);
    text = ""; // "/model claude-fable-5" isn't something you said to Claude
  } else {
    if (raw.includes("<pasted_content")) R.pastes++;
    text = cleanPrompt(raw);
    if (text.startsWith("<") && !text.includes(" ")) { R.skipped.empty++; return 0; }
  }
  if (!text && !images && !slash) { R.skipped.empty++; return 0; }

  R.prompts++;
  R.images += images;
  const d = new Date(t);
  const h = d.getHours();
  R.hour[h]++; R.dow[d.getDay()]++;
  inc(R.perDay, localDay(t));
  const nightScore = (h < 6 ? h + 24 : h) * 60 + d.getMinutes();
  const latest = (h < 6 || h >= 20) && (!R.latestNight || nightScore > R.latestNight.score);
  if (latest) R.latestNight = { t, score: nightScore };
  const dayScore = h * 60 + d.getMinutes();
  if (h >= 4 && h < 12 && (!R.earliestMorning || dayScore < R.earliestMorning.score)) R.earliestMorning = { t, score: dayScore };
  weirdPrompt(R.x, text, t, st);
  if (!text) return 1;

  R.promptChars += text.length;
  R.longestPrompt = Math.max(R.longestPrompt, text.length);
  const norm = text.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, " ").replace(/\s+/g, " ").trim();
  if (norm && norm.length <= 24) inc(R.shortPrompts, norm);
  if (APPROVALS.has(norm)) R.approvals++;
  R.please += countMatches(RE.please, text);
  R.thanks += countMatches(RE.thanks, text);
  R.sorry += countMatches(RE.sorry, text);
  R.lol += countMatches(RE.lol, text);
  RE.swear.lastIndex = 0;
  for (const m of text.matchAll(RE.swear)) { R.swears++; inc(R.swearWords, m[1].toLowerCase()); }
  const letters = text.replace(/[^A-Za-z]/g, "");
  if (letters.length >= 8 && letters.replace(/[^A-Z]/g, "").length / letters.length >= 0.7) R.caps++;
  R.bangs += (text.match(/!/g) || []).length;
  if (/\?\s*$/.test(text)) R.questions++;
  R.emoji += countMatches(RE.emoji, text);
  if (RE.frustrated.test(text)) R.frustrated++;
  if (RE.bug.test(text)) R.bugPrompts++;
  if (text.length <= 1500) for (const w of text.toLowerCase().match(/[a-z][a-z']{2,}/g) || []) { // long prompts are mostly pasted logs
    if (w.length > 18 || STOP.has(w)) continue;
    R.words.set(w, (R.words.get(w) || 0) + 1);
  }
  return 1;
}

// One session's entries, in Claude Code's shape. Side files (sub-agents) add tokens and tool use, not prompts or time.
async function parseEvents(R, events, { id, side, seen }) {
  const year = R.year;
  const ts = [], cwdCount = {}, cmdById = new Map();
  const st = { side, lastAssistantT: 0, lastPromptT: 0, toolsSinceHuman: 0 };
  let prompts = 0;
  for await (const e of events) {
    if (e.type !== "user" && e.type !== "assistant") continue;
    const t = Date.parse(e.timestamp);
    if (Number.isNaN(t)) continue;
    if (!side && (R.files.oldest === null || t < R.files.oldest)) R.files.oldest = t;
    if (new Date(t).getFullYear() !== year) continue;
    if (e.uuid) {
      if (seen.uuids.has(e.uuid)) { R.dupes++; continue; } // copied into a forked/resumed session
      seen.uuids.add(e.uuid);
    }
    if (!side) {
      ts.push(t);
      if (e.cwd) cwdCount[e.cwd] = (cwdCount[e.cwd] || 0) + 1;
    }
    const content = e.message?.content;
    if (e.type === "assistant") { handleAssistant(R, e, seen, cmdById, t, st); if (!side) st.lastAssistantT = t; continue; }
    const isToolResult = Array.isArray(content) && content.some((b) => b?.type === "tool_result");
    if (isToolResult) { handleToolResults(R, e, content, cmdById); continue; }
    if (!side && content != null) prompts += handlePrompt(R, e, content, t, st);
  }
  if (side || ts.length < 2) return;
  const minutes = cappedMinutes(ts);
  if (minutes < 1) return;
  ts.sort((a, b) => a - b);
  for (const t of ts) R.activeDays.add(localDay(t));
  const cwd = Object.entries(cwdCount).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
  R.sessions.push({ id, start: ts[0], end: ts.at(-1), minutes, prompts, cwd, ts });
}

// tool: one of src/tools (Claude Code by default), or several added up (combineTools), each read with its own reader
export async function collectTranscripts({ year, log = () => {}, tool = claudeTool }) {
  const R = newRaw(year, tool);
  const all = [];
  for (const part of tool.parts || [tool]) {
    const { main, side } = part.find();
    if (!main.length) { if (tool.parts) log(`No ${part.app} session logs found (looked in ${part.where}).`); continue; }
    R.files.main += main.length;
    R.files.side += side.length;
    let bytes = 0;
    for (const f of [...main, ...side]) { try { bytes += fs.statSync(f).size; } catch {} }
    R.files.bytes += bytes;
    for (const f of main) R.files.mainIds.add(path.basename(f, ".jsonl"));
    const gb = bytes / 1e9, size = gb >= 0.1 ? ` (${gb.toFixed(1)} GB)` : bytes >= 1e6 ? ` (${Math.round(bytes / 1e6)} MB)` : "";
    log(`Reading ${main.length.toLocaleString()} ${part.app} session logs${side.length ? ` and ${side.length.toLocaleString()} ${part.sideLabel || "sub-agent logs"}` : ""}${size}...`);
    all.push(...main.map((f) => [f, false, part]), ...side.map((f) => [f, true, part]));
  }
  const seen = { uuids: new Set(), msgIds: new Set() };
  let done = 0, lastPct = -1;
  for (const [f, isSide, part] of all) {
    try { await parseEvents(R, part.events(f), { id: path.basename(f).replace(/\.[a-z]+$/i, ""), side: isSide, seen }); } catch (err) { log(`  skipped ${path.basename(f)}: ${err.message}`); }
    done++;
    const pct = Math.floor((done / all.length) * 10);
    if (pct !== lastPct) { lastPct = pct; log(`  ${pct * 10}%`); }
  }
  // which of the files the assistant made are still on this computer, and how big they are now
  for (const f of R.created.keys()) {
    try { const st = fs.statSync(f); if (st.isFile()) { R.createdOnDisk.files++; R.createdOnDisk.bytes += st.size; } } catch {}
  }
  return R;
}

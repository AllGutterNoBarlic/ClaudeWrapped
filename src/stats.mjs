// Turns raw tallies into the numbers, awards and archetype the story page shows.
import { localDay } from "./collect.mjs";
import { projectBaseName } from "./recover.mjs";
import { newWeird, weirdStats } from "./weird.mjs";
import { BENCH, costOf } from "./prices.mjs";
import claudeTool from "./tools/claude.mjs";
import { toolMeta, hasClaude } from "./tools/index.mjs";

const VERB_STOP = new Set(["the", "a", "an", "and", "this", "that", "more", "some", "wip", "all", "new", "initial", "first", "v1", "v2"]);
const DOW = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const sortDesc = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]);
const top = (obj, n, key = "name") => sortDesc(obj).slice(0, n).map(([k, v]) => ({ [key]: k, count: v }));
const round = (n, d = 0) => Math.round(n * 10 ** d) / 10 ** d;

export function prettyModel(id) {
  id = String(id).replace(/^[a-z0-9.-]+\//i, ""); // "anthropic/claude-sonnet-4" -> "claude-sonnet-4"
  let m = id.match(/^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/);
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? "." + m[3] : ""}`;
  m = id.match(/^claude-(\d)(?:-(\d))?-([a-z]+)/);
  if (m) return `${m[3][0].toUpperCase()}${m[3].slice(1)} ${m[1]}${m[2] ? "." + m[2] : ""}`;
  // other makers: "gpt-6.3-astra" -> "GPT-6.3 Astra", "gemini-2.5-pro" -> "Gemini 2.5 Pro"
  const words = id.replace(/:([\w.]+).*$/, " $1").replace(/-\d{8}$/, "").split(/[-_ ]+/).filter(Boolean);
  if (!words.length || id.length > 60) return id;
  const nice = words.map((w) => (/^(gpt|ai|llm|\d+(\.\d+)?[bkm])$/i.test(w) ? w.toUpperCase() : /^o\d/.test(w) ? w : w[0].toUpperCase() + w.slice(1)));
  if (/^GPT$/.test(nice[0]) && /^\d/.test(nice[1] || "")) nice.splice(0, 2, `GPT-${nice[1]}`);
  return nice.join(" ");
}
const aiOf = (s) => s.meta?.tool?.ai || "Claude";
const aisOf = (s) => { if (s.meta?.tool?.plural) return "AIs"; const a = aiOf(s); return /(s|x|z|ch|sh)$/i.test(a) ? a + "es" : a + "s"; };
const v = (s, one, many) => (s.meta?.tool?.plural ? many : one); // one assistant or several added up
const youAnd = (s) => { const n = s.meta?.tool?.names; return n?.length > 1 ? `You, ${n.slice(0, -1).join(", ")} and ${n.at(-1)}` : `You and ${aiOf(s)}`; };

export const hourLabel = (h) => `${h % 12 || 12} ${h < 12 ? "AM" : "PM"}`;
const timeLabel = (t) => { const d = new Date(t); const h = d.getHours(); return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const dateLabel = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });

// Words shared by many project names: "goose" in GooseKart, goose-clicker, IdleGoose... -> your recurring theme.
const THEME_STOP = new Set("app apps the and new test tests demo project projects folder claude code plugin plugins mod mods game games site web api tool tools main backup copy old legacy final temp tmp experiment experiments version server client stuff thing dev src lib core repo work".split(" "));
function findTheme(names) {
  const lower = names.map((n) => n.toLowerCase());
  const cands = new Set();
  for (const n of names) for (const w of n.split(/[^A-Za-z]+|(?<=[a-z])(?=[A-Z])/)) if (w.length >= 4 && !THEME_STOP.has(w.toLowerCase())) cands.add(w.toLowerCase());
  let best = null;
  for (const w of cands) {
    const hits = lower.filter((n) => n.includes(w));
    if (hits.length >= 3 && (!best || hits.length > best.count || (hits.length === best.count && w.length < best.word.length))) best = { word: w, count: hits.length, examples: names.filter((n) => n.toLowerCase().includes(w)).slice(0, 6) };
  }
  return best;
}

function streaks(days) {
  const sorted = [...days].sort();
  let longest = 0, run = 0, prev = null, start = null, best = [null, null];
  for (const d of sorted) {
    const cur = new Date(d + "T12:00:00");
    if (prev && Math.round((cur - prev) / 864e5) === 1) run++; else { run = 1; start = d; }
    if (run > longest) { longest = run; best = [start, d]; }
    prev = cur;
  }
  let current = 0;
  const set = new Set(sorted);
  const d = new Date();
  if (!set.has(localDay(d))) d.setDate(d.getDate() - 1); // a streak is still alive if you just haven't opened Claude yet today
  for (; set.has(localDay(d)); d.setDate(d.getDate() - 1)) current++;
  return { longest, current, longestRange: best };
}

// Archetypes: first match wins, the next few become badges.
export const ARCHETYPES = [
  { id: "night_owl", name: "Night Owl", emoji: "🦉", test: (s) => s.time.nightPct >= 35,
    line: (s) => `${s.time.nightPct}% of your prompts were sent between 10pm and 5am. The sun is a rumor to you.` },
  { id: "early_bird", name: "Early Bird", emoji: "🐓", test: (s) => s.time.morningPct >= 30,
    line: (s) => `${s.time.morningPct}% of your prompts landed before 9am. Disgusting. Respect.` },
  { id: "middle_manager", name: "Middle Manager", emoji: "📋", test: (s) => s.claudeWork.subagents >= 100,
    line: (s) => `You sent out ${s.claudeWork.subagents.toLocaleString()} sub-agents. You don't code anymore, you delegate to ${aisOf(s)} who delegate to ${aisOf(s)}.` },
  { id: "mad_scientist", name: "Mad Scientist", emoji: "🧪", test: (s) => s.projects.count >= 20,
    line: (s) => `${s.projects.count} projects. You don't finish projects, you collect them.` },
  { id: "commit_goblin", name: "Commit Goblin", emoji: "👺", test: (s) => s.git.commits >= 8 * Math.max(1, s.totals.activeDays) / 2 && s.git.commits >= 200,
    line: (s) => `${s.git.commits.toLocaleString()} commits. If it compiles, it ships.` },
  { id: "yes_chef", name: "Yes Chef", emoji: "🧑‍🍳", test: (s) => s.you.approvalPct >= 15,
    line: (s) => `${s.you.approvalPct}% of your prompts were basically "yes". ${aiOf(s)} ${v(s, "cooks", "cook")}, you nod.` },
  { id: "potty_mouth", name: "Potty Mouth", emoji: "🧼", test: (s) => s.you.swearsPer100 >= 2,
    line: (s) => `${s.you.swears.toLocaleString()} swears. ${aiOf(s)} ${v(s, "has", "have")} heard things.` },
  { id: "royalty", name: "Polite Royalty", emoji: "👑", test: (s) => s.you.politePer100 >= 10,
    line: (s) => `${(s.you.please + s.you.thanks).toLocaleString()} pleases and thank-yous. When the robots take over, you're safe.` },
  { id: "marathoner", name: "Marathoner", emoji: "🏃", test: (s) => s.sessions.avgMinutes >= 180,
    line: (s) => `Your average session ran ${round(s.sessions.avgMinutes / 60, 1)} hours. Stretch. Hydrate.` },
  { id: "speedrunner", name: "Speedrunner", emoji: "⚡", test: (s) => s.sessions.avgMinutes < 20 && s.sessions.count >= 50,
    line: (s) => `Average session: ${Math.round(s.sessions.avgMinutes)} minutes. In, out, shipped.` },
  { id: "exterminator", name: "Bug Exterminator", emoji: "🪳", test: (s) => s.you.bugPct >= 30,
    line: (s) => `${s.you.bugPct}% of your prompts were about bugs. They fear you.` },
  { id: "streak_freak", name: "Streak Freak", emoji: "🔥", test: (s) => s.time.streak.longest >= 21,
    line: (s) => `${s.time.streak.longest} days in a row. ${aiOf(s)} ${v(s, "is basically your roommate", "are basically your roommates")}.` },
  { id: "weekend_warrior", name: "Weekend Warrior", emoji: "🛡️", test: (s) => s.time.weekendPct >= 40,
    line: (s) => `${s.time.weekendPct}% of your prompts happened on weekends. Rest is for the weak.` },
  { id: "chaos_gremlin", name: "Chaos Gremlin", emoji: "🧨", test: (s) => s.weird.danger.rmrf + s.weird.danger.forcePush + s.weird.danger.resetHard >= 100,
    line: (s) => `${(s.weird.danger.rmrf + s.weird.danger.forcePush + s.weird.danger.resetHard).toLocaleString()} rm -rf's, force pushes and hard resets. You like to live dangerously.` },
  { id: "token_furnace", name: "Token Furnace", emoji: "🚂", test: (s) => s.tokens.total >= 1e9,
    line: (s) => `You burned through ${round(s.tokens.total / 1e9, 1)} billion tokens. Choo choo.` },
];
const FALLBACK = { id: "vibe_coder", name: "Vibe Coder", emoji: "🎧", line: (s) => `${youAnd(s)} just vibe. No notes.` };

function pickArchetype(s) {
  const hits = ARCHETYPES.filter((a) => { try { return a.test(s); } catch { return false; } });
  const pack = (a) => ({ id: a.id, name: a.name, emoji: a.emoji, line: a.line(s) });
  return { archetype: pack(hits[0] || FALLBACK), badges: hits.slice(1, 5).map(pack) };
}

export function buildStats(R, X, { year, name, tool = claudeTool }) {
  const sessionsFromLogs = R.sessions.length;
  const minutesFromLogs = R.sessions.reduce((a, s) => a + s.minutes, 0);
  const recMinutes = X.recovered.reduce((a, s) => a + s.minutes, 0);
  const infMinutes = X.inferred.reduce((a, s) => a + s.minutes, 0);
  const sessionCount = sessionsFromLogs + X.recovered.length + X.inferred.length;
  const totalMinutes = minutesFromLogs + recMinutes + infMinutes;
  const longestSession = R.sessions.reduce((a, s) => (s.minutes > a.minutes ? s : a), { minutes: 0 });

  const activeDays = new Set([...R.activeDays, ...X.extraDays, ...Object.keys(R.perDay)]); // a day you sent a prompt counts, even in a one-message session
  if (X.firstStart) activeDays.add(localDay(X.firstStart));
  const st = streaks(activeDays);
  const allStarts = [...R.sessions.map((s) => s.start), ...X.recovered.map((s) => s.start), ...X.inferred.map((s) => s.start)];
  if (X.firstStart) allStarts.push(X.firstStart);
  const firstDay = allStarts.length ? Math.min(...allStarts) : null;

  const P = R.prompts || 1;
  const pct = (n, d = P) => Math.round((100 * n) / Math.max(1, d));
  const night = [22, 23, 0, 1, 2, 3, 4].reduce((a, h) => a + R.hour[h], 0);
  const morning = [5, 6, 7, 8].reduce((a, h) => a + R.hour[h], 0);
  const peakHour = R.hour.indexOf(Math.max(...R.hour));
  const peakDow = R.dow.indexOf(Math.max(...R.dow));
  const busiest = sortDesc(R.perDay)[0];

  // calendar: prompts per day, plus days only known from git/backups/file changes
  const calendar = {};
  for (const d of activeDays) calendar[d] = R.perDay[d] || 0;
  for (const [d, n] of Object.entries(R.perDay)) calendar[d] = n;
  const calendarSources = {};
  for (const d of X.extraDays) if (!R.activeDays.has(d)) calendarSources[d] = "traces";

  const tokensTotal = R.tokens.input + R.tokens.output + R.tokens.cacheRead + R.tokens.cacheWrite;
  const modelTotal = Object.values(R.models).reduce((a, m) => a + m.messages, 0) || 1;
  const models = Object.entries(R.models)
    .map(([id, m]) => ({ id, name: prettyModel(id), messages: m.messages, output: m.output }))
    .reduce((acc, m) => { const ex = acc.find((x) => x.name === m.name); if (ex) { ex.messages += m.messages; ex.output += m.output; } else acc.push(m); return acc; }, [])
    .sort((a, b) => b.messages - a.messages)
    .map((m) => ({ ...m, share: round((100 * m.messages) / modelTotal, 1) }));

  // What the tokens would have cost at API list prices, per day Claude did any work for you,
  // next to Anthropic's published Claude Code numbers. A rough guide, not your bill.
  let usd = 0, unpriced = 0;
  const usdByName = {};
  for (const [id, m] of Object.entries(R.models)) {
    const c = costOf(id, m);
    if (c == null) { unpriced += (m.input || 0) + (m.output || 0) + (m.cacheRead || 0) + (m.write5m || 0) + (m.write1h || 0); continue; }
    usd += c;
    const n = prettyModel(id);
    usdByName[n] = (usdByName[n] || 0) + c;
  }
  const costDays = R.pricedDays?.size || R.usageDays?.size || activeDays.size;
  const usdPerDay = usd / Math.max(1, costDays);
  // only for Claude Code (or a wrapped that adds it up with others): the comparison is Anthropic's published Claude Code spend
  const cost = hasClaude(tool) && usd >= 1 ? {
    total: Math.round(usd), perDay: round(usdPerDay, 2), days: costDays,
    byModel: sortDesc(usdByName).filter(([, v]) => v >= 0.5).map(([name, v]) => ({ name, usd: Math.round(v) })), unpricedTokens: unpriced,
    avgPerDay: BENCH.avgPerDay, p90PerDay: BENCH.p90PerDay, source: BENCH.source,
    tier: usdPerDay >= BENCH.p90PerDay ? "top10" : usdPerDay >= BENCH.avgPerDay ? "above" : "below",
    timesAvg: round(usdPerDay / BENCH.avgPerDay, 1),
  } : null;

  // files Claude made for you (with its Write tool), how big, and how many are still around
  const made = [...(R.created || new Map()).values()];
  const madeBytes = made.reduce((a, f) => a + f.bytes, 0);
  const madeByLang = {};
  for (const f of made) madeByLang[f.lang] = (madeByLang[f.lang] || 0) + f.bytes;
  const files = made.length || X.folders?.files ? {
    created: made.length, bytes: madeBytes, biggest: made.reduce((a, f) => Math.max(a, f.bytes), 0),
    onDisk: R.createdOnDisk || { files: 0, bytes: 0 },
    types: sortDesc(madeByLang).filter(([, b]) => b > 0).slice(0, 6).map(([name, bytes]) => ({ name, bytes })),
    folders: X.folders?.files ? X.folders : null, // everything in your project folders: builds, games, dependencies, git
  } : null;

  const langTotal = Object.values(R.langLines).reduce((a, b) => a + b, 0) || 1;
  const languages = sortDesc(R.langLines).filter(([, n]) => n > 0).slice(0, 8).map(([name, lines]) => ({ name, lines, share: round((100 * lines) / langTotal, 1) }));
  const fileCounts = {};
  for (const [f, n] of Object.entries(R.fileEdits)) { const b = f.split(/[\\/]/).pop(); fileCounts[b] = (fileCounts[b] || 0) + n; }

  // git
  const commits = X.commits;
  const loc = commits.reduce((a, c) => a + c.loc, 0);
  const biggest = commits.reduce((a, c) => (c.loc > (a?.loc || 0) ? c : a), null);
  const verbs = {};
  for (const c of commits) {
    const w = (c.subject || "").replace(/^[a-z]+(\([^)]*\))?!?:\s*/i, "").split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g, "");
    if (w && w.length > 1 && !VERB_STOP.has(w)) verbs[w] = (verbs[w] || 0) + 1;
  }
  const lateCommits = commits.filter((c) => { const h = new Date(c.t).getHours(); return h >= 0 && h < 5; }).length;

  // projects
  const projects = X.projects.map((p) => ({ name: p.name, prompts: p.prompts, sessions: p.sessions, hours: round(p.minutes / 60, 1), commits: p.commits, loc: p.loc, first: p.first, copies: p.paths.length }));
  const byActivity = [...projects].sort((a, b) => (b.prompts + b.commits * 2) - (a.prompts + a.commits * 2));
  const births = [...projects].filter((p) => p.first).sort((a, b) => a.first - b.first);
  const theme = findTheme(projects.map((p) => p.name));
  const busiestProjectMonth = {};
  for (const p of births) { const m = new Date(p.first).toLocaleString("en-US", { month: "long" }); busiestProjectMonth[m] = (busiestProjectMonth[m] || 0) + 1; }

  const shortTop = sortDesc(R.shortPrompts).filter(([k]) => k.length >= 1).slice(0, 6).map(([text, count]) => ({ text, count }));
  const topWords = [...R.words.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([word, count]) => ({ word, count }));
  const swearTop = sortDesc(R.swearWords)[0];

  const s = {
    meta: {
      year, name: name || null, generatedAt: new Date().toISOString(), version: "0.2.0", tool: toolMeta(tool),
      firstDay, oldestLog: R.files.oldest, logs: R.files.main, subLogs: R.files.side, gb: round(R.files.bytes / 1e9, 1),
      recoveredSessions: X.recovered.length, inferredSessions: X.inferred.length, traceDays: Object.keys(calendarSources).length,
      reposScanned: X.reposScanned, deep: !!X.deep,
      cleanupDays: X.cleanupDays,
      logsTrimmed: X.cleanupDays != null && firstDay != null && (Date.now() - firstDay) / 864e5 > X.cleanupDays,
    },
    totals: {
      prompts: R.prompts, sessions: sessionCount, hours: round(totalMinutes / 60), activeDays: activeDays.size,
      projects: projects.length, commits: commits.length, loc, linesTyped: R.linesTyped, tokens: tokensTotal,
    },
    time: {
      hour: R.hour, dow: R.dow, peakHour, peakHourLabel: hourLabel(peakHour), peakDow, peakDowLabel: DOW[peakDow],
      nightPct: pct(night), morningPct: pct(morning), weekendPct: pct(R.dow[0] + R.dow[6]),
      latestNight: R.latestNight ? { time: timeLabel(R.latestNight.t), date: new Date(R.latestNight.t).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" }) } : null,
      earliest: R.earliestMorning ? { time: timeLabel(R.earliestMorning.t), date: dateLabel(R.earliestMorning.t) } : null,
      busiestDay: busiest ? { date: busiest[0], label: new Date(busiest[0] + "T12:00:00").toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }), prompts: busiest[1] } : null,
      calendar, calendarSources, streak: st,
    },
    sessions: {
      count: sessionCount, avgMinutes: round(totalMinutes / Math.max(1, sessionCount), 1),
      longestMinutes: Math.round(longestSession.minutes || 0), longestStart: longestSession.start ? dateLabel(longestSession.start) : null,
      fromLogs: sessionsFromLogs, recovered: X.recovered.length, inferred: X.inferred.length,
    },
    tokens: {
      input: R.tokens.input, output: R.tokens.output, cacheRead: R.tokens.cacheRead, cacheWrite: R.tokens.cacheWrite, total: tokensTotal,
      words: Math.round(R.tokens.output * 0.75), warAndPeace: round((R.tokens.output * 0.75) / 587000, 1),
      rereadPct: pct(R.tokens.cacheRead, tokensTotal), thinkingHours: round(R.thinkingMs / 3.6e6, 1),
    },
    models,
    cost,
    claudeWork: {
      tools: top(R.tools, 8), toolCalls: R.toolCalls, toolErrors: R.toolErrors, errorPct: pct(R.toolErrors, R.toolResults),
      commands: top(R.commands, 6), gitSubs: top(R.gitSubs, 5), cd: R.cd,
      subagents: R.subagents, webSearches: R.webSearches, webFetches: R.webFetches, mcpServers: R.mcpServers.size,
      plans: R.plans, todos: R.todos, compactions: R.compactions, apiErrors: R.apiErrors,
    },
    code: {
      linesTyped: R.linesTyped, pages: Math.round(R.linesTyped / 50), stackMeters: round((R.linesTyped / 50) * 0.0001, 1),
      topFiles: top(fileCounts, 5), uniqueFiles: Object.keys(R.fileEdits).length, filesCreated: R.filesWritten.size, languages,
    },
    files,
    git: {
      commits: commits.length, loc, fromLogs: commits.filter((c) => !c.recovered).length, fromRepos: commits.filter((c) => c.recovered).length,
      biggest: biggest ? { subject: biggest.subject, loc: biggest.loc, date: dateLabel(biggest.t), project: biggest.project ? biggest.project.path.split("/").pop() : null } : null,
      topVerbs: top(verbs, 5, "word"), lateNight: lateCommits,
    },
    projects: {
      count: projects.length, top: byActivity.slice(0, 5), theme,
      births: births.map((p) => ({ name: p.name, date: dateLabel(p.first), month: new Date(p.first).getMonth() })),
      busiestMonth: sortDesc(busiestProjectMonth)[0] || null,
    },
    you: {
      please: R.please, thanks: R.thanks, sorry: R.sorry, lol: R.lol, swears: R.swears, swearTop: swearTop ? swearTop[0] : null,
      caps: R.caps, bangs: R.bangs, questions: R.questions, emoji: R.emoji, images: R.images, pastes: R.pastes,
      interrupts: R.interrupts, approvals: R.approvals, approvalPct: pct(R.approvals), frustrated: R.frustrated,
      avgLength: Math.round(R.promptChars / P), longest: R.longestPrompt, shortTop, topWords,
      slash: top(R.slash, 5), politePer100: round((100 * (R.please + R.thanks)) / P, 1), swearsPer100: round((100 * R.swears) / P, 1),
      bugPct: pct(R.bugPrompts),
    },
    claude: R.claude,
  };
  s.weird = weirdStats(R, s, year, activeDays);
  Object.assign(s, pickArchetype(s));
  return s;
}

// Fake but plausible stats, for previews and screenshots.
// Invented data for previews. With another tool, the same invented person used that assistant instead, a bit less.
export function demoStats(year, tool = claudeTool) {
  const other = tool.id !== "claude", k = other ? 0.6 : 1;
  const hour = [310, 260, 190, 120, 60, 22, 18, 30, 55, 90, 140, 160, 150, 170, 180, 190, 210, 240, 260, 300, 330, 360, 380, 350].map((n) => Math.round(n * k));
  const prompts = hour.reduce((a, b) => a + b, 0);
  const calendar = {};
  const start = new Date(year, 2, 9);
  for (let d = new Date(start); d <= new Date(year, 11, 14); d.setDate(d.getDate() + 1)) {
    const r = Math.sin(d.getTime() / 864e5) * 0.5 + 0.5;
    if (r > 0.25) calendar[localDay(d)] = Math.round(r * 60);
  }
  const R = {
    prompts, hour, dow: [620, 540, 610, 650, 700, 690, 690], perDay: calendar, activeDays: new Set(Object.keys(calendar)),
    files: { main: 212, side: 640, bytes: 3.2e9, oldest: new Date(year, 8, 1).getTime(), mainIds: new Set() },
    sessions: Array.from({ length: other ? 100 : 160 }, (_, i) => ({ id: "demo" + i, start: new Date(year, 2, 9).getTime() + i * 1.6e8, end: 0, minutes: i === 40 ? 611 : 70 + (i % 9) * 22, prompts: 28, cwd: null, ts: [] })),
    models: other ? {
      "gpt-6.3-codex": { messages: 31000, output: 1.6e7, input: 9e6, cacheRead: 8.1e9, write5m: 0, write1h: 0 },
      "gpt-6-mini": { messages: 9000, output: 3e6, input: 2e6, cacheRead: 1.2e9, write5m: 0, write1h: 0 },
      "codex-auto-review": { messages: 4000, output: 1e6, input: 1e6, cacheRead: 0.5e9, write5m: 0, write1h: 0 },
    } : {
      "claude-opus-5-5": { messages: 52000, output: 2.6e7, input: 12e6, cacheRead: 14e9, write5m: 210e6, write1h: 210e6 },
      "claude-sonnet-5-5": { messages: 21000, output: 1.1e7, input: 5e6, cacheRead: 5.4e9, write5m: 90e6, write1h: 60e6 },
      "claude-haiku-5-5": { messages: 6000, output: 4e6, input: 1e6, cacheRead: 0.6e9, write5m: 30e6, write1h: 0 },
    },
    thinkingMs: 97 * 3.6e6, apiErrors: 41, compactions: 63,
    tools: other ? { Shell: 17400, Edit: 5200, ViewImage: 900, Write: 1100, TodoWrite: 600, WebSearch: 120, MCP: 380 } : { Bash: 18200, Read: 9100, Edit: 8800, Write: 2100, Grep: 1900, Agent: 420, WebSearch: 160, MCP: 900 },
    toolCalls: other ? 25700 : 41580, toolErrors: other ? 1100 : 2300, toolResults: other ? 25600 : 41500,
    mcpServers: new Set(["a", "b", "c"]), commands: other ? { rg: 4100, git: 3900, sed: 2600, cat: 1700, npm: 1400, node: 900 } : { git: 6100, npm: 2300, node: 1500, ls: 900, python: 700, grep: 500 }, gitSubs: { status: 1900, add: 1200, commit: 1100, diff: 800, log: 600 }, cd: 1400,
    linesTyped: other ? 238000 : 412000, langLines: { TypeScript: 190000, JavaScript: 70000, CSS: 41000, Markdown: 30000, Python: 21000, HTML: 18000, JSON: 12000 },
    fileEdits: { "src/App.tsx": 412, "index.html": 333, "styles.css": 290, "README.md": 120, "game.ts": 260 }, filesWritten: new Set(Array.from({ length: 1900 }, (_, i) => i)),
    subagents: 420, webSearches: 160, webFetches: 210, plans: 34, todos: 900,
    please: 640, thanks: 410, sorry: 22, lol: 180, swears: 96, swearWords: { damn: 50, wtf: 30 }, caps: 41, bangs: 1300, questions: 1700, emoji: 75,
    images: 310, pastes: 120, interrupts: 260, approvals: 720, frustrated: 190, bugPrompts: 1500, promptChars: prompts * 140, longestPrompt: 9200,
    shortPrompts: { yes: 310, "do it": 190, continue: 160, ok: 120, "looks good": 60 }, words: new Map([["game", 900], ["make", 850], ["button", 520], [other ? tool.id : "claude", 410], ["goose", 380], ["page", 300]]),
    latestNight: { t: new Date(year, 6, 17, 5, 41).getTime() }, earliestMorning: { t: new Date(year, 3, 2, 6, 2).getTime() },
    slash: { "/review": 40, "/compact": 31, "/init": 12 },
    claude: other ? { absRight: 9, youreRight: 160, apologies: 31, perfect: 420, letMe: 2100, greatCall: 40 } : { absRight: 287, youreRight: 512, apologies: 74, perfect: 1300, letMe: 22000, greatCall: 140 },
    commits: new Map(), year,
    x: Object.assign(newWeird(), {
      nick: { bro: 41, buddy: 12 }, why: 133, tired: 27, food: { coffee: 31, pizza: 9 }, love: 88, hate: 14, elongated: { soooo: 19, nooo: 7 },
      longestWord: "notificationsettingspanel", saidClaude: 302, replyMs: Array.from({ length: 99 }, (_, i) => 9000 + i * 700),
      onRead: { ms: 4.2 * 864e5, t: new Date(year, 5, 3).getTime() },
      minuteOfDay: Object.assign(Array(1440).fill(0), { 671: 6, 1391: 5, 260: 3, 213: 4 }), perHour: { [`${year}-07-17T02`]: 96 },
      longestReply: { words: 4100, t: new Date(year, 4, 2).getTime() }, longestThink: { ms: 412000, t: new Date(year, 8, 9).getTime() },
      longestWrite: { lines: 2140, file: "game.ts", t: new Date(year, 6, 1).getTime() }, unsupervised: { n: 412, t: new Date(year, 9, 12).getTime() },
      rmrf: 61, forcePush: 9, resetHard: 14, sudo: 3, kill: 77, installs: 412, ports: { 3000: 1100, 5173: 640 }, debugPrints: 2900, todosLeft: 140,
      screenshots: 810, domains: { "github.com": 120, "developer.mozilla.org": 44, "stackoverflow.com": 31 },
      searches: ["goose flap physics", "how to make pixel art not blurry css", "is it bad to have 40 browser tabs open"],
      oddFiles: { "game_final_v2.ts": 3, "backup_old.css": 1 },
      shouldWork: 412, foundIt: 233, actually: 391, hmm: 12, claudeBangs: 5200, claudeEmoji: { "✅": 340, "🎉": 12 },
    }),
  };
  const names = ["GooseKart", "GoosePinball", "goose-clicker", "IdleGoose", "BananaStand", "PixelPanic", "SnackOverflow", "honk-api", "TaxGoblin", "BeatBuddy", "NapTimer", "Bugzapper", "HexHatch", "PocketGolf", "NeonNoodle", "StickyNotes", "GooseChase", "MuddyMaze", "PuddleDash", "CloudCrab", "MoonMail", "OrbitOats"];
  const X = {
    firstStart: new Date(year, 2, 9).getTime(), cleanupDays: other ? null : 30, extraDays: new Set(), reposScanned: 31, recovered: [], inferred: [],
    folders: { files: 412000, bytes: 61.3e9, folders: 22, kinds: { yours: 2.3e9, media: 3.8e9, models: 0, builds: 18.4e9, deps: 29.8e9, git: 7e9 }, biggestFile: 2.1e9, partial: false, seconds: 40,
      top: [
        { name: "GooseKart", bytes: 21e9, files: 88000, type: "a Unity game", kinds: { builds: 9.2e9, deps: 8.1e9, media: 2.9e9, yours: 0.8e9 }, ext: [[".pck", 6e9], [".asset", 3e9], [".png", 1.1e9]], big: { ext: ".zip", bytes: 2.1e9 } },
        { name: "GoosePinball", bytes: 12.4e9, files: 61000, type: "a Godot game", kinds: { builds: 6e9, deps: 4e9, media: 2.4e9 }, ext: [[".pck", 5e9]], big: { ext: ".pck", bytes: 1.2e9 } },
        { name: "SnackOverflow", bytes: 4.1e9, files: 120000, type: "a Next.js site", kinds: { deps: 3.6e9, yours: 0.5e9 }, ext: [[".js", 2e9]], big: { ext: ".node", bytes: 9e7 } },
        { name: "PixelPanic", bytes: 2.2e9, files: 9000, type: "a browser game", kinds: { media: 1.4e9, deps: 0.8e9 }, ext: [[".png", 1.2e9]], big: { ext: ".wav", bytes: 6e7 } },
        { name: "BeatBuddy", bytes: 1.6e9, files: 4000, type: "an Electron app", kinds: { builds: 1.1e9, deps: 0.5e9 }, ext: [[".exe", 1e9]], big: { ext: ".exe", bytes: 1.4e8 } },
      ],
      bottom: [
        { name: "StickyNotes", bytes: 3400, files: 2, type: "a web page", kinds: { yours: 3400 }, ext: [[".html", 2900], [".md", 500]], big: { ext: ".html", bytes: 2900 } },
        { name: "MoonMail", bytes: 21000, files: 5, type: "a Python project", kinds: { yours: 21000 }, ext: [[".py", 18000]], big: { ext: ".py", bytes: 9000 } },
        { name: "OrbitOats", bytes: 88000, files: 9, type: "a JavaScript project", kinds: { yours: 88000 }, ext: [[".js", 70000]], big: { ext: ".js", bytes: 40000 } },
      ] },
    projects: names.map((n, i) => ({ name: n, paths: [n], sessions: 30 - i, prompts: 900 - i * 37, minutes: 6000 - i * 200, commits: 120 - i * 5, loc: 30000 - i * 1200, first: new Date(year, 2 + Math.floor(i / 2.5), 3 + i).getTime() })),
    commits: Array.from({ length: other ? 780 : 1312 }, (_, i) => ({ t: new Date(year, 3, 1).getTime() + i * 2e7, loc: 180, subject: ["Fix flap physics", "Add goose hats", "Refactor honk logic", "Fix the fix"][i % 4] })),
  };
  const ms = Object.values(R.models), sum = (k) => ms.reduce((a, m) => a + m[k], 0);
  R.tokens = { input: sum("input"), output: sum("output"), cacheRead: sum("cacheRead"), cacheWrite: sum("write5m") + sum("write1h") };
  R.usageDays = R.activeDays;
  const kinds = ["TypeScript", "TypeScript", "TypeScript", "JavaScript", "CSS", "Markdown", "Python", "HTML", "JSON"];
  R.created = new Map(Array.from({ length: 1900 }, (_, i) => [`demo/${i}`, { bytes: 2000 + ((i * 7919) % 14000), lang: kinds[i % kinds.length] }]));
  R.createdOnDisk = { files: 1430, bytes: 13.9e6 };
  X.commits[7] = { t: new Date(year, 7, 12).getTime(), loc: 8124, subject: "Rewrite the entire game loop at 3am" };
  return buildStats(R, X, { year, name: "Demo", tool });
}

export { projectBaseName };

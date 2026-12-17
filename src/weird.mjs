// The odd, personal and slightly unhinged stats. Collected alongside everything else in collect.mjs.
import path from "node:path";

const RE = {
  nick: /\b(dude|bro|bruh|buddy|bud|homie|my guy|my man|my dude|bestie|fam|pal|mate|champ|chief)\b/gi,
  why: /^\s*why\b/i,
  tired: /\b(i'?m (so |really |very )?(tired|exhausted|sleepy|dead)|need (to )?sleep|going to (bed|sleep)|go to bed|bedtime|so late|it'?s late|its late|up all night|can'?t sleep|so tired)\b/i,
  food: /\b(coffee|pizza|snacks?|hungry|lunch|dinner|breakfast|tea|beer|tacos?|burgers?|ramen|cereal|sandwich|energy drink|red bull|caffeine|donuts?|nachos|sushi|wings)\b/gi,
  love: /\b(i love (it|this|that|you|how)|love (it|this|that)|loving (it|this))\b/i,
  hate: /\b(i hate (it|this|that|how)|hate (it|this|that))\b/i,
  elongated: /\b[a-z]*([a-z])\1{2,}[a-z]*\b/gi,
  longWord: /\b[a-z]{14,30}\b/g,
  claude: /\bclaude\b/gi,
  // Claude's side
  shouldWork: /\b(should (now )?work( now)?|should be (fixed|working) now|this should fix|that should fix|should fix (it|this|the))\b/gi,
  foundIt: /\b(found (it|the (bug|issue|problem|culprit))|I see the (issue|problem|bug)|there it is|that'?s the (bug|culprit))\b/gi,
  actually: /(^|[.!?]\s+)Actually,/g,
  hmm: /\bhm+m\b/gi,
  emoji: /\p{Extended_Pictographic}/gu,
  // commands
  rmrf: /^(rm\s+(-[a-z]*r[a-z]*\b|--recursive)|(Remove-Item|ri|rm|del|rd|rmdir)\b.*\s-Recurse\b|(rmdir|rd)\s+\/s\b|shutil\.rmtree)/i,
  forcePush: /^git\b.*\bpush\b.*\s(--force\S*|-f)(\s|$)/,
  resetHard: /^git\b.*\breset\s+--hard\b/,
  sudo: /^sudo\s/,
  kill: /^(kill|pkill|killall|taskkill|Stop-Process|spps)\b/i,
  installs: /^((npm|pnpm|yarn|bun)\s+(install|i|add|ci)\b|(pip3?|uv pip)\s+install\b|python\d*(\.exe)?\s+-m\s+pip\s+install\b|(cargo|brew|winget|choco|scoop|apt|apt-get)\s+(add|install)\b|go\s+get\b|dotnet\s+add\s+package\b)/i,
  port: /(?:localhost|127\.0\.0\.1|0\.0\.0\.0):(\d{2,5})\b|--port[= ](\d{2,5})\b/g,
  debugPrint: /console\.(log|debug)\(|\bprint\(|\bDebug\.Log(Warning|Error)?\(|\bprintln!?\(|\bfmt\.Print|System\.out\.print|\bGD\.Print\(/g,
  todo: /\b(TODO|FIXME|HACK)\b/g,
  oddFile: /final.*(v\d|\d|final|fix|new|real)|(v\d|fix|new|real).*final|[ _-]copy\b|copy of|\(\d\)|\.bak$|\.old$|_old\b|_backup|backup_|untitled|asdf|_fixed\b|_new\d*\.|_v\d+_|_real\b|_actual\b|_test\d+\.|temp\d+\./i,
};

// Web searches kept for the details panel are only ones that look harmless: no keys, passwords, emails, URLs or file paths.
const SECRETISH = /(sk-[a-z0-9]|api[_ -]?key|pass(word|wd)\b|secret|token|bearer|ghp_|gho_|akia|-----begin|[a-z0-9+/=_-]{32,}|[\w.+-]+@[\w-]+\.[a-z]{2,}|https?:\/\/|www\.|[a-z]:\\|[a-z]:\/|\/users\/|\/home\/|\\\\)/i;
export function snippet(text, max = 170) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (s.length < 12 || SECRETISH.test(s)) return null;
  return s.length > max ? s.slice(0, max - 3).replace(/\s+\S*$/, "") + "…" : s;
}

const inc = (o, k, n = 1) => { o[k] = (o[k] || 0) + n; };
const count = (re, s) => { re.lastIndex = 0; let n = 0; while (re.exec(s)) n++; return n; };
function reservoir(arr, seenKey, holder, item, k) {
  holder[seenKey]++;
  if (arr.length < k) arr.push(item);
  else { const j = Math.floor(Math.random() * holder[seenKey]); if (j < k) arr[j] = item; }
}

// Scripts passed inside quotes, heredocs or here-strings aren't commands: `node -e "const x = 1"` is node, not const.
export function commandOnly(cmd) {
  return String(cmd || "")
    .replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(?=\n|$)/g, "")
    .replace(/@(['"])\r?\n[\s\S]*?\r?\n\1@/g, "''")
    .replace(/'[^']*'/g, "''")
    .replace(/"[^"]*"/g, '""');
}

export function newWeird(nameRe = RE.claude) {
  return {
    nameRe, // the assistant's name, for counting how often you typed it
    nick: {}, why: 0, tired: 0, food: {}, love: 0, hate: 0, elongated: {}, longestWord: "", saidClaude: 0,
    replyMs: [], onRead: null, minuteOfDay: Array(1440).fill(0), perHour: {},
    longestReply: null, longestThink: null, longestWrite: null, unsupervised: null,
    rmrf: 0, forcePush: 0, resetHard: 0, sudo: 0, kill: 0, installs: 0, ports: {}, debugPrints: 0, todosLeft: 0,
    screenshots: 0, domains: {}, searches: [], searchSeen: 0, oddFiles: {},
    shouldWork: 0, foundIt: 0, actually: 0, hmm: 0, claudeBangs: 0, claudeEmoji: {},
  };
}

// --- hooks called from collect.mjs ---

export function weirdPrompt(X, text, t, st) {
  const d = new Date(t);
  X.minuteOfDay[d.getHours() * 60 + d.getMinutes()]++;
  const hk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}`;
  inc(X.perHour, hk);
  // how fast you answered Claude, and how long you left it hanging
  if (st.lastAssistantT && st.lastAssistantT > (st.lastPromptT || 0)) {
    const ms = t - st.lastAssistantT;
    if (ms > 0 && ms < 3.6e6) X.replyMs.push(ms);
    if (ms <= 30 * 864e5 && (!X.onRead || ms > X.onRead.ms)) X.onRead = { ms, t };
  }
  st.lastPromptT = t;
  st.toolsSinceHuman = 0;
  if (!text) return;

  RE.nick.lastIndex = 0;
  for (const m of text.matchAll(RE.nick)) inc(X.nick, m[1].toLowerCase());
  if (RE.why.test(text)) X.why++;
  if (RE.tired.test(text)) X.tired++;
  RE.food.lastIndex = 0;
  for (const m of text.matchAll(RE.food)) inc(X.food, m[1].toLowerCase().replace(/s$/, "").replace(/^taco$/, "taco"));
  if (RE.love.test(text)) X.love++;
  if (RE.hate.test(text)) X.hate++;
  X.saidClaude += count(X.nameRe || RE.claude, text);
  if (text.length <= 1500) {
    RE.elongated.lastIndex = 0;
    for (const m of text.matchAll(RE.elongated)) {
      const w = m[0].toLowerCase();
      if (w.length > 24 || new Set(w).size < 2 || /^(www|xxx|iii)/.test(w)) continue;
      inc(X.elongated, w);
    }
    RE.longWord.lastIndex = 0;
    for (const m of text.matchAll(RE.longWord)) {
      const w = m[0], vowels = (w.match(/[aeiouy]/g) || []).length / w.length;
      if (w.length > X.longestWord.length && vowels >= 0.28 && vowels <= 0.6 && !/[^aeiouy]{5}/.test(w) && !/(.)\1{2}/.test(w)) X.longestWord = w;
    }
  }
}

export function weirdReply(X, e, u, t, st) {
  if (e.thinkingDurationMs > 0 && (!X.longestThink || e.thinkingDurationMs > X.longestThink.ms)) X.longestThink = { ms: e.thinkingDurationMs, t };
}

export function weirdText(X, text, t) {
  const words = (text.match(/\S+/g) || []).length;
  if (!X.longestReply || words > X.longestReply.words) X.longestReply = { words, t };
  X.shouldWork += count(RE.shouldWork, text);
  X.foundIt += count(RE.foundIt, text);
  X.actually += count(RE.actually, text);
  X.hmm += count(RE.hmm, text);
  X.claudeBangs += (text.match(/!/g) || []).length;
  RE.emoji.lastIndex = 0;
  for (const m of text.matchAll(RE.emoji)) inc(X.claudeEmoji, m[0]);
}

export function weirdTool(X, b, t, st) {
  if (!st.side) {
    st.toolsSinceHuman = (st.toolsSinceHuman || 0) + 1;
    if (!X.unsupervised || st.toolsSinceHuman > X.unsupervised.n) X.unsupervised = { n: st.toolsSinceHuman, t };
  }
  const inp = b.input || {};
  if (/screenshot/i.test(b.name) || (typeof inp.action === "string" && /^(screenshot|zoom)$/.test(inp.action))) X.screenshots++;
  if ((b.name === "Bash" || b.name === "PowerShell" || b.name === "Shell") && typeof inp.command === "string") {
    const c = inp.command;
    for (let seg of commandOnly(c).split(/&&|\|\||;|\||\r?\n/)) {
      seg = seg.trim().replace(/^[&(]\s*/, "").replace(/^(\w+=\S*\s+)+/, "");
      if (!seg) continue;
      if (RE.sudo.test(seg)) { X.sudo++; seg = seg.replace(RE.sudo, ""); }
      if (RE.rmrf.test(seg)) X.rmrf++;
      if (RE.forcePush.test(seg)) X.forcePush++;
      if (RE.resetHard.test(seg)) X.resetHard++;
      if (RE.kill.test(seg)) X.kill++;
      if (RE.installs.test(seg)) X.installs++;
    }
    RE.port.lastIndex = 0;
    for (const m of c.matchAll(RE.port)) { const p = m[1] || m[2]; if (p && +p >= 80) inc(X.ports, p); }
  }
  const written = b.name === "Write" ? inp.content : b.name === "Edit" ? inp.new_string : b.name === "MultiEdit" ? (inp.edits || []).map((x) => x?.new_string || "").join("\n") : null;
  if (typeof written === "string") {
    X.debugPrints += count(RE.debugPrint, written);
    X.todosLeft += count(RE.todo, written);
    const file = inp.file_path ? path.basename(inp.file_path) : null;
    if (file && RE.oddFile.test(file)) inc(X.oddFiles, file);
    if (b.name === "Write" && file) {
      const lines = written.split("\n").length;
      if (!X.longestWrite || lines > X.longestWrite.lines) X.longestWrite = { lines, file, t };
    }
  }
  if (b.name === "WebFetch" && typeof inp.url === "string") {
    try { inc(X.domains, new URL(inp.url).hostname.replace(/^www\./, "")); } catch {}
  }
  if (b.name === "WebSearch" && typeof inp.query === "string") {
    const q = snippet(inp.query, 110);
    if (q) reservoir(X.searches, "searchSeen", X, q, 30);
  }
}

// --- turning the tallies into card-ready stats ---

const SYNODIC = 29.530588853;
const NEW_MOON_REF = Date.UTC(2000, 0, 6, 18, 14);
const moonPhase = (t) => { const p = ((t - NEW_MOON_REF) / 864e5 / SYNODIC) % 1; return p < 0 ? p + 1 : p; };
const pad = (n) => String(n).padStart(2, "0");
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dateLabel = (t) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const top = (o) => Object.entries(o).sort((a, b) => b[1] - a[1])[0] || null;

export function durationLabel(ms) {
  const s = Math.round(ms / 1000), m = Math.floor(s / 60), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d >= 1) return `${d} ${d === 1 ? "day" : "days"}${h % 24 ? ` ${h % 24}h` : ""}`;
  if (h >= 1) return `${h}h ${m % 60}m`;
  if (m >= 1) return `${m} min ${s % 60}s`;
  return `${s} seconds`;
}

function thanksgiving(y) { const d = new Date(y, 10, 1); return new Date(y, 10, 1 + ((4 - d.getDay() + 7) % 7) + 21); }

export function weirdStats(R, s, year, activeDays) {
  const X = R.x;
  const now = Date.now();
  const perDay = R.perDay;
  const active = new Set(activeDays);

  const holidays = [
    ["New Year's Day", new Date(year, 0, 1)], ["Valentine's Day", new Date(year, 1, 14)], ["Pi Day", new Date(year, 2, 14)],
    ["St. Patrick's Day", new Date(year, 2, 17)], ["April Fools' Day", new Date(year, 3, 1)], ["May the 4th", new Date(year, 4, 4)],
    ["Halloween", new Date(year, 9, 31)], ["Thanksgiving (US)", thanksgiving(year)], ["Christmas Eve", new Date(year, 11, 24)],
    ["Christmas", new Date(year, 11, 25)], ["New Year's Eve", new Date(year, 11, 31)],
  ].filter(([, d]) => d.getTime() <= now && active.has(dayKey(d))).map(([name, d]) => ({ name, date: dateLabel(d), prompts: perDay[dayKey(d)] || 0 }));

  const friday13 = [];
  for (let m = 0; m < 12; m++) { const d = new Date(year, m, 13); if (d.getDay() === 5 && d.getTime() <= now && active.has(dayKey(d))) friday13.push({ date: dateLabel(d), prompts: perDay[dayKey(d)] || 0 }); }

  // full moons: which lunations' full-moon nights had you online
  const lunation = (t) => Math.floor((t - NEW_MOON_REF) / 864e5 / SYNODIC);
  const moonsOnline = new Set();
  for (const k of active) { const t = new Date(k + "T23:00:00").getTime(); if (Math.abs(moonPhase(t) - 0.5) < 0.034) moonsOnline.add(lunation(t)); }
  let moonsSoFar = 0;
  for (let k = lunation(new Date(year, 0, 1).getTime()) - 1; ; k++) {
    const full = NEW_MOON_REF + (k + 0.5) * SYNODIC * 864e5;
    if (full > now || full > new Date(year + 1, 0, 1).getTime()) break;
    if (full >= new Date(year, 0, 1).getTime()) moonsSoFar++;
  }

  const angel = [["11:11", [671, 1391], "Make a wish."], ["4:20", [260, 980], "Nice."], ["3:33", [213, 933], "Spooky."], ["12:34", [754, 34], "Very satisfying."]]
    .map(([label, mins, quip]) => ({ label, count: mins.reduce((a, m) => a + X.minuteOfDay[m], 0), quip })).filter((a) => a.count > 0);
  const uh = top(X.perHour);
  const unhinged = uh ? (() => { const d = new Date(uh[0] + ":00:00"); const h = d.getHours(); const lab = (x) => `${x % 12 || 12} ${x < 12 ? "AM" : "PM"}`;
    return { label: `${d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" })}, ${lab(h)}–${lab((h + 1) % 24)}`, prompts: uh[1] }; })() : null;

  const days = [...active].sort();
  let longestBreak = null;
  for (let i = 1; i < days.length; i++) {
    const gap = Math.round((new Date(days[i] + "T12:00:00") - new Date(days[i - 1] + "T12:00:00")) / 864e5) - 1;
    if (gap > 0 && (!longestBreak || gap > longestBreak.days)) longestBreak = { days: gap, from: dateLabel(new Date(days[i - 1] + "T12:00:00").getTime() + 864e5), to: dateLabel(new Date(days[i] + "T12:00:00").getTime() - 864e5) };
  }

  const tk = s.tokens;
  const riceTonnes = (tk.total * 0.025) / 1e6;
  const walkKm = s.totals.hours * 5;
  const linesKm = (s.code.linesTyped * 0.1) / 1000;
  const nick = top(X.nick), food = top(X.food), stretched = top(X.elongated), port = top(X.ports), cEmoji = top(X.claudeEmoji);
  const oddFiles = Object.entries(X.oddFiles).sort((a, b) => b[1] - a[1]);
  const finalFile = oddFiles.find(([f]) => /final/i.test(f) && /v\d|\d|final.*final/i.test(f)) || oddFiles.find(([f]) => /final|copy|\(\d\)/i.test(f)) || oddFiles[0];

  return {
    calendar: { holidays, friday13, fullMoons: moonsOnline.size, moonsSoFar, angel, unhinged },
    units: {
      riceTonnes: Math.round(riceTonnes), whales: Math.round((riceTonnes / 150) * 10) / 10,
      walkKm: Math.round(walkKm), earthPct: Math.round((walkKm / 40075) * 100),
      talkHours: Math.round(tk.words / 150 / 60), linesKm: Math.round(linesKm), marathons: Math.round((linesKm / 42.195) * 10) / 10,
      tweets: Math.round(R.promptChars / 280),
    },
    unfiltered: {
      nickname: nick ? { word: nick[0], count: nick[1] } : null, why: X.why, tired: X.tired,
      food: food ? { word: food[0], count: food[1], total: Object.values(X.food).reduce((a, b) => a + b, 0) } : null,
      love: X.love, hate: X.hate, stretched: stretched ? { word: stretched[0], count: stretched[1] } : null,
      longestWord: X.longestWord || null, saidClaude: X.saidClaude,
      replyMedian: X.replyMs.length >= 20 ? durationLabel(X.replyMs.sort((a, b) => a - b)[Math.floor(X.replyMs.length / 2)]) : null,
      onRead: X.onRead ? { label: durationLabel(X.onRead.ms), date: dateLabel(X.onRead.t) } : null,
      longestBreak,
    },
    danger: {
      rmrf: X.rmrf, forcePush: X.forcePush, resetHard: X.resetHard, sudo: X.sudo, kill: X.kill, installs: X.installs,
      debugPrints: X.debugPrints, todos: X.todosLeft,
      oddFiles: { count: oddFiles.length, example: finalFile ? finalFile[0] : null },
      port: port ? { port: port[0], count: port[1] } : null,
      domains: Object.entries(X.domains).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([d, n]) => ({ domain: d, count: n })),
      searches: X.searches,
    },
    lastWords: { shouldWork: X.shouldWork, foundIt: X.foundIt, actually: X.actually, hmm: X.hmm, claudeBangs: X.claudeBangs, yourBangs: R.bangs, emoji: cEmoji ? { char: cEmoji[0], count: cEmoji[1] } : null },
    records: {
      unsupervised: X.unsupervised ? { n: X.unsupervised.n, date: dateLabel(X.unsupervised.t) } : null,
      longestReply: X.longestReply?.words ? { words: X.longestReply.words, date: dateLabel(X.longestReply.t) } : null,
      longestThink: X.longestThink ? { label: durationLabel(X.longestThink.ms), date: dateLabel(X.longestThink.t) } : null,
      longestWrite: X.longestWrite ? { lines: X.longestWrite.lines, file: X.longestWrite.file, date: dateLabel(X.longestWrite.t) } : null,
      quizzes: R.tools.AskUserQuestion || 0, screenshots: X.screenshots,
    },
  };
}

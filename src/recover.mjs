// Claude Code deletes session logs after 30 days without activity (cleanupPeriodDays).
// This module finds other traces of Claude work so the year isn't missing months:
//   - project folders Claude Code has worked in (~/.claude.json, desktop app records, .claude/ markers)
//   - commits credited to Claude in those folders' git repos
//   - leftover file-edit backups (~/.claude/file-history) and desktop app session records
//   - with --deep: the times files changed inside those project folders
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { HOME, claudeDirs, claudeJsonPaths, desktopAppDir, walkFiles, readJson, normPath, normKey } from "./paths.mjs";
import { GAP_MS, cappedMinutes, localDay } from "./collect.mjs";
import claudeTool from "./tools/claude.mjs";

const SLACK_MS = 30 * 60 * 1000;
const MAX_FILE_LINES = 5000; // a single file changing by more than this in one commit is generated data, not code
const GENERATED = /(^|\/)(node_modules|vendor|dist|build|third_party|\.next)\/|(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|poetry\.lock|composer\.lock|Gemfile\.lock|go\.sum)$|\.min\.(js|css)$|\.map$/i;
const PRUNE = new Set(["node_modules", "Library", ".venv", "venv", "site-packages", "Temp", "obj", "bin", "build", "dist", ".next", "__pycache__", ".gradle", ".cache", ".claude", ".git", "target", "Builds", ".turbo", "Pods", "DerivedData"]);
const SKIP_PROBE = /^(\$|\.|windows$|program files|programdata$|recovery$|perflogs$|system volume|users$|documents and settings$|config\.msi$|onedrivetemp$|intel$|inetpub$|appdata$|library$|applications$|system$|private$|volumes$|usr$|bin$|sbin$|etc$|var$|opt$|proc$|dev$|snap$|node_modules$)/i;

// Folders that aren't really projects: the desktop app's per-session scratch folders, temp dirs, home, drive roots.
function canonProject(p) {
  if (!p || typeof p !== "string") return null;
  if (/^[\\/](sessions|tmp|private|var)[\\/]/i.test(p)) return null; // sandbox / temp paths
  let n;
  try { n = normPath(p); } catch { return null; }
  n = n.replace(/\/\.claude\/worktrees\/.*$/i, "").replace(/\/\.claude-worktrees?\/.*$/i, "").replace(/\/\.worktrees\/.*$/i, "");
  const k = n.toLowerCase();
  if (/\/scratch-workspaces\/|\/local-agent-mode-sessions\/|^\/sessions\/|\/appdata\/local\/temp\/|^\/tmp\/|^\/private\/var\/|\/\.claude(\/|$)|\/\.codex(\/|$)/.test(k)) return null;
  if (/^[a-z]:$/.test(k) || k === "/" || k === normKey(HOME)) return null;
  return n;
}

// Group copies like "Game-BACKUP-2026-08-27", "site_v0.1", "app - Copy", "thing_astrabranch9.10" under one name.
export function projectBaseName(p) {
  const b = path.posix.basename(p).toLowerCase();
  const stripped = b.replace(/([-_ ]*(backup.*|legacy|old|- copy|copy|[a-z]*branch|v?\d+(\.\d+)+))+$/i, "");
  return stripped || b;
}

function mtime(p) { try { return fs.statSync(p).mtimeMs; } catch { return null; } }
const inYear = (t, year) => t != null && new Date(t).getFullYear() === year && t <= Date.now();

function markerTimes(dir) {
  const out = [];
  const md = mtime(path.join(dir, "CLAUDE.md"));
  if (md) out.push(md);
  const cdir = path.join(dir, ".claude");
  if (fs.existsSync(cdir)) for (const f of walkFiles(cdir, 2, (n, p) => !/[\\/]worktrees[\\/]/.test(p))) { const t = mtime(f); if (t) out.push(t); }
  return out;
}
const hasMarker = (d) => fs.existsSync(path.join(d, ".claude")) || fs.existsSync(path.join(d, "CLAUDE.md"));

function findRepos(dir, depth, out) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  if (ents.some((e) => e.name === ".git")) out.add(normPath(dir));
  if (depth <= 0) return;
  for (const e of ents) if (e.isDirectory() && !PRUNE.has(e.name)) findRepos(path.join(dir, e.name), depth - 1, out);
}

function gitCommits(repo, credit) {
  let out = "";
  try {
    out = execFileSync("git", ["-C", repo, "log", "--all", "--format=%x1e%H%x1f%ct%x1f%s%x1f%B%x1f", "--numstat"], {
      maxBuffer: 1 << 29, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 120000,
    });
  } catch { return []; }
  const list = [];
  for (const rec of out.split("\x1e").slice(1)) {
    const [hash, ct, subject, body, rest = ""] = rec.split("\x1f");
    let loc = 0, raw = 0;
    for (const ln of rest.split("\n")) {
      const f = ln.split("\t");
      if (f.length < 3 || f[0] === "-") continue;
      const n = +f[0] + +f[1];
      raw += n;
      if (n > MAX_FILE_LINES || GENERATED.test(f.slice(2).join("\t"))) continue;
      loc += n;
    }
    list.push({ hash, t: +ct * 1000, subject: (subject || "").slice(0, 120), claude: !!credit && credit.test(body || ""), loc, raw, repo });
  }
  return list;
}

function walkMtimes(dir, budget, out, year, depth = 0) {
  let ents;
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of ents) {
    if (budget.n <= 0) return;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (depth < 12 && !PRUNE.has(e.name) && e.name !== "logs" && e.name !== "Logs") walkMtimes(p, budget, out, year, depth + 1); }
    else if (e.isFile()) { budget.n--; const t = mtime(p); if (inYear(t, year)) out.push(t); }
  }
}

function intervals(ts) {
  const s = [...ts].sort((a, b) => a - b), out = [];
  for (const t of s) { const last = out.at(-1); if (last && t - last[1] <= GAP_MS) last[1] = t; else out.push([t, t]); }
  return out;
}

// tool: which assistant's logs R came from (or several, added up). Claude Code leaves more traces than the others (its settings,
// desktop app records, file backups, .claude folders), so steps 2-4 only run for it.
export async function recover(R, { year, git = true, deep = false, log = () => {}, tool = claudeTool }) {
  const parts = tool.parts || [tool];
  const isClaude = parts.some((t) => t.id === "claude");
  const projectPaths = new Map(); // key -> { path, sessions, prompts, minutes, first, last, evidence:[] }
  const addProject = (p) => {
    const c = canonProject(p);
    if (!c) return null;
    const k = c.toLowerCase();
    if (!projectPaths.has(k)) projectPaths.set(k, { path: c, sessions: 0, prompts: 0, minutes: 0, first: null, last: null, commits: 0, loc: 0, marker: [] });
    return projectPaths.get(k);
  };
  const touch = (pr, t) => { if (!pr || t == null) return; if (pr.first === null || t < pr.first) pr.first = t; if (pr.last === null || t > pr.last) pr.last = t; };

  // 1. Sessions from logs -> their project folders
  for (const s of R.sessions) {
    const pr = addProject(s.cwd);
    if (!pr) continue;
    pr.sessions++; pr.prompts += s.prompts; pr.minutes += s.minutes; touch(pr, s.start); touch(pr, s.end);
  }

  // 2. Every folder Claude Code was ever trusted in
  // (every Claude Code folder: a second account may keep its own)
  const cdirs = isClaude ? claudeDirs() : [];
  const cjs = isClaude ? claudeJsonPaths().map(readJson).filter(Boolean) : [];
  const starts = cjs.map((j) => Date.parse(j.firstStartTime)).filter(Number.isFinite);
  const firstStart = starts.length ? Math.min(...starts) : null;
  const keepDays = (dir) => { const s = readJson(path.join(dir, "settings.json")); return Number.isFinite(+s?.cleanupPeriodDays) && +s.cleanupPeriodDays > 0 ? +s.cleanupPeriodDays : 30; };
  const otherDays = parts.filter((t) => t.retentionDays).map((t) => t.retentionDays()).filter((d) => d != null);
  // the shortest wins: those logs are the ones that go first. null: these tools keep their logs
  const cleanupDays = isClaude ? Math.min(...cdirs.map(keepDays)) : otherDays.length ? Math.min(...otherDays) : null;
  const allKnown = new Set();
  for (const cj of cjs) for (const p of Object.keys(cj.projects || {})) { const c = canonProject(p); if (c) allKnown.add(c); }

  // 3. Desktop app session records + file-edit backups -> sessions whose logs were deleted
  const recovered = new Map();
  const addRec = (id, t, cwd) => {
    if (!id || R.files.mainIds.has(id) || !inYear(t, year)) return;
    if (!recovered.has(id)) recovered.set(id, { ts: [], cwd: null });
    const r = recovered.get(id);
    r.ts.push(t);
    if (cwd && !r.cwd) r.cwd = cwd;
  };
  const desktopRecords = isClaude ? walkFiles(path.join(desktopAppDir(), "claude-code-sessions"), 4, (n) => /^local_.*\.json$/.test(n)) : [];
  for (const f of desktopRecords) {
    const j = readJson(f);
    if (!j) continue;
    for (const c of [j.cwd, j.originCwd]) { const cp = canonProject(c); if (cp) allKnown.add(cp); }
    if (!j.latestUserFrameAt) continue;
    for (const k of ["createdAt", "latestUserFrameAt", "lastTurnEdgeAt", "lastActivityAt"]) if (j[k]) addRec(j.cliSessionId || j.sessionId, +j[k], j.cwd);
  }
  for (const dir of cdirs) {
    const fhRoot = path.join(dir, "file-history");
    let fhDirs = [];
    try { fhDirs = fs.readdirSync(fhRoot); } catch {}
    for (const sid of fhDirs) for (const f of walkFiles(path.join(fhRoot, sid), 3, () => true)) addRec(sid, mtime(f));
  }
  for (const [, r] of recovered) { const pr = addProject(r.cwd); if (pr) { pr.sessions++; pr.minutes += cappedMinutes(r.ts); for (const t of r.ts) touch(pr, t); } }

  // 4. Look next to known projects for other folders Claude set up (.claude/ or CLAUDE.md)
  const parents = new Set();
  for (const p of [...allKnown, ...[...projectPaths.values()].map((x) => x.path)]) parents.add(path.dirname(p));
  if (isClaude) for (const parent of parents) {
    const pk = normKey(parent);
    if (pk === normKey(path.dirname(HOME))) continue;
    let kids = [];
    try { kids = fs.readdirSync(parent, { withFileTypes: true }).filter((e) => e.isDirectory() && !SKIP_PROBE.test(e.name)); } catch {}
    for (const k of kids) {
      const d = path.join(parent, k.name);
      if (hasMarker(d)) { allKnown.add(normPath(d)); continue; }
      let grand = [];
      try { grand = fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith(".")); } catch {}
      for (const g of grand) if (hasMarker(path.join(d, g.name))) allKnown.add(normPath(path.join(d, g.name)));
    }
  }
  const candidates = new Set(); // known Claude folders with no activity seen yet this year (git may still find some)
  for (const p of allKnown) {
    if (!fs.existsSync(p)) continue;
    const times = markerTimes(p).filter((t) => inYear(t, year));
    const known = projectPaths.get(p.toLowerCase());
    if (!times.length && !known) { candidates.add(p); continue; }
    const pr = addProject(p);
    if (!pr) continue;
    pr.marker.push(...times);
    for (const t of times) touch(pr, t);
  }

  // 5. Git: commits credited to Claude in every project folder's repos
  const repoCommits = new Map();
  let reposScanned = 0;
  if (git) {
    const repos = new Set();
    for (const p of [...[...projectPaths.values()].map((x) => x.path), ...candidates]) if (fs.existsSync(p)) findRepos(p, 3, repos);
    const credited = parts.filter((t) => t.credit).map((t) => t.ai).join(" or ");
    log(`Checking ${repos.size} git repos for commits${credited ? ` credited to ${credited}` : ""}...`);
    reposScanned = repos.size;
    for (const repo of repos) for (const c of gitCommits(repo, tool.credit)) if (!repoCommits.has(c.hash)) repoCommits.set(c.hash, c);
  }
  const fullHashes = [...repoCommits.keys()];
  const commits = new Map(); // hash -> { t, loc, subject, repo, fromLog }
  for (const [short, c] of R.commits) {
    if (!inYear(c.t, year)) continue;
    const full = fullHashes.find((h) => h.startsWith(short));
    const rc = full && repoCommits.get(full);
    commits.set(full || short, rc ? { t: rc.t, loc: rc.loc, subject: rc.subject, repo: rc.repo } : { t: c.t, loc: c.lines > MAX_FILE_LINES ? 0 : c.lines, subject: c.subject, repo: null });
  }
  for (const [h, c] of repoCommits) if (c.claude && inYear(c.t, year) && !commits.has(h)) commits.set(h, { t: c.t, loc: c.loc, subject: c.subject, repo: c.repo, recovered: true });
  // Attribute commits to project folders
  const projByRepo = (repo) => {
    if (!repo) return null;
    const rk = repo.toLowerCase();
    let best = null;
    for (const [k, pr] of projectPaths) if (rk === k || rk.startsWith(k + "/")) { if (!best || k.length > best[0].length) best = [k, pr]; }
    if (best) return best[1];
    for (const c of candidates) { const ck = c.toLowerCase(); if (rk === ck || rk.startsWith(ck + "/")) return addProject(c); }
    return addProject(repo);
  };
  for (const [, c] of commits) { const pr = projByRepo(c.repo); if (pr) { pr.commits++; pr.loc += c.loc; touch(pr, c.t); c.project = pr; } }

  // 6. Evidence for days/sessions with no surviving log
  const known = [];
  for (const s of R.sessions) for (const iv of intervals(s.ts)) known.push(iv);
  for (const [, r] of recovered) for (const iv of intervals(r.ts)) known.push(iv);
  known.sort((a, b) => a[0] - b[0]);
  const covered = (t) => { for (const [a, b] of known) { if (a - SLACK_MS > t) return false; if (t <= b + SLACK_MS) return true; } return false; };
  const evidence = []; // { t, strong }
  for (const [, c] of commits) if (c.recovered) evidence.push({ t: c.t, strong: true });
  for (const [, pr] of projectPaths) for (const t of pr.marker) evidence.push({ t, strong: true });
  if (deep) {
    log(`Deep scan: looking at when files changed in your ${tool.ai} project folders...`);
    for (const [, pr] of projectPaths) {
      if (!fs.existsSync(pr.path)) continue;
      const ts = [];
      walkMtimes(pr.path, { n: 200000 }, ts, year);
      for (const t of ts) { evidence.push({ t, strong: false }); touch(pr, t); }
    }
  }
  const loose = evidence.filter((e) => !covered(e.t)).sort((a, b) => a.t - b.t);
  const clusters = [];
  for (const e of loose) { const c = clusters.at(-1); if (c && e.t - c.at(-1).t <= GAP_MS) c.push(e); else clusters.push([e]); }
  const inferred = clusters.filter((c) => c.some((e) => e.strong) || c.at(-1).t - c[0].t >= 60000);

  const extraDays = new Set();
  for (const [, r] of recovered) for (const t of r.ts) extraDays.add(localDay(t));
  for (const c of inferred) for (const e of c) extraDays.add(localDay(e.t));

  // Fold nested folders into their parent project, then copies into one name
  const keys = [...projectPaths.keys()].sort();
  const projects = new Map();
  for (const k of keys) {
    const pr = projectPaths.get(k);
    const parent = keys.find((q) => q !== k && k.startsWith(q + "/"));
    const target = parent ? projectBaseName(projectPaths.get(parent).path) : projectBaseName(pr.path);
    const pretty = path.posix.basename(parent ? projectPaths.get(parent).path : pr.path);
    if (!projects.has(target)) projects.set(target, { name: pretty, paths: [], sessions: 0, prompts: 0, minutes: 0, commits: 0, loc: 0, first: null, last: null });
    const P = projects.get(target);
    if (pretty.length < P.name.length) P.name = pretty;
    P.paths.push(pr.path);
    P.sessions += pr.sessions; P.prompts += pr.prompts; P.minutes += pr.minutes; P.commits += pr.commits; P.loc += pr.loc;
    if (pr.first !== null && (P.first === null || pr.first < P.first)) P.first = pr.first;
    if (pr.last !== null && (P.last === null || pr.last > P.last)) P.last = pr.last;
  }
  for (const [k, P] of [...projects]) if (P.first === null) projects.delete(k);

  return {
    firstStart: inYear(firstStart, year) ? firstStart : null,
    cleanupDays,
    projects: [...projects.values()],
    commits: [...commits.values()],
    recovered: [...recovered.values()].map((r) => ({ minutes: cappedMinutes(r.ts), start: Math.min(...r.ts) })),
    inferred: inferred.map((c) => ({ minutes: cappedMinutes(c.map((e) => e.t)), start: c[0].t })),
    extraDays,
    reposScanned,
    desktopRecords: desktopRecords.length,
  };
}

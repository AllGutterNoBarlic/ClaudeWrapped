// What each card shows about you, and how to make a share copy without the parts you'd rather keep.
// render.mjs also copies this file into the page, so the privacy check there uses the same rules.

// Cards you can leave out of a share copy. The intro, your personality and the share image always stay.
// `personal` marks cards with your own words or names on them.
export const SHARE_CARDS = [
  { id: "prompts", title: "The texts", shows: "how many messages you sent" },
  { id: "hours", title: "Time served", shows: "hours together, your longest session" },
  { id: "clock", title: "The clock", shows: "the hours you're online, your latest-night prompt time" },
  { id: "calendar", title: "Every single day", shows: "which days you used Claude" },
  { id: "weird-days", title: "Suspicious timestamps", shows: "your busiest hour and its date, holidays online" },
  { id: "tokens", title: "Tokens", shows: "counts only" },
  { id: "bill", title: "The bill", shows: "what your tokens would cost at API prices, by model" },
  { id: "units", title: "In other units", shows: "counts only" },
  { id: "models", title: "The lineup", shows: "which Claude models answered you" },
  { id: "tools", title: "Claude's toolbelt", shows: "its favorite tools and commands" },
  { id: "danger", title: "The danger zone", shows: "risky commands Claude ran, your favorite localhost port" },
  { id: "code", title: "The code", shows: "how much code, which languages" },
  { id: "files", title: "The files", shows: "how big your project folders are, how many files Claude made" },
  { id: "extremes", title: "Heavyweights & featherweights", shows: "your biggest and smallest projects: names, sizes, what they are", personal: true },
  { id: "git", title: "Shipped", shows: "commit counts, your favorite commit word" },
  { id: "projects", title: "The projects", shows: "project names", personal: true },
  { id: "births", title: "Project births", shows: "project names and when you started them", personal: true },
  { id: "you", title: "You, as a prompter", shows: "your catchphrase, most-used words, favorite swear (censored)", personal: true },
  { id: "unfiltered", title: "Unfiltered you", shows: "what you call Claude, your go-to food, words you typed", personal: true },
  { id: "tics", title: "Claude's catchphrases", shows: "how often Claude said things" },
  { id: "lastwords", title: "Famous last words", shows: "how often you both said things" },
  { id: "records", title: "Claude's personal bests", shows: "record counts and their dates" },
];

// Personal cards start unticked: they're only shared if you choose them.
export const PERSONAL_CARDS = SHARE_CARDS.filter((c) => c.personal).map((c) => c.id);

// Never in a share copy, whatever is ticked: free text that can say more than you'd think.
export const ALWAYS_LEFT_OUT = "Claude's web searches, websites it visited, file names, commit messages and slash commands.";

// Returns a copy of the stats that's safe to send: hidden cards are dropped from the story and
// any names or words they carried are deleted from the data, so they aren't in the file at all.
export function redact(stats, { hide = [], hideName = false } = {}) {
  const s = JSON.parse(JSON.stringify(stats));
  const h = new Set(hide);
  const w = s.weird || {};
  delete s._look;
  delete w.diary;
  if (w.danger) { w.danger.searches = []; w.danger.domains = []; if (w.danger.oddFiles) w.danger.oddFiles.example = null; }
  if (w.records && w.records.longestWrite) delete w.records.longestWrite.file;
  if (s.code) s.code.topFiles = [];
  if (s.git && s.git.biggest) { delete s.git.biggest.subject; delete s.git.biggest.project; }
  if (s.you) s.you.slash = [];
  if (h.has("projects") && s.projects) { s.projects.top = []; s.projects.theme = null; }
  if (h.has("births") && s.projects) s.projects.births = [];
  if (h.has("bill")) s.cost = null;
  const fo = s.files?.folders;
  if (fo && (h.has("extremes") || h.has("files"))) { delete fo.top; delete fo.bottom; }
  else if (fo && (h.has("projects") || h.has("births"))) for (const p of [...(fo.top || []), ...(fo.bottom || [])]) p.name = null;
  if (h.has("models") && s.cost) s.cost.byModel = [];
  if (h.has("you") && s.you) Object.assign(s.you, { shortTop: [], topWords: [], swearTop: null });
  if (h.has("unfiltered") && w.unfiltered) Object.assign(w.unfiltered, { nickname: null, food: null, stretched: null, longestWord: null });
  if (hideName) s.meta.name = null;
  s.meta.share = { hidden: [...h], made: new Date().toISOString().slice(0, 10) };
  return s;
}

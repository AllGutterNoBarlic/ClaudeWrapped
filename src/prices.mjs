// What your tokens would have cost at Claude API list prices, next to what Anthropic says developers spend.
// It's an estimate for fun: on a subscription you paid a flat fee, not this.

// Dollars per million tokens: [input, output, cache read]. Cache writes cost 1.25x input when they
// last 5 minutes and 2x input when they last an hour. Fast mode costs twice as much.
// List prices as of December 2026. Models not listed here are left out of the total.
export const PRICES = {
  "claude-fable-5-2": [8, 40, 0.2], "claude-mythos-5-2": [8, 40, 0.2],
  "claude-fable-5-1": [10, 50, 0.25], "claude-mythos-5-1": [10, 50, 0.25],
  "claude-fable-5": [10, 50, 1], "claude-mythos-5": [10, 50, 1],
  "claude-opus-5-5": [4, 20, 0.2], "claude-opus-5": [5, 25, 0.5],
  "claude-opus-4-8": [5, 25, 0.5], "claude-opus-4-7": [5, 25, 0.5], "claude-opus-4-6": [5, 25, 0.5], "claude-opus-4-5": [5, 25, 0.5],
  "claude-opus-4-1": [15, 75, 1.5], "claude-opus-4": [15, 75, 1.5],
  "claude-sonnet-5-5": [2, 10, 0.1], "claude-sonnet-5": [2, 10, 0.2],
  "claude-sonnet-4-6": [3, 15, 0.3], "claude-sonnet-4-5": [3, 15, 0.3], "claude-sonnet-4": [3, 15, 0.3], "claude-3-7-sonnet": [3, 15, 0.3],
  "claude-haiku-5-5": [0.1, 0.5, 0.01], "claude-haiku-4-5": [1, 5, 0.1], "claude-3-5-haiku": [0.8, 4, 0.08],
};

// From Anthropic's Claude Code docs (code.claude.com/docs/en/costs), across company deployments:
// about $13 per developer per active day on average, and under $30 a day for 90% of users.
export const BENCH = { avgPerDay: 13, p90PerDay: 30, source: "code.claude.com/docs/en/costs" };

// "claude-sonnet-4-5-20250929" -> "claude-sonnet-4-5", "us.anthropic.claude-opus-4-1-…" -> "claude-opus-4-1"
export function priceKey(id) {
  const m = String(id).toLowerCase().match(/claude-[a-z0-9-]+/);
  return m ? m[0].replace(/-\d{8}$/, "").replace(/-v\d+$/, "") : null;
}

// m: a model's token tallies from collect.mjs, { input, output, cacheRead, write5m, write1h, fast }, where
// `fast` holds the same five counts for replies sent in fast mode (already included in the totals).
// Returns dollars, or null for a model we have no price for.
export function costOf(id, m) {
  const p = PRICES[priceKey(id)];
  if (!p) return null;
  const [inp, out, read] = p;
  const usd = (t) => ((t.input || 0) * inp + (t.output || 0) * out + (t.cacheRead || 0) * read + (t.write5m || 0) * inp * 1.25 + (t.write1h || 0) * inp * 2) / 1e6;
  return usd(m) + (m.fast ? usd(m.fast) : 0); // fast mode is billed at twice the price
}

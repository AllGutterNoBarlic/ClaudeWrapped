import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATE = path.join(HERE, "template.html");
const PRIVACY = path.join(HERE, "privacy.mjs");

// Embeds the stats into the page. "<" is escaped so nothing in the data can close the <script> tag.
export function renderHtml(stats) {
  const LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);
  const json = JSON.stringify(stats).replace(/</g, "\\u003c").split(LS).join("\\u2028").split(PS).join("\\u2029");
  const html = named(fs.readFileSync(TEMPLATE, "utf8"), stats.meta?.tool);
  const marker = '"__WRAPPED_DATA__"';
  const i = html.indexOf(marker);
  if (i < 0) throw new Error("template is missing its data marker");
  const page = html.slice(0, i) + json + html.slice(i + marker.length);
  // the page's privacy check uses the same rules as --share, so privacy.mjs is copied in, minus its exports
  const rules = fs.readFileSync(PRIVACY, "utf8").replace(/^export /gm, "");
  const j = page.indexOf("/*__PRIVACY__*/");
  if (j < 0) throw new Error("template is missing its privacy marker");
  return page.slice(0, j) + rules + page.slice(j + "/*__PRIVACY__*/".length);
}

// The template is written for Claude Code. A page about another assistant is titled and described as that
// assistant's wrapped (a Codex Wrapped, a Gemini Wrapped), so links, tabs and saved copies say the right name.
function named(html, tool) {
  if (!tool || !tool.id || tool.id === "claude") return html;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const ai = esc(tool.name || tool.ai || tool.id), app = esc(tool.app || tool.ai || tool.id); // name: "Claude + Codex" when added up
  const head = html.indexOf("<script");
  let css = html.slice(0, head);
  for (const [k, v] of Object.entries(tool.looks?.colors || {})) {
    if (/^[a-z]+$/.test(k) && /^#[0-9a-f]{3,8}$/i.test(v)) css = css.replace(new RegExp(`--${k}: #[0-9A-Fa-f]{3,8};`), `--${k}: ${v};`);
  }
  return css
    .replace("<title>Claude Wrapped</title>", `<title>${ai} Wrapped</title>`)
    .replace('aria-label="Claude Wrapped"', `aria-label="${ai} Wrapped"`)
    .replace(/(<meta name="claude:search" content=")([^"]*)/, (m, a, b) => a + b.replace(/Claude Code/g, app).replace(/Claude/g, ai))
    + html.slice(head);
}

export function writeHtml(stats, outFile) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, renderHtml(stats));
  return outFile;
}

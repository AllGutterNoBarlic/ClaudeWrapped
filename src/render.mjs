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
  const html = fs.readFileSync(TEMPLATE, "utf8");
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

export function writeHtml(stats, outFile) {
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, renderHtml(stats));
  return outFile;
}

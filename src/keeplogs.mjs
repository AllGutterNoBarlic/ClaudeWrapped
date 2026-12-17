// --keep-logs: stop Claude Code from deleting old session logs, so next year's wrapped has the whole year.
// Claude Code deletes a session's log 30 days after it goes quiet unless "cleanupPeriodDays" says otherwise.
// This only touches that one setting, and only when you ask for it.
import fs from "node:fs";
import path from "node:path";
import { claudeDir } from "./paths.mjs";

export const KEEP_DAYS = 99999;

export function keepLogs({ log = console.log } = {}) {
  const file = path.join(claudeDir(), "settings.json");
  let settings = {};
  const existed = fs.existsSync(file);
  if (existed) {
    const raw = fs.readFileSync(file, "utf8");
    try { settings = raw.trim() ? JSON.parse(raw.replace(/^\uFEFF/, "")) : {}; } catch { settings = null; } // a BOM is fine; comments are not
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
      log(`  Couldn't read ${file} as plain JSON, so I left it alone. To keep your logs, add "cleanupPeriodDays": ${KEEP_DAYS} to it yourself.`);
      return { changed: false, file };
    }
  }
  const cur = +settings.cleanupPeriodDays;
  if (Number.isFinite(cur) && cur >= 3650) {
    log(`  Claude Code already keeps session logs for ${cur.toLocaleString()} days. Nothing to change.`);
    return { changed: false, file };
  }
  const backup = existed ? `${file}.before-keep-logs` : null;
  if (backup && !fs.existsSync(backup)) fs.copyFileSync(file, backup);
  settings.cleanupPeriodDays = KEEP_DAYS;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(settings, null, 2) + "\n");
  log(`  From now on Claude Code keeps your session logs ("cleanupPeriodDays": ${KEEP_DAYS} in ${file}${backup ? `; the old file is saved as ${path.basename(backup)}` : ""}).
  Logs already deleted can't come back, but next year's wrapped will have the whole year.`);
  return { changed: true, file, backup };
}

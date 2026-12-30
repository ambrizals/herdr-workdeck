// Which conversation each agent has open: `node sessions.mjs t8 t1r …` prints { t8: { agent, id } }.
// Local files only, and from them only session ids, titles and folders.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sessionTitle, pickSession } from "../workdeck-pane-controls/context.mjs";

const home = os.homedir();
const get = (t) => new Promise((done) => execFile("hc", ["get", t, "--json"], { timeout: 4000 }, (e, text) => { try { done(e ? null : JSON.parse(text)); } catch { done(null); } }));
async function idOf(term) {
  const f = term?.foreground ?? {};
  const agent = [term?.status?.app, path.basename(f.argv?.[0] ?? ""), f.name].map((x) => /^(claude|opencode|kilo)/.exec(String(x ?? "").toLowerCase())?.[1]).find(Boolean);
  if (agent === "claude") {
    const id = JSON.parse(fs.readFileSync(path.join(home, ".claude", "sessions", `${f.pid}.json`), "utf8")).sessionId, root = path.join(home, ".claude", "projects");
    return id && fs.readdirSync(root).some((d) => fs.existsSync(path.join(root, d, `${id}.jsonl`))) ? { agent, id } : null;
  }
  const title = agent && sessionTitle(term.title), file = path.join(home, ".local", "share", String(agent), `${agent}.db`);
  if (!title || !fs.existsSync(file)) return null;
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file, { readOnly: true, timeout: 1000 });
  try {
    const has = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
    for (const table of ["session_v2", "session"]) {
      if (!has.has(table)) continue;
      const s = pickSession(db.prepare(`SELECT id, title, directory FROM ${table} WHERE parent_id IS NULL ORDER BY time_updated DESC`).all(), title, f.cwd);
      if (s) return { agent, id: s.id };
    }
  } finally { db.close(); }
  return null;
}
export async function sessions(names) {
  const out = {};
  await Promise.all(names.map(async (t) => { try { const r = await idOf(await get(t)); if (r) out[t] = r; } catch { /* left out */ } }));
  return out;
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(JSON.stringify(await sessions(process.argv.slice(2))));

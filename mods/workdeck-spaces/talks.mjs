// The conversations of Claude Code, OpenCode and Kilo Code in a folder, also those that never ran in Herdr. Only reads
// what the agents themselves keep on this computer:
//   node talks.mjs list <folder>          { rows: [{ agent, session, title, folder, at, model, cost }], failed: [agent] }
//   node talks.mjs show <agent> <session> { left, steps } (workdeck-subagents/history.mjs)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { claudeHistory, readHistory } from "../workdeck-subagents/history.mjs";

const MOST = 1000, STEPS = 1000, HEAD = 256 << 10, TAIL = 512 << 10, LOG = 24 << 20;
const ID = /^[\w-]{1,80}$/;
/** In the folder or in one below it. The home folder is only itself: everything is below it. */
export const inside = (dir, folder, home) => { const a = String(dir ?? "").replace(/(.)\/+$/, "$1"), b = String(folder ?? "").replace(/(.)\/+$/, "$1"); return Boolean(a && b) && (a === b || (b !== home && b !== "/" && a.startsWith(`${b}/`))); };
/** What a person wrote, without what programs put around it. */
export function said(text) {
  const s = String(text ?? "").replace(/<(system-reminder|local-command-caveat|ide_[a-z_]+)>[\s\S]*?<\/\1>/g, "").trim();
  const c = /^<command-(?:name|message)>/.test(s) ? [/<command-name>([\s\S]*?)<\/command-name>/.exec(s)?.[1], /<command-args>([\s\S]*?)<\/command-args>/.exec(s)?.[1]].filter(Boolean).join(" ").trim() : null;
  return c ?? (/^<(local-command|task-notification|bash-|user-memory)/.test(s) ? "" : s);
}
const first = (text) => said(text).split("\n").find((l) => l.trim())?.trim().slice(0, 120) ?? "";
export const modelOf = (m) => { let x = m; try { const d = JSON.parse(m); x = d?.id ?? d; } catch { /* a plain name */ } return typeof x === "string" && x && !x.startsWith("<") ? x.split("/").pop().replace(/^claude-/, "").replace(/-\d{8}$/, "") : null; };

// ---- Claude Code: one log for each conversation. Its first and last part say enough for the list.
const part = (file, from, size) => { const fd = fs.openSync(file, "r"); try { const b = Buffer.alloc(size); return b.toString("utf8", 0, fs.readSync(fd, b, 0, size, from)); } finally { fs.closeSync(fd); } };
const seen = new Map(); // file: { stamp, row }, while the helper runs
export function claudeRow(head, tail, session, at) {
  let folder = null, title = null, custom = null, asked = "", model = null, last = null;
  const look = (text, whole) => { for (const line of text.split("\n")) {
    if (line[0] !== "{" || line.startsWith('{"type":"api-request')) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    folder ??= r.cwd ?? null;
    if (r.type === "ai-title") title = r.aiTitle ?? title; else if (r.type === "custom-title") custom = r.customTitle ?? custom;
    if (r.isSidechain) continue;
    if (r.type === "assistant" && r.message?.model) model = modelOf(r.message.model) ?? model;
    if ((r.type === "user" || r.type === "assistant") && r.timestamp) last = Date.parse(r.timestamp) || last;
    if (whole && !asked && r.type === "user" && !r.isMeta) { const c = r.message?.content; asked = first(typeof c === "string" ? c : Array.isArray(c) ? c.find((x) => x.type === "text")?.text : ""); }
  } };
  look(head, true); if (tail) look(tail, false);
  return folder && (custom || title || asked) ? { agent: "claude", session, title: custom || title || asked, folder, at: last ?? at, model, cost: null } : null;
}
function claudeRows(home) {
  const root = path.join(home, ".claude", "projects"), rows = [];
  if (!fs.existsSync(root)) return rows;
  for (const d of fs.readdirSync(root)) {
    let files; try { files = fs.readdirSync(path.join(root, d)); } catch { continue; }
    for (const f of files) {
      const session = /^([\w-]+)\.jsonl$/.exec(f)?.[1], file = path.join(root, d, f);
      if (!session) continue;
      try {
        const s = fs.statSync(file), stamp = `${s.size}:${s.mtimeMs}`;
        if (seen.get(file)?.stamp !== stamp) seen.set(file, { stamp, row: claudeRow(part(file, 0, Math.min(s.size, HEAD)), s.size > HEAD ? part(file, Math.max(HEAD, s.size - TAIL), Math.min(TAIL, s.size - HEAD)) : "", session, s.mtimeMs) });
        const row = seen.get(file).row; if (row) rows.push(row);
      } catch { /* gone meanwhile */ }
    }
  }
  return rows;
}

// ---- OpenCode and Kilo Code: a database each. Newer versions of OpenCode have a second table.
const unnamed = (title) => !title || /^(New session|Child session)\b/.test(title);
export function dbRows(db, agent) {
  const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)), rows = new Map();
  for (const table of ["session_v2", "session"]) {
    if (!tables.has(table)) continue;
    const has = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name)), col = (c) => (has.has(c) ? c : `NULL AS ${c}`);
    if (!has.has("directory")) continue;
    const words = table === "session" ? (tables.has("part") ? "SELECT json_extract(data,'$.text') AS text FROM part WHERE session_id=? AND json_extract(data,'$.type')='text' ORDER BY id LIMIT 1" : null)
      : tables.has("session_message") ? "SELECT json_extract(data,'$.text') AS text FROM session_message WHERE session_id=? AND type='user' ORDER BY seq LIMIT 1" : null;
    const ask = words ? db.prepare(words) : null;
    for (const r of db.prepare(`SELECT id, title, directory, time_updated, ${["model", "cost", "parent_id", "time_archived"].map(col).join(", ")} FROM ${table}`).all()) {
      if (r.parent_id || r.time_archived || rows.has(r.id)) continue;
      const title = unnamed(r.title) ? first(ask?.get(r.id)?.text) : r.title;
      // Opened and closed without a word: nothing to go back to.
      if (title) rows.set(r.id, { agent, session: r.id, title, folder: r.directory, at: Number(r.time_updated) || null, model: modelOf(r.model), cost: Number(r.cost) || null });
    }
  }
  return [...rows.values()];
}
const dbFile = (home, agent) => path.join(home, ".local", "share", agent, `${agent}.db`);
async function withDb(file, work) {
  const { DatabaseSync } = await import("node:sqlite"), db = new DatabaseSync(file, { readOnly: true, timeout: 1500 });
  try { return work(db); } finally { db.close(); }
}
export async function talks(folder, home = os.homedir()) {
  const rows = [], failed = [];
  const read = async (agent, work) => { try { rows.push(...(await work()).filter((r) => inside(r.folder, folder, home))); } catch { failed.push(agent); } };
  await read("claude", () => claudeRows(home));
  for (const agent of ["opencode", "kilo"]) if (fs.existsSync(dbFile(home, agent))) await read(agent, () => withDb(dbFile(home, agent), (db) => dbRows(db, agent)));
  rows.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  return { rows: rows.slice(0, MOST), failed };
}
/** One conversation. Of a very long log only its newest part. */
export async function talk(agent, session, home = os.homedir()) {
  if (!["claude", "opencode", "kilo"].includes(agent) || !ID.test(session ?? "")) throw new Error("not a conversation");
  let h, early = false;
  if (agent === "claude") {
    const root = path.join(home, ".claude", "projects"), file = fs.readdirSync(root).map((d) => path.join(root, d, `${session}.jsonl`)).find((f) => fs.existsSync(f));
    if (!file) return { left: 0, steps: [] };
    const size = fs.statSync(file).size; early = size > LOG;
    h = claudeHistory(part(file, early ? size - LOG : 0, Math.min(size, LOG)), STEPS, true);
  } else h = await withDb(dbFile(home, agent), (db) => readHistory(db, session, STEPS));
  const steps = h.steps.flatMap((s) => {
    if (s.kind === "asked") { const text = said(s.text); return text ? [{ ...s, text }] : []; }
    return s.kind === "tool" ? [{ ...s, input: s.input.slice(0, 1500), output: s.output.slice(0, 1500) }] : s.kind === "thinking" ? [] : [s];
  });
  return { left: h.left, early, steps };
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [what, a, b] = process.argv.slice(2);
  process.stdout.write(JSON.stringify(what === "show" ? await talk(a, b) : await talks(a)));
}

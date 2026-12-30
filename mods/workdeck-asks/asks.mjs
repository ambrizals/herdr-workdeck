// What Claude Code, OpenCode and Kilo Code are waiting for the person to answer, from their own local
// records. It only reads. Usage: node asks.mjs <terminal>... prints { [terminal]: { kind, text, options, id, at } }
//   question    a question prompt           permission  a tool waits for a yes
//   reply       the last reply ends by asking something in plain text
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { sessionTitle, pickSession, rootOf } from "../workdeck-pane-controls/context.mjs";

const DAY = 864e5;
export const plain = (s, most = 400) => String(s ?? "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\x00-\x1f\x7f-\x9f]+/g, " ").replace(/\*\*|__|`/g, "").replace(/^\s*(#+|[-*>•]|\d+[.)])\s+/, "").replace(/\s+/g, " ").trim().slice(0, most);

const ASKING = /\b(please (confirm|choose|decide|answer|pick|reply)|confirm (to|or|and|before|whether)|(waiting|wait) for your|your call|need your (decision|answer|input|approval)|reply with|tell me which|mohon (konfirmasi|pilih)|silakan (konfirmasi|pilih)|tolong (konfirmasi|pilih))\b/i;
// The line of a reply's ending that asks something, or null. Code and questions further up don't count.
export function asking(text) {
  const lines = String(text ?? "").replace(/```[\s\S]*?(```|$)/g, "").split("\n").map((l) => plain(l)).filter((l) => l && !/^[-─━═|:\s]+$/.test(l)).slice(-6);
  const asks = lines.filter((l) => /\?(\s|["')\]]|$)/.test(l));
  return asks.at(-1) ?? lines.filter((l) => ASKING.test(l)).at(-1) ?? null;
}
export function ofTool(name, input) {
  const q = input?.questions;
  if (Array.isArray(q) && q.length) return { kind: "question", text: plain(q[0].question) + (q.length > 1 ? ` (+${q.length - 1} more)` : ""), options: (q[0].options ?? []).map((o) => plain(o?.label ?? o, 80)).filter(Boolean),
    // One key answers a single choice; several questions or several choices need the window.
    can: q.length === 1 && !q[0].multiSelect && !q[0].multiple && (q[0].options ?? []).length > 0 && q[0].options.length < 10 ? "pick" : null };
  const what = input?.command ?? input?.filePath ?? input?.file_path ?? input?.url ?? input?.pattern ?? input?.path ?? input?.description ?? "";
  // It can be allowed from the card only if the card says all of it: a command or an address, not a change to a file.
  const all = input?.command ?? input?.url, whole = typeof all === "string" && all.trim() && all.length <= 1000;
  return { kind: "permission", text: `Allow ${plain(name, 40)}${what ? `: ${whole ? all.trim().replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]+/g, " ") : plain(what, 200)}` : "?"}`, options: [], can: whole ? "allow" : null, ...(whole ? { sees: all } : {}) };
}
const isQuestion = (name) => /^(question|askuserquestion)$/i.test(name ?? "");
// What it is: the pending tools (newest last) and the last reply, for a program that says `state`.
export function decide({ state, tools, reply }, now = Date.now()) {
  const q = tools.filter((x) => isQuestion(x.name)).at(-1);
  // Its text is still being written: "blocked" makes the reader look again soon.
  if (q && !q.input?.questions?.length) return state === "blocked" ? { kind: "question", text: "Has a question for you", options: [], id: "blocked", at: q.at } : null;
  if (q && state !== "idle" && state !== "done") return { ...ofTool(q.name, q.input), id: q.id, at: q.at };
  if (state === "blocked") {
    const x = tools.filter((y) => !/^(task|subagent|agent)$/i.test(y.name)).at(-1);
    return x ? { ...ofTool(x.name, x.input), id: x.id, at: x.at } : { kind: "permission", text: "Waiting for your answer", options: [], id: "blocked", at: null };
  }
  if (state === "working" || !reply || now - reply.at > DAY) return null;
  const text = asking(reply.text);
  return text ? { kind: "reply", text, options: [], can: "reply", id: reply.id, at: reply.at } : null;
}

// A dialog on Claude Code's screen: it saves a question to its transcript late. The numbered options at the
// bottom, and what is between them and the rule above.
export function dialogOf(screen) {
  const lines = String(screen ?? "").split("\n").map((l) => l.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/^\s*[│┃]\s?|\s*[│┃]\s*$/g, "").trimEnd()).slice(-60);
  const at = lines.findLastIndex((l) => /^\s*(❯\s*)?1\.\s+\S/.test(l));
  if (at < 0 || !/Esc to|Enter to|to select|to navigate/i.test(lines.slice(at).join("\n"))) return null;
  const options = [];
  for (const l of lines.slice(at)) { const m = /^\s*(?:❯\s*)?(\d{1,2})\.\s+(?:\[.\]\s*)?(.+)$/.exec(l); if (m && Number(m[1]) === options.length + 1) options.push(plain(m[2].replace(/\(Recommended\)/i, ""), 80)); }
  const above = [];
  for (let i = at - 1; i >= 0 && !/[─━═]{8}/.test(lines[i]); i--) if (lines[i].trim() && !/╌{8}/.test(lines[i]) && !/^\s*(←|[☐☒✔]\s)/.test(lines[i])) above.unshift(plain(lines[i]));
  if (!above.length || options.length < 2) return null;
  const yes = /^(yes|allow|approve)\b/i.test(options[0]), q = above.findLast((l) => l.endsWith("?")) ?? above.at(-1);
  return yes ? { kind: "permission", text: plain(above.length > 1 ? `${above.slice(0, -1).slice(-3).join(" · ")}: ${q}` : q), options }
    : { kind: "question", text: q, options: options.filter((o) => !/^(type something|chat about this)/i.test(o)) };
}
export function readClaude(lines) {
  const open = new Map();
  let reply = null;
  for (const l of lines) {
    let e; try { e = JSON.parse(l); } catch { continue; }
    if (e.isSidechain || e.isMeta || !["user", "assistant"].includes(e.type)) continue;
    const c = e.message?.content, parts = Array.isArray(c) ? c : [{ type: "text", text: c }], at = Date.parse(e.timestamp) || 0;
    if (e.type === "user") {
      reply = null;
      const results = parts.filter((p) => p?.type === "tool_result");
      if (results.length) for (const p of results) open.delete(p.tool_use_id); else open.clear();
      continue;
    }
    for (const p of parts) {
      if (p.type === "tool_use") { open.set(p.id, { id: p.id, name: p.name, input: p.input, at }); reply = null; }
      else if (p.type === "text" && p.text?.trim()) reply = { id: e.uuid ?? e.message?.id, text: p.text, at };
    }
  }
  return { tools: [...open.values()], reply };
}
function tailOf(file, size = 512 * 1024) {
  const fd = fs.openSync(file, "r");
  try { const all = fs.fstatSync(fd).size, n = Math.min(size, all), b = Buffer.alloc(n); fs.readSync(fd, b, 0, n, all - n); const l = b.toString("utf8").split("\n"); return n < all ? l.slice(1) : l; } finally { fs.closeSync(fd); }
}
const json = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

const OVER = new Set(["completed", "error", "cancelled", "aborted"]);
export function readDb(db, title, cwd, noted) {
  const has = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
  for (const table of ["session_v2", "session"]) {
    if (!has.has(table)) continue;
    const main = (title && pickSession(db.prepare(`SELECT id, title, directory FROM ${table} WHERE parent_id IS NULL ORDER BY time_updated DESC`).all(), title, cwd)) || rootOf(db, table, noted);
    if (!main) continue;
    const ids = db.prepare(`WITH RECURSIVE sub(id) AS (SELECT ? UNION SELECT s.id FROM ${table} s JOIN sub ON s.parent_id=sub.id) SELECT id FROM sub`).all(main.id).map((r) => r.id);
    const tools = [];
    let reply = null;
    const add = (p, id, at) => { if (p?.type === "tool" && !OVER.has(p.state?.status)) tools.push({ id: p.callID ?? p.id ?? id, name: p.tool ?? p.name, input: p.state?.input, at }); };
    // Only what is still going on: a step left open by a crash is older than its session's last message.
    for (const id of ids) {
      if (table === "session_v2") {
        const m = db.prepare("SELECT id, type, data, time_created AS at FROM session_message WHERE session_id=? AND type IN ('user','assistant') ORDER BY seq DESC LIMIT 1").get(id);
        if (m?.type !== "assistant") continue;
        const parts = [...(JSON.parse(m.data).content ?? []), ...(has.has("session_part") ? db.prepare("SELECT type, data FROM session_part WHERE message_id=? ORDER BY ordinal").all(m.id).map((r) => ({ type: r.type, ...JSON.parse(r.data) })) : [])];
        for (const p of parts) add(p, m.id, m.at);
        const text = parts.filter((p) => p.type === "text" && p.text?.trim()).at(-1)?.text;
        if (id === main.id && text && !JSON.parse(m.data).error) reply = { id: m.id, text, at: Number(JSON.parse(m.data).time?.completed) || m.at };
      } else {
        const m = db.prepare("SELECT id, data, time_created AS at FROM message WHERE session_id=? ORDER BY time_created DESC, id DESC LIMIT 1").get(id), d = m && JSON.parse(m.data);
        if (d?.role !== "assistant") continue;
        const parts = db.prepare("SELECT id, data FROM part WHERE message_id=? ORDER BY id").all(m.id).map((r) => ({ id: r.id, ...JSON.parse(r.data) }));
        for (const p of parts) add(p, m.id, p.state?.time?.start ?? m.at);
        const text = parts.filter((p) => p.type === "text" && !p.synthetic && p.text?.trim()).at(-1)?.text;
        if (id === main.id && text && !d.error) reply = { id: m.id, text, at: d.time?.completed ?? m.at };
      }
    }
    return { tools: tools.sort((a, b) => a.at - b.at), reply };
  }
  return null;
}

const get = (t) => new Promise((done) => execFile("hc", ["get", t, "--json"], { timeout: 4000 }, (e, out) => { try { const d = JSON.parse(out); done(d.terminal ?? d); } catch { done(null); } }));
export async function askOf(term, home = os.homedir()) {
  const f = term?.foreground ?? {}, state = term?.status?.state ?? null;
  const agent = [term?.status?.app, path.basename(f.argv?.[0] ?? ""), f.name].map((x) => /^(claude|opencode|kilo)/i.exec(x ?? "")?.[1].toLowerCase()).find(Boolean);
  if (!agent) return null;
  let r = null;
  if (agent === "claude") {
    const id = json(path.join(home, ".claude", "sessions", `${f.pid}.json`))?.sessionId, root = path.join(home, ".claude", "projects");
    const file = id && fs.readdirSync(root).map((d) => path.join(root, d, `${id}.jsonl`)).find((x) => fs.existsSync(x));
    if (file) r = readClaude(tailOf(file));
  } else {
    const file = path.join(home, ".local", "share", agent, `${agent}.db`);
    if (fs.existsSync(file)) {
      const noted = agent === "kilo" ? json(path.join(home, ".cache", "herdr-kilo", `${f.pid}.json`))?.session ?? null : null;
      const { DatabaseSync } = await import("node:sqlite");
      const db = new DatabaseSync(file, { readOnly: true, timeout: 1000 });
      try { r = readDb(db, sessionTitle(term.title), f.cwd, noted); } finally { db.close(); }
    }
  }
  const a = decide({ state, ...(r ?? { tools: [], reply: null }) });
  if (agent === "claude" && state === "blocked") {
    const d = dialogOf(await new Promise((done) => execFile("hc", ["read", term.address], { timeout: 4000, maxBuffer: 32e6 }, (e, out) => done(e ? "" : out))));
    // What the transcript says is whole; the screen has what it is before that is saved.
    if (a?.can || (a && a.id !== "blocked")) return a;
    if (d) return { ...d, id: "dialog", at: a?.at ?? null };
  }
  const msg = plain(term.status?.msg);
  if (a?.id === "blocked" && a.kind === "permission" && msg) return { ...a, id: "msg", text: `Asks for your OK: ${msg}` };
  return a;
}
/** What these terminals ask, those that do. */
export async function asks(names) {
  const out = {};
  await Promise.all(names.map(async (t) => { try { const a = await askOf(await get(t)); if (a) out[t] = a; } catch (e) { process.stderr.write(`${t}: ${e.message}\n`); } }));
  return out;
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(JSON.stringify(await asks(process.argv.slice(2))));

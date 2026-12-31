// How full each terminal's agent context is: `node context.mjs [--state <file>] t8 t1r …`
// prints { t8: { agent, used, max, model, compacts } }. A terminal without a session is left out.
// `cost` is what the session has cost in USD, its subagents included:
//   Claude Code  its own last total (a cost-state record) and, for the replies since then, their
//                tokens at API prices (`estimated`). OpenCode, Kilo Code  what they recorded.
// It reads local files only, and only token counts, model names and session ids and titles.
//   Claude Code  the process id gives the session (~/.claude/sessions/<pid>.json), its transcript
//                the last reply's tokens. Claude compacts before the model's own limit, so `max` is
//                where it last did that by itself with this model (`compacts`), once that is known.
//                Its subagents have logs beside it (claude-subs.mjs).
//   OpenCode, Kilo Code  the window title names the session; its database has the tokens, its
//                model list (~/.cache/<agent>/models.json) the limit. Their subagents are child
//                sessions in the same database: `subs` { total, running, list }.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { folderOf, readClaudeSubs } from './claude-subs.mjs';

const json = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0);

// ---- What fills the context: `kinds` { read, write, run } in tokens, estimated from the length of the
// tool calls and their results since the last compaction. The rest is talk, thinking and instructions.
const KIND = {};
for (const x of ['read', 'grep', 'glob', 'list', 'ls', 'webfetch', 'websearch', 'codesearch', 'skill', 'notebookread']) KIND[x] = 'read';
for (const x of ['edit', 'write', 'multiedit', 'apply_patch', 'patch', 'notebookedit']) KIND[x] = 'write';
for (const x of ['bash', 'shell', 'execute', 'powershell', 'bashoutput', 'taskoutput', 'monitor', 'background_process']) KIND[x] = 'run';
export const kindOf = (tool) => KIND[String(tool ?? '').toLowerCase()] ?? null;
const CHARS = 4; // about this many characters to a token
// From characters to tokens, never more together than the context holds.
export function kindsOfUse(chars, used) {
  const t = { read: n(chars?.read) / CHARS, write: n(chars?.write) / CHARS, run: n(chars?.run) / CHARS };
  const sum = t.read + t.write + t.run;
  if (!sum || !n(used)) return null;
  const by = Math.min(1, used / sum);
  return { read: Math.round(t.read * by), write: Math.round(t.write * by), run: Math.round(t.run * by) };
}
function resultChars(r, b) {
  if (typeof b.content === 'string') return b.content.length;
  let sum = 0;
  for (const x of Array.isArray(b.content) ? b.content : []) {
    if (x.type === 'text') sum += n(x.text?.length);
    else if (x.type === 'image') { // counted by its size, not by its data
      const d = r.toolUseResult?.file?.dimensions;
      sum += CHARS * (d ? n(d.displayWidth) * n(d.displayHeight) / 750 : 1500);
    }
  }
  return sum;
}
function claudeTools(st, r) {
  if (!Array.isArray(r.message?.content)) return;
  for (const b of r.message.content) {
    if (b.type === 'tool_use') {
      const k = kindOf(b.name);
      if (k) { st.open[b.id] = k; st.chars[k] += JSON.stringify(b.input ?? '').length; }
    } else if (b.type === 'tool_result' && st.open[b.tool_use_id]) {
      st.chars[st.open[b.tool_use_id]] += resultChars(r, b);
      delete st.open[b.tool_use_id];
    }
  }
}

// ---- Claude Code: reads only what was added to the transcript since the last time.
export function claudeLine(st, line, price) {
  if (!line.includes('"usage"') && !line.includes('"compact_boundary"') && !line.includes('"cost-state"') && !line.includes('"tool_result"')) return;
  if (line.startsWith('{"type":"api-request')) return; // large, and nothing here
  let r; try { r = JSON.parse(line); } catch { return; }
  if (r.type === 'cost-state') {
    if (Number.isFinite(r.totalCostUSD)) { st.told = r.totalCostUSD; st.since = 0; }
    return;
  }
  if (r.isSidechain) return;
  if (r.type === 'user' || r.type === 'assistant') claudeTools(st, r);
  if (r.type === 'system' && r.subtype === 'compact_boundary') {
    const c = r.compactMetadata ?? {};
    if (c.trigger === 'auto' && st.model && n(c.preTokens)) st.compacts[st.model] = c.preTokens;
    st.used = n(c.postTokens) || null;
    st.chars = { read: 0, write: 0, run: 0 }; st.open = {};
  } else if (r.type === 'assistant' && r.message?.usage && r.message.model !== '<synthetic>') {
    const u = r.message.usage;
    const used = n(u.input_tokens) + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens) + n(u.output_tokens);
    if (used) { st.used = used; st.model = r.message.model; }
    // A reply is written once for each of its parts, every time with the whole usage.
    if (used && r.message.id !== st.last) {
      st.last = r.message.id;
      const usd = price?.(r.message.model, u);
      if (usd == null) st.unpriced = true; else st.since += usd;
    }
  }
}
const VERSION = 3; // of what is kept about a transcript
// USD for one reply. `c`: USD per million tokens, from the model list.
export function priceOf(c, u) {
  if (!c) return null;
  const cr = n(u.cache_read_input_tokens), cw = n(u.cache_creation_input_tokens), hour = Math.min(cw, n(u.cache_creation?.ephemeral_1h_input_tokens));
  const context = n(u.input_tokens) + cr + cw;
  for (const t of c.tiers ?? []) if (t.tier?.type === 'context' && context > t.tier.size) c = t;
  return (n(u.input_tokens) * n(c.input) + n(u.output_tokens) * n(c.output) + cr * n(c.cache_read) + (cw - hour) * n(c.cache_write) + hour * 2 * n(c.input)) / 1e6;
}
export function readClaude(file, old, price) {
  const size = fs.statSync(file).size;
  const st = old?.v === VERSION && old.at <= size ? old : { v: VERSION, told: null, since: 0, last: null, unpriced: false, at: 0, used: null, model: null, compacts: {}, chars: { read: 0, write: 0, run: 0 }, open: {} };
  const fd = fs.openSync(file, 'r');
  try {
    let rest = Buffer.alloc(0);
    const chunk = Buffer.alloc(4 << 20);
    for (let at = st.at; at < size;) {
      const got = fs.readSync(fd, chunk, 0, Math.min(chunk.length, size - at), at);
      if (!got) break;
      at += got;
      const data = Buffer.concat([rest, chunk.subarray(0, got)]);
      const end = data.lastIndexOf(10) + 1;
      for (const line of data.toString('utf8', 0, end).split('\n')) claudeLine(st, line, price);
      rest = data.subarray(end);
      st.at = at - rest.length;
    }
  } finally { fs.closeSync(fd); }
  return st;
}
// The conversation a Claude Code process shows. One opened with /resume or from the list of agents may only be a
// viewer: the conversation runs in a background process, the viewer's own is empty, and its file has a parkedJobId.
// The window's title is then the name of the one it shows. Two with that name: neither is certain.
export function claudeSession(home, pid, title) {
  const dir = path.join(home, '.claude', 'sessions'), own = json(path.join(dir, `${pid}.json`));
  if (!own?.parkedJobId) return own?.sessionId ?? null;
  const name = String(title ?? '').replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, '').trim();
  let files = []; try { files = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)); } catch { /* none */ }
  const alive = (p) => { try { process.kill(p, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
  const jobs = files.map((f) => json(path.join(dir, f))).filter((x) => x?.kind === 'bg' && x.sessionId && alive(x.pid));
  const named = name ? jobs.filter((x) => x.name === name) : [];
  return (named.length === 1 ? named[0] : jobs.find((x) => x.jobId === own.parkedJobId))?.sessionId ?? own.sessionId ?? null;
}
function claudeFile(home, id) {
  const root = path.join(home, '.claude', 'projects');
  for (const d of fs.readdirSync(root)) {
    const f = path.join(root, d, `${id}.jsonl`);
    if (fs.existsSync(f)) return f;
  }
  return null;
}
// Where Claude compacts by itself, from the newest transcripts: looked up once for a model.
function learn(home, state, model) {
  const root = path.join(home, '.claude', 'projects'), files = [];
  for (const d of fs.readdirSync(root)) {
    let names; try { names = fs.readdirSync(path.join(root, d)); } catch { continue; }
    for (const f of names) if (f.endsWith('.jsonl')) { const p = path.join(root, d, f); files.push([fs.statSync(p).mtimeMs, p]); }
  }
  for (const [, f] of files.sort((a, b) => b[0] - a[0]).slice(0, 15)) {
    const c = readClaude(f, null).compacts[model];
    if (c) return c;
  }
  return null;
}

// ---- OpenCode and Kilo Code
// "OC | My session", "Kilo CLI | My session"; without the bar no session is open.
export function sessionTitle(title) {
  const i = (title ?? '').indexOf(' | ');
  return i < 0 ? null : title.slice(i + 3).trim() || null;
}
export function pickSession(sessions, title, cwd) {
  const cut = /(\.\.\.|…)$/.test(title) ? title.replace(/(\.\.\.|…)$/, '') : null;
  const hit = sessions.filter((s) => s.title === title);
  const list = hit.length || !cut ? hit : sessions.filter((s) => s.title?.startsWith(cut));
  return list.find((s) => s.directory === cwd) ?? list[0] ?? null;
}
export const tokensOf = (t) => n(t?.input) + n(t?.output) + n(t?.reasoning) + n(t?.cache?.read) + n(t?.cache?.write);

// A subagent that has been silent this long isn't called running: its program may have crashed.
const SILENT = 30 * 60e3;
export function isRunning(s, last, now) {
  if (now - Math.max(n(s.time_updated), n(s.time_busy), n(last?.at)) > SILENT) return false;
  if ('time_busy' in s && (s.time_busy || s.time_idle)) return n(s.time_busy) > n(s.time_idle);
  if (!last) return true; // just created
  if (last.role !== 'assistant') return true; // asked, not answered yet
  const m = last.data;
  return !m.error && (!m.time?.completed || m.finish === 'tool-calls');
}
// How a subagent is doing. Only a finished last reply counts as completed.
export function stateOf(running, last) {
  if (running) return 'running';
  const m = last?.data, e = m?.error;
  if (e) return /abort/i.test(`${e.name ?? ''} ${e.type ?? ''}`) ? 'stopped' : 'failed';
  return last?.role === 'assistant' && m?.time?.completed && m.finish !== 'tool-calls' ? 'completed' : 'stopped';
}
// The session's subagents, and theirs: running ones first, then the newest.
export function readSubs(db, table, sql, id, now = Date.now(), most = 8) {
  const rows = db.prepare(`WITH RECURSIVE sub(id) AS (SELECT id FROM ${table} WHERE parent_id=? UNION SELECT s.id FROM ${table} s JOIN sub ON s.parent_id=sub.id)
    SELECT * FROM ${table} WHERE id IN (SELECT id FROM sub) ORDER BY time_created DESC`).all(id);
  const last = db.prepare(table === 'session_v2'
    ? "SELECT type AS role, data, time_created AS at FROM session_message WHERE session_id=? AND type IN ('user','assistant') ORDER BY time_created DESC, id DESC LIMIT 1"
    : "SELECT json_extract(data,'$.role') AS role, data, time_created AS at FROM message WHERE session_id=? ORDER BY time_created DESC, id DESC LIMIT 1");
  const first = db.prepare(`SELECT min(time_created) AS at FROM ${table === 'session_v2' ? 'session_message' : 'message'} WHERE session_id=?`);
  // A session's own cost, or its replies' when they say more (older Kilo sessions have only those).
  const replies = db.prepare(table === 'session_v2' ? "SELECT sum(json_extract(data,'$.cost')) AS usd FROM session_message WHERE session_id=? AND type='assistant'"
    : "SELECT sum(json_extract(data,'$.cost')) AS usd FROM message WHERE session_id=?");
  const costOf = new Map(rows.map((s) => [s.id, Math.max(n(s.cost), n(replies.get(s.id).usd))]));
  const all = rows.map((s) => {
    const l = last.get(s.id);
    const data = l && JSON.parse(l.data);
    // Kilo leaves time_updated at the start: the last message says when it ended. In a copied
    // session the messages are older than the session.
    const from = Math.min(s.time_created, n(first.get(s.id)?.at) || Infinity);
    const said = Math.max(n(l?.at), n(data?.time?.completed));
    const end = n(s.time_idle) || (from < s.time_created && said ? said : Math.max(n(s.time_updated), said));
    const running = isRunning(s, l && { ...l, data }, now);
    return { s, from, end, running, state: stateOf(running, l && { ...l, data }), mode: s.agent ?? data?.mode ?? data?.agent ?? null };
  }).sort((a, b) => b.running - a.running);
  return {
    total: all.length,
    cost: [...costOf.values()].reduce((sum, usd) => sum + usd, 0),
    used: rows.reduce((sum, s) => sum + lastReply(db, sql, s.id).used, 0),
    unpriced: rows.filter((s) => !(costOf.get(s.id) > 0) && lastReply(db, sql, s.id).used).length,
    running: all.filter((x) => x.running).length,
    list: all.slice(0, most).map(({ s, from, end, running, state, mode }) => ({
      id: s.id, at: from, agent: mode, state, dir: s.directory ?? null,
      ms: (running ? now : end) - from,
      title: String(s.title ?? '').replace(/ \(@\S+ subagent\)$/, '') || 'Subagent', running, cost: costOf.get(s.id), ...lastReply(db, sql, s.id),
    })),
  };
}
function lastReply(db, sql, id) {
  for (const { data } of db.prepare(sql).all(id)) {
    const m = JSON.parse(data), used = tokensOf(m.tokens);
    if (used) return { used, provider: m.model?.providerID ?? m.providerID, model: m.model?.id ?? m.modelID };
  }
  return { used: 0, provider: null, model: null };
}

// Where sessions are, newest format first, and how to get one's latest replies.
function kindsOf(db) {
  const has = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
  const kinds = [];
  if (has.has('session_v2') && has.has('session_message')) {
    kinds.push(['session_v2', "SELECT data FROM session_message WHERE session_id=? AND type='assistant' ORDER BY time_created DESC, id DESC LIMIT 20"]);
  }
  if (has.has('session') && has.has('message')) {
    kinds.push(['session', "SELECT data FROM message WHERE session_id=? AND json_extract(data,'$.role')='assistant' ORDER BY time_created DESC, id DESC LIMIT 20"]);
  }
  return kinds;
}
export function sessionSql(db, id) {
  for (const [table, sql] of kindsOf(db)) if (db.prepare(`SELECT 1 FROM ${table} WHERE id=?`).get(id)) return { table, sql };
  return null;
}

// Characters of the session's tool calls by kind, since its last compaction. A result the app has
// cleared since (time.compacted) no longer counts.
export function readKinds(db, table, id) {
  const chars = { read: 0, write: 0, run: 0 };
  const add = (tool, size) => { const k = kindOf(tool); if (k) chars[k] += n(size); };
  if (table === 'session_v2') {
    const from = n(db.prepare("SELECT max(time_created) AS at FROM session_message WHERE session_id=? AND type='compaction'").get(id)?.at);
    for (const r of db.prepare(`SELECT json_extract(p.value,'$.name') AS tool, sum(coalesce(length(json_extract(p.value,'$.state.input')),0) + coalesce(length(json_extract(p.value,'$.state.content')),0)) AS size
      FROM session_message m, json_each(m.data,'$.content') p WHERE m.session_id=? AND m.type='assistant' AND m.time_created>=? AND json_extract(p.value,'$.type')='tool' GROUP BY 1`).all(id, from)) add(r.tool, r.size);
    // Newer versions keep a reply's parts in a table of their own.
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='session_part'").get()) {
      for (const r of db.prepare(`SELECT json_extract(data,'$.name') AS tool, sum(coalesce(length(json_extract(data,'$.state.input')),0) + coalesce(length(json_extract(data,'$.state.content')),0)) AS size
        FROM session_part WHERE session_id=? AND type='tool' AND time_created>=? GROUP BY 1`).all(id, from)) add(r.tool, r.size);
    }
    return chars;
  }
  const c = db.prepare("SELECT time_created AS at, json_extract(data,'$.tail_start_id') AS tail FROM part WHERE session_id=? AND json_extract(data,'$.type')='compaction' ORDER BY time_created DESC LIMIT 1").get(id);
  const from = n((c?.tail && db.prepare('SELECT time_created AS at FROM message WHERE id=?').get(c.tail)?.at) || c?.at);
  for (const r of db.prepare(`SELECT json_extract(data,'$.tool') AS tool, sum(coalesce(length(json_extract(data,'$.state.input')),0)
      + CASE WHEN json_extract(data,'$.state.time.compacted') IS NULL THEN coalesce(length(json_extract(data,'$.state.output')),0) ELSE 0 END) AS size
    FROM part WHERE session_id=? AND time_created>=? AND json_extract(data,'$.type')='tool' GROUP BY 1`).all(id, from)) add(r.tool, r.size);
  return chars;
}

// The main session of one that Kilo's plugin (~/.config/kilo/plugin/herdr-status.js) noted: it may be a subagent's.
export function rootOf(db, table, id) {
  let s = null;
  for (let i = 0; id && i < 8; i++, id = s.parent_id) { const up = db.prepare(`SELECT id, title, directory, parent_id FROM ${table} WHERE id=?`).get(id); if (!up) break; s = up; }
  return s;
}
export function readDb(db, title, cwd, noted = null, most = 8) {
  for (const [table, sql] of kindsOf(db)) {
    const s = (title && pickSession(db.prepare(`SELECT id, title, directory FROM ${table} WHERE parent_id IS NULL ORDER BY time_updated DESC`).all(), title, cwd)) || rootOf(db, table, noted);
    if (!s) continue;
    const subs = readSubs(db, table, sql, s.id, Date.now(), most);
    // Kilo's session.cost leaves its subagents out, its messages have them; older sessions have only the messages.
    const own = n(db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(s.id).cost);
    const said = n(db.prepare(table === 'session_v2' ? "SELECT sum(json_extract(data,'$.cost')) AS usd FROM session_message WHERE session_id=? AND type='assistant'"
      : "SELECT sum(json_extract(data,'$.cost')) AS usd FROM message WHERE session_id=?").get(s.id).usd);
    const reply = lastReply(db, sql, s.id);
    let kinds = null; // the plain bar still works without it
    try { kinds = kindsOfUse(readKinds(db, table, s.id), reply.used); } catch { /* an unknown format */ }
    return { ...reply, kinds, cost: Math.max(said, own + subs.cost), ...(subs.total ? { subs: { session: s.id, ...subs } } : {}) };
  }
  return null;
}

// The model lists are large: a limit is looked up once, until the list changes.
function limitOf(home, state, agent, provider, model) {
  if (!model) return null;
  const file = path.join(home, '.cache', agent, 'models.json');
  let at; try { at = fs.statSync(file).mtimeMs; } catch { return null; }
  const key = `${agent}/${provider}/${model}`, known = state.limits[key];
  if (known?.at === at) return known.max;
  const l = json(file)?.[provider]?.models?.[model]?.limit;
  state.limits[key] = { at, max: n(l?.input) || n(l?.context) || null };
  return state.limits[key].max;
}

function claudePrice(home, state) {
  let list;
  return (model, u) => {
    if (!(model in (state.prices ??= {})) || state.pricedAt !== new Date().toDateString()) {
      list ??= json(path.join(home, '.cache', 'opencode', 'models.json')) ?? json(path.join(home, '.cache', 'kilo', 'models.json')) ?? {};
      state.prices[model] = list.anthropic?.models?.[model]?.cost ?? null;
      state.pricedAt = new Date().toDateString();
    }
    return priceOf(state.prices[model], u);
  };
}

const get = (t) => new Promise((done) => execFile('hc', ['get', t, '--json'], { timeout: 4000 }, (e, out) => {
  try { done(e ? null : JSON.parse(out)); } catch { done(null); }
}));

export async function contextOf(term, home, state, most = 8) {
  const f = term?.foreground ?? {};
  const agent = [term?.status?.app, path.basename(f.argv?.[0] ?? ''), f.name].map((x) => String(x ?? '').toLowerCase())
    .map((x) => (x.startsWith('claude') ? 'claude' : x.startsWith('opencode') ? 'opencode' : x.startsWith('kilo') ? 'kilo' : null)).find(Boolean);
  if (!agent) return null;
  if (agent === 'claude') {
    const id = claudeSession(home, f.pid, term.title);
    const file = id && claudeFile(home, id);
    if (!file) return { agent, used: 0, max: null, model: null };
    const st = state.claude[id] = readClaude(file, state.claude[id], claudePrice(home, state));
    st.seen = Date.now();
    const max = (model) => limitOf(home, state, 'opencode', 'anthropic', model) ?? limitOf(home, state, 'kilo', 'anthropic', model);
    const found = readClaudeSubs(folderOf(file), id, st.subs ??= {}, claudePrice(home, state), Date.now(), most);
    const subs = found && { subs: { session: id, ...found, list: found.list.map(({ at, ...x }) => ({ ...x, max: max(x.model) })) } };
    if (!st.model) return { agent, used: 0, max: null, model: null, ...subs };
    if (st.compacts[st.model]) state.compacts[st.model] = st.compacts[st.model];
    else if (state.compacts[st.model] === undefined) state.compacts[st.model] = learn(home, state, st.model);
    const limit = max(st.model);
    const c = state.compacts[st.model];
    const compacts = c && st.used <= c * 1.05 ? c : null;
    return { agent, used: st.used ?? 0, kinds: kindsOfUse(st.chars, st.used), max: compacts ?? limit, limit, compacts, model: st.model,
      // Without a price for a model the sum would be too low: then only Claude Code's own total counts.
      cost: st.unpriced ? st.told : (st.told ?? 0) + st.since, estimated: st.told === null || st.since > 0, ...subs };
  }
  const title = sessionTitle(term.title);
  const noted = agent === 'kilo' ? json(path.join(home, '.cache', 'herdr-kilo', `${f.pid}.json`))?.session ?? null : null;
  if (!title && !noted) return { agent, used: 0, max: null, model: null };
  const file = path.join(home, '.local', 'share', agent, `${agent}.db`);
  if (!fs.existsSync(file)) return null;
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true, timeout: 1000 });
  try {
    const r = readDb(db, title, f.cwd, noted, most);
    const max = (x) => limitOf(home, state, agent, x.provider, x.model);
    return r && { agent, used: r.used, kinds: r.kinds, max: max(r), model: r.model, cost: r.cost,
      ...(r.subs && { subs: { ...r.subs, list: r.subs.list.map((x) => ({ id: x.id, agent: x.agent, dir: x.dir, title: x.title, running: x.running, state: x.state, ms: x.ms, used: x.used, cost: x.cost, model: x.model, max: max(x) })) } }) };
  } finally { db.close(); }
}

/** The contexts of these terminals. file: what is kept between two looks. all: those whose every subagent is listed, not just 8. */
export async function contexts(names, file = null, all = []) {
  const state = { claude: {}, compacts: {}, limits: {}, ...(file && json(file)) };
  const out = {};
  await Promise.all(names.map(async (t) => {
    try { const c = await contextOf(await get(t), os.homedir(), state, all.includes(t) ? Infinity : 8); if (c) out[t] = c; } catch (e) { process.stderr.write(`${t}: ${e.message}\n`); }
  }));
  if (file) {
    for (const [id, s] of Object.entries(state.claude)) if (Date.now() - (s.seen ?? 0) > 7 * 864e5) delete state.claude[id];
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.${process.pid}`, JSON.stringify(state)); fs.renameSync(`${file}.${process.pid}`, file);
  }
  return out;
}
async function main(args) {
  const i = args.indexOf('--state'), file = i < 0 ? null : args.splice(i, 2)[1];
  const a = args.indexOf('--all'), all = a < 0 ? [] : args.splice(a, 2)[1].split(',');
  process.stdout.write(JSON.stringify(await contexts(args, file, all)));
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));

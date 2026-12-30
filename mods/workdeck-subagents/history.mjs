// OpenCode's and Kilo Code's own subagents, read-only from their local databases, and Claude Code's
// from their logs (a subagent is <session>/<id> there):
//   node history.mjs list <opencode|kilo|claude> <session>    the session's subagents
//   node history.mjs show <opencode|kilo|claude> <subagent>   what one was asked, thought, ran and said
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSubs, sessionSql } from '../workdeck-pane-controls/context.mjs';
import { readClaudeSubs } from '../workdeck-pane-controls/claude-subs.mjs';

const STEPS = 400; // the newest ones
const cut = (s, max) => (s.length > max ? `${s.slice(0, max)}\n… ${(s.length - max).toLocaleString('en-US')} more characters` : s);
const str = (v) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v, null, 2));
const errorText = (e) => (typeof e === 'string' ? e : e?.message ?? e?.data?.message ?? e?.name ?? '');

export function about(input) {
  const i = input ?? {};
  const v = i.filePath ?? i.path ?? i.command ?? i.pattern ?? i.query ?? i.url ?? i.description ?? i.name;
  return typeof v === 'string' ? v.split('\n')[0].slice(0, 300) : '';
}
export function step(p) {
  if (p.synthetic || p.ignored) return null;
  if (p.type === 'text') return p.text?.trim() ? { kind: 'text', text: cut(p.text, 40000) } : null;
  if (p.type === 'reasoning') return p.text?.trim() ? { kind: 'thinking', text: cut(p.text, 12000) } : null;
  if (p.type !== 'tool') return null;
  const s = p.state ?? {};
  const out = Array.isArray(s.content) ? s.content.map((c) => c.text ?? `[${c.type}]`).join('\n') : str(s.output);
  return { kind: 'tool', name: p.name ?? p.tool ?? 'tool', about: about(s.input), status: s.status ?? 'pending',
    input: cut(str(s.input), 6000), output: cut(errorText(s.error) || out, 6000) };
}
export function readHistory(db, id, most = STEPS) {
  const has = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name));
  const steps = [];
  const add = (key, s) => { if (s) steps.push({ key, ...s }); };
  const v2 = has.has('session_v2') && db.prepare('SELECT 1 FROM session_v2 WHERE id=?').get(id);
  const rows = v2
    ? db.prepare("SELECT id, type AS role, data FROM session_message WHERE session_id=? AND type IN ('user','assistant') ORDER BY seq").all(id)
    : db.prepare("SELECT id, json_extract(data,'$.role') AS role, data FROM message WHERE session_id=? ORDER BY time_created, id").all(id);
  const parts = new Map();
  // Newer OpenCode versions keep the parts in their own table, older ones in the message itself.
  const sql = v2 ? (has.has('session_part') ? 'SELECT message_id, data FROM session_part WHERE session_id=? ORDER BY message_id, ordinal' : null)
    : 'SELECT message_id, data FROM part WHERE session_id=? ORDER BY message_id, id';
  for (const r of sql ? db.prepare(sql).all(id) : []) {
    if (!parts.has(r.message_id)) parts.set(r.message_id, []);
    parts.get(r.message_id).push(JSON.parse(r.data));
  }
  for (const r of rows) {
    const m = JSON.parse(r.data);
    const own = [...(Array.isArray(m.content) ? m.content : []), ...(parts.get(r.id) ?? [])];
    if (r.role === 'user') {
      const text = [m.text, ...own.filter((p) => p.type === 'text' && !p.synthetic && !p.ignored).map((p) => p.text)].filter(Boolean).join('\n\n');
      if (text.trim()) add(r.id, { kind: 'asked', text: cut(text, 40000) });
      continue;
    }
    own.forEach((p, i) => add(`${r.id}:${i}`, step(p)));
    if (m.error) add(`${r.id}:error`, { kind: 'error', text: errorText(m.error) || 'Stopped with an error' });
  }
  return { left: Math.max(0, steps.length - most), steps: steps.slice(-most) };
}
export function readList(db, id) {
  const { table, sql } = sessionSql(db, id) ?? {};
  return table ? readSubs(db, table, sql, id, Date.now(), 200) : { total: 0, running: 0, list: [] };
}

// ---- Claude Code
export function claudeHistory(text, most = STEPS, main = false) {
  const steps = [], tools = new Map();
  for (const line of text.split('\n')) {
    if (!line || line.startsWith('{"type":"api-request') || !/"type":"(user|assistant)"/.test(line)) continue;
    let r; try { r = JSON.parse(line); } catch { continue; }
    if ((r.type !== 'user' && r.type !== 'assistant') || (main && r.isSidechain) || r.isCompactSummary) continue;
    const c = r.message?.content, own = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : [];
    own.forEach((p, i) => {
      const key = `${r.uuid}:${i}`;
      if (p.type === 'text' && p.text?.trim()) { if (!r.isMeta) steps.push({ key, kind: r.isApiErrorMessage ? 'error' : r.type === 'user' ? 'asked' : 'text', text: cut(p.text, 40000) }); }
      else if (p.type === 'thinking' && p.thinking?.trim()) steps.push({ key, kind: 'thinking', text: cut(p.thinking, 12000) });
      else if (p.type === 'tool_use' && p.name === 'SubagentHandback') { const said = Object.values(p.input ?? {}).filter((x) => typeof x === 'string').sort((a, b) => b.length - a.length)[0]; if (said) steps.push({ key, kind: 'text', text: cut(said, 40000) }); }
      else if (p.type === 'tool_use') {
        const s = { key, kind: 'tool', name: p.name, about: about({ filePath: p.input?.file_path, ...p.input }), status: 'running', input: cut(str(p.input), 6000), output: '' };
        steps.push(s); tools.set(p.id, s);
      } else if (p.type === 'tool_result' && tools.has(p.tool_use_id)) {
        const s = tools.get(p.tool_use_id);
        s.status = p.is_error ? 'error' : 'completed';
        s.output = cut(Array.isArray(p.content) ? p.content.map((x) => x.text ?? `[${x.type}]`).join('\n') : str(p.content), 6000);
      }
    });
  }
  return { left: Math.max(0, steps.length - most), steps: steps.slice(-most) };
}
function claude(what, id) {
  const [session, sub, more] = id.split('/');
  if (more !== undefined || ![session, sub ?? 'x'].every((x) => /^[\w-]+$/.test(x)) || (what === 'show') !== (sub !== undefined)) throw new Error('not a session of Claude Code');
  const root = path.join(os.homedir(), '.claude', 'projects');
  const dir = fs.readdirSync(root).map((d) => path.join(root, d, session, 'subagents')).find((d) => fs.existsSync(d));
  if (!dir) return what === 'list' ? { total: 0, running: 0, list: [] } : { left: 0, steps: [] };
  return what === 'list' ? readClaudeSubs(dir, session, {}, null, Date.now(), 200) ?? { total: 0, running: 0, list: [] } : claudeHistory(fs.readFileSync(path.join(dir, `agent-${sub}.jsonl`), 'utf8'));
}

async function main([what, agent, id]) {
  if (!['list', 'show'].includes(what) || !['opencode', 'kilo', 'claude'].includes(agent) || !id) throw new Error('usage: history.mjs list|show opencode|kilo|claude <session>');
  if (agent === 'claude') return void process.stdout.write(JSON.stringify(claude(what, id)));
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(path.join(os.homedir(), '.local', 'share', agent, `${agent}.db`), { readOnly: true, timeout: 1500 });
  try { process.stdout.write(JSON.stringify(what === 'list' ? readList(db, id) : readHistory(db, id))); } finally { db.close(); }
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));

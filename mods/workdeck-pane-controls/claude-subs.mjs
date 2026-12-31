// Claude Code's subagents: each has a log beside the session's own transcript,
//   <session>/subagents/agent-<id>.jsonl, and agent-<id>.meta.json with its task and kind.
// Reads only what was added since the last time. Local files only.
import fs from 'node:fs';
import path from 'node:path';

const n = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
const SILENT = 30 * 60e3; // silent this long isn't called running: its program may have gone
const VERSION = 2;
export const folderOf = (transcript) => path.join(transcript.replace(/\.jsonl$/, ''), 'subagents');

export function subLine(st, line, price) {
  if (!line || line.startsWith('{"type":"api-request') || !/"type":"(user|assistant)"/.test(line)) return;
  let r; try { r = JSON.parse(line); } catch { return; }
  if (r.type !== 'user' && r.type !== 'assistant') return;
  const at = Date.parse(r.timestamp), m = r.message ?? {};
  if (at) { st.from ??= at; st.end = at; }
  if (r.type === 'user') {
    const c = m.content, text = typeof c === 'string' ? c : (Array.isArray(c) ? c : []).map((x) => x.text ?? '').join('');
    // A subagent that hands its report back ends with that tool's result, not with a reply.
    st.state = r.toolEndsTurn ? 'completed' : text.startsWith('[Request interrupted') ? 'stopped' : 'running';
    return;
  }
  // Otherwise only a reply that ends its turn is the end; a new message to it starts it again.
  st.state = r.isApiErrorMessage ? 'failed' : m.stop_reason && m.stop_reason !== 'tool_use' && m.stop_reason !== 'pause_turn' ? 'completed' : 'running';
  const u = m.usage, used = u && m.model !== '<synthetic>' ? n(u.input_tokens) + n(u.cache_read_input_tokens) + n(u.cache_creation_input_tokens) + n(u.output_tokens) : 0;
  if (!used) return;
  st.used = used; st.model = m.model;
  if (m.id === st.last) return; // one reply is written once for each of its parts
  st.last = m.id;
  const usd = price?.(m.model, u);
  if (usd == null) st.unpriced = true; else st.cost += usd;
}
export function readSub(file, old, price) {
  const size = fs.statSync(file).size;
  const st = old?.v === VERSION && old.at <= size ? old : { v: VERSION, at: 0, state: 'running', used: 0, model: null, cost: 0, last: null };
  if (st.at === size) return st;
  const fd = fs.openSync(file, 'r');
  try {
    let rest = Buffer.alloc(0); const chunk = Buffer.alloc(1 << 20);
    for (let at = st.at; at < size;) {
      const got = fs.readSync(fd, chunk, 0, Math.min(chunk.length, size - at), at);
      if (!got) break;
      at += got;
      const data = Buffer.concat([rest, chunk.subarray(0, got)]), end = data.lastIndexOf(10) + 1;
      for (const line of data.toString('utf8', 0, end).split('\n')) subLine(st, line, price);
      rest = data.subarray(end); st.at = at - rest.length;
    }
  } finally { fs.closeSync(fd); }
  return st;
}
/** Like readSubs for OpenCode and Kilo: { total, running, used, cost, list }, running ones first, then the newest. */
export function readClaudeSubs(dir, session, kept, price, now = Date.now(), most = 8) {
  let names; try { names = fs.readdirSync(dir); } catch { return null; }
  const all = [];
  for (const f of names) {
    const id = /^agent-([\w-]+)\.jsonl$/.exec(f)?.[1];
    if (!id) continue;
    try {
      const st = kept[id] = readSub(path.join(dir, f), kept[id], price);
      let meta = {}; try { meta = JSON.parse(fs.readFileSync(path.join(dir, `agent-${id}.meta.json`), 'utf8')); } catch { /* an older version */ }
      const from = st.from ?? now, running = st.state === 'running' && now - Math.max(n(st.end), n(st.from)) <= SILENT;
      all.push({ id: `${session}/${id}`, at: from, agent: meta.agentType ?? null, dir: null, title: meta.description || 'Subagent', running,
        state: running ? 'running' : st.state === 'running' ? 'stopped' : st.state, ms: (running ? now : n(st.end) || from) - from, used: st.used, cost: st.unpriced ? undefined : st.cost, model: st.model });
    } catch { /* gone meanwhile */ }
  }
  if (!all.length) return null;
  all.sort((a, b) => b.running - a.running || b.at - a.at);
  return { total: all.length, running: all.filter((x) => x.running).length, used: all.reduce((s, x) => s + x.used, 0), unpriced: all.filter((x) => x.used && !(x.cost > 0)).length, cost: all.reduce((s, x) => s + n(x.cost), 0), list: all.slice(0, most) };
}

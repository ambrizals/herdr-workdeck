// The closed tabs of a space, worked out from what workdeck-spaces remembered (shared "space.closed") and what Herdr's core
// still has (workdeck-spaces/closed.mjs). No drawing here, so it can be tested.
export const NAMES = { claude: "Claude Code", opencode: "OpenCode", kilo: "Kilo Code" };
const RESUME = { claude: "--resume", opencode: "--session", kilo: "--session" };
export const ICONS = { claude: ["icons/claude.svg", false], opencode: ["icons/opencode.svg", true], kilo: ["mods/agent-usage/kilo.svg", true] };
const PREFIX = /^(OC|OpenCode|Kilo( CLI| Code)?) \| /i;
export const agentIn = (title) => { const m = PREFIX.exec(title ?? ""); return m ? (/^k/i.test(m[1]) ? "kilo" : "opencode") : null; };
/** A name worth showing: not a tab's number, and not the folder or computer that a shell writes there. */
export function nameOf(text) {
  const s = String(text ?? "").replace(PREFIX, "").replace(/^[^\p{L}\p{N}~/]+/u, "").trim();
  return /^\d+$/.test(s) || /^[~/]\S*$/.test(s) || /^\S+@\S+:/.test(s) || /^t[0-9a-z]{1,4}$/.test(s) ? "" : s;
}
/** kept: [{terminal, name, title, agent, session, folder, at, program, icon, tint}], core: closed.mjs's list.
 *  hidden: keys that were removed. open: terminals and conversations that are open now. Newest first. */
export function merge(kept = [], core = [], { hidden = [], open = [] } = {}) {
  const gone = new Set(hidden), now = new Set(open), byName = new Map(core.map((c) => [c.terminal, c])), used = new Set(kept.map((k) => k.terminal).filter(Boolean)), rows = [];
  const add = (k, c) => {
    const agent = k?.agent ?? c?.agent ?? agentIn(c?.title) ?? null, session = k?.session ?? c?.session ?? null, terminal = k?.terminal ?? c?.terminal ?? null;
    const kind = NAMES[agent] ?? k?.program ?? "Terminal", folder = k?.folder || c?.folder || "";
    rows.push({ key: terminal ?? session, terminal, text: Boolean(c), title: nameOf(k?.name) || nameOf(k?.title) || nameOf(c?.name) || nameOf(c?.title) || kind, kind, agent, session, folder, at: k?.at ?? c?.at ?? null, code: c?.code ?? 0, icon: k?.icon ?? ICONS[agent]?.[0] ?? null, tint: k?.icon ? Boolean(k.tint) : Boolean(ICONS[agent]?.[1]) });
  };
  for (const k of kept) {
    // One from before terminals were remembered: the same conversation by its title.
    const c = k.terminal ? byName.get(k.terminal) : core.find((x) => !used.has(x.terminal) && nameOf(k.title) && [x.title, x.name].some((n) => nameOf(n) === nameOf(k.title)));
    if (c) used.add(c.terminal);
    add(k, c);
  }
  for (const c of core) if (!used.has(c.terminal)) add(null, c);
  rows.sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
  const seen = new Set();
  return rows.filter((r) => {
    if (!r.key || gone.has(r.key) || (r.session && gone.has(r.session)) || now.has(r.terminal) || now.has(r.session) || (r.session && seen.has(r.session))) return false;
    if (r.session) seen.add(r.session);
    return true;
  });
}
/** Everything of a space in one list: the conversations of the agents (workdeck-spaces/talks.mjs) and the closed terminals.
 *  sessions: { conversation: pane } of those that are open now. Newest first. */
export function history(closed, talks = [], { hidden = [], sessions = {} } = {}) {
  const gone = new Set(hidden), known = new Set(talks.map((t) => t.session)), named = new Set(talks.map((t) => `${t.agent} ${nameOf(t.title)}`));
  const rows = talks.map((t) => ({ key: t.session, terminal: null, text: true, title: t.title, kind: NAMES[t.agent], agent: t.agent, session: t.session, folder: t.folder, at: t.at, model: t.model, cost: t.cost, code: 0, icon: ICONS[t.agent][0], tint: ICONS[t.agent][1] }));
  // A closed tab of an agent is its conversation, which is there already; one from another folder isn't.
  for (const r of closed) if (r.session ? !known.has(r.session) : !(r.agent && named.has(`${r.agent} ${nameOf(r.title)}`))) rows.push(r.session ? { ...r, key: r.session, text: true } : r);
  return rows.filter((r) => !gone.has(r.key)).map((r) => ({ ...r, open: (r.session && sessions[r.session]) || null })).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
}
export const canContinue = (r) => Boolean(r?.session && RESUME[r.agent]);
export const actionOf = (r) => (r.open ? "Go to tab" : canContinue(r) ? "Continue" : "Open again");
/** What tab.new needs. A terminal starts anew in its folder: its old command isn't run again. */
export const tabOf = (r) => ({ ...(r.folder ? { folder: r.folder } : {}), ...(canContinue(r) ? { argv: [r.agent, RESUME[r.agent], r.session] } : r.title && r.title !== "Terminal" && !r.agent ? { name: r.title } : {}) });
export function filter(rows, kind, words) {
  const w = String(words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => (kind === "all" || (kind === "terminals" ? !r.agent : r.agent === kind)) && w.every((x) => `${r.title} ${r.kind} ${r.folder}`.toLowerCase().includes(x)));
}
const two = (n) => String(n).padStart(2, "0"), MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dayStart = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export const clock = (at) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export function dayOf(at, now) {
  if (!at) return "Earlier";
  const days = Math.round((dayStart(now) - dayStart(at)) / 864e5), d = new Date(at);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === new Date(now).getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}
export function when(at, now) {
  if (!at) return "";
  const m = Math.max(0, Math.floor((now - at) / 60000)), day = dayOf(at, now);
  return day !== "Today" ? `${day}, ${clock(at)}` : m < 1 ? "just now" : m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ago`;
}
/** In a list with the days above the rows. */
export const timeOf = (at, now) => (!at ? "" : dayOf(at, now) === "Today" ? when(at, now) : clock(at));
/** A folder as the space calls it: its own name, and what is below it. */
export function shortFolder(folder, root, tilde = (x) => x) {
  const base = String(root ?? "").replace(/\/+$/, ""), at = base.lastIndexOf("/");
  return base && tilde(base) !== "~" && (folder === base || folder.startsWith(`${base}/`)) ? folder.slice(at + 1) : tilde(folder);
}
export const money = (usd) => (!usd ? "" : usd < 0.01 ? "<$0.01" : `$${usd.toFixed(2)}`);
/** [{day, rows}], in the order of the rows. */
export function days(rows, now) {
  const out = [];
  for (const r of rows) { const day = dayOf(r.at, now); if (out.at(-1)?.day !== day) out.push({ day, rows: [] }); out.at(-1).rows.push(r); }
  return out;
}
/** The text of a terminal as lines, without the empty rest of its screen. */
export function linesOf(text) {
  const list = String(text ?? "").replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "").replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+$/, ""));
  while (list.length && !list.at(-1)) list.pop();
  while (list.length && !list[0]) list.shift();
  return list;
}
/** Lines that fit: a longer one goes on in the next row. */
export const wrap = (lines, cols) => lines.flatMap((l) => (l.length <= cols ? [l] : Array.from({ length: Math.ceil(l.length / cols) }, (_x, i) => l.slice(i * cols, (i + 1) * cols))));
export const found = (lines, word) => { const w = String(word ?? "").toLowerCase(); return w ? lines.flatMap((l, i) => (l.toLowerCase().includes(w) ? [i] : [])) : []; };

// ---- A conversation: what was asked and said, with the work between folded into lines.
const WORK = [[/^(read|view)$/i, "Read", "file"], [/^(edit|write|multiedit|apply_patch|patch|notebookedit)$/i, "Changed", "file"], [/^(bash|shell|execute_command)$/i, "Ran", "command"], [/^(grep|glob|list|ls|search|codesearch)$/i, "Searched", "time"], [/^(webfetch|websearch)$/i, "Looked up", "page"], [/^(agent|task)$/i, "Started", "subagent"]];
const kindOf = (name) => { const i = WORK.findIndex(([re]) => re.test(name)); return i < 0 ? `x${name}` : i; };
/** steps of talks.mjs → [{ key, kind: asked|text|error|work, text } or { …, label, about, items, bad }] */
export function blocks(steps) {
  const out = [];
  for (const s of steps) {
    if (s.kind !== "tool") { out.push(s); continue; }
    const kind = kindOf(s.name), last = out.at(-1);
    if (last?.kind === "work" && last.of === kind) last.items.push(s); else out.push({ key: s.key, kind: "work", of: kind, items: [s] });
  }
  for (const b of out) if (b.kind === "work") {
    const [, verb, noun] = WORK[b.of] ?? [], files = noun === "file" ? new Set(b.items.map((x) => x.about)).size : b.items.length;
    b.label = verb ? `${verb} ${files === 1 && noun !== "time" ? `a ${noun}` : files === 1 ? "once" : `${files} ${noun}s`}` : `Used ${b.items[0].name}${b.items.length > 1 ? `, ${b.items.length} times` : ""}`;
    b.about = [...new Set(b.items.map((x) => (noun === "file" ? x.about.split("/").pop() : x.about)).filter(Boolean))].join(", ").slice(0, 300);
    b.bad = b.items.filter((x) => x.status === "error").length;
  }
  return out;
}
export const plain = (list, who) => list.map((b) => (b.kind === "work" ? `[${b.label}${b.about ? `: ${b.about}` : ""}]` : `${b.kind === "asked" ? "You" : b.kind === "error" ? "Error" : who}:\n${b.text}`)).join("\n\n");
export const hitsIn = (list, word) => { const w = String(word ?? "").toLowerCase(); return w ? list.flatMap((b, i) => ((b.kind === "work" ? `${b.label} ${b.about}` : b.text).toLowerCase().includes(w) ? [i] : [])) : []; };

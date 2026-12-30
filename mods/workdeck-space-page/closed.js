// The closed tabs of a space, worked out from what workdeck-spaces remembered (shared "space.closed") and what Herdr's core
// still has (workdeck-spaces/closed.mjs). No drawing here, so it can be tested.
const NAMES = { claude: "Claude Code", opencode: "OpenCode", kilo: "Kilo Code" };
const RESUME = { claude: "--resume", opencode: "--session", kilo: "--session" };
const ICONS = { claude: ["icons/claude.svg", false], opencode: ["icons/opencode.svg", true], kilo: ["mods/agent-usage/kilo.svg", true] };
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
export const canContinue = (r) => Boolean(r?.session && RESUME[r.agent]);
export const actionOf = (r) => (canContinue(r) ? "Continue" : "Open again");
/** What tab.new needs. A terminal starts anew in its folder: its old command isn't run again. */
export const tabOf = (r) => ({ ...(r.folder ? { folder: r.folder } : {}), ...(canContinue(r) ? { argv: [r.agent, RESUME[r.agent], r.session] } : r.title && r.title !== "Terminal" && !r.agent ? { name: r.title } : {}) });
export function filter(rows, kind, words) {
  const w = String(words ?? "").toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((r) => (kind === "agents" ? r.agent : kind === "terminals" ? !r.agent : true) && w.every((x) => `${r.title} ${r.kind} ${r.folder}`.toLowerCase().includes(x)));
}
const two = (n) => String(n).padStart(2, "0"), MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dayStart = (ms) => { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
export const clock = (at) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
export function dayOf(at, now) {
  if (!at) return "Earlier";
  const days = Math.round((dayStart(now) - dayStart(at)) / 864e5), d = new Date(at);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
export function when(at, now) {
  if (!at) return "";
  const m = Math.max(0, Math.floor((now - at) / 60000)), day = dayOf(at, now);
  return day !== "Today" ? `${day}, ${clock(at)}` : m < 1 ? "just now" : m < 60 ? `${m}m ago` : `${Math.floor(m / 60)}h ago`;
}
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

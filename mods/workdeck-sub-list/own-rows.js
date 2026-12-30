// A copy of workdeck-agents/own-rows.js (a mod can't import from another), showing all the reader lists.
// What the list shows of an agent's own subagents: running ones first, then the newest, then "N more".
const MOST = 8;
export const WORD = { running: "Running", completed: "Completed", failed: "Failed", stopped: "Stopped" };
export function took(ms) {
  const s = Math.max(0, Math.round((ms || 0) / 1000)), m = Math.floor(s / 60);
  return s < 60 ? `${s}s` : m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`;
}
const short = (n) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

const usd = (n) => (n > 0 && n < 0.01 ? "<$0.01" : `$${n.toFixed(2)}`);

export function rowsOf(c) {
  const subs = c?.subs;
  if (!subs?.total) return [];
  const props = { agent: c.agent, session: subs.session };
  // Every running one is shown, as far as the reader lists them.
  const shown = subs.list.slice(0, Math.max(MOST, subs.list.filter((x) => x.running).length));
  const more = subs.total - shown.length;
  const rows = shown.map((x) => ({
    t: { address: x.id, status: x.running ? "working" : "idle" }, title: x.title, mode: x.agent || "subagent", state: x.state, took: took(x.ms), spent: [x.used ? short(x.used) : "", Number.isFinite(x.cost) ? usd(x.cost) : ""].filter(Boolean).join(" · "), dir: x.dir, open: { ...props, pick: x.id },
    tip: `${x.title}\n${WORD[x.state]} · ${took(x.ms)} · ${x.agent || "subagent"}${x.used ? ` · ${short(x.used)} context` : ""}${Number.isFinite(x.cost) ? ` · ${usd(x.cost)}` : ""}\n${c.agent === "claude" ? "Click for its history" : "Click to open it, right-click for its history"}`,
  }));
  if (more > 0) rows.push({ t: { address: `${subs.session}-more`, status: null }, title: `${more} more…`, more, open: props, tip: "Show all subagents" });
  return rows;
}

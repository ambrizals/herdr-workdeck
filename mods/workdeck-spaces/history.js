// Closed workspaces, kept so they can be opened again as they were: name, color, place, tabs and the
// conversations of their agents (Claude Code, OpenCode, Kilo Code). Nothing here runs or draws anything.
const KEEP = 20, TALKS = 6, SHUT = 40;
const RESUME = { claude: "--resume", opencode: "--session", kilo: "--session" };
const MODS = ["kube", "workdeck-db-explorer", "cockpit-browser"]; // tabs that open without being told what to show
const clean = (f) => (f && f.length > 1 ? f.replace(/\/+$/, "") : f || "");

export const agentOf = (p) => /claude|opencode|kilo/.exec(p.terminal && !p.terminal.includes("/") ? `${p.app ?? ""} ${p.program?.key ?? ""}`.toLowerCase() : "")?.[0] ?? null;
export const titleOf = (title) => String(title ?? "").replace(/^(OC|OpenCode|Kilo( CLI| Code)?) \| /i, "").replace(/^[^\p{L}\p{N}]+/u, "").trim();

/** A workspace as it is now. sessions: { terminal: { agent, id } }. */
export function snap(s, panes, sessions, folder) {
  const tabs = (s.tabs ?? []).flatMap((tab) => panes.filter((p) => p.tab === tab.id).map((p) => {
    const agent = agentOf(p), known = agent && sessions[p.terminal]?.agent === agent ? sessions[p.terminal].id : null;
    return { name: tab.named ? tab.name : "", mod: p.mod ?? null, folder: clean(p.cwd) || clean(folder), agent, session: known, title: agent ? titleOf(p.title) : "",
      ...(p.terminal && !p.terminal.includes("/") && !p.mod ? { terminal: p.terminal, label: p.title === p.terminal ? "" : p.title ?? "", ...(p.app ? { program: p.program?.name ?? null, icon: p.program?.icon ?? null, tint: Boolean(p.program?.tint) } : {}) } : {}) };
  }));
  return { id: s.id, name: s.name, named: Boolean(s.named), index: s.index, folder: clean(folder), tabs };
}
const only = (list) => list.filter((x, i) => x.session && list.findIndex((y) => y.session === x.session) === i);

/** What changed since the last look: workspaces that are gone, and conversations that ended in open ones. */
export function step(before, now, earlier) {
  const open = new Set(now.flatMap((s) => s.tabs.map((x) => x.session).filter(Boolean))), ids = new Map(now.map((s) => [s.id, s]));
  let next = earlier;
  const closed = [];
  for (const old of before) {
    const gone = !ids.has(old.id), ended = old.tabs.filter((x) => x.session && !open.has(x.session));
    // A tab that was moved elsewhere is still open.
    if (gone) closed.push({ ...old, tabs: old.tabs.filter((x) => !x.session || !open.has(x.session)), earlier: (earlier[old.id] ?? []).filter((x) => !open.has(x.session)) });
    else if (ended.length) next = { ...next, [old.id]: only([...ended, ...(next[old.id] ?? [])]).slice(0, TALKS) };
  }
  return { closed, earlier: next };
}
/** The closed tabs of each workspace, newest first, for its page (workdeck-space-page/closed.js). Only names, folders and
 *  times: the text stays with Herdr's core. A tab that was moved is still open, and so isn't here. */
export function shut(before, now, kept, at) {
  const open = new Set(now.flatMap((s) => s.tabs.flatMap((x) => [x.terminal, x.session])).filter(Boolean));
  let next = kept;
  for (const old of before) {
    const gone = old.tabs.filter((x) => x.terminal && !open.has(x.terminal) && !(x.session && open.has(x.session)))
      .map(({ terminal, name, title, label, agent, session, folder, program, icon, tint }) => ({ terminal, name, title: title || label, agent, session, folder, program, icon, tint, at }));
    if (gone.length) next = { ...next, [old.id]: [...gone, ...(next[old.id] ?? []).filter((y) => !gone.some((x) => x.terminal === y.terminal || (x.session && x.session === y.session)))].slice(0, SHUT) };
  }
  return next;
}
/** The conversations of a closed workspace: the ones that were open, then those that ended before. */
export const talks = (e) => only([...e.tabs, ...(e.earlier ?? [])]).slice(0, TALKS);
const alike = (a, b) => a.name === b.name && a.folder === b.folder;
/** Newest first. The same name and folder again is one entry, with the conversations of both. */
export function add(history, e, now) {
  const old = history.filter((x) => x.id === e.id || alike(x, e));
  return [{ ...e, earlier: only([...(e.earlier ?? []), ...old.flatMap(talks)]).slice(0, TALKS), at: now }, ...history.filter((x) => !old.includes(x))].slice(0, KEEP);
}
/** The tabs to open: all that were open, or only one conversation. Terminals first, as a workspace starts with one. */
export function plan(e, session) {
  const tab = (x) => ({ folder: x.folder || e.folder, ...(x.name ? { name: x.name } : {}), ...(x.mod ? { mod: x.mod } : x.session && RESUME[x.agent] ? { argv: [x.agent, RESUME[x.agent], x.session] } : {}) });
  if (session) return talks(e).filter((x) => x.session === session).map(tab);
  const list = e.tabs.filter((x) => !x.mod || MODS.includes(x.mod)).map(tab);
  return [...list.filter((x) => !x.mod), ...list.filter((x) => x.mod)];
}
export const ago = (ms) => (ms < 60e3 ? "just now" : ms < 3600e3 ? `${Math.floor(ms / 60e3)}m ago` : ms < 864e5 ? `${Math.floor(ms / 3600e3)}h ago` : `${Math.floor(ms / 864e5)}d ago`);

// What a space's page shows, worked out from Herdr's lists. No drawing here, so it can be tested.
const RANK = { blocked: 4, working: 3, done: 2, idle: 1 };
export const LABEL = { blocked: "Needs you", working: "Running", done: "Done", idle: "Idle" };
const base = (path) => (path ?? "").replace(/\/+$/, "").split("/").pop();
const KINDS = { "workdeck-tests": "Tests", "cockpit-browser": "Browser", "workdeck-db-explorer": "DB Explorer", kube: "Kubernetes", "workdeck-setup-check": "Setup check", "file-editor": "Files", "git-diff": "Changes", "better-changes": "Changes", "file-explorer": "Files" };

/** The questions of a space's agents that still wait. */
export const waiting = (asks, gone, panes) => { const own = new Set(panes.map((p) => p.pane)); return (asks ?? []).filter((a) => own.has(a.pane) && !(gone ?? []).includes(a.id)); };

/** A tab as a card: its most urgent pane speaks for it. */
export function card(tab, panes, { asks = [], pages = {}, since = {}, labels = {} } = {}) {
  const own = panes.filter((p) => p.tab === tab.id), asked = new Set(asks.map((a) => a.pane));
  const state = (p) => (asked.has(p.pane) ? "blocked" : p.status ?? null);
  const lead = own.reduce((m, p) => (!m || (RANK[state(p)] ?? 0) > (RANK[state(m)] ?? 0) ? p : m), null);
  if (!lead) return { tab: tab.id, pane: null, kind: "Tab", title: tab.name || "Tab", line: "", status: "idle", more: 0, at: 0, program: null, mod: null };
  const status = state(lead) ?? "idle", page = pages[lead.pane], design = /^http:\/\/127\.0\.0\.1:\d+\/.*\/edit\?/.test(page?.url ?? ""), drawing = /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/draw\?/.test(page?.url ?? ""), diagram = /^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/diagram\?/.test(page?.url ?? "");
  const kind = design ? "FigCraft" : drawing ? "Drawing" : diagram ? "Diagram" : lead.mod ? KINDS[lead.mod] ?? lead.mod : lead.program?.shell ? "Terminal" : lead.program?.name ?? "Terminal";
  const title = lead.name || labels[lead.terminal] || (page ? (page.title || "New page").replace(/^[●▲✕] /, "").replace(/\.(figcraft|excalidraw|drawio)$/, "") : null) || (tab.named ? tab.name : null) || (lead.mod ? kind : (lead.title !== lead.terminal && lead.title?.replace(/^(OC|Kilo CLI) \| /, "")) || lead.program?.name || "Terminal");
  let line = lead.cwd ? `In ${base(lead.cwd) || "/"}` : "";
  if (status === "blocked") line = "Waiting for your answer";
  else if (status === "working") line = lead.cwd ? `Working in ${base(lead.cwd)}` : "Working";
  else if (design) line = "Design";
  else if (drawing) line = "Excalidraw";
  else if (diagram) line = "draw.io";
  else if (page?.url) { try { line = new URL(page.url).host; } catch { line = page.url; } }
  // Tests has its own icon: given as the program's, which the page draws tinted.
  const tests = lead.mod === "workdeck-tests";
  return { tab: tab.id, pane: lead.pane, kind, title, line, status, more: own.length - 1, at: since[lead.terminal]?.at ?? 0, program: tests ? { icon: "mods/workdeck-tests/icons/tests.svg", tint: true } : lead.program ?? null, mod: tests ? null : lead.mod ?? null };
}

/** What becomes of the page as the window moves on: {space, tab} stays, or null to leave it. `at` is what is in front. */
export function follow(page, at, now) {
  if (!page) return null;
  if (!at.spaces.includes(page.space)) return null;
  if (page.tab === undefined) return at.space === page.space && at.tab ? { ...page, tab: at.tab } : now - page.at > 3000 ? null : page;
  if (at.space !== page.space) return null;
  if (at.tab === page.tab) return page;
  return at.tabs.includes(page.tab) ? null : { ...page, tab: at.tab }; // its tab closed: the page stays
}
export function ago(ms) { const m = Math.floor(ms / 60000); return m < 1 ? "now" : m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`; }

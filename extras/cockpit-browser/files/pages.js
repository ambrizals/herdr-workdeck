// Added for this setup: one page of cockpit's browser per Browser tab of Herdr. The browser writes its pages to
// data/cockpit/browser/pages.json (patch-shell.py); this keeps the two in step and tells the top bar what to draw.
import { panes, spaces, run, shared, setShared, appHome, readTextFile, exec } from "herdr";
import { MOD } from "./mod.js";
import { leaveMenu } from "./tab.js";

const PAGES = "cockpit.web.pages"; // {pane: page id}
export const FRONT = "cockpit.web.front"; // the page in front, for the top bar
export const TITLES = "cockpit.web.titles"; // {pane: {title, url}}, for the tabs
const LAST = "cockpit.web.last"; // {pane: address}, for when the browser was started again and forgot its pages
const live = { text: "", state: null, run: null, at: 0, busy: false, had: new Set(), known: new Set(), missing: new Map(), asked: 0, want: null, making: 0, fresh: false, told: 0, seen: {} };

export const ctl = (request) => exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/${MOD}/ctl.mjs`, JSON.stringify(request)], { timeout: 10_000 }).catch(() => null);
export const pageOf = (pane) => (shared(PAGES) ?? {})[pane] ?? null;
/** The page the newest tab was opened for (a link's new page). */
export const openedFor = (page) => { if (page) live.want = page; };
/** The address the newest tab was opened with (FigCraft's page): its own new page, not a blank one. */
export const openedAt = (url) => { live.told = Date.now(); if (url && url !== live.last) { live.url = url; live.last = url; } };
const set = (key, value) => { if (JSON.stringify(shared(key) ?? null) !== JSON.stringify(value)) setShared(key, value); };

/** Another Browser tab can see a new one before that one has told its address (openedAt): until then, or for a moment,
 *  it gets no blank page, or its own page would come second and stay hidden. */
export const mayOpenBlank = ({ seen, told, now }) => told > seen - 1500 || now - seen > 900;

/** What to do about the pages, from what is there; it changes nothing itself. */
export function plan({ pages, mapped, panes, front, had, known, want, making, missing, now }) {
  const owner = new Map(Object.entries(pages).flatMap(([o, list]) => list.map((p) => [p.id, o])));
  const out = { map: { ...mapped }, closePages: [], closePanes: [], tabs: [], open: false, adopted: null };
  for (const [pane, id] of Object.entries(mapped)) {
    if (!panes.includes(pane)) { // its tab was closed
      if (now - (missing.get(pane) ?? now) < 1200) continue;
      delete out.map[pane];
      if (owner.has(id)) out.closePages.push({ owner: owner.get(id), tab: id });
    } else if (!owner.has(id) && had.has(id)) { delete out.map[pane]; out.closePanes.push(pane); } // closed in the page (cmd-W)
    else if (!owner.has(id) && front?.pane === pane && pages[front.owner]) delete out.map[pane]; // not a page any more
  }
  const taken = () => new Set(Object.values(out.map));
  if (front?.owner && !out.map[front.pane] && !out.closePanes.includes(front.pane)) {
    const free = (pages[front.owner] ?? []).filter((p) => !taken().has(p.id));
    const mine = free.find((p) => p.id === want) ?? (making ? free.find((p) => !known.has(p.id)) : free[0]);
    if (mine) { out.map[front.pane] = mine.id; out.adopted = mine.id; } else if (!making) out.open = true;
  }
  if (!making) for (const [id, o] of owner) if (!known.has(id) && !taken().has(id)) out.tabs.push({ owner: o, page: id });
  return out;
}

const spaceOf = (terminal) => { const tab = panes().find((p) => p.terminal === terminal)?.tab; return spaces().find((s) => s.tabs?.some((x) => x.id === tab))?.id; };
const newTab = (terminal, page, focus = true) => run("tab.new", { space: spaceOf(terminal), mod: MOD, name: "Browser", props: { terminal, ...(page ? { page } : {}) }, ...(focus ? {} : { focus: false }) });

/** One look, a few times a second; `open(url)` asks cockpit for a page, starting its browser when it is not running. */
export async function sync(front, model, open) {
  if (live.busy || Date.now() - live.at < 180) return;
  live.busy = true;
  try {
    const text = await readTextFile(`${appHome()}/data/cockpit/browser/pages.json`).catch(() => null);
    if (text && text !== live.text) { live.text = text; live.state = JSON.parse(text); }
    look(front ? { ...front, owner: front.terminal ? `app:${front.terminal}` : null } : null, model, open);
  } catch { /* the next look */ } finally { live.at = Date.now(); live.busy = false; }
}

function look(front, model, open) {
  const now = Date.now(), all = panes(), mods = all.filter((p) => p.mod === MOD).map((p) => p.pane);
  let mapped = shared(PAGES) ?? {};
  const state = live.state;
  const page = (id) => Object.values(state?.owners ?? {}).flat().find((p) => p.id === id) ?? null;
  if (live.making && now - live.making > 12_000) live.making = 0;
  const start = (url) => { live.making = now; live.url = null; live.fresh = !url; open(url).catch(() => { live.making = now - 9000; }); };
  if (!model?.running) { // not started yet, or it quit: the page in front starts it
    set(FRONT, null);
    if (!model?.enabled || !model.installed || !front?.owner || live.making) return;
    const url = page(mapped[front.pane])?.url ?? live.url ?? "";
    if (!url && mapped[front.pane]) { const { [front.pane]: _, ...rest } = mapped; set(PAGES, rest); }
    start(url);
    return;
  }
  if (!state || state.run !== live.run) {
    if (!state) return;
    Object.assign(live, { run: state.run, had: new Set(), asked: state.ask?.n ?? 0 });
    if (!live.making) live.known = new Set(Object.values(state.owners).flat().map((p) => p.id));
  }
  for (const pane of Object.keys(mapped)) if (mods.includes(pane)) live.missing.delete(pane); else if (!live.missing.has(pane)) live.missing.set(pane, now);
  // The browser was started again: a tab that comes to the front gets the page it had.
  const id = front && mapped[front.pane], last = shared(LAST) ?? {};
  if (id && !live.making && front.owner && !page(id) && !live.had.has(id) && last[front.pane]) {
    const { [front.pane]: _, ...rest } = mapped;
    mapped = rest;
    start(last[front.pane]);
  }
  if (live.url && !live.making && front?.owner && !mapped[front.pane]) start(live.url);
  const p = plan({ pages: state.owners, mapped, panes: mods, front, had: live.had, known: live.known, want: live.want, making: live.making, missing: live.missing, now });
  set(PAGES, p.map);
  if (p.adopted) {
    const fresh = live.making && live.fresh;
    Object.assign(live, { making: 0, want: null, fresh: false });
    if (fresh) run("workdeck-topbar.address");
  }
  for (const x of p.closePages) ctl({ op: "tab.close", ...x });
  for (const pane of p.closePanes) run("pane.close", { pane });
  for (const x of p.tabs) newTab(x.owner.replace(/^app:/, ""), x.page, front?.owner === x.owner);
  for (const list of Object.values(state.owners)) for (const q of list) { live.known.add(q.id); if (Object.values(p.map).includes(q.id)) live.had.add(q.id); }
  if (front && live.seen.pane !== front.pane) live.seen = { pane: front.pane, at: now };
  if (p.open && mayOpenBlank({ seen: live.seen.at ?? now, told: live.told, now })) start("");
  if (state.ask && state.ask.n > live.asked) {
    live.asked = state.ask.n;
    if (state.ask.what === "newTab" && front?.terminal) newTab(front.terminal);
    if (state.ask.what === "press") leaveMenu(true);
    if (state.ask.what === "address") run("workdeck-topbar.address");
  }
  const shown = front && page(p.map[front.pane]);
  set(FRONT, shown ? { pane: front.pane, owner: front.owner, ...shown } : null);
  const urls = Object.fromEntries(Object.entries(p.map).map(([pane, x]) => [pane, page(x)?.url]).filter(([, url]) => /^https?:/.test(url ?? "")));
  set(LAST, { ...Object.fromEntries(Object.entries(last).filter(([pane]) => mods.includes(pane))), ...urls });
  set(TITLES, Object.fromEntries(Object.entries(p.map).map(([pane, id]) => [pane, page(id)]).filter(([, q]) => q).map(([pane, q]) => [pane, { title: q.title, url: q.url }])));
}

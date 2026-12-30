// Watches Claude Code, OpenCode and Kilo Code for questions (workdeck-asks/asks.mjs), as the top bar is always on
// screen. Kept in shared state: workdeck-asks.list [{ terminal, pane, kind, text, options, id, at }], which the Inbox
// (workdeck-asks), workdeck-spaces and workdeck-agents show; workdeck-asks.gone, the ids hidden there. A new one opens the Inbox in the
// right panel, and the panel goes back to what it was when nobody waits any more.
import { panes, spaces, agents, terminals, shared, setShared, exec, appHome, layout, run } from "herdr";
import * as herdrAll from "herdr";
import { ask } from "./helper.js";

export const INBOX = "asks";
const EVERY = 15000, NAMES = /claude|opencode|kilo/i;
function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const found = find(child, id); if (found) return found; }
  return null;
}
// The windows with one of the three; a subagent's view (workdeck-agents/view.js) is no agent of its own.
function windows() {
  const views = new Set(terminals().filter((x) => x.labels?.["my-subagent"]).map((x) => x.address));
  return panes().filter((p) => p.terminal && !p.terminal.includes("/") && !views.has(p.terminal) && NAMES.test(`${p.program?.key ?? ""} ${p.program?.name ?? ""}`));
}
export const waiting = () => { const gone = new Set(shared("workdeck-asks.gone") ?? []); return (shared("workdeck-asks.list") ?? []).filter((a) => !gone.has(a.id)); };

export class AsksWatch {
  sig = ""; left = 0; at = 0; busy = false; opened = false;
  constructor() {
    try { this.seen = JSON.parse(localStorage.getItem("asks.seen") ?? "[]"); } catch { this.seen = []; }
    if (!Array.isArray(this.seen)) this.seen = [];
  }
  // Reads after a change, twice as the agents save a moment later, and now and then.
  // back(): shows the panel this workspace had.
  look(cx, back) {
    this.after(back);
    this.alert();
    if (this.busy) return;
    const list = windows(), by = new Map(agents().map((a) => [a.address, a]));
    const sig = list.map((p) => `${p.terminal}:${by.get(p.terminal)?.status ?? ""}${by.get(p.terminal)?.seq ?? ""}:${p.title ?? ""}`).join("|");
    if (sig !== this.sig) { this.sig = sig; this.left = 2; }
    if (!this.left && Date.now() - this.at < EVERY) return;
    this.left = Math.max(0, this.left - 1);
    this.at = Date.now();
    if (!list.length) return this.keep([], back);
    this.busy = true;
    cx.spawn(async (cx) => {
      try {
        const names = [...new Set(list.map((p) => p.terminal))];
        const found = await ask(cx, "asks", { names }, async () => {
          const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-asks/asks.mjs`, ...names], { timeout: 15000 });
          return r.code === 0 ? JSON.parse(r.stdout) : null;
        });
        if (!found) return;
        // Not saved yet what it asks: again soon.
        if (Object.values(found).some((a) => a.id === "blocked")) this.left = Math.max(this.left, 1);
        this.keep(list.filter((p) => found[p.terminal]).map((p) => { const { sees: _sees, ...a } = found[p.terminal]; return { ...a, terminal: p.terminal, pane: p.pane, id: `${p.terminal}:${a.kind !== "reply" && by.get(p.terminal)?.status === "blocked" ? `b${by.get(p.terminal).seq}` : a.id}` }; }), back);
      } catch { /* the last reading stays */ } finally { this.busy = false; }
    });
  }
  keep(list, back) {
    if (JSON.stringify(list) !== JSON.stringify(shared("workdeck-asks.list") ?? [])) setShared("workdeck-asks.list", list);
    this.alert();
    this.after(back);
  }
  alert() {
    if (shared("space.windows")?.only) return; // a space's own window: the main one tells
    // The window the person is looking at needs no alert. A reply counts as read then; a question left open there
    // alerts once they go elsewhere.
    const tab = spaces().find((s) => s.active)?.tabs?.find((x) => x.active)?.id, looking = herdrAll.window?.()?.active !== false;
    const here = (a) => looking && panes().find((p) => p.pane === a.pane)?.tab === tab;
    const fresh = waiting().filter((a) => !this.seen.includes(a.id) && (a.kind === "reply" || !here(a)));
    if (fresh.length) {
      this.seen = [...this.seen, ...fresh.map((a) => a.id)].slice(-300);
      localStorage.setItem("asks.seen", JSON.stringify(this.seen));
      if (fresh.some((a) => !here(a))) this.show();
    }
  }
  show() {
    const root = layout(), panel = find(root, "panel"), body = find(root, "panel-body");
    if (!panel || !body?.children?.some((c) => c.id === INBOX)) return;
    if (!panel.hidden && body.active === INBOX) return;
    this.opened = true;
    this.openedAt = Date.now();
    run("layout.select", { stack: "panel-body", child: INBOX });
    run("layout.show", { id: "panel" });
  }
  after(back) {
    if (!this.opened || Date.now() - this.openedAt < 1500) return;
    const root = layout(), on = !find(root, "panel")?.hidden && find(root, "panel-body")?.active === INBOX;
    if (!on) this.opened = false; // the person chose something else meanwhile
    else if (!waiting().length) { this.opened = false; back(); }
  }
}

// A copy of workdeck-agents/view.js (a mod can't import from another): change both.
// Shows a subagent as a terminal: its own agent program, opened on the subagent's session, in the
// window of the agent it belongs to. One at a time (Kilo Code takes over 1 GB); it ends on the way back.
import { exec, run, terminals, shared, setShared, openOverlay, appHome } from "herdr";

const KEY = "workdeck-subagents.view"; // { pane, terminal, id, title, parent }: workdeck-pane-controls shows Back for it
export const LABEL = "my-subagent";
const live = (address) => terminals().some((t) => t.address === address && t.state === "live");
export const viewed = () => { const v = shared(KEY); return v && live(v.terminal) ? v : null; };
const end = (address) => exec("hc", ["kill", address], { timeout: 5000 }).catch(() => {});
export const history = (open) => openOverlay({ mod: "workdeck-subagents", kind: "dialog", width: 0.8, height: 0.85, props: open });

let turn = 0;
export async function view(cx, row, pane, parent) {
  const { agent, pick } = row.open;
  const old = shared(KEY);
  if (old?.id === pick && live(old.terminal)) { run("pane.focus", { pane }); return; }
  // Claude Code can't open a subagent as a session of its own: its history is shown.
  if (!pick || !pane || agent === "claude") { history(row.open); return; }
  const mine = ++turn;
  // A second Kilo Code never updates a session that is still being written: watch.mjs follows it instead.
  const program = agent === "kilo" && row.t.status === "working" ? ["/bin/sh", `${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-agents/watch.mjs`, pick] : [agent, "--session", pick];
  run("pane.focus", { pane });
  const r = await exec("hc", ["run", "--bg", "--rm", "--no-notify", "--json", "--parent", parent, "--label", `${LABEL}=${pick}`,
    ...(row.dir ? ["--cwd", row.dir] : []), ...program], { timeout: 10000 }).catch(() => null);
  let terminal = null;
  try { terminal = JSON.parse(r.stdout).address ?? null; } catch { /* below */ }
  if (!terminal) { if (mine === turn) history(row.open); return; }
  for (let i = 0; i < 40 && !live(terminal); i++) await cx.sleep(50);
  if (mine !== turn) { end(terminal); return; } // another one was clicked meanwhile
  const before = shared(KEY);
  run("terminal.show", { terminal, pane });
  setShared(KEY, { pane, terminal, id: pick, title: row.title, parent });
  if (before) { if (before.pane !== pane) run("terminal.show", { pane: before.pane }); end(before.terminal); }
}
export function leave(pane) {
  const v = shared(KEY);
  if (!v || v.pane !== pane) return;
  turn++;
  run("terminal.show", { pane });
  setShared(KEY, null);
  end(v.terminal);
}
// Views left over from before Herdr was closed.
export function tidy() {
  if (turn) return; // one was opened already: it may not be shown yet
  const v = viewed();
  for (const t of terminals()) if (t.state === "live" && t.labels?.[LABEL] && t.address !== v?.terminal) end(t.address);
  if (!v && shared(KEY)) setShared(KEY, null);
}

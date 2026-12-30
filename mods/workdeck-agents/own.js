// The subagents OpenCode, Kilo Code and Claude Code run inside themselves: they have no terminal, so Herdr
// doesn't list them. workdeck-pane-controls/context.mjs reads them from the agents' local databases.
import { agents, exec, appHome } from "herdr";
import * as herdrAll from "herdr";
import { rowsOf } from "./own-rows.js";

const EVERY = 6000;
const state = { at: 0, busy: false, asked: "", by: {}, drawn: "" };
const hasOwn = (a) => !a.address.includes("/") && /opencode|kilo|claude/i.test(`${a.app ?? ""} ${a.program?.key ?? ""} ${a.program?.name ?? ""}`);

// The top bar's helper (workdeck-topbar/helper.js) when that is there: it saves starting a program for each look.
const ask = (...x) => (globalThis[Symbol.for("workdeck-topbar.ask")] ?? ((_cx, _job, _question, slow) => slow()))(...x);
export async function askOwn(cx, changed) {
  if (state.busy || herdrAll.window?.()?.active === false) return;
  const names = agents().filter(hasOwn).map((a) => a.address).sort(), asked = names.join();
  if (!names.length || (asked === state.asked && Date.now() - state.at < EVERY)) return;
  state.busy = true;
  state.asked = asked;
  try {
    const got = await ask(cx, "context", { names, file: "agents" }, async () => {
      const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-pane-controls/context.mjs`, "--state", `${appHome()}/data/workdeck-agents/context.json`, ...names], { timeout: 20000 });
      return r.code === 0 ? JSON.parse(r.stdout) : null;
    });
    if (got) state.by = got;
  } catch { /* the last reading stays */ } finally { state.at = Date.now(); state.busy = false; }
  // How long one has run changes every time: only what is shown counts.
  const now = JSON.stringify(names.map((n) => rowsOf(state.by[n])));
  if (now !== state.drawn) { state.drawn = now; changed(); }
}
export const ownRows = (address) => rowsOf(state.by[address]);

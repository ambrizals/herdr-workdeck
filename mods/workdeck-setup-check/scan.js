// Runs the checks (check.sh) and keeps what they found for every copy of this mod: the page, the banner, the results.
import { appHome, exec, home, panes, setShared, shared, spaces, updates, window } from "herdr";
import * as C from "./checks.js";

export const KEY = "setup-check"; // {auto, count, tip, shown, seen, wanted: {id: true|false}, help}: for the sidebar and the panels too
export const DONE = "setup-check.done"; // {id, at}: a part became ready, for the panel that waits for it
export const HERE = () => `${appHome()}/mods/workdeck-setup-check`;
const LIMIT = 25000;

const now = globalThis[Symbol.for("workdeck-setup-check.scan")] ??= { facts: {}, computer: null, at: 0, whole: new Set() };

export const memory = () => shared(KEY) ?? {};
export const remember = (more) => setShared(KEY, { ...memory(), ...more });
/** Someone opened a feature without its program, or asked for it: from now on it counts as missing, not as unused. */
export const want = (id) => { const m = memory(); if (C.part(id) && !m.wanted?.[id]) remember({ wanted: { ...m.wanted, [id]: true } }); };
/** The person says they don't use it: no problem any more, until they ask for it again. */
export const skip = (id) => { remember({ wanted: { ...memory().wanted, [id]: false } }); publish(); };

const env = () => {
  const a = now.facts.agents, m = memory(), open = new Set(panes().map((p) => p.mod));
  return { mac: now.computer ? Boolean(now.computer.mac) : window()?.platform === "macos", brew: now.computer?.brew, links: now.computer?.links, home: home(), mods: `${appHome()}/mods`, version: updates().app.version,
    anyAgent: Boolean(a?.failed || ["claude", "kilo", "opencode"].some((x) => a?.[`${x}.path`])), wanted: { ...m.wanted, ...(open.has("kube") && m.wanted?.kubectl !== false ? { kubectl: true } : {}) } };
};
export const where = env;
export const row = (id) => ({ id, ...C.withChoice(C.stateOf(id, now.facts[asked(id)], env()), C.unneeded(id, modulesOff()) ? false : memory().wanted?.[id]) });
export const modulesOff = () => shared("modules.off") ?? [];
export const flip = (id) => { setShared("modules.off", C.switched(modulesOff(), id)); publish(); };
export const rows = () => C.PARTS.map((p) => row(p.id));
export const checkedAt = () => now.at;
/** The check in check.sh that a part belongs to. */
export const asked = (id) => C.part(id).ask ?? id;

const ask = async (what, mode) => {
  // The folders of this computer's spaces, to see whether one is a GitHub project, or has API test cases.
  const folders = what === "gh" || what === "k6" ? [...new Set(spaces().filter((s) => !s.machine && s.folder).map((s) => s.folder))].slice(0, 30) : [];
  try { const r = await exec("/bin/sh", [`${HERE()}/check.sh`, what, mode, ...folders], { timeout: LIMIT }); return r.code === 0 ? C.parseFacts(r.stdout) : { failed: "1" }; } catch { return { failed: "1" }; }
};
// The sidebar's number, and what the panels without their program show, once per look.
function publish() {
  const list = rows(), bad = C.troubles(list), n = bad.length, m = memory(), help = {};
  for (const id of ["kubectl", "gh"]) { const r = row(id); help[id] = { state: r.state, label: r.label, command: r.state === "ready" ? null : r.fix?.command ?? null }; }
  const next = { count: n, tip: n ? bad.map((x) => x.name).join(", ") : null, help, seen: (m.seen ?? []).filter((x) => C.stillSeen(bad).includes(x)) };
  if (Object.keys(next).some((k) => JSON.stringify(m[k]) !== JSON.stringify(next[k]))) remember(next);
}
/** All parts at once, or only some. going: the checks this copy waits for, tell: after each answer, to draw it. Copies
 *  don't wait for each other: closing one ends its calls, and the others would wait for ever. */
export async function scan({ ids = null, mode = "full", going = new Set(), tell = () => {} } = {}) {
  const before = new Map((ids ?? []).map((id) => [id, row(id).state]));
  const what = ids ? [...new Set(ids.map(asked).filter((x) => C.ASKS.includes(x)))] : C.ASKS;
  await Promise.all([...(now.computer && ids ? [] : ["computer"]), ...what].map(async (x) => {
    going.add(x);
    const got = await ask(x, mode);
    going.delete(x);
    if (x === "computer") now.computer = got;
    // A quick look has no versions: it never replaces a whole one.
    else if (mode === "full" || !now.whole.has(x)) now.facts[x] = got;
    if (mode === "full") now.whole.add(x);
    tell();
  }));
  if (!ids) now.at = Date.now();
  publish();
  for (const [id, was] of before) if (was !== "ready" && row(id).state === "ready") setShared(DONE, { id, at: Date.now() });
}

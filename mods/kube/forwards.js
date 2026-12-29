// Added for this setup: port forwards that are remembered. Each runs as kubectl in a background terminal of Herdr
// (labelled kube.forward), so it goes on when this tab closes and every copy of the panel sees it.
import { exec, hc, notify, terminals } from "herdr";
import * as K from "./kube.js";
import * as P from "./ports.js";

const KEY = "kube.forwards", LABEL = "kube.forward", PORT = "kube.port";
const live = { starting: new Set(), stopping: new Set(), seen: new Map(), errors: new Map(), fresh: new Map(), busy: false }; // shared by the copies
const wait = (ms) => exec("/bin/sleep", [String(ms / 1000)]); // mods have no setTimeout; a view's timer would end with its tab

export function saved() { try { const l = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(l) ? l : []; } catch { return []; } }
const keep = (list) => { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* not remembered */ } };
/** The ones that run: Herdr's list, which is a moment late, so what was just started or stopped here counts first. */
function running() {
  const gone = new Set([...live.fresh.values()].filter((x) => !x.at).map((x) => x.address));
  const on = new Map(terminals().filter((t) => t.labels?.[LABEL] && t.state === "live" && !gone.has(t.address)).map((t) => [t.labels[LABEL], t]));
  for (const [id, x] of live.fresh) {
    if (Date.now() - x.since > 5000) live.fresh.delete(id);
    else if (x.at) on.set(id, { address: x.address, labels: { [LABEL]: id, [PORT]: String(x.at) } });
  }
  return on;
}
/** Every remembered forward with how it is now. */
export function all() {
  const on = running();
  return saved().map((f) => {
    const t = on.get(f.id), at = Number(t?.labels?.[PORT]) || null;
    return { ...f, at, state: live.stopping.has(f.id) ? "stopping" : at ? "running" : t || live.starting.has(f.id) ? "starting" : "stopped", error: live.errors.get(f.id) ?? null };
  });
}
/** Remembers one; the same target and port is one entry, whatever its local port. */
export function save(f) {
  const list = saved(), old = list.find((x) => P.same(x, f)), next = { ...f, id: old?.id ?? `f${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}` };
  keep(old ? list.map((x) => (x === old ? next : x)) : [next, ...list]);
  return next;
}
const read = async (address) => { const r = await hc(["read", address, "--lines", "40"]); return r.stdout; };
const drop = async (address) => { for (let i = 0; i < 10; i++) { if ((await hc(["rm", address])).code === 0) return; await wait(200); } };

export async function start(f) {
  if (live.starting.has(f.id) || running().has(f.id)) return;
  live.starting.add(f.id);
  live.errors.delete(f.id);
  let address = null;
  try {
    if (K.isDemo(f.ctx)) throw new Error("Made-up clusters can't be forwarded.");
    const there = async (x) => (await K.kubectl(["-n", f.ns, "get", P.ref(x), "-o", "name", "--ignore-not-found"], { context: f.ctx })).trim();
    let target = f;
    if (!(await there(f))) {
      target = f.via && (await there(f.via)) ? f.via : null;
      if (!target) throw new Error(`${P.ref(f)} is no longer in ${f.ns}.`);
    }
    const r = await hc(["run", "--bg", "--json", "--no-parent", "--no-notify", "--label", `${LABEL}=${f.id}`, "--", ...K.kubeCmd(), ...P.args(f, P.ref(target))]);
    if (r.code !== 0) throw new Error(r.stderr || "Herdr couldn't start kubectl.");
    address = JSON.parse(r.stdout).address;
    for (let i = 0; ; i++) {
      await wait(250);
      const text = await read(address), at = P.listening(text);
      if (at) { await hc(["label", address, `${PORT}=${at}`]); live.seen.set(f.id, address); live.fresh.set(f.id, { address, at, since: Date.now() }); return at; }
      const now = await hc(["get", address, "--json"]);
      if (now.code !== 0 || JSON.parse(now.stdout).state !== "live") throw new Error(P.why(text, f));
      if (i > 100) throw new Error("The cluster didn't answer in time.");
    }
  } catch (e) {
    if (address) { await hc(["kill", address]).catch(() => {}); await drop(address).catch(() => {}); }
    live.errors.set(f.id, String(e?.message ?? e).split("\n").filter(Boolean).slice(-1)[0] ?? "It didn't start.");
    return null;
  } finally { live.starting.delete(f.id); }
}
export async function stop(id) {
  const t = running().get(id);
  live.errors.delete(id);
  live.seen.delete(id);
  if (!t) return;
  live.stopping.add(id);
  try { await hc(["kill", t.address]); live.fresh.set(id, { address: t.address, at: null, since: Date.now() }); await drop(t.address); } finally { live.stopping.delete(id); }
}
export async function remove(id) { await stop(id); keep(saved().filter((f) => f.id !== id)); live.errors.delete(id); }

/** Says when one ended by itself (its pod was replaced, the network went). True when something changed. */
export async function look() {
  if (live.busy) return false;
  live.busy = true;
  try {
    const on = running();
    let changed = false;
    for (const [id, t] of on) if (t.labels[PORT]) live.seen.set(id, t.address);
      else if (!live.starting.has(id)) { const at = P.listening(await read(t.address)); if (at) await hc(["label", t.address, `${PORT}=${at}`]); }
    for (const [id, address] of [...live.seen]) {
      if (on.has(id) || live.stopping.has(id)) continue;
      const now = await hc(["get", address, "--json"]).catch(() => null);
      if (now?.code === 0 && JSON.parse(now.stdout).state === "live") continue; // the list is late
      if (live.stopping.has(id) || live.seen.get(id) !== address) continue;
      live.seen.delete(id);
      const f = saved().find((x) => x.id === id);
      const text = P.why(await read(address).catch(() => ""), f ?? {});
      await hc(["rm", address]).catch(() => {});
      live.errors.set(id, `Ended: ${text}`);
      if (f) notify({ title: `Port forward to ${f.name}:${f.port} ended`, body: "Start it again from Port forwards in Kubernetes.", level: "warning" });
      changed = true;
    }
    return changed;
  } finally { live.busy = false; }
}

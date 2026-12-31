// Processes that Startup started: which one a number really is, and stopping one. A process is only ever signalled
// after its number AND its start time were checked, and always as its whole group. Never by name or by port.
import { spawnSync } from "node:child_process";

const ps = (args) => spawnSync("/bin/ps", args, { encoding: "utf8", env: { LC_ALL: "C", PATH: "/bin:/usr/bin" } }).stdout ?? "";

/** When the process started, as `ps` says it (the same text for the same process), or null when it is gone. */
export function startOf(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return null;
  const out = ps(["-o", "lstart=", "-p", String(pid)]).trim();
  return out === "" ? null : out;
}

/** Whether `pid` is still the process that started at `pstart`. */
export const alive = (pid, pstart) => Boolean(pstart) && startOf(pid) === pstart;

/** Whether a process with this number is there at all (for a parent that is only watched, never signalled). */
export function there(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

/** The processes of a group now: [{ pid, pstart }]. */
export function groupMembers(pgid) {
  const out = [];
  for (const line of ps(["-axo", "pid=,pgid=,lstart="]).split("\n")) {
    const m = /^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/.exec(line);
    if (m && Number(m[2]) === pgid) out.push({ pid: Number(m[1]), pstart: m[3] });
  }
  return out;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Stops what `rec` ({ pid, pstart, members }) names: the whole group when its first process is still the one that was
 * started, else the processes that were seen left in the group when it ended. SIGTERM, then SIGKILL after `grace` ms.
 * Returns true when something was signalled.
 */
export async function stopProcess(rec, { grace = 5000 } = {}) {
  const signal = (sig) => {
    if (alive(rec.pid, rec.pstart)) {
      try { process.kill(-rec.pid, sig); return true; } catch { /* gone meanwhile */ }
      return false;
    }
    let any = false;
    for (const m of rec.members ?? []) if (alive(m.pid, m.pstart)) { try { process.kill(m.pid, sig); any = true; } catch { /* gone */ } }
    return any;
  };
  /** What is left of it: the group while its number still belongs to it, else the remembered processes. */
  const left = () => {
    const group = groupMembers(rec.pid);
    // The number was given to a new process: the old group is gone.
    if (group.some((m) => m.pid === rec.pid && m.pstart !== rec.pstart)) return false;
    return group.length > 0 && wasLeader ? true : (rec.members ?? []).some((m) => alive(m.pid, m.pstart));
  };
  const wasLeader = alive(rec.pid, rec.pstart);
  if (!signal("SIGTERM")) return false;
  for (const end = Date.now() + grace; Date.now() < end;) {
    await sleep(100);
    if (!left()) return true;
  }
  if (wasLeader && !alive(rec.pid, rec.pstart)) {
    // The first process went and others of its group stayed: they are the group's own, seen without a gap.
    for (const m of groupMembers(rec.pid)) { try { process.kill(m.pid, "SIGKILL"); } catch { /* gone */ } }
  } else signal("SIGKILL");
  for (let i = 0; i < 20 && left(); i++) await sleep(100);
  return true;
}

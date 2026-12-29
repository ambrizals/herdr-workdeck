// Tells Herdr what Kilo is doing. Herdr lists an agent, and its subagents, once the program in the
// terminal reports a status (OSC 7501); OpenCode does that itself, Kilo doesn't.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const busy = new Set(), waiting = new Map();
let last = "", timer = null, started = false;

// Only Kilo's own window: "kilo run", "kilo serve" and the like may run inside another agent's terminal.
const OTHER = new Set(["run", "serve", "web", "acp", "mcp", "agent", "auth", "models", "session", "stats", "export", "import", "github", "pr", "db", "debug", "upgrade", "uninstall", "completion", "attach", "daemon", "remote"]);
const inWindow = () => !process.argv.slice(1).some((a) => OTHER.has(a));

function current() {
  if (waiting.size) return { state: "blocked", kind: [...waiting.values()].at(-1).kind };
  return { state: busy.size ? "working" : "idle" };
}

function tell() {
  const { state, kind } = current();
  const text = `\x1b]7501;state=${state}:app=kilo${kind ? `:kind=${kind}` : ""}\x1b\\`;
  if (text === last) return;
  try {
    const fd = fs.openSync(process.env.HERDR_STATUS_TTY || "/dev/tty", fs.constants.O_WRONLY | fs.constants.O_NOCTTY | fs.constants.O_APPEND);
    try { fs.writeSync(fd, text); last = text; } finally { fs.closeSync(fd); }
  } catch { /* no terminal: nobody to tell */ }
}

// Which session this window is on, for Herdr's sidebar: the window's title names it only once Kilo has titled it.
const NOTES = process.env.HERDR_KILO_NOTES || path.join(os.homedir(), ".cache", "herdr-kilo");
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
function tidy() {
  try {
    for (const f of fs.readdirSync(NOTES)) {
      const pid = Number(/^(\d+)\.json$/.exec(f)?.[1]);
      if (pid && (pid === process.pid || !alive(pid))) fs.rmSync(path.join(NOTES, f), { force: true });
    }
  } catch { /* no notes yet */ }
}
function note(session) {
  try { fs.mkdirSync(NOTES, { recursive: true }); fs.writeFileSync(path.join(NOTES, `${process.pid}.json`), JSON.stringify({ session })); } catch { /* the title is used */ }
}

// Kilo is briefly idle between a subagent and the next step: wait a moment before saying so.
function soon() {
  clearTimeout(timer);
  if (current().state === "idle") { timer = setTimeout(tell, 400); timer.unref?.(); } else tell();
}

function see(event) {
  const p = event?.properties ?? {}, id = p.sessionID ?? p.info?.id;
  switch (event?.type) {
    case "session.status":
      if (p.status?.type === "idle") busy.delete(id); else { if (!busy.size && id) note(id); busy.add(id); }
      break;
    case "session.idle": busy.delete(id); break;
    case "session.deleted":
      busy.delete(id);
      for (const [k, w] of waiting) if (w.session === id) waiting.delete(k);
      break;
    case "permission.asked": waiting.set(p.id, { kind: "permission", session: id }); break;
    case "question.asked": waiting.set(p.id, { kind: "question", session: id }); break;
    case "permission.replied": case "question.replied": case "question.rejected": waiting.delete(p.requestID); break;
    default: return;
  }
  soon();
}

export default async () => {
  if (!inWindow()) return {};
  if (!started) { started = true; tidy(); }
  tell();
  return { event: async ({ event }) => see(event) };
};

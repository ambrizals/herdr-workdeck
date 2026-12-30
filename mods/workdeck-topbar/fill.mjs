// Fills OpenCode's and Kilo's windows up to the border. With their own sidebar open they show two
// colors, and Herdr then paints what is left over at the top and bottom in the terminal's default
// background: so that default is set to the agent's (OSC 11), and set back (OSC 111) once it has gone.
//   node fill.mjs <state file> <terminal>…   the terminals whose agent is not working now
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { execFile } from "node:child_process"; import { pathToFileURL } from "node:url";
// Main backgrounds of the dark themes, as seen on screen. Others are left alone.
const COLORS = { opencode: { "opencode-classic": "0a0a0a", opencode: "0a0a0a" }, kilo: { github: "0d1117" } };
const run = (cmd, args) => new Promise((done) => execFile(cmd, args, { timeout: 5000 }, (_e, out) => done(out ?? "")));
const json = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return {}; } };
export function colorOf(agent, home = os.homedir()) {
  if (agent === "kilo") { const k = json(path.join(home, ".local/state/kilo/kv.json")); return k.theme_mode === "light" ? null : COLORS.kilo[k.theme] ?? null; }
  const t = json(path.join(home, ".config/opencode/cli.json")).theme ?? {};
  return t.mode === "light" ? null : COLORS.opencode[t.name] ?? null;
}
// The agent in front on a tty, from `ps -o pid=,stat=,comm=,args= -t`: { agent, pid } or null.
export function front(text) {
  for (const line of text.split("\n")) {
    const m = line.trim().match(/^(\d+)\s+(\S+)\s+(.*)$/);
    if (!m || !m[2].includes("+")) continue;
    const words = m[3].split(/\s+/).slice(0, 2).map((x) => path.basename(x));
    const agent = words.includes("kilo") ? "kilo" : words.some((x) => /^opencode2?$/.test(x)) ? "opencode" : null;
    if (agent) return { agent, pid: Number(m[1]) };
  }
  return null;
}
// What to send: a color, "reset", or null for nothing.
export const change = (had, now, color) => (now && color ? (had?.pid === now.pid && had.color === color ? null : color) : had ? "reset" : null);

export async function fill(file, terminals) {
  const state = json(file), before = JSON.stringify(state);
  await Promise.all(terminals.filter((t) => /^[\w./-]+$/.test(t)).map(async (t) => {
    let info; try { info = JSON.parse(await run("hc", ["get", t, "--json"])); } catch { delete state[t]; return; } // closed
    info = info.terminal ?? info;
    if (!info.pid) { delete state[t]; return; }
    const tty = (await run("ps", ["-o", "tty=", "-p", String(info.pid)])).trim();
    if (!/^ttys\d+$/.test(tty)) return;
    const now = front(await run("ps", ["-o", "pid=,stat=,args=", "-t", tty])), color = now && colorOf(now.agent), todo = change(state[t], now, color);
    if (!todo) return;
    try {
      const fd = fs.openSync(`/dev/${tty}`, fs.constants.O_WRONLY | fs.constants.O_NOCTTY | fs.constants.O_NONBLOCK);
      try { fs.writeSync(fd, todo === "reset" ? "\x1b]111\x07" : `\x1b]11;#${todo}\x07`); } finally { fs.closeSync(fd); }
      if (todo === "reset") delete state[t]; else state[t] = { pid: now.pid, color };
    } catch { /* next time */ }
  }));
  if (JSON.stringify(state) !== before) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify(state)); fs.renameSync(`${file}.tmp`, file); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await fill(process.argv[2], process.argv.slice(3));

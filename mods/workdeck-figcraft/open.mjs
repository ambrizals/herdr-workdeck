// The launcher Herdr calls.
//   node open.mjs url <folder> [design]    prints a page's address, starting the server when it isn't running
//   node open.mjs up                       starts it when needed; prints "started" or "running"
//   node open.mjs do <page address> <what> presses a button of that page: save, home, reload
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { DATA, HERE, STATE, rootOf } from "./paths.mjs";

const state = () => { try { return JSON.parse(fs.readFileSync(STATE, "utf8")); } catch { return null; } };
const up = async (s) => Boolean(s) && fetch(`http://127.0.0.1:${s.port}/${s.token}/api/health`, { signal: AbortSignal.timeout(1500) }).then((r) => r.ok, () => false);

async function ensure() {
  if (await up(state())) return "running";
  fs.mkdirSync(DATA, { recursive: true, mode: 0o700 });
  const log = fs.openSync(path.join(DATA, "server.log"), "w");
  spawn(process.execPath, [path.join(HERE, "server.mjs")], { detached: true, stdio: ["ignore", log, log], cwd: DATA }).unref();
  for (let i = 0; i < 50; i++) { await new Promise((r) => setTimeout(r, 100)); if (await up(state())) return "started"; }
  throw new Error("FigCraft's server didn't start");
}

const [what, a, b] = process.argv.slice(2);
if (what === "up") console.log(await ensure());
else if (what === "url") {
  await ensure();
  // A design outside that folder: its own folder instead.
  const s = state(), top = rootOf(a), root = b && path.isAbsolute(b) && path.relative(top, b).startsWith("..") ? path.dirname(b) : top;
  fs.mkdirSync(root, { recursive: true });
  const q = new URLSearchParams({ tab: crypto.randomBytes(5).toString("hex"), root, ...(b ? { file: path.isAbsolute(b) ? path.relative(root, b) : b } : {}) });
  console.log(`http://127.0.0.1:${s.port}/${s.token}/edit?${q}`);
} else if (what === "do") {
  const s = state(), page = new URL(a);
  if (!s || page.host !== `127.0.0.1:${s.port}`) process.exit(1);
  const r = await fetch(`http://127.0.0.1:${s.port}/${s.token}/api/do?${new URLSearchParams({ tab: page.searchParams.get("tab") ?? "", what: b })}`, { method: "POST" });
  process.exit(r.ok ? 0 : 1);
} else { console.error("url <folder> [design] | up | do <page> <what>"); process.exit(2); }

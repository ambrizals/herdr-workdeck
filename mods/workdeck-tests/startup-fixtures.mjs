// For the startup tests: a made-up project with tiny node servers as its services, free ports, and the Tests command
// run as a program. Everything goes into one scratch folder; nothing here touches a real project or the Keychain.
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadProject } from "./config.mjs";
import { allowSteps, envDirOf, recorded } from "./startup.mjs";
import { alive } from "./startup-proc.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SCRATCH = fs.mkdtempSync(path.join(os.tmpdir(), "tests-boot-"));
process.on("exit", () => fs.rmSync(SCRATCH, { recursive: true, force: true }));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const freePort = () => new Promise((resolve) => {
  const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

/** node serve.mjs <port> [wait ms] [status]: listens after the wait, says so, and answers every request with the status. */
const SERVE = `import http from "node:http";
const [port, wait = "0", status = "200"] = process.argv.slice(2);
if (process.env.SHOP_KEY) console.log("key " + process.env.SHOP_KEY + " and " + Buffer.from(process.env.SHOP_KEY).toString("base64"));
setTimeout(() => http.createServer((q, s) => { s.writeHead(Number(status)); s.end("ok"); }).listen(Number(port), "127.0.0.1", () => console.log("Listening on " + port)), Number(wait));
`;

/** A project: `start` is the YAML of the steps (indented by 6), `more` other lines of the environment. */
export function project(start, { local = null, more = "", api = "http://127.0.0.1:9", cases = false } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(SCRATCH, "shop-")));
  const write = (rel, text) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
  write("tests/config.yaml", `environments:\n  local:\n    api: ${api}\n    ui: ${api}\n${more}${start === null ? "" : `    start:\n${start}`}`);
  if (local) write("tests/config.local.yaml", local);
  write("tests/cases/.keep", "");
  write("backend/serve.mjs", SERVE);
  write("backend/fail.mjs", 'console.error("Error: Cannot find module"); console.error("  \'express\'"); process.exit(1);\n');
  if (cases) {
    write("tests/lib/case.js", fs.readFileSync(path.join(HERE, "lib", "case.js"), "utf8"));
    write("tests/api/shop.js", 'import { cases, expect } from "../lib/case.js";\nexport { options } from "../lib/case.js";\nexport default cases({ "SHOP-1": () => { expect(1, { ok: [1, 1] }); } });\n');
    write("tests/cases/shop.yaml", "feature: Shop\ncases:\n  - id: SHOP-1\n    title: One and one\n    type: api\n    script: tests/api/shop.js\n");
  }
  const data = fs.mkdtempSync(path.join(SCRATCH, "data-"));
  const env = { ...process.env, TESTS_STARTUP_DATA: path.join(data, "startup"), TESTS_DATA: path.join(data, "results"), TESTS_SECRETS_DATA: path.join(data, "secrets"), TESTS_KEYCHAIN: "/usr/bin/false", TESTS_KEEPER_IDLE: "1500" };
  delete env.TESTS_OWNER_PID;
  const dir = env.TESTS_STARTUP_DATA, edir = envDirOf(dir, root, "local");
  return {
    root, env, dir, edir, data,
    /** Allows every step as it is now, as "Allow" in the Tests tab does. */
    allow: (name = "local") => allowSteps(dir, root, name, loadProject(root).config.environments[name].start),
    /** The Tests command as a program: { code, out } when it ends; `child` to signal it meanwhile. */
    cli: (args, more = {}) => {
      const child = spawn(process.execPath, [path.join(HERE, "tests.mjs"), ...args], { cwd: root, env: { ...env, ...more }, stdio: ["ignore", "pipe", "pipe"] });
      let out = "";
      child.stdout.on("data", (d) => { out += d; });
      child.stderr.on("data", (d) => { out += d; });
      const ended = new Promise((resolve) => child.on("close", (code, signal) => resolve({ code, signal, out })));
      return Object.assign(ended, { child });
    },
    /** What the keeper holds: name -> the record, with `live`. */
    held: () => new Map(recorded(edir).map((s) => [s.name, s])),
    log: (name) => { try { return fs.readFileSync(path.join(edir, "logs", `${encodeURIComponent(name)}.log`), "utf8"); } catch { return null; } },
    keeper: () => { try { return JSON.parse(fs.readFileSync(path.join(edir, "keeper.json"), "utf8")); } catch { return null; } },
  };
}

/** Waits until `check()` is true (looked at every 50 ms); false when it never was. */
export async function until(check, ms = 8000) {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await check()) return true;
  return false;
}

export const gone = (rec) => !alive(rec.pid, rec.pstart);

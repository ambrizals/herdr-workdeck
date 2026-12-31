// Remembers that the person allowed startup commands. Only the Tests tab uses it: node startup-allow.mjs receive <file>
// waits on this computer for one request with a one-time word, as secrets-cli.mjs does for a value. There is no other
// command here and none in tests.mjs, so nothing an agent is given can allow a command.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { allowSteps, startupDirOf } from "./startup.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const isText = (v) => typeof v === "string";

/** The steps as the person saw them, checked for shape: [{ name, kind, command, in, env }], or null. */
export function shownSteps(input) {
  if (!input || !isText(input.project) || !path.isAbsolute(input.project) || !isText(input.environment) || !Array.isArray(input.steps) || !input.steps.length) return null;
  const ok = (s) => s && isText(s.name) && ["service", "task"].includes(s.kind) && isText(s.command) && isText(s.in ?? "")
    && s.env !== null && typeof (s.env ?? {}) === "object" && Object.values(s.env ?? {}).every(isText);
  return input.steps.every(ok) ? input.steps.map((s) => ({ name: s.name, kind: s.kind, command: s.command, in: s.in ?? "", env: s.env ?? {} })) : null;
}

/** Waits for one request on 127.0.0.1, answers it and ends. The port and the one-time word go to `ready` (only this user can read it). */
export function receive(ready, { dir = startupDirOf(HERE), timeout = 60_000 } = {}) {
  const token = crypto.randomBytes(24).toString("hex");
  return new Promise((done) => {
    const server = http.createServer((req, res) => {
      const answer = (status, body) => { res.writeHead(status, { "Content-Type": "application/json", Connection: "close" }); res.end(JSON.stringify(body)); };
      if (req.method !== "POST" || req.url !== "/allow" || req.headers["x-token"] !== token) return answer(403, { ok: false, message: "Refused." });
      const chunks = [];
      let size = 0;
      req.on("data", (d) => { size += d.length; if (size > 200_000) req.destroy(); else chunks.push(d); });
      req.on("end", () => {
        let input = null, result;
        try { input = JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { /* answered below */ }
        const steps = shownSteps(input);
        try {
          if (steps) allowSteps(dir, input.project, input.environment, steps);
          result = steps ? { ok: true } : { ok: false, message: "The request was not understood. Nothing was allowed." };
        } catch { result = { ok: false, message: "It could not be remembered. Nothing was allowed." }; }
        answer(200, result);
        close();
      });
    });
    const close = () => { clearTimeout(timer); server.close(() => done()); server.closeAllConnections?.(); };
    const timer = setTimeout(close, timeout);
    server.listen(0, "127.0.0.1", () => {
      fs.mkdirSync(path.dirname(ready), { recursive: true, mode: 0o700 });
      fs.writeFileSync(`${ready}.tmp`, JSON.stringify({ port: server.address().port, token }), { mode: 0o600, flag: "wx" });
      fs.renameSync(`${ready}.tmp`, ready);
    });
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  if (process.argv[2] === "receive" && process.argv[3]) await receive(process.argv[3]);
  else process.exitCode = 2;
}

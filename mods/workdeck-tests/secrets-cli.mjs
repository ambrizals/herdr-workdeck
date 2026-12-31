// What the Secrets view asks of the computer: node secrets-cli.mjs <command>, one JSON object on standard input, one
// printed. A value only ever comes in on standard input ("set"), or in the body of one request on this computer
// ("receive": the app cannot give a program standard input). It is never printed and never an argument.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadProject } from "./config.mjs";
import { lookUp, programOf, readValue, removeValue, saveValue, trimLineEnds } from "./keychain.mjs";
import { accountOf, oldServiceOf, serviceOf, SECRET_NAME } from "./secrets.mjs";
import { findAll, publicFindings } from "./secrets-find.mjs";
import { environmentsOf, listSecrets, planRun } from "./secrets-list.mjs";
import { allowOnce, changeStore, forgetSaved, readStore, recordSaved, storeDirOf } from "./secrets-store.mjs";
import { moveSecret, useSecret } from "./secrets-write.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const bad = (message) => ({ ok: false, message });

function checkTarget(root, { name, env }) {
  if (!SECRET_NAME.test(name ?? "")) return "That is not a name: capital letters, numbers and _.";
  if (env && !environmentsOf(loadProject(root)).includes(env)) return "There is no such environment.";
  return null;
}

/** One command: `input` is what came in as JSON. Every answer is free of values. */
export async function handle(command, input, { root, env = process.env, storeDir = storeDirOf(HERE, env) }) {
  const program = programOf(env), service = serviceOf(root);
  if (command === "list") {
    const list = await listSecrets({ root, storeDir, env, program });
    return { ok: true, ...list, found: publicFindings(root, findAll(root, readStore(storeDir, root).notSecret)) };
  }
  if (command === "plan") return planRun({ root, storeDir, env, program, environment: input.environment, ids: input.ids ?? [], feature: input.feature, noStart: Boolean(input.noStart) });
  if (command === "set") {
    const problem = checkTarget(root, input);
    if (problem) return bad(problem);
    const where = input.env || null;
    const r = await saveValue(program, service, accountOf(input.name, where), trimLineEnds(input.value));
    if (r.ok) recordSaved(storeDir, root, input.name, where);
    return r;
  }
  if (command === "remove") {
    // The environment of an entry may be gone from the config: only the name is checked.
    if (!SECRET_NAME.test(input.name ?? "")) return bad("That is not a name.");
    const account = accountOf(input.name, input.env || null);
    if (!(await removeValue(program, service, account)) && (await lookUp(program, service, account))) return bad("The Keychain did not remove it. Nothing was changed.");
    forgetSaved(storeDir, root, input.name, input.env || null);
    return { ok: true };
  }
  if (command === "takeover") {
    if (!SECRET_NAME.test(input.name ?? "")) return bad("That is not a name.");
    const value = await readValue(program, oldServiceOf(root), input.name);
    if (value === null) return bad("There is no entry under the old name, or access was not allowed.");
    const r = await saveValue(program, service, input.name, value);
    if (r.ok) recordSaved(storeDir, root, input.name, null);
    return r;
  }
  if (command === "move") return moveSecret({ root, storeDir, program, id: input.id });
  if (command === "not-secret") {
    changeStore(storeDir, root, (s) => { s.notSecret = [...new Set([...s.notSecret, String(input.id)])]; });
    return { ok: true };
  }
  if (command === "use") return useSecret({ root, name: input.name, where: input.where, dry: input.dry !== false, seen: input.seen });
  if (command === "ask") {
    changeStore(storeDir, root, (s) => { s.ask = { local: input.local === true, others: input.others !== false }; });
    return { ok: true };
  }
  if (command === "allow") { allowOnce(storeDir, root, String(input.environment)); return { ok: true }; }
  return bad("Unknown command.");
}

/** JSON.parse's own message quotes the text, so it is never passed on. */
export function parseInput(text) {
  try { return JSON.parse(text); } catch { return null; }
}

/**
 * Waits for one "set" request on 127.0.0.1, answers it and ends. The port and a one-time token are written to `ready`
 * (a new file only this user can read).
 */
export function receive(ready, options, { timeout = 60_000 } = {}) {
  const token = crypto.randomBytes(24).toString("hex");
  return new Promise((done) => {
    const server = http.createServer((req, res) => {
      const answer = (status, body) => { res.writeHead(status, { "Content-Type": "application/json", Connection: "close" }); res.end(JSON.stringify(body)); };
      if (req.method !== "POST" || req.url !== "/set" || req.headers["x-token"] !== token) return answer(403, bad("Refused."));
      const chunks = [];
      let size = 0;
      req.on("data", (d) => { size += d.length; if (size > 100_000) req.destroy(); else chunks.push(d); });
      req.on("end", async () => {
        const input = parseInput(Buffer.concat(chunks).toString("utf8"));
        let result;
        try { result = input ? await handle("set", input, { ...options, root: input.project }) : bad("The request was not understood."); } catch { result = bad("It could not be saved."); }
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

async function main(argv) {
  const [command, ...rest] = argv;
  const at = rest.indexOf("--project");
  const root = path.resolve(at >= 0 ? rest[at + 1] : process.cwd());
  if (command === "receive") return receive(rest[0], { root });
  const input = parseInput(fs.readFileSync(0, "utf8") || "{}");
  let result;
  if (!input) result = bad("The input is not JSON.");
  else try { result = await handle(command, input, { root }); } catch (e) { result = bad(command === "set" ? "It could not be saved." : String(e.message)); }
  process.stdout.write(`${JSON.stringify(result)}\n`);
  process.exitCode = result.ok === false ? 1 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) await main(process.argv.slice(2));

// What Secrets remembers about a project, outside the project and never a value: which names were saved from the
// screen, which fields are "not a secret", whether to ask before a run, and a one-time yes for the next run.
import fs from "node:fs";
import path from "node:path";
import { hashOf } from "./secrets.mjs";

/** data/my-tests-secrets in the Herdr folder (`here` is this mod's folder); TESTS_SECRETS_DATA changes it, for tests. */
export const storeDirOf = (here, env = process.env) => env.TESTS_SECRETS_DATA || path.resolve(here, "../../data/my-tests-secrets");

const fileOf = (dir, root, end = ".json") => path.join(dir, `${path.basename(path.resolve(root))}-${hashOf(root)}${end}`);

/** { saved: [{name, env, at}], notSecret: [ids], ask: {local, others} } */
export function readStore(dir, root) {
  let s = {};
  try { s = JSON.parse(fs.readFileSync(fileOf(dir, root), "utf8")); } catch { /* nothing kept yet */ }
  return {
    saved: Array.isArray(s.saved) ? s.saved : [],
    notSecret: Array.isArray(s.notSecret) ? s.notSecret : [],
    // Off for local, suggested (so on at first) for the others.
    ask: { local: s.ask?.local === true, others: s.ask?.others !== false },
  };
}

function write(dir, file, value) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  fs.writeFileSync(`${file}.${process.pid}`, JSON.stringify(value, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(`${file}.${process.pid}`, file);
}

export function changeStore(dir, root, change) {
  const s = readStore(dir, root);
  change(s);
  write(dir, fileOf(dir, root), s);
  return s;
}

export function recordSaved(dir, root, name, env, at = new Date().toISOString()) {
  changeStore(dir, root, (s) => { s.saved = [...s.saved.filter((x) => !(x.name === name && x.env === env)), { name, env, at }]; });
}
export const forgetSaved = (dir, root, name, env) => changeStore(dir, root, (s) => { s.saved = s.saved.filter((x) => !(x.name === name && x.env === env)); });

export const asksFor = (ask, environment) => (environment === "local" ? ask.local : ask.others);
export const askMessage = (environment) => `${environment[0].toUpperCase()}${environment.slice(1)} asks before it uses secrets. Start this run in Herdr: Tests.`;

const GRANT_MS = 60_000;
/** The person said yes on the screen: the next run in this environment may use secrets, once, within a minute. */
export const allowOnce = (dir, root, environment, now = Date.now()) => write(dir, fileOf(dir, root, ".allow"), { environment, at: now });
export function takeAllowance(dir, root, environment, now = Date.now()) {
  const file = fileOf(dir, root, ".allow");
  let g;
  try { g = JSON.parse(fs.readFileSync(file, "utf8")); fs.rmSync(file); } catch { return false; }
  return g.environment === environment && now - g.at >= 0 && now - g.at < GRANT_MS;
}

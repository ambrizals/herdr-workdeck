// A run whose runner went away without a last word (it crashed or was killed): the tab hands over what is left of it,
// its events and what it printed, and this keeps it as a run with no cases, so that Runs and `tests why` can show it.
import fs from "node:fs";
import path from "node:path";
import { loadProject } from "./config.mjs";
import { linesOf } from "./output-model.js";
import { keepOutputs } from "./output.mjs";
import { fileNameFor, gitFacts, writeResult } from "./results.mjs";
import { createSecrets } from "./secrets.mjs";

/** Where the tab keeps the folders of its runs: only a folder in there is read. TESTS_RUNS_DIR changes it, for tests. */
export const runsDirOf = (here, env = process.env) => env.TESTS_RUNS_DIR || path.resolve(here, "../../data/my-tests-runs");

/** What the events of a run said before it went away: { total, done, order, states }. */
export function readEnded(text) {
  const out = { total: 0, order: [], states: {} };
  for (const line of String(text).split("\n")) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.event === "start") { out.total = e.total; out.order = e.order ?? []; }
    else if (e.event === "case") out.states[e.id] = e.state;
  }
  return { ...out, done: Object.values(out.states).filter((s) => s !== "running").length };
}

/**
 * Keeps the run of the folder `dir` (inside `runsDir`) as a run that ended early. Returns { ok, file } or { ok: false,
 * message }. The Keychain is not read here: of the project's secrets, the values that are environment variables of
 * this process are replaced by dots in what the runner printed.
 */
export function keepEnded({ root, dataDir, runsDir, dir, env = "local" }) {
  const base = path.resolve(runsDir) + path.sep, at = path.resolve(String(dir ?? ""));
  if (!at.startsWith(base)) return { ok: false, message: "that is not the folder of a run" };
  let events = "", printed = "";
  try { events = fs.readFileSync(path.join(at, "events"), "utf8"); } catch { return { ok: false, message: "the run left nothing behind" }; }
  try { printed = fs.readFileSync(path.join(at, "errors"), "utf8"); } catch { /* it printed nothing */ }
  if (/"event":"end"/.test(events)) return { ok: false, message: "the run did end" };
  const secrets = createSecrets({ root, keychain: "/usr/bin/false" });
  try { for (const n of loadProject(root).secrets ?? []) if (process.env[n]) secrets.remember(process.env[n]); } catch { /* the files cannot be read: nothing to hide by name */ }
  const seen = readEnded(events), started = new Date(fs.statSync(path.join(at, "events")).birthtimeMs || Date.now());
  const text = secrets.hide(linesOf(printed).join("\n"));
  const first = linesOf(text).find((l) => /error|exception|cannot|not found|killed/i.test(l)) ?? linesOf(text).at(-1) ?? "";
  const git = gitFacts(root), name = fileNameFor(started, env);
  const result = {
    project: path.basename(root), environment: env, addresses: { ui: null, api: null, apis: {} },
    commit: git.commit, branch: git.branch, uncommitted: git.uncommitted,
    started: started.toISOString(), duration_ms: Math.max(0, Date.now() - started.getTime()), values_from: null,
    selection: { ids: [], feature: null, failed: false },
    counts: { passed: 0, failed: 0, blocked: 0, error: 0 }, cases: [],
    // What the events said of each case is not a result: the results of a run that did not end are not kept.
    ended_early: { message: first.trim().slice(0, 400), done: seen.done, total: seen.total, said: seen.states },
  };
  result.output = keepOutputs(dataDir, name, [], text || "The runner printed nothing before it went away.");
  return { ok: true, file: path.basename(writeResult(dataDir, result, started, env, name)) };
}

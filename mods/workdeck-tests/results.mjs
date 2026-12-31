// Where the results of a run go (one JSON file per run, outside the project), and how earlier runs are read back.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";

/** The folder for results: TESTS_DATA, else data/workdeck-tests/<project folder> in the Herdr folder (the parent of mods). */
export function defaultDataDir(here, root, env = process.env) {
  return env.TESTS_DATA || path.resolve(here, "../../data/workdeck-tests", path.basename(path.resolve(root)));
}

/** A file name that sorts by time: 2026-12-31T10-00-00-000Z_local_1a2b.json */
export function fileNameFor(started, environment) {
  const stamp = started.toISOString().replace(/[:.]/g, "-");
  return `${stamp}_${environment}_${crypto.randomBytes(2).toString("hex")}.json`;
}

/** Writes one run's result (already hidden of secrets by the caller) and returns its path. The name is given when the caller needs it first. */
export function writeResult(dir, result, started, environment, name = fileNameFor(started, environment)) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, JSON.stringify(result, null, 2) + "\n", { mode: 0o600 });
  return file;
}

/** The newest result file in the folder, or null. */
export function latest(dir) {
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith(".json")).sort();
  return files.length ? path.join(dir, files[files.length - 1]) : null;
}

/** An earlier run, by its file path, its file name, or a part of its name. Returns { file, result } or throws a plain message. */
export function readRun(dir, ref) {
  const candidates = [ref, path.join(dir, ref), path.join(dir, `${ref}.json`)];
  let file = candidates.find((f) => fs.existsSync(f) && fs.statSync(f).isFile());
  if (!file && fs.existsSync(dir)) {
    const hit = fs.readdirSync(dir).filter((f) => f.endsWith(".json") && f.includes(ref));
    if (hit.length === 1) file = path.join(dir, hit[0]);
    else if (hit.length > 1) throw new Error(`"${ref}" matches ${hit.length} runs; use a longer part of the name`);
  }
  if (!file) throw new Error(`no earlier run "${ref}" in ${dir}`);
  let result;
  try { result = JSON.parse(fs.readFileSync(file, "utf8")); } catch { throw new Error(`${path.basename(file)} is not a readable result`); }
  return { file, result };
}

/** The commit, branch and number of uncommitted files of the project; nulls when it is not a Git repository. */
export function gitFacts(root) {
  const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000 }).trim();
  try {
    const commit = git("rev-parse", "HEAD");
    let branch = null;
    try { branch = git("rev-parse", "--abbrev-ref", "HEAD"); } catch { /* no branch yet */ }
    const status = git("status", "--porcelain");
    return { commit, branch, uncommitted: status === "" ? 0 : status.split("\n").length };
  } catch {
    return { commit: null, branch: null, uncommitted: null };
  }
}

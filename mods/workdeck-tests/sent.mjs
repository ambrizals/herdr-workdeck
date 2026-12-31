// What was sent to an agent about a case, a startup step or a run: kept with the mod's own data, outside the project
// (data/my-tests-sent, one file per project folder). Each mark says what was asked, of whom and when, and holds a
// small picture of Git at that moment, so that later only what can be known is said: in which run the case passed
// again, and which files of the project changed since (by whoever changed them).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { hashOf } from "./secrets.mjs";
import { runNames } from "./runs.mjs";

/** data/my-tests-sent in the Herdr folder; TESTS_SENT_DATA changes it, for tests. */
export const sentDirOf = (here, env = process.env) => env.TESTS_SENT_DATA || path.resolve(here, "../../data/my-tests-sent");
const fileOf = (dir, root) => path.join(dir, `${path.basename(path.resolve(root))}-${hashOf(root)}.json`);
const KEEP = 200;
export const MODES = ["explain", "fix"];
const clean = (s, n = 120) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, n);

export function readSent(dir, root) {
  try { const s = JSON.parse(fs.readFileSync(fileOf(dir, root), "utf8")); return Array.isArray(s.marks) ? s.marks : []; } catch { return []; }
}

const git = (root, ...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], timeout: 10_000, maxBuffer: 8_000_000 });
/** The files Git says are changed or new, as paths from the project's folder. */
function dirty(root) {
  return git(root, "status", "--porcelain", "-z", "--untracked-files=all").split("\0").filter(Boolean).map((l) => l.slice(3)).filter((f) => f && !f.endsWith("/"));
}
const hashFile = (root, file) => { try { return git(root, "hash-object", "--", file).trim(); } catch { return null; } };

/** Git at this moment: { commit, dirty: { file: hash } }, or null when the folder is no Git repository. At most 300 changed files are noted. */
export function snapshot(root) {
  try {
    const commit = git(root, "rev-parse", "HEAD").trim(), files = dirty(root);
    if (files.length > 300) return { commit, dirty: null };
    return { commit, dirty: Object.fromEntries(files.map((f) => [f, hashFile(root, f)])) };
  } catch { return null; }
}

/**
 * The files of the project that changed since a snapshot: committed since, or changed now and not as they were then.
 * null when it cannot be known (no Git then or now, or too many changed files then). Sorted, at most 40.
 */
export function changedSince(root, snap) {
  if (!snap?.commit || !snap.dirty) return null;
  try {
    const out = new Set();
    const head = git(root, "rev-parse", "HEAD").trim();
    if (head !== snap.commit) for (const f of git(root, "diff", "--name-only", "-z", snap.commit, head).split("\0").filter(Boolean)) out.add(f);
    for (const f of dirty(root)) if (!(f in snap.dirty) || snap.dirty[f] !== hashFile(root, f)) out.add(f);
    // A file that was changed then and is as Git has it now was put back or committed: the commit's list has it when it differs.
    return [...out].sort().slice(0, 40);
  } catch { return null; }
}

/** Adds a mark and returns it. `m`: { ids (case ids, or ["step:<name>"], or ["run"]), run (file), mode, agent: { name, program, tab, tab_name, pane, address } | null (copied) }. */
export function addSent(dir, root, m, now = new Date()) {
  if (!MODES.includes(m?.mode) || !Array.isArray(m.ids) || !m.ids.length) throw new Error("a mark needs ids and a mode (explain or fix)");
  const a = m.agent;
  const mark = {
    ids: m.ids.map((x) => clean(x, 80)).slice(0, 100), run: m.run ? clean(m.run, 80) : null, mode: m.mode, at: now.toISOString(),
    agent: a ? { name: clean(a.name), program: clean(a.program), tab: clean(a.tab, 60), tab_name: clean(a.tab_name), pane: clean(a.pane, 60), address: clean(a.address, 60), fresh: a.fresh === true } : null,
    snap: snapshot(root),
  };
  const marks = [...readSent(dir, root), mark].slice(-KEEP);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = fileOf(dir, root);
  fs.writeFileSync(`${file}.${process.pid}`, JSON.stringify({ marks }, null, 1) + "\n", { mode: 0o600 });
  fs.renameSync(`${file}.${process.pid}`, file);
  return mark;
}

/**
 * The newest mark of each id, with what happened since: `passed` ({ id: { file, started } }: the first later run in
 * which that case passed) and, for the newest few, `changed` (changedSince). The snapshots stay in the file.
 */
export function listSent(dir, root, dataDir, { detailed = 12 } = {}) {
  const marks = readSent(dir, root), newest = new Map();
  for (const m of marks) for (const id of m.ids) newest.set(id, m);
  const shown = [...new Set(newest.values())].sort((a, b) => (a.at < b.at ? 1 : -1));
  const runs = runNames(dataDir).reverse(), read = new Map();
  const runOf = (f) => { if (!read.has(f)) { try { read.set(f, JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8"))); } catch { read.set(f, null); } } return read.get(f); };
  return shown.map((m, i) => {
    const passed = {};
    const later = runs.filter((f) => f.slice(0, 24) > m.at.replace(/[:.]/g, "-")).slice(0, 40);
    for (const id of m.ids.filter((x) => newest.get(x) === m && !x.startsWith("step:") && x !== "run")) {
      for (const f of later) {
        const c = runOf(f)?.cases?.find((x) => x.id === id);
        if (c?.status === "passed") { passed[id] = { file: f, started: runOf(f).started ?? null }; break; }
      }
    }
    const { snap, ...rest } = m;
    return { ...rest, passed, changed: i < detailed && Object.keys(passed).length ? changedSince(root, snap) : null };
  });
}

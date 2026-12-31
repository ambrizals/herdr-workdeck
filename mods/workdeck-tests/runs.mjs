// The earlier runs of a project, from the files in its results folder: short summaries for the list (kept in a small cache,
// so hundreds of runs are read once), one run in full, and removing old runs. Only files named like a run are ever touched.
import fs from "node:fs";
import path from "node:path";
import { outputsDirOf } from "./output.mjs";

/** 2026-12-31T10-00-00-000Z_local_1a2b.json: the only names that are read as runs or removed. */
export const RUN_FILE = /^\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d-\d{3}Z_[^/\\]+_[0-9a-f]{4}\.json$/;
const CACHE = "runs.cache";
const VERSION = 3;
export const KEEP = 20;

/** The names of the run files, newest first. */
export function runNames(dataDir) {
  try { return fs.readdirSync(dataDir).filter((f) => RUN_FILE.test(f)).sort().reverse(); } catch { return []; }
}

/** What was run, in a few words: from what was chosen, else from the cases that are in it. */
export function whatRan(r) {
  const s = r.selection, cases = r.cases ?? [];
  const nameOf = (id) => cases.find((c) => c.id === id);
  if (s?.failed) return "Failed cases";
  if (s?.ids?.length === 1) return `${s.ids[0]}${nameOf(s.ids[0]) ? ` ${nameOf(s.ids[0]).title}` : ""}`;
  if (s?.ids?.length) return `${s.ids.length} cases`;
  const features = [...new Set(cases.map((c) => c.feature))];
  if (s && !s.feature) return "All cases";
  if (s?.feature) return features.length === 1 ? features[0] : cases.find((c) => c.file?.includes(s.feature))?.feature ?? s.feature;
  return cases.length === 1 ? `${cases[0].id} ${cases[0].title}` : features.length === 1 ? features[0] : `${cases.length} cases`;
}

export function summaryOf(file, r) {
  const counts = { passed: 0, failed: 0, blocked: 0, error: 0, ...(r.counts ?? {}) };
  return {
    file, started: r.started ?? null, environment: r.environment ?? "", duration_ms: r.duration_ms ?? null, counts,
    total: (r.cases ?? []).length, what: whatRan(r), commit: r.commit ? String(r.commit).slice(0, 7) : null,
    branch: r.branch ?? null, uncommitted: r.uncommitted ?? null, ids: (r.cases ?? []).map((c) => c.id),
    // A run that stopped in startup: no case ran, and none counts as failed.
    ...(r.not_begun ? { not_begun: true } : {}),
    // A run whose runner stopped before the end: the cases it did not reach were not run.
    ...(r.stopped || r.ended_early ? { ended: true } : {}),
  };
}

/** The summaries of all runs, newest first. A file that cannot be read as a run is left out. */
export function listRuns(dataDir) {
  const names = runNames(dataDir);
  if (!names.length) return [];
  let cache = {};
  try {
    const c = JSON.parse(fs.readFileSync(path.join(dataDir, CACHE), "utf8"));
    if (c.version === VERSION) cache = c.runs ?? {};
  } catch { /* made again */ }
  const next = {}, out = [];
  let read = 0;
  for (const file of names) {
    let size;
    try { size = fs.statSync(path.join(dataDir, file)).size; } catch { continue; }
    let hit = cache[file];
    if (!hit || hit.size !== size) {
      read++;
      try {
        const r = JSON.parse(fs.readFileSync(path.join(dataDir, file), "utf8"));
        hit = { size, run: Array.isArray(r.cases) ? summaryOf(file, r) : null };
      } catch { hit = { size, run: null }; }
    }
    next[file] = hit;
    if (hit.run) out.push(hit.run);
  }
  if (read || Object.keys(cache).length !== Object.keys(next).length) {
    try {
      fs.writeFileSync(path.join(dataDir, `${CACHE}.${process.pid}`), JSON.stringify({ version: VERSION, runs: next }), { mode: 0o600 });
      fs.renameSync(path.join(dataDir, `${CACHE}.${process.pid}`), path.join(dataDir, CACHE));
    } catch { /* a convenience */ }
  }
  return out;
}

/** The width and height of a PNG from its header, or null. */
function pngSize(file) {
  try {
    const fd = fs.openSync(file, "r"), head = Buffer.alloc(24);
    try { fs.readSync(fd, head, 0, 24, 0); } finally { fs.closeSync(fd); }
    return head.toString("latin1", 12, 16) === "IHDR" ? { width: head.readUInt32BE(16), height: head.readUInt32BE(20) } : null;
  } catch { return null; }
}

/** One run in full. A screenshot becomes { path, width, height } with the whole path, only when it is inside the folder. */
export function runDetail(dataDir, file) {
  if (!RUN_FILE.test(String(file))) throw new Error(`"${file}" is not the name of a run`);
  let r;
  try { r = JSON.parse(fs.readFileSync(path.join(dataDir, file), "utf8")); } catch { throw new Error(`${file} is not there or cannot be read`); }
  const root = path.resolve(dataDir);
  // The kept output of a case, of a row or of the run: `path` is the whole path, only when the file is inside the folder.
  const outs = outputsDirOf(dataDir);
  const outputOf = (o) => {
    if (!o?.file) return;
    const at = path.resolve(outs, o.file);
    o.path = at.startsWith(outs + path.sep) && fs.existsSync(at) ? at : null;
  };
  outputOf(r.output);
  const walk = (list) => {
    for (const c of list ?? []) {
      outputOf(c.output);
      const shot = c.evidence?.screenshot;
      if (shot) {
        const at = path.resolve(root, shot);
        const size = at.startsWith(root + path.sep) ? pngSize(at) : null;
        c.evidence.screenshot = size ? { path: at, ...size } : null;
      }
      walk(c.needs);
      walk(c.rows);
    }
  };
  walk(r.cases);
  return r;
}

const isPlainFile = (p) => { try { return fs.lstatSync(p).isFile(); } catch { return false; } };
const isPlainFolder = (p) => { try { return fs.lstatSync(p).isDirectory(); } catch { return false; } };

/** The runs that "Remove old runs" would take: all but the newest `keep`. */
export function oldRuns(dataDir, keep = KEEP) {
  return runNames(dataDir).slice(Math.max(0, keep)).filter((f) => isPlainFile(path.join(dataDir, f)));
}

/**
 * Removes the named runs: each must be named like a run and be a plain file in the folder itself (not a link). Its picture
 * folder (same name without .json) goes too when it is a real folder. Nothing else is ever deleted.
 */
export function removeRuns(dataDir, files) {
  const removed = [];
  for (const file of Array.isArray(files) ? files : []) {
    if (typeof file !== "string" || !RUN_FILE.test(file) || path.basename(file) !== file) continue;
    const at = path.join(dataDir, file);
    if (!isPlainFile(at)) continue;
    const folder = at.slice(0, -".json".length);
    if (isPlainFolder(folder)) fs.rmSync(folder, { recursive: true, force: true });
    // Its kept outputs, in the folder beside the results.
    const outputs = path.join(outputsDirOf(dataDir), file.slice(0, -".json".length));
    if (isPlainFolder(outputs)) fs.rmSync(outputs, { recursive: true, force: true });
    fs.rmSync(at);
    removed.push(file);
  }
  return removed;
}

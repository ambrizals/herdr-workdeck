// The whole state of a project for the screen, in one object: what the editor and the views need. It reads the files, the
// results and the tools' presence. It sends no request and reads no secret (no Keychain call, no environment secret).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { CONFIG, loadProject } from "./config.mjs";
import { stateOf } from "./fingerprint.mjs";
import { safety } from "./run.mjs";
import { sha } from "./save.mjs";
import { listRuns } from "./runs.mjs";
import { parse } from "./yaml.mjs";
import { inspect } from "./playwright.mjs";
import { explain } from "./why-model.js";

const said = (c, r) => { const x = explain(c, { environment: r.environment, api: r.addresses?.api, ui: r.addresses?.ui, cases: r.cases }); return { kind: x?.kind ?? null, headline: x?.headline ?? null }; };

export const SCRIPT_LIMIT = 200 * 1024;

/** Reads a file for the screen: at most SCRIPT_LIMIT bytes; returns { text, truncated } or null when it cannot be read. */
function readText(file) {
  try {
    const buf = fs.readFileSync(file);
    const truncated = buf.length > SCRIPT_LIMIT;
    return { text: buf.subarray(0, SCRIPT_LIMIT).toString("utf8"), truncated };
  } catch { return null; }
}

/** The Playwright spec that holds a ui case: the first file in tests/ui with its id in it (null when none). */
function uiSpecOf(root, id, cache) {
  if (!cache.has("list")) {
    const dir = path.join(root, "tests/ui");
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.spec\.(js|mjs|ts)$/.test(f)).sort() : [];
    cache.set("list", files.map((f) => ({ rel: `tests/ui/${f}`, text: readText(path.join(dir, f))?.text ?? "" })));
  }
  const hit = cache.get("list").find((f) => new RegExp(`(^|[^A-Za-z0-9_.-])${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z0-9_.-]|$)`).test(f.text));
  return hit ?? null;
}

/**
 * The last result of each case in the results folder: the newest run that has the case (top level). The summaries of the
 * runs say which cases each one has, so only the runs that are needed are read.
 */
export function lastResults(dataDir, ids) {
  const out = new Map();
  if (!dataDir || !fs.existsSync(dataDir) || ids.size === 0) return out;
  for (const { file: f, ids: has } of listRuns(dataDir)) {
    if (out.size >= ids.size) break;
    if (!has.some((id) => ids.has(id) && !out.has(id))) continue;
    let r;
    try { r = JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8")); } catch { continue; }
    for (const c of r.cases ?? []) {
      if (!ids.has(c.id) || out.has(c.id)) continue;
      out.set(c.id, {
        status: c.status, run: f, when: r.started ?? null, duration_ms: c.duration_ms ?? null,
        cause: c.cause ?? null, message: c.message ?? null,
        failed_checks: (c.checks ?? []).filter((x) => x.ok === false).map((x) => ({ name: x.name, expected: x.expected, actual: x.actual })),
        // The first line of "What happened", for wherever a failure is listed.
        ...(c.status === "passed" ? {} : said(c, r)),
      });
    }
  }
  return out;
}

/** The programs a run of one case uses: its own, those of the cases it needs, and of the ui case that signs it in. */
function toolsOf(byId, signIns, first) {
  const out = new Set(), seen = new Set(), todo = [first];
  while (todo.length) {
    const c = byId.get(todo.pop());
    if (!c || seen.has(c.id)) continue;
    seen.add(c.id);
    out.add(c.type === "ui" ? "playwright" : "k6");
    todo.push(...(c.needs ?? []).map((n) => n.case));
    if (c.type === "ui" && c.signed_in_as && signIns[c.signed_in_as]?.ui_case) todo.push(signIns[c.signed_in_as].ui_case);
  }
  return [...out].sort();
}

/** Whether k6 answers ("k6 version"), using the same program name as run.mjs (TESTS_K6, else k6). */
export function k6Present(env = process.env) {
  return spawnSync(env.TESTS_K6 ?? "k6", ["version"], { stdio: "ignore" }).status === 0;
}

/** What can run here: k6, and the Playwright that this project would use (only looked for when there is a UI case). */
function toolsHere(root, cases, k6, options) {
  if (!cases.some((c) => c.tools.includes("playwright"))) return { k6, playwright: false };
  const p = inspect(root, options);
  return { k6, playwright: p.ready, playwrightWhy: p.why, ui: { state: p.state, fix: p.fix, version: p.version, why: p.why } };
}

/**
 * The state of the project at `root`. `dataDir` is the results folder. Returns { empty: true } when there is no
 * tests/config.yaml; else the object described in README.md ("state").
 */
export function projectState(root, { dataDir, k6 = k6Present(), brief = false, cache, playwright } = {}) {
  if (!fs.existsSync(path.join(root, CONFIG))) return { empty: true };
  const r = loadProject(root);
  const envs = r.config.environments;
  const environments = Object.entries(envs).map(([name, e]) => {
    const why = safety(envs, name);
    return { name, ui: e.ui ?? null, api: e.api ?? null, apis: e.apis ?? {}, run: e.run ?? "always", allowed: why === null, why };
  });
  const ids = new Set(r.cases.map((c) => c.id));
  const last = lastResults(dataDir, ids);
  const uiCache = new Map();
  const fileText = new Map();
  for (const c of r.cases) if (!fileText.has(c.file)) fileText.set(c.file, fs.readFileSync(path.join(root, c.file), "utf8"));
  const features = new Map();
  for (const c of r.cases) {
    if (!features.has(c.file)) features.set(c.file, { feature: c.feature, file: c.file, sha: sha(fileText.get(c.file)), cases: 0 });
    features.get(c.file).cases++;
  }
  // Each case exactly as its file has it (nothing added, nothing normalised): what an editor changes and sends back to save.
  const raw = new Map();
  for (const [rel, text] of fileText) {
    try { for (const x of parse(text)?.cases ?? []) if (x && typeof x.id === "string" && !raw.has(`${rel}\n${x.id}`)) raw.set(`${rel}\n${x.id}`, x); } catch { /* the problems list says why */ }
  }
  const byId = new Map(r.cases.map((c) => [c.id, c]));
  const cases = r.cases.map((c) => {
    let script = null;
    if (c.type === "api" && c.script) {
      const t = readText(path.join(root, c.script));
      script = t ? { path: c.script, text: t.text, truncated: t.truncated } : { path: c.script, text: null, truncated: false };
    } else if (c.type === "ui") {
      const spec = uiSpecOf(root, c.id, uiCache);
      script = spec ? { path: spec.rel, text: null, truncated: false } : null;
      if (spec) {
        const t = readText(path.join(root, spec.rel));
        if (t) { script.text = t.text; script.truncated = t.truncated; }
      }
    }
    if (brief && script) script = { ...script, text: null };
    return {
      id: c.id, edit: raw.get(`${c.file}\n${c.id}`) ?? null, title: c.title, description: c.description ?? null, feature: c.feature, file: c.file, type: c.type,
      signed_in_as: c.signed_in_as ?? null, login: c.login ?? "saved", needs: c.needs, data: c.data, rows: c.rows ?? null, steps: c.steps,
      script, tools: toolsOf(byId, r.config.sign_ins, c.id),
      confirmation: stateOf(dataDir ?? "", c),
      last: last.get(c.id) ?? null,
    };
  });
  return {
    empty: false,
    project: path.basename(path.resolve(root)),
    folder: path.resolve(root),
    results: dataDir ?? null,
    problems: r.problems,
    environments,
    sign_ins: Object.keys(r.config.sign_ins),
    // The names the files use; whether they are set is not looked up here.
    secrets: r.secrets,
    features: [...features.values()],
    cases,
    tools: toolsHere(root, cases, k6, playwright ?? { cache }),
  };
}

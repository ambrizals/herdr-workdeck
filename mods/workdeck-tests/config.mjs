// Reads the project's test files (tests/config.yaml, tests/config.local.yaml, tests/cases/*.yaml) and checks them, reporting every problem with its file.
import fs from "node:fs";
import path from "node:path";
import { parse, YamlError } from "./yaml.mjs";
import { parseSpec } from "./data.mjs";
import { secretNames } from "./secrets.mjs";

export const CONFIG = "tests/config.yaml", LOCAL = "tests/config.local.yaml", CASES = "tests/cases", LIB = "tests/lib/case.js";
const ID = /^[A-Za-z0-9_.-]+$/, KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const KEYS = {
  environment: ["ui", "api", "apis", "run"],
  sign_in: ["request", "body", "take", "send", "ui_case"],
  file: ["feature", "cases"],
  case: ["id", "title", "description", "type", "script", "signed_in_as", "login", "data", "needs", "steps", "rows"],
  need: ["case", "take", "run"],
  step: ["do", "expect"],
};

const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const isAddress = (s) => { try { const u = new URL(s); return ["http:", "https:"].includes(u.protocol) && u.hostname !== ""; } catch { return false; } };

/** Deep merge of maps: the local file wins key by key; lists and text are replaced. */
export function merge(base, over) {
  if (!isMap(base) || !isMap(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = k in base ? merge(base[k], v) : v;
  return out;
}

/** Reads one file of the project; `texts` (optional map of file to text) gives some files' text instead of the disk. */
function read(root, rel, texts) {
  let text;
  if (texts && Object.hasOwn(texts, rel)) text = texts[rel];
  else try { text = fs.readFileSync(path.join(root, rel), "utf8"); } catch { return { value: undefined, problems: [{ file: rel, message: "file not found" }] }; }
  try {
    const value = parse(text) ?? {};
    if (!isMap(value)) return { value: undefined, problems: [{ file: rel, message: "the top of this file must be a map of names and values" }] };
    return { value, problems: [] };
  } catch (e) {
    if (e instanceof YamlError) return { value: undefined, problems: [{ file: rel, message: e.message }] };
    throw e;
  }
}

/** Unknown keys are a problem: a misspelled setting must not be ignored. */
function unknownKeys(map, allowed, file, where, problems) {
  for (const k of Object.keys(map)) if (!allowed.includes(k)) problems.push({ file, message: `${where}: unknown setting "${k}" (allowed: ${allowed.join(", ")})` });
}

function checkEnvironments(envs, file, problems) {
  if (!isMap(envs) || Object.keys(envs).length === 0) { problems.push({ file, message: "environments: needs at least one environment" }); return {}; }
  for (const [name, e] of Object.entries(envs)) {
    if (!isMap(e)) { problems.push({ file, message: `environment ${name}: must be a map` }); continue; }
    unknownKeys(e, KEYS.environment, file, `environment ${name}`, problems);
    for (const k of ["ui", "api"]) if (e[k] !== undefined && !isAddress(e[k])) problems.push({ file, message: `environment ${name}: ${k} must be an http or https address` });
    if (e.apis !== undefined) {
      if (!isMap(e.apis)) problems.push({ file, message: `environment ${name}: apis must be a map of name to address` });
      else for (const [n, a] of Object.entries(e.apis)) if (!isAddress(a)) problems.push({ file, message: `environment ${name}: apis.${n} must be an http or https address` });
    }
    if (e.run !== undefined && !["never", "always"].includes(e.run)) problems.push({ file, message: `environment ${name}: run must be "never" or "always"` });
  }
  return envs;
}

function checkSignIns(signs, file, problems) {
  const out = {};
  if (signs === undefined) return out;
  if (!isMap(signs)) { problems.push({ file, message: "sign_ins: must be a map of name to sign-in" }); return out; }
  for (const [name, s] of Object.entries(signs)) {
    const at = `sign-in ${name}`;
    if (!isMap(s)) { problems.push({ file, message: `${at}: must be a map` }); continue; }
    unknownKeys(s, KEYS.sign_in, file, at, problems);
    if (s.request !== undefined && (typeof s.request !== "string" || !new RegExp(`^(${METHODS.join("|")}) /\\S*$`).test(s.request))) {
      problems.push({ file, message: `${at}: request must be a method and a path, for example "POST /auth/login"` });
    }
    if (s.request === undefined && s.send === undefined && s.ui_case === undefined) {
      problems.push({ file, message: `${at}: needs at least one of request, send or ui_case` });
    }
    const take = isMap(s.take) ? s.take : {};
    if (s.take !== undefined && !isMap(s.take)) problems.push({ file, message: `${at}: take must be a map` });
    if (s.request === undefined && Object.keys(take).length) problems.push({ file, message: `${at}: take needs a request to take from` });
    for (const [n, from] of Object.entries(take)) {
      if (!KEY.test(n)) problems.push({ file, message: `${at}: take name "${n}" must be a plain word` });
      if (typeof from !== "string" || !/^(body|header|cookie)\.\S+$/.test(from)) problems.push({ file, message: `${at}: take ${n} must start with body., header. or cookie., for example body.token` });
    }
    if (s.send !== undefined) {
      if (!isMap(s.send)) problems.push({ file, message: `${at}: send must be a map of header to text` });
      else for (const [h, t] of Object.entries(s.send)) {
        for (const ref of String(t).matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)\}/g)) {
          if (!(ref[1] in take)) problems.push({ file, message: `${at}: send ${h} uses {${ref[1]}}, which is not in take` });
        }
      }
    }
    if (s.ui_case !== undefined && (typeof s.ui_case !== "string" || !ID.test(s.ui_case))) problems.push({ file, message: `${at}: ui_case must be a case id` });
    out[name] = { ...s, take, secrets: secretNames(JSON.stringify(s.body ?? null) + JSON.stringify(s.send ?? null)) };
  }
  return out;
}

/** Checks one case from its file; returns the case (normalised) or null. */
function checkCase(raw, file, feature, signs, problems) {
  const at = typeof raw?.id === "string" ? `case ${raw.id}` : "a case";
  if (!isMap(raw)) { problems.push({ file, message: `${at}: must be a map` }); return null; }
  unknownKeys(raw, KEYS.case, file, at, problems);
  let bad = false;
  const fail = (m) => { bad = true; problems.push({ file, message: `${at}: ${m}` }); };
  if (typeof raw.id !== "string" || !ID.test(raw.id)) fail("id is required: letters, digits, - _ . only");
  if (raw.title !== undefined && typeof raw.title !== "string") fail("title must be text");
  if (raw.description !== undefined && typeof raw.description !== "string") fail("description must be text");
  if (raw.type !== "api" && raw.type !== "ui") fail('type must be "api" (k6) or "ui" (Playwright)');
  if (raw.type === "api") {
    if (typeof raw.script !== "string") fail("an api case needs script: the k6 file, for example tests/api/orders.js");
    else if (path.isAbsolute(raw.script) || raw.script.split(/[\\/]/).includes("..")) fail("script must be a path inside the project");
  } else if (raw.script !== undefined) fail("a ui case has no script (Playwright finds the test by its id)");
  if (raw.signed_in_as !== undefined && !(typeof raw.signed_in_as === "string" && Object.hasOwn(signs, raw.signed_in_as))) fail(`signed_in_as ${raw.signed_in_as} is not a sign-in in config`);
  else if (raw.signed_in_as !== undefined && raw.type === "ui" && !signs[raw.signed_in_as].ui_case) fail(`sign-in ${raw.signed_in_as} has no ui_case, so a ui case cannot use it`);
  if (raw.login !== undefined && !["saved", "fresh"].includes(raw.login)) fail('login must be "saved" or "fresh"');
  const data = {};
  if (raw.data !== undefined) {
    if (!isMap(raw.data)) fail("data must be a map of name to value");
    else for (const [k, v] of Object.entries(raw.data)) {
      if (!KEY.test(k)) fail(`data name "${k}" must be a plain word`);
      try { parseSpec(v); data[k] = v; } catch (e) { fail(`data ${k}: ${e.message}`); }
    }
  }
  const needs = [];
  if (raw.needs !== undefined) {
    if (!Array.isArray(raw.needs)) fail("needs must be a list");
    else raw.needs.forEach((n, i) => {
      if (!isMap(n)) return fail(`needs item ${i + 1} must be a map with case:`);
      unknownKeys(n, KEYS.need, file, `${at} needs ${i + 1}`, problems);
      const okCase = typeof n.case === "string" && ID.test(n.case);
      if (!okCase) fail(`needs item ${i + 1}: case is required`);
      if (n.take !== undefined && (typeof n.take !== "string" || !KEY.test(n.take))) fail(`needs ${n.case}: take must be a plain word`);
      if (n.run !== undefined && !["once", "every"].includes(n.run)) fail(`needs ${n.case}: run must be "once" or "every"`);
      if (typeof n.take === "string" && n.take in data) fail(`needs ${n.case}: take ${n.take} is also a data name`);
      if (okCase) needs.push({ case: n.case, take: n.take ?? null, run: n.run ?? "once" });
    });
  }
  let rows = null;
  if (raw.rows !== undefined) {
    if (!Array.isArray(raw.rows) || raw.rows.length === 0 || raw.rows.some((r) => !isMap(r))) fail("rows must be a list of maps, one map per row");
    else {
      rows = raw.rows;
      raw.rows.forEach((row, i) => {
        for (const [k, v] of Object.entries(row)) {
          if (!KEY.test(k)) fail(`rows ${i + 1}: name "${k}" must be a plain word`);
          try { parseSpec(v); } catch (e) { fail(`rows ${i + 1} ${k}: ${e.message}`); }
        }
      });
    }
  }
  const steps = [];
  if (raw.steps !== undefined) {
    if (!Array.isArray(raw.steps)) fail("steps must be a list");
    else raw.steps.forEach((s, i) => {
      if (!isMap(s) || typeof s.do !== "string") return fail(`step ${i + 1} needs do: text`);
      unknownKeys(s, KEYS.step, file, `${at} step ${i + 1}`, problems);
      if (s.expect !== undefined && (!Array.isArray(s.expect) || s.expect.some((x) => typeof x !== "string"))) return fail(`step ${i + 1}: expect must be a list of text`);
      steps.push({ do: s.do, expect: s.expect ?? [] });
    });
  }
  // A case with a problem is still returned, so that its references are checked too; a run refuses any problem.
  const signed = raw.signed_in_as ?? null;
  return {
    id: raw.id, title: raw.title ?? raw.id, description: raw.description ?? null, type: raw.type, script: raw.script ?? null,
    signed_in_as: signed, login: raw.login ?? "saved", data, needs, steps, feature, file, rows,
  };
}

/** Circles in the needs (a case that needs itself is a circle of one). Each circle is listed once, starting at its first id. */
export function findCycles(cases, signs = {}) {
  const need = new Map(cases.map((c) => {
    const edges = c.needs.map((n) => n.case);
    if (c.type === "ui" && c.signed_in_as && Object.hasOwn(signs, c.signed_in_as) && signs[c.signed_in_as].ui_case) edges.push(signs[c.signed_in_as].ui_case);
    return [c.id, edges.filter((x) => need0(cases, x))];
  }));
  const found = new Map(), state = new Map(), stack = [];
  const visit = (id) => {
    state.set(id, 1); stack.push(id);
    for (const next of need.get(id) ?? []) {
      if (state.get(next) === 1) {
        const ring = stack.slice(stack.indexOf(next));
        const key = [...ring].sort().join(",");
        if (!found.has(key)) found.set(key, [...ring, next]);
      } else if (!state.get(next)) visit(next);
    }
    stack.pop(); state.set(id, 2);
  };
  for (const c of cases) if (!state.get(c.id)) visit(c.id);
  return [...found.values()];
}
const need0 = (cases, id) => cases.some((c) => c.id === id);

/**
 * Loads and checks the whole project. Returns { problems, config, cases, secrets }: problems is a list of { file, message }
 * (empty when all is well); config has the environments and sign-ins, cases the checked cases.
 */
export function loadProject(root, { texts = null } = {}) {
  const problems = [];
  const base = read(root, CONFIG, texts);
  problems.push(...base.problems);
  let merged = base.value;
  if (texts ? Object.hasOwn(texts, LOCAL) : fs.existsSync(path.join(root, LOCAL))) {
    const local = read(root, LOCAL, texts);
    problems.push(...local.problems);
    if (local.value && isMap(local.value.environments) && base.value && isMap(base.value.environments)) {
      for (const name of Object.keys(local.value.environments)) {
        if (base.value.environments[name]?.run === "never") problems.push({ file: LOCAL, message: `${name} is marked run: never in tests/config.yaml; config.local.yaml may not change it` });
      }
    }
    if (merged && local.value) merged = merge(merged, local.value);
  }
  const envs = checkEnvironments(merged?.environments, CONFIG, problems);
  if (merged) for (const k of Object.keys(merged)) if (!["environments", "sign_ins"].includes(k)) problems.push({ file: CONFIG, message: `unknown top-level setting "${k}"` });
  const signs = checkSignIns(merged?.sign_ins, CONFIG, problems);

  const cases = [];
  const casesDir = path.join(root, CASES);
  const givenCases = Object.keys(texts ?? {}).some((k) => k.startsWith(`${CASES}/`));
  if (!givenCases && (!fs.existsSync(casesDir) || !fs.statSync(casesDir).isDirectory())) problems.push({ file: CASES, message: "folder not found (create tests/cases/<feature>.yaml)" });
  const onDisk = fs.existsSync(casesDir) && fs.statSync(casesDir).isDirectory() ? fs.readdirSync(casesDir).filter((f) => /\.ya?ml$/.test(f)) : [];
  const inTexts = Object.keys(texts ?? {}).filter((k) => k.startsWith(`${CASES}/`)).map((k) => k.slice(CASES.length + 1));
  const files = [...new Set([...onDisk, ...inTexts])].filter((f) => /\.ya?ml$/.test(f)).sort();
  const seen = new Map(), allIds = new Set();
  for (const f of files) {
    const rel = `${CASES}/${f}`, r = read(root, rel, texts);
    problems.push(...r.problems);
    if (!r.value) continue;
    unknownKeys(r.value, KEYS.file, rel, "file", problems);
    if (typeof r.value.feature !== "string" || r.value.feature.trim() === "") { problems.push({ file: rel, message: "feature: a name is required at the top of the file" }); continue; }
    if (!Array.isArray(r.value.cases)) { problems.push({ file: rel, message: "cases: must be a list" }); continue; }
    for (const raw of r.value.cases) {
      if (typeof raw?.id === "string") allIds.add(raw.id);
      const c = checkCase(raw, rel, r.value.feature, signs, problems);
      if (!c) continue;
      if (seen.has(c.id)) { problems.push({ file: rel, message: `case ${c.id} is also in ${seen.get(c.id)}; ids must be unique` }); continue; }
      seen.set(c.id, rel);
      cases.push(c);
    }
  }
  const byId = new Map(cases.map((c) => [c.id, c]));
  for (const c of cases) {
    for (const n of c.needs) if (!allIds.has(n.case)) problems.push({ file: c.file, message: `case ${c.id} needs ${n.case}, which is not in the cases` });
  }
  for (const [name, s] of Object.entries(signs)) {
    if (!s.ui_case) continue;
    const u = byId.get(s.ui_case);
    if (!u) problems.push({ file: CONFIG, message: `sign-in ${name}: ui_case ${s.ui_case} is not in the cases` });
    else if (u.type !== "ui") problems.push({ file: u.file, message: `sign-in ${name}: ui_case ${s.ui_case} must be a ui case` });
  }
  for (const c of cases) for (const n of c.needs) {
    if (n.take && byId.get(n.case)?.rows) problems.push({ file: c.file, message: `case ${c.id} takes ${n.take} from ${n.case}, which has rows; a case with rows cannot give values` });
  }
  for (const ring of findCycles(cases, signs)) {
    problems.push({ file: byId.get(ring[0]).file, message: `these cases need each other in a circle: ${ring.join(" -> ")}` });
  }
  for (const c of cases) if (c.type === "api" && typeof c.script === "string" && !path.isAbsolute(c.script) && !c.script.split(/[\\/]/).includes("..")) {
    if (!fs.existsSync(path.join(root, c.script))) problems.push({ file: c.file, message: `case ${c.id}: script ${c.script} does not exist` });
  }
  if (cases.some((c) => c.type === "api") && !fs.existsSync(path.join(root, LIB))) problems.push({ file: LIB, message: "missing: run node tests.mjs init in this project" });
  const secrets = [...new Set([...Object.values(signs).flatMap((s) => s.secrets), ...cases.flatMap((c) => secretNames(JSON.stringify({ data: c.data, rows: c.rows })))])];
  return { problems, config: { environments: envs, sign_ins: signs }, cases, secrets };
}

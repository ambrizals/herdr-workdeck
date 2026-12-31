// The logic of the screen with nothing drawn: the case being edited (a draft), its way back to the file's form, the test
// data's kinds, the list of cases, and the events of a run. Tested in model.test.mjs.
import { parseCheck, halfCheck } from "./checks.js";

const ORDER = ["id", "title", "description", "type", "script", "signed_in_as", "login", "data", "needs", "steps", "rows"];
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const canonical = (v) => (Array.isArray(v) ? v.map(canonical) : isMap(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])])) : v ?? null);
export const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

export const show = (v) => (v === null || v === undefined ? "" : String(v));

/** A typed text as a value of the file: text stays text; a new value that reads as a number or true/false becomes one. */
export function scalar(text, hint) {
  if (typeof hint === "string") return text;
  if (text === "true" || text === "false") return text === "true";
  if (/^-?\d+(\.\d+)?$/.test(text) && String(Number(text)) === text) return Number(text);
  return text;
}

/** The draft of a case from its file form (state's `edit`). Lists keep their places, so names can be typed freely. */
export function fromCase(c) {
  const rows = Array.isArray(c.rows) ? c.rows.filter(isMap) : [];
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  return {
    id: show(c.id), title: show(c.title), description: show(c.description), type: c.type ?? "api", script: show(c.script),
    signed_in_as: show(c.signed_in_as), login: show(c.login),
    data: Object.entries(isMap(c.data) ? c.data : {}).map(([name, value]) => ({ name, value: clone(value) })),
    needs: (Array.isArray(c.needs) ? c.needs : []).map(clone),
    cols, rows: rows.map((r) => cols.map((k) => (Object.hasOwn(r, k) ? clone(r[k]) : undefined))),
    steps: (Array.isArray(c.steps) ? c.steps : []).map((s) => ({
      do: show(s.do),
      checks: (s.expect ?? []).map((t) => ({ ...parseCheck(String(t)), original: String(t) })),
    })),
  };
}

/** The case as the file should have it: what the file had, with the edits; nothing added that was not typed or chosen. */
export function toCase(d, original = {}) {
  const values = {
    id: d.id, title: d.title, description: d.description, type: d.type, script: d.type === "ui" ? "" : d.script,
    signed_in_as: d.signed_in_as, login: d.login,
    data: d.data.length ? Object.fromEntries(d.data.map((x) => [x.name, x.value])) : undefined,
    needs: d.needs.length ? d.needs.map((n) => Object.fromEntries(Object.entries(n).filter(([k, v]) => !(k === "take" && v === "")))) : undefined,
    steps: undefined, rows: undefined,
  };
  const steps = d.steps.filter((s) => s.do !== "" || s.checks.some((c) => c.text !== "")).map((s) => {
    const expect = s.checks.filter((c) => !(c.added && c.text === "")).map((c) => c.text);
    return expect.length ? { do: s.do, expect } : { do: s.do };
  });
  if (steps.length) values.steps = steps;
  const rows = d.rows.map((r) => Object.fromEntries(d.cols.map((k, i) => [k, r[i]]).filter(([, v]) => v !== undefined))).filter((r) => Object.keys(r).length);
  if (rows.length) values.rows = rows;

  const kept = {};
  for (const k of new Set([...Object.keys(original), ...ORDER])) {
    if (!ORDER.includes(k)) { kept[k] = original[k]; continue; }
    let v = values[k];
    const had = Object.hasOwn(original, k);
    if (had && (original[k] === null || original[k] === "") && (v === "" || v === undefined)) v = original[k];
    else if (v === "" || v === undefined) continue;
    if (k === "script" && d.type === "ui") continue;
    kept[k] = v;
  }
  // The file's own order; a new setting goes to its usual place.
  const keys = Object.keys(original).filter((k) => Object.hasOwn(kept, k));
  for (const k of ORDER) {
    if (!Object.hasOwn(kept, k) || keys.includes(k)) continue;
    const at = keys.findIndex((x) => ORDER.indexOf(x) > ORDER.indexOf(k));
    if (at < 0) keys.push(k); else keys.splice(at, 0, k);
  }
  return Object.fromEntries(keys.map((k) => [k, kept[k]]));
}

export const isDirty = (d, original) => !same(toCase(d, original), toCase(fromCase(original), original));

/** What the screen itself refuses to send, in plain words (the project's checks do the rest). */
export function draftProblems(d) {
  const out = [];
  if (!d.title.trim()) out.push("Give the case a title.");
  const twice = (names, what) => {
    if (names.some((n) => n === "")) out.push(`${what} without a name: give it one or remove it.`);
    for (const n of new Set(names.filter((x, i) => x !== "" && names.indexOf(x) !== i))) out.push(`Two ${what.toLowerCase()}s are called ${n}.`);
  };
  twice(d.data.map((x) => x.name), "Value");
  twice(d.cols, "Column");
  d.steps.forEach((s, i) => {
    if (s.do === "" && s.checks.some((c) => c.text !== "")) out.push(`Step ${i + 1}: write what it does.`);
    if (s.checks.some(halfCheck)) out.push(`Step ${i + 1}: a check needs both what and value.`);
  });
  return out;
}

export function move(list, i, by) {
  const j = i + by;
  if (j < 0 || j >= list.length) return false;
  [list[i], list[j]] = [list[j], list[i]];
  return true;
}

// ---------------------------------------------------------------- test data

export const KINDS = [["plain", "Plain value"], ["full_name", "Full name"], ["email", "Email"], ["uuid", "UUID"], ["int", "Whole number"], ["amount", "Amount"], ["date", "Date"], ["text", "Text"], ["one_of", "One of"]];
export const ARGS = { int: ["from", "to"], amount: ["from", "to"], date: ["first day", "last day"], text: ["length"], one_of: ["red, green, blue"] };
const DEFAULTS = { int: "1 5", amount: "1 100", date: "2024-01-01 2026-12-31", text: "12", one_of: "red, green, blue" };

export function parseData(value) {
  if (typeof value !== "string" || !value.startsWith("random ")) return { kind: "plain", args: [show(value)] };
  const rest = value.slice(7).trim(), kind = rest.split(/\s+/)[0];
  if (!KINDS.some(([k]) => k === kind)) return { kind: "plain", args: [value] };
  const after = rest.slice(kind.length).trim();
  return { kind, args: kind === "one_of" ? [after] : ARGS[kind] ? ARGS[kind].map((_x, i) => after.split(/\s+/)[i] ?? "") : [] };
}

export const newKind = (kind) => (kind === "plain" ? "" : `random ${kind}${DEFAULTS[kind] ? ` ${DEFAULTS[kind]}` : ""}`);
export const setArg = (value, i, text) => {
  const p = parseData(value);
  p.args[i] = text;
  return `random ${p.kind} ${p.args.join(" ")}`.trimEnd();
};

// ---------------------------------------------------------------- what cannot run

const MISSING = { k6: "k6 is not installed, so this cannot run", playwright: "Playwright is not installed in this project, so this cannot run" };

const why = (lack, tools) => (lack === "playwright" && tools.playwrightWhy) || MISSING[lack];

/** Why one case cannot run (a program it uses is missing), or null. `tools` is { k6, playwright, playwrightWhy? } from the state. */
export function whyNotCase(c, tools) {
  const lack = (c?.tools ?? []).find((x) => !tools?.[x]);
  return lack ? why(lack, tools ?? {}) : null;
}

/** Why a set of cases cannot run, or null. Without k6 a run that needs it does nothing at all; without Playwright only the cases that use it fail. */
export function whyNotCases(cases, tools) {
  if (!tools.k6 && cases.some((c) => c.tools?.includes("k6"))) return MISSING.k6;
  return cases.length && cases.every((c) => whyNotCase(c, tools)) ? why("playwright", tools) : null;
}

// ---------------------------------------------------------------- new cases

/** The next free id like the others of a feature: ORD-008 gives ORD-009. */
export function nextId(all, mine, feature = "") {
  const last = [...mine].reverse().map((id) => /^(.*?)(\d+)$/.exec(id)).find(Boolean);
  const prefix = last ? last[1] : `${(feature.replace(/[^A-Za-z]/g, "").slice(0, 3) || "NEW").toUpperCase()}-`;
  const width = last ? last[2].length : 3;
  const used = all.filter((id) => id.startsWith(prefix)).map((id) => Number(id.slice(prefix.length))).filter(Number.isInteger);
  for (let n = Math.max(0, ...used) + 1; ; n++) {
    const id = prefix + String(n).padStart(width, "0");
    if (!all.includes(id)) return id;
  }
}

export function featureFile(name, files) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "cases";
  for (let n = 1; ; n++) {
    const file = `${base}${n > 1 ? `-${n}` : ""}.yaml`;
    if (!files.some((f) => f.replace(/^tests\/cases\//, "") === file)) return file;
  }
}

// ---------------------------------------------------------------- needs

/** Whether `id` needing `other` would go in a circle. */
export function wouldCircle(cases, id, other) {
  const byId = new Map(cases.map((c) => [c.id, c])), seen = new Set(), todo = [other];
  while (todo.length) {
    const x = todo.pop();
    if (x === id) return true;
    if (seen.has(x)) continue;
    seen.add(x);
    todo.push(...(byId.get(x)?.needs ?? []).map((n) => n.case));
  }
  return false;
}

// ---------------------------------------------------------------- the list

/** The rows of the list: a row for each feature, then its cases (unless folded). `query` looks in ids and titles. */
export function listRows(cases, query = "", folded = {}) {
  const q = query.trim().toLowerCase(), groups = new Map();
  for (const c of cases) {
    if (q && !`${c.id} ${c.title}`.toLowerCase().includes(q)) continue;
    if (!groups.has(c.file)) groups.set(c.file, { file: c.file, feature: c.feature, cases: [] });
    groups.get(c.file).cases.push(c);
  }
  const out = [];
  for (const g of groups.values()) {
    const closed = !q && Boolean(folded[g.file]);
    out.push({ key: `feature:${g.file}`, group: true, file: g.file, feature: g.feature, count: g.cases.length, closed });
    if (!closed) for (const c of g.cases) out.push({ key: `case:${c.id}`, group: false, c });
  }
  return out;
}

export const STATUS = { passed: "Passed", failed: "Failed", blocked: "Blocked", error: "Error", running: "Running", none: "Not run" };

// ---------------------------------------------------------------- a run

/** The events of `run --events` so far (whole lines only): how far it is, each case's state, and the end. */
export function readEvents(text) {
  const out = { total: 0, order: [], states: {}, done: 0, current: null, end: null };
  for (const line of String(text).split("\n").slice(0, -1)) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.event === "start") { out.total = e.total; out.order = e.order ?? []; }
    else if (e.event === "case") { out.states[e.id] = e.state; if (e.state === "running") out.current = e.id; }
    else if (e.event === "end") out.end = e;
  }
  out.done = Object.values(out.states).filter((s) => s !== "running").length;
  return out;
}

/** An address as the top bar shows it: ":13000" on this computer, else the host (and port). */
export function shortAddress(url) {
  const m = /^https?:\/\/([^/:]+|\[[^\]]+\])(:\d+)?/.exec(url ?? "");
  if (!m) return "-";
  return ["localhost", "127.0.0.1", "[::1]"].includes(m[1]) ? m[2] ?? m[1] : m[1] + (m[2] ?? "");
}

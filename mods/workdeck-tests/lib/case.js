// For k6 scripts of the tests: one script holds the cases of a feature, and each run calls one of them with its data and sign-in.
// Copied to tests/lib/case.js of a project by `node tests.mjs init`; the runner reads the results back from the console.
import { check } from "k6";

const MARK = "@@TESTS-CASE@@";
export const API = __ENV.TEST_API;
export const APIS = JSON.parse(__ENV.TEST_APIS || "{}");
export const UI = __ENV.TEST_UI;
export const options = { vus: 1, iterations: 1, thresholds: { checks: ["rate==1"] } };

const records = { checks: [], given: {}, at: [] };
/** Where in the script the caller is: the first line of the stack that is not this file, or null. */
const place = () => {
  const frames = String(new Error().stack || "").split("\n").filter((l) => /:\d+:\d+/.test(l) && !/\/lib\/case\.js:/.test(l));
  return frames.length ? frames[0].trim() : null;
};
const plain = (v) => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
/** The same value with its object keys in order, so that key order does not matter. */
const sorted = (v) => (Array.isArray(v) ? v.map(sorted)
  : v !== null && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])]))
    : v);
const same = (a, b) => (a !== null && typeof a === "object") || (b !== null && typeof b === "object")
  ? JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
  : a === b;

/** Checks at one step: expect(1, { status: [r.status, 201], name: [r.json("name"), data.name] }). Returns whether all passed. */
export function expect(step, checks) {
  let all = true;
  for (const [name, [actual, expected]] of Object.entries(checks)) {
    if (expected === undefined) throw new Error(`check "step ${step}: ${name}": the expected value is undefined (a name in data is probably misspelled)`);
    const ok = same(actual, expected);
    records.checks.push({ step, name, actual: plain(actual), expected: plain(expected), ok });
    records.at.push(place());
    check(ok, { [`step ${step}: ${name}`]: () => ok });
    all = all && ok;
  }
  return all;
}

/** Keeps a value for the cases that need this one (their `take`). */
export function give(key, value) {
  records.given[key] = plain(value);
}

/**
 * The cases of a script: { "ORD-001": ({ me, data, given }) => { ... } }. The script's default export is this function;
 * it runs the case named in TEST_CASE_ID and prints what it found. An exception is recorded as an error, not thrown.
 */
export function cases(map) {
  return function run() {
    const id = __ENV.TEST_CASE_ID;
    const data = JSON.parse(__ENV.TEST_DATA || "{}");
    const me = JSON.parse(__ENV.TEST_ME || "{}");
    const given = JSON.parse(__ENV.TEST_GIVEN || "{}");
    let error = null, stack = null;
    if (typeof map[id] !== "function") error = `no case ${id} in this script`;
    else {
      try { map[id]({ me, data, given, id }); } catch (e) { error = String((e && e.message) || e); stack = (e && e.stack) ? String(e.stack) : null; }
    }
    // `at` (where each check stands) and `stack` are for "Where" in the Tests tab; older runners leave them alone.
    console.log(MARK + JSON.stringify({ id, error, stack, checks: records.checks, given: records.given, at: records.at }));
  };
}

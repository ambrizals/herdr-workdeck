// The logic of the Runs view with nothing drawn: what a run says in words, its cases in groups, what to run again, and
// whether the values of a case can be added to its list of values. Tested in runs-model.test.mjs.

export function took(ms) {
  if (ms === null || ms === undefined) return "";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
  return `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`;
}

const pad = (n) => String(n).padStart(2, "0");
/** "14:32" today, else "30 Dec 14:32" (with the year when it is another one). `now` is for the tests. */
export function when(iso, now = new Date()) {
  const d = new Date(iso ?? NaN);
  if (Number.isNaN(d.getTime())) return "-";
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  if (d.toDateString() === now.toDateString()) return time;
  const month = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()];
  return `${d.getDate()} ${month}${d.getFullYear() === now.getFullYear() ? "" : ` ${d.getFullYear()}`} ${time}`;
}

const WORDS = [["failed", "failed"], ["error", "error"], ["blocked", "blocked"], ["passed", "passed"]];
/** "1 failed, 7 blocked, 16 passed": what went wrong first; nothing that is zero. */
export const headline = (counts) => WORDS.filter(([k]) => counts?.[k]).map(([k, w]) => `${counts[k]} ${k === "error" && counts[k] > 1 ? "errors" : w}`).join(", ") || "Nothing ran";

/** The one mark of a run: the worst thing in it. */
export const verdict = (counts) => ["failed", "error", "blocked", "passed"].find((k) => counts?.[k]) ?? "none";

export function countsOf(cases) {
  const out = { passed: 0, failed: 0, blocked: 0, error: 0 };
  for (const c of cases) if (c.status in out) out[c.status]++;
  return out;
}

/** The cases that stopped others: [{ id, blocked: how many }], the most first. */
export function causes(cases) {
  const n = new Map();
  for (const c of cases) if (c.status === "blocked" && c.cause && c.cause !== c.id) n.set(c.cause, (n.get(c.cause) ?? 0) + 1);
  return [...n].map(([id, blocked]) => ({ id, blocked })).sort((a, b) => b.blocked - a.blocked);
}

/** A case of the run by id: among its cases, else among what they needed (a case needed "every time" is only there). */
export function findCase(cases, id) {
  const top = cases.find((c) => c.id === id);
  if (top) return top;
  for (const c of cases) {
    const hit = findCase(c.needs ?? [], id);
    if (hit) return hit;
  }
  return null;
}

export const GROUPS = [["api", "API with k6"], ["ui", "UI with Playwright"]];
/** The cases by kind, the ones that blocked others first. `filter` "bad" leaves the passed ones out (the counts stay). */
export function groups(cases, filter = "all") {
  const first = new Set(causes(cases).map((c) => c.id));
  return GROUPS.map(([type, label]) => {
    const all = cases.filter((c) => c.type === type);
    const shown = all.filter((c) => filter !== "bad" || c.status !== "passed");
    return { type, label, total: all.length, passed: all.filter((c) => c.status === "passed").length, cases: [...shown.filter((c) => first.has(c.id)), ...shown.filter((c) => !first.has(c.id))] };
  }).filter((g) => g.cases.length);
}

/** The case shown first: the one that blocked the most, else the first that did not pass, else the first. */
export function firstCase(cases) {
  const cause = causes(cases)[0]?.id;
  return (cases.find((c) => c.id === cause) ?? cases.find((c) => c.status !== "passed" && c.status !== "blocked") ?? cases.find((c) => c.status !== "passed") ?? cases[0])?.id ?? null;
}

/**
 * The options of `run` that run the same again (without --env): { args, ids } where ids are the cases it is about, or null
 * when none of them is in the files any more. `known` is the cases of the state.
 */
export function againArgs(run, known, onlyBad = false) {
  const there = new Map(known.map((c) => [c.id, c]));
  const s = run.selection;
  if (!onlyBad && s && !s.failed && !s.ids?.length) {
    if (!s.feature) return { args: [], ids: known.map((c) => c.id) };
    const ids = known.filter((c) => c.file.replace(/^.*\//, "").replace(/\.ya?ml$/, "") === s.feature).map((c) => c.id);
    if (ids.length) return { args: ["--feature", s.feature], ids };
  }
  const chosen = !onlyBad && s?.ids?.length ? s.ids : run.cases.filter((c) => !onlyBad || c.status !== "passed").map((c) => c.id);
  const ids = chosen.filter((id) => there.has(id));
  return ids.length ? { args: ["--case", ids.join(",")], ids } : null;
}

// ---------------------------------------------------------------- the list of values

const isRandom = (v) => typeof v === "string" && v.startsWith("random ");
export const randomNames = (edit) => [...new Set([edit?.data, ...(edit?.rows ?? [])].flatMap((m) => Object.entries(m ?? {}).filter(([, v]) => isRandom(v)).map(([k]) => k)))];

/**
 * The case with a row that keeps the values one run made up, or { why } when it cannot be done. `edit`: the case as the
 * file has it now; `ran`: the case (or one of its rows, with `row`) in the run. A case with no rows gets two: one that
 * still makes new values, and the kept one, so it goes on testing new values too.
 */
/** The cases that take a value from case `id`. A case that others take from cannot have rows. */
export const takersOf = (cases, id) => cases.filter((c) => c.id !== id && c.edit?.needs?.some((n) => n.case === id && n.take)).map((c) => c.id);

export function withRow(edit, ran, takers = []) {
  if (!edit) return { why: "The case is not in the files any more" };
  if (ran.type !== edit.type) return { why: "The case changed its type since this run" };
  if (takers.length) return { why: `${takers.join(", ")} ${takers.length === 1 ? "takes a value" : "take values"} from this case, so it cannot have a list of values` };
  const rows = Array.isArray(edit.rows) ? edit.rows : [];
  const from = ran.row ? rows[ran.row - 1] : null;
  if (ran.row && !from) return { why: "The row is not in the case any more" };
  const spec = { ...(edit.data ?? {}), ...(from ?? {}) };
  const names = Object.keys(spec).filter((k) => isRandom(spec[k]));
  if (!names.length) return { why: ran.row ? "This row has no made-up value" : "The case has no made-up value" };
  const values = {};
  for (const k of names) {
    const v = ran.data?.[k];
    if (v === undefined || v === null || String(v).includes("***")) return { why: `The run has no usable value for ${k}` };
    values[k] = v;
  }
  if (rows.length && !from) return { why: "Choose a row of the run" };
  const kept = { ...(from ?? {}), ...values };
  if (rows.some((r) => JSON.stringify(r) === JSON.stringify(kept))) return { why: "These values are in the list already" };
  const next = rows.length ? [...rows, kept] : [Object.fromEntries(names.map((k) => [k, spec[k]])), values];
  return { next: { ...edit, rows: next }, values };
}

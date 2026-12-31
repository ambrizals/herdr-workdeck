// The logic of the Overview with nothing drawn: the four numbers, each feature in short, what needs attention and the
// bars of the last runs. Only what the files and the results say: nothing is shown for what is not known. Tested in
// overview-model.test.mjs.
const STATUSES = ["passed", "failed", "error", "blocked", "running", "none"];
const statusOf = (c, live) => live[c.id] ?? c.last?.status ?? "none";
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

export function tally(cases, live = {}) {
  const out = Object.fromEntries(STATUSES.map((s) => [s, 0]));
  for (const c of cases) out[statusOf(c, live) in out ? statusOf(c, live) : "none"]++;
  return out;
}

/** { total, api, ui, passed, failed, blocked, error, update, unconfirmed } */
export function numbers(cases, live = {}) {
  const n = tally(cases, live);
  return {
    total: cases.length, api: cases.filter((c) => c.type === "api").length, ui: cases.filter((c) => c.type === "ui").length,
    passed: n.passed, failed: n.failed, blocked: n.blocked, error: n.error,
    update: cases.filter((c) => c.confirmation === "changed").length,
    unconfirmed: cases.filter((c) => c.confirmation === "unconfirmed").length,
  };
}

/** The words beside a feature's bar, the worst first. */
function says(n, total) {
  const bad = [n.failed && `${n.failed} failed`, n.error && many(n.error, "error"), n.blocked && `${n.blocked} blocked`].filter(Boolean);
  if (bad.length) return { words: bad.join(", "), tone: n.failed ? "failed" : n.error ? "error" : "blocked" };
  if (n.running) return { words: "Running", tone: "running" };
  if (total && n.passed === total) return { words: "All passed", tone: "passed" };
  return { words: `${n.none} not run`, tone: "none" };
}

/** `features` of the state, each with its cases counted: { feature, file, api, ui, counts, total, words, tone, last }. */
export function featureRows(features, cases, live = {}) {
  return features.map((f) => {
    const mine = cases.filter((c) => c.file === f.file), counts = tally(mine, live);
    const last = mine.map((c) => c.last?.when).filter(Boolean).sort().at(-1) ?? null;
    return {
      feature: f.feature, file: f.file, total: mine.length, counts, last,
      api: mine.filter((c) => c.type === "api").length, ui: mine.filter((c) => c.type === "ui").length, ...says(counts, mine.length),
      // The first case of the feature that failed, for its headline and "Why".
      bad: mine.find((c) => !live[c.id] && (c.last?.status === "failed" || c.last?.status === "error") && c.last.headline)?.id ?? null,
    };
  });
}

function why(c) {
  const k = c.last?.failed_checks?.[0];
  const text = k ? `${k.name}: expected ${k.expected}, got ${k.actual}` : c.last?.message;
  // The first line of "What happened" when the result has it (the same words as on the case).
  return String(c.last?.headline ?? text ?? (c.last?.status === "error" ? "Error" : "Failed")).split("\n")[0].slice(0, 200);
}

/**
 * What needs a look, the worst first: { key, mark, id, title, text, tone } where `id` is the case a click opens. Failed
 * and error cases one by one; blocked ones together under what blocked them; cases changed since their script was
 * confirmed; and, per feature, the cases that never ran.
 */
export function attention(cases) {
  const by = new Map(cases.map((c) => [c.id, c])), out = [];
  for (const status of ["failed", "error"]) {
    for (const c of cases) if (c.last?.status === status) out.push({ key: `${status}:${c.id}`, mark: status, id: c.id, title: c.title, text: why(c), tone: status, why: Boolean(c.last.run) });
  }
  const blocked = new Map();
  for (const c of cases) if (c.last?.status === "blocked") {
    const cause = c.last.cause && c.last.cause !== c.id ? c.last.cause : "";
    blocked.set(cause, [...(blocked.get(cause) ?? []), c]);
  }
  for (const [cause, list] of blocked) {
    const from = by.get(cause), ids = list.map((c) => c.id);
    out.push({
      key: `blocked:${cause}`, mark: "blocked", tone: "blocked", id: from?.id ?? ids[0], title: from?.title ?? list[0].title,
      text: cause ? `Blocks ${many(ids.length, "case")}: ${ids.slice(0, 6).join(", ")}${ids.length > 6 ? "…" : ""}` : `${many(ids.length, "case")} blocked: ${list[0].last.message ?? ids.join(", ")}`,
    });
  }
  for (const c of cases) if (c.confirmation === "changed") out.push({ key: `update:${c.id}`, mark: "update", tone: "update", id: c.id, title: c.title, text: "The case changed after its script was confirmed" });
  const never = new Map();
  for (const c of cases) if (!c.last) never.set(c.file, [...(never.get(c.file) ?? []), c]);
  for (const [file, list] of never) out.push({ key: `never:${file}`, mark: "none", tone: "none", id: list[0].id, title: list[0].title, text: list.length === 1 ? "Never run" : `${list.length} cases in ${list[0].feature} have never been run` });
  return out;
}

/** The last `n` runs, oldest first, as bars: { file, run, passed, bad } with heights from 0 to 1 of the biggest run. */
export function bars(runs, n = 12) {
  const last = (runs ?? []).slice(0, n).reverse();
  const size = (r) => r.counts.passed + r.counts.failed + r.counts.blocked + r.counts.error;
  const most = Math.max(1, ...last.map(size));
  return last.map((r) => ({ file: r.file, run: r, passed: r.counts.passed / most, bad: (size(r) - r.counts.passed) / most }));
}

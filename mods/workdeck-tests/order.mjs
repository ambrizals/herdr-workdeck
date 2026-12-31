// Which cases run and in which order: the chosen ones, with the cases they need placed before them.
import path from "node:path";

/**
 * The cases to run from the options: ids (a list, may be empty), feature (a feature name or a file name), failed (the
 * ids that failed last time). Returns { ids } in file order, or { error } with a plain message.
 */
export function choose(cases, { ids = [], feature, failed } = {}) {
  const known = new Set(cases.map((c) => c.id));
  for (const id of ids) if (!known.has(id)) return { error: `no case ${id} in tests/cases` };
  let pool = cases.map((c) => c.id);
  if (ids.length) pool = pool.filter((id) => ids.includes(id));
  if (failed) pool = pool.filter((id) => failed.includes(id));
  if (feature) {
    const want = feature.toLowerCase();
    const inFeature = (c) => c.feature.toLowerCase() === want || path.basename(c.file, path.extname(c.file)).toLowerCase() === want;
    const featureIds = new Set(cases.filter(inFeature).map((c) => c.id));
    if (!featureIds.size) return { error: `no feature ${feature} in tests/cases` };
    for (const id of ids) if (!featureIds.has(id)) return { error: `case ${id} is not in feature ${feature}` };
    pool = pool.filter((id) => featureIds.has(id));
  }
  return { ids: cases.map((c) => c.id).filter((id) => pool.includes(id)) };
}

/**
 * The order to run in. Each chosen case comes after the cases it needs, and those come after theirs. A case needed with
 * run "once" is listed once, in its place. A case needed with run "every" is not listed: it runs again for each case that
 * needs it (the cases it needs with "once" are listed before it). Returns the ids in run order.
 */
export function order(cases, chosen) {
  const byId = new Map(cases.map((c) => [c.id, c])), edges = (id) => byId.get(id)?.needs ?? [];
  const active = new Set(chosen), queue = [...chosen];
  while (queue.length) {
    const id = queue.pop();
    for (const n of edges(id)) if (!active.has(n.case)) { active.add(n.case); queue.push(n.case); }
  }
  const runOnce = new Set(chosen);
  for (const id of active) for (const n of edges(id)) if (n.run === "once") runOnce.add(n.case);
  const out = [], seen = new Set();
  const visit = (id) => {
    if (seen.has(id)) return;
    seen.add(id);
    for (const n of edges(id)) visit(n.case);
    if (runOnce.has(id)) out.push(id);
  };
  for (const id of chosen) visit(id);
  return out;
}

/** The ids of the cases that did not pass in a finished run (the result object of run.mjs). */
export function failedIn(result) {
  return (result?.cases ?? []).filter((c) => c.status !== "passed").map((c) => c.id);
}

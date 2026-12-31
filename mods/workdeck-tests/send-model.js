// What is sent to an agent about what did not pass, with nothing drawn: the text (short, and pointing to the command
// that explains, so that a small model can follow it), the cases grouped by their first error, the agents to choose
// from, and the words of the mark that stays on a case. Nothing here sends anything. Tested in send-model.test.mjs.
import { errorOf } from "./output-model.js";

export const MODES = { explain: "Explain", fix: "Explain and fix" };
/** Sending the same again sooner than this asks first. */
export const AGAIN_MS = 10 * 60_000;

const one = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const runName = (run) => String(run ?? "").replace(/\.json$/, "");

/** The first error of a case as text: the first error line of its output, else its message's first line, else null. */
export const firstError = (c) => one(c.output?.errors?.[0]?.text ?? String(c.message ?? "").split("\n").find((l) => l.trim()) ?? "") || null;

/** The same first error for every case that has it: without the time in front and without the case's own id. */
export function causeKey(c) {
  const e = firstError(c);
  if (!e) return `${c.status}:${c.id}`;
  return one(e.replace(/^\d\d:\d\d:\d\d /, "").split(c.id).join("<id>").replace(/\(\d+(\.\d+)? ?m?s\)/g, ""));
}

/** A few words for a first error: the request for a failed answer, else what output-model calls the line. */
export function causeWords(key) {
  const answer = /^← (\d{3}) (\w+) (\S+)/.exec(key);
  if (answer) return `${answer[2]} ${answer[3].replace(/^https?:\/\/[^/]+/, "") || "/"} answered ${answer[1]}`;
  const check = /^✕ (.+?): expected (.+), got (.+)$/.exec(key);
  if (check) return `${check[1]} was ${check[3]}, not ${check[2]}`.slice(0, 120);
  const words = errorOf(key)?.words;
  const text = key.replace(/^(warning|error|printed error): /, "");
  // "Error: Error: …" says nothing more: the line already begins with what it is.
  return (words && words !== "An error was printed" && !text.toLowerCase().startsWith(words.toLowerCase()) ? `${words}: ${text}` : text).slice(0, 120);
}

/** The cases that did not pass, grouped by their first error: [{ key, words, cases, same }], the biggest group first. */
export function groupsOf(cases) {
  const by = new Map();
  for (const c of cases) {
    if (c.status === "passed") continue;
    const key = causeKey(c);
    if (!by.has(key)) by.set(key, []);
    by.get(key).push(c);
  }
  return [...by].map(([key, list]) => ({ key, words: firstError(list[0]) ? causeWords(key) : `${list[0].status}, and it did not say why`, cases: list, same: list.length > 1 }))
    .sort((a, b) => b.cases.length - a.cases.length);
}

const ASK = {
  explain: (what) => `Explain why ${what}. Change nothing.`,
  fix: (what, again, many = false) => `Explain why ${what}, then fix the cause and ${again}. Do not change what ${many ? "a case" : "the case"} expects without telling me.`,
};

/**
 * The text for an agent. `o`: { mode ("explain" | "fix"), command (how Tests is called, such as sh "/…/tests.sh"),
 * folder (the project), run (file of the run), environment, and one of:
 *   cases: [{ id, title, headline }]   one case, or several (then `groups` from groupsOf says which belong together)
 *   step: { name, headline }           a startup step that did not start
 *   ended: { headline }                a run that ended early }.
 * It holds names, ids, paths and what Tests saw (already with dots for secrets): never a value read from anywhere else.
 */
export function sentText(o) {
  const run = runName(o.run), at = run ? ` --run ${run}` : "", cmd = o.command, lines = [];
  const where = o.folder ? ["", `Run these in ${o.folder} .`] : [];
  if (o.step) {
    const out = `${cmd} startup output "${o.step.name}" --env ${o.environment ?? "local"} --lines 200`;
    lines.push(o.mode === "fix"
      ? `Explain why the startup step "${o.step.name}" of the tests did not start, then fix the cause and tell me what you changed. Do not start or stop the app yourself: I start it again in Tests.`
      : `Explain why the startup step "${o.step.name}" of the tests did not start. Change nothing.`);
    lines.push("", `Tests saw:  ${one(o.step.headline)}`);
    if (run) lines.push(`Details:    ${cmd} why${at}`);
    lines.push(`Output:     ${out}`, ...where);
    return lines.join("\n");
  }
  if (o.ended) {
    lines.push(ASK[o.mode]("the test run ended early", "run the tests again"), "", `Tests saw:  ${one(o.ended.headline)}`, `Details:    ${cmd} why${at}`, `Output:     ${cmd} why${at} --output`, ...where);
    return lines.join("\n");
  }
  const cases = o.cases ?? [];
  if (cases.length === 1) {
    const c = cases[0];
    lines.push(ASK[o.mode](`the test case ${c.id}${c.title ? ` "${one(c.title)}"` : ""} did not pass`, "run the case again"), "");
    if (c.headline) lines.push(`Tests saw:  ${one(c.headline)}`);
    lines.push(`Details:    ${cmd} why ${c.id}${at}`, `Output:     ${cmd} why ${c.id}${at} --output`);
    if (o.mode === "fix") lines.push(`Run again:  ${cmd} run --case ${c.id}${o.environment && o.environment !== "local" ? ` --env ${o.environment}` : ""}`);
    lines.push(...where);
    return lines.join("\n");
  }
  lines.push(ASK[o.mode](`these ${cases.length} test cases did not pass`, "run them again", true), "");
  const groups = o.groups ?? cases.map((c) => ({ words: c.headline ?? "", cases: [c], same: false }));
  groups.forEach((g, i) => lines.push(`${i + 1}. ${g.cases.map((c) => c.id).join(", ")}${g.same ? " (the same first error)" : ""}: ${one(g.words)}`));
  lines.push("", `Details for each:  ${cmd} why <ID>${at}`, `Output for each:   ${cmd} why <ID>${at} --output`);
  if (o.mode === "fix") lines.push(`Run again:         ${cmd} run --case ${cases.map((c) => c.id).join(",")}${o.environment && o.environment !== "local" ? ` --env ${o.environment}` : ""}`);
  lines.push(...where);
  return lines.join("\n");
}

/** The agents to choose from: those of this computer, the ones of this space first: [{ address, pane, tab, name, sub, here }]. */
export function agentRows(agents, space) {
  const near = (agents ?? []).filter((a) => !String(a.address).includes("/"));
  const status = { working: "working now", blocked: "asks you something", done: "waiting for you", idle: "waiting for you" };
  return [...near.filter((a) => a.space === space), ...near.filter((a) => a.space !== space)].map((a) => ({
    address: a.address, pane: a.pane, tab: a.tab, here: a.space === space,
    name: a.pane_name || (a.title !== a.address && a.title) || a.tab_name || a.program?.name || a.address,
    tab_name: a.tab_name || a.pane_name || a.title || "", program: a.program?.name ?? a.app ?? "Agent",
    sub: [a.program?.name ?? a.app, status[a.status] ?? a.status, a.space === space ? null : a.space_name].filter(Boolean).join("  ·  "),
    blocked: a.status === "blocked",
  }));
}

/** The newest mark that has this id ("ORD-006", "step:Backend" or "run"), or null. `marks` are newest first. */
export const markOf = (marks, id, run = null) => (marks ?? []).find((m) => m.ids.includes(id) && (!run || !m.run || m.run === run || id.startsWith("step:"))) ?? null;

/** "2 min ago" when the mark is fresh enough that sending again should ask first, else null. */
export function sentJustNow(mark, now = Date.now()) {
  const ms = mark ? now - Date.parse(mark.at) : NaN;
  if (!(ms >= 0 && ms < AGAIN_MS)) return null;
  const min = Math.floor(ms / 60_000);
  return min < 1 ? "less than a minute ago" : `${min} min ago`;
}

/** The two lines of a mark: { title, sub }. `when`: words for a moment. */
export function markWords(mark, when) {
  const a = mark.agent;
  return {
    title: a ? `Sent to ${a.tab_name || a.name || "an agent"}` : "Copied for an agent",
    sub: [a?.program || null, a?.fresh ? "a new tab" : null, MODES[mark.mode], when(mark.at)].filter(Boolean).join("  ·  "),
  };
}

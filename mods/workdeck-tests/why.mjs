// `tests why`: the explanation of a case that did not pass, in words, for a person or an agent in a terminal. It reads
// the run's file and the output kept beside it, and says what the Tests tab says (why-model.js). It runs nothing and
// reads no secret: what it prints was hidden when the run was saved.
import path from "node:path";
import { CONFIG, loadProject } from "./config.mjs";
import fs from "node:fs";
import { readOutput } from "./output.mjs";
import { defaultDataDir, readRun } from "./results.mjs";
import { RUN_FILE, runNames } from "./runs.mjs";
import { failure } from "./startup-model.js";
import { explain, explainEnded, explainStep, whyLines } from "./why-model.js";
import { findCase, when } from "./runs-model.js";

const LOOK_BACK = 60;

/** For each id, the newest run before `file` in which it passed: Map id -> { file, started }. At most 60 runs are read. */
export function passedBefore(dataDir, file, ids) {
  const out = new Map(), want = new Set(ids);
  if (!want.size) return out;
  const older = runNames(dataDir).filter((f) => f < file).slice(0, LOOK_BACK);
  for (const f of older) {
    if (out.size >= want.size) break;
    let r;
    try { r = JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8")); } catch { continue; }
    for (const c of r.cases ?? []) if (want.has(c.id) && !out.has(c.id) && c.status === "passed") out.set(c.id, { file: f, started: r.started ?? null });
  }
  return out;
}

/** What explain() needs to know beside the case: the run's environment and addresses, and whether it has startup steps. */
export function contextOf(root, run) {
  let startup;
  try { startup = fs.existsSync(path.join(root, CONFIG)) ? (loadProject(root).config.environments[run.environment]?.start ?? []).length > 0 : undefined; } catch { startup = undefined; }
  return { environment: run.environment, api: run.addresses?.api ?? null, ui: run.addresses?.ui ?? null, startup, cases: run.cases ?? [] };
}

/** How many cases of the run stopped at the same sign-in as `c`. */
const sameSignIn = (run, c) => { const name = /sign-in (\S+?)(?::| answered| did not| needs)/.exec(c.message ?? "")?.[1]; return name ? (run.cases ?? []).filter((x) => String(x.message ?? "").includes(`sign-in ${name}`)).length : 0; };

/** One case of a run, explained (null when it passed). */
export function explainIn(root, dataDir, file, run, c) {
  const before = c.status === "passed" ? null : passedBefore(dataDir, file, [c.id]).get(c.id) ?? null;
  return explain(c, { ...contextOf(root, run), needs: sameSignIn(run, c), before });
}

/** The run as a whole, when it has no case to explain: it did not begin, or it ended early. null otherwise. */
export function explainRun(run) {
  if (run.not_begun) {
    const s = (run.startup?.steps ?? []).find((x) => x.state === "failed") ?? { name: run.not_begun.step ?? "A step", message: run.not_begun.message };
    const steps = run.startup?.steps ?? [], after = steps.slice(steps.indexOf(s) + 1).filter((x) => x.state === "off" || x.state === "waiting").map((x) => x.name);
    return { step: s.name, ...explainStep(s, failure(s, after), run.not_begun.cases ?? 0) };
  }
  const e = run.stopped ?? run.ended_early;
  return e ? explainEnded(e) : null;
}

const flat = (x) => [x.headline, x.sentence, "", `Kind         ${x.words}`, x.about ? `About        ${x.about}` : null, x.try ? `Try          ${x.try}` : null].filter((l) => l !== null);

/** The command. `o`: { id, run, output, json, data }; `command`: how this is called, for the hint about --output. */
export function whyCommand(root, o, here, command = "tests") {
  const dataDir = o.data ?? defaultDataDir(here, root);
  let file, run;
  try {
    const ref = o.run ?? runNames(dataDir)[0];
    if (!ref) return { code: 2, lines: ["No run yet: there is nothing to explain."] };
    const r = readRun(dataDir, ref);
    if (!RUN_FILE.test(path.basename(r.file))) throw new Error(`"${ref}" is not a run`);
    file = path.basename(r.file); run = r.result;
  } catch (e) { return { code: 2, lines: [e.message] }; }
  const name = file.replace(/\.json$/, ""), said = when(run.started);
  const say = (obj, lines, code = 0) => ({ code, lines: o.json ? [JSON.stringify(obj, null, 2)] : lines });
  const textOf = (output) => { const t = readOutput(dataDir, output?.file).text; return t.endsWith("\n") ? t.slice(0, -1) : t; };

  if (!o.id) {
    const whole = explainRun(run);
    if (o.output) { try { return { code: 0, lines: [textOf(run.output)] }; } catch (e) { return { code: 2, lines: [`${name}: ${e.message}.`] }; } }
    if (whole) {
      const more = whole.step ? [`Its output:  ${command} startup output "${whole.step}" --env ${run.environment} --lines 200`] : run.output?.lines ? [`All ${run.output.lines} lines:  ${command} why --run ${name} --output`] : [];
      return say({ run: file, started: run.started, environment: run.environment, ...whole, output: run.output ?? null }, [`Run ${name} (${said})`, "", ...flat(whole), "", ...more]);
    }
    const bad = (run.cases ?? []).filter((c) => c.status !== "passed");
    const rows = bad.map((c) => ({ id: c.id, title: c.title, status: c.status, ...pick(explainIn(root, dataDir, file, run, c)) }));
    if (!bad.length) return say({ run: file, started: run.started, cases: [] }, [`Run ${name} (${said}): every case passed.`]);
    const width = Math.max(...bad.map((c) => c.id.length));
    return say({ run: file, started: run.started, environment: run.environment, cases: rows }, [
      `Run ${name} (${said}): ${bad.length} of ${run.cases.length} did not pass.`, "",
      ...rows.flatMap((r) => [`${r.id.padEnd(width)}  ${r.status.padEnd(7)}  ${r.headline}`]), "",
      `Each one:  ${command} why <ID> --run ${name}`,
    ]);
  }

  const c = findCase(run.cases ?? [], o.id);
  if (!c) return { code: 2, lines: [`No case ${o.id} in the run ${name}.${run.cases?.length ? ` It has: ${run.cases.map((x) => x.id).join(", ")}.` : ""}`] };
  if (o.output) { try { return { code: 0, lines: [textOf(c.output)] }; } catch (e) { return { code: 2, lines: [`${o.id}: ${e.message}.`] }; } }
  const x = explainIn(root, dataDir, file, run, c);
  if (o.json) {
    const bad = (c.checks ?? []).filter((k) => k.ok === false).map(({ step, name: n, expected, actual, row }) => ({ step: step ?? null, name: n, expected, actual, ...(row ? { row } : {}) }));
    return say({ id: c.id, title: c.title, type: c.type, status: c.status, run: file, started: run.started, environment: run.environment, duration_ms: c.duration_ms ?? null, ...pick(x), failed_checks: bad,
      failed_requests: c.evidence?.failed_requests ?? [], console_errors: c.evidence?.console_errors ?? [], output: c.output ?? null }, []);
  }
  return { code: 0, lines: whyLines(c, x, { run: file, when: said, command }) };
}

const pick = (x) => (x ? { kind: x.kind, kind_words: x.words, headline: x.headline, sentence: x.sentence, about: x.about, try: x.try, where: x.where, before: x.before } : { kind: null, headline: null });

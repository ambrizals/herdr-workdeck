// The logic of the Startup view with nothing drawn: a step as the form edits it and as the file has it, the words of a
// state, what a failed step says, what the person is asked to allow, and the events of a start. Tested in
// startup-model.test.mjs.

export const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/;
export const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);

/** A step of the file as the form holds it. */
export function fromFile(s = {}) {
  const ready = String(s.ready ?? ""), port = /^port\s+(\d+)$/.exec(ready), text = /^text\s+(.+)$/.exec(ready);
  return {
    name: String(s.name ?? ""), kind: s.task !== undefined && s.service === undefined ? "task" : "service", command: String(s.service ?? s.task ?? ""), in: String(s.in ?? ""),
    ready: port ? "port" : text ? "text" : "http", address: port || text ? "" : ready, port: port ? port[1] : "", text: text ? text[1] : "",
    wait: String(s.wait ?? 60), api: s.for !== "ui", ui: s.for !== "api", env: s.env ?? {},
  };
}

/** The form back as a step of the file. What is the default is left out. */
export function toFile(d) {
  const wait = Number(d.wait);
  return {
    name: d.name.trim(), [d.kind]: d.command.trim(), ...(d.in.trim() && d.in.trim() !== "." ? { in: d.in.trim().replace(/^\.\//, "").replace(/\/+$/, "") } : {}),
    ...(Object.keys(d.env ?? {}).length ? { env: d.env } : {}),
    ...(d.kind === "service" ? { ready: d.ready === "port" ? `port ${d.port.trim()}` : d.ready === "text" ? `text ${d.text.trim()}` : d.address.trim() } : {}),
    ...(wait !== 60 ? { wait } : {}), ...(d.api && d.ui ? {} : { for: d.api ? "api" : "ui" }),
  };
}

/** What is wrong with the form, in words; `others`: the names of the other steps. */
export function draftProblems(d, others = []) {
  const out = [];
  if (!NAME.test(d.name.trim())) out.push("Name: letters, digits, spaces and . _ - only, starting with a letter or digit, at most 40 characters.");
  else if (others.includes(d.name.trim())) out.push(`Another step is already called ${d.name.trim()}.`);
  if (!d.command.trim()) out.push("Command: write what to run.");
  if (/^(\/|~)|(^|\/)\.\.(\/|$)/.test(d.in.trim())) out.push("Folder: a folder inside the project, such as backend.");
  if (d.kind === "service") {
    if (d.ready === "http" && !/^https?:\/\/[^\s/]+/.test(d.address.trim())) out.push("Address: an address such as http://localhost:8080/health.");
    if (d.ready === "port" && !(/^\d+$/.test(d.port.trim()) && Number(d.port) >= 1 && Number(d.port) <= 65535)) out.push("Port: a number from 1 to 65535.");
    if (d.ready === "text" && !d.text.trim()) out.push("Text: the words that appear in its output when it is ready.");
  }
  if (!(/^\d+$/.test(String(d.wait).trim()) && Number(d.wait) >= 1 && Number(d.wait) <= 3600)) out.push("Wait at most: seconds, from 1 to 3600.");
  if (!d.api && !d.ui) out.push("Needed for: choose API cases, UI cases or both.");
  return out;
}

export const sameStep = (a, b) => JSON.stringify(toFile(a)) === JSON.stringify(toFile(b));

/** The list with the step at `i` moved up (-1) or down (1). */
export function moved(list, i, by) {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const out = [...list];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

const secs = (n) => `${n} s`;
const clock = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };

/** What a card says about a step: { tone, words, extra }. tone: ok, run, was, fail, ask, dim. `now` in ms. */
export function stateWords(s, now = Date.now()) {
  const st = s.state;
  if (st === "running") return { tone: "ok", words: "Running", extra: s.seconds != null ? `ready in ${secs(s.seconds)}` : null };
  if (st === "finished") return { tone: "ok", words: "Finished", extra: s.seconds != null ? secs(s.seconds) : null };
  if (st === "starting") return { tone: "run", words: "Starting", extra: s.since ? `${Math.max(0, Math.floor((now - s.since) / 1000))} s${s.wait ? ` of ${secs(s.wait)}` : ""}` : null };
  if (st === "waiting") return { tone: "dim", words: "Waiting", extra: null };
  if (st === "was_running") return { tone: "was", words: "Was running", extra: s.message ?? null };
  if (st === "failed") return { tone: "fail", words: "Did not start", extra: null };
  if (st === "not_needed") return { tone: "dim", words: "Not needed", extra: null };
  if (st === "not_allowed") return { tone: "ask", words: "Needs your permission", extra: s.changed ? "it has changed" : null };
  return { tone: "dim", words: "Not started", extra: s.message ?? null };
}

export const sinceWords = (s) => (s.state === "running" && s.since ? `since ${clock(s.since)}` : null);

/** What a step that did not start says: { title, why, actions: ["again" | "edit" | "wait" | "output"] }. */
export function failure(s, after = []) {
  const rest = after.length ? ` ${andList(after)} ${after.length === 1 ? "was" : "were"} not started.` : "";
  const m = cap(s.message ?? "It did not start") + ".";
  if (s.why === "ended") return { title: `${s.name} ended too early`, why: `It ${s.message}, before it was ready.${rest}`, actions: ["edit", "again"] };
  if (s.why === "late" && s.kind === "service") return { title: `${s.name} is not ready`, why: `It was started, but ${s.message}.${rest}`, actions: ["wait", "edit"] };
  if (s.why === "port") return { title: `Port ${s.port} is used by something else`, why: `${s.program ? `A program called "${s.program}"` : "Another program"} has it and does not pass the check. Tests leaves it alone.${rest}`, actions: ["edit", "again"] };
  if (s.why === "task" || s.why === "late") return { title: `${s.name} did not finish`, why: `${s.why === "late" ? m : `The command ${s.message}.`}${rest}`, actions: ["output", "again"] };
  return { title: `${s.name} did not start`, why: `${m}${rest}`, actions: ["edit", "again"] };
}

export function andList(names) {
  return names.length <= 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/**
 * A command as it is, on one line: a character that could hide something (a line break, a control or invisible
 * character, one that turns the direction of the text) is written as its code.
 */
export function plain(text) {
  return String(text).replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u061c\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff\ufff9-\ufffb]/g, (c) => {
    const n = c.codePointAt(0);
    return c === "\n" ? "\\n" : c === "\t" ? "\\t" : c === "\r" ? "\\r" : n < 256 ? `\\x${n.toString(16).padStart(2, "0")}` : `\\u${n.toString(16).padStart(4, "0")}`;
  });
}

export const envWords = (env) => Object.entries(env ?? {}).map(([k, v]) => `${k}=${v}`).join("  ");

/** The lines of the question for one step: { name, folder, lines: [{ text, sign }] }; with `was`, what changed. */
export function askLines(s) {
  const now = [plain(s.command), ...(Object.keys(s.env ?? {}).length ? [plain(`env ${envWords(s.env)}`)] : [])];
  const folder = s.in ? plain(s.in) : "./";
  if (!s.was) return { name: s.name, folder, lines: now.map((text) => ({ text, sign: "" })) };
  const old = [plain(s.was.command), ...(Object.keys(s.was.env ?? {}).length ? [plain(`env ${envWords(s.was.env)}`)] : [])];
  if ((s.was.in ?? "") !== (s.in ?? "")) { old.push(`in ${s.was.in ? plain(s.was.in) : "./"}`); now.push(`in ${folder}`); }
  if (s.was.kind !== s.kind) { old.push(`a ${s.was.kind}`); now.push(`a ${s.kind}`); }
  const lines = [...old.filter((l) => !now.includes(l)).map((text) => ({ text, sign: "-" })), ...now.filter((l) => !old.includes(l)).map((text) => ({ text, sign: "+" }))];
  return { name: s.name, folder, lines: lines.length ? lines : now.map((text) => ({ text, sign: "" })) };
}

/** What is sent to be remembered: exactly what was shown. */
export const shownSteps = (steps) => steps.map((s) => ({ name: s.name, kind: s.kind, command: s.command, in: s.in ?? "", env: s.env ?? {} }));

/** The last word about startup in the events of a run or a start: { steps, end } (null when it said nothing). */
export function readStartup(text) {
  let steps = null, end = null;
  for (const line of String(text).split("\n")) {
    if (!line.includes('"event":"startup"') && !line.includes('"event":"end"')) continue;
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    if (e.event === "startup") steps = e.steps; else if (e.event === "end") end = e;
  }
  return { steps, end };
}

/** "3 of 4": how many of the needed steps are ready. */
export function progress(steps) {
  const needed = steps.filter((s) => s.state !== "not_needed");
  return { ready: needed.filter((s) => ["running", "finished", "was_running"].includes(s.state)).length, of: needed.length };
}

/**
 * The bars of "Getting ready": for each step where its bar starts and how long it is, as parts of the whole (0 to 1).
 * A step that was running is a dot at the start; one that waits has no bar.
 */
export function bars(steps, now = Date.now()) {
  const len = (s) => (s.state === "starting" ? Math.max(0.5, (now - (s.since ?? now)) / 1000) : ["running", "finished"].includes(s.state) ? Math.max(0.3, s.seconds ?? 0.3) : s.state === "failed" ? Math.max(0.5, s.seconds ?? 0.5) : 0);
  const total = Math.max(1, steps.reduce((n, s) => n + len(s), 0));
  let at = 0;
  return steps.map((s) => {
    const l = len(s), bar = { name: s.name, from: at / total, size: l / total, dot: s.state === "was_running" };
    at += l;
    return bar;
  });
}

/** The first free name like `base`: "Step", "Step 2", ... */
export function freeName(base, names) {
  for (let i = 1; ; i++) { const n = i === 1 ? base : `${base} ${i}`; if (!names.includes(n)) return n; }
}

/** A found command as a step of the file. */
export const foundStep = (c) => ({ name: c.name, [c.kind]: c.command, ...(c.in ? { in: c.in } : {}), ...(c.kind === "service" ? { ready: c.ready ?? "" } : {}), ...(c.for ? { for: c.for } : {}) });

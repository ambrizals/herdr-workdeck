// Writes the startup steps of one environment into tests/config.yaml, for the Startup view. Only the lines of
// `after_run` and `start` of that environment change; comments, the other environments and the sign-ins stay byte for
// byte. The new text is read back and checked first. config.local.yaml is never written.
import fs from "node:fs";
import path from "node:path";
import { CONFIG, loadProject } from "./config.mjs";
import { canonical } from "./fingerprint.mjs";
import { childIndent, joinLines, keyAt, norm, patchMap, sha, splitLines } from "./save.mjs";
import { parse } from "./yaml.mjs";

const same = (a, b) => JSON.stringify(canonical(norm(a) ?? null)) === JSON.stringify(canonical(norm(b) ?? null));
const bad = (reason, ...messages) => ({ ok: false, reason, messages });
const ORDER = ["name", "service", "task", "in", "env", "ready", "wait", "for"];

/** A step as the file has it: only the known settings, in one order, nothing empty. */
export function fileStep(s) {
  const out = {};
  for (const k of ORDER) {
    const v = s?.[k];
    if (v === undefined || v === null || v === "" || (k === "env" && !Object.keys(v).length)) continue;
    out[k] = v;
  }
  return out;
}

/** The steps of an environment as tests/config.yaml alone has them (no local file, no defaults), with the file's sha. */
export function sharedSteps(root, envName) {
  let text = "";
  try { text = fs.readFileSync(path.join(root, CONFIG), "utf8"); } catch { /* no file */ }
  let doc = null;
  try { doc = parse(text); } catch { /* the problems list says why */ }
  const e = doc?.environments?.[envName];
  return { seen: sha(text), steps: Array.isArray(e?.start) ? e.start : [], after_run: e?.after_run ?? null };
}

/** { environment, seen, steps, after_run } -> { ok, sha, messages } or { ok: false, reason, messages }, as save.mjs answers. */
export function saveStartup({ root, environment, seen, steps, after_run }) {
  const target = path.join(root, CONFIG);
  if (!fs.existsSync(target) || fs.lstatSync(target).isSymbolicLink()) return bad("missing", `${CONFIG} is not a plain file here`);
  const text = fs.readFileSync(target, "utf8");
  if (sha(text) !== seen) return bad("changed", `${CONFIG} was changed on disk since it was read; load it again`);
  if (!Array.isArray(steps)) return bad("invalid", "steps must be a list");
  let doc;
  try { doc = parse(text); } catch (e) { return bad("invalid", e.message); }
  const old = doc?.environments?.[environment];
  if (!old || typeof old !== "object") return bad("missing", `no environment ${environment} in ${CONFIG}`);
  const next = { ...old };
  delete next.start;
  delete next.after_run;
  const list = steps.map(fileStep);
  // Without steps there is nothing to keep or stop: the file is as it was before any.
  if (list.length) {
    if (after_run ?? old.after_run) next.after_run = after_run ?? old.after_run;
    next.start = list;
  }
  const lines = splitLines(text);
  const top = lines.findIndex((l) => /^environments:\s*(#.*)?$/.test(l.body));
  const indentOf = (b) => b.length - b.trimStart().length, quiet = (b) => b.trim() === "" || b.trimStart().startsWith("#");
  if (top < 0) return bad("invalid", `${CONFIG} has no "environments:" line of its own; it is not written here`);
  const ci = childIndent(lines.slice(top + 1), 2);
  let at = -1, end = lines.length;
  for (let i = top + 1; i < lines.length; i++) {
    const b = lines[i].body;
    if (quiet(b)) continue;
    if (at < 0 && keyAt(b, ci) === environment && /^[^:]+:\s*(#.*)?$/.test(b.trim())) { at = i; continue; }
    if (at >= 0 && indentOf(b) <= ci) { end = i; break; }
    if (at < 0 && indentOf(b) < ci) break;
  }
  if (at < 0) return bad("invalid", `the lines of ${environment} were not found in ${CONFIG}; it is not written here`);
  while (end - 1 > at && quiet(lines[end - 1].body)) end--;
  const block = lines.slice(at + 1, end), messages = [];
  let patched;
  try { patched = patchMap(block, childIndent(block, ci + 2), old, norm(next), messages); } catch (e) { return bad("invalid", e.message); }
  const newText = joinLines([...lines.slice(0, at + 1), ...patched, ...lines.slice(end)], text);
  let read;
  try { read = parse(newText); } catch (e) { return bad("invalid", e.message); }
  const rest = (d) => ({ ...d, environments: { ...d.environments, [environment]: null } });
  if (!same(read?.environments?.[environment], next) || !same(rest(read), rest(doc))) return bad("invalid", "the file would not read back as asked; it is not written");
  const key = (p) => `${p.file}\n${p.message}`;
  const before = new Set(loadProject(root).problems.map(key));
  const fresh = loadProject(root, { texts: { [CONFIG]: newText } }).problems.filter((p) => !before.has(key(p))).map((p) => `${p.file}: ${p.message}`);
  if (fresh.length) return bad("invalid", ...fresh);
  if (newText !== text) {
    const tmp = path.join(path.dirname(target), `.config.yaml.${process.pid}.${Date.now()}.tmp`);
    fs.writeFileSync(tmp, newText, { mode: fs.statSync(target).mode & 0o777 });
    fs.renameSync(tmp, target);
  }
  return { ok: true, sha: sha(newText), messages };
}

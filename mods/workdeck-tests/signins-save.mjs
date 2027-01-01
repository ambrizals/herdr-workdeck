// The sign-ins of tests/config.yaml, for the Sign-ins view: the list with the cases that use each, writing one
// sign-in, and choosing which cases use it. Only the lines that change are written; comments, the environments and the
// other sign-ins stay byte for byte. The new text is read back and checked first. config.local.yaml is never written.
import fs from "node:fs";
import path from "node:path";
import { CONFIG, LOCAL, loadProject } from "./config.mjs";
import { canonical } from "./fingerprint.mjs";
import { joinLines, norm, patchMap, saveCase, sha, splitLines } from "./save.mjs";
import { parse } from "./yaml.mjs";

export const SIGN_NAME = /^[A-Za-z_][A-Za-z0-9_-]{0,39}$/;
const ORDER = ["request", "body", "take", "send", "ui_case"];
// Where signed_in_as goes in a case that has none yet: after the last of these that the case has.
const BEFORE = ["id", "title", "description", "type", "script"];

const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const same = (a, b) => JSON.stringify(canonical(norm(a) ?? null)) === JSON.stringify(canonical(norm(b) ?? null));
const bad = (reason, ...messages) => ({ ok: false, reason, messages });
const readText = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return ""; } };
const readDoc = (text) => { try { return parse(text) ?? {}; } catch { return null; } };

/** A sign-in as the file has it: only the known settings, in one order, nothing empty. */
export function fileSignIn(s) {
  const out = {};
  for (const k of ORDER) {
    const v = s?.[k];
    if (v === undefined || v === null || v === "" || (isMap(v) && !Object.keys(v).length)) continue;
    out[k] = v;
  }
  return out;
}

/**
 * Every sign-in with the cases that use it: { ok, seen, files, sign_ins: [{ name, edit, shown, local, secrets, cases }],
 * nobody }. `edit` is the sign-in as tests/config.yaml alone has it (null when only config.local.yaml has it), `shown`
 * what a run uses, `local` whether config.local.yaml changes it. `files` has the sha of each case file, to send back.
 */
export function listSignIns(root) {
  const text = readText(path.join(root, CONFIG));
  const shared = readDoc(text)?.sign_ins, local = readDoc(readText(path.join(root, LOCAL)))?.sign_ins;
  const project = loadProject(root), signs = project.config.sign_ins;
  const row = (c) => ({ id: c.id, title: c.title, type: c.type, login: c.login, file: c.file });
  const files = {};
  for (const c of project.cases) if (!(c.file in files)) files[c.file] = sha(readText(path.join(root, c.file)));
  return {
    ok: true, seen: sha(text), files,
    sign_ins: Object.entries(signs).map(([name, s]) => ({
      name, edit: isMap(shared) && isMap(shared[name]) ? shared[name] : null,
      shown: fileSignIn(s), local: isMap(local) && Object.hasOwn(local, name), secrets: s.secrets ?? [],
      cases: project.cases.filter((c) => c.signed_in_as === name).map(row),
    })),
    nobody: project.cases.filter((c) => !c.signed_in_as).map(row),
  };
}

/**
 * Writes one sign-in into tests/config.yaml. `was`: its name until now (null for a new one); `next`: the sign-in, or
 * null to remove it. A sign-in that cases use keeps its name and cannot be removed: choose other cases first.
 * Returns { ok, sha, messages } or { ok: false, reason, messages }, as save.mjs answers.
 */
export function saveSignIn({ root, seen, name, was = null, next }) {
  const target = path.join(root, CONFIG);
  if (!fs.existsSync(target) || fs.lstatSync(target).isSymbolicLink()) return bad("missing", `${CONFIG} is not a plain file here`);
  const text = fs.readFileSync(target, "utf8");
  if (sha(text) !== seen) return bad("changed", `${CONFIG} was changed on disk since it was read; load it again`);
  let doc;
  try { doc = parse(text) ?? {}; } catch (e) { return bad("invalid", e.message); }
  if (!isMap(doc)) return bad("invalid", `${CONFIG} is not a map of names and values; it is not written here`);
  if (doc.sign_ins !== undefined && doc.sign_ins !== null && !isMap(doc.sign_ins)) return bad("invalid", "sign_ins: must be a map of name to sign-in");
  const old = doc.sign_ins ?? {};
  const from = was ?? name;
  if (typeof from !== "string" || (was !== null && !Object.hasOwn(old, was))) return bad("missing", `no sign-in ${from} in ${CONFIG}`);
  const users = loadProject(root).cases.filter((c) => c.signed_in_as === from).map((c) => c.id);
  const count = `${users.length} case${users.length === 1 ? " uses" : "s use"} it`;
  let signs;
  if (next === null || next === undefined) {
    if (!Object.hasOwn(old, from)) return bad("missing", `no sign-in ${from} in ${CONFIG}`);
    if (users.length) return bad("invalid", `${from} is not removed: ${count} (${users.slice(0, 6).join(", ")}${users.length > 6 ? ", …" : ""}). Choose another sign-in for ${users.length === 1 ? "it" : "them"} first.`);
    signs = Object.fromEntries(Object.entries(old).filter(([k]) => k !== from));
  } else {
    if (typeof name !== "string" || !SIGN_NAME.test(name)) return bad("invalid", "the name of a sign-in: letters, digits, - and _ only, starting with a letter, at most 40 characters");
    if (!isMap(next)) return bad("invalid", "a sign-in must be a map");
    if (name !== was && Object.hasOwn(old, name)) return bad("invalid", `there is already a sign-in called ${name}`);
    if (was !== null && name !== was && users.length) return bad("invalid", `${was} keeps its name: ${count}`);
    const value = fileSignIn(next);
    if (!Object.keys(value).length) return bad("invalid", `sign-in ${name}: needs at least one of request, send or ui_case`);
    signs = was === null ? { ...old, [name]: value } : Object.fromEntries(Object.entries(old).map(([k, v]) => (k === was ? [name, value] : [k, v])));
  }
  const nextDoc = { ...doc };
  if (Object.keys(signs).length) nextDoc.sign_ins = signs; else delete nextDoc.sign_ins;
  const messages = [];
  let patched;
  try { patched = patchMap(splitLines(text), 0, doc, norm(nextDoc), messages); } catch (e) { return bad("invalid", e.message); }
  const newText = joinLines(patched, text);
  let read;
  try { read = parse(newText) ?? {}; } catch (e) { return bad("invalid", e.message); }
  const rest = (d) => ({ ...d, sign_ins: null });
  if (!same(read.sign_ins ?? {}, signs) || !same(rest(read), rest(doc))) return bad("invalid", "the file would not read back as asked; it is not written");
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

/** The case with signed_in_as set, in the place the editor gives it; its other lines keep their order. */
function signedAs(raw, name) {
  if (Object.hasOwn(raw, "signed_in_as")) return { ...raw, signed_in_as: name };
  const keys = Object.keys(raw);
  const at = Math.max(-1, ...BEFORE.map((k) => keys.indexOf(k)));
  return Object.fromEntries([...keys.slice(0, at + 1).map((k) => [k, raw[k]]), ["signed_in_as", name], ...keys.slice(at + 1).map((k) => [k, raw[k]])]);
}

/**
 * Chooses which cases use a sign-in: `use` (ids that sign in as `name` from now on, whatever they used before) and
 * `drop` (ids that sign in as nobody); `fresh`: those of `use` that get `login: fresh` (a case put back as it was). `seen`: the sha of each case file as it was read. Each case is saved as a case
 * is (save.mjs), one after the other; the first that cannot be saved stops it, and `done` says which were.
 * Returns { ok, done, files, messages } or { ok: false, reason, messages, done }.
 */
export function useSignIn({ root, name, use = [], drop = [], fresh = [], seen = {} }) {
  const project = loadProject(root), signs = project.config.sign_ins;
  if (!Array.isArray(use) || !Array.isArray(drop) || !isMap(seen)) return { ...bad("invalid", "use and drop must be lists of case ids, and seen a map of file to sha"), done: [] };
  if (use.length && !(typeof name === "string" && Object.hasOwn(signs, name))) return { ...bad("missing", `no sign-in ${name} in ${CONFIG}`), done: [] };
  const byId = new Map(project.cases.map((c) => [c.id, c]));
  const todo = [...use.map((id) => ({ id, as: name })), ...drop.filter((id) => !use.includes(id)).map((id) => ({ id, as: null }))];
  for (const t of todo) {
    const c = byId.get(t.id);
    if (!c) return { ...bad("missing", `no case ${t.id}`), done: [] };
    if (t.as && c.type === "ui" && !signs[name].ui_case) return { ...bad("invalid", `${t.id} is a UI case, and ${name} has no login page case: a UI case cannot use it`), done: [] };
    if (t.as && signs[name].ui_case === t.id) return { ...bad("invalid", `${t.id} is the login page case of ${name}: it signs in by itself`), done: [] };
  }
  const shaNow = (file) => sha(readText(path.join(root, file)));
  for (const file of new Set(todo.map((t) => byId.get(t.id).file))) {
    if (seen[file] !== shaNow(file)) return { ...bad("changed", `${file} was changed on disk since it was read; load it again`), done: [] };
  }
  const done = [], messages = [];
  for (const t of todo) {
    const c = byId.get(t.id), text = readText(path.join(root, c.file));
    const raw = (readDoc(text)?.cases ?? []).find((x) => x && x.id === t.id);
    if (!raw) return { ...bad("missing", `case ${t.id} was not found in ${c.file}`), done };
    let next;
    if (t.as) { next = signedAs(raw, t.as); if (Array.isArray(fresh) && fresh.includes(t.id)) next.login = "fresh"; }
    else { next = { ...raw }; delete next.signed_in_as; delete next.login; }
    const r = saveCase({ root, file: c.file, id: t.id, next, seen: sha(text) });
    if (!r.ok) return { ok: false, reason: r.reason, messages: [`${t.id} was not changed.`, ...(r.messages ?? [])], done };
    done.push(t.id);
    messages.push(...(r.messages ?? []));
  }
  const files = {};
  for (const c of project.cases) if (!(c.file in files)) files[c.file] = shaNow(c.file);
  return { ok: true, done, files, messages };
}

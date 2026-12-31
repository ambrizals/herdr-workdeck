// Writes a secret's name into the test files: moving a found password out of a file, and using a new secret in a
// sign-in or a case. Only the name is ever written. The file is checked after, and refused when it changed meanwhile.
import fs from "node:fs";
import path from "node:path";
import { CONFIG, loadProject } from "./config.mjs";
import { canonical } from "./fingerprint.mjs";
import { lookUp, saveValue } from "./keychain.mjs";
import { sha } from "./save.mjs";
import { serviceOf, SECRET_NAME } from "./secrets.mjs";
import { findAll, maskLine, secretField } from "./secrets-find.mjs";
import { keyLines, setLine } from "./secrets-lines.mjs";
import { recordSaved } from "./secrets-store.mjs";
import { usedNames } from "./secrets-uses.mjs";
import { parse } from "./yaml.mjs";

const read = (root, file) => fs.readFileSync(path.join(root, file), "utf8");

/** The document with one value set, to compare with what the changed text reads as. */
function withValue(doc, keys, value) {
  const out = structuredClone(doc);
  let at = out;
  for (const k of keys.slice(0, -1)) at = at[k] ??= {};
  at[keys.at(-1)] = value;
  return out;
}

/** The new text of a file with `keys` set to `value`, checked; or null when it cannot be written safely. */
export function changedText(root, file, text, keys, value) {
  const written = /^[A-Za-z]* ?\$[A-Z_][A-Z0-9_]*$/.test(value) ? value : JSON.stringify(value);
  const next = setLine(text, keys, written);
  if (!next) return null;
  try {
    if (JSON.stringify(canonical(parse(next.text))) !== JSON.stringify(canonical(withValue(parse(text), keys, value)))) return null;
  } catch { return null; }
  const key = (p) => `${p.file}\n${p.message}`;
  const before = new Set(loadProject(root).problems.map(key));
  if (loadProject(root, { texts: { [file]: next.text } }).problems.some((p) => !before.has(key(p)))) return null;
  return next;
}

/** Writes through a temporary file, keeping the mode. Refuses a link and a file that changed since it was read. */
export function replaceFile(root, file, seen, text) {
  const target = path.join(root, file);
  const info = fs.lstatSync(target);
  if (info.isSymbolicLink()) return `${file} is a symbolic link; it is not written.`;
  if (sha(read(root, file)) !== seen) return `${file} was changed meanwhile. Nothing was written.`;
  const tmp = path.join(path.dirname(target), `.${path.basename(target)}.${process.pid}.tmp`);
  fs.writeFileSync(tmp, text, { mode: info.mode & 0o777 });
  fs.renameSync(tmp, target);
  return null;
}

/** The first of NAME, NAME_2, ... that no file uses and nothing is saved under. */
async function freeName(root, program, wanted) {
  const used = new Set(usedNames(loadProject(root)).map((u) => u.name));
  for (let i = 1; ; i++) {
    const name = i === 1 ? wanted : `${wanted}_${i}`;
    if (!used.has(name) && !(await lookUp(program, serviceOf(root), name))) return name;
  }
}

/**
 * Takes a found value out of its file: saved and read back first, then the line gets $NAME. The value stays inside
 * this program.
 */
export async function moveSecret({ root, storeDir, program, id }) {
  const f = findAll(root).find((x) => x.id === id);
  if (!f) return { ok: false, message: "That value is not in the file any more." };
  const text = read(root, f.file);
  const name = await freeName(root, program, f.name);
  const value = `${f.before}$${name}`;
  if (!changedText(root, f.file, text, f.path, value)) return { ok: false, message: `${f.file} cannot be changed safely here. Write ${value} into it yourself, and set ${name} in Secrets.` };
  const saved = await saveValue(program, serviceOf(root), name, f.value);
  if (!saved.ok) return saved;
  recordSaved(storeDir, root, name, null);
  // Read again: saving may have taken a while.
  const now = read(root, f.file);
  const next = changedText(root, f.file, now, f.path, value);
  const failed = sha(now) !== sha(text) || !next ? `${f.file} was changed meanwhile. ${name} is saved; the file was not changed.` : replaceFile(root, f.file, sha(now), next.text);
  return failed ? { ok: false, message: failed } : { ok: true, name, file: f.file };
}

/** Where a new secret goes: { file, keys, value } or a message. */
function placeOf(project, name, where) {
  if (where.kind === "data") {
    const c = project.cases.find((x) => x.id === where.id);
    if (!c) return { message: "Choose a case." };
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(where.field ?? "")) return { message: "Give the data a name: letters, digits and _." };
    return { file: c.file, caseId: c.id, keys: ["data", where.field], value: `$${name}` };
  }
  const sign = project.config.sign_ins[where.id];
  if (!sign) return { message: "Choose a sign-in." };
  if (where.kind === "header") {
    if (!/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(where.field ?? "")) return { message: "Give the header a name, such as X-Api-Key." };
    return { file: CONFIG, keys: ["sign_ins", where.id, "send", where.field], value: `$${name}` };
  }
  const field = Object.keys(sign.body ?? {}).find((k) => secretField(k)) ?? "password";
  return { file: CONFIG, keys: ["sign_ins", where.id, "body", field], value: `$${name}` };
}

/**
 * The lines to show before writing, and (with `dry` false) the writing. { ok, file, seen, lines: [{text, added}] };
 * a shape it cannot write gives { ok, manual: "the line to paste", file }.
 */
export function useSecret({ root, name, where, dry = true, seen }) {
  if (!SECRET_NAME.test(name ?? "")) return { ok: false, message: "That is not a name." };
  const project = loadProject(root);
  const place = placeOf(project, name, where ?? {});
  if (place.message) return { ok: false, message: place.message };
  const text = read(root, place.file);
  let keys = place.keys;
  if (place.caseId) {
    const doc = parse(text);
    keys = ["cases", doc.cases.findIndex((c) => c?.id === place.caseId), ...keys];
  }
  const next = changedText(root, place.file, text, keys, place.value);
  const paste = `${keys.at(-1)}: ${place.value}`;
  const manual = { ok: true, manual: paste, file: place.file, under: place.caseId ? `case ${place.caseId}, data:` : `sign-in ${where.id}, ${keys.at(-2)}:` };
  if (!next) return manual;
  if (!dry) {
    const failed = replaceFile(root, place.file, seen, next.text);
    return failed ? { ok: false, message: failed } : { ok: true, file: place.file };
  }
  // The block it lands in: from the sign-in's or the case's first line to the added one.
  const all = next.text.split(/\r?\n/), found = keyLines(next.text);
  const prefix = keys.slice(0, 2);
  const block = found.filter((k) => prefix.every((p, i) => k.path[i] === p));
  const head = found.find((k) => k.path.length === prefix.length && prefix.every((p, i) => k.path[i] === p));
  const from = head ? head.line : block[0].line;
  const to = Math.max(...next.lines);
  const range = all.slice(from, to + 1).map((l, i) => {
    const added = next.lines.includes(from + i);
    return { text: added ? l : maskLine(l), added };
  });
  const shown = range.length > 9 ? [...range.slice(0, 2), { text: "…", added: false }, ...range.slice(-6)] : range;
  const cut = Math.min(...shown.filter((s) => s.text.trim() && s.text !== "…").map((s) => s.text.length - s.text.trimStart().length));
  return { ok: true, file: place.file, seen: sha(text), lines: shown.map((s) => ({ ...s, text: s.text === "…" ? s.text : s.text.slice(cut) })) };
}

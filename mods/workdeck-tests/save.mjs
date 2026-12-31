// Saves one case, adds or removes a case, or makes a new feature file. Only the lines of the case that changed are written;
// every other line (comments, blank lines, order, Windows line ends, a missing newline at the end) stays byte for byte.
// Each write is checked first: the new text must read back with the case as asked, the other cases as they were, and
// no new problem in the project (loadProject with the new text in place of the file on disk). Written by a temporary file
// and a rename. Every function returns { ok: true, sha, messages } or { ok: false, reason, messages }.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { CASES, loadProject } from "./config.mjs";
import { canonical } from "./fingerprint.mjs";
import { parse, emitLines, scalarText, YamlError } from "./yaml.mjs";

export const sha = (text) => crypto.createHash("sha256").update(text).digest("hex");

const indentOf = (b) => b.length - b.trimStart().length;
const isBlank = (b) => b.trim() === "";
const isComment = (b) => b.trimStart().startsWith("#");
const isMapValue = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNest = (v) => Array.isArray(v) || isMapValue(v);
const isEmptyNest = (v) => (Array.isArray(v) ? v.length === 0 : isMapValue(v) && Object.keys(v).length === 0);
const KEY = /^([A-Za-z_][A-Za-z0-9_.-]*):(?:\s|$)/;

/** A value as the writer and the reader agree on it: no undefined, no empty maps or lists. */
export function norm(v) {
  if (Array.isArray(v)) return v.map(norm);
  if (isMapValue(v)) {
    const out = {};
    for (const k of Object.keys(v)) {
      if (v[k] === undefined) continue;
      const x = norm(v[k]);
      if (!isEmptyNest(x)) out[k] = x;
    }
    return out;
  }
  return v;
}
const same = (a, b) => JSON.stringify(canonical(norm(a) ?? null)) === JSON.stringify(canonical(norm(b) ?? null));

/** Lines as { body, eol }: eol is "\n", "\r\n", or "" for a last line with no newline. */
export function splitLines(text) {
  const parts = text.split("\n"), out = [];
  for (let i = 0; i < parts.length; i++) {
    const last = i === parts.length - 1;
    if (last) { if (parts[i] !== "") out.push({ body: parts[i], eol: "" }); break; }
    const cr = parts[i].endsWith("\r");
    out.push({ body: cr ? parts[i].slice(0, -1) : parts[i], eol: cr ? "\r\n" : "\n" });
  }
  return out;
}
const G = (strs) => strs.map((body) => ({ body, eol: null }));

/** The text of lines, with the file's line end on every line, and the original's last-line rule. */
export function joinLines(lines, original) {
  const eol = original.includes("\r\n") ? "\r\n" : "\n";
  const fixed = lines.map((l) => ({ body: l.body, eol: l.eol || eol }));
  if (fixed.length) fixed[fixed.length - 1].eol = original.endsWith("\n") ? eol : "";
  return fixed.map((l) => l.body + l.eol).join("");
}

/** The end of a span that starts at s and may run to limit: trailing blank and comment lines stay outside it. */
function spanEnd(lines, s, limit) {
  let e = limit;
  while (e - 1 > s && (isBlank(lines[e - 1].body) || isComment(lines[e - 1].body))) e--;
  return e;
}

/** The entries (or items) of a map (or list) at one indent: each with its lines, and the lines before it. */
function scan(lines, starts) {
  const entries = starts.map((s, n) => ({ start: s, end: spanEnd(lines, s, n + 1 < starts.length ? starts[n + 1] : lines.length) }));
  let prev = 0;
  for (const e of entries) { e.pre = lines.slice(prev, e.start); e.lines = lines.slice(e.start, e.end); prev = e.end; }
  return { entries, tail: lines.slice(prev) };
}
export const keyAt = (body, indent) => {
  if (indentOf(body) !== indent) return null;
  const m = KEY.exec(body.slice(indent));
  return m ? m[1] : null;
};
const itemAt = (body, indent) => indentOf(body) === indent && /^-( |$)/.test(body.slice(indent));

function lostIn(lines, msgs) {
  for (const l of lines) if (isComment(l.body) || / #/.test(l.body)) msgs.push(`removed or changed: ${l.body.trim()}`);
}

/** The lines of a map's entries at one indent, changed to the new map. Lines of unchanged values are kept as they are. */
export function patchMap(lines, indent, oldMap, newMap, msgs) {
  const keys = [];
  lines.forEach((l, i) => { if (keyAt(l.body, indent) !== null) keys.push(i); });
  const { entries, tail } = scan(lines, keys);
  const byKey = new Map(entries.map((e) => [keyAt(e.lines[0].body, indent), e]));
  const out = [];
  for (const [key, nv] of Object.entries(newMap)) {
    const e = byKey.get(key);
    if (!e) { out.push(...genKey(key, nv, indent)); continue; }
    byKey.delete(key);
    out.push(...e.pre, ...patchEntry(e, indent, key, oldMap?.[key], nv, msgs));
  }
  for (const e of byKey.values()) { out.push(...e.pre); lostIn(e.lines, msgs); }
  out.push(...tail);
  return out;
}

function patchEntry(e, indent, key, ov, nv, msgs) {
  if (ov !== undefined && same(ov, nv)) return e.lines;
  const keyLine = e.lines[0];
  const rest = keyLine.body.slice(indent + key.length + 1).replace(/\s#.*$/, "").trim();
  if (ov !== undefined && isNest(ov) && isNest(nv) && Array.isArray(ov) === Array.isArray(nv) && rest === "") {
    const child = e.lines.slice(1);
    return [keyLine, ...patchChild(child, childIndent(child, indent + 2), ov, nv, msgs)];
  }
  lostIn(e.lines, msgs);
  return genKey(key, nv, indent);
}

export function childIndent(child, dflt) {
  const first = child.find((l) => !isBlank(l.body) && !isComment(l.body));
  return first ? indentOf(first.body) : dflt;
}

function patchChild(lines, indent, ov, nv, msgs) {
  return Array.isArray(nv) ? patchList(lines, indent, ov, nv, msgs) : patchMap(lines, indent, ov, nv, msgs);
}

/** The lines of a list at one indent, changed to the new list: items are matched by place. */
function patchList(lines, indent, oldArr, newArr, msgs) {
  const starts = [];
  lines.forEach((l, i) => { if (itemAt(l.body, indent)) starts.push(i); });
  const { entries, tail } = scan(lines, starts);
  const out = [];
  newArr.forEach((nv, i) => {
    const it = entries[i];
    if (!it) { out.push(...G(emitLines([nv], indent))); return; }
    out.push(...it.pre);
    const ov = oldArr[i];
    if (ov !== undefined && same(ov, nv)) out.push(...it.lines);
    else if (isMapValue(ov) && isMapValue(nv)) out.push(...patchItem(it.lines, indent, ov, nv, msgs));
    else { lostIn(it.lines, msgs); out.push(...G(emitLines([nv], indent))); }
  });
  for (const it of entries.slice(newArr.length)) { out.push(...it.pre); lostIn(it.lines, msgs); }
  out.push(...tail);
  return out;
}

/** One list item that is a map: its first key is on the dash line, so the map is patched at the key's column. */
function patchItem(itemLines, dashIndent, ov, nv, msgs) {
  const first = itemLines[0].body;
  const m = /^\s*-\s+/.exec(first);
  if (!m || indentOf(first) !== dashIndent) throw new Error("an item with its first key on a line of its own is not supported");
  const kI = m[0].length;
  const work = [{ body: " ".repeat(kI) + first.slice(kI), eol: itemLines[0].eol }, ...itemLines.slice(1)];
  const out = patchMap(work, kI, ov, nv, msgs);
  if (!out.length || indentOf(out[0].body) !== kI) throw new Error("the first key of an item moved; not supported");
  out[0] = { body: m[0] + out[0].body.slice(kI), eol: out[0].eol };
  return out;
}

/** The lines of one key with its value (a new key, or a value that changed its kind). */
function genKey(key, v, indent) {
  const pad = " ".repeat(indent);
  if (isNest(v)) return G([`${pad}${key}:`, ...emitLines(v, indent + 2)]);
  const t = scalarText(v);
  return G([t === "" ? `${pad}${key}:` : `${pad}${key}: ${t}`]);
}

/** The cases section ("cases:" at the top) and its items: where each starts and ends. */
function findItems(lines) {
  const start = lines.findIndex((l) => /^cases:(\s*#.*)?$/.test(l.body));
  if (start < 0) return null;
  let end = lines.length;
  for (let i = start + 1; i < lines.length; i++) {
    const b = lines[i].body;
    if (!isBlank(b) && !isComment(b) && indentOf(b) === 0) { end = i; break; }
  }
  const first = lines.slice(start + 1, end).find((l) => /^\s*-( |$)/.test(l.body));
  if (!first) return { start, end, ci: null, starts: [], ends: [] };
  const ci = indentOf(first.body);
  const starts = [];
  for (let i = start + 1; i < end; i++) if (itemAt(lines[i].body, ci)) starts.push(i);
  const ends = starts.map((s, n) => spanEnd(lines, s, n + 1 < starts.length ? starts[n + 1] : end));
  return { start, end, ci, starts, ends };
}

/** A file may be given by its name ("orders.yaml") or as state gives it ("tests/cases/orders.yaml"); the name is checked after. */
const nameOf = (file) => (typeof file === "string" && file.startsWith(`${CASES}/`) ? file.slice(CASES.length + 1) : file);

/** The file name in tests/cases, checked: no folders, no "..", no symbolic link on the way. */
function targetOf(root, file) {
  if (typeof file !== "string" || !/^[A-Za-z0-9_.-]+\.ya?ml$/.test(file) || file.includes("..")) return { bad: `"${file}" is not a file name in ${CASES}` };
  const dir = path.join(root, CASES);
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) return { bad: `${CASES} is not a folder` };
  if (fs.realpathSync(dir) !== path.join(fs.realpathSync(root), CASES)) return { bad: `${CASES} is not inside the project` };
  const target = path.join(dir, file);
  if (fs.existsSync(target) && fs.lstatSync(target).isSymbolicLink()) return { bad: `${file} is a symbolic link; it is not written` };
  return { target, dir, exists: fs.existsSync(target) };
}

/** The problems of the project that were not there before, for the file's new text. */
function freshProblems(root, rel, newText) {
  const key = (p) => `${p.file}\n${p.message}`;
  const before = new Set(loadProject(root).problems.map(key));
  return loadProject(root, { texts: { [rel]: newText } }).problems.filter((p) => !before.has(key(p))).map((p) => `${p.file}: ${p.message}`);
}

/** The cases of a text (read with the same reader), or a message when it does not read. */
function readCases(text) {
  let doc;
  try { doc = parse(text) ?? {}; } catch (e) { return { bad: e instanceof YamlError ? e.message : String(e.message) }; }
  if (!Array.isArray(doc.cases)) return { bad: "cases: must be a list" };
  return { doc };
}

function writeFile(t, text) {
  const tmp = path.join(t.dir, `.${path.basename(t.target)}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmp, text, { mode: 0o644 });
  fs.renameSync(tmp, t.target);
}

/**
 * The common path: read the file, check that it is the text the screen read (seen), build the new text, check it, write.
 * `build(text, t)` returns { text, messages } (or throws a message); `verify(doc, oldDoc)` returns a message or null.
 */
function change({ root, file: given, seen, build, verify, mustExist = true }) {
  const file = nameOf(given);
  const t = targetOf(root, file);
  if (t.bad) return { ok: false, reason: "invalid", messages: [t.bad] };
  if (!t.exists) {
    if (mustExist) return { ok: false, reason: "missing", messages: [`${file} is not in ${CASES}`] };
  }
  const text = t.exists ? fs.readFileSync(t.target, "utf8") : "";
  if (t.exists && typeof seen !== "string") return { ok: false, reason: "invalid", messages: ["seen (the sha of the file when it was read) is required"] };
  if (t.exists && sha(text) !== seen) return { ok: false, reason: "changed", messages: [`${file} was changed on disk since it was read; load it again`] };
  let built;
  try { built = build(text, t); } catch (e) { return { ok: false, reason: "invalid", messages: [e.message] }; }
  const rel = `${CASES}/${file}`;
  const newText = built.text;
  const oldDoc = readCases(text).doc ?? {};
  const read = readCases(newText);
  if (read.bad) return { ok: false, reason: "invalid", messages: [read.bad] };
  const problem = verify(read.doc, oldDoc);
  if (problem) return { ok: false, reason: "invalid", messages: [problem] };
  const fresh = freshProblems(root, rel, newText);
  if (fresh.length) return { ok: false, reason: "invalid", messages: fresh };
  if (newText !== text) writeFile(t, newText);
  return { ok: true, sha: sha(newText), messages: built.messages };
}

/** The other cases of a text, by id, to compare them before and after. */
const othersOf = (doc, id) => (doc.cases ?? []).filter((c) => !(c && c.id === id));

/** Saves a case: its lines change; the rest of the file does not. `next` is the whole case. */
export function saveCase({ root, file, id, next, seen }) {
  return change({
    root, file, seen,
    build: (text) => {
      const lines = splitLines(text), it = findItems(lines), doc = readCases(text).doc;
      if (!it || !it.starts.length) throw new Error("the file has no cases to save into");
      if (it.starts.length !== doc.cases.length) throw new Error("the cases of this file cannot be matched to their lines; it is not saved");
      const k = doc.cases.findIndex((c) => c && c.id === id);
      if (k < 0) throw new Error(`no case ${id} in this file`);
      if (next?.id !== id) throw new Error("the id of a case cannot be changed by a save");
      // Nothing differs: the file is left as it is, byte for byte.
      if (same(doc.cases[k], next)) return { text, messages: [] };
      const msgs = [];
      const s = it.starts[k], e = it.ends[k];
      const newLines = patchItem(lines.slice(s, e), it.ci, doc.cases[k], norm(next), msgs);
      return { text: joinLines([...lines.slice(0, s), ...newLines, ...lines.slice(e)], text), messages: msgs };
    },
    verify: (doc, oldDoc) => {
      const mine = doc.cases.filter((c) => c && c.id === id);
      if (mine.length !== 1) return `case ${id} must be in the file once`;
      if (!same(mine[0], next)) return `case ${id} does not read back as it was given`;
      if (!same(othersOf(doc, id), othersOf(oldDoc, id))) return "the other cases of the file would change";
      return null;
    },
  });
}

/** Adds a case after the case `after` (or at the end when `after` is not given). */
export function addCase({ root, file, next, seen, after = null }) {
  return change({
    root, file, seen,
    build: (text) => {
      const lines = splitLines(text), it = findItems(lines), doc = readCases(text).doc;
      if (!it || !it.starts.length) throw new Error("the file has no cases to add into");
      if (it.starts.length !== doc.cases.length) throw new Error("the cases of this file cannot be matched to their lines; nothing is added");
      let at;
      if (after === null || after === undefined) at = it.ends[it.ends.length - 1];
      else {
        const k = doc.cases.findIndex((c) => c && c.id === after);
        if (k < 0) throw new Error(`no case ${after} in this file to add after`);
        at = it.ends[k];
      }
      const added = G(emitLines([norm(next)], it.ci));
      return { text: joinLines([...lines.slice(0, at), ...added, ...lines.slice(at)], text), messages: [] };
    },
    verify: (doc, oldDoc) => {
      const mine = doc.cases.filter((c) => c && c.id === next?.id);
      if (mine.length !== 1) return `case ${next?.id} must be in the file once`;
      if (!same(mine[0], next)) return `case ${next?.id} does not read back as it was given`;
      if (!same(othersOf(doc, next?.id), othersOf(oldDoc, next?.id))) return "the other cases of the file would change";
      return null;
    },
  });
}

/** Removes a case: its lines go (listed in messages when they had comments); the rest stays. */
export function removeCase({ root, file, id, seen }) {
  return change({
    root, file, seen,
    build: (text) => {
      const lines = splitLines(text), it = findItems(lines), doc = readCases(text).doc;
      if (!it || !it.starts.length) throw new Error("the file has no cases to remove from");
      if (it.starts.length !== doc.cases.length) throw new Error("the cases of this file cannot be matched to their lines; nothing is removed");
      const k = doc.cases.findIndex((c) => c && c.id === id);
      if (k < 0) throw new Error(`no case ${id} in this file`);
      const s = it.starts[k], e = it.ends[k];
      const msgs = [];
      lostIn(lines.slice(s, e), msgs);
      return { text: joinLines([...lines.slice(0, s), ...lines.slice(e)], text), messages: msgs };
    },
    verify: (doc, oldDoc) => {
      if (doc.cases.some((c) => c && c.id === id)) return `case ${id} is still in the file`;
      if (!same(doc.cases, othersOf(oldDoc, id))) return "the other cases of the file would change";
      return null;
    },
  });
}

/** A new feature file: "feature" and its first case (a file with no case cannot be read by the project). */
export function newFeature({ root, file, feature, next }) {
  if (typeof feature !== "string" || feature.trim() === "") return { ok: false, reason: "invalid", messages: ["the feature needs a name"] };
  if (!next) return { ok: false, reason: "invalid", messages: ["a new feature file needs its first case (next); a file with no case is refused"] };
  if (!fs.existsSync(path.join(root, CASES))) fs.mkdirSync(path.join(root, CASES), { recursive: true });
  const t = targetOf(root, nameOf(file));
  if (t.bad) return { ok: false, reason: "invalid", messages: [t.bad] };
  if (t.exists) return { ok: false, reason: "invalid", messages: [`${file} already exists`] };
  return change({
    root, file, seen: undefined, mustExist: false,
    build: () => {
      const text = `feature: ${scalarText(feature)}\ncases:\n${emitLines([norm(next)], 2).join("\n")}\n`;
      return { text, messages: [] };
    },
    verify: (doc) => {
      if (doc.cases.length !== 1 || !same(doc.cases[0], next)) return "the new file does not read back as it was given";
      return null;
    },
  });
}

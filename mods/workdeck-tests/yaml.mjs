// Reads the small part of YAML the test files use (maps, lists, plain and quoted text, numbers, true/false, comments, a small map in { } on one line); anything else fails with its line number.
export class YamlError extends Error {
  constructor(line, message) { super(`line ${line}: ${message}`); this.line = line; }
}

const UNSUPPORTED = { "|": "block text (|)", ">": "block text (>)", "&": "anchors (&)", "*": "aliases (*)", "!": "tags (!)", "[": "flow lists ([ ])", "{": "maps in { } (only allowed as the value of a key)", "%": "directives (%)", "@": "reserved characters (@)", "`": "reserved characters (`)" };
const ESCAPES = { '"': '"', "\\": "\\", "/": "/", n: "\n", t: "\t", r: "\r" };

/** Reads one YAML text. Returns the value (null for an empty text); throws YamlError with the line of the first problem. */
export function parse(text) {
  const lines = [];
  String(text).replace(/\r\n?/g, "\n").split("\n").forEach((raw, i) => {
    const n = i + 1, m = /^([ \t]*)(.*)$/.exec(raw);
    if (m[1].includes("\t")) throw new YamlError(n, "tabs are not allowed for indentation; use spaces");
    const body = m[2].replace(/\s+$/, "");
    if (body === "" || body.startsWith("#")) return;
    if (body === "---" || body === "...") throw new YamlError(n, "documents (--- and ...) are not supported");
    lines.push({ n, indent: m[1].length, text: body });
  });
  if (!lines.length) return null;
  const [value, next] = block(lines, 0, lines[0].indent);
  if (next < lines.length) throw new YamlError(lines[next].n, "unexpected indentation");
  return value;
}

const isItem = (t) => t === "-" || t.startsWith("- ");

function block(L, i, indent) {
  return isItem(L[i].text) ? list(L, i, indent) : map(L, i, indent);
}

/** Index of the ":" that ends a plain key (a colon followed by a space or the end), or -1. */
function sepAt(t) {
  for (let k = 0; k < t.length; k++) if (t[k] === ":" && (k + 1 === t.length || t[k + 1] === " ")) return k;
  return -1;
}

/** Reads a key at the start of a line: "key: rest" or '"key": rest'. */
function splitKey(ln) {
  const t = ln.text;
  if (t[0] === '"' || t[0] === "'") {
    const q = quoted(t, 0, ln.n);
    if (t[q.end] !== ":" || (q.end + 1 < t.length && t[q.end + 1] !== " ")) throw new YamlError(ln.n, 'expected "key: value" after the quoted key');
    return { key: q.value, rest: t.slice(q.end + 1).trim() };
  }
  const k = sepAt(t);
  if (k < 0) throw new YamlError(ln.n, `expected "key: value", found "${t}"`);
  const key = t.slice(0, k).trim();
  if (key === "") throw new YamlError(ln.n, "a key is missing before the colon");
  if (UNSUPPORTED[key[0]]) throw new YamlError(ln.n, `${UNSUPPORTED[key[0]]} are not supported`);
  return { key, rest: t.slice(k + 1).trim() };
}

/** Whether a list item's text is itself a "key: value" line (so the item is a map). */
function isMapLine(t) {
  if (t[0] === '"' || t[0] === "'") {
    try { const q = quoted(t, 0, 0); return t[q.end] === ":" && (q.end + 1 === t.length || t[q.end + 1] === " "); } catch { return false; }
  }
  return sepAt(t) >= 0;
}

function map(L, i, indent) {
  const out = {}, seen = new Set();
  while (i < L.length && L[i].indent === indent) {
    const ln = L[i];
    if (isItem(ln.text)) throw new YamlError(ln.n, "a list item is not allowed here; check the indentation");
    const { key, rest: raw } = splitKey(ln);
    if (key === "__proto__") throw new YamlError(ln.n, 'the key "__proto__" is not allowed');
    const rest = raw.startsWith("#") ? "" : raw;
    if (seen.has(key)) throw new YamlError(ln.n, `duplicate key "${key}"`);
    seen.add(key);
    if (rest === "") {
      const nx = L[i + 1];
      if (nx && nx.indent > indent) { const [v, j] = block(L, i + 1, nx.indent); out[key] = v; i = j; }
      else if (nx && nx.indent === indent && isItem(nx.text)) { const [v, j] = list(L, i + 1, indent); out[key] = v; i = j; }
      else { out[key] = null; i++; }
    } else if (rest[0] === "{") {
      out[key] = flowMap(rest, ln.n);
      i++;
      if (i < L.length && L[i].indent > indent) throw new YamlError(L[i].n, "this line is indented under a value; a value must fit on one line");
    } else {
      out[key] = scalar(rest, ln.n);
      i++;
      if (i < L.length && L[i].indent > indent) throw new YamlError(L[i].n, "this line is indented under a value; a value must fit on one line");
    }
  }
  return [out, i];
}

function list(L, i, indent) {
  const out = [];
  while (i < L.length && L[i].indent === indent && isItem(L[i].text)) {
    const ln = L[i], after = ln.text.slice(1), sp = after.length - after.trimStart().length;
    const raw = after.trim(), rest = raw.startsWith("#") ? "" : raw;
    if (rest === "") {
      const nx = L[i + 1];
      if (nx && nx.indent > indent) { const [v, j] = block(L, i + 1, nx.indent); out.push(v); i = j; }
      else { out.push(null); i++; }
    } else if (isItem(rest)) {
      throw new YamlError(ln.n, "a list inside a list item is not supported");
    } else if (isMapLine(rest)) {
      L[i] = { n: ln.n, indent: indent + 1 + sp, text: rest };
      const [v, j] = map(L, i, indent + 1 + sp);
      out.push(v); i = j;
    } else {
      out.push(scalar(rest, ln.n));
      i++;
      if (i < L.length && L[i].indent > indent) throw new YamlError(L[i].n, "this line is indented under a value; a value must fit on one line");
    }
  }
  return [out, i];
}

/**
 * A small map on one line, as a key's value: `{ NAME: value, OTHER: "text" }`. Values are plain or quoted text, numbers,
 * true or false; nothing nested.
 */
function flowMap(t, n) {
  const out = {};
  let i = 1;
  const skip = () => { while (t[i] === " ") i++; };
  const bad = (why) => new YamlError(n, `a map in { } ${why}`);
  skip();
  if (t[i] === "}") i++;
  else for (;;) {
    skip();
    let key, value;
    if (t[i] === '"' || t[i] === "'") { const q = quoted(t, i, n); key = q.value; i = q.end; }
    else { const m = /^[^:,{}[\]\s]+/.exec(t.slice(i)); if (!m) throw bad("needs a name before each colon"); key = m[0]; i += m[0].length; }
    skip();
    if (t[i] !== ":") throw bad(`needs a colon after "${key}"`);
    i++;
    skip();
    if (t[i] === '"' || t[i] === "'") { const q = quoted(t, i, n); value = q.value; i = q.end; }
    else {
      if (t[i] === "{" || t[i] === "[") throw bad("cannot hold another map or a list");
      const m = /^[^,}]*/.exec(t.slice(i));
      value = scalar(m[0].trim() || '""', n);
      i += m[0].length;
    }
    if (key === "__proto__") throw new YamlError(n, 'the key "__proto__" is not allowed');
    if (Object.hasOwn(out, key)) throw new YamlError(n, `duplicate key "${key}"`);
    out[key] = value;
    skip();
    if (t[i] === ",") { i++; continue; }
    if (t[i] === "}") { i++; break; }
    throw bad("must be closed with } on the same line");
  }
  const tail = t.slice(i).trim();
  if (tail !== "" && !tail.startsWith("#")) throw new YamlError(n, "text after the closing }");
  return out;
}

/** Reads a quoted text starting at `at`; returns its value and the index after the closing quote. */
function quoted(t, at, n) {
  const q = t[at];
  let out = "", i = at + 1;
  while (i < t.length) {
    const ch = t[i];
    if (q === "'") {
      if (ch === "'") {
        if (t[i + 1] === "'") { out += "'"; i += 2; continue; }
        return { value: out, end: i + 1 };
      }
      out += ch; i++; continue;
    }
    if (ch === '"') return { value: out, end: i + 1 };
    if (ch === "\\") {
      const e = t[i + 1];
      if (e === "u" && /^[0-9a-fA-F]{4}$/.test(t.slice(i + 2, i + 6))) { out += String.fromCharCode(parseInt(t.slice(i + 2, i + 6), 16)); i += 6; continue; }
      if (e !== undefined && Object.hasOwn(ESCAPES, e)) { out += ESCAPES[e]; i += 2; continue; }
      throw new YamlError(n, `unknown escape "\\${e ?? ""}" in quoted text`);
    }
    out += ch; i++;
  }
  throw new YamlError(n, "quoted text is not closed on this line");
}

/** Reads a value that is on the line of its key or item. */
function scalar(t, n) {
  if (t[0] === '"' || t[0] === "'") {
    const q = quoted(t, 0, n), tail = t.slice(q.end).trim();
    if (tail !== "" && !tail.startsWith("#")) throw new YamlError(n, "text after the closing quote");
    return q.value;
  }
  if (UNSUPPORTED[t[0]]) throw new YamlError(n, `${UNSUPPORTED[t[0]]} are not supported`);
  const h = t.search(/\s#/);
  const v = (h >= 0 ? t.slice(0, h) : t).trim();
  if (v === "") return null;
  if (v.includes(": ") || v.endsWith(":")) throw new YamlError(n, 'a colon followed by a space in plain text; put the text in quotes');
  if (v === "true") return true;
  if (v === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(v) && String(Number(v)) === v) return Number(v);
  return v;
}

// ---- The writer: what it writes, parse reads back as exactly the same value.

const KEY_WRITABLE = /^[A-Za-z_][A-Za-z0-9_.-]*$/;
const QUOTE_ESCAPES = { '"': '\\"', "\\": "\\\\", "\n": "\\n", "\r": "\\r", "\t": "\\t" };

/** Text that reads back as itself without quotes. */
function plainSafe(s) {
  if (/^\$[A-Z_][A-Z0-9_]*$/.test(s)) return true; // a secret's name stands as it is
  if (s === "" || s !== s.trim() || /[\u0000-\u001f\u007f]/.test(s)) return false;
  if (/^[-?:,[\]{}#&*!|>'"%@`$]/.test(s)) return false;
  if (s.includes(": ") || s.endsWith(":") || s.includes(" #")) return false;
  try { return scalar(s, 0) === s; } catch { return false; }
}

/** A text in double quotes, with the escapes parse reads (control characters as \uXXXX). */
function quoteText(s) {
  let out = '"';
  for (const ch of s) {
    if (QUOTE_ESCAPES[ch]) out += QUOTE_ESCAPES[ch];
    else if (ch < " " || ch === "\u007f") out += `\\u${ch.charCodeAt(0).toString(16).padStart(4, "0")}`;
    else out += ch;
  }
  return `${out}"`;
}

/** The text of one value on a line: plain when that reads back the same, else in double quotes; null is empty. */
export function scalarText(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return String(v);
  if (typeof v === "number") {
    const t = String(v);
    if (!/^-?\d+(\.\d+)?$/.test(t)) throw new YamlError(0, `the number ${t} cannot be written`);
    return t;
  }
  if (typeof v !== "string") throw new YamlError(0, "only text, numbers, true, false and empty values can be written");
  return plainSafe(v) ? v : quoteText(v);
}

const isMapValue = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isEmptyNest = (v) => (Array.isArray(v) ? v.length === 0 : isMapValue(v) && Object.keys(v).length === 0);

/** The lines of a map or list at an indent (no trailing newline). Empty maps and lists cannot be written in this subset. */
export function emitLines(value, indent = 0) {
  const pad = " ".repeat(indent), out = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      if (isEmptyNest(item) || Array.isArray(item)) throw new YamlError(0, "a list inside a list cannot be written");
      if (isMapValue(item)) {
        const lines = emitLines(item, indent + 2);
        out.push(`${pad}- ${lines[0].slice(indent + 2)}`, ...lines.slice(1));
      } else {
        const t = scalarText(item);
        out.push(t === "" ? `${pad}-` : `${pad}- ${t}`);
      }
    }
    return out;
  }
  if (!isMapValue(value)) throw new YamlError(0, "the top of the text must be a map");
  for (const key of Object.keys(value)) {
    const v = value[key];
    if (v === undefined) continue;
    if (!KEY_WRITABLE.test(key)) throw new YamlError(0, `the key "${key}" cannot be written`);
    if (isEmptyNest(v)) throw new YamlError(0, `"${key}" is empty; leave the key out instead`);
    if (typeof v === "object" && v !== null) out.push(`${pad}${key}:`, ...emitLines(v, indent + 2));
    else {
      const t = scalarText(v);
      out.push(t === "" ? `${pad}${key}:` : `${pad}${key}: ${t}`);
    }
  }
  return out;
}

/** The text of a map (every value written in the subset), ending with a newline. */
export function stringify(value) {
  const lines = emitLines(value, 0);
  return lines.length ? `${lines.join("\n")}\n` : "";
}

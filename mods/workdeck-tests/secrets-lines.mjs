// Finds a field in the text of a test file and changes or adds one "key: value" line in it, leaving every other byte
// as it is. It knows the block form the test files use; anything else it says it cannot write (null).
import { splitLines } from "./save.mjs";

const KEY = /^([A-Za-z_][A-Za-z0-9_.-]*):(?:\s+(.*))?$/;

/**
 * Every "key:" line of the text with its whole path, for example ["cases", 0, "data", "token"]:
 * { path, line, col, rest, dash } where col is the column of the key.
 */
export function keyLines(text) {
  const out = [], stack = [], counts = new Map();
  splitLines(text).forEach(({ body }, line) => {
    const m = /^( *)(.*)$/.exec(body);
    let rest = m[2], col = m[1].length, dash = null;
    if (rest === "" || rest.startsWith("#")) return;
    const item = /^-(?:( +)(.*))?$/.exec(rest);
    if (item) {
      dash = col;
      while (stack.length && (stack.at(-1).col > col || (stack.at(-1).col === col && stack.at(-1).item))) stack.pop();
      const at = JSON.stringify(stack.map((s) => s.name));
      const n = counts.get(at) ?? 0;
      counts.set(at, n + 1);
      stack.push({ col, name: n, item: true });
      col += 1 + (item[1]?.length ?? 1);
      rest = item[2] ?? "";
    }
    const k = KEY.exec(rest);
    if (!k) return;
    while (stack.length && stack.at(-1).col >= col) stack.pop();
    const path = [...stack.map((s) => s.name), k[1]];
    const value = (k[2] ?? "").startsWith("#") ? "" : k[2] ?? "";
    out.push({ path, line, col, rest: value, dash });
    if (value === "") stack.push({ col, name: k[1], item: false });
  });
  return out;
}

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
export const locate = (text, path) => keyLines(text).find((k) => same(k.path, path)) ?? null;

/** The text after "key: " split into the value as written and what follows it (a comment). */
export function splitValue(rest) {
  const quoted = /^("(?:\\.|[^"\\])*"|'(?:''|[^'])*')(.*)$/.exec(rest);
  if (quoted) return { value: quoted[1], tail: quoted[2] };
  const c = rest.search(/\s+#/);
  return c < 0 ? { value: rest.trimEnd(), tail: rest.slice(rest.trimEnd().length) } : { value: rest.slice(0, c), tail: rest.slice(c) };
}

/**
 * Sets the field at `path` to `written` (the value as it should stand in the file). A missing key is added under its
 * map, and a missing last map (body, send, data) is added too. Returns { text, lines: [numbers of the written lines] }
 * or null when the shape is not one it can write into.
 */
export function setLine(text, path, written) {
  const lines = splitLines(text), keys = keyLines(text);
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const join = () => lines.map((l, i) => l.body + (i === lines.length - 1 ? (text.endsWith("\n") ? eol : "") : l.eol || eol)).join("");
  const found = keys.find((k) => same(k.path, path));
  if (found) {
    if (found.rest === "") return null;
    const l = lines[found.line];
    const head = l.body.slice(0, l.body.length - found.rest.length);
    lines[found.line] = { body: head + written + splitValue(found.rest).tail, eol: l.eol };
    return { text: join(), lines: [found.line] };
  }
  // The nearest map above that is there: add what is missing at its end.
  const under = (prefix) => keys.filter((k) => k.path.length > prefix.length && same(k.path.slice(0, prefix.length), prefix));
  let depth = path.length - 1, parent = null;
  for (; depth >= 1; depth--) {
    const prefix = path.slice(0, depth);
    parent = keys.find((k) => same(k.path, prefix)) ?? null;
    // A list item has no line of its own: its first key stands for it.
    if (!parent && typeof prefix.at(-1) === "number") {
      const first = under(prefix)[0];
      // (its dash is left of the key, so the search below starts after it).
      if (first) parent = { line: first.line, col: first.col - 1, rest: "", item: first.col };
    }
    if (parent) break;
  }
  if (!parent || parent.rest !== "" || path.length - depth > 2) return null;
  if (path.slice(depth).some((k) => typeof k !== "string" || !/^[A-Za-z_][A-Za-z0-9_.-]*$/.test(k))) return null;
  const inside = under(path.slice(0, depth));
  const col = parent.item ?? (inside.length ? Math.min(...inside.map((k) => k.col)) : parent.col + 2);
  let at = parent.line + 1;
  for (let i = parent.line + 1; i < lines.length; i++) {
    const b = lines[i].body, ind = b.length - b.trimStart().length;
    if (b.trim() === "" || b.trimStart().startsWith("#")) continue;
    if (ind < col) break;
    at = i + 1;
  }
  const added = path.slice(depth).map((k, i) => ({ body: `${" ".repeat(col + 2 * i)}${k}:${i === path.length - depth - 1 ? ` ${written}` : ""}`, eol: null }));
  lines.splice(at, 0, ...added);
  return { text: join(), lines: added.map((_, i) => at + i) };
}

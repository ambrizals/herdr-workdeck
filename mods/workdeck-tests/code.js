// The script pane's logic with nothing drawn: JavaScript cut into coloured pieces, the part of a script that belongs to a
// case, and long lines cut into rows that fit the pane. Tested in code.test.mjs.

const KEYWORDS = new Set("async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield".split(" "));
const TOKEN = /(\/\/.*)|(\/\*)|("(?:\\.|[^"\\])*"?|'(?:\\.|[^'\\])*'?)|(`)|(\d[\w.]*)|([A-Za-z_$][\w$]*)|(\s+)|([^])/y;
const REGEX = /\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\[])+\/[a-z]*/y;

/**
 * The lines of a script, each a list of [kind, text]; the kinds are "", keyword, string, comment, number and punctuation.
 * Comments and template strings go on over lines. A template string is one string, its ${...} included.
 */
export function tokenize(text) {
  let open = null; // "comment" or "template" still open from an earlier line
  let value = false; // whether the last thing was a value, so that "/" divides
  return String(text).replace(/\r\n?/g, "\n").replace(/\t/g, "  ").split("\n").map((line) => {
    const out = [];
    const put = (kind, s) => {
      if (!s) return;
      const last = out.at(-1);
      if (last && last[0] === kind && kind !== "punctuation") last[1] += s; else out.push([kind, s]);
    };
    let i = 0;
    const closeOpen = (from) => {
      const end = open === "comment" ? /\*\//g : /(?<!\\)(?:\\\\)*`/g;
      end.lastIndex = from;
      const hit = end.exec(line);
      const to = hit ? end.lastIndex : line.length;
      put(open === "comment" ? "comment" : "string", line.slice(i, to));
      if (hit) { value = open === "template"; open = null; }
      i = to;
    };
    if (open) closeOpen(0);
    while (i < line.length) {
      if (line[i] === "/" && !value) {
        REGEX.lastIndex = i;
        const r = REGEX.exec(line);
        if (r) { put("string", r[0]); i += r[0].length; value = true; continue; }
      }
      TOKEN.lastIndex = i;
      const m = TOKEN.exec(line);
      const [all, comment, block, string, tick, number, word, space] = m;
      if (block || tick) { open = block ? "comment" : "template"; closeOpen(i + all.length); continue; }
      if (comment) put("comment", all);
      else if (string) { put("string", all); value = true; }
      else if (number) { put("number", all); value = true; }
      else if (word) { put(KEYWORDS.has(word) ? "keyword" : "", all); value = !KEYWORDS.has(word); }
      else if (space) put(out.at(-1)?.[0] === "punctuation" ? "" : out.at(-1)?.[0] ?? "", all);
      else { put("punctuation", all); value = all === ")" || all === "]" || all === "}"; }
      i += all.length;
    }
    return out;
  });
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const whole = (id) => new RegExp(`(^|[^A-Za-z0-9_.-])${escape(id)}($|[^A-Za-z0-9_.-])`);

/** The last line of what starts on line `from`: where the brackets opened from there are all closed again. */
function endOf(lines, from) {
  let depth = 0, opened = false;
  for (let i = from; i < lines.length; i++) {
    for (const [kind, s] of lines[i]) {
      if (kind !== "punctuation") continue;
      if (s === "{" || s === "(" || s === "[") { depth++; opened = true; }
      else if (s === "}" || s === ")" || s === "]") depth--;
    }
    if (depth <= 0 && (opened || i > from)) return i;
  }
  return from;
}

/**
 * The lines { start, end } (from 0) of the part of a script for one case, or null. api: its entry in cases({...}).
 * ui: the test(...) whose title has the id. `lines` come from tokenize, so comments never count.
 */
export function findPart(lines, id, type) {
  if (!id) return null;
  const plain = lines.map((l) => l.filter(([k]) => k !== "comment").map(([, s]) => s).join(""));
  const has = whole(id);
  for (let i = 0; i < lines.length; i++) {
    if (type === "ui") {
      if (!/(^|[^\w$.])test(\.(only|skip|fixme|fail|slow))?\s*\(/.test(plain[i])) continue;
      // The title is the first string of the call; it may stand on the next line.
      const rest = lines.slice(i, i + 3).flat().filter(([k]) => k === "string");
      if (rest.length && has.test(rest[0][1])) return { start: i, end: endOf(lines, i) };
    } else if (new RegExp(`^\\s*(async\\s+)?(["'\`])${escape(id)}\\2\\s*[:(]`).test(plain[i])) return { start: i, end: endOf(lines, i) };
  }
  return null;
}

/** The lines cut to at most `cols` characters each: [{ line, pieces }]. A cut line goes on two characters further in. */
export function codeRows(lines, cols) {
  const width = Math.max(20, cols), out = [];
  lines.forEach((pieces, line) => {
    const indent = Math.min(width >> 1, /^ */.exec(pieces.map(([, s]) => s).join(""))[0].length + 2);
    let row = [], used = 0;
    for (const [kind, text] of pieces) {
      let rest = text;
      while (rest) {
        const room = width - used;
        if (rest.length <= room) { row.push([kind, rest]); used += rest.length; break; }
        // Cut after a space or a mark when one is near, else in the middle of the word.
        const near = rest.slice(0, room).search(/[\s/.,;:(){}[\]=+&|?-][^\s/.,;:(){}[\]=+&|?-]*$/);
        const cut = near >= 0 && room - near < 20 ? near + 1 : used > width - 12 ? 0 : room;
        if (cut) row.push([kind, rest.slice(0, cut)]);
        rest = rest.slice(cut);
        out.push({ line, pieces: row });
        row = [["", " ".repeat(indent)]];
        used = indent;
      }
    }
    out.push({ line, pieces: row });
  });
  return out;
}

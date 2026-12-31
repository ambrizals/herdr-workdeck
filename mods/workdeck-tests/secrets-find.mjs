// Finds a password or key that was written into config.yaml or a case by mistake. It looks only at fields whose name
// says what they are, and leaves names ($X), places ({token}), made-up values (random ...) and empty ones alone.
import fs from "node:fs";
import path from "node:path";
import { CASES, CONFIG } from "./config.mjs";
import { locate } from "./secrets-lines.mjs";
import { parse } from "./yaml.mjs";

const WORDS = new Set(["password", "passwd", "pwd", "passphrase", "secret", "token", "apikey", "authorization"]);
/** A last word like this makes the field about a secret, not the secret itself (token_type, password_min_length). */
const ABOUT = new Set(["type", "url", "uri", "name", "field", "length", "expiry", "expires", "ttl", "id", "rules", "policy", "hint", "label", "path", "header", "confirmation_required", "required", "min", "max", "count", "error", "message"]);

export function secretField(key) {
  const words = String(key).replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  if (!words.length || ABOUT.has(words.at(-1))) return false;
  return words.some((w, i) => WORDS.has(w) || (w === "key" && words[i - 1] === "api"));
}

const SCHEMES = /^(Bearer|Token|Basic|ApiKey|Key)$/i;
/** The part of a field's value that is a secret, as { value, before }, or null. */
export function plainSecret(value) {
  if (typeof value === "number") return Number.isInteger(value) && Math.abs(value) >= 1000 ? { value: String(value), before: "" } : null;
  if (typeof value !== "string" || value.trim() === "") return null;
  if (/\$[A-Z_]/.test(value) || /\{[^}]*\}/.test(value) || value.startsWith("random ") || value.startsWith("<")) return null;
  const m = /^(\S+)\s+(.+)$/.exec(value);
  if (m && SCHEMES.test(m[1])) return { value: m[2], before: `${m[1]} ` };
  return SCHEMES.test(value) ? null : { value, before: "" };
}

const isMap = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const upper = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase();
export function suggestedName(...parts) {
  const name = parts.map(upper).filter(Boolean).join("_");
  return /^\d/.test(name) ? `TEST_${name}` : name || "SECRET";
}

/** The fields of one file that are looked at: { path: [keys and list places], value, name }. */
function fields(file, doc) {
  const out = [];
  // `where` names the field in words that stay when cases are added or moved: the case's id, not its place in the file.
  const each = (map, at, owner, where = at.join(".")) => {
    if (!isMap(map)) return;
    for (const [k, v] of Object.entries(map)) out.push({ path: [...at, k], where: `${where}.${k}`, value: v, name: suggestedName(owner, k) });
  };
  if (file === CONFIG) {
    for (const [sign, s] of Object.entries(isMap(doc?.sign_ins) ? doc.sign_ins : {})) {
      for (const part of ["body", "send"]) each(s?.[part], ["sign_ins", sign, part], sign);
    }
  } else {
    (Array.isArray(doc?.cases) ? doc.cases : []).forEach((c, i) => {
      each(c?.data, ["cases", i, "data"], c?.id, `${c?.id ?? i}.data`);
      (Array.isArray(c?.rows) ? c.rows : []).forEach((r, j) => each(r, ["cases", i, "rows", j], c?.id, `${c?.id ?? i}.rows.${j}`));
    });
  }
  return out;
}

export function filesOf(root) {
  const dir = path.join(root, CASES);
  const cases = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.ya?ml$/.test(f)).sort().map((f) => `${CASES}/${f}`) : [];
  return [CONFIG, ...cases];
}

export const DOTS = "••••••••";

/** The findings of one file's text. Each holds its value: never send these out as they are (see publicFindings). */
export function findInText(file, text) {
  let doc;
  try { doc = parse(text) ?? {}; } catch { return []; }
  const out = [];
  for (const f of fields(file, doc)) {
    const key = f.path.at(-1), secret = secretField(key) ? plainSecret(f.value) : null;
    if (!secret) continue;
    const at = locate(text, f.path);
    if (!at) continue;
    out.push({ id: `${file} ${f.where}`, file, path: f.path, key, line: at.line, name: f.name, value: secret.value, before: secret.before });
  }
  return out;
}

export function findAll(root, ignored = []) {
  const skip = new Set(ignored), out = [];
  for (const file of filesOf(root)) {
    let text;
    try { text = fs.readFileSync(path.join(root, file), "utf8"); } catch { continue; }
    out.push(...findInText(file, text).filter((f) => !skip.has(f.id)));
  }
  return out;
}

/** A line with the value of its field drawn as dots (the whole rest of the line, comments too). */
export const masked = (line) => line.replace(/^(\s*(?:-\s+)?[^:]+:\s+)\S.*$/, `$1${DOTS}`);

/** A line near the one shown: dotted when its own name and value say it is a secret too. */
export function maskLine(line) {
  const m = /^\s*(?:-\s+)?["']?([A-Za-z_][\w.-]*)["']?:\s+(.*)$/.exec(line);
  if (!m || !secretField(m[1])) return line;
  const value = m[2].replace(/\s+#.*$/, "").replace(/^(["'])(.*)\1$/, "$2");
  // "token: body.token" says where to take it from.
  return !plainSecret(value) || /^(body|headers?|cookies?|response)\./.test(value) ? line : masked(line);
}

/** What the screen gets: where it is and a few lines around it with every found value as dots. No value. */
export function publicFindings(root, findings) {
  const lines = new Map();
  return findings.map((f) => {
    if (!lines.has(f.file)) lines.set(f.file, fs.readFileSync(path.join(root, f.file), "utf8").split(/\r?\n/));
    const all = lines.get(f.file), hidden = new Set(findings.filter((x) => x.file === f.file).map((x) => x.line));
    const indent = (l) => l.length - l.trimStart().length;
    let top = f.line;
    while (top > 0 && f.line - top < 4 && indent(all[top]) >= indent(all[f.line])) top--;
    // "body:", "send:" and "data:" alone don't say whose they are: the line above them is shown too.
    if (/^\s*(body|send|data):\s*$/.test(all[top])) {
      const inner = indent(all[top]);
      let up = top;
      while (up > 0 && top - up < 6 && indent(all[up]) >= inner) up--;
      top = up;
    }
    const snippet = all.slice(top, f.line + 1).map((l, i) => {
      const n = top + i;
      // Other lines that hold a secret are dotted too.
      return { text: hidden.has(n) ? masked(l) : maskLine(l), found: n === f.line };
    });
    const cut = Math.min(...snippet.filter((s) => s.text.trim()).map((s) => indent(s.text)));
    return { id: f.id, file: f.file, name: f.name, key: f.key, snippet: snippet.map((s) => ({ ...s, text: s.text.slice(cut) })) };
  });
}

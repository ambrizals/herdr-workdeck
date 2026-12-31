// Gets secrets by name (environment variable first, then the Keychain program) and hides every known secret value in text and data.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { programOf, readValue } from "./keychain.mjs";

export const SECRET_REF = /\$([A-Z_][A-Z0-9_]*)/g;
export const SECRET_NAME = /^[A-Z_][A-Z0-9_]*$/;
/** The names of the secrets a piece of text refers to, as "$NAME". */
export function secretNames(text) {
  return [...new Set([...String(text ?? "").matchAll(SECRET_REF)].map((m) => m[1]))];
}
/** A short mark of where a project really is: two folders of one name, or a copy of a project, are not the same. */
export function hashOf(root) {
  let real = path.resolve(root);
  try { real = fs.realpathSync(real); } catch { /* not there: the path as written */ }
  return crypto.createHash("sha256").update(real).digest("hex").slice(0, 8);
}
/** The Keychain service of a project: "workdeck-tests:", the folder name and the mark of its real path. */
export const serviceOf = (root) => `workdeck-tests:${path.basename(path.resolve(root))}:${hashOf(root)}`;
/** The service of before, by folder name alone. Never read for a run: only offered to the person to take over. */
export const oldServiceOf = (root) => `workdeck-tests:${path.basename(path.resolve(root))}`;
/** The account of a value: NAME for all environments, NAME@environment for one. */
export const accountOf = (name, environment = null) => (environment ? `${name}@${environment}` : name);
export const notSet = (name) => `${name} is not set. Set it in Herdr: Tests, Secrets.`;
export const HIDDEN = "........";
const STORAGE_MIN = 8;

/**
 * A store of secrets for one run in one environment. `keychain` is the program that reads the Keychain (default:
 * TESTS_KEYCHAIN, else "security").
 */
export function createSecrets({ root, keychain, environment = null, env = process.env } = {}) {
  const program = keychain ?? programOf(env);
  const service = serviceOf(root ?? process.cwd());
  const known = new Set();

  /** The value by name: the environment variable, else the one of this environment, else the one for all. */
  async function read(name) {
    if (env[name] !== undefined && env[name] !== "") { remember(env[name]); return env[name]; }
    for (const e of environment ? [environment, null] : [null]) {
      const value = await readValue(program, service, accountOf(name, e));
      if (value !== null && value !== "") { remember(value); return value; }
    }
    throw new Error(`${notSet(name)} Or set the environment variable ${name}.`);
  }

  /** Every later hide() removes this value. */
  function remember(value) { if (typeof value === "string" && value !== "") known.add(value); }

  /**
   * Remembers the tokens and cookie values of a Playwright storage state: every string of 8 characters or more, and the
   * strings inside JSON values. Shorter storage values are not remembered (they would hide ordinary words).
   */
  function rememberStorage(state) {
    const walk = (v) => {
      if (typeof v === "string") {
        if (v.length >= STORAGE_MIN) known.add(v);
        if (/^\s*[[{]/.test(v)) { try { walk(JSON.parse(v)); } catch { /* not JSON */ } }
      } else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === "object") Object.values(v).forEach(walk);
    };
    for (const c of state?.cookies ?? []) walk(c.value);
    for (const o of state?.origins ?? []) for (const item of o.localStorage ?? []) walk(item.value);
  }

  /** The forms a known value can take in text: as it is, URL-encoded, JSON-escaped and base64 (with and without padding). */
  function forms(v) {
    return [v, encodeURIComponent(v), JSON.stringify(v).slice(1, -1), Buffer.from(v).toString("base64"), Buffer.from(v).toString("base64url")];
  }

  /** Text with every known secret value, in any of its forms, replaced by dots. */
  function hide(text) {
    let out = String(text ?? "");
    const all = new Set([...known].flatMap(forms).filter((x) => x !== ""));
    for (const v of [...all].sort((a, b) => b.length - a.length)) out = out.split(v).join(HIDDEN);
    return out;
  }

  /** The same for any data: every string inside it is hidden; other values are kept. */
  function hideData(v) {
    if (typeof v === "string") return hide(v);
    if (Array.isArray(v)) return v.map(hideData);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, hideData(x)]));
    return v;
  }

  /**
   * A result of run.mjs with secrets hidden in its free text only: titles, messages, checks, data, given values and
   * addresses. Status, ids, causes, environment, commit, branch, type, seeds and counts are never changed.
   */
  function hideResult(r) {
    const hideCase = (c) => ({
      ...c,
      title: hide(c.title), message: c.message == null ? c.message : hide(c.message), data: hideData(c.data), given: hideData(c.given),
      checks: hideData(c.checks), evidence: c.evidence == null ? c.evidence : hideData(c.evidence),
      ...(c.needs ? { needs: c.needs.map(hideCase) } : {}),
      ...(c.rows ? { rows: c.rows.map(hideCase) } : {}),
    });
    return { ...r, addresses: hideData(r.addresses), cases: (r.cases ?? []).map(hideCase) };
  }

  return { read, remember, rememberStorage, hide, hideData, hideResult, service, known };
}

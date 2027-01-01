// The logic of the Secrets view with nothing drawn: names, the hidden field's text, the groups of the list and the
// words for them. Tested in secret-model.test.mjs.

const NAME = /^[A-Z_][A-Z0-9_]*$/;

/** A name that will do, made from what was typed: capital letters, numbers and _, not starting with a number. */
export function fixName(text) {
  const name = String(text).replace(/([a-z])([A-Z])/g, "$1_$2").toUpperCase().replace(/[^A-Z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const m = /^(\d[A-Z0-9]*)(?:_(.*))?$/.exec(name);
  return m ? `${m[2] && !/^\d/.test(m[2]) ? m[2] : "SECRET"}_${m[1]}` : name;
}

/** Why a new name will not do, or null: { words, tone, action, name }. `existing`: the names there are. */
export function nameProblem(name, existing) {
  if (name === "") return null;
  if (NAME.test(name)) return existing.includes(name) ? { words: "Already exists", tone: "warn", action: "Replace its value", name } : null;
  const fixed = fixName(name);
  const words = [/[a-z]/.test(name) && "small letters", /\s/.test(name) && "spaces", /^\d/.test(name) && "starts with a number", /[^A-Za-z0-9_\s]/.test(name) && "other signs"].filter(Boolean).join(" and ");
  return { words: words.charAt(0).toUpperCase() + words.slice(1), tone: "bad", action: fixed ? `Use ${fixed}` : "", name: fixed };
}

// ---------------------------------------------------------------- the hidden field

const FIRST = 0xe000, LAST = 0xf7ff;
/** The accents a dead key puts down first and then makes one letter of. */
const DEAD = ["´", "`", "¨", "ˆ", "˜"];

/**
 * The text field never holds the value: each letter in it is swapped for a stand-in. `text` is what the field holds
 * now (stand-ins and what was just typed), `map` stand-in -> letter, `next` the next free code. Returns
 * { value, shown, next, added } : the value as typed, what the field should hold, and the letters that are new.
 */
export function absorb(text, map, next = FIRST) {
  const letters = [...text], added = letters.filter((c) => !map.has(c));
  const value = letters.map((c) => map.get(c) ?? c).join("");
  // Swapping an accent at once would stop the letter it is about to make.
  if (added.length === 1 && DEAD.includes(added[0])) return { value, shown: text, next, added };
  if (next + added.length > LAST) { map.clear(); next = FIRST; }
  const shown = letters.map((c) => {
    const real = map.get(c);
    if (real !== undefined) return c;
    const stand = String.fromCharCode(next++);
    map.set(stand, c);
    return stand;
  }).join("");
  return { value, shown: map.size ? shown : text, next, added };
}

export const trimLineEnds = (value) => String(value ?? "").replace(/^[\r\n]+|[\r\n]+$/g, "");

/**
 * A one-line field drops or swaps the line breaks of a paste. From what arrived and what is on the clipboard: the text
 * that was really pasted (ends trimmed), and whether it had line breaks inside, which cannot be kept.
 */
export function pastedText(arrived, clipboard) {
  const clip = String(clipboard ?? "");
  if (!/[\r\n]/.test(clip)) return { text: arrived, broken: false };
  const forms = [clip, clip.replace(/\r?\n/g, ""), clip.replace(/\r?\n/g, " "), clip.replace(/[\r\n]/g, " ")];
  if (!forms.includes(arrived)) return { text: arrived, broken: false };
  const trimmed = trimLineEnds(clip);
  return { text: trimmed, broken: /[\r\n]/.test(trimmed) };
}

// ---------------------------------------------------------------- the list

export const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
export const envWords = (env) => (env ? `${cap(env)} only` : "All environments");
export const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
export const andList = (list) => (list.length < 2 ? list.join("") : `${list.slice(0, -1).join(", ")} and ${list.at(-1)}`);

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function day(iso, now = new Date()) {
  const d = new Date(iso ?? NaN);
  if (Number.isNaN(d.getTime())) return "—";
  return `${d.getDate()} ${MONTHS[d.getMonth()]}${d.getFullYear() === now.getFullYear() ? "" : ` ${d.getFullYear()}`}`;
}

const isSet = (n) => n.envVar || n.entries.length > 0;
/** The groups of the list. A row of "set" is one entry (a name with two environments has two rows). */
export function groups(names) {
  const missing = names.filter((n) => n.used && !isSet(n));
  const set = names.filter((n) => n.used && isSet(n)).flatMap((n) => (n.envVar ? [{ ...n, entry: null }] : n.entries.map((entry) => ({ ...n, entry }))));
  const unused = names.filter((n) => !n.used).flatMap((n) => n.entries.map((entry) => ({ ...n, entry })));
  return { missing, set, unused, count: { missing: missing.length, set: new Set(set.map((r) => r.name)).size, unused: unused.length } };
}

/** The names a run in this environment would not find. */
export const missingIn = (names, environment) => names.filter((n) => n.used && !n.envVar && !n.entries.some((e) => !e.env || e.env === environment));
/** The ids of the cases that need one of these. */
export const casesOf = (names) => [...new Set(names.flatMap((n) => n.cases))];

/** "14 cases · tests/config.yaml" under the first use. */
export function usedBy(n) {
  if (!n.uses.length) return { what: "No file uses it", more: "It is still in the Keychain" };
  const [first, ...rest] = n.uses;
  return { what: rest.length ? `${first.label} +${rest.length}` : first.label, more: `${n.cases.length ? many(n.cases.length, "case") : "No case yet"}  ·  ${first.file.replace(/^tests\/(?=cases\/)/, "")}` };
}

/** What a run was asked for, from its options. */
export function runAsked(args) {
  const out = { env: null, ids: [], feature: null, skip: args.includes("--skip-missing") };
  args.forEach((a, i) => {
    if (a === "--env") out.env = args[i + 1];
    if (a === "--feature") out.feature = args[i + 1];
    if (a === "--case") out.ids = String(args[i + 1]).split(",");
  });
  return out;
}

/** After a value was saved: how many of the cases that waited can run now, and what the others still wait for. */
export function afterSave(names, saved, environment) {
  const missing = missingIn(names, environment);
  const mine = names.find((n) => n.name === saved);
  const waiting = new Set(casesOf(missing));
  const can = (mine?.cases ?? []).filter((id) => !waiting.has(id)).length;
  const still = (mine?.cases ?? []).filter((id) => waiting.has(id)).length;
  return { can, still, next: missing[0] ?? null, waited: mine?.cases ?? [] };
}

/** The table of the Secrets view in a tab `width` px wide: how wide it is drawn (`wide`; more than the tab, and it
 *  scrolls sideways) and its columns, which leave room for the buttons at the end of a row. */
export const TABLE_LEAST = 760;
export function tableWidths(width) {
  const wide = Math.max(Math.floor(width) || 0, TABLE_LEAST);
  const on = wide < 1000 ? 56 : 90, buttons = 170, around = 28 + 5 * 10; // a row's padding, and the gaps between its six parts
  const rest = wide - around - buttons - on;
  return { wide, cols: { name: Math.floor(rest * 0.33), used: Math.floor(rest * 0.36), from: Math.floor(rest * 0.31), on } };
}

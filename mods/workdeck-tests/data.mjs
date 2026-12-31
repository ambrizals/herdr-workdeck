// Random test values from a seed: the same seed always gives the same values, so a run can be repeated with the same data.
import crypto from "node:crypto";

const FIRST = ["Ana", "José", "Zoë", "Søren", "Inés", "Mélanie", "Łukasz", "Émile", "Chloé", "Renée", "Núria", "Ángel", "Bjørn", "Sofía", "Françoise", "Mikaël", "Jörg", "Örjan", "Iris", "Tomás"];
const LAST = ["García", "Müller", "Núñez", "Øksnes", "Dvořák", "Gómez", "Łukasiak", "Pérez", "Nguyen", "Kowalski", "Çelik", "Sánchez", "Ødegård", "Bégin", "Silva", "O'Brien", "Smith"];
const ALNUM = "abcdefghijklmnopqrstuvwxyz0123456789";
const LETTERS = "abcdefghijklmnopqrstuvwxyzáéíóúñ ";
const DEFAULT_DATES = ["2020-01-01", "2026-12-31"];

/** A new seed for one case in one run: 16 hex characters (64 bits). */
export const newSeed = () => crypto.randomBytes(8).toString("hex");

const rotl = (x, k) => ((x << k) | (x >>> (32 - k))) >>> 0;

/**
 * Numbers in [0, 1) from a text seed: SHA-256 of the seed gives the 128-bit state of xoshiro128**, so the same seed
 * always gives the same sequence and different seeds give unrelated ones.
 */
export function rng(seed) {
  const d = crypto.createHash("sha256").update(String(seed)).digest();
  const s = [d.readUInt32LE(0), d.readUInt32LE(4), d.readUInt32LE(8), d.readUInt32LE(12)];
  if (s.every((x) => x === 0)) s[0] = 1;
  return () => {
    const result = Math.imul(rotl(Math.imul(s[1], 5) >>> 0, 7), 9) >>> 0;
    const t = (s[1] << 9) >>> 0;
    s[2] ^= s[0]; s[3] ^= s[1]; s[1] ^= s[2]; s[0] ^= s[3]; s[2] ^= t; s[3] = rotl(s[3], 11);
    s[0] >>>= 0; s[1] >>>= 0; s[2] >>>= 0; s[3] >>>= 0;
    return result / 4294967296;
  };
}

const WHOLE = /^-?\d+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const HELP = { int: "random int 1 5", amount: "random amount 1 100", date: "random date 2024-01-01 2026-12-31", text: "random text 12", one_of: "random one_of red, green, blue", full_name: "random full_name", email: "random email", uuid: "random uuid" };

/**
 * Reads a data value. A text starting with "random " is a random value (see HELP); anything else is a plain value kept as it is.
 * Returns { kind, args } for a random value or { literal } for a plain one; throws Error with a plain message when it is wrong.
 */
export function parseSpec(value) {
  if (typeof value !== "string" || !value.startsWith("random ")) return { literal: value };
  const [kind, ...args] = value.slice(7).trim().split(/\s+/);
  const need = (ok, msg) => { if (!ok) throw new Error(`${msg} (for example: ${HELP[kind]})`); };
  switch (kind) {
    case "full_name": case "email": case "uuid":
      need(args.length === 0, `random ${kind} takes no values`); return { kind, args: [] };
    case "int": case "amount": {
      need(args.length === 2 && args.every((a) => /^-?\d+(\.\d+)?$/.test(a)), `random ${kind} needs a minimum and a maximum number`);
      const [min, max] = args.map(Number);
      need(min <= max, `random ${kind}: the minimum is more than the maximum`);
      if (kind === "int") need(WHOLE.test(args[0]) && WHOLE.test(args[1]), "random int needs two whole numbers");
      return { kind, args: [min, max] };
    }
    case "date": {
      if (args.length === 0) return { kind, args: DEFAULT_DATES };
      need(args.length === 2 && args.every((a) => DAY.test(a) && Number.isFinite(Date.parse(a)) && new Date(Date.parse(a)).toISOString().slice(0, 10) === a), "random date needs two real dates as YYYY-MM-DD");
      need(args[0] <= args[1], "random date: the first date is after the second");
      return { kind, args };
    }
    case "text": {
      if (args.length === 0) return { kind, args: [12] };
      need(args.length === 1 && WHOLE.test(args[0]) && Number(args[0]) >= 1 && Number(args[0]) <= 200, "random text needs a length from 1 to 200");
      return { kind, args: [Number(args[0])] };
    }
    case "one_of": {
      const items = value.slice(value.indexOf("one_of") + 6).split(",").map((s) => s.trim());
      need(items.length >= 1 && items.every((s) => s !== ""), "random one_of needs values separated by commas, none empty");
      return { kind, args: items };
    }
    default:
      throw new Error(`unknown random kind "${kind ?? ""}"; use one of: full_name, email, int, amount, date, text, one_of, uuid`);
  }
}

const ascii = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-zA-Z0-9]+/g, ".").replace(/^\.|\.$/g, "").toLowerCase();

/** One value of a parsed spec, from a random source. */
function make(spec, rand, fullName) {
  const pick = (list) => list[Math.floor(rand() * list.length)];
  switch (spec.kind) {
    case "full_name": return `${pick(FIRST)} ${pick(LAST)}`.normalize("NFC");
    case "email": {
      const tail = Array.from({ length: 10 }, () => ALNUM[Math.floor(rand() * ALNUM.length)]).join("");
      return `${ascii(fullName ?? pick(FIRST)) || "user"}.${tail}@example.com`;
    }
    case "uuid": {
      const b = Array.from({ length: 16 }, () => Math.floor(rand() * 256));
      b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
      const x = b.map((n) => n.toString(16).padStart(2, "0")).join("");
      return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
    }
    case "int": { const [min, max] = spec.args; return Math.floor(min + rand() * (max - min + 1)); }
    case "amount": { const [min, max] = spec.args; return Math.round((min + rand() * (max - min)) * 100) / 100; }
    case "date": {
      const [a, b] = spec.args.map((d) => Date.parse(d) / 86_400_000);
      return new Date((a + Math.floor(rand() * (b - a + 1))) * 86_400_000).toISOString().slice(0, 10);
    }
    case "text": {
      let out = "";
      for (let i = 0; i < spec.args[0]; i++) out += LETTERS[Math.floor(rand() * LETTERS.length)];
      return out;
    }
    case "one_of": return pick(spec.args);
    default: throw new Error(`unknown random kind ${spec.kind}`);
  }
}

/**
 * The values of one case: every random value made from the case's seed, each key with its own sequence, so adding a key
 * does not change the others. Plain values are kept. The full name, when there is one, is the source of the email.
 */
export function generate(data, seed) {
  const out = {}, keys = Object.keys(data ?? {}), specs = {};
  for (const k of keys) specs[k] = parseSpec(data[k]);
  for (const k of keys) if (specs[k].literal !== undefined) out[k] = specs[k].literal;
  for (const k of keys) if (specs[k].literal === undefined && specs[k].kind !== "email") out[k] = make(specs[k], rng(`${seed}:${k}`));
  const fullKey = keys.find((k) => specs[k].kind === "full_name");
  for (const k of keys) if (specs[k].kind === "email") out[k] = make(specs[k], rng(`${seed}:${k}`), fullKey ? out[fullKey] : undefined);
  return out;
}

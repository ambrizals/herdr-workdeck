// The fingerprint of a case: what was confirmed (its steps, data, rows, needs, type and script), kept outside the case text.
// Title and description are not part of it. Kept in <dataDir>/confirmed.json: { "<case id>": "<fingerprint>" }.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const FILE = "confirmed.json";

/** A value with its map keys in order (at every depth); undefined becomes null. */
export function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v !== null && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().map((k) => [k, canonical(v[k])]));
  return v === undefined ? null : v;
}

/** sha256 of the case's type, script, data, rows, needs and steps (a fixed key order). */
export function fingerprint(c) {
  const basis = {
    type: c.type ?? null, script: c.script ?? null, data: c.data ?? null,
    rows: c.rows ?? null, needs: c.needs ?? [], steps: c.steps ?? [],
  };
  return crypto.createHash("sha256").update(JSON.stringify(canonical(basis))).digest("hex");
}

/**
 * Reads confirmed.json. Returns { map, damaged }: a missing file is an empty map, and a file that is not a map of
 * ids to fingerprints is damaged (its entries count as unconfirmed).
 */
export function readConfirmed(dataDir) {
  const file = path.join(dataDir, FILE);
  if (!fs.existsSync(file)) return { map: {}, damaged: false };
  try {
    const v = JSON.parse(fs.readFileSync(file, "utf8"));
    const ok = v !== null && typeof v === "object" && !Array.isArray(v) && Object.values(v).every((x) => typeof x === "string");
    return ok ? { map: v, damaged: false } : { map: {}, damaged: true };
  } catch {
    return { map: {}, damaged: true };
  }
}

/** "matches", "changed" (confirmed, but the case differs now) or "unconfirmed" (never confirmed, or the file is damaged). */
export function stateOf(dataDir, c) {
  const { map, damaged } = readConfirmed(dataDir);
  if (damaged || !Object.hasOwn(map, c.id)) return "unconfirmed";
  return map[c.id] === fingerprint(c) ? "matches" : "changed";
}

/** Confirms a case with its fingerprint. A damaged file is kept as a copy first, never overwritten silently. */
export function confirm(dataDir, id, fp) {
  if (typeof id !== "string" || typeof fp !== "string") throw new Error("confirm needs an id and a fingerprint");
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, FILE);
  const { map, damaged } = readConfirmed(dataDir);
  let copy = null;
  if (damaged) {
    copy = `${file}.broken-${Date.now()}`;
    fs.copyFileSync(file, copy);
  }
  const next = { ...map, [id]: fp };
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(tmp, file);
  return { ok: true, kept: copy };
}

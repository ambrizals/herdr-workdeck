// How careful to be with a database: local, staging or production, and the rules that follow.
//
// This guards against mistakes; it is not a security boundary. It reads SQL text, so it can't see what a function,
// a trigger or a stored procedure does, and whoever can type SQL here can also use another program. Rights belong in
// the database: sign in with a user that may not drop.
import { looksLikeProduction } from "./logic.js";
import { effectsOf } from "./lex.js";

export { effectsOf };

export const ENVIRONMENTS = [
  { key: "local", label: "Local", short: "LOCAL", tone: "grey" },
  { key: "staging", label: "Staging", short: "STAGING", tone: "amber" },
  { key: "production", label: "Production", short: "PROD", tone: "red" },
];

// readOnly: opens without editing. askName: the database's name must be typed to turn editing on. showRowSql and
// showColumnSql: the SQL is shown before it runs. offAfter: minutes until editing turns off, 0 for never.
// drop: dropping and emptying a table, "ask" or "blocked".
export const RULES = {
  local: { readOnly: false, askName: false, showRowSql: false, showColumnSql: true, offAfter: 0, drop: "ask" },
  staging: { readOnly: true, askName: false, showRowSql: false, showColumnSql: true, offAfter: 60, drop: "ask" },
  production: { readOnly: true, askName: true, showRowSql: true, showColumnSql: true, offAfter: 15, drop: "blocked" },
};

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
const str = (v) => (typeof v === "string" ? v : "");

// The settings file → { [conn.id]: { environment, name, project, rules: {only the changed ones}, protected: ["schema.table"] } }.
// Values that make no sense are left out, so the starting rules count. A damaged file is an error, so it is never written over.
export function parseSettings(text) {
  if (!str(text).trim()) return {};
  let all;
  try { all = JSON.parse(text); } catch { throw new Error("The settings of DB Explorer are not valid JSON. Fix or move the file; nothing was changed."); }
  if (!isObject(all)) throw new Error("The settings of DB Explorer do not hold a list of databases. Fix or move the file; nothing was changed.");
  const out = Object.create(null);
  for (const [id, v] of Object.entries(all)) {
    if (!isObject(v)) continue;
    const e = { ...v }; // keys a newer version wrote stay
    if (!Object.hasOwn(RULES, str(v.environment))) delete e.environment;
    e.name = str(v.name).trim();
    e.project = str(v.project).trim();
    e.protected = Array.isArray(v.protected) ? v.protected.filter((x) => typeof x === "string") : [];
    e.rules = {};
    for (const [k, value] of Object.entries(isObject(v.rules) ? v.rules : {})) {
      if (["readOnly", "askName", "showRowSql", "showColumnSql"].includes(k) && typeof value === "boolean") e.rules[k] = value;
      if (k === "offAfter" && Number.isFinite(value) && value >= 0) e.rules[k] = value;
      if (k === "drop" && ["ask", "blocked"].includes(value)) e.rules[k] = value;
    }
    out[id] = e;
  }
  return out;
}

const STAGING_WORD = /(^|[^a-z])(staging|stage|stg|uat|preprod|pre-prod|acceptance)([^a-z]|$)/i;

// guessed: from the name, not chosen by the person. A choice always wins.
export function environmentOf(conn, saved) {
  const chosen = saved?.[conn.id]?.environment;
  if (Object.hasOwn(RULES, chosen ?? "")) return { key: chosen, guessed: false };
  const names = [conn.id, conn.name, conn.project, conn.saved?.host, conn.auth?.database];
  if (names.some((n) => STAGING_WORD.test(n ?? ""))) return { key: "staging", guessed: true };
  if (conn.production || names.some((n) => looksLikeProduction(n))) return { key: "production", guessed: true };
  return { key: "local", guessed: true };
}

export const rulesOf = (conn, saved) => ({ ...RULES[environmentOf(conn, saved).key], ...saved?.[conn.id]?.rules });

// Whether the time for editing is over (since and now in milliseconds).
export const editingOver = (rules, since, now) => rules.offAfter > 0 && now - since >= rules.offAfter * 60_000;

const yes = { ok: true, needs: null, why: "" };
const no = (why) => ({ ok: false, needs: null, why });
const first = (needs, why) => ({ ok: false, needs, why });

// May this run now? { ok, needs, why }. ok false with needs null: not possible here. With needs: do that first
// ("editing": turn editing on, "name": type the database's name, "review": show the SQL and ask), then ask again.
// state: { editing, named, reviewed }. action: { type: "editing" | "rows" | "columns" | "drop" | "empty" | "other" | "sql",
//   sql and engine (for free SQL), table: { schema, name }, protected: names from the settings }.
export function mayRun(rules, state, action) {
  const s = state ?? {};
  const a = action ?? {};
  const wantName = () => (rules.askName && !s.named ? first("name", "Type the name of the database to turn editing on.") : null);
  if (a.type === "editing") return wantName() ?? yes;

  // An action nobody described is treated as the most careful kind.
  const known = ["rows", "columns", "drop", "empty", "other", "sql"].includes(a.type);
  // Only free SQL is read. The scripts of edit.js and ddl.js are known by their type (a SQLite rebuild holds a DROP TABLE).
  const fx = a.type === "sql" ? effectsOf(a.sql, a.engine) : null;
  if (fx?.client) return no("Commands of psql or mysql itself do not run here. Write SQL.");
  if (a.type === "sql" && !fx.writes) return yes;

  const guarded = (a.protected ?? []).map((n) => String(n).toLowerCase());
  const own = a.table ? [`${a.table.schema ? `${a.table.schema}.` : ""}${a.table.name}`.toLowerCase(), String(a.table.name).toLowerCase()] : [];
  const hit = guarded.find((n) => (a.table && (n.includes(".") && a.table.schema ? n === own[0] : n.split(".").at(-1) === own[1]))
    || (a.type === "sql" && (fx.names.has(n.split(".").at(-1)) || fx.names.has(n))));
  if (hit) return no(`${hit.split(".").at(-1)} is protected. It is always read-only in Herdr. Turn that off in its information.`);

  const drops = a.type === "drop" || !known || Boolean(fx?.drops);
  const empties = a.type === "empty" || !known || Boolean(fx?.empties);
  if ((drops || empties) && rules.drop === "blocked") {
    return no(drops ? "Dropping is blocked for this database. You can allow it in the database's information."
      : "Emptying a table is blocked for this database. You can allow it in the database's information.");
  }
  if (!s.editing) return wantName() ?? first("editing", "Editing is off. Turn it on to change this database.");
  if (s.reviewed) return yes;
  if (drops) return first("review", "This drops something, and its data goes with it.");
  if (empties) return first("review", "This deletes every row.");
  if (fx?.unsure) return first("review", "This runs code that can't be checked beforehand.");
  if (a.type === "columns" && rules.showColumnSql) return first("review", "Look at the SQL first.");
  if ((a.type === "rows" || a.type === "other") && rules.showRowSql) return first("review", "Look at the SQL first.");
  return yes;
}

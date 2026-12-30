// Saved connections: Postgres servers a person added by hand. No app imports, so `node --test` runs it.
// connections.json holds everything but the password; that is in the macOS Keychain.
import { checkLength, looksLikeProduction, safeHost, safePort, TIMEOUT_MS, OUTPUT_LIMIT, NULL_MARK } from "./logic.js";

export const KEYCHAIN_SERVICE = "herdr-my-db-explorer";
const ID = /^[a-z0-9]{6,20}$/;
const plain = (v) => String(v ?? "").trim();

export const newId = () => (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2)).slice(0, 12).padEnd(12, "0");

// What the form holds → an entry for connections.json (no password in it).
export function savedEntry({ id, name, host, port, user, database, ssl, password }) {
  if (!ID.test(id ?? "")) throw new Error("Not a valid connection id.");
  if (!plain(host)) throw new Error("Enter a host, such as localhost or db.example.com.");
  if (!plain(user)) throw new Error("Enter a user.");
  const e = {
    id, type: "postgres", host: safeHost(host), port: safePort(port, 5432), user: plain(user),
    database: plain(database), ssl: Boolean(ssl), password: Boolean(password),
  };
  for (const v of [name, e.user, e.database]) if (/[\u0000-\u001f]/.test(v ?? "")) throw new Error("Names may not hold control characters.");
  return { ...e, name: plain(name) || `${e.database || e.user}@${e.host}` };
}

// The text of connections.json → entries. A damaged file is an error, so it is never written over.
export function parseSaved(text) {
  if (!plain(text)) return [];
  let list;
  try { list = JSON.parse(text); } catch { throw new Error("connections.json is not valid JSON. Fix or move it; nothing was changed."); }
  if (!Array.isArray(list)) throw new Error("connections.json does not hold a list. Fix or move it; nothing was changed.");
  return list;
}

export function savedConnection(entry) {
  const e = savedEntry(entry);
  return {
    id: `pg:${e.id}`, saved: e, engine: "pg", name: e.name, image: `${e.user}@${e.host}:${e.port}`, running: true, state: "saved",
    auth: { user: e.user, database: e.database, manual: true }, project: "", folder: "",
    production: looksLikeProduction(e.name, e.host) || looksLikeProduction(e.database),
  };
}

// Reads the password of Keychain account $1 into P. `-g` tells text and hex apart; `-w` does not.
const KEYCHAIN_READ = String.raw`
keychain_read() {
  L=$(security find-generic-password -s ${KEYCHAIN_SERVICE} -a "$1" -g 2>&1 >/dev/null | grep '^password: ')
  case "$L" in
    'password: 0x'*) H="${"${"}L#password: 0x}"; H="${"${"}H%% *}"; P=$(printf %s "$H" | xxd -r -p);;
    'password: "'*) P="${"${"}L#password: \"}"; P="${"${"}P%\"}";;
    *) return 1;;
  esac
}`;

// psql runs on this computer. Every value is a positional argument or an environment variable, and
// the password comes from a private file (deleted at once) or the Keychain, never a command line.
// PGDATABASE, not -d: psql reads a -d value with "=" in it as connection settings.
export const PSQL_SCRIPT = String.raw`${KEYCHAIN_READ}
P=""
case "$7" in
  file) P="$(cat "$8")"; rm -f "$8";;
  keychain) keychain_read "$8" || { echo "ERROR:  The Keychain has no password for this connection, or it stayed locked. Edit the connection and enter it again." >&2; exit 1; };;
esac
PSQL=""
for p in /opt/homebrew/opt/libpq/bin/psql "$(command -v psql)" /opt/homebrew/opt/postgresql@*/bin/psql /usr/local/opt/libpq/bin/psql /usr/local/opt/postgresql@*/bin/psql /Applications/Postgres.app/Contents/Versions/latest/bin/psql; do
  if [ -n "$p" ] && [ -x "$p" ]; then PSQL="$p"; break; fi
done
[ -n "$PSQL" ] || { echo "ERROR:  psql was not found on this Mac. Install it with: brew install libpq" >&2; exit 127; }
unset PGSERVICE PGHOSTADDR PGPASSWORD
[ -n "$P" ] && export PGPASSWORD="$P"
export PGHOST="$1" PGPORT="$2" PGUSER="$3" PGDATABASE="$4" PGSSLMODE="$5" PGOPTIONS="$6" PGCONNECT_TIMEOUT=8 PGAPPNAME=herdr-db-explorer PGCLIENTENCODING=UTF8
"$PSQL" -X -w -q --csv -P null='${NULL_MARK}' -v ON_ERROR_STOP=1 -c "$9" | head -c ${OUTPUT_LIMIT}`;

// The arguments for `sh`. secret: { file } (a password just typed), { keychain: id } or null.
export function psqlArgs(entry, database, sql, secret, { readOnly = true } = {}) {
  // A leading backslash is a psql command, and \! would run a program on this Mac.
  if (/^\s*\\/.test(sql)) throw new Error("psql commands that start with a backslash do not run here. Write SQL.");
  const options = readOnly ? `-c default_transaction_read_only=on -c statement_timeout=${TIMEOUT_MS}` : `-c statement_timeout=${TIMEOUT_MS * 4}`;
  const [kind, ref] = secret?.file ? ["file", secret.file] : secret?.keychain ? ["keychain", secret.keychain] : ["none", ""];
  return ["-c", PSQL_SCRIPT, "sh", entry.host, String(entry.port), entry.user, database || entry.database || "postgres",
    entry.ssl ? "require" : "prefer", options, kind, ref, checkLength(sql)];
}

export function explain(message) {
  if (/unsupported startup parameter/i.test(message)) return "This address is a connection pooler that refuses read-only sessions. Use the server's direct host and port instead.";
  return message;
}

// Password file $1 → Keychain account $2, label $3, then read back to be sure. `security -i` reads its
// command from standard input and printf is part of the shell, so the password is in no process list.
export const KEYCHAIN_STORE = String.raw`${KEYCHAIN_READ}
WANT="$(cat "$1")"; rm -f "$1"
H=$(printf %s "$WANT" | od -An -v -tx1 | tr -d ' \n')
printf 'add-generic-password -U -s "%s" -a "%s" -l "%s" -X %s\n' ${KEYCHAIN_SERVICE} "$2" "$3" "$H" | security -i >/dev/null 2>&1
keychain_read "$2" && [ "$P" = "$WANT" ]`;
export const keychainLabel = (name) => `DB Explorer: ${String(name).replace(/[^\p{L}\p{N} ._@-]/gu, "_").slice(0, 80)}`;
export const keychainClearArgs = (id) => ["delete-generic-password", "-s", KEYCHAIN_SERVICE, "-a", id];

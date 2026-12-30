// How DB Explorer reaches a database: docker, psql on this computer, or Python for SQLite files.
import { appHome, checking, exec, readTextFile, writeTextFile } from "herdr";
import * as L from "./logic.js";
import * as K from "./saved.js";

export const messageOf = (e) => String(e?.message ?? e);

export async function docker(args, timeout = 60000) {
  if (checking()) throw new Error("The app is checking this mod. It runs no command.");
  const r = await exec("docker", args, { timeout }).catch((e) => { throw new Error(`Could not run docker: ${messageOf(e)}`); });
  return r;
}

// docker, with a typed password. The password lives only in this tab's memory. For each command it is
// written to a new file in a private folder (mode 700), and the shell reads the file and deletes it at
// once, before docker starts; `docker exec -e DBX_PW` passes it on. So no password file stays on disk,
// and the password never appears in a command line.
export async function dockerWith(secret, args, timeout = 60000) {
  if (!secret) return docker(args, timeout);
  if (checking()) throw new Error("The app is checking this mod. It runs no command.");
  if (secret.password == null && secret.keyring) {
    secret.password = await keyringLookup(secret.keyring);
    if (secret.password == null) throw new Error("The keyring has no password for this sign-in, or it stayed locked. Sign in again.");
  }
  await exec("sh", ["-c", 'umask 077; mkdir -p "$1" && chmod 700 "$1"', "sh", secret.dir]);
  const file = `${secret.dir}/${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  await writeTextFile(file, secret.password, null);
  try {
    return await exec("sh", ["-c", 'DBX_PW="$(cat "$1")"; rm -f "$1"; export DBX_PW; shift; exec docker "$@"', "sh", file, ...args], { timeout });
  } catch (e) {
    throw new Error(`Could not run docker: ${messageOf(e)}`);
  } finally {
    exec("rm", ["-f", file]).catch(() => {});
  }
}

// Safety gates every query passes: a remote Docker connection must be allowed first, and a
// container that looks like production must be confirmed in this session.
export const gate = { blocked: null };
export const allowedFile = () => `${appHome()}/data/workdeck-db-explorer/allowed-docker.json`;

// Remembered sign-ins: the password goes to the system keyring (libsecret, through secret-tool); the
// rest (host, port, user, database) goes to a small file that holds no password.
const KEYRING_SERVICE = "herdr-db-explorer";
const signinsFile = () => `${appHome()}/data/workdeck-db-explorer/signins.json`;
const keyringAttrs = (k) => ["service", KEYRING_SERVICE, "container", k.container, "user", k.user];

async function keyringLookup(k) {
  const r = await exec("secret-tool", ["lookup", ...keyringAttrs(k)], { timeout: 60000 }).catch(() => null);
  return r && r.code === 0 && r.stdout ? r.stdout : null;
}

// secret-tool reads the password from standard input: the same private file, read and deleted at once.
export async function keyringStore(k, password, dir) {
  await exec("sh", ["-c", 'umask 077; mkdir -p "$1" && chmod 700 "$1"', "sh", dir]);
  const file = `${dir}/${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  await writeTextFile(file, password, null);
  try {
    const r = await exec("sh", ["-c", 'f="$1"; shift; secret-tool store "$@" < "$f"; s=$?; rm -f "$f"; exit $s', "sh", file,
      `--label=DB Explorer: ${k.user} on ${k.container}`, ...keyringAttrs(k)], { timeout: 60000 });
    if (r.code !== 0) throw new Error(r.stderr.trim() || "The keyring did not take the password.");
  } finally {
    exec("rm", ["-f", file]).catch(() => {});
  }
}

export const keyringClear = (k) => exec("secret-tool", ["clear", ...keyringAttrs(k)], { timeout: 30000 }).catch(() => null);

export async function readSignins() {
  try { return JSON.parse((await readTextFile(signinsFile())) || "[]"); } catch { return []; }
}

export async function writeSignins(change) {
  await exec("mkdir", ["-p", `${appHome()}/data/workdeck-db-explorer`]);
  const old = await readTextFile(signinsFile()).catch(() => null);
  let list = [];
  try { list = JSON.parse(old || "[]"); } catch { list = []; }
  await writeTextFile(signinsFile(), JSON.stringify(change(list), null, 2), old);
}

// Saved connections (saved.js): the list is a file without passwords, the passwords are in the Keychain.
export const connectionsFile = () => `${appHome()}/data/workdeck-db-explorer/connections.json`;

export async function changeSaved(change) {
  await exec("mkdir", ["-p", `${appHome()}/data/workdeck-db-explorer`]);
  const old = await readTextFile(connectionsFile());
  await writeTextFile(connectionsFile(), JSON.stringify(change(K.parseSaved(old)), null, 2), old);
  await exec("chmod", ["600", connectionsFile()]).catch(() => {});
}

// A private file (folder mode 700) that holds a password until the next command has read it.
export async function secretFile(dir, password) {
  await exec("sh", ["-c", 'umask 077; mkdir -p "$1" && chmod 700 "$1"', "sh", dir]);
  const file = `${dir}/${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`;
  await writeTextFile(file, password, null);
  return file;
}

export async function runSaved(entry, database, sql, options, typed = null) {
  if (checking()) throw new Error("The app is checking this mod. It runs no command.");
  const file = typed ? await secretFile(typed.dir, typed.password) : null;
  try {
    const secret = file ? { file } : entry.password ? { keychain: entry.id } : null;
    const r = await exec("sh", K.psqlArgs(entry, database, sql, secret, options), { timeout: L.TIMEOUT_MS * 4 + 10000 });
    const err = L.errorText(r.stderr);
    if (err) throw new Error(K.explain(err));
    if (r.code !== 0 && !r.stdout) throw new Error(r.stderr.trim() || `psql stopped with code ${r.code}.`);
    return r.stdout;
  } finally {
    if (file) exec("rm", ["-f", file]).catch(() => {});
  }
}

// A SQLite file runs on this computer, with Python 3.
const NO_PYTHON = "SQLite files need Python 3 (python3). Install it, then click Load again.";
export const sqliteFilesFile = () => `${appHome()}/data/workdeck-db-explorer/sqlite-files.json`;

export async function python(args, timeout) {
  const r = await exec("python3", args, { timeout }).catch(() => null);
  if (!r || r.code === 127) throw new Error(NO_PYTHON);
  return r;
}

// The only way to a database. Reads go through `readSql`, which the server also holds read-only.
// Writes go through guard.js, which asks for permission first and then calls `writeSql`.
async function runSql(conn, database, sql, options) {
  if (conn.engine === "sqlite") {
    const r = await python(L.sqliteArgs(conn.path, sql, options), L.TIMEOUT_MS * 4 + 10000);
    const err = L.errorText(r.stderr);
    if (err) throw new Error(err);
    if (r.code !== 0) throw new Error(r.stderr.trim() || `python3 stopped with code ${r.code}.`);
    return r.stdout;
  }
  if (!conn.saved && gate.blocked) throw new Error(gate.blocked);
  if (conn.production && !conn.confirmed) throw new Error("This database looks like production. Confirm it in the sidebar first.");
  if (conn.saved) return runSaved(conn.saved, database, sql, options);
  const r = await dockerWith(conn.auth.password?.session ? conn.secret : null, L.dockerArgs(conn, database, sql, options));
  const err = L.errorText(r.stderr);
  if (err) throw new Error(err);
  if (r.code !== 0 && !r.stdout) throw new Error(r.stderr.trim() || `The command stopped with code ${r.code}.`);
  return r.stdout;
}

/** Runs statements that read. The session is read-only, so the server refuses anything else. */
export const readSql = (conn, database, sql, { limitRows = false } = {}) => runSql(conn, database, sql, { readOnly: true, limitRows });

/** Runs statements that change something. Only guard.js may call this. */
export const writeSql = (conn, database, sql) => runSql(conn, database, sql, { readOnly: false });

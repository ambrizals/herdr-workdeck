// For the tests against real databases: runs SQL the way main.js does, in the containers herdr-test-pg and
// herdr-test-mysql and in temporary SQLite files. Only those containers, by name.
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as L from "./logic.js";

const up = (name) => { try { return execFileSync("docker", ["inspect", "-f", "{{.State.Running}}", name], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim() === "true"; } catch { return false; } };
const CONN = {
  pg: { id: "herdr-test-pg", engine: "pg", auth: { user: "shop", password: { env: "POSTGRES_PASSWORD" }, database: "shop" } },
  mysql: { id: "herdr-test-mysql", engine: "mysql", auth: { user: "root", password: { env: "MYSQL_ROOT_PASSWORD" }, database: "" } },
};

// A database of its own on each engine: { engine, db, run(sql, options) → stdout (throws like runSql), more(sql) in the background, close() }.
export function open(engine) {
  const name = `dbc_${process.pid}_${Math.random().toString(36).slice(2, 8)}`;
  if (engine === "sqlite") {
    if (spawnSync("python3", ["-c", "import sqlite3"]).status !== 0) return null;
    const dir = mkdtempSync(join(tmpdir(), "dbc-"));
    const file = join(dir, "t.db");
    execFileSync("python3", ["-c", "import sqlite3, sys; c = sqlite3.connect(sys.argv[1]); c.execute('create table x(a)'); c.execute('drop table x'); c.commit()", file]);
    return kit(engine, "main", "python3", (sql, o) => L.sqliteArgs(file, sql, o), () => rmSync(dir, { recursive: true, force: true }), file);
  }
  const conn = CONN[engine];
  if (!up(conn.id)) return null;
  const admin = (sql) => call("docker", L.dockerArgs(conn, engine === "pg" ? "shop" : "", sql, { readOnly: false }));
  admin(`CREATE DATABASE ${name}`);
  return kit(engine, name, "docker", (sql, o) => L.dockerArgs(conn, name, sql, o), () => admin(`DROP DATABASE ${name}${engine === "pg" ? " WITH (FORCE)" : ""}`));
}

function result(r) {
  const err = L.errorText(r.stderr);
  if (err) throw new Error(err);
  if (r.status !== 0 && !r.stdout) throw new Error(r.stderr.trim() || `code ${r.status}`);
  return r.stdout;
}
const call = (cmd, args) => result(spawnSync(cmd, args, { encoding: "utf8", maxBuffer: 64e6 }));

function kit(engine, db, cmd, args, close, file) {
  const run = (sql, o = { readOnly: false }) => call(cmd, args(sql, o));
  return {
    engine, db, file, run, close,
    rows: (sql) => L.parseOutput(engine, run(sql)).rows,
    more: (sql) => new Promise((done) => {
      const p = spawn(cmd, args(sql, { readOnly: false }));
      let stdout = "";
      let stderr = "";
      p.stdout.on("data", (d) => { stdout += d; });
      p.stderr.on("data", (d) => { stderr += d; });
      p.on("close", (status) => { try { done({ out: result({ stdout, stderr, status }) }); } catch (error) { done({ error }); } });
    }),
    columns: (table) => L.parseColumns(engine, run(L.columnsSql(engine, db, table), { readOnly: true })),
    indexes: (table) => L.parseIndexes(engine, run(L.indexesSql(engine, db, table), { readOnly: true })),
    links: (table) => L.parseForeignKeys(engine, run(L.foreignKeysSql(engine, db, table), { readOnly: true })),
  };
}

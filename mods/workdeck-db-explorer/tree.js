// The list at the left as flat rows of one height: projects, connections, databases, schemas, groups
// (Tables, Views, Types and so on) and the things in them. No app imports, so `node --test` runs it.
import { SYSTEM_DATABASES } from "./logic.js";

/** Groups that start open. The rest show their count and open on a click. */
const OPEN_GROUPS = new Set(["table", "view"]);

/** Whether a schema or a group is open: `folds` holds only what the person changed. */
export function isOpen(folds, key, start) { return key in folds ? folds[key] : start; }

/** Whether an object holds rows to look at. */
export const hasRows = (o) => ["table", "view", "matview", "foreign", "virtual"].includes(o?.kind);

export const projectName = (conn) => conn.project || (conn.saved ? "Saved connections" : conn.engine === "sqlite" ? "Other SQLite files" : "Other containers");

/**
 * conns, open: as DB Explorer keeps them ({connId: {expanded, databases, dbs: {name: {expanded, items}}}}).
 * group(items, engine, filter) → [{schema, groups: [{kind, label, items}]}] without empty groups.
 * extra(conn, state) → { rows, stop }: rows right under a connection, such as "Stopped. Click to start it."
 */
export function buildTree(conns, open, { filter = "", showSystem = false, pinned = null, folds = {}, group, extra = () => ({ rows: [] }) }) {
  const rows = [];
  const filtering = String(filter).trim() !== "";
  const mine = pinned ? conns.filter((c) => c.project === pinned) : [];
  const rest = mine.length ? conns.filter((c) => c.project !== pinned) : conns;
  let last = null;
  for (const conn of [...mine, ...(mine.length && rest.length ? [null] : []), ...rest]) {
    if (!conn) { rows.push({ kind: "section", key: "sec/other", text: "Other databases" }); last = null; continue; }
    const isMine = mine.length > 0 && conn.project === pinned;
    const project = projectName(conn);
    if (project !== last) { rows.push({ kind: "project", key: `p/${project}`, project, folder: conn.folder, pinned: isMine }); last = project; }
    const cs = open[conn.id];
    const expanded = Boolean(cs?.expanded);
    rows.push({ kind: "conn", key: `c/${conn.id}`, conn, expanded, pinned: isMine });
    if (!expanded) continue;
    const more = extra(conn, cs);
    rows.push(...more.rows);
    if (more.stop) continue;
    if (cs.loading && !cs.databases) rows.push({ kind: "note", key: `cn/${conn.id}`, depth: 1, text: "Loading databases…" });
    if (cs.error) rows.push({ kind: "note", key: `ce/${conn.id}`, depth: 1, text: cs.error, tone: "error" });
    const system = SYSTEM_DATABASES[conn.engine];
    const names = (cs.databases ?? []).filter((d) => showSystem || conn.saved || !system.has(d) || cs.dbs?.[d]?.expanded);
    for (const db of names) {
      const ds = cs.dbs?.[db];
      // A SQLite file is one database: its groups show right under the file.
      const file = conn.engine === "sqlite";
      const dbOpen = file || Boolean(ds?.expanded) || (filtering && Boolean(ds?.items));
      const schemas = ds?.items && dbOpen ? group(ds.items, conn.engine, filter) : [];
      if (filtering && ds?.items && !schemas.length) continue;
      if (!file) rows.push({ kind: "db", key: `d/${conn.id}/${db}`, conn, db, expanded: dbOpen, system: system.has(db), loading: Boolean(ds?.loading) });
      if (!dbOpen) continue;
      if (ds?.loading && !ds.items) rows.push({ kind: "note", key: `dn/${conn.id}/${db}`, depth: 2, text: "Loading…" });
      if (ds?.error) rows.push({ kind: "note", key: `de/${conn.id}/${db}`, depth: 2, text: ds.error, tone: "error" });
      if (ds?.items && !schemas.length && !filtering) rows.push({ kind: "note", key: `dz/${conn.id}/${db}`, depth: 2, text: "Nothing here yet" });
      const base = file ? 1 : 2;
      const named = schemas.filter((s) => s.schema);
      const first = named.find((s) => s.schema === "public") ?? named[0];
      for (const s of schemas) {
        const at = `${conn.id}/${db}/${s.schema}`;
        let depth = base;
        if (s.schema) {
          const key = `s/${at}`;
          const on = filtering || isOpen(folds, key, s === first);
          rows.push({ kind: "schema", key, conn, db, schema: s.schema, expanded: on, start: s === first, depth });
          if (!on) continue;
          depth += 1;
        }
        for (const g of s.groups) {
          const key = `g/${at}/${g.kind}`;
          const start = OPEN_GROUPS.has(g.kind);
          const on = filtering || isOpen(folds, key, start);
          rows.push({ kind: "group", key, conn, db, schema: s.schema, group: g.kind, label: g.label, count: g.items.length, expanded: on, start, depth });
          if (on) for (const item of g.items) rows.push({ kind: "object", key: `o/${at}/${g.kind}/${item.name}/${item.detail ?? ""}`, conn, db, object: item, depth: depth + 1 });
        }
      }
    }
  }
  return rows;
}

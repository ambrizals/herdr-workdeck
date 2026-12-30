// The changes a person made to the rows of one table and has not saved. No app imports, so `node --test` runs it.
//
// A state is plain data and is never changed in place: every action gives a new one, so undo is a list of
// old states, and a draft on disk is the state as JSON.
//   { updates: {id: {key, before, after}}, deletes: {id: {key, before}}, inserts: [{id, values}] }
// `id` is the row's key values as JSON. A column missing from an insert's values gets the table's default.

export const none = () => ({ updates: {}, deletes: {}, inserts: [] });

export const rowId = (key) => JSON.stringify(Object.values(key).map((v) => (v === undefined ? null : v)));

export const counts = (p) => {
  const edited = Object.keys(p.updates).length, added = p.inserts.length, deleted = Object.keys(p.deletes).length;
  return { edited, added, deleted, all: edited + added + deleted };
};
export const isEmpty = (p) => counts(p).all === 0;

const same = (a, b) => a === b || (typeof a === "object" && typeof b === "object" && JSON.stringify(a) === JSON.stringify(b));

const without = (map, id) => { const next = { ...map }; delete next[id]; return next; };

/** Sets one cell of a saved row. Back to its saved value: the change is gone. */
export function setCell(p, key, column, saved, value) {
  const id = rowId(key);
  const old = p.updates[id] ?? { key, before: {}, after: {} };
  const was = column in old.before ? old.before[column] : saved;
  let { before, after } = old;
  if (same(value, was)) { before = without(before, column); after = without(after, column); } else {
    before = { ...before, [column]: was };
    after = { ...after, [column]: value };
  }
  return { ...p, updates: Object.keys(after).length ? { ...p.updates, [id]: { key, before, after } } : without(p.updates, id) };
}

/** Sets one cell of a new row; `undefined` is the table's default. */
export const setNew = (p, id, column, value) => ({
  ...p,
  inserts: p.inserts.map((x) => (x.id !== id ? x : { ...x, values: value === undefined ? without(x.values, column) : { ...x.values, [column]: value } })),
});

let count = 0;
/** Adds new rows on top of the ones already there. */
export function insert(p, rows) {
  const added = rows.map((values) => ({ id: `new-${Date.now().toString(36)}-${++count}`, values }));
  return { ...p, inserts: [...added, ...p.inserts] };
}

/** Marks saved rows as deleted; their edits go. rows: [{key, before}] */
export function remove(p, rows) {
  const updates = { ...p.updates };
  const deletes = { ...p.deletes };
  for (const r of rows) { const id = rowId(r.key); delete updates[id]; deletes[id] = r; }
  return { ...p, updates, deletes };
}

export const removeNew = (p, ids) => ({ ...p, inserts: p.inserts.filter((x) => !ids.includes(x.id)) });
/** Takes back everything done to one row. */
export const revert = (p, id) => ({ updates: without(p.updates, id), deletes: without(p.deletes, id), inserts: p.inserts.filter((x) => x.id !== id) });

/** The order they run in: deletes first, so a new row can take a value a deleted one had. */
export const toChanges = (p) => [
  ...Object.entries(p.deletes).map(([id, d]) => ({ type: "delete", key: d.key, before: d.before, id })),
  ...Object.entries(p.updates).map(([id, u]) => ({ type: "update", key: u.key, before: u.before, after: u.after, id })),
  ...p.inserts.map((x) => ({ type: "insert", values: x.values, id: x.id })),
];

/** Someone else changed a row. `now` is the row as it is (null: it is gone). Mine: my values stay, on top of theirs. */
export function keepMine(p, id, now) {
  if (!now) return revert(p, id);
  const of = (before) => Object.fromEntries(Object.keys(before).map((c) => [c, c in now ? now[c] : before[c]]));
  if (p.deletes[id]) return { ...p, deletes: { ...p.deletes, [id]: { ...p.deletes[id], before: of(p.deletes[id].before) } } };
  if (!p.updates[id]) return p;
  const u = p.updates[id];
  return { ...p, updates: { ...p.updates, [id]: { ...u, before: of(u.before) } } };
}

/** Theirs: the columns they changed lose my value; my other columns stay. */
export function useTheirs(p, id, now) {
  const u = p.updates[id];
  if (!now || !u) return revert(p, id);
  const keep = Object.keys(u.after).filter((c) => same(now[c], u.before[c]));
  const pick = (m) => Object.fromEntries(keep.map((c) => [c, m[c]]));
  return { ...p, updates: keep.length ? { ...p.updates, [id]: { ...u, before: pick(u.before), after: pick(u.after) } } : without(p.updates, id) };
}

/** The columns of a change that no longer hold what the person saw: [{column, was, now, mine}]. */
export function differences(p, id, now) {
  const c = p.updates[id] ?? p.deletes[id];
  if (!c || !now) return [];
  return Object.keys(c.before).filter((k) => k in now && !same(now[k], c.before[k])).map((column) => ({ column, was: c.before[column], now: now[column], mine: c.after?.[column] }));
}

/** Text from the clipboard → rows of new values. A first line with the names of columns says where they go. */
export function pastedRows(text, columns, parseCsv) {
  const clean = String(text ?? "").replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  if (!clean.trim()) return [];
  const lines = clean.includes("\t") ? clean.split("\n").map((l) => l.split("\t")) : parseCsv(clean);
  const names = new Set(columns);
  const head = lines[0].length && lines[0].every((c) => names.has(c.trim())) ? lines.shift().map((c) => c.trim()) : columns;
  return lines.map((cells) => Object.fromEntries(cells.slice(0, head.length).map((v, i) => [head[i], v === "NULL" || v === "\\N" ? null : v])));
}

/** A draft from disk, or null when it is not one. special: values that must be the same object again, like DEFAULT. */
export function parseDraft(value, special = []) {
  const back = (v) => (v && typeof v === "object" ? special.find((x) => same(x, v)) ?? v : v);
  const all = (m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, back(v)]));
  if (value?.updates) value = { ...value, updates: Object.fromEntries(Object.entries(value.updates).map(([id, u]) => [id, { ...u, after: all(u.after ?? {}) }])) };
  if (Array.isArray(value?.inserts)) value = { ...value, inserts: value.inserts.map((x) => ({ ...x, values: all(x.values ?? {}) })) };
  return value && typeof value.updates === "object" && typeof value.deletes === "object" && Array.isArray(value.inserts) && !isEmpty(value) ? value : null;
}

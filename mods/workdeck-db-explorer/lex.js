// Reads SQL as tokens, the way each database (and its client program) does, and says what a piece of SQL would do.
// Whether a backslash in a string is special depends on a server setting, so what counts for safety is read both
// ways and the stricter answer wins.

const WORD = /[\p{L}_\u0080-\uffff][\p{L}\p{N}_$\u0080-\uffff]*/uy;
const NUMBER = /\d[\w.]*/y;
const DOLLAR = /\$(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*)?\$/y;
const at = (re, s, i) => { re.lastIndex = i; return re.exec(s)?.[0] ?? null; };

// Tokens { type, text, start, end, depth, open }: word (lower case in `word`), name (quoted; `name`), string (`value`
// is the raw inside), number, op, comment, end (a semicolon), client (a command of psql or mysql itself).
// open: the quote or comment never closes.
export function lex(sql, engine, backslash = engine === "mysql") {
  const s = String(sql ?? "");
  const out = [];
  let depth = 0;
  let i = 0;
  const push = (type, end, more) => { out.push({ type, text: s.slice(i, end), start: i, end, depth, ...more }); i = end; };
  // To the closing quote; a doubled quote stays inside.
  const quoted = (from, q, escapes) => {
    let j = from;
    while (j < s.length) {
      if (escapes && s[j] === "\\") { j += 2; continue; }
      if (s[j] === q) { if (s[j + 1] === q) { j += 2; continue; } return j; }
      j++;
    }
    return -1;
  };
  const quote = (type, from, q, escapes) => {
    const j = quoted(from, q, escapes);
    const inside = s.slice(from, j < 0 ? s.length : j);
    push(type, j < 0 ? s.length : j + 1, { open: j < 0, [type === "name" ? "name" : "value"]: type === "name" ? inside.split(q + q).join(q) : inside });
  };
  while (i < s.length) {
    const c = s[i];
    const two = s.slice(i, i + 2);
    if (/\s/.test(c)) { i++; continue; }
    if ((two === "--" && (engine !== "mysql" || i + 2 >= s.length || /[\s\u0000-\u001f]/.test(s[i + 2]))) || (c === "#" && engine === "mysql")) {
      const e = s.indexOf("\n", i);
      push("comment", e < 0 ? s.length : e);
      continue;
    }
    if (two === "/*") {
      // MySQL runs what is inside /*! ... */ and /*M! ... */.
      const runs = engine === "mysql" ? at(/\/\*M?!\d*/y, s, i) : null;
      if (runs) { push("comment", i + runs.length); continue; }
      let j = i + 2;
      let level = 1;
      while (j < s.length && level) {
        const x = s.slice(j, j + 2);
        if (x === "*/") { level--; j += 2; } else if (x === "/*" && engine === "pg") { level++; j += 2; } else j++;
      }
      push("comment", Math.min(j, s.length), { open: level > 0 });
      continue;
    }
    if (two === "*/" && engine === "mysql") { push("comment", i + 2); continue; }
    if (c === "'") { quote("string", i + 1, "'", backslash); continue; }
    if ((c === "e" || c === "E") && s[i + 1] === "'" && engine === "pg") { quote("string", i + 2, "'", true); continue; }
    if (c === '"') { if (engine === "mysql") quote("string", i + 1, '"', backslash); else quote("name", i + 1, '"', false); continue; }
    if (c === "`" && engine !== "pg") { quote("name", i + 1, "`", false); continue; }
    if (c === "[" && engine === "sqlite") { const e = s.indexOf("]", i); push("name", e < 0 ? s.length : e + 1, { name: s.slice(i + 1, e < 0 ? s.length : e), open: e < 0 }); continue; }
    if (c === "$" && engine === "pg") {
      const tag = at(DOLLAR, s, i);
      if (tag) {
        const e = s.indexOf(tag, i + tag.length);
        push("string", e < 0 ? s.length : e + tag.length, { value: s.slice(i + tag.length, e < 0 ? s.length : e), dollar: true, open: e < 0 });
        continue;
      }
    }
    if (c === "\\" && engine !== "sqlite") {
      // \g and \G end a statement in the mysql client.
      if (engine === "mysql" && /[gG]/.test(s[i + 1] ?? "")) push("end", i + 2);
      else push("client", i + 2);
      continue;
    }
    if (c === ";") { push("end", i + 1); continue; }
    const w = at(WORD, s, i);
    if (w) { push("word", i + w.length, { word: w.toLowerCase() }); continue; }
    const n = at(NUMBER, s, i);
    if (n) { push("number", i + n.length); continue; }
    if (c === ")") depth = Math.max(0, depth - 1);
    push("op", i + 1);
    if (c === "(") depth++;
  }
  return out;
}

// The statements, as lists of tokens without comments. The body of a trigger or routine (BEGIN ... END) stays whole.
export function statements(tokens) {
  const out = [];
  let cur = [];
  let body = 0;
  const live = tokens.filter((t) => t.type !== "comment");
  for (let i = 0; i < live.length; i++) {
    const t = live[i];
    const routine = cur[0]?.word === "create" && cur.some((x) => ["trigger", "function", "procedure", "event"].includes(x.word));
    if (routine && (t.word === "begin" || t.word === "case")) body++;
    if (routine && t.word === "end" && body) {
      const next = live[i + 1]?.word;
      if (next === "case") { cur.push(t); i++; body--; cur.push(live[i]); continue; }
      if (!["if", "loop", "while", "repeat", "for"].includes(next)) body--;
    }
    if (t.type === "end" && !(body && t.text === ";")) { if (cur.length) out.push(cur); cur = []; body = 0; continue; }
    cur.push(t);
  }
  if (cur.length) out.push(cur);
  return out;
}

const READS = new Set(["select", "show", "describe", "desc", "explain", "with", "values", "table", "help", "pragma", "use", "analyze"]);
const WRITES = new Set(["insert", "update", "delete", "merge", "replace", "truncate", "drop", "create", "alter", "into"]);
const CLIENT_WORDS = new Set(["source", "system", "delimiter", "tee", "pager", "edit"]);
const HIDES = new Set(["do", "execute", "prepare", "call", "exec"]); // what these run is text, or stored on the server

function effectsOfTokens(tokens, engine) {
  const e = { writes: false, columns: false, drops: false, empties: false, unsure: false, client: false, names: new Set() };
  if (tokens.some((t) => t.type === "client")) e.client = true;
  if (tokens.some((t) => t.open)) e.unsure = true;
  for (const st of statements(tokens)) {
    const words = st.map((t) => t.word ?? "");
    const first = words.find((w, i) => st[i].type !== "op" || st[i].text !== "(") ?? "";
    for (const t of st) if (t.type === "name") e.names.add(t.name.toLowerCase()); else if (t.word) e.names.add(t.word);
    if (engine === "mysql" && CLIENT_WORDS.has(first)) e.client = true;
    if (!READS.has(first)) e.writes = true;
    // A pragma with a value sets something; only the ones that ask are reads.
    if (first === "pragma" && st.some((t) => t.text === "=" || t.text === "(") && !/^(table_|index_|foreign_key_|database_list|function_|module_|collation_|integrity_check|quick_check)/.test(words[1] ?? "")) e.writes = true;
    if (first === "analyze" || (first === "use" && engine === "pg")) e.writes = true;
    if (["alter", "create", "comment", "rename"].includes(first) || words.includes("alter")) e.columns = true;
    if (HIDES.has(first)) e.unsure = true;
    const runsText = words.some((w) => HIDES.has(w) || /^dblink|^query_to_xml|^lo_|^pg_(terminate|cancel)|^setval$|^load_extension$|^writable_schema$/.test(w));
    if (words.some((w) => /^dblink|^query_to_xml|^load_extension$|^writable_schema$/.test(w))) { e.unsure = true; e.writes = true; }
    for (let i = 0; i < st.length; i++) {
      const t = st[i];
      if (t.type === "string" && (t.dollar || runsText) && /\b(drop|truncate)\b/i.test(t.value)) { e.drops = true; e.writes = true; }
      if (!WRITES.has(t.word)) continue;
      const before = words[i - 1] ?? "";
      const after = words[i + 1] ?? "";
      if (st[i - 1]?.text === ".") continue; // a column, as in t.delete
      const call = st[i + 1]?.text === "(";
      if (call && ["replace", "insert", "truncate"].includes(t.word)) continue; // functions with these names
      e.writes = true;
      if (t.word === "drop") {
        if (first !== "alter" || ["partition", "table"].includes(after)) e.drops = true;
        else e.columns = true;
      }
      if (t.word === "replace" && first === "create" && after === "table") e.drops = true; // MariaDB: CREATE OR REPLACE TABLE
      if (t.word === "truncate") e.empties = true;
      if (t.word === "delete" && !["on", "after", "before", "or", "of", "for", "instead"].includes(before)) {
        // DELETE FROM without WHERE empties the table.
        let from = false;
        let where = false;
        for (let j = i + 1; j < st.length && st[j].depth >= t.depth; j++) {
          if (st[j].depth !== t.depth) continue;
          if (words[j] === "from") from = true;
          if (words[j] === "where") where = true;
        }
        if (from && !where) e.empties = true;
      }
    }
    if (first === "alter" && words.includes("discard")) e.drops = true;
    if (first === "alter" && words.includes("truncate")) e.empties = true;
  }
  return e;
}

// What the SQL would do. Without an engine: as strict as the strictest.
export function effectsOf(sql, engine) {
  const ways = [["pg", false], ["pg", true], ["mysql", true], ["mysql", false], ["sqlite", false]].filter(([e]) => !engine || e === engine);
  const all = ways.map(([e, backslash]) => effectsOfTokens(lex(sql, e, backslash), e));
  const any = (k) => all.some((e) => e[k]);
  // When the readings differ in what they do, the text holds something odd.
  const differ = all.some((e) => e.writes !== all[0].writes || e.drops !== all[0].drops || e.empties !== all[0].empties);
  return {
    writes: any("writes") || any("client"), columns: any("columns"), drops: any("drops"), empties: any("empties"),
    unsure: any("unsure") || (Boolean(engine) && differ), client: engine ? any("client") : all[0].client || all[2].client, names: new Set(all.flatMap((e) => [...e.names])),
  };
}

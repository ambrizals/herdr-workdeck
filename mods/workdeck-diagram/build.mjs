// What agents draw with: tables with columns and keys, classes, shapes and links, by name. Sizes, places and the ways of
// lines are worked out here. A person's own shapes and places stay as they are. No file system in here.
import { layout } from "./layout.mjs";
import { route } from "./route.mjs";
import { child, node, page, tidy, write } from "./tree.mjs";
import { blank, escape, normal } from "./xml.mjs";

const COLORS = { blue: ["#dae8fc", "#6c8ebf"], green: ["#d5e8d4", "#82b366"], yellow: ["#fff2cc", "#d6b656"], orange: ["#ffe6cc", "#d79b00"], red: ["#f8cecc", "#b85450"], violet: ["#e1d5e7", "#9673a6"], gray: ["#f5f5f5", "#666666"], white: ["#ffffff", "#000000"] };
const BASE = "whiteSpace=wrap;html=1;";
const SHAPES = {
  box: [`rounded=1;arcSize=8;${BASE}`, 140, 60], ellipse: [`ellipse;${BASE}`, 140, 80], circle: [`ellipse;aspect=fixed;${BASE}`, 120, 120], diamond: [`rhombus;${BASE}`, 140, 100],
  database: [`shape=cylinder3;${BASE}boundedLbl=1;backgroundOutline=1;size=12;`, 120, 80], store: [`shape=partialRectangle;${BASE}left=0;right=0;`, 160, 40], actor: ["shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;", 34, 64],
  note: [`shape=note;${BASE}size=14;align=left;verticalAlign=top;spacingLeft=6;spacingTop=2;`, 170, 70], text: [`text;html=1;whiteSpace=wrap;align=left;verticalAlign=top;strokeColor=none;fillColor=none;`, 200, 30],
  group: [`swimlane;${BASE}startSize=30;collapsible=0;rounded=1;arcSize=3;fontStyle=1;swimlaneFillColor=none;`, 200, 120],
};
const CARD = "swimlane;fontStyle=1;align=center;verticalAlign=top;childLayout=stackLayout;horizontal=1;startSize=28;horizontalStack=0;resizeParent=1;resizeParentMax=0;resizeLast=0;collapsible=0;marginBottom=0;whiteSpace=wrap;html=1;";
const ROW = "text;strokeColor=none;fillColor=none;align=left;verticalAlign=top;spacingLeft=6;spacingRight=4;overflow=hidden;rotatable=0;points=[[0,0.5],[1,0.5]];portConstraint=eastwest;whiteSpace=wrap;html=1;";
const RULE = "line;strokeWidth=1;fillColor=none;align=left;verticalAlign=middle;spacingTop=-1;spacingLeft=3;spacingRight=3;rotatable=0;labelPosition=right;points=[];portConstraint=eastwest;";
const LINE = "edgeStyle=orthogonalEdgeStyle;rounded=1;arcSize=8;html=1;", ER = "endSize=10;startSize=10;endFill=0;startFill=0;";
export const KINDS = {
  "arrow": "endArrow=block;endFill=1;", "both": "endArrow=block;endFill=1;startArrow=block;startFill=1;", "line": "endArrow=none;",
  "many-to-one": `startArrow=ERzeroToMany;endArrow=ERmandOne;${ER}`, "one-to-many": `startArrow=ERmandOne;endArrow=ERzeroToMany;${ER}`, "one-to-one": `startArrow=ERzeroToOne;endArrow=ERmandOne;${ER}`, "many-to-many": `startArrow=ERzeroToMany;endArrow=ERzeroToMany;${ER}`,
  "inherits": "endArrow=block;endFill=0;endSize=14;", "implements": "endArrow=block;endFill=0;endSize=14;dashed=1;", "uses": "endArrow=open;endFill=0;dashed=1;", "has": "startArrow=diamondThin;startFill=0;startSize=16;endArrow=none;", "owns": "startArrow=diamondThin;startFill=1;startSize=16;endArrow=none;",
};
export const SHAPE_KINDS = Object.keys(SHAPES), COLOR_NAMES = Object.keys(COLORS);
const HEAD = 28, RH = 24, GAP = 8, MOST = 3000;
const fail = (m) => { throw new Error(m); }, list = (v, what) => (v === undefined || v === null ? [] : Array.isArray(v) ? v : fail(`${what} must be a list`));
const own = (o, k, what) => (Object.hasOwn(o, k) ? o[k] : fail(`Unknown ${what} "${k}". Use ${Object.keys(o).join(", ")}`));
const num = (v, what) => (v === undefined || v === null ? null : Number.isFinite(v) && Math.abs(v) < 1e6 ? v : fail(`${what} isn't a number`));
const idOf = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^\p{L}\p{N}_]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
const html = (s) => String(s).replace(/[&<>"]/g, (c) => escape(c)).replace(/\n/g, "<br>");
const words = (s) => String(s ?? "").replace(/<br\s*\/?>|<\/(?:div|p)>/gi, "\n").replace(/<[^>]*>/g, "").replace(/&nbsp;|\u00a0/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/ {2,}/g, " ").trim();
const wide = (s, size = 12) => Math.max(0, ...String(s).split("\n").map((l) => [...l].length)) * size * 0.58;
const paint = (c) => { const [f, s] = own(COLORS, String(c).toLowerCase().replace("grey", "gray").replace("purple", "violet"), "colour"); return `fillColor=${f};strokeColor=${s};`; };
const styled = (style, more) => { const names = new Set([...more.matchAll(/(\w+)=/g)].map((m) => m[1])); return style.split(";").filter((x) => x && !names.has(x.split("=")[0])).map((x) => `${x};`).join("") + more; };
const styleOf = (style, key) => new RegExp(`(?:^|;)${key}=([^;]*)`).exec(style)?.[1];
const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase();

// ---- Columns: "id uuid PK", as people read them
const KEYS = { pk: "PK", fk: "FK", unique: "UQ" };
function column(c) {
  if (typeof c === "string") { const p = c.trim().split(/\s+/); c = { name: p[0], type: p.slice(1).join(" ") }; }
  if (!c?.name || /\s/.test(String(c.name).trim())) fail(`A column needs a name without spaces${c?.name ? `, not "${c.name}"` : ""}`);
  const keys = new Set(list(typeof c.key === "string" ? c.key.toLowerCase().split(/[\s,+]+/).filter(Boolean) : c.key, "key").map((k) => own(KEYS, k, "key")));
  if (c.ref) keys.add("FK");
  return { name: String(c.name).trim(), type: String(c.type ?? "").trim(), keys: Object.values(KEYS).filter((k) => keys.has(k)), empty: Boolean(c.optional), ref: c.ref ?? null };
}
const rowText = (c) => [c.keys.includes("PK") ? `<b>${html(c.name)}</b>` : html(c.name), [html(c.type), c.empty ? "NULL" : ""].filter(Boolean).join(" "), c.keys.length ? `<font color="#888888">${c.keys.join(" ")}</font>` : ""].filter(Boolean).join(" &nbsp;");
function rowOf(value) {
  const p = words(value).split(/\s+/), keys = [];
  while (p.length > 1 && /^(PK|FK|UQ)$/.test(p.at(-1))) keys.unshift(p.pop());
  const empty = p.length > 1 && p.at(-1) === "NULL" && Boolean(p.pop());
  return { name: p[0] ?? "", type: p.slice(1).join(" "), keys, empty };
}

class Sheet {
  constructor(p) {
    this.p = p; this.root = p.root;
    this.layer = this.cells().find((c) => c.cell.attrs.parent === "0")?.id ?? fail("This page has no layer to draw on");
  }
  /** Every cell. One with its own properties is wrapped in an <object>, which then has the id and the words. */
  cells() { return this.root.kids.flatMap((k) => { const cell = k.name === "mxCell" ? k : child(k, "mxCell"); return cell && k.attrs.id !== undefined ? [{ id: k.attrs.id, holder: k, cell, style: cell.attrs.style ?? "" }] : []; }); }
  get(id) { return this.cells().find((c) => c.id === id) ?? null; }
  text(c) { return c.holder === c.cell ? c.cell.attrs.value ?? "" : c.holder.attrs.label ?? ""; }
  say(c, v) { if (c.holder === c.cell) c.cell.attrs.value = v; else c.holder.attrs.label = v; }
  restyle(c, style) { c.cell.attrs.style = c.style = style; }
  geo(c) { const g = child(c.cell, "mxGeometry"), n = (k) => Number(g?.attrs[k] ?? 0) || 0; return { x: n("x"), y: n("y"), w: n("width"), h: n("height") }; }
  put(c, { x, y, w, h }) { const g = child(c.cell, "mxGeometry"); for (const [k, v] of [["x", x], ["y", y], ["width", w], ["height", h]]) if (v !== undefined) g.attrs[k] = tidy(v); }
  /** Where it is on the page: a shape in another has its place from that one. */
  abs(c) { const g = this.geo(c); for (let p = this.get(c.cell.attrs.parent), n = 0; p?.cell.attrs.vertex && n < 50; p = this.get(p.cell.attrs.parent), n++) { const q = this.geo(p); g.x += q.x; g.y += q.y; } return g; }
  kids(id) { return this.cells().filter((c) => c.cell.attrs.parent === id); }
  free(id) { const had = new Set(this.cells().map((c) => c.id)); let at = id, n = 1; while (had.has(at)) at = `${id}-${++n}`; return at; }
  add(id, value, style, parent, g, more = {}, points = null) {
    if (this.root.kids.length >= MOST) fail(`A page can have ${MOST} parts at most here`);
    const geo = node("mxGeometry", g ? { x: tidy(g.x), y: tidy(g.y), width: tidy(g.w), height: tidy(g.h), as: "geometry" } : { relative: "1", as: "geometry" }, points ?? []);
    this.root.kids.push(node("mxCell", { id, value, style, ...(g ? { vertex: "1" } : { edge: "1" }), parent, ...more }, [geo]));
    return this.get(id);
  }
  vertices() { return this.cells().filter((c) => c.cell.attrs.vertex === "1"); }
  links() { return this.cells().filter((c) => c.cell.attrs.edge === "1"); }
  isCard(c) { return /(?:^|;)childLayout=(?:stackLayout|tableLayout)/.test(c.style) && c.cell.attrs.vertex === "1"; }
  isGroup(c) { return c.cell.attrs.vertex === "1" && !this.isCard(c) && (/^(?:swimlane|group)/.test(c.style) || /container=1/.test(c.style)); }
  rows(card) { return this.kids(card.id).filter((c) => c.cell.attrs.vertex === "1" && !/^line;/.test(c.style)).map((c) => ({ c, value: this.text(c) || this.kids(c.id).map((k) => this.text(k)).join(" ") })); }
  /** The card or shape that a part belongs to, or itself. */
  owner(c) { for (let p = c; p; p = this.get(p.cell.attrs.parent)) if (this.isCard(p)) return p; return c; }
  /** By id, by its words, or a column as table.column. */
  find(name, what = "shape") {
    const s = String(name ?? ""), all = this.cells().filter((c) => c.cell.attrs.vertex === "1" || c.cell.attrs.edge === "1"), hit = all.find((c) => c.id === s);
    if (hit) return hit;
    const named = all.filter((c) => c.cell.attrs.vertex === "1" && this.owner(c) === c && same(words(this.text(c)), s));
    if (named.length === 1) return named[0];
    if (named.length > 1) fail(`${named.length} shapes are called "${s}". Use the id: ${named.map((c) => c.id).join(", ")}`);
    for (let i = s.indexOf("."); i > 0; i = s.indexOf(".", i + 1)) {
      const t = all.find((c) => this.isCard(c) && (c.id === s.slice(0, i) || same(words(this.text(c)), s.slice(0, i))));
      if (!t) continue;
      const row = this.rows(t).find((r) => same(rowOf(r.value).name, s.slice(i + 1)));
      return row?.c ?? fail(`${s.slice(0, i)} has no column "${s.slice(i + 1)}". It has ${this.rows(t).map((r) => rowOf(r.value).name).join(", ")}`);
    }
    return fail(`There is no ${what} "${s}" in this diagram`);
  }
  nameOf(id) {
    const c = this.get(id);
    if (!c) return "(nothing)";
    const o = this.owner(c);
    return o === c ? c.id : `${o.id}.${rowOf(this.text(c) || this.kids(c.id).map((k) => this.text(k)).join(" ")).name}`;
  }
  remove(c) {
    const gone = new Set([c.id]);
    for (let n = 0; n !== gone.size;) { n = gone.size; for (const x of this.cells()) if (gone.has(x.cell.attrs.parent) || (x.cell.attrs.edge && (gone.has(x.cell.attrs.source) || gone.has(x.cell.attrs.target)))) gone.add(x.id); }
    this.root.kids = this.root.kids.filter((k) => !gone.has(k.attrs.id));
  }
}

// ---- Cards: tables and classes
/** The words, style and height of a card's parts: groups of rows with a line between them. */
function card(sheet, id, title, groups, color, at, parent, italic = false) {
  const fill = paint(color ?? "blue"), parts = groups.filter((g) => g.length), w = at.w ?? Math.min(360, Math.max(170, wide(title) + 40, ...parts.flat().map((r) => wide(words(r.html)) + 26)));
  const h = HEAD + parts.reduce((n, p) => n + p.length * RH, 0) + Math.max(0, parts.length - 1) * GAP;
  sheet.add(id, italic ? `<i>${html(title)}</i>` : html(title), CARD + fill, parent, { x: at.x ?? 0, y: at.y ?? 0, w: Math.ceil(w / 10) * 10, h });
  const W = sheet.geo(sheet.get(id)).w;
  let y = HEAD;
  parts.forEach((part, i) => {
    if (i) { sheet.add(sheet.free(`${id}-line`), "", `${RULE}${/strokeColor=[^;]*;/.exec(fill)[0]}`, id, { x: 0, y, w: W, h: GAP }); y += GAP; }
    for (const r of part) { sheet.add(sheet.free(r.id), r.html, ROW, id, { x: 0, y, w: W, h: RH }); y += RH; }
  });
  return sheet.get(id);
}
function restack(sheet, t) {
  let y = Number(styleOf(t.style, "startSize") ?? HEAD);
  const g = sheet.geo(t);
  const need = Math.max(g.w, ...sheet.rows(t).map((r) => Math.min(360, Math.ceil((wide(words(r.value)) + 26) / 10) * 10)));
  for (const c of sheet.kids(t.id)) { if (c.cell.attrs.vertex !== "1") continue; const k = sheet.geo(c); sheet.put(c, { y, w: need }); y += k.h; }
  sheet.put(t, { w: need, h: y });
}
const newId = (sheet, o, name, fallback) => { if (o.id !== undefined && sheet.get(String(o.id))) fail(`"${o.id}" is already in this diagram. Use change for it, or another id`); return o.id !== undefined ? String(o.id).slice(0, 80) || fail("An id can't be empty") : sheet.free(idOf(name) || fallback); };
const spot = (o) => ({ x: num(o.x, "x"), y: num(o.y, "y"), w: num(o.w, "w"), h: num(o.h, "h") });
function parentOf(sheet, o) { if (!o.in) return sheet.layer; const g = sheet.find(o.in, "group"); return sheet.isGroup(g) ? g.id : fail(`"${o.in}" isn't a group`); }

function addTable(sheet, o, later) {
  const name = String(o.name ?? o.text ?? "").trim() || fail("A table needs a name");
  const cols = list(o.columns, "columns").map(column), id = newId(sheet, o, name, "table");
  if (!cols.length) fail(`Table "${name}" has no columns`);
  const twice = cols.find((c, i) => cols.findIndex((d) => same(c.name, d.name)) !== i);
  if (twice) fail(`Table "${name}" has "${twice.name}" twice`);
  const row = (c) => ({ id: `${id}.${c.name}`, html: rowText(c) }), first = cols.filter((c) => c.keys.includes("PK")), rest = cols.filter((c) => !c.keys.includes("PK"));
  card(sheet, id, name, [first.map(row), rest.map(row)], o.color, spot(o), parentOf(sheet, o));
  for (const c of cols) if (c.ref) later.push({ from: `${id}.${c.name}`, to: c.ref, kind: c.keys.includes("UQ") || (c.keys.includes("PK") && first.length === 1) ? "one-to-one" : "many-to-one", optional: c.empty });
  return id;
}
function addShape(sheet, o) {
  const kind = o.type ?? "box", name = String(o.text ?? o.name ?? "").trim();
  if (kind === "class") {
    if (!name) fail("A class needs a name");
    const id = newId(sheet, o, name, "class"), rows = (l, what) => list(l, what).map((r, i) => ({ id: `${id}-${what}-${i + 1}`, html: html(r) }));
    card(sheet, id, name, [rows(o.fields, "fields"), rows(o.methods, "methods")], o.color, spot(o), parentOf(sheet, o), Boolean(o.abstract));
    return id;
  }
  const [style, w, h] = own(SHAPES, kind, "shape"), id = newId(sheet, o, name, kind), at = spot(o), label = o.note ? `<b>${html(name)}</b><br><font style="font-size: 11px">${html(o.note)}</font>` : html(name);
  if (kind === "text" && !name) fail("A text needs words");
  const long = Math.max(wide(name), wide(o.note ?? "", 11)), k = kind === "diamond" || kind === "ellipse" || kind === "circle" ? 1.5 : 1;
  const W = at.w ?? (kind === "actor" ? w : Math.min(k * 260, Math.max(w, Math.ceil((long * k + 30) / 20) * 20))), lines = Math.ceil((long * k) / Math.max(1, W - 20)) + (o.note ? 1 : 0) + (name.split("\n").length - 1);
  sheet.add(id, label, style + (kind === "text" ? "" : paint(o.color ?? (kind === "group" ? "gray" : kind === "note" ? "yellow" : "blue"))), parentOf(sheet, o), { x: at.x ?? 0, y: at.y ?? 0, w: W, h: at.h ?? (kind === "circle" ? W : kind === "actor" ? h : Math.max(h, Math.ceil((lines * 17 * k + 20) / 20) * 20)) });
  return id;
}
function addLink(sheet, o) {
  if (!o.from || !o.to) fail("A link needs from and to: ids of shapes, or table.column");
  const from = sheet.find(o.from), to = sheet.find(o.to);
  for (const c of [from, to]) if (c.cell.attrs.vertex !== "1") fail(`A link can't be joined to "${c.id}"`);
  let style = LINE + own(KINDS, o.kind ?? (sheet.owner(from) !== from && sheet.owner(to) !== to ? "many-to-one" : "arrow"), "kind of link");
  if (o.optional) style = style.replace("endArrow=ERmandOne", "endArrow=ERzeroToOne");
  if (o.dashed) style = styled(style, "dashed=1;");
  const id = newId(sheet, o, `${o.from}-to-${o.to}`, "link");
  sheet.add(id, html(o.text ?? ""), style, sheet.layer, null, { source: from.id, target: to.id });
  return id;
}

// ---- Places and ways
const units = (sheet) => sheet.vertices().filter((c) => sheet.owner(c) === c);
/** Lays out what is in one group (or the page), its own groups first. Their sizes follow. */
function arrange(sheet, parent, down, inside = false) {
  const own = units(sheet).filter((c) => c.cell.attrs.parent === parent);
  for (const c of own) if (sheet.isGroup(c) && sheet.kids(c.id).length) arrange(sheet, c.id, down, true);
  const top = (id) => { for (let c = sheet.get(id); c; c = sheet.get(c.cell.attrs.parent)) if (c.cell.attrs.parent === parent) return c.id; return null; };
  const edges = sheet.links().map((l) => {
    const er = /startArrow=ERzero/.test(l.style) && !/endArrow=ERzeroToMany/.test(l.style), a = top(l.cell.attrs.source), b = top(l.cell.attrs.target), up = /endArrow=block;endFill=0/.test(l.style);
    // A table stands after those it refers to, a class after what it inherits from.
    return { id: l.id, from: er || up ? b : a, to: er || up ? a : b, gap: Math.max(110, wide(words(sheet.text(l))) + 70) };
  }).filter((e) => e.from && e.to);
  const many = Math.min(8, edges.length), { at, w, h } = layout(own.map((c) => { const g = sheet.geo(c); return { id: c.id, w: g.w, h: g.h }; }), edges.map((e) => ({ ...e, gap: e.gap + many * 5 })), { down });
  const [x, y] = inside ? [30, 80] : [60, 60];
  for (const c of own) sheet.put(c, { x: Math.round((at[c.id].x + x) / 10) * 10, y: Math.round((at[c.id].y + y) / 10) * 10 });
  if (inside) sheet.put(sheet.get(parent), { w: Math.ceil((w + 60) / 10) * 10, h: Math.ceil((h + 110) / 10) * 10 });
}
const SIDES = { l: [0, 0.5], r: [1, 0.5], t: [0.5, 0], b: [0.5, 1] };
function ends(sheet, c) {
  const g = sheet.abs(c), o = sheet.owner(c), box = sheet.abs(o), sides = o !== c ? "lr" : "lrtb";
  // A column's line starts at the side of its table.
  return [...sides].map((side) => ({ side, x: side === "l" ? box.x : side === "r" ? box.x + box.w : g.x + g.w / 2, y: side === "t" ? g.y : side === "b" ? g.y + g.h : g.y + g.h / 2 }));
}
function pathOf(sheet, l) {
  const a = sheet.get(l.cell.attrs.source), b = sheet.get(l.cell.attrs.target), way = child(child(l.cell, "mxGeometry"), "Array")?.kids.map((p) => [Number(p.attrs.x), Number(p.attrs.y)]) ?? [];
  const end = (c, k) => { const x = styleOf(l.style, `${k}X`), g = c && sheet.abs(c); return c && x !== undefined ? [[g.x + g.w * Number(x), g.y + g.h * Number(styleOf(l.style, `${k}Y`))]] : []; };
  return [...end(a, "exit"), ...way, ...end(b, "entry")];
}
/** Draws these links round everything that is there. */
function lead(sheet, ids) {
  const todo = new Set(ids), used = sheet.links().filter((l) => !todo.has(l.id)).map((l) => pathOf(sheet, l)).filter((p) => p.length > 1);
  const solid = units(sheet).filter((c) => !sheet.isGroup(c)), boxes = solid.map((c) => sheet.abs(c));
  const far = (l) => { const [a, b] = ["source", "target"].map((k) => { const c = sheet.get(l.cell.attrs[k]); return c ? { ...sheet.abs(c), o: sheet.owner(c).id } : { x: 0, y: 0 }; }); return a.o === b.o ? 1e9 : Math.abs(a.x - b.x) + Math.abs(a.y - b.y); };
  for (const l of sheet.links().filter((x) => todo.has(x.id)).sort((a, b) => far(a) - far(b))) {
    const a = sheet.get(l.cell.attrs.source), b = sheet.get(l.cell.attrs.target);
    if (!a || !b || sheet.isGroup(a) || sheet.isGroup(b)) continue;
    const r = route(boxes, ends(sheet, a), ends(sheet, b), used), geo = child(l.cell, "mxGeometry");
    geo.kids = geo.kids.filter((k) => k.name !== "Array");
    if (!r) continue;
    const [p, q] = [SIDES[r.from.side], SIDES[r.to.side]];
    sheet.restyle(l, styled(l.style, `exitX=${p[0]};exitY=${p[1]};exitDx=0;exitDy=0;entryX=${q[0]};entryY=${q[1]};entryDx=0;entryDy=0;`));
    if (r.points.length) geo.kids.push(node("Array", { as: "points" }, r.points.map(([x, y]) => node("mxPoint", { x: tidy(x), y: tidy(y) }))));
    used.push([[r.from.x, r.from.y], ...r.points, [r.to.x, r.to.y]]);
  }
}
const cross = (a, b, room = 30) => a.x < b.x + b.w + room && b.x < a.x + a.w + room && a.y < b.y + b.h + room && b.y < a.y + a.h + room;
/** A new one beside what it is joined to, where nothing is yet. */
function settle(sheet, id, fresh) {
  const c = sheet.get(id), g = sheet.geo(c), others = units(sheet).filter((o) => o.id !== id && o.cell.attrs.parent === c.cell.attrs.parent && !fresh.has(o.id));
  if (!others.length) return sheet.put(c, { x: 60, y: 60 });
  const near = sheet.links().flatMap((l) => { const [a, b] = ["source", "target"].map((k) => { const x = sheet.get(l.cell.attrs[k]); return x && sheet.owner(x); }); return a?.id === id && others.some((o) => o.id === b?.id) ? [[b, 1]] : b?.id === id && others.some((o) => o.id === a?.id) ? [[a, /startArrow=ER/.test(l.style) ? -1 : 1]] : []; })[0];
  const boxes = others.map((o) => sheet.geo(o)), right = Math.max(...boxes.map((b) => b.x + b.w)), n = near && sheet.geo(near[0]), GAPX = 140, tries = [];
  if (n) for (let k = 0; k < 60; k++) for (const s of k ? [1, -1] : [1]) for (const side of [near[1], -near[1]]) tries.push({ x: side > 0 ? n.x + n.w + GAPX : n.x - GAPX - g.w, y: n.y + s * k * 40, cost: k * 40 + (side === near[1] ? 0 : 160) });
  const ok = tries.filter((t) => t.x >= 0 && t.y >= 0 && !boxes.some((b) => cross({ ...g, ...t }, b, 50))).sort((a, b) => a.cost - b.cost)[0] ?? { x: right + GAPX, y: n?.y ?? Math.min(...boxes.map((b) => b.y)) };
  sheet.put(c, { x: ok.x, y: ok.y });
}
/** What stood below something that grew goes down as far as it needs to. Returns the ids that moved. */
function makeRoom(sheet, id, moved = new Set()) {
  const c = sheet.get(id), g = sheet.geo(c);
  for (const o of units(sheet)) {
    if (o.id === id || o.cell.attrs.parent !== c.cell.attrs.parent || moved.has(o.id)) continue;
    const b = sheet.geo(o);
    if (b.y > g.y && cross(g, b, 0)) { sheet.put(o, { y: Math.ceil((g.y + g.h + 40) / 10) * 10 }); moved.add(o.id); makeRoom(sheet, o.id, moved); }
  }
  return moved;
}

function addAll(sheet, spec, done) {
  const later = [];
  for (const o of list(spec.shapes, "shapes").filter((s) => s.type === "group")) done.shapes.push(addShape(sheet, o));
  for (const o of list(spec.tables, "tables")) done.tables.push(addTable(sheet, o, later));
  for (const o of list(spec.shapes, "shapes").filter((s) => s.type !== "group")) done.shapes.push(addShape(sheet, o));
  for (const o of [...later, ...list(spec.links, "links")]) done.links.push(addLink(sheet, o));
}
const placed = (o) => o.x !== undefined && o.y !== undefined;

/** A new diagram's text. */
export function create({ title, direction, ...spec }, from = null) {
  const p = page(from ?? blank(String(title ?? "Page-1").slice(0, 80))), sheet = new Sheet(p), done = { tables: [], shapes: [], links: [] };
  addAll(sheet, spec, done);
  const all = [...list(spec.tables, "tables"), ...list(spec.shapes, "shapes")];
  if (all.length && !from && !all.every(placed)) arrange(sheet, sheet.layer, direction === "down");
  lead(sheet, done.links);
  return { text: normal(write(p.file)), done };
}

/** A changed diagram's text. All of it happens, or it throws. */
export function change(text, { page: which, add = {}, change: edits, remove, layout: anew, direction } = {}) {
  const p = page(text, which), sheet = new Sheet(p), done = { tables: [], shapes: [], links: [] }, changed = [], removed = [], again = new Set(), later = [];
  const linksOf = (id) => sheet.links().filter((l) => ["source", "target"].some((k) => { const c = sheet.get(l.cell.attrs[k]); return c && (c.id === id || sheet.owner(c).id === id); })).map((l) => l.id);
  for (const name of list(remove, "remove")) {
    const c = sheet.find(name), t = sheet.owner(c);
    removed.push(sheet.nameOf(c.id)); sheet.remove(c);
    if (t !== c) { restack(sheet, sheet.get(t.id)); for (const l of linksOf(t.id)) again.add(l); }
  }
  const grown = [];
  for (const o of list(edits, "change")) {
    if (!o.id) fail("A change needs the id of what changes");
    const c = sheet.find(o.id), t = sheet.owner(c), isLink = c.cell.attrs.edge === "1", at = spot(o), text = o.text ?? o.name;
    if (t !== c) { // a column
      const was = rowOf(sheet.text(c)), next = column({ name: text ?? was.name, type: o.type ?? was.type, key: o.key ?? was.keys.map((k) => ({ PK: "pk", FK: "fk", UQ: "unique" })[k]).join(" "), optional: o.optional ?? was.empty, ref: o.ref });
      sheet.say(c, rowText(next)); restack(sheet, t); grown.push(t.id);
      if (o.ref) later.push({ from: c.id, to: o.ref, optional: next.empty });
    } else if (isLink) {
      if (text !== undefined) sheet.say(c, html(text));
      if (o.kind) sheet.restyle(c, styled(c.style.split(";").filter((x) => !/^(?:start|end)(?:Arrow|Fill|Size)=|^dashed=/.test(x)).join(";"), own(KINDS, o.kind, "kind of link")));
      for (const [k, v] of [["source", o.from], ["target", o.to]]) if (v) { c.cell.attrs[k] = sheet.find(v).id; again.add(c.id); }
    } else {
      if (text !== undefined) sheet.say(c, html(text));
      if (o.color) sheet.restyle(c, styled(c.style, paint(o.color)));
      const cols = list(o.columns, "columns").map(column);
      if (cols.length) {
        if (!/childLayout=stackLayout/.test(c.style)) fail(`Columns can't be added to "${o.id}" here: ${sheet.isCard(c) ? "it is a table of another kind" : "it isn't a table"}`);
        for (const n of cols) {
          if (sheet.rows(c).some((r) => same(rowOf(r.value).name, n.name))) fail(`${o.id} has "${n.name}" already. Change it with id "${c.id}.${n.name}"`);
          const id = sheet.free(`${c.id}.${n.name}`);
          sheet.add(id, rowText(n), ROW, c.id, { x: 0, y: 0, w: sheet.geo(c).w, h: RH });
          if (n.ref) later.push({ from: id, to: n.ref, kind: n.keys.includes("UQ") ? "one-to-one" : "many-to-one", optional: n.empty });
        }
        restack(sheet, c); grown.push(c.id);
      }
      if ([at.x, at.y, at.w, at.h].some((v) => v !== null)) { sheet.put(c, Object.fromEntries(Object.entries(at).filter(([, v]) => v !== null))); if (sheet.isCard(c)) restack(sheet, c); for (const l of linksOf(c.id)) again.add(l); }
    }
    changed.push(sheet.nameOf(c.id));
  }
  addAll(sheet, add, done);
  for (const l of later) done.links.push(addLink(sheet, l));
  if (anew) { arrange(sheet, sheet.layer, direction === "down"); for (const l of sheet.links()) again.add(l.id); }
  else {
    for (const id of grown) for (const m of [id, ...makeRoom(sheet, id)]) for (const l of linksOf(m)) again.add(l);
    const news = [...list(add.shapes, "shapes").filter((s) => s.type === "group").concat(list(add.shapes, "shapes").filter((s) => s.type !== "group")).map((o, i) => [done.shapes[i], o]), ...list(add.tables, "tables").map((o, i) => [done.tables[i], o])].filter(([, o]) => !placed(o)), fresh = new Set(news.map(([id]) => id));
    // First those joined to something that is there.
    const joined = (id) => sheet.links().some((l) => { const e = ["source", "target"].map((k) => { const c = sheet.get(l.cell.attrs[k]); return c && sheet.owner(c).id; }); return e.includes(id) && e.some((x) => x && x !== id && !fresh.has(x)); });
    while (fresh.size) { const id = [...fresh].find(joined) ?? [...fresh][0]; settle(sheet, id, fresh); fresh.delete(id); }
  }
  lead(sheet, [...again, ...done.links].filter((id) => sheet.get(id)));
  return { text: normal(write(p.file)), done, changed: [...new Set(changed)], removed };
}

const kindOf = (style) => Object.entries(KINDS).find(([, s]) => s.split(";").filter((x) => /^(?:start|end)Arrow=|^dashed|^(?:start|end)Fill=1/.test(x)).every((x) => style.includes(x)) && /ER|dashed/.test(s) === /=ER|dashed=1/.test(style))?.[0] ?? (/=ER/.test(style) ? "many-to-one" : null);
const colorOf = (style) => Object.entries(COLORS).find(([, [f]]) => f === styleOf(style, "fillColor")?.toLowerCase())?.[0] ?? styleOf(style, "fillColor") ?? "";
/** What is in a page, in words. */
export function summary(text, which) {
  const p = page(text, which), sheet = new Sheet(p), all = units(sheet), out = [`page "${p.name}"${p.names.length > 1 ? ` (pages: ${p.names.join(", ")})` : ""}`];
  const where = (c) => { const g = sheet.geo(c), parent = c.cell.attrs.parent; return `at ${tidy(g.x)},${tidy(g.y)} size ${tidy(g.w)}x${tidy(g.h)}${colorOf(c.style) ? ` ${colorOf(c.style)}` : ""}${sheet.get(parent)?.cell.attrs.vertex ? ` in ${parent}` : ""}`; };
  const title = (c) => { const w = words(sheet.text(c)).replace(/\n/g, " / "); return `${c.id}${w && w !== c.id ? ` "${w.slice(0, 200)}"` : ""}`; };
  const cards = all.filter((c) => sheet.isCard(c)), rest = all.filter((c) => !sheet.isCard(c));
  if (cards.length) out.push("Tables and classes:", ...cards.flatMap((c) => [`- ${title(c)} ${where(c)}`, ...sheet.rows(c).map((r) => `    ${words(r.value).replace(/\n/g, " ")}`)]));
  if (rest.length) out.push("Shapes:", ...rest.map((c) => `- ${title(c)} ${where(c)}`));
  const links = sheet.links();
  if (links.length) out.push("Links:", ...links.map((l) => { const kind = kindOf(l.style), t = words(sheet.text(l)); return `- ${l.id}: ${sheet.nameOf(l.cell.attrs.source)} -> ${sheet.nameOf(l.cell.attrs.target)}${kind ? ` ${kind}` : ""}${t ? ` "${t}"` : ""}`; }));
  if (!all.length) out.push("It is empty.");
  return out.join("\n");
}

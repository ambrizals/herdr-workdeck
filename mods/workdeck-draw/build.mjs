// Boxes and arrows from a few words: what the agents' tools and "From the database diagram" draw with. Elements get
// everything Excalidraw expects, with arrows that stay attached to their shapes. No file system and no page here.
import { FONT, LINE, fold, width } from "./metrics.mjs";
import { layout } from "./layout.mjs";
import { blank } from "./scene.mjs";

const INK = "#1e1e1e";
const FILLS = { none: "transparent", white: "#ffffff", gray: "#e9ecef", blue: "#a5d8ff", green: "#b2f2bb", yellow: "#ffec99", orange: "#ffd8a8", red: "#ffc9c9", pink: "#fcc2d7", violet: "#d0bfff", teal: "#96f2d7" };
const LINES = { none: INK, black: INK, gray: "#868e96", blue: "#1971c2", green: "#2f9e44", yellow: "#f08c00", orange: "#f08c00", red: "#e03131", pink: "#c2255c", violet: "#6741d9", teal: "#099268" };
const KINDS = { box: "rectangle", diamond: "diamond", ellipse: "ellipse", text: "text", frame: "frame" };
const NAMES = Object.fromEntries(Object.entries(KINDS).map(([a, b]) => [b, a]));
const BINDS = new Set(["rectangle", "diamond", "ellipse", "text", "frame", "image", "embeddable", "iframe", "magicframe"]);
const GAP = 6, MOST = 2000;
const fail = (message) => { throw new Error(message); };

function color(value, table, what) {
  if (value === undefined || value === null || value === "") return null;
  const v = String(value).toLowerCase().replace("grey", "gray").replace("purple", "violet");
  return (Object.hasOwn(table, v) ? table[v] : null) ?? (/^#[0-9a-f]{6}$/.test(v) ? v : fail(`Unknown colour "${value}" for ${what}. Use ${Object.keys(table).join(", ")} or #rrggbb`));
}
const number = (v, what) => (v === undefined || v === null ? null : Number.isFinite(v) && Math.abs(v) < 1e6 ? v : fail(`${what} isn't a number`));
/** The same id draws the same strokes, so writing a drawing twice gives the same file. */
const seed = (id) => { let h = 2166136261; for (const c of id) h = Math.imul(h ^ c.codePointAt(0), 16777619); return (h >>> 1) || 1; };
export const idOf = (text) => String(text ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

const common = (id, type, more) => ({
  id, type, x: 0, y: 0, width: 100, height: 100, angle: 0, strokeColor: INK, backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 2, strokeStyle: "solid", roughness: 1, opacity: 100,
  groupIds: [], frameId: null, roundness: null, seed: seed(id), boundElements: null, link: null, locked: false, ...more,
});
function words(id, text, { size = 20, font = FONT.hand, max = Infinity, align = "center", vertical = "middle", container = null, ...more } = {}) {
  const lines = fold(text, size, max, font);
  return common(id, "text", {
    text: lines.join("\n"), originalText: text, fontSize: size, fontFamily: font, textAlign: align, verticalAlign: vertical, containerId: container, autoResize: true, lineHeight: LINE,
    width: Math.max(1, Math.ceil(Math.max(...lines.map((l) => width(l, size, font))))), height: lines.length * size * LINE, ...more,
  });
}
const attach = (e, type, id) => { if (!(e.boundElements ?? []).some((x) => x.id === id)) e.boundElements = [...(e.boundElements ?? []), { type, id }]; };

/** How large a shape must be for its words, and how wide they may be in one of `w`. */
const needs = (type, w, h) => (type === "diamond" ? [w * 2 + 30, h * 2 + 24] : type === "ellipse" ? [w * Math.SQRT2 + 30, h * Math.SQRT2 + 20] : [w + 36, h + 28]);
const roomIn = (type, w) => (type === "diamond" ? w / 2 - 10 : type === "ellipse" ? w / Math.SQRT2 - 10 : w - 10);
const LEAST = { rectangle: [130, 64], diamond: [130, 100], ellipse: [120, 64] };

const middle = (e) => [e.x + e.width / 2, e.y + e.height / 2];
/** Where a line from `p` to the middle of a shape meets its outline, a little before it. */
export function edge(e, p) {
  const [cx, cy] = middle(e), dx = p[0] - cx, dy = p[1] - cy, far = Math.hypot(dx, dy);
  if (!far) return [cx + e.width / 2 + GAP, cy];
  const a = e.width / 2 || 1, b = e.height / 2 || 1;
  const t = e.type === "ellipse" ? 1 / Math.hypot(dx / a, dy / b) : e.type === "diamond" ? 1 / (Math.abs(dx) / a + Math.abs(dy) / b) : Math.min(Math.abs(a / (dx || 1e-9)), Math.abs(b / (dy || 1e-9)));
  const k = t + GAP / far >= 1 ? Math.min(t, 1) : t + GAP / far;
  return [cx + dx * k, cy + dy * k];
}
function setPath(a, path) {
  const [x, y] = path[0], points = path.map((p) => [p[0] - x, p[1] - y]), xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  Object.assign(a, { x, y, points, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) });
}
/** Where an arrow's label belongs: on its middle. */
function setLabel(a, label) {
  const n = a.points.length, m = n % 2 ? a.points[(n - 1) / 2] : [0, 1].map((i) => (a.points[n / 2 - 1][i] + a.points[n / 2][i]) / 2);
  Object.assign(label, { x: a.x + m[0] - label.width / 2, y: a.y + m[1] - label.height / 2 });
}

/** A drawing being changed: its elements by id, in their order. */
class Sheet {
  constructor(scene) { this.scene = scene; this.all = new Map(scene.elements.map((e) => [e.id, { ...e }])); }
  get list() { return [...this.all.values()]; }
  get(id) { return this.all.get(id); }
  need(id) { return this.get(id) ?? fail(`There is no "${id}" in this drawing. Read it to see its ids`); }
  free(id) { let n = 1, at = id; while (this.all.has(at)) at = `${id}-${++n}`; return at; }
  add(e) { if (this.all.size >= MOST) fail(`A drawing can have ${MOST} elements at most here`); this.all.set(e.id, e); return e; }
  labelOf(e) { return (e.boundElements ?? []).map((b) => this.get(b.id)).find((x) => x?.type === "text" && x.containerId === e.id) ?? null; }
  arrows() { return this.list.filter((e) => e.type === "arrow" || e.type === "line"); }
  /** What moves as one: a shape with its label, a group. Arrows follow by themselves. */
  unitOf(e) { const c = e.containerId && this.get(e.containerId); return c ? this.unitOf(c) : e.groupIds?.length ? `group ${e.groupIds.at(-1)}` : e.id; }
  units(keep = () => true) {
    const out = new Map(), arrow = (e) => (e.type === "arrow" && (e.startBinding || e.endBinding)) || (e.containerId && arrow(this.get(e.containerId) ?? {}));
    for (const e of this.list) { if (arrow(e)) continue; const id = this.unitOf(e); if (!out.has(id)) out.set(id, []); out.get(id).push(e); }
    return [...out].map(([id, els]) => ({ id, els, frame: els[0].frameId ?? null, isFrame: els[0].type === "frame", ...box(els) })).filter(keep);
  }
  move(els, dx, dy) { for (const e of els) { e.x += dx; e.y += dy; } }
  finish() {
    // A frame lies after what is in it, arrows on top.
    const rank = (e) => (e.type === "arrow" || (e.containerId && this.get(e.containerId)?.type === "arrow") ? 2 : e.type === "frame" ? 1 : 0), list = this.list;
    return { ...this.scene, elements: this.sorted ? list.map((e, i) => [rank(e), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]) : list };
  }
}
function box(els) {
  const x = Math.min(...els.map((e) => e.x)), y = Math.min(...els.map((e) => e.y));
  return { x, y, w: Math.max(...els.map((e) => e.x + e.width)) - x, h: Math.max(...els.map((e) => e.y + e.height)) - y };
}

function addShape(sheet, s) {
  const kind = s.type ?? "box", type = Object.hasOwn(KINDS, kind) ? KINDS[kind] : fail(`Unknown shape "${kind}". Use ${Object.keys(KINDS).join(", ")}`), text = [s.text, s.note].filter((x) => x !== undefined && x !== null && x !== "").join("\n");
  if (text.length > 4000) fail("That text is too long for a shape");
  if (s.id !== undefined && sheet.get(String(s.id))) fail(`"${s.id}" is already in this drawing. Use change for it, or another id`);
  const id = s.id !== undefined ? String(s.id).slice(0, 80) || fail("An id can't be empty") : sheet.free(idOf(s.text) || kind);
  const w = number(s.w, "w"), h = number(s.h, "h"), at = { x: number(s.x, "x") ?? 0, y: number(s.y, "y") ?? 0 }, frame = s.in ? String(s.in) : null;
  if (type === "frame") return sheet.add(common(id, "frame", { ...at, width: w ?? 400, height: h ?? 260, name: text || null, strokeColor: "#bbb", roughness: 0 }));
  if (type === "text") { if (!text) fail("A text needs words"); return sheet.add(words(id, text, { size: number(s.size, "size") ?? 20, max: w ?? 480, align: "left", vertical: "top", strokeColor: color(s.color, LINES, "a text") ?? INK, frameId: frame, ...at })); }
  const e = sheet.add(common(id, type, { ...at, backgroundColor: color(s.color, FILLS, "a shape") ?? "transparent", strokeColor: color(s.line, LINES, "a line") ?? INK, roundness: type === "rectangle" ? { type: 3 } : type === "diamond" ? { type: 2 } : null, frameId: frame, ...(s.dashed ? { strokeStyle: "dashed" } : {}) }));
  [e.width, e.height] = [w ?? LEAST[type][0], h ?? LEAST[type][1]];
  if (text) setText(sheet, e, text, w ? roomIn(type, w) : 230);
  return e;
}
/** The words of a shape or an arrow; a shape grows when they don't fit, and never shrinks. */
function setText(sheet, e, text, max) {
  const old = sheet.labelOf(e), arrow = e.type === "arrow";
  if (!text) { if (old) { sheet.all.delete(old.id); e.boundElements = e.boundElements.filter((b) => b.id !== old.id); } return; }
  const label = words(old?.id ?? sheet.free(`${e.id}-label`), text, { size: old?.fontSize ?? (arrow ? 16 : 20), font: old?.fontFamily ?? FONT.hand, max: arrow ? 220 : Math.max(40, max ?? roomIn(e.type, e.width)), container: e.id, strokeColor: old?.strokeColor ?? (arrow ? e.strokeColor : INK), frameId: e.frameId, groupIds: e.groupIds });
  sheet.all.set(label.id, label);
  attach(e, "text", label.id);
  if (arrow) return setLabel(e, label);
  const [w, h] = needs(e.type, label.width, label.height);
  e.width = Math.max(e.width, Math.ceil(w)); e.height = Math.max(e.height, Math.ceil(h));
  center(e, label);
}
const center = (e, label) => { const [cx, cy] = middle(e); Object.assign(label, { x: cx - label.width / 2, y: cy - label.height / 2 }); };

function addArrow(sheet, a) {
  for (const end of ["from", "to"]) if (a[end] === undefined) fail("An arrow needs from and to, each the id of a shape");
  const from = sheet.need(String(a.from)), to = sheet.need(String(a.to));
  for (const e of [from, to]) if (!BINDS.has(e.type) || e.containerId) fail(`An arrow can't be attached to "${e.id}"`);
  if (a.id !== undefined && sheet.get(String(a.id))) fail(`"${a.id}" is already in this drawing`);
  const e = sheet.add(common(a.id !== undefined ? String(a.id) : sheet.free(`${from.id}-to-${to.id}`), "arrow", {
    strokeColor: color(a.color, LINES, "an arrow") ?? INK, strokeStyle: a.dashed ? "dashed" : "solid", roundness: { type: 2 }, points: [[0, 0], [1, 1]], elbowed: false,
    startArrowhead: a.both ? "arrow" : null, endArrowhead: a.head === false ? null : "arrow", startBinding: { elementId: from.id, focus: 0, gap: GAP }, endBinding: { elementId: to.id, focus: 0, gap: GAP },
    frameId: from.frameId && from.frameId === to.frameId ? from.frameId : null,
  }));
  attach(from, "arrow", e.id); attach(to, "arrow", e.id);
  if (a.text) setText(sheet, e, String(a.text));
  return e;
}

/** Draws an arrow anew between its shapes, by way of `bends`. */
function route(sheet, a, bends = null) {
  const from = sheet.get(a.startBinding?.elementId), to = sheet.get(a.endBinding?.elementId), label = sheet.labelOf(a);
  if (!from || !to) return;
  let way = bends ?? [];
  if (from === to) {
    // Back to itself: round the upper right corner, clear of what comes in from above or the left.
    const r = from.x + from.width, w = Math.min(60, from.width / 4), h = Math.min(40, from.height / 3);
    setPath(a, [edge(from, [r - w, from.y - 60]), [r - w + 14, from.y - 44], [r + 44, from.y + h - 14], edge(from, [r + 60, from.y + h])]);
  } else {
    if (!way.length) {
      // Two lines between the same shapes would lie on each other: the later ones go round.
      const ids = [from.id, to.id], pair = sheet.arrows().filter((x) => { const e = [x.startBinding?.elementId, x.endBinding?.elementId]; return e[0] !== e[1] && e.every((id) => ids.includes(id)); }), n = pair.findIndex((x) => x.id === a.id);
      if (n > 0) {
        const [p, q] = [middle(from), middle(to)].sort((u, v) => u[0] - v[0] || u[1] - v[1]), len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, side = n % 2 ? 1 : -1;
        const flat = Math.abs(q[0] - p[0]) >= Math.abs(q[1] - p[1]), out = side * Math.ceil(n / 2) * (30 + (flat ? Math.max(from.height, to.height) : Math.max(from.width, to.width)) / 2);
        way = [[(p[0] + q[0]) / 2 + ((q[1] - p[1]) / len) * out, (p[1] + q[1]) / 2 - ((q[0] - p[0]) / len) * out]];
      }
    }
    setPath(a, [edge(from, way[0] ?? middle(to)), ...way, edge(to, way.at(-1) ?? middle(from))]);
  }
  for (const [end, e] of [["startBinding", from], ["endBinding", to]]) a[end] = { ...a[end], elementId: e.id, focus: 0, gap: GAP };
  if (label) setLabel(a, label);
}
/** Lines after their shapes moved: `moved` is {shape id: [dx, dy]}. */
function follow(sheet, moved, bends = {}) {
  for (const a of sheet.arrows()) {
    const ends = [a.startBinding?.elementId, a.endBinding?.elementId], by = ends.map((id) => moved.get(id));
    if (!by[0] && !by[1] && !bends[a.id]) continue;
    if (ends[0] && ends[1] && !a.elbowed && sheet.get(ends[0]) && sheet.get(ends[1])) { route(sheet, a, bends[a.id]); continue; }
    // Free at one end, or with corners: its ends go along, and the corner beside each stays square.
    const p = a.points.map(([x, y]) => [x + a.x, y + a.y]);
    if (a.elbowed && p.length === 2) p.splice(1, 0, [(p[0][0] + p[1][0]) / 2, p[0][1]], [(p[0][0] + p[1][0]) / 2, p[1][1]]);
    for (const [i, near, d] of [[0, 1, by[0]], [p.length - 1, p.length - 2, by[1]]]) {
      if (!d) continue;
      const upright = Math.abs(p[i][0] - p[near][0]) < 1;
      p[i] = [p[i][0] + d[0], p[i][1] + d[1]];
      if (a.elbowed) p[near] = upright ? [p[i][0], p[near][1]] : [p[near][0], p[i][1]];
    }
    setPath(a, p);
    const label = sheet.labelOf(a);
    if (label) setLabel(a, label);
  }
}

const PAD = 36;
/** Lays out units (all of them, or some) in layers; frames around what is in them. */
function arrange(sheet, units, { down = false, at = [0, 0] } = {}) {
  const home = new Map(units.flatMap((u) => u.els.map((e) => [e.id, u]))), moved = new Map(), bends = {};
  const links = sheet.arrows().filter((a) => a.startBinding && a.endBinding).map((a) => ({ a, from: home.get(a.startBinding.elementId), to: home.get(a.endBinding.elementId), gap: down ? 90 : (sheet.labelOf(a)?.width ?? 0) + 56 })).filter((l) => l.from && l.to);
  const frames = new Map(units.filter((u) => u.isFrame).map((u) => [u.els[0].id, u])), outer = (u) => (!u.isFrame && frames.get(u.frame)) || u, inner = new Map();
  const size = (u) => ({ id: u.id, w: u.w, h: u.h });
  for (const [id, f] of frames) {
    const own = units.filter((u) => u.frame === id && !u.isFrame);
    if (!own.length) continue;
    const l = layout(own.map(size), links.filter((x) => own.includes(x.from) && own.includes(x.to)).map((x) => ({ id: x.a.id, from: x.from.id, to: x.to.id, gap: x.gap })), { down });
    inner.set(id, { l, own });
    f.w = Math.max(l.w + PAD * 2, width(f.els[0].name ?? "", 16) + 20); f.h = l.h + PAD * 2;
  }
  const top = units.filter((u) => outer(u) === u);
  const l = layout(top.map(size), links.filter((x) => outer(x.from) !== outer(x.to)).map((x) => ({ id: x.a.id, from: outer(x.from).id, to: outer(x.to).id, gap: x.gap })), { down });
  const go = (u, x, y) => { const d = [x - u.x, y - u.y]; sheet.move(u.els, ...d); for (const e of u.els) moved.set(e.id, d); };
  for (const u of top) {
    const x = at[0] + l.at[u.id].x, y = at[1] + l.at[u.id].y, f = u.isFrame ? inner.get(u.els[0].id) : null;
    go(u, x, y);
    if (!f) continue;
    Object.assign(u.els[0], { width: u.w, height: u.h });
    for (const c of f.own) go(c, x + PAD + f.l.at[c.id].x, y + PAD + f.l.at[c.id].y);
    for (const [id, way] of Object.entries(f.l.bends)) bends[id] = way.map((p) => [p[0] + x + PAD, p[1] + y + PAD]);
  }
  for (const [id, way] of Object.entries(l.bends)) bends[id] = way.map((p) => [p[0] + at[0], p[1] + at[1]]);
  follow(sheet, moved, bends);
}

/** New shapes nobody gave a place: beside what they are joined to, where there is room. */
function settle(sheet, fresh, down) {
  const units = sheet.units((u) => u.els.some((e) => fresh.has(e.id))), rest = sheet.units((u) => !u.els.some((e) => fresh.has(e.id)));
  if (!units.length) return;
  arrange(sheet, units, { down });
  if (!rest.length) return;
  const own = new Set(units.flatMap((u) => u.els.map((e) => e.id))), b = box(units.flatMap((u) => u.els)), all = box(rest.flatMap((u) => u.els)), GAPS = 90;
  const near = sheet.arrows().map((a) => [a.startBinding?.elementId, a.endBinding?.elementId]).map(([x, y]) => (own.has(x) && !own.has(y) ? y : own.has(y) && !own.has(x) ? x : null)).find(Boolean);
  // Something drawn into a frame that was there already goes in it, and the frame grows.
  const into = units.every((u) => u.frame && u.frame === units[0].frame && !own.has(u.frame)) ? sheet.get(units[0].frame) : null;
  let spot = [all.x, all.y + all.h + GAPS];
  const hits = (x, y) => rest.some((u) => x < u.x + u.w + 40 && x + b.w + 40 > u.x && y < u.y + u.h + 40 && y + b.h + 40 > u.y);
  const n = near && rest.find((u) => u.els.some((e) => e.id === near));
  if (into) { const kids = rest.filter((u) => u.frame === into.id), k = kids.length ? box(kids.flatMap((u) => u.els)) : { x: into.x + PAD, y: into.y + PAD - 44, w: 0, h: 0 }; spot = [k.x, k.y + k.h + 44]; }
  else if (n) {
    const cx = n.x + (n.w - b.w) / 2, cy = n.y + (n.h - b.h) / 2, ways = [];
    for (let far = 0; far < 6; far++) { const d = GAPS + far * 120; ways.push([n.x + n.w + d, cy], [cx, n.y + n.h + d], [cx, n.y - b.h - d], [n.x - b.w - d, cy]); }
    spot = ways.find(([x, y]) => !hits(x, y)) ?? spot;
  }
  const d = [spot[0] - b.x, spot[1] - b.y], moved = new Map();
  for (const u of units) { sheet.move(u.els, ...d); for (const e of u.els) moved.set(e.id, d); }
  if (into) { into.width = Math.max(into.width, spot[0] + b.w + PAD - into.x); into.height = Math.max(into.height, spot[1] + b.h + PAD - into.y); }
  follow(sheet, moved);
}

const list = (v, what) => (v === undefined || v === null ? [] : Array.isArray(v) && v.every((x) => x && typeof x === "object") ? v : fail(`${what} must be a list of objects`));
function put(sheet, { shapes, arrows }, down) {
  // Frames first: shapes name them.
  const all = list(shapes, "shapes"), fresh = new Set(), made = [], around = [];
  for (const s of [...all.filter((x) => x.type === "frame"), ...all.filter((x) => x.type !== "frame")]) {
    if (s.in && sheet.get(String(s.in))?.type !== "frame") fail(`"${s.in}" isn't a frame of this drawing`);
    const e = addShape(sheet, s), free = s.x === undefined || s.y === undefined;
    made.push(e.id);
    // A frame without a place goes around shapes that have one.
    if (s.type === "frame" && free && all.some((x) => x.in !== undefined && String(x.in) === e.id && x.x !== undefined && x.y !== undefined)) around.push(e);
    else if (free) fresh.add(e.id);
  }
  const lines = list(arrows, "arrows").map((a) => addArrow(sheet, a));
  settle(sheet, fresh, down);
  for (const f of around) { const own = sheet.list.filter((e) => e.frameId === f.id), b = box(own); Object.assign(f, { x: b.x - PAD, y: b.y - PAD, width: b.w + PAD * 2, height: b.h + PAD * 2 }); }
  for (const a of lines) if (!fresh.has(a.startBinding.elementId) && !fresh.has(a.endBinding.elementId)) route(sheet, a);
  return { shapes: made, arrows: lines.map((a) => a.id) };
}
const isDown = (d) => (d === undefined || d === null || d === "right" ? false : d === "down" ? true : fail('direction is "right" or "down"'));

/** A new drawing from {shapes, arrows, direction}. */
export function create(spec) {
  const sheet = new Sheet(blank());
  sheet.sorted = true;
  const made = put(sheet, spec, isDown(spec.direction));
  return { scene: sheet.finish(), made };
}

const drop = (e, id) => { const left = (e.boundElements ?? []).filter((b) => b.id !== id); e.boundElements = left.length ? left : null; };
function edit(sheet, c) {
  const e = sheet.need(String(c.id)), moved = new Map(), line = e.type === "arrow" || e.type === "line", solid = ["rectangle", "diamond", "ellipse"];
  if (e.containerId) fail(`"${e.id}" is the text of "${e.containerId}". Change that one`);
  if (line && ["x", "y", "w", "h"].some((k) => c[k] !== undefined)) fail("An arrow goes where its shapes are. Move those");
  const size = [e.width, e.height];
  if (c.type !== undefined) {
    const type = Object.hasOwn(KINDS, c.type) ? KINDS[c.type] : null;
    if (!solid.includes(type) || !solid.includes(e.type)) fail(`"${e.id}" can't become "${c.type}"`);
    Object.assign(e, { type, roundness: type === "rectangle" ? { type: 3 } : type === "diamond" ? { type: 2 } : null });
  }
  if (c.color !== undefined) {
    if (line) { e.strokeColor = color(c.color, LINES, "an arrow") ?? INK; const l = sheet.labelOf(e); if (l) l.strokeColor = e.strokeColor; }
    else if (e.type === "text") e.strokeColor = color(c.color, LINES, "a text") ?? INK;
    else e.backgroundColor = color(c.color, FILLS, "a shape") ?? "transparent";
  }
  if (c.line !== undefined) e.strokeColor = color(c.line, LINES, "a line") ?? INK;
  if (c.dashed !== undefined) e.strokeStyle = c.dashed ? "dashed" : "solid";
  if (!line) { e.width = number(c.w, "w") ?? e.width; e.height = number(c.h, "h") ?? e.height; }
  if (c.text !== undefined || c.type !== undefined || size[0] !== e.width || size[1] !== e.height) {
    const label = sheet.labelOf(e);
    if (e.type === "frame") { if (c.text !== undefined) e.name = String(c.text) || null; }
    else if (e.type === "text") {
      if (c.text !== undefined) { if (!c.text) fail("A text needs words. Use remove to take it away"); const t = words(e.id, String(c.text), { size: e.fontSize, font: e.fontFamily }); Object.assign(e, { text: t.text, originalText: t.originalText, width: t.width, height: t.height }); }
    } else if (c.text !== undefined || label) setText(sheet, e, c.text !== undefined ? String(c.text) : label.originalText ?? label.text);
    if (!line) moved.set(e.id, [0, 0]);
  }
  if (e.type === "arrow" && (c.from !== undefined || c.to !== undefined)) {
    for (const [end, other, id] of [["startBinding", "endBinding", c.from], ["endBinding", "startBinding", c.to]]) if (id !== undefined) {
      const now = sheet.need(String(id)), was = sheet.get(e[end]?.elementId);
      if (!BINDS.has(now.type) || now.containerId) fail(`An arrow can't be attached to "${now.id}"`);
      if (was && was.id !== e[other]?.elementId) drop(was, e.id);
      e[end] = { elementId: now.id, focus: 0, gap: GAP };
      attach(now, "arrow", e.id);
    }
    e.elbowed = false;
    route(sheet, e);
  }
  if (c.x !== undefined || c.y !== undefined) {
    const d = [(number(c.x, "x") ?? e.x) - e.x, (number(c.y, "y") ?? e.y) - e.y], unit = sheet.unitOf(e);
    for (const x of sheet.list) if (sheet.unitOf(x) === unit || (e.type === "frame" && x.frameId === e.id)) { sheet.move([x], ...d); moved.set(x.id, d); }
  }
  follow(sheet, moved);
  return e.id;
}
/** Takes a shape away with its label, its group and its arrows. */
function takeAway(sheet, id, gone) {
  if (!sheet.get(id) && gone.includes(id)) return;
  const e = sheet.need(id), unit = sheet.unitOf(e), out = new Set(e.type === "arrow" || !e.groupIds?.length ? [e.id] : sheet.list.filter((x) => sheet.unitOf(x) === unit).map((x) => x.id));
  for (const a of sheet.arrows()) if (out.has(a.startBinding?.elementId) || out.has(a.endBinding?.elementId)) out.add(a.id);
  for (const x of [...out]) { const l = sheet.labelOf(sheet.get(x)); if (l) out.add(l.id); }
  for (const x of out) { sheet.all.delete(x); gone.push(x); }
  for (const x of sheet.list) { for (const b of x.boundElements ?? []) if (!sheet.get(b.id)) drop(x, b.id); if (x.frameId && !sheet.get(x.frameId)) x.frameId = null; }
}

/** A drawing with things added, changed and removed: all of it or, when something is wrong, an error and nothing. */
export function change(scene, { add, change: edits, remove, layout: again, direction } = {}) {
  const sheet = new Sheet(scene), down = isDown(direction), gone = [];
  if (remove !== undefined && !Array.isArray(remove)) fail("remove must be a list of ids");
  for (const id of remove ?? []) takeAway(sheet, String(id), gone);
  const changed = list(edits, "change").map((c) => edit(sheet, c)), made = put(sheet, add ?? {}, down);
  if (again && sheet.all.size) { const b = box(sheet.list); arrange(sheet, sheet.units(), { down, at: [b.x, b.y] }); }
  return { scene: sheet.finish(), made, changed, removed: gone };
}

const nameOf = (value, table) => Object.keys(table).find((k) => table[k] === value) ?? value;
const quote = (t) => JSON.stringify((t ?? "").replace(/\n/g, " / ").slice(0, 200));
/** A drawing in a few lines, for someone who can't see it. */
export function summary(scene, { most = 300 } = {}) {
  const sheet = new Sheet(scene), shapes = [], arrows = [], other = {}, n = Math.round;
  for (const e of sheet.list) {
    if (e.containerId && sheet.get(e.containerId)) continue;
    const label = e.type === "text" ? e.originalText ?? e.text : e.type === "frame" ? e.name : sheet.labelOf(e)?.originalText ?? sheet.labelOf(e)?.text;
    if (e.type === "arrow" || (e.type === "line" && (e.startBinding || e.endBinding))) {
      const end = (b, p) => (b?.elementId && sheet.get(b.elementId) ? b.elementId : `(${n(e.x + p[0])},${n(e.y + p[1])})`), tail = Boolean(e.startArrowhead), head = Boolean(e.endArrowhead);
      arrows.push(`- ${e.id}: ${end(e.startBinding, e.points[0])} ${tail && head ? "<->" : head ? "->" : tail ? "<-" : "--"} ${end(e.endBinding, e.points.at(-1))}${label ? ` ${quote(label)}` : ""}${e.strokeColor !== INK ? ` ${nameOf(e.strokeColor, LINES)}` : ""}${e.strokeStyle !== "solid" ? ` ${e.strokeStyle}` : ""}`);
    } else if (NAMES[e.type]) {
      const fill = e.type === "text" ? (e.strokeColor === INK ? "" : ` ${nameOf(e.strokeColor, LINES)}`) : e.type === "frame" || e.backgroundColor === "transparent" ? "" : ` ${nameOf(e.backgroundColor, FILLS)}`;
      shapes.push(`- ${e.id}: ${NAMES[e.type]}${label ? ` ${quote(label)}` : ""}${fill} at ${n(e.x)},${n(e.y)} size ${n(e.width)}x${n(e.height)}${e.frameId ? ` in ${e.frameId}` : ""}`);
    } else other[e.type] = (other[e.type] ?? 0) + 1;
  }
  const cut = (l) => (l.length > most ? [...l.slice(0, most), `… and ${l.length - most} more`] : l), kinds = { freedraw: "freehand", image: "picture", line: "line" };
  const rest = Object.entries(other).map(([k, c]) => `${c} ${kinds[k] ?? k}`).join(", ");
  return [`${shapes.length} shape${shapes.length === 1 ? "" : "s"}, ${arrows.length} arrow${arrows.length === 1 ? "" : "s"}${rest ? `, and drawn by hand: ${rest}` : ""}`, ...(shapes.length ? ["Shapes:", ...cut(shapes)] : []), ...(arrows.length ? ["Arrows:", ...cut(arrows)] : [])].join("\n");
}

/** A database diagram, {tables: [{name, columns: [{name, type, key}]}], links: [{from, to}]}, as boxes and arrows. */
export function tables({ tables: all = [], links = [] } = {}) {
  if (!all?.length) fail("The database diagram has no tables");
  const sheet = new Sheet(blank()), SIZE = 14, HEAD = 38, known = new Map();
  sheet.sorted = true;
  for (const t of all.slice(0, 150)) {
    const name = String(t.name), id = sheet.free(idOf(name) || "table"), group = `${id}-table`, columns = t.columns ?? [], shown = columns.slice(0, 40), pad = Math.max(0, ...shown.map((c) => String(c.name).length));
    const mark = (k) => (!k ? "" : k === true || /^p/i.test(k) ? "PK" : /^(f|ref|mul)/i.test(k) ? "FK" : /^u/i.test(k) ? "UQ" : "");
    const rows = [...shown.map((c) => `${mark(c.key).padEnd(2)} ${String(c.name).padEnd(pad)}  ${c.type ?? ""}`.trimEnd()), ...(columns.length > shown.length ? [`   and ${columns.length - shown.length} more`] : [])];
    const body = rows.length ? words(`${id}-columns`, rows.join("\n"), { size: SIZE, font: FONT.code, align: "left", vertical: "top" }) : null;
    const w = Math.max(150, (body?.width ?? 0) + 28, Math.ceil(width(name, 20)) + 36), h = HEAD + (body ? body.height + 22 : 16);
    const whole = sheet.add(common(id, "rectangle", { width: w, height: h, backgroundColor: "#ffffff", groupIds: [group] })), head = sheet.add(common(`${id}-name`, "rectangle", { width: w, height: HEAD, backgroundColor: FILLS.blue, groupIds: [group] }));
    const label = sheet.add(words(`${id}-name-label`, name, { container: head.id, groupIds: [group] }));
    attach(head, "text", label.id); center(head, label);
    if (body) sheet.add(Object.assign(body, { x: 14, y: HEAD + 11, groupIds: [group] }));
    if (!known.has(name)) known.set(name, whole);
  }
  // A link names a table or its column: "orders", "public.orders", "orders.customer_id" or {table, column}. A name
  // without its schema is found when only one table has it.
  const tail = (name) => { const l = [...known].filter(([k]) => k.split(".").pop() === name); return l.length === 1 ? l[0][1] : null; };
  const find = (end) => {
    const text = String(typeof end === "string" ? end : [end?.schema, end?.table ?? end?.name].filter(Boolean).join(".")), parts = text.split(".");
    for (let n = parts.length; n > 0; n--) { const at = parts.slice(0, n).join("."), hit = known.get(at) ?? tail(at); if (hit) return hit; }
    return null;
  };
  const had = new Set();
  for (const l of links ?? []) {
    const from = find(l.from), to = find(l.to);
    if (!from || !to || had.has(`${from.id} ${to.id}`)) continue;
    had.add(`${from.id} ${to.id}`);
    addArrow(sheet, { from: from.id, to: to.id });
  }
  arrange(sheet, sheet.units());
  return sheet.finish();
}

// Turns a short list of parts ("heading", "input", "table" …) into FigCraft layers with sizes, spacing and colours chosen,
// so that a small model only has to say what is on a screen. Nothing here touches a file; simple.mjs does that.
export const SIZES = { phone: [390, 844], tablet: [834, 1112], desktop: [1440, 900] };
export const COLORS = { blue: "#2F6FED", green: "#1F9D61", red: "#D93F3F", orange: "#D9822B", purple: "#7A5AF8", pink: "#D6458B", teal: "#0E9AA7", gray: "#667085", black: "#16181D", white: "#FFFFFF" };
const THEMES = {
  light: { page: "#F6F7F9", card: "#FFFFFF", line: "#DFE3E8", text: "#16181D", soft: "#5D6675" },
  dark: { page: "#0F1115", card: "#191C22", line: "#2D323B", text: "#F2F4F7", soft: "#A0A9B8" },
};
export const TYPES = ["heading", "text", "button", "input", "textarea", "select", "checkbox", "toggle", "badge", "link", "image", "avatar", "divider", "alert", "progress", "list", "table", "stats", "bars", "tabs", "card", "row", "column", "topbar", "sidebar", "bottombar", "dialog"];
const ALSO = { title: "heading", header: "topbar", navbar: "topbar", subtitle: "text", paragraph: "text", label: "text", btn: "button", field: "input", textfield: "input", password: "input", search: "input", dropdown: "select", radio: "checkbox", switch: "toggle", tag: "badge", chip: "badge", status: "badge", picture: "image", separator: "divider", line: "divider", notice: "alert", chart: "bars", menu: "sidebar", nav: "sidebar", tabbar: "bottombar", section: "column", container: "column", form: "column", group: "column", stack: "column", columns: "row", grid: "row", panel: "card", modal: "dialog", popup: "dialog" };
const NEEDS_TEXT = new Set(["heading", "text", "button", "input", "textarea", "select", "checkbox", "toggle", "badge", "link", "alert"]);
const NEEDS_ITEMS = new Set(["list", "stats", "bars", "tabs", "bottombar"]), HOLDS = new Set(["card", "row", "column", "dialog"]);

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const mix = (a, b, part) => { const x = rgb(a), y = rgb(b); return `#${x.map((v, i) => Math.round(v * part + y[i] * (1 - part)).toString(16).padStart(2, "0")).join("")}`.toUpperCase(); };
export const light = (h) => { const [r, g, b] = rgb(h).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
export const on = (back) => (contrast("#FFFFFF", back) >= 3 ? "#FFFFFF" : "#16181D");
/** The colour itself, or one closer to black or white when it can't be read on `back`. */
const legible = (c, back) => { let out = c; for (let i = 1; i <= 10 && contrast(out, back) < 4.5; i++) out = mix(light(back) > 0.4 ? "#000000" : "#FFFFFF", c, i / 10); return out; };

export function color(given, fallback) {
  if (given === undefined || given === null || given === "") return fallback;
  const c = String(given).trim().toLowerCase(), hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/.exec(c);
  if (Object.hasOwn(COLORS, c)) return COLORS[c];
  if (c === "grey") return COLORS.gray;
  if (hex && (c[0] === "#" || hex[1].length === 6)) return `#${hex[1].length === 3 ? [...hex[1]].map((x) => x + x).join("") : hex[1]}`.toUpperCase();
  throw new Error(`Unknown color "${given}". Use ${Object.keys(COLORS).join(", ")}, or a hex value like #2F6FED`);
}

const word = (v) => (v === undefined || v === null ? "" : typeof v === "object" ? Object.values(v).map(word).join(" | ") : String(v));
/** Small models write lists in many ways: as text with | between, as arrays or as objects. */
const split = (v) => (Array.isArray(v) ? v.map(word) : v && typeof v === "object" ? Object.values(v).map(word) : String(v ?? "").split("|")).map((x) => x.trim());
export function unpack(v, what) {
  if (typeof v !== "string") return v;
  // Often there is a bracket too many at the end.
  const t = v.trim();
  for (let end = t.length; end > 0 && t.length - end < 6; end--) try { return JSON.parse(t.slice(0, end)); } catch { /* one shorter */ }
  throw new Error(`${what} is not a list. Example: "${what}": [{"type": "heading", "text": "Sign in"}]`);
}

/** One part with its names put right, or an error that says which one and how to correct it. */
export function tidy(p, where) {
  if (typeof p === "string") p = { type: "text", text: p };
  // {"table": {"columns": …}} and {"text": {"type": "text", …}} for {"type": "table", …}
  const [key, ...more] = Object.keys(p ?? {});
  if (key && !more.length && p[key] && typeof p[key] === "object" && !Array.isArray(p[key]) && TYPES.includes(key)) p = { type: key, ...p[key] };
  if (!p || typeof p !== "object" || Array.isArray(p)) throw new Error(`${where} must look like {"type": "button", "text": "Save"}`);
  const said = String(p.type ?? p.kind ?? (p.columns ? "table" : p.parts ? "column" : p.items ? "list" : p.text ? "text" : "")).trim().toLowerCase(), type = TYPES.includes(said) ? said : ALSO[said.replace(/[\s_-]/g, "")];
  if (!type) throw new Error(`${where} has ${said ? `the unknown type "${said}"` : "no type"}. Use one of: ${TYPES.join(", ")}`);
  const text = word(p.text ?? p.label ?? p.title ?? p.name ?? (typeof p.content === "string" ? p.content : undefined) ?? "").trim();
  const inner = unpack(p.parts ?? p.children ?? (Array.isArray(p.content) ? p.content : undefined) ?? (HOLDS.has(type) ? p.items : undefined) ?? [], "parts");
  const list = (v, name) => { const l = typeof v === "string" ? (v.trim()[0] === "[" ? unpack(v, name) : v.split(/\n|,/)) : v ?? []; if (!Array.isArray(l)) throw new Error(`${where}: ${name} must be a list`); return l; };
  const out = { type, text, note: word(p.note ?? p.placeholder ?? p.value ?? p.subtitle ?? "").trim(), style: String(p.style ?? p.variant ?? "").toLowerCase(), color: p.color, active: word(p.active ?? "").trim(), on: p.on ?? p.checked ?? true, items: list(p.items ?? p.options ?? (type === "table" ? undefined : p.rows ?? (typeof p.data === "object" ? p.data : undefined)), "items").map((x) => { const l = split(x), c = l.length === 1 && ["stats", "bars"].includes(type) ? /^(.+?):\s*(.+)$/.exec(l[0]) : null; return c ? [c[1], c[2]] : l; }), columns: list(p.columns, "columns").map(word), rows: list(p.rows, "rows").map(split), parts: inner };
  if (!Array.isArray(inner)) throw new Error(`${where}: parts must be a list`);
  if (NEEDS_TEXT.has(type) && !text && out.note) Object.assign(out, { text: out.note, note: "" });
  if (NEEDS_TEXT.has(type) && !out.text) throw new Error(`${where} (${type}) needs "text"`);
  if (NEEDS_ITEMS.has(type) && !out.items.length) throw new Error(`${where} (${type}) needs "items", for example ["${{ stats: "Orders | 128 | +4%", bars: "Mon | 12", list: "Title | a second line | right side" }[type] ?? "Home"}"]`);
  if (type === "table" && !out.columns.length) throw new Error(`${where} (table) needs "columns" and "rows", for example "columns": ["Name", "Status"], "rows": [["Ann", "[Active]"]]`);
  if (HOLDS.has(type) && !inner.length) throw new Error(`${where} (${type}) needs "parts": what is inside it`);
  return out;
}

const FILL = { sizingH: "fill" }, HUG = { sizingH: "hug", sizingV: "hug" };
const text = (name, t, props = {}) => ({ type: "text", name, text: t, props: { fontSize: 14, ...props } });
const box = (name, layout, props, children) => ({ type: "frame", name, ...(props.w ? { width: props.w } : {}), ...(props.h ? { height: props.h } : {}), props: Object.fromEntries(Object.entries({ layout, sizingH: props.w ? "fixed" : "hug", sizingV: props.h ? "fixed" : "hug", fill: "none", clip: false, ...props }).filter(([k]) => k !== "w" && k !== "h")), children: children.filter(Boolean) });
const across = (name, props, children) => box(name, "horizontal", { crossAlign: "center", gap: 8, ...props }, children);
const down = (name, props, children) => box(name, "vertical", { gap: 8, ...props }, children);
const shape = (type, name, w, h, props) => ({ type, name, width: w, height: h, props });

/** A badge for "[Paid]", else words. */
function cell(t, k, props = {}) {
  const b = /^\[(.+)\]$/.exec(t);
  if (!b) return text("Cell", t || "–", { fill: k.text, ...FILL, ...props });
  return across("Cell", { ...FILL, gap: 0 }, [MAKE.badge({ text: b[1] }, k)]);
}
const MOOD = [[/^(paid|shipped|active|done|completed?|success|delivered|online|approved|open|in stock|passed|published)$/i, "green"], [/^(failed|error|cancell?ed|overdue|blocked|offline|rejected|out of stock|refunded)$/i, "red"], [/^(pending|waiting|draft|low|low stock|processing|in progress|review|warning)$/i, "orange"]];

const MAKE = {
  heading: (p, k) => text("Heading", p.text, { fontSize: p.style === "small" ? 18 : k.narrow ? 26 : 28, fontStyle: "Semi Bold", fill: color(p.color, k.text), ...FILL }),
  text: (p, k) => text("Text", p.text, { fontSize: p.style === "small" ? 13 : 15, lineHeight: "150%", fill: color(p.color, p.style === "strong" ? k.text : k.soft), ...(p.style === "strong" ? { fontStyle: "Semi Bold" } : {}), ...FILL }),
  button(p, k) {
    const c = color(p.color, /danger|delete/.test(p.style) ? COLORS.red : k.accent), quiet = /second|outline|ghost|quiet/.test(p.style);
    const wide = !k.row && (k.narrow || k.form);
    return across("Button", { h: 44, ...(wide ? FILL : {}), padding: [0, 20, 0, 20], mainAlign: "center", cornerRadius: 10, fill: quiet ? k.card : c, ...(quiet ? { stroke: k.line, strokeWeight: 1 } : {}) }, [text("Label", p.text, { fontStyle: "Semi Bold", fill: quiet ? k.text : on(c) })]);
  },
  input: (p, k, extra = null, h = 44) => down("Input", { ...FILL, gap: 6 }, [text("Label", p.text, { fontSize: 13, fontStyle: "Medium", fill: k.text, ...FILL }), across("Field", { h, ...FILL, padding: h > 44 ? 12 : [0, 14, 0, 14], crossAlign: h > 44 ? "min" : "center", cornerRadius: 10, fill: k.card, stroke: k.line, strokeWeight: 1 }, [text("Value", p.note || " ", { fill: k.soft, ...FILL }), extra])]),
  textarea: (p, k) => MAKE.input(p, k, null, 112),
  select: (p, k) => MAKE.input({ ...p, note: p.note || p.items[0]?.[0] || "Choose" }, k, { type: "vector", name: "Arrow", path: "M0 0 L5 5 L10 0", props: { stroke: k.soft, strokeWeight: 1.5, fill: "none" } }),
  checkbox: (p, k) => across("Checkbox", { ...FILL, gap: 10 }, [across("Box", { w: 20, h: 20, mainAlign: "center", cornerRadius: 5, fill: p.on ? k.accent : k.card, stroke: p.on ? k.accent : k.line, strokeWeight: 1 }, [p.on ? { type: "vector", name: "Tick", path: "M0 4 L4 8 L11 0", props: { stroke: on(k.accent), strokeWeight: 2, fill: "none" } } : null]), text("Label", p.text, { fill: k.text, ...FILL })]),
  toggle: (p, k) => across("Toggle", { ...FILL, gap: 12 }, [down("Words", { ...FILL, gap: 2 }, [text("Label", p.text, { fill: k.text, fontStyle: "Medium", ...FILL }), p.note ? text("Note", p.note, { fontSize: 13, fill: k.soft, ...FILL }) : null]), across("Switch", { w: 42, h: 24, padding: 3, mainAlign: p.on ? "max" : "min", cornerRadius: 12, fill: p.on ? k.accent : k.line }, [shape("ellipse", "Knob", 18, 18, { fill: "#FFFFFF" })])]),
  badge(p, k) { const c = color(p.color, COLORS[MOOD.find(([r]) => r.test(p.text))?.[1] ?? "gray"]), back = mix(c, k.card, 0.14); return across("Badge", { padding: [4, 10, 4, 10], cornerRadius: 12, fill: back }, [text("Label", p.text, { fontSize: 12, fontStyle: "Medium", fill: legible(c, back) })]); },
  link: (p, k) => text("Link", p.text, { fontStyle: "Medium", fill: legible(color(p.color, k.accent), k.card) }),
  image: (p, k) => across("Image", { h: k.row ? 140 : 200, ...FILL, mainAlign: "center", cornerRadius: 12, fill: mix(k.accent, k.card, 0.1) }, [text("Caption", p.text || "Image", { fontSize: 13, fill: k.soft })]),
  avatar: (p, k) => across("Avatar", { w: 40, h: 40, mainAlign: "center", cornerRadius: 20, fill: mix(k.accent, k.card, 0.16) }, [text("Initials", (p.text || "A").split(/\s+/).map((x) => x[0]).join("").slice(0, 2).toUpperCase(), { fontStyle: "Semi Bold", fill: legible(k.accent, mix(k.accent, k.card, 0.16)) })]),
  divider: (p, k) => shape("rectangle", "Divider", 100, 1, { fill: k.line, ...FILL }),
  alert(p, k) { const c = color(p.color, COLORS.orange), back = mix(c, k.card, 0.12); return down("Alert", { ...FILL, gap: 4, padding: [12, 16, 12, 16], cornerRadius: 10, fill: back, stroke: mix(c, k.card, 0.4), strokeWeight: 1 }, [text("Message", p.text, { fontStyle: "Medium", fill: k.text, ...FILL }), p.note ? text("Note", p.note, { fontSize: 13, fill: k.soft, ...FILL }) : null]); },
  progress(p, k) { const n = Math.max(0, Math.min(100, parseFloat(p.note) || 0)); return down("Progress", { ...FILL, gap: 8 }, [across("Words", FILL, [text("Label", p.text || "Progress", { fill: k.text, ...FILL }), text("Value", `${n}%`, { fill: k.soft })]), bar(n / 100, 8, k)]); },
  list: (p, k) => down("List", { ...FILL, gap: 0, cornerRadius: 12, fill: k.card, stroke: k.line, strokeWeight: 1, clip: true }, p.items.map(([a, b, c], i) => across("Item", { ...FILL, gap: 12, padding: [12, 16, 12, 16], ...under(k, i < p.items.length - 1) }, [down("Words", { ...FILL, gap: 2 }, [text("Title", a || "–", { fill: k.text, fontStyle: "Medium", ...FILL }), b ? text("Note", b, { fontSize: 13, fill: k.soft, ...FILL }) : null]), c ? (/^\[.+\]$/.test(c) ? MAKE.badge({ text: c.slice(1, -1) }, k) : text("Side", c, { fill: k.text })) : null]))),
  table(p, k) {
    const wide = p.rows.find((r) => r.length > p.columns.length);
    if (wide) throw new Error(`A table row has ${wide.length} cells and there are ${p.columns.length} columns: ${wide.join(" | ")}`);
    const line = (name, cells, more) => across(name, { ...FILL, gap: 16, padding: [12, 16, 12, 16], ...more }, cells);
    return down("Table", { ...FILL, gap: 0, cornerRadius: 12, fill: k.card, stroke: k.line, strokeWeight: 1, clip: true }, [line("Head", p.columns.map((c) => cell(c, k, { fontSize: 13, fontStyle: "Medium", fill: k.soft })), under(k, p.rows.length > 0)), ...p.rows.map((r, i) => line("Row", p.columns.map((c, n) => cell(/^(status|state)$/i.test(c) && r[n] && r[n][0] !== "[" ? `[${r[n]}]` : r[n] ?? "", k)), under(k, i < p.rows.length - 1)))]);
  },
  stats: (p, k) => wrapped("Stats", p.items.map(([a, b, c]) => down("Stat", { ...FILL, gap: 6, padding: 18, cornerRadius: 12, fill: k.card, stroke: k.line, strokeWeight: 1 }, [text("Label", a, { fontSize: 13, fill: k.soft, ...FILL }), text("Value", b || "0", { fontSize: 26, fontStyle: "Semi Bold", fill: k.text, ...FILL }), c ? text("Change", c, { fontSize: 13, fill: legible(/^[-−]/.test(c) ? COLORS.red : /^\+/.test(c) ? COLORS.green : k.soft, k.card), ...FILL }) : null])), k.narrow ? 2 : p.items.length > 6 ? 4 : p.items.length),
  bars(p, k) {
    const n = p.items.map(([, v]) => parseFloat(String(v ?? "").replace(/[^\d.-]/g, "")) || 0), top = Math.max(...n, 1);
    return down("Chart", { ...FILL, gap: 16, padding: 20, cornerRadius: 12, fill: k.card, stroke: k.line, strokeWeight: 1 }, [p.text ? text("Title", p.text, { fontSize: 16, fontStyle: "Semi Bold", fill: k.text, ...FILL }) : null, across("Bars", { h: 200, ...FILL, gap: k.narrow ? 6 : 14, crossAlign: "max" }, p.items.map(([a, b], i) => down("Bar", { ...FILL, gap: 6, crossAlign: "center" }, [text("Value", b || "0", { fontSize: 12, fill: k.soft }), { ...shape("rectangle", "Column", 30, Math.max(3, Math.round((Math.max(0, n[i]) / top) * 150)), { fill: k.accent, cornerRadius: 6, ...FILL }) }, text("Label", a, { fontSize: 12, fill: k.soft })])))]);
  },
  tabs(p, k) { const at = p.active || p.items[0][0]; return across("Tabs", { ...FILL, gap: k.narrow ? 16 : 24, ...under(k, true) }, p.items.map(([a]) => across(a === at ? "Tab (active)" : "Tab", { padding: [10, 0, 10, 0], ...(a === at ? { stroke: k.accent, strokeWeight: 2, strokeSides: [0, 0, 2, 0] } : {}) }, [text("Label", a, { fontStyle: a === at ? "Semi Bold" : "Regular", fill: a === at ? k.text : k.soft })]))); },
  card: (p, k) => down("Card", { ...FILL, gap: 16, padding: k.narrow ? 16 : 24, cornerRadius: 14, fill: k.card, stroke: k.line, strokeWeight: 1 }, [p.text ? text("Title", p.text, { fontSize: 18, fontStyle: "Semi Bold", fill: k.text, ...FILL }) : null, p.note ? text("Note", p.note, { fill: k.soft, ...FILL }) : null, ...inside(p, { ...k, row: false })]),
  column: (p, k) => down("Column", { ...FILL, gap: 16 }, inside(p, { ...k, row: false })),
  row(p, k) {
    const big = p.parts.filter((x) => !["button", "badge", "avatar", "link"].includes(x.type)).length;
    if (k.narrow && big > 2) return down("Column", { ...FILL, gap: 16 }, inside(p, { ...k, row: false }));
    return across("Row", { ...FILL, gap: k.narrow ? 12 : 16, crossAlign: p.parts.some((x) => ["card", "column", "table", "list", "bars", "image"].includes(x.type)) ? "min" : p.parts.some((x) => ["input", "select"].includes(x.type)) ? "max" : "center" }, inside(p, { ...k, row: true }));
  },
  topbar: (p, k) => across("Top bar", { h: k.narrow ? 56 : 64, ...FILL, gap: k.narrow ? 12 : 24, padding: k.narrow ? [0, 20, 0, 20] : [0, 32, 0, 32], fill: k.card, ...under(k, true) }, [text("Title", p.text || " ", { fontSize: 17, fontStyle: "Semi Bold", fill: k.text, ...FILL }), ...(k.narrow ? p.items.slice(0, 2) : p.items).map(([a]) => text("Link", a, { fontStyle: a === p.active ? "Semi Bold" : "Regular", fill: a === p.active ? k.text : k.soft })), ...inside(p, { ...k, row: true })]),
  sidebar(p, k) { const at = p.active || p.items[0]?.[0]; return down("Sidebar", { w: 240, sizingV: "fill", gap: 4, padding: [24, 12, 24, 12], fill: k.card, stroke: k.line, strokeWeight: 1, strokeSides: [0, 1, 0, 0] }, [p.text ? across("Brand", { ...FILL, padding: [0, 12, 16, 12] }, [text("Title", p.text, { fontSize: 17, fontStyle: "Semi Bold", fill: k.text, ...FILL })]) : null, ...p.items.map(([a]) => across(a === at ? "Link (active)" : "Link", { h: 40, ...FILL, padding: [0, 12, 0, 12], cornerRadius: 8, fill: a === at ? mix(k.accent, k.card, 0.12) : "none" }, [text("Label", a, { fontStyle: a === at ? "Semi Bold" : "Regular", fill: a === at ? legible(k.accent, mix(k.accent, k.card, 0.12)) : k.soft, ...FILL })])), ...inside(p, { ...k, row: false, form: true })]); },
  bottombar(p, k) { const at = p.active || p.items[0][0]; return across("Bottom bar", { h: 72, ...FILL, gap: 0, padding: [0, 8, 8, 8], fill: k.card, stroke: k.line, strokeWeight: 1, strokeSides: [1, 0, 0, 0] }, p.items.map(([a]) => down(a === at ? "Tab (active)" : "Tab", { ...FILL, gap: 6, crossAlign: "center" }, [shape("ellipse", "Icon", 20, 20, { fill: a === at ? k.accent : k.line }), text("Label", a, { fontSize: 12, fontStyle: a === at ? "Semi Bold" : "Regular", fill: a === at ? k.text : k.soft })]))); },
  dialog: (p, k) => MAKE.card(p, { ...k, form: false }),
};
const under = (k, yes) => (yes ? { stroke: k.line, strokeWeight: 1, strokeSides: [0, 0, 1, 0] } : {});
const bar = (part, h, k) => across("Bar", { h, ...FILL, gap: 0, cornerRadius: h / 2, fill: k.line, clip: true }, [shape("rectangle", `Done ${Math.round(part * 100)}%`, Math.max(1, Math.round(part * 100)), h, { fill: k.accent, cornerRadius: h / 2 })]);
function wrapped(name, children, per) {
  if (children.length <= per) return across(name, { ...FILL, gap: 12, crossAlign: "min" }, children);
  const lines = [];
  for (let i = 0; i < children.length; i += per) lines.push(across("Line", { ...FILL, gap: 12, crossAlign: "min" }, children.slice(i, i + per)));
  return down(name, { ...FILL, gap: 12 }, lines);
}
/** One part. A title given to a table, list or row of numbers goes above it. */
const make = (p, k) => (p.text && ["table", "list", "stats"].includes(p.type) ? down("Section", { ...FILL, gap: 12 }, [text("Title", p.text, { fontSize: 18, fontStyle: "Semi Bold", fill: k.text, ...FILL }), MAKE[p.type](p, { ...k, row: false })]) : MAKE[p.type](p, k));
/** `parts` already tidied. */
const inside = (p, k) => p.parts.map((x) => make(x, k));
function clean(parts, where = "parts", depth = 0) {
  const l = unpack(parts, "parts");
  if (!Array.isArray(l) || !l.length) throw new Error(`"parts" must be a list with at least one part, for example [{"type": "heading", "text": "Sign in"}]`);
  if (depth > 8) throw new Error("Too many parts inside each other");
  const out = l.map((p, i) => { const at = `${where}[${i}]`, t = tidy(p, at); return { ...t, parts: t.parts.length ? clean(t.parts, `${at}.parts`, depth + 1) : [] }; });
  // A title given twice: as words, and to the table or chart below them.
  return out.filter((p, i) => !(["heading", "text"].includes(p.type) && ["table", "list", "stats", "bars", "card"].includes(out[i + 1]?.type) && p.text === out[i + 1].text));
}
const look = (theme, accent, width) => {
  const t = String(theme ?? "light").toLowerCase();
  if (!THEMES[t]) throw new Error(`Unknown theme "${theme}". Use light or dark`);
  return { ...THEMES[t], accent: color(accent, COLORS.blue), narrow: width < 700, row: false };
};

/** A whole screen as one FigCraft layer tree. */
export function screen({ name, size = "desktop", theme, accent, center, parts }) {
  const s = SIZES[String(size).toLowerCase()];
  if (!s) throw new Error(`Unknown size "${size}". Use ${Object.keys(SIZES).join(", ")}`);
  const [w, h] = s, k = look(theme, accent, w), all = clean(parts), pick = (t) => all.filter((p) => p.type === t);
  let side = pick("sidebar")[0], foot = pick("bottombar")[0];
  // There is no room for a sidebar on a phone: its links go to the bottom.
  if (side && k.narrow) { if (!foot && side.items.length) foot = { ...side, type: "bottombar", items: side.items.slice(0, 5) }; side = null; }
  const body = all.filter((p) => !["topbar", "sidebar", "bottombar", "dialog"].includes(p.type)), pad = k.narrow ? 20 : 32;
  // Words and fields as wide as a desktop window are hard to read, so a screen with only those gets a narrower column.
  const plain = !side && !body.some((p) => ["table", "stats", "bars", "row", "image"].includes(p.type));
  const inner = body.map((p) => make(p, { ...k, form: center || (plain && !k.narrow) }));
  const column = w > 700 && (center || plain) && inner.length ? [down("Column", { w: center ? 440 : 720, gap: 20 }, inner)] : inner;
  const top = pick("topbar").map((p) => MAKE.topbar(p, k)), bottom = foot ? MAKE.bottombar(foot, k) : null;
  // At least as high as the screen, and higher when there is more on it.
  const content = down("Content", { sizingH: "fill", minHeight: h - [...top, bottom].reduce((n, b) => n + (b?.height ?? 0), 0), gap: k.narrow ? 16 : 24, padding: pad, ...(center ? { mainAlign: "center" } : {}), ...(w > 700 && (center || plain) ? { crossAlign: "center" } : {}) }, column);
  const main = [...top, content, bottom];
  const tree = box(String(name || "Screen"), side ? "horizontal" : "vertical", { gap: 0, fill: k.page, clip: true }, side ? [MAKE.sidebar(side, k), down("Main", { sizingH: "fill", gap: 0 }, main)] : main);
  Object.assign(tree, { width: w, height: h });
  Object.assign(tree.props, { sizingH: "fixed", sizingV: "hug", minHeight: h });
  const over = pick("dialog").map((p) => ({ ...down("Dialog layer", { mainAlign: "center", crossAlign: "center", padding: 20, fill: "#00000080", absolute: true, x: 0, y: 0, constraints: { horizontal: "leftRight", vertical: "topBottom" } }, [(() => { const d = MAKE.dialog(p, k), dw = k.narrow ? w - 40 : 480; return { ...d, name: "Dialog", width: dw, props: { ...d.props, sizingH: "fixed" } }; })()]), width: w, height: h }));
  for (const o of over) Object.assign(o.props, { sizingH: "fixed", sizingV: "fixed" });
  tree.children.push(...over);
  return tree;
}
/** Parts for a place that is there already; `back` is the colour behind it. */
export function pieces({ parts, accent, back, width, row }) {
  const k = look(back && light(back) < 0.2 ? "dark" : "light", accent, width);
  return clean(parts).map((p) => make(p, { ...k, row: !!row }));
}

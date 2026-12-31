// Eight easy design tools in front of FigCraft's 27, for agents on a small model. FigCraft's own tools take about 13,000
// tokens of every request, and one careless question (its command list) 54,000 more. These open the latest file, choose
// sizes and spacing (parts.mjs), check the result and save, so the model only says what it wants.
//   node simple.mjs list | read <file> | draw <file> '<json>' | change <file> '<json>' | look <file> | mcp
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { DATA, HERE, rootOf } from "./paths.mjs";
import { hash, inside, keep, list as files } from "./files.mjs";
import { COLORS, SIZES, TYPES, color, on, pieces, screen, unpack } from "./parts.mjs";

const top = process.env.FIGCRAFT_ROOT || rootOf(process.cwd()), BACKUPS = path.join(DATA, "versions");
fs.mkdirSync(top, { recursive: true });
const ROOT = fs.realpathSync(top);

// ---- FigCraft itself, started when it is first needed ------------------------------------------------------------
let engine = null;
function start() {
  const child = spawn("/bin/sh", [process.env.FIGCRAFT_MCP || path.join(HERE, "mcp.sh")], { cwd: ROOT, env: { ...process.env, FIGCRAFT_ROOT: ROOT }, stdio: ["pipe", "pipe", "pipe"] });
  const me = { child, wait: new Map(), n: 0, said: "" };
  const end = () => { if (engine === me) engine = null; for (const w of me.wait.values()) w.no(new Error(me.said.trim().split("\n").at(-1) || "FigCraft stopped. Try once more")); me.wait.clear(); };
  child.stderr.on("data", (d) => { me.said = (me.said + d).slice(-2000); });
  child.stdin.on("error", () => {});
  child.on("error", end); child.on("close", end);
  readline.createInterface({ input: child.stdout }).on("line", (l) => { let m; try { m = JSON.parse(l); } catch { return; } const w = me.wait.get(m.id); if (w) { me.wait.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.yes(m.result); } });
  me.ask = (method, params) => new Promise((yes, no) => {
    const id = ++me.n, late = setTimeout(() => { me.wait.delete(id); stop(); no(new Error("FigCraft took too long. Try a smaller change")); }, 60_000);
    me.wait.set(id, { yes: (v) => { clearTimeout(late); yes(v); }, no: (e) => { clearTimeout(late); no(e); } });
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
  me.ready = me.ask("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "designs", version: "1" } }).then(() => child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n'));
  return me;
}
export function stop() { const e = engine; engine = null; e?.child.kill(); }
async function call(name, args) {
  engine ??= start();
  const e = engine;
  await e.ready;
  const r = await e.ask("tools/call", { name, arguments: args });
  const said = r.content.find((c) => c.type === "text")?.text ?? "";
  if (r.isError) throw new Error(said.split("(known:")[0].slice(0, 300));
  if (name === "screenshot") return r.content.find((c) => c.type === "image");
  try { return JSON.parse(said); } catch { return said; }
}
const cmd = (command, params) => call("run_command", { command, params });

// ---- the file ----------------------------------------------------------------------------------------------------
const place = (f) => {
  if (typeof f !== "string" || !f.trim()) throw new Error('"file" is missing, for example "designs/shop.figcraft"');
  const at = path.isAbsolute(f) ? path.relative(ROOT, path.join(fs.existsSync(path.dirname(f)) ? fs.realpathSync(path.dirname(f)) : path.dirname(f), path.basename(f))) : path.normalize(f.trim());
  const named = /\.figcraft$/i.test(at) ? at : `${at}.figcraft`, full = named.includes("/") || fs.existsSync(path.join(ROOT, named)) ? named : `designs/${named}`;
  try { inside(ROOT, full); } catch (e) { throw new Error(`${f}: ${e.message}. Designs are saved in ${ROOT}`); }
  return full;
};
const before = new Map(); // file → [{ bytes or null, after }], for undo
/** Opens the file as it is on disk now, does `work`, and saves when it changed something. */
async function using(f, work, { make = false, write = true } = {}) {
  const full = inside(ROOT, f), old = fs.existsSync(full) ? fs.readFileSync(full) : null;
  if (!old && !make) { const l = files(ROOT); throw new Error(`There is no ${f}. ${l.length ? `The designs here: ${l.slice(0, 8).map((x) => x.file).join(", ")}` : "No designs here yet: use draw to make one"}`); }
  if (!old) { fs.mkdirSync(path.dirname(full), { recursive: true }); fs.copyFileSync(path.join(HERE, "blank.figcraft"), full, fs.constants.COPYFILE_EXCL); }
  const base = fs.readFileSync(full);
  try {
    await call("open_file", { path: f, reload: true });
    const out = await work(await call("inspect_document", { depth: 1, allPages: true, fields: ["name", "type", "absoluteBounds", "visible"] }));
    if (!write) return out;
    if (!fs.existsSync(full) || hash(fs.readFileSync(full)) !== hash(base)) throw new Error("The person changed the design just now, so nothing was saved. Read it again, then repeat this");
    if (old) keep(BACKUPS, full, old, { soon: true });
    await call("save_file", { path: f });
    before.set(f, [...(before.get(f) ?? []), { bytes: old, after: hash(fs.readFileSync(full)) }].slice(-20));
    return out;
  } catch (e) {
    stop(); // drops the half-made change
    if (!old && fs.existsSync(full) && hash(fs.readFileSync(full)) === hash(base)) fs.rmSync(full);
    throw e;
  }
}
const pageOf = (doc, wanted) => {
  if (wanted === undefined || wanted === "") return doc.pages.find((p) => p.id === doc.currentPage) ?? doc.pages[0];
  const w = String(wanted).toLowerCase(), p = doc.pages.find((x) => String(x.name).toLowerCase() === w) ?? doc.pages.find((x) => String(x.id) === w) ?? doc.pages[Number(w) - 1];
  if (!p) throw new Error(`There is no page "${wanted}". Pages: ${doc.pages.map((x) => x.name).join(", ")}`);
  return p;
};
const id = (v) => { const n = Number(String(v ?? "").replace(/^#/, "")); if (!Number.isInteger(n)) throw new Error(`"${v}" is not a layer id. Ids are the numbers that read shows, such as 12`); return n; };
const FIELDS = ["name", "type", "characters", "x", "y", "width", "height", "absoluteBounds", "fills", "layout", "visible", "fontSize", "clip"];
async function node(n, depth = 40) {
  try { return await call("get_node", { id: id(n), depth, fields: FIELDS }); } catch (e) { if (/no such node/.test(e.message)) throw new Error(`There is no layer ${n}. Use read to see the ids`); throw e; }
}

// ---- words for the model -----------------------------------------------------------------------------------------
const cut = (t, n = 60) => { const s = String(t).replace(/\s+/g, " "); return s.length > n ? `${s.slice(0, n)}…` : s; };
const words = (n) => (n.type === "TEXT" ? [n] : n.name === "Bar" ? (n.children ?? []).flatMap(words).reverse() : (n.children ?? []).flatMap(words)); // a bar as it is written: Mon | 12
const kids = (n) => (n.children ?? []).filter((c) => c.visible !== false);
const LINES = new Set(["Stat", "Item", "Head"]);
/** One line per layer. A button or field is one line with its words: their ids are only noise. */
export function outline(n, max = 90, depth = 0, out = []) {
  if (out.length > max) return out;
  const t = words(n), leaf = n.type === "TEXT" || LINES.has(n.name) || (t.length <= 2 && !kids(n).some((c) => kids(c).some((d) => kids(d).length))) || (kids(n).length > 1 && kids(n).every((c) => c.name === "Cell"));
  out.push(`${"  ".repeat(depth)}${n.id} ${cut(n.name, 40)}${leaf && t.length ? ` "${cut(t.map((x) => x.characters ?? "").join(" | "))}"` : ""}  ${Math.round(n.width)}x${Math.round(n.height)}`);
  if (!leaf) for (const c of kids(n)) outline(c, max, depth + 1, out);
  return out;
}
const told = (n, max = 90) => { const l = outline(n, max); return l.length > max ? `${l.slice(0, max).join("\n")}\n… more. Use read with the id of a part to see inside it` : l.join("\n"); };
const box = (n) => n.absoluteBounds ?? { x: 0, y: 0, width: 0, height: 0 };
/** What a person would see as wrong at once: words cut off, things outside their frame or on top of each other. */
export function problems(n, out = []) {
  const b = box(n), l = kids(n).filter((c) => c.name !== "Dialog layer"), free = !n.layout;
  for (const c of l) {
    const d = box(c), over = Math.max(b.x - d.x, b.y - d.y, d.x + d.width - b.x - b.width, d.y + d.height - b.y - b.height);
    if (n.type !== "GROUP" && over > 1.5) out.push(`${c.id} ${cut(c.characters ?? c.name, 40)} sticks out of ${n.id} ${cut(n.name, 30)} by ${Math.round(over)} px`);
    if (d.width < 1 || d.height < 1) { if (c.type !== "VECTOR" && c.type !== "LINE") out.push(`${c.id} ${cut(c.name, 30)} has no size`); }
    else if (c.type === "TEXT" && d.width < 24 && String(c.characters ?? "").length > 6) out.push(`${c.id} "${cut(c.characters, 30)}" is squeezed: there is too much side by side`);
  }
  if (free) for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
    const x = box(l[i]), y = box(l[j]), w = Math.min(x.x + x.width, y.x + y.width) - Math.max(x.x, y.x), h = Math.min(x.y + x.height, y.y + y.height) - Math.max(x.y, y.y);
    const whole = Math.min(x.width * x.height, y.width * y.height);
    if (w > 2 && h > 2 && (l[i].type === "TEXT" && l[j].type === "TEXT" || (l[i].type === "FRAME" && l[j].type === "FRAME" && w * h < whole * 0.95))) out.push(`${l[i].id} ${cut(l[i].characters ?? l[i].name, 30)} and ${l[j].id} ${cut(l[j].characters ?? l[j].name, 30)} overlap`);
  }
  for (const c of l) problems(c, out);
  return out;
}
const checked = (n) => { const p = problems(n); return p.length ? `Problems to fix:\n${p.slice(0, 8).map((x) => `- ${x}`).join("\n")}` : "Checked: nothing is cut off or overlapping. No need to look again."; };
const solid = (n) => n.fills?.find((f) => f.type === "solid" && f.visible !== false)?.color?.slice(0, 7);

/** The layer that holds `n`, and the place of `n` in it. */
function holder(whole, n) {
  for (const c of whole.children ?? []) { if (c.id === n) return { home: whole, index: whole.children.indexOf(c) }; const found = holder(c, n); if (found) return found; }
  return null;
}
/** Parts that don't take others: what is added "in" one of these goes below it. */
const WHOLE = /^(Table|Head|Cell|Chart|Bars?|List|Item|Stats?|Line|Tabs|Button|Badge|Input|Field|Checkbox|Box|Toggle|Switch|Words|Image|Avatar|Alert|Progress)$/;
const BOXES = new Set(["Stat", "Card", "Chart"]);
/** What can only be set once everything has its size: the filled part of a progress bar, and boxes side by side equally high. */
async function finish(n) {
  for (const c of kids(n)) { const p = /^Done (\d+)%$/.exec(c.name); if (p) await cmd("node.set", { ids: [c.id], width: Math.max(1, (n.width * p[1]) / 100), sizingH: "fixed" }); else await finish(c); }
  const over = kids(n).find((c) => c.name === "Dialog layer" && Math.abs(c.height - n.height) > 1);
  if (over) await cmd("node.set", { ids: [over.id], height: n.height });
  const l = n.layout?.mode === "horizontal" ? kids(n).filter((c) => BOXES.has(c.name)) : [], high = Math.max(0, ...l.map((c) => c.height)), low = l.filter((c) => c.height < high - 0.5).map((c) => c.id);
  if (low.length) await cmd("node.set", { ids: low, minHeight: high });
}

/** A screen with a sidebar doesn't grow by itself with what is beside it. */
async function grow(s) {
  const main = kids(s).find((c) => c.name === "Main");
  if (main && s.layout?.mode === "horizontal" && main.height > s.height + 1) await cmd("node.set", { ids: [s.id], minHeight: main.height });
}

const sizeOf = (n) => (n.width < 700 ? "phone" : n.width < 1000 ? "tablet" : "desktop");

/** Makes room for what was added in `n`: every layer around it with a fixed height grows, up to the whole screen. */
async function room(whole, n) {
  for (let at = n; at !== undefined;) {
    const x = await node(at, 1), bottom = Math.max(0, ...kids(x).filter((c) => c.name !== "Dialog layer").map((c) => c.y + c.height)), pad = x.layout?.padding?.[2] ?? 0;
    if (x.layout?.mode === "vertical" && bottom + pad > x.height + 1) await cmd("node.set", { ids: [x.id], sizingV: "hug", minHeight: x.height });
    else if (x.layout?.mode === "horizontal" && bottom > x.height + 1) await cmd("node.set", { ids: [x.id], minHeight: bottom, ...(x.id === whole.id ? {} : { sizingV: "hug" }) });
    at = holder(whole, at)?.home.id;
  }
}

/** The colour behind layer `n` and its accent, from the screen it is in. */
async function around(doc, n) {
  const at = box(n);
  for (const p of doc.pages) for (const s of p.children ?? []) {
    const b = box(s);
    if (at.x < b.x - 1 || at.y < b.y - 1 || at.x > b.x + b.width || at.y > b.y + b.height) continue;
    const whole = await node(s.id), chain = [];
    const find = (x) => { if (x.id === n.id) { chain.push(x); return true; } if (kids(x).some(find)) { chain.push(x); return true; } return false; };
    if (!find(whole)) continue;
    let accent;
    const seek = (x) => { if (!accent && x.name === "Button") { const c = solid(x); if (c && !Object.values(COLORS).slice(-2).includes(c.toUpperCase()) && c.toUpperCase() !== solid(whole)?.toUpperCase()) accent = c; } kids(x).forEach(seek); };
    seek(whole);
    return { screen: whole, back: chain.map(solid).find(Boolean), accent };
  }
  return { screen: n, back: solid(n) };
}

/** draw, add and redraw are one piece of work. They are three tools because a small model mixes up options, not names. */
const paint = {
  async list() { const l = files(ROOT); return l.length ? l.slice(0, 40).map((f) => `${f.file}  (${new Date(f.at).toISOString().slice(0, 16).replace("T", " ")})`).join("\n") : "No designs in this project yet. Use draw to make one."; },
  async read({ file: f, page, id: one }) {
    const at = place(f);
    return using(at, async (doc) => {
      if (one !== undefined) { const n = await node(one), t = words(n), l = outline(n); return `${at}\n${l.length > 1 || t.length < 2 ? told(n) : `${l[0]}\n${t.map((x) => `  ${x.id} "${cut(x.characters)}"`).join("\n")}`}`; }
      const p = pageOf(doc, page), l = (p.children ?? []).filter((c) => c.visible !== false);
      const head = [at, doc.pages.length > 1 ? `Pages: ${doc.pages.map((x) => `${x.name}${x === p ? " (this one)" : ""}`).join(", ")}` : ""];
      if (!l.length) return [...head, "This page is empty."].filter(Boolean).join("\n");
      if (l.length > 3) return [...head, ...l.slice(0, 80).map((c) => `${c.id} ${cut(c.name)}  ${Math.round(box(c).width)}x${Math.round(box(c).height)}`), l.length > 80 ? `… and ${l.length - 80} more` : "", "Use read with an id to see inside one."].filter(Boolean).join("\n");
      const all = [];
      for (const c of l) all.push(told(await node(c.id), 50));
      return [...head, ...all].filter(Boolean).join("\n");
    }, { write: false });
  },
  async draw({ file: f, page, name, size, theme, accent, center, parts, in: into, where, replace }) {
    const at = place(f);
    if (where !== undefined && !["inside", "above", "below"].includes(where)) throw new Error('"where" is inside, above or below');
    const list = unpack(parts, "parts");
    return using(at, async (doc) => {
      const part = replace !== undefined && !doc.pages.some((q) => (q.children ?? []).some((c) => c.id === id(replace)));
      if (into !== undefined || part) {
        let n = await node(into ?? replace), index;
        const was = `${cut(n.name, 40)}${words(n).length ? ` "${cut(words(n).map((x) => x.characters ?? "").join(" | "), 50)}"` : ""}`;
        const { screen: whole, back, accent: used } = await around(doc, n);
        const own = n.id === whole.id || !WHOLE.test(n.name);
        if (part || where === "above" || where === "below" || (!own && where !== "inside") || !n.layout) {
          const h = holder(whole, n.id);
          if (!h && !part && where && where !== "inside") throw new Error(`${n.id} is a whole screen. Give the id of a part of it, or leave "where" out to add at its end`);
          if (h?.home.layout) { index = h.index + (part || where === "above" ? 0 : 1); if (part) await cmd("edit.delete", { ids: [n.id] }); n = h.home; }
        }
        // Of a whole screen, its content is meant.
        const deep = (x) => (x.name === "Content" && x.layout ? x : kids(x).map(deep).find(Boolean));
        if (index === undefined && n.id === whole.id) n = deep(n) ?? n;
        if (index === undefined && kids(n).length === 1 && kids(n)[0].name === "Column" && n.name === "Content") n = kids(n)[0];
        if (!n.layout) throw new Error(`Parts can't be added in ${n.id} ${cut(n.name)}: it has no layout. Use the id of a Card, Column, Row or a whole screen`);
        const made = [];
        for (const p of pieces({ parts: list, accent: accent ?? used, back, width: whole.width, row: n.layout.mode === "horizontal" })) made.push((await call("create_node", { ...p, parent: n.id, ...(index === undefined ? {} : { index: index++ }), select: false, outline: true })).id);
        for (const m of made) await finish(await node(m));
        await room(whole, n.id);
        const now = await node(whole.id), show = [];
        for (const m of made) show.push(told(await node(m), 30));
        return [`Saved ${at}. ${part ? `${replace} ${was} is gone; in its place` : `Added in ${n.id} ${cut(n.name)}`}:`, ...show, checked(now)].join("\n");
      }
      const here = page ? doc.pages.find((q) => String(q.name).toLowerCase() === String(page).toLowerCase()) : pageOf(doc), same = replace === undefined && name && (here?.children ?? []).find((c) => String(c.name).toLowerCase() === String(name).trim().toLowerCase());
      if (same) throw new Error(`There is a screen "${same.name}" already: ${same.id}. To put more on it, use add with "id": ${same.id}. For another screen, give another name`);
      const tree = screen({ name, size: size ?? (replace !== undefined ? sizeOf(await node(replace, 0)) : undefined), theme, accent, center, parts: list });
      let p = page === undefined || page === "" ? pageOf(doc) : doc.pages.find((x) => String(x.name).toLowerCase() === String(page).toLowerCase());
      if (!p) p = { ...(await cmd("page.add", { name: String(page) })), children: [] };
      const l = (p.children ?? []).filter((c) => c.visible !== false);
      let x = l.length ? Math.max(...l.map((c) => box(c).x + box(c).width)) + 80 : 0, y = l.length ? Math.min(...l.map((c) => box(c).y)) : 0;
      if (replace !== undefined) {
        const was = await node(replace, 0), home = doc.pages.find((q) => (q.children ?? []).some((c) => c.id === was.id));
        p = home; x = box(was).x; y = box(was).y;
        if (!name) tree.name = was.name;
        await cmd("edit.delete", { ids: [was.id] });
      }
      const made = await call("create_node", { ...tree, parent: p.id, x: Math.round(x), y: Math.round(y), select: false, outline: true });
      await grow(await node(made.id)); await finish(await node(made.id));
      const n = await node(made.id);
      return [`Saved ${at}${doc.pages.length > 1 || page ? `, page ${p.name ?? page}` : ""}. The new screen:`, told(n), checked(n)].join("\n");
    }, { make: into === undefined && replace === undefined });
  },
  async change({ file: f, set, remove, copy }) {
    const at = place(f), sets = unpack(set ?? [], "set"), gone = [unpack(remove ?? [], "remove")].flat(), twins = [unpack(copy ?? [], "copy")].flat();
    const all = Array.isArray(sets) ? sets : [sets];
    if (!all.length && !gone.length && !twins.length) throw new Error('Nothing to change. Example: "set": [{"id": 12, "text": "Save"}]');
    return using(at, async (doc) => {
      const said = [], touched = new Set();
      for (const c of twins) {
        const n = await node(c?.id ?? c, 0), made = await cmd("frame.addBeside", { id: n.id }).catch(() => cmd("edit.duplicate", { ids: [n.id] })), nid = made.id ?? made.ids?.[0];
        if (c?.name) await cmd("node.set", { ids: [nid], name: String(c.name) });
        said.push(`Copied ${n.id} to:`, told(await node(nid)));
        touched.add(nid);
      }
      for (const s of all) {
        if (!s || typeof s !== "object") throw new Error('Each entry of "set" must look like {"id": 12, "text": "Save"}');
        const n = await node(s.id), t = words(n), props = {}, known = ["id", "text", "note", "color", "background", "name", "fontSize", "width", "height", "x", "y", "hidden", "after", "before"], odd = Object.keys(s).filter((k) => !known.includes(k));
        if (odd.length) throw new Error(`"${odd[0]}" can't be set. Use ${known.slice(1).join(", ")}`);
        if (Object.keys(s).length < 2) throw new Error(`Say what to change on ${s.id}, for example "text" or "color"`);
        if (s.text !== undefined && /^(Bars?|Chart)$/.test(n.name)) throw new Error(`To change a chart, draw it again: redraw with the id of its Chart, and "parts": [{"type": "bars", …}]`);
        const every = String(s.text ?? "").split("|").map((x) => x.trim());
        if (n.type !== "TEXT" && every.length > 1 && every.length === t.length) for (const [i, x] of t.entries()) await cmd("node.set", { ids: [x.id], characters: every[i] });
        else if (s.text !== undefined) {
          const to = n.type === "TEXT" ? n : t.length < 4 ? t[0] : null;
          if (!to) throw new Error(t.length ? `${n.id} ${cut(n.name)} has several texts. Use the id of one: ${t.slice(0, 8).map((x) => `${x.id} "${cut(x.characters, 24)}"`).join(", ")}. To draw it differently, use redraw with "id": ${n.id}` : `${n.id} ${cut(n.name)} has no text`);
          await cmd("node.set", { ids: [to.id], characters: String(s.text) });
        }
        if (s.note !== undefined) { if (t.length < 2 || t.length > 3) throw new Error(`${n.id} ${cut(n.name)} has no second text. Use the id of the text itself`); await cmd("node.set", { ids: [t[1].id], characters: String(s.note) }); }
        // "Make the button green" is about the button, not its words, which stay readable.
        if (/^(Button|Badge)$/.test(n.name) && solid(n) && (s.color ?? s.background) !== undefined) {
          const c = color(s.background ?? s.color);
          props.fill = c;
          if (t.length) await cmd("node.set", { ids: t.map((x) => x.id), fill: s.background !== undefined && s.color !== undefined ? color(s.color) : on(c) });
        } else if (s.color !== undefined) { const ids = t.length ? t.map((x) => x.id) : [n.id]; await cmd("node.set", { ids, fill: color(s.color) }); }
        if (s.background !== undefined && !props.fill) { if (n.type === "TEXT") throw new Error(`${n.id} is a text: use "color"`); props.fill = color(s.background); }
        if (s.fontSize !== undefined) { if (!t.length) throw new Error(`${n.id} ${cut(n.name)} has no text`); await cmd("node.set", { ids: t.map((x) => x.id), fontSize: Number(s.fontSize) }); }
        if (s.name !== undefined) props.name = String(s.name);
        if (s.hidden !== undefined) props.visible = !s.hidden;
        for (const [k, z] of [["width", "sizingH"], ["height", "sizingV"]]) if (s[k] !== undefined) { if (!(Number(s[k]) > 0)) throw new Error(`"${k}" must be a number of pixels`); props[k] = Number(s[k]); props[z] = "fixed"; }
        for (const k of ["x", "y"]) if (s[k] !== undefined) props[k] = Number(s[k]);
        if (Object.keys(props).length) await cmd("node.set", { ids: [n.id], ...props });
        const next = s.after ?? s.before;
        if (next !== undefined) {
          const { screen: whole } = await around(doc, await node(next, 0));
          let home = null;
          const seek = (x) => { for (const c of x.children ?? []) { if (c.id === id(next)) home = x; else seek(c); } };
          seek(whole);
          if (!home) throw new Error(`${next} is a whole screen: use "x" and "y" for those`);
          const order = home.children.map((c) => c.id).filter((c) => c !== n.id);
          await cmd("node.reparent", { ids: [n.id], parent: home.id, index: order.indexOf(id(next)) + (s.after !== undefined ? 1 : 0) });
        }
        said.push(`Changed ${n.id} ${cut(n.name, 40)}`);
        touched.add(n.id);
      }
      if (gone.length) {
        const names = [];
        for (const g of gone) { const n = await node(g, 0); names.push(`${n.id} ${cut(n.name, 40)}`); touched.delete(n.id); }
        await cmd("edit.delete", { ids: gone.map(id) });
        said.push(`Removed ${names.join(", ")}`);
      }
      const seen = new Map();
      for (const n of touched) { try { const w = (await around(doc, await node(n, 0))).screen; await grow(w); seen.set(w.id, await node(w.id)); } catch { /* it was in something that was removed */ } }
      const wrong = [...seen.values()].flatMap((w) => problems(w));
      return [`Saved ${at}`, ...said, wrong.length ? `Problems to fix:\n${wrong.slice(0, 8).map((x) => `- ${x}`).join("\n")}` : "Checked: nothing is cut off or overlapping. No need to look again."].join("\n");
    });
  },
  async look({ file: f, page, id: one, picture }) {
    const at = place(f);
    return using(at, async (doc) => {
      const p = one === undefined ? pageOf(doc, page) : null, ids = p ? (p.children ?? []).filter((c) => c.visible !== false).map((c) => c.id) : [id(one)], said = [];
      if (!ids.length) return "This page is empty.";
      for (const n of ids.slice(0, 40)) said.push(...problems(await node(n)));
      const t = said.length ? `Problems to fix:\n${said.slice(0, 12).map((x) => `- ${x}`).join("\n")}` : "Nothing is cut off or overlapping.";
      if (!picture) return t;
      return { text: t, image: await call("screenshot", { ids: ids.slice(0, 6), maxSize: 1200 }) };
    }, { write: false });
  },
  async undo({ file: f }) {
    const at = place(f), full = inside(ROOT, at), l = before.get(at) ?? [], last = l.at(-1);
    if (!last) throw new Error("There is nothing of yours to undo in this session");
    if (!fs.existsSync(full) || hash(fs.readFileSync(full)) !== last.after) throw new Error("The person changed the design after you, so it can't be undone here. Read it and use change");
    if (last.bytes) { const part = path.join(path.dirname(full), `.${path.basename(full)}.${process.pid}.part`); fs.writeFileSync(part, last.bytes); fs.renameSync(part, full); } else { keep(BACKUPS, full, fs.readFileSync(full), { soon: true }); fs.rmSync(full); }
    before.set(at, l.slice(0, -1));
    stop();
    return last.bytes ? `Took back your last change of ${at}` : `Took back ${at}: it was new, so the file is gone`;
  },
};

const needs = (v, tool) => { if (v === undefined) throw new Error(`${tool} needs "id": the number of a layer, from read`); return v; };
const { draw, ...rest } = paint;
export const run = {
  ...rest,
  async draw({ file, page, name, size, theme, accent, center, parts, id: one }) {
    if (one !== undefined) throw new Error("draw makes a new screen and takes no id. Use add to put parts on a screen, or redraw to replace something");
    return draw({ file, page, name, size, theme, accent, center, parts });
  },
  async add({ file, id: one, where, accent, parts }) { return draw({ file, in: needs(one, "add"), where, accent, parts }); },
  async redraw({ file, id: one, name, size, theme, accent, center, parts }) { return draw({ file, replace: needs(one, "redraw"), name, size, theme, accent, center, parts }); },
};

// ---- the tools ---------------------------------------------------------------------------------------------------
const text = { type: "string" }, number = { type: "number" }, strings = { type: "array", items: text };
const FILE = { type: "string", description: "Such as designs/shop.figcraft" }, PAGE = { type: "string", description: "Name of a page. Leave out for the page that is open" }, ID = { type: "integer", description: "Number of a layer, from read" };
const COLOR = { type: "string", description: `${Object.keys(COLORS).join(", ")} or #2F6FED` };
const PART = { type: "object", properties: {
  type: { enum: TYPES }, text: { type: "string", description: "Its words: title, label or caption" }, note: { type: "string", description: "Second line, value in a field, or percent of progress" },
  items: { ...strings, description: 'For list "Title | second line | right side", stats "Orders | 128 | +4%", bars "Mon | 12", tabs, sidebar, bottombar and topbar "Home"' },
  active: { type: "string", description: "The chosen item" }, columns: strings, rows: { type: "array", items: strings, description: 'Of a table. "[Paid]" makes a badge' },
  parts: { type: "array", items: { type: "object" }, description: "What is inside a card, row, column or dialog: the same kind of parts" },
  style: { enum: ["primary", "secondary", "danger", "small", "strong"] }, color: COLOR, on: { type: "boolean", description: "For checkbox and toggle" } } };
const SAME = { type: "array", items: { type: "object", properties: { type: { enum: TYPES } } }, description: "The same kind of parts as in draw" };
export const TOOLS = [
  { name: "list", description: "The design files of this project, newest first.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "read", description: "What is in a design: its screens and layers with their ids. The person may have changed it, so read before you change something.", inputSchema: { type: "object", required: ["file"], properties: { file: FILE, page: PAGE, id: { ...ID, description: "Only this screen or layer" } } }, annotations: { readOnlyHint: true } },
  { name: "draw", description: 'Draws a new screen from a list of parts, from top to bottom, and saves it. Sizes, spacing and colors are chosen for you. Makes the file when it is not there. Example: {"file": "designs/shop.figcraft", "name": "Sign in", "size": "phone", "parts": [{"type": "heading", "text": "Sign in"}, {"type": "input", "text": "Email", "note": "ann@example.com"}, {"type": "button", "text": "Continue"}]}', inputSchema: { type: "object", required: ["file", "parts"], properties: { file: FILE, name: { type: "string", description: "Name of the screen" }, size: { enum: Object.keys(SIZES) }, theme: { enum: ["light", "dark"] }, accent: { ...COLOR, description: `Main color: ${COLOR.description}` }, center: { type: "boolean", description: "Everything in the middle, for sign-in and message screens" }, parts: { type: "array", items: PART }, page: { ...PAGE, description: "Name of a page; made when it is not there" } } } },
  { name: "add", description: 'Adds parts to a screen that is there; everything on it stays. Example, a table below layer 40: {"file": "designs/shop.figcraft", "id": 40, "where": "below", "parts": [{"type": "table", "text": "Customers", "columns": ["Name", "City"], "rows": [["Ann Lee", "Utrecht"]]}]}', inputSchema: { type: "object", required: ["file", "id", "parts"], properties: { file: FILE, id: { ...ID, description: "A screen, to add at its end, or a layer of it" }, where: { enum: ["inside", "above", "below"], description: "Of that layer" }, parts: SAME } } },
  { name: "redraw", description: "Removes a layer or screen and draws other parts in its place. What was in it is gone; to keep it, use add.", inputSchema: { type: "object", required: ["file", "id", "parts"], properties: { file: FILE, id: ID, parts: SAME } } },
  { name: "change", description: 'Changes, moves, copies or removes layers and saves. All of it happens, or nothing. Copy a screen of the person to make a new one in the same style, then set its texts. Example: {"file": "designs/shop.figcraft", "set": [{"id": 12, "text": "Pay now", "background": "green"}], "remove": [15]}', inputSchema: { type: "object", required: ["file"], properties: { file: FILE,
    set: { type: "array", items: { type: "object", required: ["id"], properties: { id: ID, text, note: { type: "string", description: "Its second text, such as the value of a field" }, color: { type: "string", description: "Of a button, or of words" }, background: text, fontSize: number, width: number, height: number, x: number, y: number, name: text, hidden: { type: "boolean" }, after: { ...ID, description: "Move it after this layer" }, before: { ...ID, description: "Move it before this layer" } } } },
    remove: { type: "array", items: { type: "integer" } }, copy: { type: "array", items: { type: "object", required: ["id"], properties: { id: ID, name: text } } } } } },
  { name: "look", description: "Checks a page or layer for things that are cut off or overlap. Set picture only if you can see pictures.", inputSchema: { type: "object", required: ["file"], properties: { file: FILE, page: PAGE, id: ID, picture: { type: "boolean" } } }, annotations: { readOnlyHint: true } },
  { name: "undo", description: "Takes back the last thing you did to a file.", inputSchema: { type: "object", required: ["file"], properties: { file: FILE } } },
];

function mcp() {
  const say = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  let line = Promise.resolve(), closed = false;
  const input = readline.createInterface({ input: process.stdin });
  input.on("close", () => { closed = true; line.finally(stop); });
  for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => { stop(); process.exit(0); });
  input.on("line", (l) => {
    let m;
    try { m = JSON.parse(l); } catch { return say({ id: null, error: { code: -32700, message: "Not JSON" } }); }
    if (!m || typeof m !== "object" || m.id === undefined) return; // a notification
    const answer = (result) => say({ id: m.id, result });
    if (m.method === "initialize") return answer({ protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "designs", version: "1.0.0" }, instructions: `Designs are .figcraft files in ${ROOT}. The person may have the same file open beside you: what you save shows up there, and their changes are in the file.` });
    if (m.method === "ping") return answer({});
    if (m.method === "tools/list") return answer({ tools: TOOLS });
    if (m.method !== "tools/call") return say({ id: m.id, error: { code: -32601, message: `Unknown method ${m.method}` } });
    const { name, arguments: args } = m.params ?? {};
    if (!Object.hasOwn(run, name ?? "")) return say({ id: m.id, error: { code: -32602, message: `Unknown tool ${name}` } });
    // One at a time: two changes of the same file would undo each other.
    line = line.then(async () => { try { const r = await run[name](args ?? {}); answer({ content: typeof r === "string" ? [{ type: "text", text: r }] : [{ type: "text", text: r.text }, r.image].filter(Boolean) }); } catch (e) { answer({ content: [{ type: "text", text: e.message }], isError: true }); } if (closed) stop(); });
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const [what, name, given] = process.argv.slice(2);
  if (what === "mcp") mcp();
  else if (!Object.hasOwn(run, what ?? "")) { console.error("list | read <file> | draw <file> <json> | change <file> <json> | look <file> | mcp"); process.exit(2); }
  else try { const r = await run[what]({ ...(given ? JSON.parse(given) : {}), ...(name ? { file: name } : {}) }); console.log(r.text ?? r); } catch (e) { console.error(e.message); process.exitCode = 1; } finally { stop(); }
}

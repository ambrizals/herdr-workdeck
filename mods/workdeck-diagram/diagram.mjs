// Diagrams from a terminal or an agent, without a window. It works in the project it is started in (its repository, or
// the folder; ~/Diagrams from the home folder) and touches only .drawio files.
//   node diagram.mjs list
//   node diagram.mjs read diagrams/shop.drawio
//   node diagram.mjs create diagrams/shop.drawio '{"tables": […], "shapes": […], "links": […]}'      or - for JSON from stdin
//   node diagram.mjs change diagrams/shop.drawio '{"add": {…}, "change": […], "remove": […]}'
//   node diagram.mjs mcp                                                                  the same four as tools (MCP)
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { EARLIER, HERE, rootOf } from "./paths.mjs";
import { inside, list, load, save } from "./files.mjs";
import { COLOR_NAMES, KINDS, SHAPE_KINDS, change, create, summary } from "./build.mjs";
import { count, normal } from "./xml.mjs";

const top = process.env.DIAGRAM_ROOT || rootOf(process.cwd());
fs.mkdirSync(top, { recursive: true });
const ROOT = fs.realpathSync(top), TEMPLATES = JSON.parse(fs.readFileSync(path.join(HERE, "templates/index.json"), "utf8"));
/** Agents often have the whole path: of a file in this folder that is fine too. */
const file = (f) => {
  if (typeof f !== "string" || !f) throw new Error("file is missing, for example diagrams/shop.drawio");
  const at = path.isAbsolute(f) ? path.relative(ROOT, f) : f, named = /\.drawio$/i.test(at) ? at : `${at}.drawio`;
  // A name alone is one in diagrams/, unless there is such a file here.
  const full = named.includes("/") || fs.existsSync(path.join(ROOT, named)) ? named : `diagrams/${named}`;
  try { inside(ROOT, full); } catch (e) { throw new Error(`${f}: ${e.message}. Diagrams are saved in ${ROOT}`); }
  return full;
};
const made = (d) => [["Tables", d.tables], ["Shapes", d.shapes], ["Links", d.links]].filter(([, l]) => l.length).map(([n, l]) => `${n}: ${l.join(", ")}`).join("\n");

export const run = {
  list() { const l = list(ROOT); return l.length ? l.map((f) => `${f.file}  (${new Date(f.at).toISOString().slice(0, 16).replace("T", " ")})`).join("\n") : "No draw.io diagrams in this project yet."; },
  read({ file: f, page }) { const at = file(f); return `${at}: ${summary(load(ROOT, at).text, page)}`; },
  create({ file: f, template, ...spec }) {
    const at = file(f), full = inside(ROOT, at), from = template ? TEMPLATES.find((t) => t.id === template) : null;
    if (template && !from) throw new Error(`Unknown template "${template}". Use ${TEMPLATES.map((t) => t.id).join(", ")}`);
    const old = fs.existsSync(full) && fs.statSync(full).size ? load(ROOT, at) : null;
    if (old && (count(old.text).shapes || count(old.text).packed)) throw new Error(`${at} is there already. Use change, or another name`);
    if (!from && !spec.tables?.length && !spec.shapes?.length) throw new Error("Give at least one table or shape, or a template");
    const { text, done } = create(spec, from && fs.readFileSync(path.join(HERE, "templates", `${from.id}.drawio`), "utf8"));
    save(ROOT, at, text, { base: old?.hash ?? null, force: fs.existsSync(full) && !old, backups: EARLIER });
    return [`Saved ${at}`, from ? `From the template ${from.name}. Read it before you change it` : "", made(done)].filter(Boolean).join("\n");
  },
  change({ file: f, ...spec }) {
    const at = file(f), { text, hash } = load(ROOT, at), r = change(text, spec);
    if (r.text === normal(text)) return "Nothing to change";
    // The person may have saved between the two: then nothing is written.
    try { save(ROOT, at, r.text, { base: hash, backups: EARLIER }); } catch (e) { throw e.code === 409 || e.status === 409 ? new Error("The person changed the diagram just now. Read it again, then repeat the change") : e; }
    return [`Saved ${at}`, made(r.done), r.changed.length ? `Changed: ${r.changed.join(", ")}` : "", r.removed.length ? `Removed: ${r.removed.join(", ")}` : ""].filter(Boolean).join("\n");
  },
};

const text = { type: "string" }, number = { type: "number" }, FILE = { type: "string", description: "Path in the project, such as diagrams/shop.drawio" }, PAGE = { type: "string", description: "Name or number of a page; the first when left out" };
const COLOR = { enum: COLOR_NAMES }, PLACE = { x: number, y: number, w: number, h: number }, IN = { type: "string", description: "id of the group it is in" };
const COLUMN = { type: "object", required: ["name"], properties: { name: text, type: { type: "string", description: "Such as uuid or varchar(255)" }, key: { type: "string", description: "pk, fk or unique; several with a space" }, optional: { type: "boolean", description: "May be NULL" }, ref: { type: "string", description: "table.column it refers to: marks it fk and draws the relation" } } };
const TABLE = { type: "object", required: ["name", "columns"], properties: { id: { type: "string", description: "Made from the name when left out" }, name: text, color: COLOR, columns: { type: "array", items: COLUMN }, in: IN, ...PLACE } };
const SHAPE = { type: "object", required: ["text"], properties: { id: { type: "string", description: "Short name to refer to it by; made from the text when left out" }, type: { enum: ["class", ...SHAPE_KINDS], description: "box when left out. circle is a process, store a data store and box an outsider in a data flow diagram; group is a titled area around others" }, text, note: { type: "string", description: "A second, smaller line" }, color: COLOR, fields: { type: "array", items: text, description: "Of a class, such as + id: string" }, methods: { type: "array", items: text }, abstract: { type: "boolean" }, in: IN, ...PLACE } };
const LINK = { type: "object", required: ["from", "to"], properties: { id: text, from: { type: "string", description: "id of a shape, or table.column" }, to: text, kind: { enum: Object.keys(KINDS), description: "arrow when left out, many-to-one between columns. inherits and implements point at the parent; has and owns start at the whole" }, text: { type: "string", description: "Label" }, dashed: { type: "boolean" } } };
const NEW = { tables: { type: "array", items: TABLE }, shapes: { type: "array", items: SHAPE }, links: { type: "array", items: LINK, description: "Relations given with ref are drawn already" } }, DIRECTION = { enum: ["right", "down"], description: "right when left out" };
export const TOOLS = [
  { name: "list", description: "The draw.io diagrams (.drawio files) of this project, newest first.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "read", description: "What is in a diagram: tables with their columns, shapes and links, with ids and places. The person may have changed it, so read before every change.", inputSchema: { type: "object", required: ["file"], properties: { file: FILE, page: PAGE } }, annotations: { readOnlyHint: true } },
  { name: "create", description: "Makes a new diagram from tables, shapes and links. Leave out x, y, w and h: everything is placed and the lines go round the boxes. Or starts from a template.", inputSchema: { type: "object", required: ["file"], properties: { file: FILE, title: { type: "string", description: "Name of the page" }, direction: DIRECTION, ...NEW, template: { enum: TEMPLATES.map((t) => t.id) } } } },
  { name: "change", description: "Changes a diagram and leaves the rest as it is. All of it happens, or nothing.", inputSchema: { type: "object", required: ["file"], properties: { file: FILE, page: PAGE,
    add: { type: "object", properties: NEW, description: "New ones, placed beside what they are joined to" },
    change: { type: "array", description: "Only what is given changes. A table takes columns to add; table.column takes text, type, key, optional and ref; a link takes text, kind, from and to", items: { type: "object", required: ["id"], properties: { id: text, text, color: COLOR, columns: { type: "array", items: COLUMN }, type: text, key: text, optional: { type: "boolean" }, ref: text, kind: { enum: Object.keys(KINDS) }, from: text, to: text, ...PLACE } } },
    remove: { type: "array", items: text, description: "ids or table.column; their links go with them" }, layout: { type: "boolean", description: "Place everything anew. Only when asked: it undoes where the person put things" }, direction: DIRECTION } } },
];

function mcp() {
  const say = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    let m;
    try { m = JSON.parse(line); } catch { return say({ id: null, error: { code: -32700, message: "Not JSON" } }); }
    if (!m || typeof m !== "object" || m.id === undefined) return; // a notification
    const answer = (result) => say({ id: m.id, result });
    if (m.method === "initialize") return answer({ protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "diagrams", version: "1.0.0" }, instructions: `Diagrams are draw.io files in ${ROOT}. The person may have the same file open beside you: what you save shows up there, and their changes are in the file.` });
    if (m.method === "ping") return answer({});
    if (m.method === "tools/list") return answer({ tools: TOOLS });
    if (m.method !== "tools/call") return say({ id: m.id, error: { code: -32601, message: `Unknown method ${m.method}` } });
    const { name, arguments: args = {} } = m.params ?? {};
    if (!Object.hasOwn(run, name ?? "")) return say({ id: m.id, error: { code: -32602, message: `Unknown tool ${name}` } });
    try { answer({ content: [{ type: "text", text: run[name](args) }] }); } catch (e) { answer({ content: [{ type: "text", text: e.message }], isError: true }); }
  });
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const [what, name, given] = process.argv.slice(2);
  if (what === "mcp") mcp();
  else if (!Object.hasOwn(run, what ?? "")) { console.error("list | read <file> | create <file> <json or -> | change <file> <json or -> | mcp"); process.exit(2); }
  else try { console.log(run[what]({ ...(given ? JSON.parse(given === "-" ? fs.readFileSync(0, "utf8") : given) : {}), ...(name ? { file: name } : {}) })); } catch (e) { console.error(e.message); process.exit(1); }
}

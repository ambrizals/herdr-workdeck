// Drawings from a terminal or an agent, without a window. It works in the project it is started in
// (its repository, or the folder; ~/Drawings from the home folder) and touches only .excalidraw files.
//   node draw.mjs list
//   node draw.mjs read drawings/flow.excalidraw
//   node draw.mjs create drawings/flow.excalidraw '{"shapes": […], "arrows": […]}'      or - for JSON from stdin
//   node draw.mjs change drawings/flow.excalidraw '{"add": {…}, "change": […], "remove": […]}'
//   node draw.mjs mcp                                                                    the same four as tools (MCP)
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { DATA, rootOf } from "./paths.mjs";
import { inside, list, load, save } from "./files.mjs";
import { fromText, toText } from "./scene.mjs";
import { change, create, summary } from "./build.mjs";

const top = process.env.DRAW_ROOT || rootOf(process.cwd());
fs.mkdirSync(top, { recursive: true });
const ROOT = fs.realpathSync(top), VERSIONS = path.join(DATA, "earlier");
/** Agents often have the whole path: of a file in this folder that is fine too. */
const file = (f) => {
  if (typeof f !== "string" || !f) throw new Error("file is missing, for example drawings/order-flow.excalidraw");
  const at = path.isAbsolute(f) ? path.relative(ROOT, f) : f, full = /\.excalidraw$/i.test(at) ? at : `${at}.excalidraw`;
  try { inside(ROOT, full); } catch (e) { throw new Error(`${f}: ${e.message}. Drawings are saved in ${ROOT}`); }
  return full;
};
const made = (m) => [m.shapes.length ? `Shapes: ${m.shapes.join(", ")}` : "", m.arrows.length ? `Arrows: ${m.arrows.join(", ")}` : ""].filter(Boolean).join("\n");

export const run = {
  list() { const l = list(ROOT); return l.length ? l.map((f) => `${f.file}  (${new Date(f.at).toISOString().slice(0, 16).replace("T", " ")})`).join("\n") : "No drawings in this project yet."; },
  read({ file: f }) { const at = file(f); return `${at}: ${summary(fromText(load(ROOT, at).text))}`; },
  create({ file: f, ...spec }) {
    const at = file(f), full = inside(ROOT, at);
    if (fs.existsSync(full) && fs.statSync(full).size && fromText(load(ROOT, at).text).elements.length) throw new Error(`${at} is there already. Use change, or another name`);
    if (!spec.shapes?.length) throw new Error("shapes is empty: give at least one");
    const { scene, made: m } = create(spec), base = fs.existsSync(full) ? load(ROOT, at).hash : null;
    save(ROOT, at, toText(scene), { base, backups: VERSIONS });
    return `Saved ${at}\n${made(m)}`;
  },
  change({ file: f, ...spec }) {
    const at = file(f), { text, hash } = load(ROOT, at), r = change(fromText(text), spec), out = toText(r.scene);
    if (out === toText(fromText(text))) return "Nothing to change";
    // The person may have saved between the two: then nothing is written.
    try { save(ROOT, at, out, { base: hash, backups: VERSIONS }); } catch (e) { throw e.code === 409 ? new Error("The person changed the drawing just now. Read it again, then repeat the change") : e; }
    return [`Saved ${at}`, made(r.made), r.changed.length ? `Changed: ${r.changed.join(", ")}` : "", r.removed.length ? `Removed: ${r.removed.join(", ")}` : ""].filter(Boolean).join("\n");
  },
};

const COLORS = "blue, green, yellow, orange, red, pink, violet, teal, gray, white or #rrggbb";
const FILE = { type: "string", description: "Path in the project, such as drawings/order-flow.excalidraw" }, text = { type: "string" }, number = { type: "number" };
const SHAPE = { type: "object", required: ["text"], properties: {
  id: { type: "string", description: "Short name to refer to it by; made from the text when left out" }, type: { enum: ["box", "diamond", "ellipse", "text", "frame"], description: "box when left out; diamond for a decision; frame is a titled area around others" },
  text: { type: "string", description: "Its words, or the title of a frame" }, note: { type: "string", description: "A second line" }, color: { type: "string", description: `Fill: ${COLORS}` }, line: { type: "string", description: "Outline colour" }, dashed: { type: "boolean" },
  in: { type: "string", description: "id of the frame it is in" }, x: number, y: number, w: number, h: number } };
const ARROW = { type: "object", required: ["from", "to"], properties: { id: text, from: { type: "string", description: "id of a shape" }, to: { type: "string", description: "id of a shape" }, text: { type: "string", description: "Label" }, color: text, dashed: { type: "boolean" }, both: { type: "boolean", description: "Heads at both ends" }, head: { type: "boolean", description: "false for a plain line" } } };
const DIRECTION = { enum: ["right", "down"], description: "Which way the flow goes; right when left out" };
export const TOOLS = [
  { name: "list", description: "The drawings (.excalidraw files) of this project, newest first.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "read", description: "What is in a drawing: each shape and arrow with its id, words, colour and place. The person may have changed it, so read before every change.", inputSchema: { type: "object", required: ["file"], properties: { file: FILE } }, annotations: { readOnlyHint: true } },
  { name: "create", description: "Makes a new quick sketch or simple flow (Excalidraw). Not for a database design, ERD, UML or data flow, unless they name Excalidraw: the diagram agent makes those (draw.io), when there is one. Leave out x, y, w and h: shapes are sized for their words and placed by their arrows.", inputSchema: { type: "object", required: ["file", "shapes"], properties: { file: FILE, direction: DIRECTION, shapes: { type: "array", items: SHAPE }, arrows: { type: "array", items: ARROW } } } },
  { name: "change", description: "Changes a drawing and leaves the rest as it is. All of it happens, or nothing. Arrows follow their shapes.", inputSchema: { type: "object", required: ["file"], properties: { file: FILE,
    add: { type: "object", properties: { shapes: { type: "array", items: SHAPE }, arrows: { type: "array", items: ARROW } }, description: "New ones, placed beside what they are joined to" },
    change: { type: "array", items: { type: "object", required: ["id"], properties: { ...SHAPE.properties, id: text, from: text, to: text, in: undefined, note: undefined } }, description: "Only what is given changes. An arrow takes text, color, dashed, from and to" },
    remove: { type: "array", items: text, description: "ids; the arrows of a shape go with it" }, layout: { type: "boolean", description: "Place everything anew. Only when asked: it undoes where the person put things" }, direction: DIRECTION } } },
];

function mcp() {
  const say = (m) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  readline.createInterface({ input: process.stdin }).on("line", (line) => {
    let m;
    try { m = JSON.parse(line); } catch { return say({ id: null, error: { code: -32700, message: "Not JSON" } }); }
    if (!m || typeof m !== "object" || m.id === undefined) return; // a notification
    const answer = (result) => say({ id: m.id, result });
    if (m.method === "initialize") return answer({ protocolVersion: m.params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "drawings", version: "1.0.0" }, instructions: `Drawings are Excalidraw files in ${ROOT}. The person may have the same file open beside you: what you save shows up there, and their changes are in the file.` });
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

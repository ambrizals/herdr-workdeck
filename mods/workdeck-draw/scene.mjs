// A drawing as text. The page and the agents' tools both read and write through this, so a file looks the same whoever
// saved it: one property a line, always in the same order, without what changes on every save. A small change in a
// drawing is a small change in git. No file system and no page here.

const FIRST = ["type", "id", "x", "y", "width", "height", "angle", "text", "name", "strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "strokeStyle", "roughness", "opacity"];
/** Counters of the editor's own, new on every touch: it makes them again when it opens the file. */
const LEAVE = new Set(["version", "versionNonce", "updated", "index", "isDeleted", "lastCommittedPoint"]);
const SETTINGS = ["viewBackgroundColor", "gridSize", "gridStep", "gridModeEnabled"];
const START = { viewBackgroundColor: "#ffffff", gridSize: 20, gridStep: 5, gridModeEnabled: false };
const SOURCE = "https://excalidraw.com";

const round = (n, by) => Math.round(n * by) / by || 0; // never -0
function tidy(key, v) {
  if (typeof v === "number") return round(v, ["x", "y", "width", "height"].includes(key) ? 100 : 1e6);
  if (key === "points" && Array.isArray(v)) return v.map((p) => p.map((n) => round(n, 100)));
  if (Array.isArray(v)) return v.map((x) => tidy("", x));
  if (v && typeof v === "object") return Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, tidy(k, v[k])]));
  return v;
}
/** An element as it is saved. */
export function plain(e) {
  const keys = [...FIRST.filter((k) => k in e), ...Object.keys(e).filter((k) => !FIRST.includes(k)).sort()];
  return Object.fromEntries(keys.filter((k) => !LEAVE.has(k) && e[k] !== undefined).map((k) => [k, k === "boundElements" && !e[k]?.length ? null : tidy(k, e[k])]));
}
/** What a drawing is, without what doesn't belong in the file. */
export function normal({ elements = [], appState = {}, files = {} } = {}) {
  const shown = elements.filter((e) => e && !e.isDeleted).map(plain), used = new Set(shown.map((e) => e.fileId).filter(Boolean));
  return {
    elements: shown,
    appState: Object.fromEntries(SETTINGS.map((k) => [k, appState?.[k] ?? START[k]])),
    files: Object.fromEntries(Object.keys(files ?? {}).filter((id) => used.has(id)).sort().map((id) => { const { mimeType, dataURL, created } = files[id]; return [id, { mimeType, id, dataURL, created: created ?? 0 }]; })),
  };
}

// Short lists and objects stay on one line: a point is not three lines.
function write(v, pad) {
  if (v === null || typeof v !== "object") return JSON.stringify(v);
  const flat = JSON.stringify(v);
  if (flat.length <= 100 || (Array.isArray(v) && v.every((x) => typeof x === "number"))) return flat;
  const deep = `${pad}  `;
  if (Array.isArray(v)) return `[\n${v.map((x) => deep + write(x, deep)).join(",\n")}\n${pad}]`;
  return `{\n${Object.entries(v).map(([k, x]) => `${deep}${JSON.stringify(k)}: ${write(x, deep)}`).join(",\n")}\n${pad}}`;
}
export function toText(scene) {
  const { elements, appState, files } = normal(scene), list = elements.map((e) => `    {\n${Object.entries(e).map(([k, v]) => `      ${JSON.stringify(k)}: ${write(v, "      ")}`).join(",\n")}\n    }`);
  return `{\n  "type": "excalidraw",\n  "version": 2,\n  "source": "${SOURCE}",\n  "elements": [${list.length ? `\n${list.join(",\n")}\n  ` : ""}],\n  "appState": ${write(appState, "  ")},\n  "files": ${write(files, "  ")}\n}\n`;
}
export const blank = () => ({ elements: [], appState: { ...START }, files: {} });

/** A file's text as a drawing; throws a sentence to show when it isn't one. An empty file is a blank drawing. */
export function fromText(text) {
  if (!text.trim()) return blank();
  let d;
  try { d = JSON.parse(text); } catch (e) { throw new Error(/^(<{7}|={7}|>{7})/m.test(text) ? "This file has a merge conflict from git in it. Solve that first" : `This file isn't a complete drawing: ${e.message}`); }
  if (d?.type !== "excalidraw" || !Array.isArray(d.elements)) throw new Error("This file isn't an Excalidraw drawing");
  if (d.elements.some((e) => !e || typeof e !== "object" || typeof e.type !== "string")) throw new Error("This drawing has an element without a type");
  // An id twice would make two things move as one.
  const had = new Set();
  const elements = d.elements.filter((e) => !e.isDeleted).map((e, i) => { let id = typeof e.id === "string" && e.id ? e.id : `item-${i + 1}`; while (had.has(id)) id += "-2"; had.add(id); return { ...e, id }; });
  return normal({ elements, appState: d.appState && typeof d.appState === "object" ? d.appState : {}, files: d.files && typeof d.files === "object" ? d.files : {} });
}
export const same = (a, b) => JSON.stringify(normal(a)) === JSON.stringify(normal(b));

// The page: Excalidraw on one file of the project. It saves by itself, and takes in what an agent writes meanwhile.
// It has no bar of its own: the name, the state and the buttons are in Herdr's top bar (workdeck-topbar/draw-tab.js).
import { fromText, normal, plain, same, toText } from "./scene.mjs";
import { merge } from "./merge.mjs";

const q = new URLSearchParams(location.search), root = q.get("root"), key = q.get("key"), tab = q.get("tab");
const inHerdr = q.get("bar") === "1";
const $ = (id) => document.getElementById(id);
const at = { file: q.get("file"), hash: null, base: null, seen: 0, dirty: false, since: 0, quiet: 0, busy: false, touched: false, theirs: false, asking: false, ex: null, lib: null, source: null, look: "" };
const QUIET = 900, LONGEST = 5000;
const api = (op, args = {}, init) => fetch(`api/${op}?${new URLSearchParams({ root, key, tab, ...args })}`, init);
const json = async (...a) => { const r = await api(...a), d = await r.json(); if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status }); return d; };
const base = (f) => f.split("/").pop(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let noteTimer;
const note = (text, ms = 2600) => { $("note").textContent = text; $("note").style.opacity = 1; clearTimeout(noteTimer); noteTimer = setTimeout(() => ($("note").style.opacity = 0), ms); };
// Herdr's top bar and tab read the title: a dot while something isn't saved.
const title = () => { document.title = `${at.dirty ? "● " : ""}${at.file ? base(at.file) : "Drawings"}`; };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const button = (text, act, go) => el("button", { className: `ours${go ? " go" : ""}`, textContent: text, onclick: act });
const say = (...kids) => { $("say").replaceChildren(...kids); $("say").hidden = false; };

// ---- Light or dark: what Herdr says, else what the computer says
const system = matchMedia("(prefers-color-scheme: dark)");
let theme = q.get("theme"), drawTheme = () => {};
const dark = () => (theme ? theme === "dark" : system.matches);
const paint = () => { document.documentElement.style.colorScheme = dark() ? "dark" : "light"; drawTheme(); };
system.onchange = paint;

// ---- The file
function watch() {
  at.source?.close();
  at.source = new EventSource(`api/watch?${new URLSearchParams({ root, key, tab, file: at.file, hash: at.hash ?? "" })}`);
  at.source.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.changed && m.changed !== at.hash) { at.theirs = true; step(); }
    else if (m.gone) note("This drawing was moved or deleted. Your next change saves it again.", 5000);
    else if (m.do) press(m.do).catch((x) => note(x.message, 5000));
  };
}
async function read() {
  const r = await api("file", { file: at.file });
  if (!r.ok) throw Object.assign(new Error((await r.json()).error), { status: r.status });
  const { restore } = at.lib, d = fromText(await r.text());
  // As the editor keeps it, so that only real changes count.
  const { elements, appState, files } = restore({ elements: d.elements, appState: d.appState, files: d.files }, null, null, { repairBindings: true });
  return { hash: r.headers.get("x-hash"), scene: { elements, files, appState: normal({ appState: { ...d.appState, viewBackgroundColor: appState.viewBackgroundColor ?? d.appState.viewBackgroundColor } }).appState } };
}
const now = () => ({ elements: at.ex.getSceneElements(), appState: at.ex.getAppState(), files: at.ex.getFiles() });
const settled = () => { at.base = normal(now()); at.dirty = false; at.touched = false; title(); };
// Halfway a stroke or a word nothing is taken in or saved.
const midway = () => { const s = at.ex.getAppState(); return Boolean(s.cursorButton === "down" || s.newElement || s.multiElement || s.selectedLinearElement?.isEditing || s.editingLinearElement || s.resizingElement || s.isResizing || s.isRotating || s.selectedElementsAreBeingDragged); };
const writing = () => Boolean(at.ex.getAppState().editingTextElement);

/** Puts a drawing on the canvas; what is the same stays the same object, so a selection isn't lost. */
function show(scene) {
  const had = new Map(at.ex.getSceneElementsIncludingDeleted().map((e) => [e.id, e])), next = new Set(scene.elements.map((e) => e.id));
  const elements = scene.elements.map((e) => {
    const old = had.get(e.id);
    if (old && !old.isDeleted && JSON.stringify(plain(old)) === JSON.stringify(plain(e))) return old;
    return { ...(old ?? {}), ...e, isDeleted: false, index: old?.index ?? null, version: (old?.version ?? 0) + 1, versionNonce: Math.floor(Math.random() * 2 ** 31), updated: Date.now() };
  });
  for (const e of had.values()) if (!next.has(e.id)) elements.push(e.isDeleted ? e : { ...e, isDeleted: true, version: e.version + 1, versionNonce: Math.floor(Math.random() * 2 ** 31) });
  const files = Object.values(scene.files ?? {});
  if (files.length) at.ex.addFiles(files);
  at.ex.updateScene({ elements: at.lib.restoreElements(elements, null), appState: scene.appState, captureUpdate: at.lib.CaptureUpdateAction.NEVER });
}

async function takeIn() {
  const theirs = await read();
  if (theirs.hash === at.hash) return;
  if (same(now(), at.base)) { show(theirs.scene); at.hash = theirs.hash; settled(); return note("Updated"); }
  const r = merge(at.base, now(), theirs.scene);
  if (r.conflicts.length) return ask(r, theirs);
  show(r.scene);
  Object.assign(at, { hash: theirs.hash, base: normal(theirs.scene), touched: true, dirty: true });
  at.quiet = Date.now() - QUIET; // yours is saved with theirs in it
  title();
  note("Updated. Your changes are kept");
}
async function save() {
  const scene = normal(now());
  if (same(scene, at.base)) { at.dirty = false; return title(); }
  const seen = at.seen, text = toText(scene);
  try {
    const d = await json("save", { file: at.file, base: at.hash ?? "" }, { method: "POST", body: text });
    Object.assign(at, { hash: d.hash, base: scene, file: d.file, dirty: at.seen !== seen, since: Date.now() });
    title();
  } catch (e) { if (e.status !== 409) throw e; at.theirs = true; }
}
/** One thing at a time: first what came from outside, then saving. */
async function step({ soon = false } = {}) {
  if (at.busy || at.asking || !at.ex || midway()) return;
  at.busy = true;
  try {
    if (at.theirs && !writing()) { at.theirs = false; await takeIn(); }
    else if (at.dirty && !at.theirs && (soon || Date.now() - at.quiet >= QUIET || Date.now() - at.since > LONGEST)) await save();
    at.failed = false;
  } catch (e) {
    if (e.status === 404 && at.theirs === false && !at.dirty) return;
    if (!at.failed) note(e instanceof TypeError ? "Not saved: the drawing server isn't running. Choose Reload in the top bar" : `${at.dirty ? "Not saved" : "Not updated"}: ${e.message}`, 6000);
    at.failed = true;
    at.quiet = Date.now() + 2000;
  } finally { at.busy = false; }
}
setInterval(() => step(), 300);
addEventListener("visibilitychange", () => { if (document.hidden) step({ soon: true }); });
addEventListener("beforeunload", (e) => { if (at.dirty) { step({ soon: true }); e.preventDefault(); } });

// The same shape changed twice: nothing is written until one is picked.
function ask(r, theirs) {
  const d = $("clash"), by = new Map(r.scene.elements.map((e) => [e.id, e])), n = r.conflicts.filter((id) => !by.get(id)?.containerId && by.get(id)?.type !== "arrow").length || r.conflicts.length;
  at.asking = true;
  $("what").textContent = `${n === 1 ? "One shape was" : `${n} shapes were`} changed on both sides. Everything else is already put together. "Keep both" saves yours as a copy beside this one.`;
  d.onclick = async (e) => {
    const what = e.target.dataset?.do;
    if (!what) return;
    d.close();
    try {
      if (what === "both") {
        const { file } = await json("save", { file: at.file.replace(/\.excalidraw$/i, "-mine.excalidraw"), copy: 1 }, { method: "POST", body: toText(now()) });
        note(`Yours is saved as ${base(file)}`, 5000);
      }
      if (what === "mine") { show(r.scene); Object.assign(at, { hash: theirs.hash, base: normal(theirs.scene), touched: true, dirty: true }); }
      else { show(theirs.scene); at.hash = theirs.hash; settled(); }
      title();
    } catch (x) { note(`Not done: ${x.message}`, 6000); at.theirs = true; } finally { at.asking = false; }
  };
  d.oncancel = (e) => e.preventDefault();
  d.showModal();
}

// ---- Pictures
async function picture(kind, clip) {
  const { exportToBlob, exportToSvg } = at.lib, { elements, appState, files } = now();
  if (!elements.length) return note("There is nothing to export yet");
  const look = { viewBackgroundColor: appState.viewBackgroundColor, exportBackground: true, exportWithDarkMode: false, exportEmbedScene: false };
  const body = kind === "svg" ? new XMLSerializer().serializeToString(await exportToSvg({ elements, appState: look, files, exportPadding: 20 }))
    : await exportToBlob({ elements, appState: look, files, mimeType: "image/png", exportPadding: 20, getDimensions: (w, h) => { const scale = Math.min(2, 8000 / Math.max(w, h)); return { width: w * scale, height: h * scale, scale }; } });
  if (clip) { await json("clip", { kind }, { method: "POST", body }); return note(`Copied as ${kind.toUpperCase()}`); }
  const { file } = await json("export", { file: at.file, ext: `.${kind}` }, { method: "POST", body });
  note(`Saved ${file}`, 4000);
}
async function press(what) {
  if (what === "dark" || what === "light") { theme = what; const u = new URL(location.href); u.searchParams.set("theme", what); history.replaceState(null, "", u); return paint(); } // also after a reload
  if (!at.ex) return;
  if (what === "save") return step({ soon: true });
  if (what === "png" || what === "svg") return picture(what, false);
  if (what === "copy-png" || what === "copy-svg") return picture(what.slice(5), true);
  if (what === "reload") { if (at.dirty) await step({ soon: true }); if (at.dirty) return note("Some changes aren't saved yet"); location.reload(); }
}

// ---- The editor
async function draw() {
  $("say").hidden = true;
  window.EXCALIDRAW_ASSET_PATH = new URL("app/node_modules/@excalidraw/excalidraw/dist/prod/", location.href).href;
  document.head.append(el("link", { rel: "stylesheet", href: "app/node_modules/@excalidraw/excalidraw/dist/prod/index.css" }));
  at.lib = await import("./app/main.js");
  const { React, createRoot, Excalidraw, MainMenu, getSceneVersion } = at.lib, h = React.createElement;
  let first;
  try { first = await read(); } catch (e) { return say(el("h1", { textContent: "This drawing can't be opened" }), el("p", { textContent: `${at.file}: ${e.message}` }), button("Try again", () => location.reload(), true)); }
  at.hash = first.hash;
  title(); watch();
  const changed = (elements, state) => {
    if (!at.ex) return;
    const v = getSceneVersion(elements), look = JSON.stringify([state.viewBackgroundColor, state.gridModeEnabled, state.gridSize, state.gridStep]);
    if (v === at.seen && look === at.look) return;
    Object.assign(at, { seen: v, look });
    // Before the first touch it is the editor itself, measuring letters as fonts arrive.
    if (!at.touched) { at.base = normal(now()); return; }
    if (!at.dirty) { at.dirty = true; at.since = Date.now(); title(); }
    at.quiet = Date.now();
  };
  const menu = () => h(MainMenu, null,
    ...(inHerdr ? [] : [h(MainMenu.Item, { key: "all", onSelect: () => leave() }, "All drawings"), h(MainMenu.Item, { key: "png", onSelect: () => press("png").catch((e) => note(e.message)) }, "Save as PNG in the project"), h(MainMenu.Item, { key: "svg", onSelect: () => press("svg").catch((e) => note(e.message)) }, "Save as SVG in the project"), h(MainMenu.Separator, { key: "line" })]),
    h(MainMenu.DefaultItems.SearchMenu, { key: "find" }), h(MainMenu.DefaultItems.Help, { key: "help" }), h(MainMenu.DefaultItems.ClearCanvas, { key: "clear" }), h(MainMenu.Separator, { key: "line2" }), h(MainMenu.DefaultItems.ChangeCanvasBackground, { key: "back" }));
  const App = () => {
    const [, again] = React.useReducer((n) => n + 1, 0);
    drawTheme = again;
    return h(Excalidraw, {
      excalidrawAPI: (x) => { at.ex = x; }, onChange: changed, theme: dark() ? "dark" : "light", name: base(at.file).replace(/\.excalidraw$/i, ""),
      initialData: { ...first.scene, appState: first.scene.appState, scrollToContent: true }, isCollaborating: false, aiEnabled: false, validateEmbeddable: false, autoFocus: true, handleKeyboardGlobally: true,
      UIOptions: { canvasActions: { loadScene: false, export: false, saveToActiveFile: false, saveAsImage: false, toggleTheme: false }, welcomeScreen: false },
    }, menu());
  };
  createRoot($("draw")).render(h(App));
  while (!at.ex) await sleep(20);
  at.base = normal(first.scene);
  for (const kind of ["pointerdown", "keydown", "paste", "drop", "wheel"]) addEventListener(kind, () => { if (!at.touched && at.ex) { if (kind !== "wheel") { at.base = normal(now()); at.touched = true; } } }, { capture: true });
}
// The file is saved by itself, and its dialogs for files on the computer would lead away from the project.
addEventListener("keydown", (e) => {
  if (!(e.metaKey || e.ctrlKey) || !["s", "o"].includes(e.key.toLowerCase())) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.key.toLowerCase() === "s") { press("save"); note("Drawings are saved by themselves"); }
}, { capture: true });

// ---- Without a file: the folder's drawings; without Excalidraw: its download
async function leave() { await step({ soon: true }); if (at.dirty) return note("Some changes aren't saved yet"); location.search = new URLSearchParams([...q].filter(([k]) => k !== "file")); }
const go = (file) => { location.search = new URLSearchParams({ ...Object.fromEntries(q), file }); };
async function choose() {
  const d = await json("list"), fresh = button("New drawing", async () => go((await json("new", { name: "" }, { method: "POST" })).file), true);
  if (!d.files.length) return say(el("h1", { textContent: "No drawings here yet" }), el("p", { textContent: `They are saved as .excalidraw files in the drawings folder of ${d.name}. Start one here, or ask an agent to draw it.` }), fresh);
  say(el("h1", { textContent: `Drawings in ${d.name}` }), el("ul", {}, ...d.files.map((f) => el("li", {}, el("button", { className: "ours", onclick: () => go(f.file) }, base(f.file).replace(/\.excalidraw$/i, ""), " ", el("span", { textContent: f.file }))))), fresh);
}
async function first(s) {
  if (s.busy) {
    say(el("h1", { textContent: "Downloading Excalidraw…" }), el("div", { className: "track" }, Object.assign(el("i"), { style: `width: ${Math.round((s.done ?? 0) * 100)}%` })));
    await sleep(400);
    return begin();
  }
  say(el("h1", { textContent: "Excalidraw isn't here yet" }), el("p", { textContent: s.error ? `The download didn't work: ${s.error}.` : `Drawings use Excalidraw ${s.version} (free, MIT). It is downloaded once, about 32 MB, and then works without the internet.` }),
    button(s.error ? "Try again" : "Download Excalidraw", async () => { await fetch("api/setup", { method: "POST" }); begin(); }, true));
}
async function begin() {
  const s = await (await fetch("api/setup")).json();
  if (!s.ready) return first(s);
  return at.file ? draw() : choose();
}
paint(); title();
begin().catch((e) => say(el("h1", { textContent: "The page couldn't start" }), el("p", { textContent: e.message }), button("Try again", () => location.reload(), true)));

// The page: draw.io in a frame, on one file of the project. It saves by itself, and takes in what an agent or Git
// writes meanwhile. It has no bar of its own in Herdr: the name, the state and the buttons are in the top bar
// (workdeck-topbar/diagram-tab.js), which reads the state from the title: "● " not saved yet, "▲ " changed on both sides,
// "✕ " couldn't be saved.
import { normal } from "./xml.mjs";

const q = new URLSearchParams(location.search), root = q.get("root"), key = q.get("key"), tab = q.get("tab"), inHerdr = q.get("bar") === "1";
const $ = (id) => document.getElementById(id);
// base: the diagram as the editor has it when nothing is unsaved. theirs: a newer file, not taken in yet.
const at = { file: q.get("file"), hash: null, base: null, dirty: false, since: 0, quiet: 0, busy: false, look: false, clash: null, failed: null, wd: null, frame: null, source: null };
const QUIET = 700, LONGEST = 4000;
const api = (op, args = {}, init) => fetch(`api/${op}?${new URLSearchParams({ root, key, tab, ...args })}`, init);
const answer = async (r) => { if (!r.ok) { const d = await r.json().catch(() => ({})); throw Object.assign(new Error(d.error ?? `The server answered ${r.status}`), { status: r.status }); } return r; };
const json = async (...a) => (await answer(await api(...a))).json();
const post = (op, args, body) => json(op, args, { method: "POST", body });
const base = (f) => f.split("/").pop(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let noteTimer;
const note = (text, ms = 2600) => { $("note").textContent = text; $("note").style.opacity = 1; clearTimeout(noteTimer); noteTimer = setTimeout(() => ($("note").style.opacity = 0), ms); };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const button = (text, act, go) => el("button", { className: go ? "go" : "", textContent: text, onclick: act });
const say = (...kids) => { $("say").replaceChildren(...kids); $("say").hidden = false; };
const tell = (e) => note(e.message, 6000);

function state() {
  const sign = at.clash ? "▲ " : at.failed ? "✕ " : at.dirty ? "● " : "", s = $("strip");
  document.title = `${sign}${at.file ? base(at.file) : "Diagrams"}`;
  if (inHerdr) return;
  // In another browser there is no top bar to say it.
  s.hidden = !at.clash && !at.failed;
  if (at.clash) s.replaceChildren(el("span", { textContent: "This file was changed outside while you had changes. The one you don't choose is kept in Versions." }), button("Keep mine", () => press("mine").catch(tell)), button("Load the new one", () => press("theirs").catch(tell), true));
  else if (at.failed) s.replaceChildren(el("span", { textContent: `Not saved: ${at.failed}` }), button("Save a copy in ~/Diagrams", () => press("elsewhere").catch(tell)), button("Try again", () => press("save").catch(tell), true));
}

// ---- Light or dark: what Herdr says, else what the computer says
const system = matchMedia("(prefers-color-scheme: dark)");
let theme = q.get("theme");
const dark = () => (theme ? theme === "dark" : system.matches);
const paint = () => { document.documentElement.style.colorScheme = dark() ? "dark" : "light"; at.wd?.dark(dark()); };
system.onchange = paint;

// ---- The file
function watch() {
  at.source?.close();
  at.source = new EventSource(`api/watch?${new URLSearchParams({ root, key, tab, file: at.file, hash: at.hash ?? "" })}`);
  at.source.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.changed && m.changed !== at.hash) { at.look = true; step(); }
    else if (m.gone) note("This diagram was moved or deleted. Your next change saves it again.", 5000);
    else if (m.do) press(m.do).catch(tell);
  };
}
const read = async () => { const r = await answer(await api("file", { file: at.file })); return { hash: r.headers.get("x-hash"), text: normal(await r.text()) }; };
const now = () => normal(at.wd.text());
const settled = () => { at.base = now(); Object.assign(at, { dirty: false, clash: null, failed: null }); state(); };
const show = (theirs) => { at.wd.show(theirs.text); at.hash = theirs.hash; settled(); };

function changed() {
  if (!at.base) return;
  const same = now() === at.base;
  if (same) { if (at.dirty && !at.clash) { at.dirty = false; state(); } return; }
  if (!at.dirty) { at.dirty = true; at.since = Date.now(); }
  at.quiet = Date.now();
  state();
}
/** What came from outside. With nothing unsaved it is simply shown; else the person chooses, and nothing is written until then. */
async function takeIn() {
  const theirs = await read();
  if (theirs.hash === at.hash) return;
  if (!at.dirty) { show(theirs); return note("Updated"); }
  at.clash = theirs;
  state();
}
async function save(force = false) {
  const text = now();
  try {
    const d = await post("save", { file: at.file, base: at.hash ?? "", ...(force ? { force: 1 } : {}) }, text);
    Object.assign(at, { hash: d.hash, file: d.file, base: text, since: Date.now(), failed: null, clash: null });
    at.dirty = now() !== text;
    state();
  } catch (e) {
    if (e.status === 409) { at.look = true; return; }
    at.failed = e instanceof TypeError ? "the diagram server isn't running. Reload the tab" : e.message;
    at.quiet = Date.now() + 4000; // tried again by itself
    state();
  }
}
/** One thing at a time: first what came from outside, then saving. */
async function step({ soon = false } = {}) {
  if (at.busy || !at.wd || !at.base) return;
  at.busy = true;
  try {
    if (at.look && !at.wd.midway()) { at.look = false; await takeIn(); }
    else if (at.dirty && !at.clash && !at.look && (soon || Date.now() - at.quiet >= QUIET || (Date.now() - at.since > LONGEST && !at.failed))) await save();
  } catch (e) { if (e.status !== 404) { note(`Not updated: ${e.message}`, 6000); } } finally { at.busy = false; }
}
/** Everything saved, or a reason why not. */
async function flush() {
  for (let i = 0; i < 40 && at.busy; i++) await sleep(50);
  if (at.dirty) await step({ soon: true });
  if (at.dirty) throw new Error(at.clash ? "Choose first which one to keep" : "Some changes aren't saved yet");
}
setInterval(() => step(), 250);
addEventListener("visibilitychange", () => { if (document.hidden) step({ soon: true }); });
addEventListener("beforeunload", (e) => { if (at.dirty) { step({ soon: true }); e.preventDefault(); } });

// ---- Pictures: draw.io makes them of the page in front
const waiting = new Map();
const send = (m) => at.frame.contentWindow.postMessage(JSON.stringify(m), location.origin);
const ask = (format, more) => new Promise((done, bad) => {
  const id = Math.random().toString(36).slice(2), timer = setTimeout(() => { waiting.delete(id); bad(new Error("draw.io didn't make the picture")); }, 30_000);
  waiting.set(id, (m) => { clearTimeout(timer); waiting.delete(id); done(m.data); });
  send({ action: "export", format, id, spin: null, ...more });
});
const bytes = async (uri) => {
  const [, kind, body] = /^data:([^,]*),([\s\S]*)$/.exec(uri) ?? [];
  if (!body) throw new Error("draw.io didn't make the picture");
  return kind.includes("base64") ? Uint8Array.from(atob(body), (c) => c.charCodeAt(0)) : new TextEncoder().encode(decodeURIComponent(body));
};
async function picture(kind, clip) {
  if (!/<mxCell[^>]*\s(?:vertex|edge)="1"/.test(now())) return note("There is nothing to export yet");
  const body = await bytes(await ask(kind, { scale: kind === "png" ? 2 : 1, border: 12, background: "#ffffff", theme: "light", transparent: false, embedImages: true }));
  if (clip) { await post("clip", { kind }, body); return note("Copied as a picture"); }
  const { file } = await post("export", { file: at.file, ext: `.${kind}` }, body);
  note(`Saved ${file}`, 4000);
}
async function press(what) {
  if (what === "dark" || what === "light") { theme = what; const u = new URL(location.href); u.searchParams.set("theme", what); history.replaceState(null, "", u); return paint(); } // also after a reload
  if (!at.wd) return;
  if (what === "menu") return at.wd.menu();
  if (what === "save") { at.failed = null; return step({ soon: true }); }
  if (what === "png" || what === "svg") return picture(what, false);
  if (what === "copy") return picture("png", true);
  if (what === "reload") { await flush(); return location.reload(); }
  if (what === "elsewhere") { const { file } = await post("elsewhere", { file: at.file }, now()); return note(`A copy is saved as ${file}`, 6000); }
  if (what === "mine" && at.clash) { at.hash = at.clash.hash; await save(true); return note("Yours is saved. The other one is in Versions", 4000); }
  if (what === "theirs" && at.clash) { await post("aside", { file: at.file }, now()); show(at.clash); return note("Loaded. Yours is in Versions", 4000); }
  if (what.startsWith("restore:")) {
    await flush();
    const text = normal(await (await answer(await api("version", { file: at.file, id: what.slice(8) }))).text());
    const d = await post("save", { file: at.file, base: at.hash, force: 1 }, text);
    show({ text, hash: d.hash });
    return note("That version is back. The one before it is in Versions", 4000);
  }
}

// ---- The editor
async function draw() {
  let first;
  try { first = await read(); } catch (e) { return say(el("h1", { textContent: "This diagram can't be opened" }), el("p", { textContent: `${at.file}: ${e.message}` }), button("Try again", () => location.reload(), true)); }
  $("say").hidden = true;
  state();
  addEventListener("message", (e) => {
    if (e.source !== at.frame?.contentWindow || e.origin !== location.origin || typeof e.data !== "string") return;
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.event === "configure") send({ action: "configure", config: { compressXml: false, defaultLibraries: "general;basic;arrows2;uml;er;flowchart", autosaveDelay: 0, enableCssDarkMode: true } });
    else if (m.event === "init") send({ action: "load", autosave: 1, modified: 0, title: base(at.file), xml: first.text });
    else if (m.event === "load" && !at.wd) {
      at.wd = at.frame.contentWindow.wd;
      at.hash = first.hash;
      at.wd.dark(dark());
      at.wd.panels();
      setTimeout(() => at.wd.middle(), 60); // once the panels have their width
      settled(); watch();
    } else if (m.event === "autosave") changed();
    else if (m.event === "save") { step({ soon: true }); note("Diagrams are saved by themselves"); }
    else if (m.event === "export") waiting.get(m.message?.id)?.(m);
  });
  const how = new URLSearchParams({ embed: 1, proto: "json", configure: 1, stealth: 1, libraries: 1, noSaveBtn: 1, noExitBtn: 1, saveAndExit: 0, spin: 0, ui: "kennedy", lang: "en", dark: dark() ? 1 : 0 });
  at.frame = el("iframe", { src: `app/index.html?${how}`, title: "draw.io" });
  document.body.append(at.frame);
}

// ---- Without a file: the folder's diagrams; without draw.io: its download
const go = (file) => { location.search = new URLSearchParams({ ...Object.fromEntries(q), file }); };
async function choose() {
  const d = await json("list"), fresh = button("New diagram", async () => go((await post("new", { name: "" })).file), true);
  if (!d.files.length) return say(el("h1", { textContent: "No diagrams here yet" }), el("p", { textContent: `They are saved as .drawio files in the diagrams folder of ${d.name}.` }), fresh);
  say(el("h1", { textContent: `Diagrams in ${d.name}` }), el("ul", {}, ...d.files.map((f) => el("li", {}, el("button", { onclick: () => go(f.file) }, base(f.file).replace(/\.drawio$/i, ""), " ", el("span", { textContent: f.file }))))), fresh);
}
async function first(s) {
  if (s.busy) {
    say(el("h1", { textContent: "Downloading draw.io…" }), el("div", { className: "track" }, Object.assign(el("i"), { style: `width: ${Math.round((s.done ?? 0) * 100)}%` })));
    await sleep(400);
    return begin();
  }
  say(el("h1", { textContent: "draw.io isn't here yet" }), el("p", { textContent: s.error ? `The download didn't work: ${s.error}.` : `Diagrams use draw.io ${s.version} (free, open source). It is downloaded once, about ${s.download} MB, and then works without the internet.` }),
    button(s.error ? "Try again" : "Download draw.io", async () => { await fetch("api/setup", { method: "POST" }); begin(); }, true));
}
async function begin() {
  const s = await (await fetch("api/setup")).json();
  if (!s.ready) return first(s);
  return at.file ? draw() : choose();
}
paint(); state();
begin().catch((e) => say(el("h1", { textContent: "The page couldn't start" }), el("p", { textContent: e.message }), button("Try again", () => location.reload(), true)));

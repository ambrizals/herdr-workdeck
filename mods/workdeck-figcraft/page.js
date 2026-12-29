// The page around FigCraft: the folder's designs, then the editor in a frame, saving into the folder by itself.
const q = new URLSearchParams(location.search), root = q.get("root"), tab = q.get("tab");
const $ = (id) => document.getElementById(id);
const at = { file: null, hash: null, dirty: false, frame: null, ready: false, pending: null, source: null, saving: false, quiet: 0 };
const api = (op, args = {}, init) => fetch(`api/${op}?${new URLSearchParams({ root, tab, ...args })}`, init);
const json = async (...a) => { const r = await api(...a), d = await r.json(); if (!r.ok) throw Object.assign(new Error(d.error), { status: r.status, hash: d.hash }); return d; };
const base = (f) => f.split("/").pop(), dirOf = (f) => (f?.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "");
let noteTimer;
const note = (text) => { $("note").textContent = text; $("note").style.opacity = 1; clearTimeout(noteTimer); noteTimer = setTimeout(() => ($("note").style.opacity = 0), 2600); };
// Herdr's top bar and tab read the title: a dot while something isn't saved.
const title = () => { document.title = `${at.dirty ? "● " : ""}${at.file ? base(at.file) : "Designs"}`; };
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };

function watch() {
  at.source?.close();
  at.source = new EventSource(`api/watch?${new URLSearchParams({ root, tab, ...(at.file ? { file: at.file, hash: at.hash } : {}) })}`);
  at.source.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.changed && m.changed !== at.hash) (at.dirty ? save() : load("Updated"));
    else if (m.gone) note("This design was moved or deleted. Your next change saves it again.");
    else if (m.do === "save") save();
    else if (m.do === "home") leave();
    else if (m.do === "reload") load("Loaded again");
  };
}

// ---- The folder's designs
let shown = "";
async function home() {
  const box = $("home");
  box.hidden = false;
  title();
  const s = await (await fetch("api/setup")).json();
  if (!s.web) return first(box, s);
  const d = await json("list"), key = JSON.stringify(d);
  if (key === shown && box.children.length) return;
  shown = key;
  const fresh = () => el("button", { className: "go", textContent: "New design", onclick: create });
  if (!d.files.length) return box.replaceChildren(el("div", { className: "empty" }, el("h1", { textContent: "No designs here yet" }), el("p", { textContent: `Designs are saved as .figcraft files in ${d.root}. Start one here, or ask an agent to draw it.` }), fresh()));
  box.replaceChildren(el("div", { className: "top" }, el("h1", { textContent: d.name }), el("p", { textContent: `${d.files.length} design${d.files.length === 1 ? "" : "s"}` }), fresh()),
    Object.assign(el("div", { id: "files" }), {}));
  for (const f of d.files) {
    const img = el("img", { alt: "", loading: "lazy", src: `api/thumb?${new URLSearchParams({ root, file: f.file, at: f.at })}` });
    img.onerror = () => img.remove();
    $("files").append(el("button", { className: "card", title: f.file, onclick: () => open(f.file) }, el("div", {}, img), el("b", { textContent: base(f.file).replace(/\.figcraft$/i, "") }),
      el("span", { textContent: `${dirOf(f.file) ? dirOf(f.file) + " · " : ""}${new Date(f.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}` })));
  }
}

function first(box, s) {
  const bar = el("i"), text = el("p"), go = el("button", { className: "go", textContent: `Download FigCraft ${s.version}` });
  const line = el("div", { className: "bar", hidden: true }, bar);
  box.replaceChildren(el("div", { className: "empty" }, el("h1", { textContent: "Set up FigCraft" }), text, line, go));
  const show = (s) => {
    text.textContent = s.error ? `It didn't work: ${s.error}` : s.busy ? (s.part === "web" ? "Downloading the editor…" : "Downloading the agent tools…") : "Downloads the editor (15 MB) and the tools for agents (123 MB) from FigCraft's releases on GitHub.";
    line.hidden = !s.busy; go.hidden = Boolean(s.busy); bar.style.width = `${Math.round((s.done ?? 0) * 100)}%`;
  };
  show(s);
  const follow = async () => { const s = await (await fetch("api/setup")).json(); if (s.web && !s.busy && !s.error) return home(); show(s); if (s.busy) setTimeout(follow, 400); };
  go.onclick = async () => { await fetch("api/setup", { method: "POST" }); follow(); };
  if (s.busy) follow();
}

async function create() {
  const { file } = await json("new", {}, { method: "POST" }); // the editor only saves by itself into a file that exists
  open(file);
}
function open(file) { at.file = file; load(); }

// ---- The editor
const post = (type, detail = {}, move) => at.frame?.contentWindow?.postMessage({ type: `figcraft:${type}`, ...detail }, location.origin, move);
const app = () => at.frame?.contentWindow?.figcraft;

function start() {
  $("home").hidden = true;
  at.ready = false;
  at.frame?.remove();
  at.frame = el("iframe", { title: "FigCraft", src: "app/index.html?host=parent&save=managed&control", allow: "fullscreen; clipboard-read; clipboard-write" });
  document.body.prepend(at.frame);
}

async function load(why) {
  try {
    const r = await api("file", { file: at.file });
    if (!r.ok) throw new Error((await r.json()).error);
    at.hash = r.headers.get("x-hash");
    at.pending = { name: base(at.file), bytes: await r.arrayBuffer() };
    at.dirty = false;
    history.replaceState(null, "", `?${new URLSearchParams({ tab, root, file: at.file })}`);
    title(); watch();
    if (why) note(why);
    start(); // a fresh editor: opening the file again in the old one would leave two copies in it
  } catch (e) { note(e.message); at.file = null; leave(true); }
}

addEventListener("message", async (e) => {
  if (e.origin !== location.origin || e.source !== at.frame?.contentWindow) return;
  const m = e.data ?? {};
  if (m.type === "figcraft:ready") {
    at.ready = true;
    if (at.pending) { post("open", at.pending, [at.pending.bytes]); at.pending = null; }
    at.frame.focus();
  } else if (m.type === "figcraft:dirty") { at.dirty = Boolean(m.dirty); at.quiet = Date.now(); title(); }
  else if (m.type === "figcraft:failed" && !m.id) note(`FigCraft couldn't start: ${m.error}`);
  else if (m.type === "figcraft:save") store(m).catch((x) => note(`Not saved: ${x.message}`));
});

async function store(m) {
  if (!m.id) { const d = await json("export", { dir: dirOf(at.file), name: m.name }, { method: "POST", body: m.bytes }); return note(`Saved ${d.file}`); }
  let file = at.file;
  if (m.saveAs || !file) file = (await json("free", { dir: dirOf(at.file), name: m.name })).file;
  const same = file === at.file;
  try { stored(m, await write(file, m.bytes, same ? { base: at.hash } : {}), same); }
  catch (e) { if (e.status !== 409) throw e; clash(m); }
}
const write = (file, bytes, more) => json("save", { file, ...more }, { method: "POST", body: bytes });
function stored(m, d, same) {
  Object.assign(at, { file: d.file, hash: d.hash });
  post("saved", { id: m.id });
  title();
  if (!same) { history.replaceState(null, "", `?${new URLSearchParams({ tab, root, file: at.file })}`); watch(); }
}

async function save() {
  if (!at.ready || at.saving) return;
  at.saving = true;
  try { await app()?.execute("file.save"); } catch (e) { note(`Not saved: ${e.message ?? e}`); } finally { at.saving = false; }
}
// Agents read the file, not the screen: changes are saved a moment after they stop.
setInterval(() => { if (at.dirty && at.ready && !$("clash").open && !document.hidden && Date.now() - at.quiet > 2500) { at.quiet = Date.now(); save(); } if (!at.file && !at.frame && !document.hidden) home().catch(() => {}); }, 1500);

// Someone else wrote the file while this page had changes: nothing is written until one is picked.
function clash(m) {
  const d = $("clash");
  d.held = m;
  if (d.open) return;
  d.onclick = async (e) => {
    const what = e.target.dataset?.do;
    if (!what) return;
    d.close();
    if (what === "theirs") return load("Loaded the agent's version");
    try {
      if (what === "mine") { stored(d.held, await write(at.file, d.held.bytes, { force: 1 }), true); return note("Kept your version"); }
      const { file } = await json("free", { dir: dirOf(at.file), name: base(at.file) });
      await write(file, d.held.bytes);
      at.file = file;
      load(`Saved as ${base(file)}`);
    } catch (x) { note(`Not saved: ${x.message}`); }
  };
  d.oncancel = (e) => e.preventDefault();
  d.showModal();
}

async function leave(force) {
  if (at.dirty && !force) { await save(); await new Promise((r) => setTimeout(r, 600)); if (at.dirty) return note("Some changes aren't saved yet"); }
  at.frame?.remove();
  Object.assign(at, { file: null, hash: null, frame: null, dirty: false, ready: false });
  shown = "";
  history.replaceState(null, "", `?${new URLSearchParams({ tab, root })}`);
  watch(); home();
}
addEventListener("beforeunload", (e) => { if (at.dirty) e.preventDefault(); });

if (q.get("file")) open(q.get("file")); else { watch(); home(); }

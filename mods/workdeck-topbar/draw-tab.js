// Drawings (mods/workdeck-draw): a page of the Browser tab, and what the top bar shows for it. There is no other bar: the
// page has none, so its name, whether it is saved and its buttons are here.
//   workdeck-topbar.drawings   the project's drawings, to choose or start one
//   workdeck-topbar.drawing    what one of those windows asks for, in shared "workdeck-topbar.drawing": {do: "open" | "new" | "diagram" | "press" | "tell", …, at}
import { exec, run, appHome, readTextFile, panes, spaces, home, shared, setShared, settings, notify, agents, focused, openOverlay } from "herdr";
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { OPENS, openOutside } from "./design-tab.js";

const own = (n) => `mods/workdeck-draw/icons/${n}.svg`, FROM = "draw.from", ASK = "workdeck-topbar.drawing";
const say = (title, body, level = "error") => notify({ title, body, level });
const look = () => (settings()?.dark === false ? "light" : "dark");

/** Whether a page is a drawing, and which. The page's title is its name, with a dot while unsaved. */
export function drawingOf(page) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/draw\?/.test(page?.url ?? "")) return null;
  const q = Object.fromEntries((page.url.split("?")[1] ?? "").split("&").map((x) => x.split("=").map((v) => decodeURIComponent(v.replace(/\+/g, " "))))), file = q.file || null;
  return { root: q.root ?? "", file, name: file ? file.split("/").pop().replace(/\.excalidraw$/i, "") : "Drawings", unsaved: (page.title ?? "").startsWith("●"), theme: q.theme ?? null };
}
async function call(o, timeout = 15_000) {
  const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-draw/open.mjs`, JSON.stringify(o)], { timeout });
  let d; try { d = JSON.parse(r.stdout); } catch { throw new Error(r.stderr?.trim() || "The drawing server didn't answer"); }
  if (d.error) throw new Error(d.error);
  return d;
}
const titles = () => Object.entries(shared("cockpit.web.titles") ?? {}).filter(([pane]) => panes().some((p) => p.pane === pane));

/** The folder in front: of the drawing, else of the terminal. */
export function folderInFront() {
  const pane = panes().find((p) => p.focused), shown = drawingOf(shared("cockpit.web.titles")?.[pane?.pane]);
  if (shown) return shown.root;
  const space = spaces().find((s) => s.active), tabs = new Set((space?.tabs ?? []).map((x) => x.id)), first = panes().find((p) => p.terminal && tabs.has(p.tab));
  return (pane?.terminal ? pane : first)?.cwd ?? pane?.cwd ?? space?.folder ?? home();
}
/** Opens a drawing: the tab that has it, else a new tab, or the computer's own browser when that is chosen. */
export async function openDrawing(o) {
  const outside = shared(OPENS)?.drawing === "own", folder = o.folder ?? folderInFront();
  const full = o.do === "open" && o.file ? (o.file.startsWith("/") ? o.file : `${folder}/${o.file}`) : null;
  const there = full && !outside && titles().find(([, p]) => { const d = drawingOf(p); return d?.file && `${d.root}/${d.file}` === full; });
  if (there) return run("pane.focus", { pane: there[0] });
  const space = spaces().find((s) => s.active), tabs = new Set((space?.tabs ?? []).map((x) => x.id));
  const { url, file } = await call({ ...o, folder, theme: look() });
  // Without the Browser tab (Cockpit's, one page a tab), the computer's own browser shows it.
  if (outside || !(await readTextFile(`${appHome()}/mods/cockpit-browser/pages.js`).catch(() => null))) return openOutside(outsideOf(url));
  run("tab.new", { space: space?.id, mod: "cockpit-browser", name: (file ?? "Drawings").split("/").pop().replace(/\.excalidraw$/i, ""), props: { terminal: panes().find((p) => p.terminal && tabs.has(p.tab))?.terminal ?? null, url } });
}
/** The same drawing as a page of its own in another browser, where it has a menu instead of this bar. */
const outsideOf = (url) => url.replace(/([?&]tab=)[^&]*/, `$1${Date.now().toString(16)}`).replace(/&bar=1/, "").replace(/&theme=[a-z]+/, "");
const openList = () => openOverlay({ mod: "workdeck-draw", kind: "dialog", width: 380, height: 430, props: { folder: folderInFront() } });

/** Leaves a wish for this bar's own loop, which outlives the window or click it comes from. */
const wish = (o) => { setShared(ASK, { ...o, at: Date.now() }); run("workdeck-topbar.drawing"); };
async function answer(cx, o) {
  try {
    if (o.do === "tell") return await tell(cx, agents().find((a) => a.address === o.agent) ?? null, o);
    if (o.do === "press") return await call({ do: "press", page: o.page, what: o.what });
    if (o.do !== "diagram") return await openDrawing(o);
    const d = shared(FROM);
    if (!d?.tables?.length) return say("No diagram yet", "Open a diagram in DB Explorer first.", "info");
    await openDrawing(fromDiagram(d, o.folder));
  } catch (e) { say(o.do === "tell" ? "Couldn't tell the agent" : o.do === "press" ? "The drawing didn't answer" : "Couldn't open the drawing", String(e?.message ?? e)); }
}
const fromDiagram = (d, folder) => ({ do: "from", ...(folder ? { folder } : {}), diagram: { title: d.title, tables: d.tables, links: d.links ?? [] } });
/** The top bar's commands of drawings; true when it was one. */
export function drawCommand(asked, cx) {
  if (asked === "drawings") { openList(); return true; }
  if (asked !== "drawing") return false;
  const o = shared(ASK);
  if (o && Date.now() - o.at < 3000) { setShared(ASK, null); const { at: _at, ...what } = o; cx.spawn((cx) => answer(cx, what)); }
  return true;
}
/** DB Explorer leaves its diagram in shared "draw.from": a new one is drawn at once. This bar is always there to see it. */
export function watchDiagram(cx) {
  cx.timer.every(600, (cx) => {
    const d = shared(FROM);
    if (!d || d.seen) return;
    setShared(FROM, { ...d, seen: true });
    if (!d.tables?.length) return say("There is nothing to draw yet", "Open a diagram with at least one table in DB Explorer first.", "info");
    cx.spawn(async () => { await openDrawing(fromDiagram(d)).catch((e) => say("Couldn't draw the diagram", String(e?.message ?? e))); });
  });
}

// ---- An agent, told about a drawing
const HOMES = { claude: ".claude", opencode: ".config/opencode", kilo: ".config/kilo" };
/** What to say. An agent that wasn't given the tools (connect.mjs) is told where they are. */
async function promptFor(agent, { file, words }) {
  const key = Object.keys(HOMES).find((k) => `${agent?.program?.key ?? ""} ${agent?.app ?? ""}`.toLowerCase().includes(k)), has = key && (await readTextFile(`${home()}/${HOMES[key]}/skills/drawings/SKILL.md`).catch(() => null));
  const tools = has ? "the drawings tools" : `the drawing tool (node ${appHome().replace(home(), "~")}/mods/workdeck-draw/draw.mjs shows how)`;
  return words ?? (file ? `Use ${tools} on the drawing ${file}. ` : `Use ${tools} to make a new drawing in the drawings folder. It should show: `);
}
const copy = (text) => exec("/bin/sh", ["-c", 'if command -v pbcopy >/dev/null; then printf "%s" "$1" | pbcopy; elif command -v wl-copy >/dev/null; then printf "%s" "$1" | wl-copy; else printf "%s" "$1" | xclip -selection clipboard; fi', "sh", text]).then((r) => { if (r.code) throw new Error("The clipboard didn't take it"); });
/** Puts the words in an agent's input, not sent: they are copied, its window comes in front, and they are pasted there. */
export const tell = async (cx, agent, about) => paste(cx, agent, await promptFor(agent, about));
export async function paste(cx, agent, text) {
  await copy(text);
  if (!agent) return say("Copied for your agent", "Paste it in the agent's window and add what you want.", "success");
  run("pane.focus", { pane: agent.pane });
  for (let i = 0; i < 25 && focused()?.terminal !== agent.address; i++) await cx.sleep(40);
  // Only into that agent, and not while it asks something: then a paste could be taken for the answer.
  if (focused()?.terminal !== agent.address || agents().find((a) => a.address === agent.address)?.status === "blocked") return say("Copied for your agent", "Paste it in the agent's window when it is ready.", "success");
  await cx.sleep(120);
  run("terminal.paste");
}
/** Agents of this computer: the drawing's file is here. */
const agentsNear = () => agents().filter((a) => !a.address.includes("/"));

// ---- The bar itself, like a FigCraft tab's
export function drawBar(bar, t, page, d) {
  // After a restart of the computer the page is back before its server is.
  if (bar.drawPage !== page.id || bar.pageRested(page.id)) {
    bar.drawPage = page.id; bar.drawLook = d.theme;
    call({ do: "up" }).then((r) => { if (r.started) bar.browse(page, { op: "tab.reload", tab: page.id }); }).catch(() => {});
  }
  const press = (what) => call({ do: "press", page: page.url, what }).catch((e) => say("The drawing didn't answer", `${e?.message ?? e}. Reload the tab.`));
  if (d.file && bar.drawLook !== look()) { bar.drawLook = look(); call({ do: "press", page: page.url, what: look() }).catch(() => { bar.drawLook = null; }); }
  const menu = (kind, height) => () => openOverlay({ mod: "workdeck-draw", kind: "popup", width: 236, height, ...bar.menuAt(236, height), props: { menu: kind, file: d.file, page: page.url } });
  const near = agentsNear();
  const icon = (n) => svg(own(n)).size(14);
  return h_flex().id("draw-bar").flex_1().min_w(0).h_full().gap(8).items_center()
    .child(icon("pencil").flex_none().text_color(t.foreground))
    .child(h_flex().id("draw-where").min_w(40).gap(6).items_center().overflow_hidden().tooltip(d.file ? `${d.root}/${d.file}` : d.root)
      .when(bar.room() > 460, (el) => el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(`${d.root.split("/").pop()}  ›`)))
      .child(div().min_w(0).truncate().text_size(12.8).font_medium().text_color(t.foreground).child(d.name)))
    .when(Boolean(d.file) && bar.room() > 300, (el) => el.child(div().flex_none().text_size(11.5).text_color(d.unsaved ? t.working : t.dim).child(d.unsaved ? "Saving…" : "Saved")))
    .child(div().flex_1())
    .child(h_flex().flex_none().gap(2).items_center()
      .child(bar.button(t, "draw-all", icon("grid"), "Drawings of this project", openList))
      .when(Boolean(d.file), (el) => el
        .child(bar.button(t, "draw-send", icon("send"), near.length ? "Send to an agent: puts it in its input, you press Enter" : "Copy a prompt about this drawing for an agent", near.length ? menu("agents", 12 + Math.min(8, near.length + 1) * 31) : () => wish({ do: "tell", file: d.file, agent: null })))
        .child(bar.button(t, "draw-export", icon("export"), "Export as a picture", menu("export", 12 + 4 * 31))))
      .child(bar.button(t, "draw-outside", svg("mods/workdeck-topbar/icons-external.svg").size(14), "Open in your own browser", () => { openOutside(outsideOf(page.url)).catch((e) => say("Couldn't open your browser", String(e?.message ?? e))); }))
      .when(Boolean(d.file), (el) => el.child(bar.button(t, "draw-reload", "mods/cockpit-browser/icons/refresh-cw.svg", "Load again from the file", () => press("reload")))));
}

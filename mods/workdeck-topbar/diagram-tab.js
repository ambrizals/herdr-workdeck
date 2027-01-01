// Diagrams (mods/workdeck-diagram, draw.io): a page of the Browser tab, and what the top bar shows for it. There is no other
// bar: the page has none, so its name, whether it is saved and its buttons are here.
//   workdeck-topbar.diagrams   the project's diagrams, to choose or start one
//   workdeck-topbar.diagram    what one of those windows asks for, in shared "workdeck-topbar.diagram": {do: "open" | "new" | "press" | "tell" | …, at}
import { exec, run, appHome, readTextFile, panes, spaces, shared, setShared, settings, notify, agents, openOverlay } from "herdr";
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { OPENS, openOutside } from "./design-tab.js";
import { folderInFront, paste } from "./draw-tab.js";

const own = (n) => `mods/workdeck-diagram/icons/${n}.svg`, ASK = "workdeck-topbar.diagram", ORANGE = "#d97706";
const say = (title, body, level = "error") => notify({ title, body, level });
const look = () => (settings()?.dark === false ? "light" : "dark");
const plain = (f) => f.split("/").pop().replace(/\.drawio$/i, "");
/** What the sign before the page's title says; the page writes it (mods/workdeck-diagram/page.js). */
const SIGNS = { "●": "saving", "▲": "clash", "✕": "failed" };

/** Whether a page is a diagram, and which. */
export function diagramOf(page) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/diagram\?/.test(page?.url ?? "")) return null;
  const q = Object.fromEntries((page.url.split("?")[1] ?? "").split("&").map((x) => x.split("=").map((v) => decodeURIComponent(v.replace(/\+/g, " "))))), file = q.file || null;
  return { root: q.root ?? "", file, name: file ? plain(file) : "Diagrams", state: SIGNS[(page.title ?? "")[0]] ?? "saved", theme: q.theme ?? null };
}
async function call(o, timeout = 15_000) {
  const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-diagram/open.mjs`, JSON.stringify(o)], { timeout });
  let d; try { d = JSON.parse(r.stdout); } catch { throw new Error(r.stderr?.trim() || "The diagram server didn't answer"); }
  if (d.error) throw new Error(d.error);
  return d;
}
const titles = () => Object.entries(shared("cockpit.web.titles") ?? {}).filter(([pane]) => panes().some((p) => p.pane === pane));
/** The folder in front: of the diagram, else as for drawings. */
const folder = () => diagramOf(shared("cockpit.web.titles")?.[panes().find((p) => p.focused)?.pane])?.root || folderInFront();

/** Opens a diagram: the tab that has it, else a new tab, or the computer's own browser when that is chosen. */
export async function openDiagram(o) {
  const outside = shared(OPENS)?.diagram === "own", from = o.folder ?? folder();
  const full = o.do === "open" && o.file ? (o.file.startsWith("/") ? o.file : `${from}/${o.file}`) : null;
  const there = full && !outside && titles().find(([, p]) => { const d = diagramOf(p); return d?.file && `${d.root}/${d.file}` === full; });
  if (there) return run("pane.focus", { pane: there[0] });
  const space = spaces().find((s) => s.active), tabs = new Set((space?.tabs ?? []).map((x) => x.id));
  const { url, file } = await call({ ...o, folder: from, theme: look() });
  // Without the Browser tab (Cockpit's, one page a tab), the computer's own browser shows it.
  if (outside || !(await readTextFile(`${appHome()}/mods/cockpit-browser/pages.js`).catch(() => null))) return openOutside(outsideOf(url));
  run("tab.new", { space: space?.id, mod: "cockpit-browser", name: file ? plain(file) : "Diagrams", props: { terminal: panes().find((p) => p.terminal && tabs.has(p.tab))?.terminal ?? null, url } });
}
/** The same diagram as a page of its own in another browser, where a strip in the page says what this bar would. */
const outsideOf = (url) => url.replace(/([?&]tab=)[^&]*/, `$1${Date.now().toString(16)}`).replace(/&bar=1/, "").replace(/&theme=[a-z]+/, "");
const openList = () => openOverlay({ mod: "workdeck-diagram", kind: "dialog", width: 380, height: 430, props: { folder: folder() } });
const inFolder = (file) => exec("/bin/sh", ["-c", 'if command -v open >/dev/null; then open -R "$1"; else xdg-open "$(dirname "$1")"; fi', "sh", file], { timeout: 8000 }).then((r) => { if (r.code) throw new Error(r.stderr?.trim() || "The folder didn't open"); });

/** Leaves a wish for this bar's own loop, which outlives the window or click it comes from. */
const wish = (o) => { setShared(ASK, { ...o, at: Date.now() }); run("workdeck-topbar.diagram"); };
const FAILED = { tell: "Couldn't tell the agent", press: "The diagram didn't answer", folder: "Couldn't show the file", outside: "Couldn't open your browser" };
async function answer(cx, o) {
  try {
    if (o.do === "tell") return await paste(cx, agents().find((a) => a.address === o.agent) ?? null, words(o.file));
    if (o.do === "press") return await call({ do: "press", page: o.page, what: o.what });
    if (o.do === "folder") return await inFolder(o.file);
    if (o.do === "outside") return await openOutside(outsideOf(o.page));
    await openDiagram(o);
  } catch (e) { say(FAILED[o.do] ?? "Couldn't open the diagram", String(e?.message ?? e)); }
}
/** The top bar's commands of diagrams; true when it was one. */
export function diagramCommand(asked, cx) {
  if (asked === "diagrams") { openList(); return true; }
  if (asked !== "diagram") return false;
  const o = shared(ASK);
  if (o && Date.now() - o.at < 3000) { setShared(ASK, null); const { at: _at, ...what } = o; cx.spawn((cx) => answer(cx, what)); }
  return true;
}
/** An agent reads the file as it is: draw.io's XML. */
const words = (file) => `Read the draw.io diagram ${file} (mxGraph XML: mxCell elements are the shapes and lines). If you change it, keep the ids and places of what is there; I have it open and see your changes. `;
/** Agents of this computer: the diagram's file is here. */
const agentsNear = () => agents().filter((a) => !a.address.includes("/"));

// ---- The bar itself, like a drawing's
export function diagramBar(bar, t, page, d) {
  // After a restart of the computer the page is back before its server is.
  if (bar.diagramPage !== page.id || bar.pageRested(page.id)) {
    bar.diagramPage = page.id; bar.diagramLook = d.theme;
    call({ do: "up" }).then((r) => { if (r.started) bar.browse(page, { op: "tab.reload", tab: page.id }); }).catch(() => {});
  }
  const press = (what) => () => { call({ do: "press", page: page.url, what }).catch((e) => say("The diagram didn't answer", `${e?.message ?? e}. Reload the tab.`)); };
  if (d.file && bar.diagramLook !== look()) { bar.diagramLook = look(); call({ do: "press", page: page.url, what: look() }).catch(() => { bar.diagramLook = null; }); }
  const menu = (kind, width, height) => () => openOverlay({ mod: "workdeck-diagram", kind: "popup", width, height, ...bar.menuAt(width, height), props: { menu: kind, file: d.file, root: d.root, page: page.url } });
  const near = agentsNear(), icon = (n) => svg(own(n)).size(14), state = d.state;
  const STATES = { saved: ["Saved", t.dim], saving: ["Saving…", t.working], clash: ["Changed outside", t.working], failed: ["Not saved", t.blocked] };
  const choice = (id, text, what, tip, main) => div().id(id).h(24).px(10).flex().flex_none().items_center().rounded(6).text_size(12).font_medium().cursor_pointer()
    .bg(main ? t.accent : t.selected).text_color(main ? t.accent_foreground : t.foreground).hover((s) => s.opacity(0.9)).tooltip(tip).on_click(press(what)).child(text);
  return h_flex().id("diagram-bar").flex_1().min_w(0).h_full().gap(8).items_center()
    .child(icon("diagram").flex_none().text_color(ORANGE))
    .child(h_flex().id("diagram-where").min_w(40).gap(6).items_center().overflow_hidden().tooltip(d.file ? `${d.root}/${d.file}` : d.root)
      .when(bar.room() > (state === "clash" ? 760 : 520), (el) => el.child(div().min_w(0).truncate().text_size(12).text_color(t.dim).child(`${d.root.split("/").pop()}  ›`)))
      .child(div().min_w(0).truncate().text_size(12.8).font_medium().text_color(t.foreground).child(d.name)))
    .when(Boolean(d.file) && (bar.room() > 340 || state === "clash" || state === "failed"), (el) => el.child(div().flex_none().text_size(11.5).text_color(STATES[state][1]).child(STATES[state][0])))
    .child(div().flex_1())
    .when(state === "clash", (el) => el.child(h_flex().flex_none().gap(6).items_center()
      .child(choice("diagram-mine", "Keep mine", "mine", "Saves yours. The other one goes to Versions"))
      .child(choice("diagram-theirs", "Load the new one", "theirs", "Shows what an agent or Git wrote. Yours goes to Versions", true))))
    .when(state === "failed", (el) => el.child(h_flex().flex_none().gap(6).items_center()
      .child(choice("diagram-copy", "Save a copy", "elsewhere", "Saves a copy in the Diagrams folder of your home folder"))
      .child(choice("diagram-again", "Try again", "save", "Saves it where it belongs", true))))
    .when(state !== "clash" && state !== "failed", (el) => el.child(h_flex().flex_none().gap(2).items_center()
      .child(bar.button(t, "diagram-all", icon("grid"), "Diagrams of this project", openList))
      .when(Boolean(d.file), (el) => el
        .child(bar.button(t, "diagram-versions", icon("history"), "Earlier versions", menu("versions", 270, 300)))
        .child(bar.button(t, "diagram-send", icon("send"), near.length ? "Send to an agent: puts it in its input, you press Enter" : "Copy a prompt about this diagram for an agent", near.length ? menu("agents", 236, 12 + Math.min(8, near.length + 1) * 31) : () => wish({ do: "tell", file: d.file, agent: null })))
        .child(bar.button(t, "diagram-export", icon("export"), "Export as a picture", menu("export", 236, 12 + 4 * 31)))
        .child(bar.button(t, "diagram-more", icon("more"), "More", menu("more", 236, 12 + 3 * 31))))));
}

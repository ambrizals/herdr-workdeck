// FigCraft in a tab of its own: a page of the Browser tab (mods/cockpit-browser), from the server in this folder.
import { exec, run, appHome, readTextFile, panes, spaces, home, shared } from "herdr";

const OPEN = () => `${appHome()}/mods/workdeck-figcraft/open.mjs`;
/** Whether a page is one of ours, and what it shows. The page's title is the design's name, with a dot while unsaved. */
export function designOf(page) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/edit\?/.test(page?.url ?? "")) return null;
  const q = Object.fromEntries((page.url.split("?")[1] ?? "").split("&").map((x) => x.split("=").map((v) => decodeURIComponent(v.replace(/\+/g, " ")))));
  const file = q.file || null;
  return { root: q.root ?? "", file, name: file ? file.split("/").pop().replace(/\.figcraft$/i, "") : "Designs", unsaved: (page.title ?? "").startsWith("●") };
}
/** Where pages open, by the switch in the + menu: {figcraft, browser: "own"} is the computer's own browser, else a tab. */
export const OPENS = "web.opens";
/** Opens an address in the computer's own browser: Safari, Edge, or whichever the person has set. */
export async function openOutside(url) {
  if (!/^https?:\/\//.test(url)) throw new Error("Not a web address");
  const r = await exec("/bin/sh", ["-c", 'if command -v open >/dev/null; then open "$1"; else xdg-open "$1"; fi', "sh", url], { timeout: 12_000 });
  if (r.code) throw new Error(r.stderr?.trim() || "Your browser didn't open");
}
/** When a FigCraft tab was opened last: its page comes some seconds later. */
export const opened = { at: 0 };
/** Opens the designs of the folder in front, or one design, in a new tab. */
export async function openDesigns(file = null) {
  const outside = shared(OPENS)?.figcraft === "own";
  const there = file && !outside && Object.entries(shared("cockpit.web.titles") ?? {}).find(([, p]) => { const d = designOf(p); return d?.file && `${d.root}/${d.file}` === file; });
  if (there && panes().some((p) => p.pane === there[0])) return run("pane.focus", { pane: there[0] });
  const space = spaces().find((s) => s.active), pane = panes().find((p) => p.focused);
  const tabs = new Set((space?.tabs ?? []).map((x) => x.id)), first = panes().find((p) => p.terminal && tabs.has(p.tab));
  const from = pane?.terminal ? pane : first;
  const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, OPEN(), "url", from?.cwd ?? pane?.cwd ?? home(), ...(file ? [file] : [])], { timeout: 12_000 });
  const url = r.stdout.trim();
  if (!url.startsWith("http://127.0.0.1:")) throw new Error(r.stderr || "FigCraft's server didn't answer");
  // Without the Browser tab (Cockpit's, one page a tab), the computer's own browser shows it.
  if (outside || !(await readTextFile(`${appHome()}/mods/cockpit-browser/pages.js`).catch(() => null))) return openOutside(url);
  opened.at = Date.now();
  run("tab.new", { space: space?.id, mod: "cockpit-browser", name: "FigCraft", props: { terminal: from?.terminal ?? null, url } });
}
export const press = (page, what) => exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, OPEN(), "do", page.url, what], { timeout: 8000 });
/** Starts the server when it isn't running (after a restart of the computer); true when it had to. */
export const wake = () => exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, OPEN(), "up"], { timeout: 12_000 }).then((r) => r.stdout.trim() === "started");
/** What to tell an agent about this design, for the clipboard. */
export const promptFor = (d) => (d.file ? `Use the FigCraft tools on the design ${d.file}. ` : "Use the FigCraft tools to make a new design in this project. ");

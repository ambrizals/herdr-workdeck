// The top bar of a Tests tab: its name, the environment with its two addresses, and the Run buttons; while a run goes,
// how far it is and Stop. mods/workdeck-tests says what to show (shared "workdeck-tests.top", by space) and does what is pressed.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { home, notify, panes, run, spaces } from "herdr";
import * as herdrAll from "herdr";
import { cancelModDrag, recentlyDragged } from "./drag.js";

const OWN = "mods/workdeck-tests/icons/";
const VIEWS = [["overview", "Overview"], ["cases", "Cases"], ["runs", "Runs"], ["signins", "Sign-ins"], ["startup", "Startup"], ["secrets", "Secrets"]];

/** Opens the Tests tab of the shown space, or shows the one it has. */
export function openTests() {
  const space = spaces().find((s) => s.active);
  if (!space) return;
  if (space.machine) return notify({ title: "Tests run on this computer only", body: "Open a space with a folder on this computer.", level: "info" });
  const tabs = new Set(space.tabs.map((t) => t.id));
  const open = panes().find((p) => p.mod === "workdeck-tests" && tabs.has(p.tab));
  if (open) { run("tab.select", { id: open.tab }); run("pane.focus", { pane: open.pane }); } else run("tab.new", { space: space.id, mod: "workdeck-tests", name: "Tests", props: { space: space.id, folder: space.folder || home() } });
}

/** bar: the top bar's view, for its room. d: what the Tests tab of this space says. */
export function testsBar(bar, t, d) {
  const ink = t.foreground.slice(0, 7);
  const room = bar.room();
  // The press says where the button is: the tab draws the menu of Environment and of the views under it.
  let box = null;
  const where = () => (box && Number.isFinite(box.x) && Number.isFinite(box.width) ? `:${Math.round(box.x)}:${Math.round(box.width)}` : "");
  const press = (el, what) => el.cursor_pointer().on_mouse_down("left", (e, cx) => { box = e.bounds ?? null; bar.testsBox = box; cx.stop_propagation(); cancelModDrag(herdrAll, cx); })
    .on_click((_e, cx) => { cx.stop_propagation(); box = bar.testsBox ?? box; if (!recentlyDragged()) run(`workdeck-tests.top:${d.key}:${what}${what === "env" || what === "views" ? where() : ""}`); });
  const button = (id, label, what, tip, primary, off) => {
    const e = h_flex().id(id).h(27).px(11).flex_none().items_center().rounded(7).text_size(11.5).font_medium().tooltip(tip)
      .bg(off ? ink + "0a" : primary ? t.accent : ink + "14").text_color(off ? t.dim : primary ? t.accent_foreground : t.foreground).child(label);
    return off ? e : press(e, what).hover((s) => s.opacity(0.85));
  };
  const narrow = room < 760;
  const badge = (n) => div().flex_none().min_w(16).h(16).px(4).flex().items_center().justify_center().rounded(8).bg(t.ansi3).text_size(10).font_semibold().text_color(t.background).child(String(n));
  const env = d.env;
  const address = (kind, color, value) => h_flex().flex_none().gap(4).items_center().child(div().text_size(10).font_semibold().text_color(color).child(kind)).child(div().text_color(t.muted).child(value));
  const runs = d.run;
  const off = !env?.ok;
  return h_flex().id("tests-bar").flex_1().min_w(0).h_full().gap(8).items_center()
    .child(svg(`${OWN}tests.svg`).size(14).flex_none().text_color(t.foreground))
    .child(div().min_w(30).truncate().text_size(12.8).font_medium().text_color(t.foreground).child("Tests"))
    .child(narrow
      // No room for six names: the one shown, and a menu with the others.
      ? press(h_flex().id("tests-views").flex_none().h(27).px(9).gap(6).items_center().rounded(14).border_1().border_color(t.border).bg(ink + "0a").text_size(11.5).text_color(t.foreground)
        .child(VIEWS.find(([key]) => key === d.view)?.[1] ?? "Overview"), "views").when(d.unset > 0, (x) => x.child(badge(d.unset))).child(svg(`${OWN}down.svg`).size(11).flex_none().text_color(t.dim))
      : h_flex().flex_none().h(27).p(2).gap(1).items_center().rounded(8).bg(ink + "0a")
        .children(VIEWS.map(([key, label]) => press(h_flex().id(`tests-view-${key}`).h_full().px(room > 820 ? 10 : 6).gap(6).items_center().rounded(6).text_size(11.5)
          .text_color(d.view === key ? t.foreground : t.muted).when(d.view === key, (x) => x.bg(ink + "1e")).child(label)
          .when(key === "secrets" && d.unset > 0, (x) => x.child(badge(d.unset))), `view-${key}`).hover((s) => s.text_color(t.foreground)))))
    .child(div().flex_1())
    .when(Boolean(env) && !(runs && room < 620) && !(d.view === "secrets" && room < 560), (el) => el.child(press(h_flex().id("tests-env").flex_none().h(27).px(9).gap(8).items_center().rounded(7).bg(ink + "10").text_size(11.5), "env")
      .hover((s) => s.bg(t.hover)).tooltip(off ? env.why : `${env.name}: UI ${env.ui}, API ${env.api}. Click to choose an environment`)
      .child(div().flex_none().size(7).rounded(4).bg(off ? t.ansi1 : t.ansi2))
      .child(div().flex_none().text_color(t.foreground).child(env.name))
      .when(room > 640, (x) => x.child(address("UI", t.ansi5, env.ui)).child(address("API", t.ansi4, env.api)))
      .child(svg(`${OWN}down.svg`).size(11).flex_none().text_color(t.dim))))
    .when(Boolean(runs), (el) => el
      .child(h_flex().id("tests-progress").flex_none().gap(7).items_center().text_size(11.5).tooltip(runs.current ? `Running ${runs.current}` : "Starting")
        .child(svg(`${OWN}running.svg`).size(13).flex_none().text_color(t.accent).spin(900))
        .child(div().text_color(t.foreground).child(runs.stopping ? "Stopping…" : runs.total ? `${runs.done} of ${runs.total}` : "Starting…"))
        .when(room > 760 && Boolean(runs.current) && !runs.stopping, (x) => x.child(div().max_w(160).truncate().text_color(t.dim).child(runs.current))))
      .child(button("tests-stop", "Stop", "stop", "Stop the run: k6, Playwright and the browser", false, runs.stopping)))
    .when(d.page === "startup" && Boolean(d.startup?.on) && room > 520, (el) => el.child(button("tests-stop-all", "Stop all", "stop-all", "Stop what Tests started on this environment", false, d.startup.stopping)))
    .when(!runs && (d.page === "runs" || d.page === "overview" || d.page === "startup") && Boolean(d.all), (el) => el.child(button("tests-run-all", "Run all", "run-all", d.all.off ?? `Run all ${d.all.count} cases`, true, Boolean(d.all.off))))
    .when(d.page === "run" || d.page === "live", (el) => el.child(button("tests-all-runs", room > 620 ? "‹ All runs" : "‹", "all-runs", "Back to the list of runs", false, false)))
    .when(!runs && d.page === "run" && Boolean(d.again), (el) => el
      .when(d.again.bad > 0 && room > 500, (x) => x.child(button("tests-run-failed", `Run not passed ${d.again.bad}`, "run-failed", d.again.badOff ?? "Run the cases that did not pass", false, Boolean(d.again.badOff))))
      .child(button("tests-run-again", room > 560 ? "Run again" : "Run", "run-again", d.again.off ?? "Run the same again", true, Boolean(d.again.off))))
    .when(d.page === "secrets", (el) => el.child(button("tests-new-secret", narrow ? "+ New" : "+ New secret", "new-secret", "Add a new secret", true, false)))
    .when(d.page === "signins", (el) => el.child(button("tests-new-signin", narrow ? "+ New" : "+ New sign-in", "new-signin", "Add a new sign-in", true, false)))
    .when(!runs && d.page === "cases" && Boolean(d.feature), (el) => el
      .when(room > 460, (x) => x.child(button("tests-run-feature", room > 700 ? `Run ${d.feature}` : "Run all", "run-feature", off ? env?.why ?? "No environment" : d.off?.feature ?? `Run every case of ${d.feature}`, false, off || Boolean(d.off?.feature))))
      .child(button("tests-run-case", room > 560 ? "Run this case" : "Run", "run-case", off ? env?.why ?? "No environment" : d.off?.case ?? (d.caseReady ? "Run this case (⌘↩)" : "Save the new case first"), true, off || !d.caseReady || Boolean(d.off?.case))));
}

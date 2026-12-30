// The top bar of a DB Explorer tab: what is open, how careful to be with it, its views and its buttons.
// mods/workdeck-db-explorer says what to show (shared "workdeck-db-explorer.top") and does what is pressed.
import { div, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { run } from "herdr";
import * as herdrAll from "herdr";
import { cancelModDrag, recentlyDragged } from "./drag.js";

const OWN = "mods/workdeck-db-explorer/";

/** bar: the top bar's view, for its room and its buttons. p: the pane. d: what DB Explorer says. */
export function dbBar(bar, t, p, d) {
  const ink = t.foreground.slice(0, 7);
  const tint = (c, a) => c.slice(0, 7) + a;
  const ask = (what) => () => run(`workdeck-db-explorer.top:${p.pane}:${what}`);
  const still = (el) => el.on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); cancelModDrag(herdrAll, cx); });
  const press = (el, what) => still(el).cursor_pointer().on_click((_e, cx) => { cx.stop_propagation(); if (!recentlyDragged()) ask(what)(); });
  const room = bar.room();
  const refresh = svg(OWN + "refresh.svg").size(14);
  const views = d.tabs ?? [];
  const red = d.env?.key === "production";
  const envColor = red ? t.ansi1 : d.env?.key === "staging" ? t.ansi3 : t.muted;
  const live = red ? t.ansi1 : t.ansi3; // editing: amber, on production red
  const title = d.table ?? (d.path.at(-1) || "DB Explorer");
  // Every width below leaves the title at least a few letters; the pane itself says the rest.
  const text = (id, label, what, tip) => press(div().id(id).h(24).px(8).flex_none().flex().items_center().rounded(6).text_size(11.5).text_color(t.muted).tooltip(tip), what).hover((s) => s.bg(t.hover).text_color(t.foreground)).child(label);
  const state = () => {
    const label = !d.editing ? "Read-only" : room > 900 ? `Editing${red ? " production" : d.left ? "" : " on"}${d.left ? `, ${d.left} min left` : ""}` : d.left ? `${d.left} min` : "Editing";
    const tip = d.editing ? "Changes are allowed. Click to turn editing off" : "Nothing can be changed. Click to turn editing on";
    return press(h_flex().id("db-editing").h(24).px(9).gap(6).flex_none().items_center().rounded(12).text_size(11.5).tooltip(tip).bg(d.editing ? tint(live, "26") : ink + "12").text_color(d.editing ? live : t.muted), "editing").hover((s) => s.bg(d.editing ? tint(live, "3a") : t.hover))
      .child(div().w(6).h(6).rounded(3).bg(d.editing ? live : t.dim)).child(label);
  };
  const inTable = d.kind === "table";
  return h_flex().id("db-bar").flex_1().min_w(0).h_full().gap(8).items_center()
    .child(svg(OWN + "icons-database.svg").size(14).flex_none().text_color(t.foreground))
    .child(h_flex().id("db-where").min_w(40).gap(7).items_center().overflow_hidden().tooltip([...d.path, d.table].filter(Boolean).join("  ›  ") || "DB Explorer")
      .child(div().min_w(0).truncate().text_size(12.8).font_medium().text_color(t.foreground).child(title))
      .when(!d.tab && Boolean(d.running), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(d.running))))
    .when(Boolean(d.env) && room > 520, (el) => el.child(div().id("db-env").flex_none().px(5).py(1).rounded(4).text_size(9.5).font_medium().bg(tint(envColor, "26")).text_color(envColor).child(d.env.short)))
    .when(Boolean(d.tab) && room > 1040, (el) => el.child(div().max_w(150).min_w(0).truncate().text_size(11.5).text_color(t.dim).child(d.table && d.path.length > 1 ? d.path.slice(-2).filter((x) => x !== title).join("  ›  ") : d.conn !== title ? d.conn : "")))
    .when(Boolean(d.tab), (el) => el.child(h_flex().flex_none().h(26).p(3).gap(2).items_center().rounded(13).bg(ink + "14").border(1).border_color(ink + "1f")
      .children(views.map(([id, label]) => press(div().id(`db-view-${id}`).h_full().px(room > 640 ? 9 : 6).flex().items_center().rounded(10).text_size(11.5)
        .text_color(d.tab === id ? t.foreground : t.muted).when(d.tab === id, (x) => x.bg(ink + "24").font_medium()), id)
        .hover((s) => s.text_color(t.foreground)).child(label)))))
    .when(Boolean(d.facts) && room > 1180, (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(d.facts)))
    .child(div().flex_1())
    .when(Boolean(d.tab), (el) => el.child(state())
      .when(room > 900 && (!d.editing || red || d.left), (x) => x.child(text("db-turn", d.editing ? "Stop" : "Turn on editing", "editing", d.editing ? "Make it read-only again" : "Allow changes to this database"))))
    .when(inTable && room > 960, (el) => el
      .when(d.tab === "data", (x) => x.child(text("db-import", "Import", "import", "Rows from a CSV file")))
      .when(d.tab === "structure", (x) => x.child(text("db-create", "Copy CREATE TABLE", "copy-create", "The SQL that makes this table"))))
    .when(Boolean(d.table) && d.tab === "data" && room > 960, (el) => el.child(text("db-export", "Export", "export", "Rows to a CSV, JSON or SQL file")))
    .when(room > 560, (el) => el.child(h_flex().flex_none().gap(2).items_center()
      .child(bar.button(t, "db-sys", div().text_size(10.5).text_color(d.sys ? t.foreground : t.dim).child("sys"), d.sys ? "Hide system databases" : "Show system databases", ask("sys")))
      .child(bar.button(t, "db-add", "mods/workspace-chrome/plus.svg", "Add connection", ask("add")))
      .child(bar.button(t, "db-refresh", d.busy ? refresh.spin(900) : refresh, "Load again", ask("refresh")))));
}

// The popup of subagents under the usage bar (a copy of this mod in an overlay, props { usagePopup, key }). It
// rolls down and up: only the card's height changes, its content keeps its size and is uncovered from the top.
// Under the pointer it never takes the keyboard. Pinned by a click on the sign it does: Esc, up, down, Enter.
import { div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { closeOverlay, panes, props, run, setShared, shared, spaces, theme } from "herdr";
import { KEY, SIGNAL } from "./usage-control.js";
import { DOWN, GAP, H, UP, inside, isNarrow, popupHeight, popupWidth } from "./usage-logic.js";
import { history } from "./view.js";

const say = (type) => setShared(SIGNAL, { key: props().key, type, n: `${Date.now()} ${Math.random()}` });
// A task starts inside the drawing that made it, where nothing may be changed: it waits a moment first.
const later = (cx, act) => cx.spawn(async (cx) => { await cx.sleep(1); act(); });
const close = () => { try { closeOverlay(props().overlay); } catch { /* gone already */ } if (shared(KEY)?.owner === props().key) setShared(KEY, null); };

export function initPopup(view, cx) {
  view.handle = cx.focus_handle();
  view.ready = false; view.sel = -1; view.focused = false;
}

function choose(d, row) {
  setShared("workdeck-topbar.pick", { at: Date.now(), pane: d.pane, parent: d.parent, row: row?.pick ?? null });
  run("workdeck-topbar.pick");
  say("drop");
}

export function renderPopup(view, cx) {
  const t = theme(), d = shared(KEY);
  // Nothing to show for this bar (it was reloaded, or another one has the popup): gone.
  if (!d || d.owner !== props().key) { later(cx, () => { try { closeOverlay(props().overlay); } catch { /* gone already */ } }); return div(); }
  // Another tab or space, or the terminal is gone: the popup goes, whatever its bar does.
  const tab = spaces().find((s) => s.active)?.tabs.find((x) => x.active)?.id;
  if (tab !== d.tab || !panes().some((p) => p.pane === d.pane)) { later(cx, close); return div(); }
  const data = d.data, win = window.viewport_size(), width = popupWidth(win.width), narrow = isNarrow(width);
  const { card, list } = popupHeight(data, win.height - (d.box.y + d.box.height) - GAP - 8);
  // Drawn once at no height first, so there is something to roll from.
  if (d.reduce) view.ready = true;
  else if (!view.ready) cx.spawn(async (cx) => { await cx.sleep(16); view.ready = true; cx.notify(); });
  const height = d.phase === "open" && view.ready ? card : 0;
  if (d.pinned && d.phase === "open" && !view.focused) { view.focused = true; cx.spawn(async (cx) => { await cx.sleep(20); view.handle.focus(); cx.notify(); }); }
  // It had the keyboard and goes: the window under it gets it back.
  if (d.phase === "closing" && view.focused) { view.focused = false; if (view.handle.is_focused()) later(cx, () => run("pane.focus", { pane: d.pane })); }

  const ink = t.foreground.slice(0, 7), violet = t.ansi5, soft = ink + "a6", faint = ink + "73";
  const cell = (w, text, color) => div().w(w).flex_none().flex().justify_end().text_color(color).child(text);
  const columns = narrow ? [[34, "Used"], [52, "Time"]] : [[78, "Context"], [44, "Tokens"], [42, "Cost"], [50, "Time"], [68, "Model"]];
  const count = data.rows.length + 1; // the rows, then the main agent
  const mark = (r) => r.state === "running" ? svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)
    : svg(`mods/workspace-chrome/${{ completed: "circle-check", failed: "x" }[r.state] ?? "minus"}.svg`).size(12).flex_none().text_color(r.state === "completed" ? t.ansi2 : r.state === "failed" ? t.blocked : t.dim);
  const rows = data.rows.map((r, n) => {
    const failed = r.state === "failed", values = narrow ? [r.context, r.time] : [null, r.tokens, r.cost, r.time, r.model];
    return h_flex().id(`usage-row-${n}`).flex_none().h(H.row).px(8).gap(8).items_center().rounded(8).cursor_pointer()
      .when(view.sel === n || data.viewing === r.id, (el) => el.bg(t.hover)).hover((x) => x.bg(t.hover)).tooltip(r.tip)
      .on_click(() => choose(d, r))
      .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); history(r.pick.open); say("drop"); })
      .child(div().w(14).flex_none().child(mark(r)))
      .child(h_flex().flex_1().min_w(0).gap(8).items_center()
        .child(div().min_w(0).truncate().text_color(t.foreground).child(r.title))
        .when(failed, (el) => el.child(div().flex_none().text_size(11.5).font_semibold().text_color(t.blocked).child("Failed"))))
      .children(columns.map(([w], i) => !narrow && i === 0
        ? h_flex().w(w).flex_none().gap(6).items_center()
          .child(div().w(44).h(4).flex_none().rounded(2).bg(ink + "1f").when(r.pct > 0, (el) => el.child(div().w(Math.max(4, (44 * r.pct) / 100)).h(4).rounded(2).bg(violet))))
          .child(cell(32, r.context, soft))
        : cell(w, values[i], narrow ? (i === 0 ? soft : faint) : i === 2 ? (r.cost === "—" ? faint : t.foreground) : i === 1 ? soft : faint).when(!narrow && i === 4, (el) => el.truncate())));
  });
  const main = h_flex().id("usage-main").flex_none().h(H.main).px(8).gap(8).items_center().rounded(8).cursor_pointer()
    .when(view.sel === data.rows.length, (el) => el.bg(t.hover)).hover((x) => x.bg(t.hover)).tooltip(data.main.tip)
    .on_click(() => choose(d, null))
    .child(svg("mods/workspace-chrome/terminal.svg").size(13).flex_none().text_color(t.muted))
    .child(div().flex_none().font_semibold().text_color(t.foreground).child("Main agent"))
    .child(div().flex_none().text_color(soft).child(data.main.size))
    .child(div().flex_1())
    .when(!narrow, (el) => el.children(data.main.legend.map((x) => h_flex().flex_none().gap(4).items_center().text_size(11.5).text_color(soft)
      .child(div().size(6).flex_none().rounded(3).bg(t[x.color])).child(x.text))))
    .when(!data.viewing, (el) => el.child(svg("mods/workspace-chrome/circle-check.svg").size(13).flex_none().text_color(t.accent)));

  const content = v_flex().w(width - 2).h(card - 2).flex_none().p(H.pad).text_size(12.5)
    .child(v_flex().flex_none().h(H.head).px(8)
      .child(h_flex().h(19).gap(8).items_center()
        .child(div().flex_none().font_bold().text_size(13).text_color(t.foreground).child(data.title))
        .child(div().flex_none().text_color(data.running ? t.working : t.ansi2).child(data.status))
        .child(div().flex_1())
        .child(div().flex_none().text_color(soft).child(data.context))
        .child(div().id("usage-cost").flex_none().font_bold().text_color(violet).tooltip(data.main.tip).child(data.cost)))
      .child(h_flex().h(16).gap(8).items_center().text_size(11.5).text_color(faint).overflow_hidden()
        .child(div().flex_none().child(narrow ? "They don't fill the bar above." : "Each has its own context: none of it fills the bar above."))
        .when(Boolean(data.unpriced) && !narrow, (el) => el.child(div().flex_none().child(data.unpriced)))))
    .child(h_flex().flex_none().h(H.columns).px(8).gap(8).items_center().text_size(11).font_semibold().text_color(faint)
      .child(div().w(14).flex_none())
      .child(div().flex_1().child("Task"))
      .children(columns.map(([w, name]) => cell(w, name, faint))))
    .child(v_flex().id("usage-rows").flex_none().h(list).overflow_y_scrollbar().children(rows))
    .when(Boolean(data.more), (el) => el.child(h_flex().id("usage-more").flex_none().h(H.more).pl(32).items_center().rounded(8).cursor_pointer()
      .text_color(t.accent).font_semibold().hover((x) => x.bg(t.hover)).on_click(() => say("all")).child(data.more)))
    .child(div().flex_none().h(H.line).px(4).pt(4).child(div().w_full().h(1).bg(t.border)))
    .child(main);

  return div().id("usage-popup").w(width).pt(GAP).track_focus(view.handle)
    .on_hover((on) => say(on ? "enter" : "leave"))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()) // a window is otherwise dragged by it
    .on_mouse_down_out((e) => { if (d.pinned && !inside(d.box, e.position)) say("dismiss"); })
    // Only reached while it has the keyboard, so none of these keys gets to a terminal.
    .on_key_down((e, cx) => {
      if (!d.pinned) return;
      if (e.key === "escape") { cx.stop_propagation(); say("dismiss"); run("pane.focus", { pane: d.pane }); }
      else if (e.key === "up" || e.key === "down") { cx.stop_propagation(); view.sel = (view.sel + (e.key === "up" ? (view.sel < 0 ? 0 : -1) : 1) + count) % count; cx.notify(); }
      else if (e.key === "enter" && view.sel >= 0) { cx.stop_propagation(); choose(d, data.rows[view.sel] ?? null); }
    })
    .child(div().id("usage-card").w(width).h(height).overflow_hidden().rounded(12).bg(t.popover).border(height > 1 ? 1 : 0).border_color(t.border)
      .when(!d.reduce, (el) => el.transition("height", d.phase === "closing" ? { duration: UP, easing: "ease-in" } : { duration: DOWN, easing: "ease-out" }))
      .child(content));
}

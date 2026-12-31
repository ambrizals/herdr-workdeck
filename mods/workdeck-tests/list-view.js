// The list of cases: search, the cases grouped by feature with their last result and type, and New case.
import { div } from "gpui-kit";
import { v_flex, h_flex, v_virtual_list, Scrollbar } from "gpui-base";
import { icon, mark, typeTag, button, tint } from "./ui.js";
import { listRows, STATUS } from "./model.js";

export function listView(view, t, width) {
  const d = view.draft, cases = view.data.cases;
  const rows = listRows(cases, view.query, view.folded);
  if (d && view.meta.isNew) rows.unshift({ key: "new", fresh: true });
  const index = new Map(rows.map((r) => [r.key, r]));
  const press = (key, cx) => {
    const r = index.get(key);
    if (!r || r.fresh) return;
    if (r.group) view.fold(r.file, cx); else view.pick(r.c.id, cx);
  };
  for (const r of rows) view.hits.set(`row:${r.key}`, (cx) => press(r.key, cx));
  const line = (r) => {
    if (r.group) return h_flex().w_full().h(30).px(10).gap(6).items_center().cursor_pointer()
      .child(icon(r.closed ? "right" : "down", t.dim, 11))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_semibold().child(r.feature))
      .child(div().flex_none().text_size(11).text_color(t.dim).child(String(r.count)));
    const c = r.fresh ? { id: d.id, title: d.title, type: d.type } : r.c;
    const on = r.fresh || (d && !view.meta.isNew && d.id === c.id);
    const status = r.fresh ? "none" : view.statusOf(c);
    const unsaved = on && view.dirty();
    return h_flex().w_full().h(46).px(6).items_center()
      .child(h_flex().w_full().h(42).px(8).gap(9).items_center().rounded(8).cursor_pointer().when(on, (x) => x.bg(tint(t.foreground, "14"))).hover((s) => s.bg(t.hover))
        .tooltip(`${c.id}: ${STATUS[status]}`)
        .child(mark(t, status))
        .child(v_flex().flex_1().min_w(0)
          .child(div().w_full().truncate().text_size(12.5).when(on, (x) => x.font_medium()).child((r.fresh ? d.title : c.title) || "Untitled"))
          .child(div().w_full().truncate().text_size(10.5).text_color(unsaved ? t.ansi3 : t.dim).child(unsaved ? `${c.id} · not saved` : status === "none" ? c.id : `${c.id} · ${STATUS[status]}`)))
        .child(typeTag(t, c.type)));
  };
  return v_flex().w(width).h_full().flex_none().min_h(0).border_r(1).border_color(t.border)
    .child(h_flex().flex_none().p(8).child(view.fields.box(t, "search", view.query, (v) => { view.query = v; }, { placeholder: "Search cases", height: 30 })))
    .child(v_flex().flex_1().min_h(0).relative()
      .child(v_virtual_list("tests-cases", rows.length, rows.map((r) => (r.group ? 30 : 46)), (i) => rows[i]?.key ?? String(i),
        (range) => rows.slice(range.start, range.end).map(line)).size_full().on_item_click(press))
      .child(Scrollbar.vertical("tests-cases").absolute().inset_0())
      .when(rows.length === 0, (x) => x.child(div().absolute().top(8).left(14).text_size(12).text_color(t.dim).child(view.query ? "No case matches." : "No cases yet."))))
    .child(h_flex().h(42).flex_none().px(8).items_center().border_t(1).border_color(t.border)
      .child(button(view, t, "new-case", "+ New case", (cx) => view.askNew(cx), { kind: "link" })));
}

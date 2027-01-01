// The questions of Sign-ins, each over the tab: a case to add to a sign-in, and removing a sign-in.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { button, tint, typeTag } from "./ui.js";
import { addRows, cap, casesWord } from "./signin-model.js";

const title = (s) => div().flex_none().text_size(14).font_semibold().whitespace_normal().child(s);
const text = (t, s, color) => div().flex_none().text_size(12).text_color(color ?? t.muted).whitespace_normal().child(s);
const buttons = (items) => h_flex().flex_none().gap(8).justify_end().items_center().flex_wrap().children(items.filter(Boolean));
const SHOWN = 200;

/**
 * "Add a case to …": the cases that do not sign in with it yet. A press adds that one at once, and the window stays
 * for the next; the case then stands under the sign-in in the list. A case that used another sign-in moves to this one.
 */
export function addCase(view, name, cx) {
  const s = { query: "", busy: null, error: null, added: 0 };
  view.openDialog({
    width: 500,
    onClose: () => view.fields.release("add-case-search"),
    body: (t) => {
      const sign = view.signNamed(name), rows = sign ? addRows(view.data.cases, name, sign.shown, s.query) : [];
      const add = (r, cx) => {
        if (s.busy) return;
        s.busy = r.id;
        s.error = null;
        cx.notify();
        cx.spawn(async (cx) => {
          const ok = await view.applySignCases(name, { use: [r.id], drop: [] }, cx);
          s.busy = null;
          if (ok) s.added++; else { s.error = (view.signErrors ?? ["It was not added."]).join(" "); view.signErrors = null; }
          cx.notify();
        });
      };
      return [
        title(`Add a case to ${cap(name)}`),
        text(t, "Press a case to add it. One sign-in is for as many cases as you add: a run signs in once, and all of them start from it."),
        h_flex().flex_none().child(view.fields.box(t, "add-case-search", s.query, (v) => { s.query = v; }, { placeholder: "Search cases" })),
        v_flex().id("add-case-list").max_h(320).min_h(0).overflow_y_scroll().gap(1)
          .when(!rows.length, (x) => x.child(div().px(8).py(10).text_size(12).text_color(t.dim).child(s.query.trim() ? "No case matches." : "Every case signs in with it already.")))
          .children(rows.slice(0, SHOWN).map((r) => {
            const note = s.busy === r.id ? "adding…" : !r.ok ? r.why : r.other ? `now ${cap(r.other)}` : "";
            const row = h_flex().id(`add-case-${r.id}`).flex_none().px(8).py(5).gap(9).items_center().rounded(6).text_size(12).text_color(r.ok ? t.foreground : t.dim)
              .child(div().flex_none().w(76).truncate().text_color(r.ok ? t.muted : t.dim).child(r.id))
              .child(div().flex_1().min_w(0).truncate().child(r.title))
              .when(Boolean(note), (x) => x.child(div().flex_none().text_size(10.5).text_color(!r.ok || r.other ? t.ansi3 : t.dim).child(note)))
              .child(typeTag(t, r.type));
            return r.ok && !s.busy ? view.tap(`add-case:${r.id}`, row.cursor_pointer().hover((x) => x.bg(tint(t.foreground, "14"))), (cx) => add(r, cx)) : row;
          }))
          .when(rows.length > SHOWN, (x) => x.child(div().px(8).py(6).text_size(11.5).text_color(t.dim).child(`And ${rows.length - SHOWN} more: search to find them.`))),
        s.error ? text(t, s.error, t.ansi1) : null,
        buttons([
          div().flex_1().min_w(60).text_size(11.5).text_color(t.muted).child(sign ? `${casesWord(sign.cases.length)} sign in as ${cap(name)}${s.added ? `  ·  ${s.added} added` : ""}` : ""),
          button(view, t, "add-case-done", "Done", (cx) => view.closeDialog(cx), { kind: "primary" }),
        ]),
      ].filter(Boolean);
    },
  }, cx);
}

export function askRemoveSign(view, sign, cx) {
  view.openDialog({
    body: (t) => [
      title(`Remove the sign-in ${cap(sign.name)}?`),
      text(t, "Its lines are taken out of tests/config.yaml. No case uses it. A secret it named stays in Secrets."),
      buttons([
        button(view, t, "cancel", "Cancel", (cx) => view.closeDialog(cx)),
        button(view, t, "do-remove-sign", "Remove", (cx) => { view.closeDialog(cx); view.removeSign(sign.name, cx); }, { kind: "danger" }),
      ]),
    ],
  }, cx);
}

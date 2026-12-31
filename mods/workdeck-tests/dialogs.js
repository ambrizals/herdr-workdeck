// The questions the tab asks, each over the tab: a new case, a case to need, removing, and unsaved changes.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { button, choice, dialog, segments, typeTag, tint } from "./ui.js";
import { featureFile, nextId, wouldCircle } from "./model.js";

const title = (text) => div().flex_none().text_size(14).font_semibold().whitespace_normal().child(text);
const text = (t, s) => div().flex_none().text_size(12).text_color(t.muted).whitespace_normal().child(s);
const buttons = (items) => h_flex().flex_none().gap(8).justify_end().flex_wrap().children(items);
const label = (t, s, body) => v_flex().flex_none().gap(4).child(div().text_size(11.5).text_color(t.muted).child(s)).child(body);
const cancel = (view, t, words = "Cancel") => button(view, t, "cancel", words, (cx) => view.closeDialog(cx));

export const drawDialog = (view, t, size) => dialog(t, size, view.dialog.width ?? 420, view.dialog.body(t));

export function askLeave(view, then, cx) {
  const name = view.draft.id;
  view.openDialog({
    body: (t) => [
      title(`Save the changes to ${name}?`),
      text(t, "If you discard them, what you typed is gone."),
      buttons([
        cancel(view, t, "Stay here"),
        button(view, t, "discard-changes", "Discard", (cx) => { view.closeDialog(cx); view.store("draft", null); view.conflict = null; view.draft = null; then(cx); if (!view.draft) view.openFirst(); cx.notify(); }, { kind: "danger" }),
        button(view, t, "save-changes", "Save", (cx) => {
          view.closeDialog(cx);
          cx.spawn(async (cx) => { if (await view.save(cx)) then(cx); cx.notify(); });
        }, { kind: "primary" }),
      ]),
    ],
  }, cx);
}

export function askRun(view, args, cx) {
  view.openDialog({
    body: (t) => [
      title("Save before running?"),
      text(t, "A run reads the files, not what is on the screen."),
      buttons([
        cancel(view, t),
        ...(view.meta.isNew ? [] : [button(view, t, "run-saved", "Run the saved file", (cx) => { view.closeDialog(cx); view.start(args, cx); })]),
        button(view, t, "save-run", "Save and run", (cx) => {
          view.closeDialog(cx);
          cx.spawn(async (cx) => { if (await view.save(cx)) view.start(args, cx); cx.notify(); });
        }, { kind: "primary" }),
      ]),
    ],
  }, cx);
}

export function askRemove(view, cx) {
  const c = view.saved();
  if (!c) return;
  view.openDialog({
    body: (t) => [
      title(`Remove ${c.id} "${c.title}"?`),
      text(t, `Its lines are taken out of ${c.file}. The script is not changed.`),
      buttons([cancel(view, t), button(view, t, "do-remove", "Remove", (cx) => { view.closeDialog(cx); view.remove(cx); }, { kind: "danger" })]),
    ],
  }, cx);
}

export function askNew(view, cx) {
  const features = view.data.features, ids = view.data.cases.map((c) => c.id);
  const here = features.find((f) => f.file === view.meta.file) ?? features[0] ?? null;
  const idFor = (f) => nextId(ids, view.data.cases.filter((c) => c.file === f?.file).map((c) => c.id), f?.feature ?? s.name);
  const s = { file: here?.file ?? null, name: "", title: "", type: "api", id: "", typed: false, error: "" };
  s.id = idFor(here);
  const feature = () => features.find((f) => f.file === s.file) ?? null;
  const create = (cx) => {
    const f = feature(), name = s.name.trim();
    s.error = !f && !name ? "Give the new feature a name." : !/^[A-Za-z0-9_.-]+$/.test(s.id) ? "The id may have letters, digits, - _ and . only." : ids.includes(s.id) ? `There is already a case ${s.id}.` : "";
    if (s.error) return cx.notify();
    // The script of a case beside it, when there is one: a new script is not written here.
    const script = view.data.cases.find((c) => c.file === f?.file && c.type === "api")?.edit?.script ?? view.data.cases.find((c) => c.type === "api")?.edit?.script;
    const type = !script && !s.typed ? "ui" : s.type;
    const c = { id: s.id, title: s.title.trim() || "New case", type, ...(type === "api" && script ? { script } : {}) };
    view.closeDialog(cx);
    view.openNew(c, f ? { file: f.file, after: null } : { file: featureFile(name, features.map((x) => x.file)), feature: name });
    cx.spawn(async (cx) => { await view.readScript(); cx.notify(); });
  };
  view.openDialog({
    body: (t) => {
      const menu = (ev, cx) => view.openMenu(ev, [...features.map((f) => ({ label: f.feature, checked: f.file === s.file, run: (cx) => { s.file = f.file; s.id = idFor(f); cx.notify(); } })), { label: "New feature…", checked: !s.file, run: (cx) => { s.file = null; s.id = idFor(null); cx.notify(); } }], cx);
      return [
        title("New case"),
        features.length ? label(t, "Feature", h_flex().child(choice(view, t, "new-feature", feature()?.feature ?? "New feature…", menu))) : null,
        !s.file ? label(t, "Name of the new feature", h_flex().child(view.fields.box(t, "new-name", s.name, (v) => { s.name = v; s.id = idFor(null); }, { placeholder: "Orders" }))) : null,
        label(t, "Title", h_flex().child(view.fields.box(t, "new-title", s.title, (v) => { s.title = v; }, { placeholder: "Create an order" }))),
        h_flex().flex_none().gap(10).items_end()
          .child(label(t, "Id", h_flex().child(view.fields.box(t, "new-id", s.id, (v) => { s.id = v.trim(); }, { code: true, width: 150 }))))
          .child(segments(view, t, "new-type", [["api", "API"], ["ui", "UI"]], s.type, (k, cx) => { s.type = k; s.typed = true; cx.notify(); })),
        s.error ? div().text_size(12).text_color(t.ansi1).child(s.error) : null,
        buttons([cancel(view, t), button(view, t, "create", "Create", create, { kind: "primary" })]),
      ].filter(Boolean);
    },
  }, cx);
  for (const name of ["new-name", "new-title", "new-id"]) view.fields.release(name);
}

export function askNeed(view, cx) {
  const s = { query: "" };
  view.openDialog({
    width: 440,
    body: (t) => {
      const q = s.query.toLowerCase(), d = view.draft;
      const shown = view.data.cases.filter((c) => c.id !== d.id && `${c.id} ${c.title}`.toLowerCase().includes(q)).slice(0, 60);
      return [
        title("Add a case that runs first"),
        h_flex().flex_none().child(view.fields.box(t, "need-search", s.query, (v) => { s.query = v; }, { placeholder: "Search cases" })),
        v_flex().id("need-list").max_h(300).min_h(0).overflow_y_scroll().gap(2).children(shown.map((c) => {
          const added = d.needs.some((n) => n.case === c.id);
          const circle = wouldCircle(view.data.cases, d.id, c.id);
          const off = added || circle;
          const row = h_flex().id(`pick-${c.id}`).flex_none().px(8).py(5).gap(8).items_center().rounded(6).text_size(12).text_color(off ? t.dim : t.foreground)
            .child(div().flex_none().w(76).child(c.id)).child(div().flex_1().min_w(0).truncate().child(c.title))
            .child(added ? div().text_size(10.5).child("added") : circle ? div().text_size(10.5).text_color(t.ansi3).child(`Already needs ${d.id}`) : typeTag(t, c.type));
          return off ? row : view.tap(`pick-${c.id}`, row.cursor_pointer().hover((x) => x.bg(tint(t.foreground, "14"))), (cx) => { view.closeDialog(cx); d.needs.push({ case: c.id }); cx.notify(); });
        })),
        buttons([cancel(view, t)]),
      ];
    },
  }, cx);
  view.fields.release("need-search");
}

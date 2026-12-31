// The editor of one case, and the footer with Save.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { button, iconButton, choice, segments, mark, typeTag, tint, mono, notice } from "./ui.js";
import { move, scalar, show, parseData, newKind, setArg, KINDS, ARGS, STATUS } from "./model.js";
import { OPS, BARE, newCheck, editCheck } from "./checks.js";

const label = (t, text, body) => v_flex().flex_none().gap(4).min_w(0).child(div().text_size(11.5).text_color(t.muted).child(text)).child(body);
const heading = (t, text, note = "") => h_flex().gap(10).items_center().pt(6)
  .child(div().text_size(13).font_semibold().child(text)).child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(note));
const movers = (view, t, id, list, i, what) => [
  iconButton(view, t, `${id}-up`, "up", `Move ${what} up`, (cx) => view.edit(cx, () => move(list, i, -1), true), i === 0),
  iconButton(view, t, `${id}-down`, "down", `Move ${what} down`, (cx) => view.edit(cx, () => move(list, i, 1), true), i === list.length - 1),
  iconButton(view, t, `${id}-remove`, "x", `Remove ${what}`, (cx) => view.edit(cx, () => list.splice(i, 1), true)),
];
const add = (view, t, id, text, run) => h_flex().child(button(view, t, id, text, run, { kind: "link", height: 24 }));
const code = (value) => (typeof value === "string" ? value : JSON.stringify(value));

/** The last result of the case, under its header: what failed, what blocked it, or the error. */
function result(view, t) {
  const c = view.saved();
  if (!c) return null;
  const status = view.statusOf(c), last = view.live[c.id] ? null : c.last;
  const head = h_flex().gap(8).items_center().text_size(12)
    .child(mark(t, status))
    .child(div().font_medium().child(status === "none" ? "Not run yet" : status === "running" ? "Running now" : `Last run: ${STATUS[status]}`))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(last ? [last.when ? new Date(last.when).toLocaleString() : "", last.duration_ms != null ? `${last.duration_ms} ms` : ""].filter(Boolean).join(" · ") : ""));
  const out = v_flex().flex_none().gap(6).px(12).py(9).rounded(8).bg(tint(t.foreground, "08")).border(1).border_color(t.border).child(head);
  if (!last) return out;
  if (status === "blocked") out.child(h_flex().gap(6).items_center().text_size(12).child(div().text_color(t.muted).child("Blocked by"))
    .child(button(view, t, "cause", last.cause ?? "another case", (cx) => view.pick(last.cause, cx), { kind: "link", height: 20 }))
    .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child(last.message ?? "")));
  for (const [i, f] of (last.failed_checks ?? []).entries()) {
    out.child(v_flex().id(`failed-${i}`).gap(3).child(div().text_size(12).child(f.name))
      .child(h_flex().gap(8).items_start().px(8).py(4).rounded(6).bg(tint(t.ansi2, "14")).child(div().w(56).flex_none().text_size(11).text_color(t.muted).child("Expected")).child(div().flex_1().min_w(0).whitespace_normal().font_family(mono()).text_size(11.5).child(code(f.expected))))
      .child(h_flex().gap(8).items_start().px(8).py(4).rounded(6).bg(tint(t.ansi1, "14")).child(div().w(56).flex_none().text_size(11).text_color(t.muted).child("Got")).child(div().flex_1().min_w(0).whitespace_normal().font_family(mono()).text_size(11.5).child(code(f.actual)))));
  }
  if ((status === "error" || status === "failed") && last.message && !(last.failed_checks ?? []).length) out.child(div().whitespace_normal().font_family(mono()).text_size(11).text_color(t.muted).child(String(last.message).slice(0, 1200)));
  else if (status === "error" && last.message) out.child(div().whitespace_normal().text_size(11.5).text_color(t.muted).child(String(last.message).slice(0, 600)));
  return out;
}

function head(view, t) {
  const d = view.draft, isNew = view.meta.isNew;
  const signs = view.data.sign_ins;
  const signMenu = (ev, cx) => view.openMenu(ev, ["", ...signs].map((n) => ({ label: n || "Nobody", checked: d.signed_in_as === n, run: (cx) => view.edit(cx, () => {
    d.signed_in_as = n;
    if (!n) d.login = "";
  }) })), cx);
  return [
    h_flex().flex_none().gap(8).items_center()
      .child(div().flex_1().min_w(0).text_size(12).font_family(mono()).text_color(t.dim).child(isNew ? "New case" : d.id))
      .child(segments(view, t, "type", [["api", "API"], ["ui", "UI"]], d.type, (k, cx) => view.setType(k, cx))),
    h_flex().flex_none().child(view.fields.box(t, "title", d.title, (v) => { d.title = v; }, { placeholder: "Title", size: 15, height: 32, bare: true, area: true })),
    result(view, t),
    isNew ? label(t, "Id", h_flex().child(view.fields.box(t, "id", d.id, (v) => { d.id = v.trim(); }, { placeholder: "ORD-009", code: true }))) : null,
    label(t, "Description", h_flex().child(view.fields.box(t, "description", d.description, (v) => { d.description = v; }, { placeholder: "What this case shows" }))),
    h_flex().gap(10).items_end()
      .child(label(t, "Signed in as", h_flex().child(choice(view, t, "signed", d.signed_in_as || "Nobody", signMenu))).flex_1())
      .when(Boolean(d.signed_in_as), (x) => x.child(segments(view, t, "login", [["saved", "Saved login"], ["fresh", "Fresh login"]], d.login || "saved", (k, cx) => view.edit(cx, () => { d.login = k === "saved" && view.original.login === undefined ? "" : k; })))),
    d.type === "api" ? label(t, "Script", h_flex().child(view.fields.box(t, "script", d.script, (v) => { d.script = v.trim(); }, { placeholder: "tests/api/orders.js", code: true })))
      : div().text_size(11.5).text_color(t.dim).child("A UI case has no script path: Playwright finds the test that has the case's id in its title."),
  ];
}

function needs(view, t) {
  const d = view.draft;
  return [
    heading(t, "Needs first", d.needs.length ? "Each runs before this case" : ""),
    ...d.needs.map((n, i) => {
      const other = view.data.cases.find((c) => c.id === n.case);
      const runs = (ev, cx) => view.openMenu(ev, [["once", "Once per run"], ["every", "Every time"]].map(([k, text]) => ({ label: text, checked: (n.run ?? "once") === k, run: (cx) => view.edit(cx, () => {
        const was = (view.original.needs ?? []).find((x) => x.case === n.case);
        if (k === "once" && was?.run === undefined) delete n.run; else n.run = k;
      }) })), cx, 180);
      return h_flex().id(`need-${i}`).flex_wrap().gap(8).px(10).py(7).items_center().rounded(8).border_1().border_color(t.border).bg(t.surface)
        .child(mark(t, other ? view.statusOf(other) : "none"))
        .child(v_flex().flex_1().min_w(60)
          .child(div().w_full().truncate().text_size(12).child(other?.title ?? "Not in the cases"))
          .child(div().text_size(10.5).text_color(t.dim).child(n.case)))
        .when(Boolean(other), (x) => x.child(typeTag(t, other.type)))
        .child(h_flex().flex_none().gap(6).items_center()
          .child(div().text_size(11.5).text_color(t.muted).child("take"))
          .child(view.fields.box(t, `need-${i}-take`, show(n.take), (v) => { n.take = v.trim(); }, { placeholder: "nothing", width: 92, code: true, height: 26, size: 11.5 })))
        .child(choice(view, t, `need-${i}-run`, (n.run ?? "once") === "every" ? "Every time" : "Once per run", runs, { width: 116 }))
        .child(h_flex().flex_none().children(movers(view, t, `need-${i}`, d.needs, i, "this need")));
    }),
    add(view, t, "add-need", "+ Add a case", (cx) => view.askNeed(cx)),
  ];
}

function values(view, t) {
  const d = view.draft;
  const hint = (name) => view.original.data?.[name];
  return [
    heading(t, "Test data", d.data.length ? "Use {name} in steps and checks" : ""),
    ...d.data.map((v, i) => {
      const p = parseData(v.value);
      const kinds = (ev, cx) => view.openMenu(ev, KINDS.map(([k, text]) => ({ label: text, checked: p.kind === k, run: (cx) => view.edit(cx, () => { v.value = newKind(k); }) })), cx, 180);
      return h_flex().id(`value-${i}`).flex_none().flex_wrap().gap(8).items_center()
        .child(view.fields.box(t, `data-${i}-name`, v.name, (x) => { v.name = x.trim(); }, { placeholder: "name", width: 112, code: true }))
        .child(choice(view, t, `data-${i}-kind`, KINDS.find(([k]) => k === p.kind)[1], kinds, { width: 126 }))
        .child(h_flex().flex_1().min_w(150).gap(6)
          .when(p.kind === "plain", (x) => x.child(view.fields.box(t, `data-${i}-value`, p.args[0], (text) => { v.value = scalar(text, hint(v.name)); }, { placeholder: "value", code: true })))
          .children((ARGS[p.kind] ?? []).map((name, a) => view.fields.box(t, `data-${i}-arg-${a}`, p.args[a], (text) => { v.value = setArg(v.value, a, text); }, { placeholder: name, code: true })))
          .when(p.kind !== "plain" && !ARGS[p.kind], (x) => x.child(div().text_size(11.5).text_color(t.dim).child("a new one in each run"))))
        .child(h_flex().flex_none().children(movers(view, t, `data-${i}`, d.data, i, "this value")));
    }),
    add(view, t, "add-value", "+ Add a value", (cx) => view.edit(cx, () => d.data.push({ name: "", value: "" }), true)),
  ];
}

function table(view, t) {
  const d = view.draft;
  if (!d.cols.length) return [add(view, t, "add-table", "+ Add a list of values (one run per row)", (cx) => view.edit(cx, () => { d.cols.push("value"); d.rows.push([""]); }, true))];
  const cell = (body) => h_flex().w(130).flex_none().px(3).gap(2).items_center().child(body);
  const hint = (row, col) => view.original.rows?.[row]?.[d.cols[col]];
  return [
    heading(t, "List of values", "The case runs once for each row, and passes when every row passes"),
    v_flex().id("rows-table").flex_none().w_full().overflow_x_scroll().rounded(8).border_1().border_color(t.border).bg(t.surface).py(4).gap(3)
      .child(h_flex().flex_none().px(4)
        .children(d.cols.map((name, c) => cell(view.fields.box(t, `col-${c}`, name, (v) => { d.cols[c] = v.trim(); }, { placeholder: "column", code: true, height: 26, size: 11.5 }))
          .child(iconButton(view, t, `col-${c}-remove`, "x", "Remove this column", (cx) => view.edit(cx, () => { d.cols.splice(c, 1); for (const r of d.rows) r.splice(c, 1); if (!d.cols.length) d.rows.length = 0; }, true))))))
      .children(d.rows.map((row, i) => h_flex().id(`row-${i}`).flex_none().px(4)
        .children(d.cols.map((_n, c) => cell(view.fields.box(t, `cell-${i}-${c}`, show(row[c]), (v) => {
          const was = hint(i, c);
          row[c] = v === "" && was === undefined ? undefined : scalar(v, was);
         
        }, { placeholder: "(none)", code: true, height: 26, size: 11.5 }))))
        .children(movers(view, t, `row-${i}`, d.rows, i, "this row")))),
    h_flex().gap(8)
      .child(button(view, t, "add-row", "+ Add a row", (cx) => view.edit(cx, () => d.rows.push(d.cols.map(() => "")), true), { kind: "link", height: 24 }))
      .child(button(view, t, "add-col", "+ Add a column", (cx) => view.edit(cx, () => { let n = d.cols.length + 1; while (d.cols.includes(`value${n}`)) n++; d.cols.push(`value${n}`); for (const r of d.rows) r.push(undefined); }, true), { kind: "link", height: 24 })),
  ];
}

function steps(view, t) {
  const d = view.draft;
  return [
    heading(t, "Steps"),
    ...d.steps.map((s, i) => v_flex().id(`step-${i}`).flex_none().gap(6).p(10).rounded(9).border_1().border_color(t.border).bg(t.surface)
      .child(h_flex().gap(8).items_center()
        .child(div().size(20).flex_none().rounded(10).flex().items_center().justify_center().text_size(11).bg(tint(t.foreground, "14")).child(String(i + 1)))
        .child(view.fields.box(t, `step-${i}-do`, s.do, (v) => { s.do = v; }, { placeholder: "What to do", bare: false }))
        .child(h_flex().flex_none().children(movers(view, t, `step-${i}`, d.steps, i, "this step"))))
      .child(div().pl(28).text_size(11).text_color(t.dim).child("Expected result"))
      .children(s.checks.map((c, j) => {
        const set = (part) => (v) => { s.checks[j] = editCheck(s.checks[j], part, v); };
        const ops = (ev, cx) => view.openMenu(ev, OPS.map((op) => ({ label: op, checked: c.op === op, run: (cx) => view.edit(cx, () => { s.checks[j] = editCheck(s.checks[j], "op", op); }) })), cx, 170);
        // A narrow editor gives the value its own line, so that it can be read.
        const tight = view.editorWidth < 480;
        const value = c.form && !BARE.includes(c.op) ? view.fields.box(t, `check-${i}-${j}-value`, c.value, set("value"), { placeholder: "value", code: true }) : null;
        const line = h_flex().pl(28).gap(6).items_center()
          .when(c.form, (x) => {
            const what = view.fields.box(t, `check-${i}-${j}-what`, c.what ?? "", set("what"), { placeholder: "status", width: tight ? 0 : view.narrow ? 96 : 134, code: true });
            x.child(what).child(choice(view, t, `check-${i}-${j}-op`, c.op, ops, { width: view.narrow || tight ? 92 : 118 }));
            return tight ? x : x.child(value ?? div().flex_1());
          })
          .when(!c.form, (x) => x.child(view.fields.box(t, `check-${i}-${j}-text`, c.text, set("text"), { placeholder: "What you should see" })))
          .child(h_flex().flex_none().children(movers(view, t, `check-${i}-${j}`, s.checks, j, "this check")));
        return v_flex().id(`check-${i}-${j}`).flex_none().gap(4).child(line)
          .when(tight && Boolean(value), (x) => x.child(h_flex().pl(28).child(value)));
      }))
      .child(h_flex().pl(24).child(button(view, t, `step-${i}-add-check`, "+ Add a check", (cx) => view.edit(cx, () => s.checks.push(newCheck(d.type)), true), { kind: "link", height: 22 })))),
    add(view, t, "add-step", "+ Add a step", (cx) => view.edit(cx, () => d.steps.push({ do: "", checks: [] }), true)),
  ];
}

export function editorView(view, t) {
  const d = view.draft;
  const body = [...head(view, t), ...needs(view, t), ...values(view, t), ...table(view, t), ...steps(view, t)].filter(Boolean);
  return v_flex().id(`editor`).flex_1().min_h(0).overflow_y_scroll().track_scroll(view.scroll).px(16).py(12).gap(9)
    .children(body);
}

/** What the last save said, or the choice to make when the file changed on disk: above the footer, next to the editor. */
export function messagesView(view, t) {
  if (view.conflict) {
    const file = view.meta.file.replace(/^tests\/cases\//, "");
    return v_flex().flex_none().w_full().min_w(0).px(10).pb(8).child(notice(t, t.ansi3, view.conflict.gone ? `${view.draft.id} is no longer in ${file} on disk.` : `${file} changed on disk while you were editing.`,
      [view.conflict.gone ? "Keep mine adds your case again when you save." : "Keep mine writes your case over the one in the file when you save. The other cases stay as they are on disk."],
      [button(view, t, "keep-mine", "Keep mine", (cx) => view.keepMine(cx), { kind: "primary", height: 24 }), button(view, t, "load-new", "Load the new one", (cx) => view.loadNew(cx), { height: 24 })]));
  }
  const m = view.messages;
  if (!m) return null;
  return v_flex().flex_none().w_full().min_w(0).px(10).pb(8).child(v_flex().id("save-messages").max_h(150).overflow_y_scroll()
    .child(notice(t, m.ok ? t.ansi3 : t.ansi1, m.title, m.lines, [iconButton(view, t, "close-messages", "x", "Close", (cx) => { view.messages = null; cx.notify(); })])));
}

export function footerView(view, t, wide) {
  const d = view.draft, dirty = view.dirty();
  const where = view.meta.file.replace(/^tests\/cases\//, "tests/cases/");
  return h_flex().flex_none().h(46).px(12).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5)
    .child(dirty ? h_flex().flex_1().min_w(0).gap(6).items_center().child(div().size(7).flex_none().rounded(4).bg(t.ansi3)).child(div().truncate().text_color(t.ansi3).child("Unsaved changes"))
      : !wide ? div().flex_1().min_w(0) : h_flex().flex_1().min_w(0).gap(6).text_color(t.dim).child(div().flex_none().child("Saved in")).child(div().min_w(0).truncate().font_family(mono()).tooltip(where).child(where)))
    .when(!wide, (x) => x.child(button(view, t, "script-toggle", view.showScript ? "Editor" : "Script", (cx) => { view.showScript = !view.showScript; cx.notify(); })))
    .when(dirty && !view.meta.isNew, (x) => x.child(button(view, t, "discard", "Undo changes", (cx) => view.discard(cx))))
    .when(view.meta.isNew, (x) => x.child(button(view, t, "discard", "Discard", (cx) => view.discard(cx))))
    .when(!view.meta.isNew, (x) => x.child(button(view, t, "duplicate", "Duplicate", (cx) => view.duplicate(cx)))
      .child(button(view, t, "remove", "Remove", (cx) => view.askRemove(cx), { kind: "danger" })))
    .child(button(view, t, "save", view.saving ? "Saving…" : "Save", (cx) => view.save(cx), { kind: "primary", disabled: !dirty || view.saving || Boolean(view.conflict), tooltip: view.conflict ? "First choose what to keep" : dirty ? "Save (⌘S)" : "No changes" }));
}

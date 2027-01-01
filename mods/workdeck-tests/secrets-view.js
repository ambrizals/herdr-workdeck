// The Secrets view, and what Secrets adds to the Overview: the banner, the hint about a password in a file, and the
// answer to a run that did not start. The words and groups come from secret-model.js.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { button, mono, tint } from "./ui.js";
import { andList, casesOf, day, envWords, groups, many, tableWidths, usedBy } from "./secret-model.js";
import { code } from "./secrets-dialogs.js";

const line = (t) => tint(t.foreground, "10");
const dot = (color) => div().size(7).flex_none().rounded(4).bg(color);

function source(t, row) {
  if (row.envVar) return { color: t.ansi4, words: "Environment variable", note: "Read at each run. A terminal may differ." };
  if (row.entry) return { color: t.ansi2, words: "Keychain", note: envWords(row.entry.env) };
  return { color: t.ansi3, words: row.old ? "Found under the old name" : "Not set", note: row.old ? "Not used until you take it over" : "All environments" };
}

function actions(view, t, row, key, narrow) {
  const set = (how) => (cx) => view.openSet(row.name, how, cx);
  if (!row.entry && !row.envVar) {
    return [
      row.old ? button(view, t, `takeover-${row.name}`, "Use it here", (cx) => view.takeOver(row.name, cx), { height: 26 }) : null,
      button(view, t, `set-${row.name}`, "Set", set({}), { kind: "primary", height: 26 }),
    ].filter(Boolean);
  }
  if (row.envVar) return narrow ? [] : [div().flex_none().text_size(11.5).text_color(t.dim).child("From your shell")];
  const replace = set({ env: row.entry.env, replace: true, setAt: row.entry.setAt });
  const remove = (cx) => view.askRemoveSecret(row.name, row.entry.env, cx);
  if (!row.used) return [button(view, t, `remove-${key}`, "Remove", remove, { kind: "danger", height: 26 })];
  if (narrow) {
    view.hits.set(`replace-${key}`, replace);
    view.hits.set(`remove-${key}`, remove);
    const more = (ev, cx) => view.openMenu(ev, [{ label: "Replace", run: replace }, { label: "Remove", run: remove }], cx, 140);
    const e = div().id(`more-${key}`).size(26).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer().hover((s) => s.bg(t.hover)).text_color(t.muted).child("⋯");
    e.on_mouse_down("left", (ev, cx) => { cx.stop_propagation(); more(ev, cx); });
    return [e];
  }
  return [button(view, t, `replace-${key}`, "Replace", replace, { height: 26 }), button(view, t, `remove-${key}`, "Remove", remove, { kind: "danger", height: 26 })];
}

export function secretsPage(view, t, size) {
  const list = view.secrets;
  if (!list) return v_flex().flex_1().items_center().justify_center().child(div().text_size(12).text_color(view.secretsError ? t.ansi1 : t.dim).child(view.secretsError ?? "Looking up the names…"));
  const g = groups(list.names);
  const narrow = size.width < 720;
  const tight = size.width < 900;
  // The columns leave room for the buttons of a row. A tab too narrow for them, with the right sidebar open, scrolls sideways.
  const { wide, cols } = narrow ? { wide: size.width, cols: null } : tableWidths(size.width);
  const sideways = wide > size.width;
  const col = (w) => div().w(w).flex_none().min_w(0).overflow_hidden();
  const two = (top, bottom, color) => v_flex().w_full().min_w(0)
    .child(div().w_full().truncate().text_size(12).text_color(color).child(top))
    .child(div().w_full().truncate().text_size(10.5).text_color(t.dim).tooltip(bottom).child(bottom));
  const row = (r, i, group) => {
    const key = `${r.name}${r.entry?.env ? `@${r.entry.env}` : ""}`;
    const s = source(t, r), u = usedBy(r);
    const name = div().w_full().truncate().font_family(mono()).text_size(12).text_color(r.used ? t.foreground : t.muted).tooltip(r.name).child(r.name);
    const buttons = h_flex().flex_none().gap(8).items_center().justify_end().children(actions(view, t, r, key, narrow));
    const base = h_flex().id(`secret-${group}-${i}`).flex_none().px(14).gap(10).items_center().border_b(1).border_color(line(t));
    if (narrow) {
      return base.py(7).child(v_flex().flex_1().min_w(0).child(name)
        .child(div().w_full().truncate().text_size(10.5).text_color(t.dim).child(r.used ? `${u.what}${r.entry || r.envVar ? "" : `  ·  ${many(r.cases.length, "case")}`}` : "No file uses it"))
        .child(h_flex().gap(6).items_center().text_size(10.5).child(dot(s.color)).child(div().truncate().text_color(t.muted).child([s.words, r.entry?.env ? envWords(r.entry.env) : null, r.entry?.setAt ? day(r.entry.setAt) : null].filter(Boolean).join("  ·  ")))))
        .child(buttons);
    }
    return base.h(50)
      .child(col(cols.name).child(name))
      .child(col(cols.used).child(two(u.what, u.more, r.used ? t.foreground : t.muted)))
      .child(col(cols.from).child(v_flex().w_full().min_w(0)
        .child(h_flex().gap(6).items_center().text_size(12).child(dot(s.color)).child(div().flex_1().min_w(0).truncate().text_color(!r.entry && !r.envVar ? t.ansi3 : t.foreground).child(s.words)))
        .child(div().w_full().truncate().text_size(10.5).text_color(t.dim).tooltip(s.note).child(s.note))))
      .child(col(cols.on).text_size(12).text_color(t.muted).child(r.entry ? day(r.entry.setAt) : "—"))
      .child(div().flex_1())
      .child(buttons);
  };
  const group = (id, words, count, rows, color) => (rows.length ? [
    h_flex().flex_none().px(14).pt(10).pb(3).gap(8).text_size(11.5).font_semibold().child(div().text_color(color).child(words)).child(div().text_color(t.dim).child(String(count))),
    ...rows.map((r, i) => row(r.entry === undefined ? { ...r, entry: null } : r, i, id)),
  ] : []);
  const waiting = casesOf(g.missing).length;
  const root = v_flex().id("tests-secrets").flex_1().min_w(0).min_h(0);
  if (g.count.missing) {
    root.child(h_flex().flex_none().min_h(32).px(14).py(5).gap(9).items_center().bg(tint(t.ansi3, "16")).text_size(12)
      .child(dot(t.ansi3))
      .child(div().flex_1().min_w(0).whitespace_normal().child(`${g.count.missing === 1 ? "1 name has" : `${g.count.missing} names have`} no value, so ${many(waiting, "case")} cannot run.`))
      .when(!tight, (x) => x.child(div().flex_none().text_size(11).text_color(t.muted).child(`Files only ever hold the name, such as $${g.missing[0].name}`))));
  }
  const table = sideways ? v_flex().id("secret-table").w(wide).flex_none().min_h(0) : root;
  if (!narrow) {
    const th = (w, s) => col(w).text_size(11).text_color(t.dim).child(s);
    table.child(h_flex().flex_none().h(28).px(14).gap(10).items_center().bg(tint(t.foreground, "08"))
      .child(th(cols.name, "Name")).child(th(cols.used, "Used by")).child(th(cols.from, "Value comes from")).child(th(cols.on, "Set on")));
  }
  const rows = [
    ...group("missing", "Missing", g.count.missing, g.missing, t.ansi3),
    ...group("set", "Set", g.count.set, g.set, t.muted),
    ...group("unused", narrow ? "Not used" : "Saved, not used any more", g.count.unused, g.unused, t.muted),
  ];
  table.child(v_flex().id("secret-rows").flex_1().min_h(0).overflow_y_scroll()
    .children(rows.length ? rows : [div().px(14).py(12).whitespace_normal().text_size(12).text_color(t.muted).child("No file uses a secret yet. Write $NAME where a password or key goes, or press New secret.")]));
  if (sideways) root.child(h_flex().id("secret-sideways").flex_1().min_w(0).min_h(0).items_stretch().overflow_x_scrollbar().mode("always").child(table));
  return root.child(h_flex().flex_none().min_h(36).px(14).py(6).gap(9).items_center().border_t(1).border_color(t.border).text_size(11.5).text_color(t.muted)
    .child(dot(t.accent))
    .child(div().flex_1().min_w(0).whitespace_normal().child(narrow ? "AI agents are given the names, never the values." : "AI agents are given the names, never the values. A value is kept in this Mac's Keychain or in your environment, not in the project."))
    .child(button(view, t, "how-safe", narrow ? "How safe?" : "How safe is a value?", (cx) => view.showSafety(cx), { kind: "link", height: 20 })));
}

// ---------------------------------------------------------------- the Overview

/** "2 secrets are not set on this Mac", with what can be done about it; null when nothing is missing here. */
export function missingBanner(view, t) {
  const missing = view.missingHere();
  if (!missing.length) return null;
  const waiting = casesOf(missing).length, total = view.data.cases.length, others = total - waiting;
  const env = view.environment();
  return h_flex().id("secrets-banner").flex_none().gap(10).px(14).py(11).items_start().rounded(9).bg(tint(t.ansi3, "16")).border_1().border_color(tint(t.ansi3, "40"))
    .child(dot(t.ansi3).mt(5))
    .child(v_flex().flex_1().min_w(0).gap(3)
      .child(div().whitespace_normal().text_size(12.5).font_semibold().child(`${missing.length === 1 ? "1 secret is" : `${missing.length} secrets are`} not set on this Mac`))
      .child(div().whitespace_normal().text_size(11.5).text_color(t.muted).child(`${andList(missing.map((n) => n.name))}. ${waiting} of ${many(total, "case")} need${waiting === 1 ? "s" : ""} ${missing.length === 1 ? "it" : "them"}.`))
      .child(h_flex().gap(8).pt(5).flex_wrap()
        .child(button(view, t, "banner-set", "Set value", (cx) => view.openSet(missing[0].name, { env: missing[0].entries.length ? env?.name : null }, cx), { kind: "primary" }))
        .when(others > 0 && Boolean(env?.allowed), (x) => x.child(button(view, t, "banner-others", `Run the other ${others}`, (cx) => view.start(["--env", env.name, "--skip-missing"], cx), { disabled: Boolean(view.running) })))));
}

/** A password found in a file: a hint, not an error. */
export function foundHints(view, t) {
  const found = view.secrets?.found ?? [];
  return found.slice(0, 2).map((f, i) => v_flex().id(`found-${i}`).flex_none().gap(8).px(14).py(11).rounded(9).border_1().border_color(t.border).bg(t.surface)
    .child(h_flex().gap(8).items_center().child(div().text_color(t.ansi3).font_semibold().child("!")).child(div().flex_1().min_w(0).whitespace_normal().text_size(12.5).font_semibold().child(`This looks like a ${/key|token|secret|authorization/i.test(f.key) ? "key" : "password"} in the file`)))
    .child(div().font_family(mono()).text_size(11).text_color(t.dim).child(f.file))
    .child(code(t, f.snippet.map((s) => ({ text: s.text, mark: s.found ? t.ansi3 : null }))))
    .child(div().whitespace_normal().text_size(11.5).text_color(t.muted).child(`Move it to Secrets: the value goes to the Keychain and the file gets $${f.name}. If it was already committed, change the ${/pass/i.test(f.key) ? "password" : "key"} too.`))
    .child(h_flex().gap(8).justify_end().flex_wrap()
      .child(button(view, t, `not-secret-${i}`, "It is not a secret", (cx) => view.notSecret(f.id, cx)))
      .child(button(view, t, `move-secret-${i}`, "Move to Secrets", (cx) => view.moveFound(f.id, cx), { kind: "primary" }))))
    .concat(found.length > 2 ? [div().flex_none().text_size(11.5).text_color(t.dim).child(`and ${found.length - 2} more like this.`)] : []);
}

/** At the top right after a press on Run that could not start. */
export function stoppedCard(view, t) {
  const { plan, args } = view.stopped;
  const others = plan.total - plan.waiting.length;
  const close = (cx) => { view.stopped = null; cx.notify(); };
  const env = plan.environment;
  const first = view.secretNamed(plan.missing[0]);
  return v_flex().id("tests-stopped").absolute().top(8).right(10).w(320).p(14).gap(8).rounded(10).border_1().border_color(t.input ?? t.border).bg(t.popover)
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
    .on_mouse_down_out((_e, cx) => close(cx))
    .child(div().text_size(13).font_semibold().child("Nothing was started"))
    .child(div().whitespace_normal().text_size(12).text_color(t.muted).child(`${args.includes("--case") ? "This run" : "The run"} needs ${plan.missing.length === 1 ? "1 value that is" : `${plan.missing.length} values that are`} not set.`))
    .child(h_flex().gap(8).justify_end().flex_wrap()
      .when(others > 0, (x) => x.child(button(view, t, "run-others", `Run the other ${others}`, (cx) => view.runOthers(cx))))
      .child(button(view, t, "stopped-set", "Set value", (cx) => { close(cx); view.openSet(plan.missing[0], { env: first?.entries.length ? env : null }, cx); }, { kind: "primary" })));
}

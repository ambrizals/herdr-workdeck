// The Sign-ins view: who the tests can be with the cases of the chosen sign-in under it, its form, and the lines
// that go in Git. The words and the logic are in signin-model.js; what is pressed is done in signins-actions.js.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { button, choice, iconButton, mono, segments, tint, typeTag } from "./ui.js";
import { shortAddress } from "./model.js";
import * as S from "./signin-model.js";

const card = (t, id) => v_flex().id(id).flex_none().rounded(10).border_1().border_color(t.border).bg(t.surface ?? tint(t.foreground, "06"));
const label = (t, s, body) => v_flex().flex_1().min_w(0).gap(5).child(div().text_size(11.5).text_color(t.muted).child(s)).child(body);
const hint = (t, s) => div().flex_none().whitespace_normal().text_size(11).text_color(t.dim).child(s);
const colorOf = (t, i) => [t.ansi4, t.ansi5, t.ansi3, t.ansi2, t.accent, t.ansi1][i % 6];
const tile = (t, letter, color, size = 28) => div().size(size).flex_none().flex().items_center().justify_center().rounded(7).bg(tint(color, "30")).text_size(12).font_semibold().text_color(color).child(letter);
const number = (t, n) => div().size(20).flex_none().flex().items_center().justify_center().rounded(10).bg(tint(t.foreground, "14")).text_size(10.5).font_semibold().text_color(t.muted).child(String(n));
const secretTag = (t) => div().flex_none().px(6).py(1).rounded(4).text_size(9.5).font_semibold().bg(tint(t.ansi2, "26")).text_color(t.ansi2).tooltip("A secret: only its name is written. Its value is set in Secrets.").child("Secret");

const check = (view, t, id, words, on, flip) => view.tap(id, h_flex().id(id).flex_none().gap(8).items_center().cursor_pointer()
  .child(div().size(15).flex_none().flex().items_center().justify_center().rounded(4).border_1().border_color(on ? t.accent : t.dim).when(on, (x) => x.bg(t.accent))
    .when(on, (x) => x.child(div().text_size(9.5).font_semibold().text_color(t.accent_foreground).child("✓"))))
  .child(div().text_size(12.5).child(words)), flip);

function signRow(view, t, s, i, on) {
  const e = h_flex().id(`sign-row-${i}`).flex_none().gap(10).px(10).py(8).items_center().rounded(8).cursor_pointer()
    .when(on, (x) => x.bg(tint(t.accent, "14"))).hover((x) => x.bg(on ? tint(t.accent, "1a") : t.hover))
    .child(tile(t, S.cap(s.name).charAt(0), colorOf(t, i)))
    .child(v_flex().flex_1().min_w(0).gap(1)
      .child(div().truncate().text_size(12.5).font_medium().child(S.cap(s.name)))
      .child(div().truncate().text_size(11).text_color(t.muted).child(`${S.kindWord(s.shown)}  ·  ${S.casesWord(s.cases.length)}${s.local ? "  ·  this Mac" : ""}`)));
  return view.tap(`sign:${s.name}`, e, (cx) => view.pickSign(s.name, cx));
}

/** The cases that sign in with a sign-in, under it: a press opens one in Cases, the cross takes it out. */
function casesUnder(view, t, s, indent = 16) {
  const { shown, more } = S.casesShown(s.cases, view.signAll);
  const dirty = view.signDirty(), busy = Boolean(view.signBusy);
  return v_flex().id("sign-cases").flex_none().pl(indent).pb(6).gap(1)
    .when(!s.cases.length, (x) => x.child(div().px(8).py(4).whitespace_normal().text_size(11).text_color(t.dim).child("No case signs in with it yet.")))
    .children(shown.map((c, i) => view.tap(`sign-case:${c.id}`, h_flex().id(`sign-case-${i}`).flex_none().h(24).pl(8).pr(2).gap(8).items_center().rounded(6).cursor_pointer().hover((x) => x.bg(t.hover))
      .child(div().flex_none().w(54).truncate().text_size(11).text_color(t.muted).child(c.id))
      .child(div().flex_1().min_w(0).truncate().text_size(11.5).child(c.title))
      .when(c.login === "fresh", (x) => x.child(div().flex_none().text_size(10).text_color(t.ansi3).tooltip("Fresh login: this case signs in again by itself").child("fresh")))
      .child(typeTag(t, c.type))
      .child(iconButton(view, t, `sign-case-x-${i}`, "x", dirty ? "Save or discard the changes first" : `Take ${c.id} out: it signs in as nobody`, (cx) => view.dropSignCase(c.id, cx), dirty || busy)), (cx) => view.openSignCase(c.id, cx))))
    .when(more > 0, (x) => x.child(view.tap("sign-cases-more", div().id("sign-cases-more").flex_none().px(8).py(4).rounded(6).text_size(11).text_color(t.muted).cursor_pointer().hover((y) => y.text_color(t.foreground)).child(`${S.casesWord(more).replace(/^(\d+) /, "$1 more ")}`), (cx) => { view.signAll = true; cx.notify(); })))
    .when(Boolean(view.signAll) && s.cases.length > 8, (x) => x.child(view.tap("sign-cases-fewer", div().id("sign-cases-fewer").flex_none().px(8).py(4).rounded(6).text_size(11).text_color(t.muted).cursor_pointer().hover((y) => y.text_color(t.foreground)).child("Show fewer"), (cx) => { view.signAll = false; cx.notify(); })))
    .child(h_flex().flex_none().px(4).child(button(view, t, "sign-case-add", "+  Add a case", (cx) => view.addSignCase(cx), { kind: "link", height: 22, disabled: dirty, tooltip: dirty ? "Save the sign-in first" : "" })));
}

/** Lines of a name and a value, each with a field for both; `list` is changed in place. */
function pairs(view, t, id, list, o, touched) {
  return v_flex().flex_none().gap(6)
    .children(list.map((row, i) => h_flex().id(`sign-${id}-${i}`).flex_none().gap(6).items_center()
      .child(view.fields.box(t, `sign-${id}-k-${i}`, row[0], (v, cx) => { row[0] = v; touched(cx); }, { placeholder: o.name, width: o.width ?? 150, code: true }))
      .child(view.fields.box(t, `sign-${id}-v-${i}`, row[1], (v, cx) => { row[1] = v; touched(cx); }, { placeholder: o.value, code: true }))
      .when(S.hasSecret(row[1]), (x) => x.child(secretTag(t)))
      .child(iconButton(view, t, `sign-${id}-x-${i}`, "x", "Remove this line", (cx) => { list.splice(i, 1); touched(cx); }))))
    .child(h_flex().flex_none().child(button(view, t, `sign-${id}-add`, o.add, (cx) => { list.push(["", ""]); touched(cx); }, { kind: "link", height: 20 })));
}

const part = (t, id, n, title, body) => card(t, id).p(12).gap(9)
  .child(h_flex().flex_none().gap(8).items_center().when(n !== null, (x) => x.child(number(t, n))).child(div().flex_1().min_w(0).whitespace_normal().text_size(12.5).font_medium().child(title)))
  .children(body.filter(Boolean));

/** "UI cases start from": the case that logs in with the page, for the UI cases of this sign-in. */
function uiLogin(view, t, e, touched, alone) {
  const d = e.d, ui = view.data.cases.filter((c) => c.type === "ui");
  const chosen = ui.find((c) => c.id === d.ui_case);
  const open = (ev, cx) => view.openMenu(ev, ui.map((c) => ({ label: `${c.id}  ${c.title}`, checked: c.id === d.ui_case, run: (cx) => { d.ui_case = c.id; touched(cx); } })), cx, 320);
  const pick = ui.length ? choice(view, t, "sign-ui-case", chosen ? `${chosen.id}  ${chosen.title}` : d.ui_case || "Choose a UI case", open, { color: chosen ? null : t.muted })
    : div().flex_1().min_w(0).whitespace_normal().text_size(12).text_color(t.dim).child("This project has no UI case yet. Write the one that logs in with the page first.");
  const says = hint(t, `It runs once per run, before the others. Its cookies and local storage are given to every UI case that signs in as ${S.cap(d.name.trim() || "this")}.`);
  if (alone) return [h_flex().flex_none().gap(10).items_center().child(div().w(48).flex_none().text_size(11.5).text_color(t.muted).child("Case")).child(pick),
    h_flex().flex_none().gap(10).items_center().child(div().w(48).flex_none().text_size(11.5).text_color(t.muted).child("Runs")).child(div().text_size(12).child("Once per run, before the others")), says];
  return [h_flex().flex_none().gap(10).items_center().flex_wrap()
    .child(check(view, t, "sign-ui", "UI cases start from", e.ui, (cx) => { e.ui = !e.ui; if (!e.ui) d.ui_case = ""; touched(cx); }))
    .when(e.ui, (x) => x.child(h_flex().flex_1().min_w(180).child(pick))),
  e.ui ? says : hint(t, "Without it, only API cases can use this sign-in.")];
}

function form(view, t, e, touched) {
  const d = e.d, env = view.environment(), out = [];
  if (d.kind === "request") {
    const method = (ev, cx) => view.openMenu(ev, S.METHODS.map((m) => ({ label: m, checked: d.method === m, run: (cx) => { d.method = m; touched(cx); } })), cx, 120);
    out.push(part(t, "sign-part-1", 1, "Send the sign-in request", [
      h_flex().flex_none().gap(6).items_center()
        .child(choice(view, t, "sign-method", d.method, method, { width: 92 }))
        .child(view.fields.box(t, "sign-path", d.path, (v, cx) => { d.path = v; touched(cx); }, { placeholder: "/auth/login", code: true }))
        .child(div().flex_none().text_size(11).text_color(env?.api ? t.ansi4 : t.ansi3).child(env?.api ? `API ${shortAddress(env.api)}` : "no API address")),
      d.bodyKept ? hint(t, "Its body is written in tests/config.yaml in a form this screen does not edit. It stays as it is.")
        : pairs(view, t, "body", d.body, { name: "email", value: "ana@example.com", add: "+ Add a field" }, touched),
      d.bodyKept ? null : hint(t, "Write a password as $NAME, such as $CUSTOMER_PASSWORD. Its value is set in Secrets and stays in this Mac's Keychain."),
    ]));
    out.push(part(t, "sign-part-2", 2, "Take this from the answer", [
      pairs(view, t, "take", d.take, { name: "token", value: "body.token", add: "+ Add a value" }, touched),
      hint(t, "Where it is: body.<name>, header.<name> or cookie.<name>."),
    ]));
    out.push(part(t, "sign-part-3", 3, "Send it with every API request", [
      pairs(view, t, "send", d.send, { name: "Authorization", value: "Bearer {token}", add: "+ Add a header" }, touched),
      hint(t, `{${d.take.find((x) => String(x[0] ?? "").trim())?.[0].trim() ?? "token"}} is the value taken above.`),
    ]));
    out.push(...uiLogin(view, t, e, touched, false));
  } else if (d.kind === "header") {
    out.push(part(t, "sign-part-1", null, "An API key or a token you already have, sent with every API request", [
      pairs(view, t, "send", d.send, { name: "X-Api-Key", value: "$DELIVERY_KEY", add: "+ Add a header" }, touched),
      hint(t, "Write a key as $NAME. Its value is set in Secrets and stays in this Mac's Keychain. No request is made to sign in."),
    ]));
    out.push(...uiLogin(view, t, e, touched, false));
  } else {
    out.push(part(t, "sign-part-1", null, "The login page itself, as a test case", uiLogin(view, t, e, touched, true)));
    out.push(hint(t, "Only UI cases can use a sign-in of this kind. Add a request or a header for API cases."));
  }
  return out;
}

/** The lines as they go in Git. */
function gitCard(t, e) {
  const lines = S.fileLines(e.d.name.trim(), S.toFile(e.d));
  return card(t, "sign-git").p(12).gap(7)
    .child(div().flex_none().text_size(12.5).font_semibold().child("What goes in Git"))
    .child(div().flex_none().font_family(mono()).text_size(11).text_color(t.dim).child(e.local ? "tests/config.local.yaml" : "tests/config.yaml"))
    .child(v_flex().id("sign-git-lines").flex_none().gap(2).px(10).py(9).rounded(8).bg(t.background).border_1().border_color(tint(t.foreground, "10")).font_family(mono()).text_size(11)
      .children(lines.map((l, i) => div().id(`sign-git-${i}`).whitespace_normal().text_color(l.secret ? t.ansi2 : i === 0 ? t.foreground : t.muted).child(l.text.replace(/^ +/, (m) => "\u00a0".repeat(m.length))))))
    .child(hint(t, e.local ? "This file is for this Mac only: Git ignores it." : "Only the name of a secret. The value itself stays in this Mac's Keychain."));
}

function editor(view, t, width, side) {
  const e = view.signDraft, d = e.d, s = e.isNew ? null : view.signNamed(e.from), ro = e.local;
  const touched = (cx) => { view.signErrors = null; cx.notify(); };
  const env = view.environment(), used = s?.cases.length ?? 0, dirty = view.signDirty();
  const at = view.signs.sign_ins.findIndex((x) => x.name === e.from);
  const fixed = !e.isNew && used > 0;
  const head = h_flex().flex_none().gap(10).items_center().flex_wrap()
    .when(view.narrowSigns, (x) => x.child(button(view, t, "sign-back", "‹ Sign-ins", (cx) => view.pickSign(null, cx), { height: 26 })))
    .child(tile(t, S.cap(d.name.trim() || "?").charAt(0), colorOf(t, at < 0 ? view.signs.sign_ins.length : at)))
    .child(ro || fixed ? div().min_w(0).truncate().text_size(15).font_semibold().when(fixed, (y) => y.tooltip(`${S.casesWord(used)} name it, so the name stays`)).child(S.cap(d.name))
      : view.fields.box(t, "sign-name", d.name, (v, cx) => { d.name = v; touched(cx); }, { placeholder: "customer", width: 190, size: 13 }))
    .child(div().flex_1().min_w(10))
    .when(Boolean(env), (x) => x.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`On ${S.cap(env.name)}`)));
  const body = [head];
  if (ro) body.push(div().flex_none().whitespace_normal().text_size(11.5).text_color(t.ansi3).child("This sign-in is written in tests/config.local.yaml, for this Mac only. Change it in that file."));
  else {
    if (s?.local) body.push(div().flex_none().whitespace_normal().text_size(11.5).text_color(t.muted).child("On this Mac, tests/config.local.yaml changes this sign-in. Below is what the team's file says."));
    body.push(h_flex().flex_none().child(segments(view, t, "sign-kind", S.KINDS, d.kind, (k, cx) => { d.kind = k; if (k === "case") e.ui = true; touched(cx); })));
    body.push(...form(view, t, e, touched));
  }
  if (view.signErrors?.length) body.push(v_flex().id("sign-errors").flex_none().gap(3).px(12).py(9).rounded(8).bg(tint(t.ansi1, "14"))
    .children(view.signErrors.map((l, i) => div().id(`sign-error-${i}`).whitespace_normal().text_size(12).child(l))));
  if (view.signNote?.length) body.push(v_flex().id("sign-note").flex_none().gap(3).px(12).py(9).rounded(8).bg(tint(t.ansi3, "14"))
    .children(view.signNote.map((l, i) => div().id(`sign-note-${i}`).whitespace_normal().text_size(12).text_color(i ? t.muted : t.foreground).child(l))));
  const took = view.signTook;
  if (took) body.push(h_flex().id("sign-took").flex_none().gap(9).px(12).py(8).items_center().rounded(8).bg(tint(t.foreground, "0c"))
    .child(div().flex_1().min_w(0).whitespace_normal().text_size(12).child(`${took.id} signs in as nobody now.`))
    .child(button(view, t, "sign-took-undo", "Undo", (cx) => view.undoDropSign(cx), { height: 24, disabled: Boolean(view.signBusy) })));
  // With the list out of sight, the cases of the sign-in come below the form.
  if (view.narrowSigns && s) body.push(div().flex_none().text_size(12.5).font_semibold().child(`Cases that sign in as ${S.cap(s.name)}`), casesUnder(view, t, s, 0));
  // Without room beside the form, the lines for Git come below it.
  if (!side) body.push(gitCard(t, e));
  const foot = h_flex().flex_none().min_h(44).px(16).py(8).gap(8).items_center().flex_wrap().border_t(1).border_color(t.border)
    .child(div().flex_1().min_w(60).truncate().text_size(11.5).text_color(t.muted).child(e.isNew ? "A new sign-in" : `Used by ${S.casesWord(used)}`))
    .when(!ro && !e.isNew && !dirty, (x) => x
      .child(button(view, t, "sign-duplicate", "Duplicate", (cx) => view.duplicateSign(cx), { height: 26 }))
      .child(button(view, t, "sign-remove", "Delete", (cx) => view.askRemoveSign(cx), { kind: "danger", height: 26, disabled: used > 0, tooltip: used ? `${S.casesWord(used)} use it. Choose another sign-in for them first.` : "" }))
      .child(div().flex_none().text_size(11.5).text_color(t.muted).child("Saved")))
    .when(!ro && (dirty || e.isNew), (x) => x
      .child(button(view, t, "sign-discard", e.isNew ? "Cancel" : "Discard", (cx) => view.discardSign(cx), { height: 26 }))
      .child(button(view, t, "sign-save", view.savingSign ? "Saving…" : "Save", (cx) => view.saveSign(cx), { kind: "primary", height: 26, disabled: Boolean(view.savingSign) })));
  const main = v_flex().flex_1().min_w(0).h_full().min_h(0)
    .child(v_flex().id("sign-editor").flex_1().min_h(0).overflow_y_scroll().px(16).py(14).gap(12).children(body))
    .child(foot);
  if (!side) return main;
  return h_flex().flex_1().min_w(0).h_full().min_h(0)
    .child(main)
    .child(v_flex().id("sign-side").w(Math.round(Math.min(340, Math.max(280, width * 0.3)))).flex_none().h_full().min_h(0).overflow_y_scroll().border_l(1).border_color(t.border).px(14).py(14).gap(12)
      .child(gitCard(t, e)));
}

/** No sign-in yet: what one is for. */
function empty(view, t) {
  return v_flex().id("signins-empty").flex_1().min_h(0).overflow_y_scroll().items_center().justify_center().p(20)
    .child(card(t, "signins-first").w_full().max_w(460).p(18).gap(10)
      .child(div().text_size(15).font_semibold().child("Who are the tests signed in as?"))
      .child(div().whitespace_normal().text_size(12.5).text_color(t.muted).child("For everything behind a login. Set a sign-in up once, then a case only says who it is signed in as. k6 and Playwright both use it."))
      .child(div().whitespace_normal().text_size(12.5).child("One sign-in is shared by as many cases as you add to it: a run signs in once, and all of them start from it."))
      .child(h_flex().gap(8).justify_end().child(button(view, t, "signins-new", "New sign-in", (cx) => view.newSign(cx), { kind: "primary" }))));
}

export function signInsPage(view, t, size) {
  const signs = view.signs;
  const middle = (words, color) => v_flex().flex_1().items_center().justify_center().p(20).child(div().max_w(460).whitespace_normal().text_size(12).text_color(color ?? t.dim).child(words));
  if (!signs) return middle(view.signError ?? "Reading the sign-ins…", view.signError ? t.ansi1 : null);
  const list = signs.sign_ins, e = view.signDraft;
  const narrow = view.narrowSigns = size.width < 760;
  if (!list.length && !e) return empty(view, t);
  const listWidth = narrow ? size.width : size.width >= 1100 ? 300 : size.width >= 900 ? 270 : 230;
  const nobody = signs.nobody.length;
  const column = v_flex().w(listWidth).flex_none().h_full().min_h(0).when(!narrow, (x) => x.border_r(1).border_color(t.border))
    .child(v_flex().id("signins-list").flex_1().min_h(0).overflow_y_scroll().px(10).py(12).gap(2)
      .child(div().flex_none().px(10).pb(6).text_size(11.5).text_color(t.muted).child("Who the tests can be"))
      .children(list.flatMap((s, i) => {
        const on = !narrow && e?.from === s.name && !e.isNew;
        return on ? [signRow(view, t, s, i, true), casesUnder(view, t, s)] : [signRow(view, t, s, i, false)];
      }))
      .when(Boolean(e?.isNew) && !narrow, (x) => x.child(h_flex().id("sign-row-new").flex_none().gap(10).px(10).py(8).items_center().rounded(8).bg(tint(t.accent, "14"))
        .child(tile(t, S.cap(e.d.name.trim() || "?").charAt(0), colorOf(t, list.length)))
        .child(v_flex().flex_1().min_w(0).gap(1).child(div().truncate().text_size(12.5).font_medium().child(S.cap(e.d.name.trim() || "New sign-in"))).child(div().truncate().text_size(11).text_color(t.muted).child("Not saved yet")))))
      .child(h_flex().id("sign-row-nobody").flex_none().gap(10).px(10).py(8).items_center().tooltip("Cases that sign in as nobody. Add one to a sign-in with \"+ Add a case\", or in the case itself.")
        .child(tile(t, "–", t.dim))
        .child(v_flex().flex_1().min_w(0).gap(1).child(div().truncate().text_size(12.5).text_color(t.muted).child("Nobody")).child(div().truncate().text_size(11).text_color(t.dim).child(`No sign-in  ·  ${S.casesWord(nobody)}`)))))
    .child(h_flex().flex_none().min_h(44).px(12).py(8).items_center().border_t(1).border_color(t.border)
      .child(button(view, t, "signins-add", "+  New sign-in", (cx) => view.newSign(cx), { kind: "link", height: 24 })));
  if (narrow) return e ? editor(view, t, size.width, false) : column;
  const room = size.width - listWidth;
  return h_flex().id("tests-signins").flex_1().min_w(0).min_h(0)
    .child(column)
    .child(e ? editor(view, t, room, room >= 760)
      : v_flex().flex_1().items_center().justify_center().child(div().text_size(12).text_color(t.dim).child("Press a sign-in to edit it.")));
}

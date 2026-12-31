// The windows of Secrets, each over the tab: set or replace a value, remove, a new secret, "ask me", and how safe a
// value is. A value is only ever in a SecretField, which is wiped when its window closes.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import * as api from "./api.js";
import { button, choice, mono, segments, tint } from "./ui.js";
import { afterSave, andList, cap, casesOf, day, many, nameProblem, trimLineEnds } from "./secret-model.js";

const title = (s) => div().flex_none().text_size(14).font_semibold().whitespace_normal().child(s);
const text = (t, s, color) => div().flex_none().text_size(12).text_color(color ?? t.muted).whitespace_normal().child(s);
const label = (t, s, body) => v_flex().flex_none().gap(4).child(div().text_size(11.5).text_color(t.muted).child(s)).child(body);
const buttons = (items) => h_flex().flex_none().gap(8).justify_end().flex_wrap().children(items.filter(Boolean));
const head = (view, t, words) => h_flex().flex_none().gap(8).items_center().child(title(words).flex_1().min_w(0))
  .child(view.tap("close", div().id("secret-close").size(24).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer().bg(tint(t.foreground, "0f")).hover((s) => s.bg(t.hover)).text_size(12).text_color(t.muted).child("✕"), (cx) => view.closeDialog(cx)));
const box = (t, color, s) => h_flex().flex_none().gap(9).px(11).py(9).rounded(8).bg(tint(color, "18")).items_center().text_size(12)
  .child(div().size(7).flex_none().rounded(4).bg(color)).child(div().flex_1().min_w(0).whitespace_normal().child(s));
export const code = (t, lines) => v_flex().flex_none().px(10).py(8).rounded(8).bg(t.background).font_family(mono()).text_size(11.5)
  .children(lines.map((l, i) => div().id(`line-${i}`).px(4).rounded(3).whitespace_normal().when(Boolean(l.mark), (x) => x.bg(tint(l.mark, "22")).text_color(l.mark)).child(l.text || " ")));

const forWords = (env) => (env ? `for ${env}` : "for all environments");

const environments = (view, t, s) => label(t, "For", h_flex().flex_wrap().child(segments(view, t, "secret-env",
  [["", "All environments"], ...(view.secrets?.environments ?? []).map((e) => [e, cap(e)])], s.env ?? "", (k, cx) => { s.env = k || null; cx.notify(); })));
const keptIn = (view, t) => h_flex().flex_none().gap(8).text_size(12).child(div().text_color(t.muted).child("Kept in")).child(div().flex_1().min_w(0).whitespace_normal().child(`This Mac's Keychain, for ${view.data.project}`));

/** Opens a window that holds a field: closing it, in any way, forgets the value. */
function open(view, field, spec, cx) {
  view.openDialog({ ...spec, onClose: (cx) => field?.wipe(cx) }, cx);
  if (field) cx.timer.after(60, () => field.focus());
}

export function setWindow(view, name, how, cx) {
  const s = { name, env: how.env ?? null, phase: "edit", error: null };
  const submit = (cx) => cx.spawn(async (cx) => { await view.saveSecret(s, cx); });
  s.field = view.secretField({ placeholder: how.replace ? "Type or paste the new value" : "Type or paste the value", submit });
  open(view, s.field, { width: 380, body: (t) => (s.phase === "saved" ? saved(view, t, s, how) : entry(view, t, s, how, submit)) }, cx);
}

function entry(view, t, s, how, submit) {
  const ready = trimLineEnds(s.field.value) !== "" && !s.field.broken && s.phase !== "saving";
  const words = s.phase === "saving" ? "Saving…" : s.error ? "Try again" : how.replace ? "Replace" : "Save";
  return [
    head(view, t, how.replace ? "Replace the value" : "Set a value"),
    label(t, "Name", h_flex().h(30).px(10).gap(8).items_center().rounded(7).border_1().border_color(t.border).child(div().flex_1().min_w(0).truncate().font_family(mono()).text_size(12).child(s.name)).child(div().flex_none().text_size(11).text_color(t.dim).child("from the files"))),
    label(t, "Value", s.field.draw(view, t)),
    environments(view, t, s),
    keptIn(view, t),
    how.replace ? text(t, `${how.setAt ? `Set on ${day(how.setAt)}. ` : ""}The old value is never shown. Saving writes over it.`, t.dim)
      : s.field.value && !s.error ? text(t, "Paste works. While \"Hold to show\" is held, the letters show in the field, only here on your screen.", t.dim) : null,
    s.field.broken ? box(t, t.ansi1, "What you pasted has line breaks. A value with line breaks cannot be kept.") : null,
    s.error ? box(t, t.ansi1, s.error) : null,
    buttons([button(view, t, "cancel", "Cancel", (cx) => view.closeDialog(cx)), button(view, t, "secret-save", words, submit, { kind: "primary", disabled: !ready })]),
  ].filter(Boolean);
}

function saved(view, t, s, how) {
  const env = view.environment()?.name;
  const r = afterSave(view.secrets?.names ?? [], s.name, env);
  const done = button(view, t, "done", how.from === "run" ? "Back to the run" : "Done", (cx) => view.closeDialog(cx));
  if (how.from === "run") {
    const waited = view.waitedFor(s.name);
    return [
      head(view, t, "Saved"),
      text(t, `${s.name} is set`, t.foreground).font_semibold(),
      text(t, waited.length > 1 ? `${waited[0]} and ${many(waited.length - 1, "more case")} were waiting for it.` : `${waited[0] ?? "A case"} was waiting for it.`),
      view.missingHere().length ? box(t, t.ansi3, `${andList(view.missingHere().map((n) => n.name))} ${view.missingHere().length === 1 ? "is" : "are"} still not set for ${env}.`) : null,
      buttons([done, button(view, t, "run-again-after", "Run again", (cx) => { view.closeDialog(cx); view.rerun("again", cx); }, { kind: "primary", disabled: Boolean(view.running) || Boolean(view.rerunOff("again")) })]),
    ].filter(Boolean);
  }
  const features = view.data.features.filter((f) => view.data.cases.some((c) => c.file === f.file && casesOf(r.next ? [r.next] : []).includes(c.id))).map((f) => f.feature);
  const wait = r.next && r.still ? `${r.still} in ${andList(features)} still wait${r.still === 1 ? "s" : ""} for ${r.next.name}.` : "";
  return [
    head(view, t, "Saved"),
    h_flex().flex_none().gap(8).items_center().child(div().text_color(t.ansi2).child("✓")).child(div().flex_1().min_w(0).whitespace_normal().text_size(13).font_semibold().child(`${s.name} is set`)),
    text(t, `In the Keychain, ${forWords(s.env)}. It cannot be read back here, only replaced.`),
    r.can || wait ? box(t, wait ? t.ansi3 : t.ansi2, [r.can ? `${many(r.can, "case")} can run now.` : "", wait].filter(Boolean).join(" ")) : null,
    buttons([done, r.next ? button(view, t, "set-next", `Set ${r.next.name}`, (cx) => view.openSet(r.next.name, {}, cx), { kind: "primary" }) : null]),
  ].filter(Boolean);
}

export function askDelete(view, name, env, cx) {
  const n = view.secretNamed(name);
  const used = n?.cases.length ?? 0;
  const last = (n?.entries.length ?? 0) <= 1;
  view.openDialog({
    width: 380,
    body: (t) => [
      title(`Remove ${name}?`),
      text(t, used ? `${many(used, "case")} use${used === 1 ? "s" : ""} it${last ? ` and will not run until it is set again` : ""}. The files keep the name $${name}.` : "No file uses it."),
      text(t, `The value${env ? ` for ${env}` : ""} is deleted from this Mac's Keychain. This cannot be undone.`),
      buttons([button(view, t, "cancel", "Keep it", (cx) => view.closeDialog(cx)), button(view, t, "do-remove-secret", "Remove", (cx) => { view.closeDialog(cx); view.secretCommand("remove", { name, env }, cx); }, { kind: "danger" })]),
    ],
  }, cx);
}

export function askAllow(view, plan, allow, cx) {
  view.openDialog({
    width: 440,
    body: (t) => [
      title(`Use a secret on ${cap(plan.environment)}?`),
      text(t, `${plan.what ? `Run "${plan.what}"` : `This run of ${many(plan.total, "case")}`} wants ${andList(plan.names)}.`),
      buttons([button(view, t, "do-not-run", "Do not run", (cx) => view.closeDialog(cx)), button(view, t, "allow-run", "Allow this run", (cx) => { view.closeDialog(cx); cx.spawn(async (cx) => { await allow(cx); }); }, { kind: "primary" })]),
    ],
  }, cx);
}

const SAFE = ["the files of the project, and so not in Git", "results and output, also what is sent to an agent or an issue", "the screen (unless you hold Show) or anything Tests tells an agent"];
const REACH = [
  "A program that runs with your account may ask the Keychain for it. An AI agent in your terminal is such a program.",
  "A test script gets the value when it runs. It could print or send it in a form Tests does not know.",
  "Pictures are not covered: a page that shows the value shows it in a screenshot or video.",
];
const point = (t, mark, color, s) => h_flex().flex_none().gap(8).items_start().text_size(12).child(div().w(12).flex_none().text_color(color).child(mark)).child(div().flex_1().min_w(0).whitespace_normal().child(s));

function toggle(view, t, id, name, note, key) {
  const on = view.secrets?.ask?.[key] === true;
  return h_flex().flex_none().gap(10).items_center()
    .child(v_flex().flex_1().min_w(0).child(div().text_size(12).child(name)).child(div().text_size(11).text_color(t.dim).child(note)))
    .child(view.tap(id, div().id(id).w(30).h(17).p(2).flex_none().flex().rounded(9).cursor_pointer().bg(on ? t.accent : tint(t.foreground, "30")).when(on, (x) => x.justify_end())
      .child(div().size(13).rounded(7).bg(t.background)), (cx) => view.setAsk(key, !on, cx)));
}

export function safeWindow(view, cx) {
  view.openDialog({
    width: 480,
    body: (t) => [v_flex().id("safe").min_h(0).overflow_y_scroll().gap(10).children([
      head(view, t, "How safe is a value?"),
      text(t, "The value is not in", t.dim),
      ...SAFE.map((s) => point(t, "✓", t.ansi2, s)),
      text(t, "It can still be reached", t.dim).pt(6).border_t(1).border_color(t.border),
      ...REACH.map((s) => point(t, "!", t.ansi3, s)),
      text(t, "Ask me before each run that uses it", t.foreground).pt(6).border_t(1).border_color(t.border).font_semibold(),
      text(t, "Herdr asks you first. It stops a run from starting without you. It does not stop a program that asks the Keychain itself, or one that changes this setting."),
      toggle(view, t, "ask-local", "Local", "Off at first", "local"),
      toggle(view, t, "ask-others", "Staging and others", "Suggested", "others"),
      box(t, t.accent, "Use test accounts and test keys, never real ones."),
    ])],
  }, cx);
}

// ---------------------------------------------------------------- a new secret

export function newWindow(view, cx) {
  const s = { step: 1, name: "", env: null, phase: "edit", error: null, kind: null, id: null, field: null, key: "", preview: null, asked: "" };
  const existing = () => (view.secrets?.names ?? []).map((n) => n.name);
  const next = (cx) => {
    if (!s.name || nameProblem(s.name, existing())) return;
    cx.spawn(async (cx) => { if (await view.saveSecret(s, cx)) { s.step = 2; pick(view, s, view.data.sign_ins.length ? "password" : "data", cx); } });
  };
  s.field = view.secretField({ submit: next });
  view.fields.release("secret-name");
  view.fields.release("secret-key");
  open(view, s.field, { width: 400, body: (t) => (s.step === 1 ? stepName(view, t, s, existing(), next) : stepWhere(view, t, s)) }, cx);
}

function stepName(view, t, s, existing, next) {
  const bad = s.phase === "edit" ? nameProblem(s.name, existing) : null;
  const ready = s.name !== "" && !bad && trimLineEnds(s.field.value) !== "" && !s.field.broken && s.phase === "edit";
  const color = bad ? (bad.tone === "warn" ? t.ansi3 : t.ansi1) : null;
  return [
    head(view, t, "New secret"),
    label(t, "Name", h_flex().when(Boolean(color), (x) => x.rounded(8).border_1().border_color(color)).child(view.fields.box(t, "secret-name", s.name, (v) => { s.name = v; }, { code: true, placeholder: "SUPPORT_PASSWORD", height: 30 }))),
    bad ? h_flex().flex_none().gap(8).text_size(11.5).child(div().flex_1().text_color(color).child(bad.words))
      .when(Boolean(bad.action), (x) => x.child(button(view, t, "secret-suggest", bad.action, (cx) => {
        if (bad.tone === "warn") return view.openSet(bad.name, { replace: Boolean(view.secretNamed(bad.name)?.entries.length) }, cx);
        s.name = bad.name;
        cx.notify();
      }, { kind: "link", height: 16 })))
      : text(t, "Capital letters, numbers and _. It cannot start with a number.", t.dim),
    label(t, "Value", s.field.draw(view, t)),
    environments(view, t, s),
    keptIn(view, t),
    s.field.broken ? box(t, t.ansi1, "What you pasted has line breaks. A value with line breaks cannot be kept.") : null,
    s.error ? box(t, t.ansi1, s.error) : null,
    buttons([button(view, t, "cancel", "Cancel", (cx) => view.closeDialog(cx)), button(view, t, "secret-save", s.phase === "saving" ? "Saving…" : "Save and choose where", next, { kind: "primary", disabled: !ready })]),
  ].filter(Boolean);
}

const KINDS = [["password", "A sign-in's password", "Writes tests/config.yaml"], ["header", "An API key in a header", "Sent with each request of a sign-in"], ["data", "A case's data", "Writes the case's file"]];

function pick(view, s, kind, cx) {
  s.kind = kind;
  s.id = kind === "data" ? view.draft?.id ?? view.data.cases[0]?.id ?? null : view.data.sign_ins[0] ?? null;
  s.key = kind === "header" ? "X-Api-Key" : kind === "data" ? s.name.toLowerCase() : "";
  view.fields.release("secret-key");
  preview(view, s, cx);
}

/** The exact lines, read again when what is chosen changes. */
function preview(view, s, cx) {
  const where = { kind: s.kind, id: s.id, field: s.key };
  const asked = JSON.stringify(where);
  s.asked = asked;
  s.preview = null;
  cx.notify();
  cx.spawn(async (cx) => {
    let r;
    try { r = await api.secrets(view.folder, "use", { name: s.name, where }); } catch (e) { r = { ok: false, message: String(e?.message ?? e) }; }
    if (s.asked === asked) { s.preview = r; cx.notify(); }
  });
}

function stepWhere(view, t, s) {
  const p = s.preview;
  const ids = s.kind === "data" ? view.data.cases.map((c) => c.id) : view.data.sign_ins;
  const names = (id) => (s.kind === "data" ? `${id} ${view.data.cases.find((c) => c.id === id)?.title ?? ""}` : cap(id));
  const menu = (ev, cx) => view.openMenu(ev, ids.map((id) => ({ label: names(id), checked: id === s.id, run: (cx) => { s.id = id; preview(view, s, cx); } })), cx, 300);
  const add = (cx) => cx.spawn(async (cx) => {
    const r = await api.secrets(view.folder, "use", { name: s.name, where: { kind: s.kind, id: s.id, field: s.key }, dry: false, seen: p.seen });
    if (!r.ok) { s.preview = r; return cx.notify(); }
    view.closeDialog(cx);
    view.runMessage = { ok: true, title: `$${s.name} is written into ${r.file}.`, lines: [] };
    await view.load(cx);
    await view.loadSecrets(cx);
  });
  return [
    v_flex().id("where").min_h(0).overflow_y_scroll().gap(10).children([
      head(view, t, `Use $${s.name} in`),
      ...KINDS.map(([kind, words, note]) => view.tap(`use-${kind}`, h_flex().id(`use-${kind}`).flex_none().gap(10).px(10).py(7).items_center().rounded(8).cursor_pointer()
        .when(s.kind === kind, (x) => x.bg(tint(t.foreground, "10"))).hover((x) => x.bg(t.hover))
        .child(div().size(13).flex_none().rounded(7).border_1().border_color(s.kind === kind ? t.accent : t.dim).flex().items_center().justify_center().when(s.kind === kind, (x) => x.child(div().size(7).rounded(4).bg(t.accent))))
        .child(v_flex().flex_1().min_w(0).child(div().text_size(12).child(words)).child(div().text_size(11).text_color(t.dim).child(note))), (cx) => pick(view, s, kind, cx))),
      label(t, s.kind === "data" ? "Case" : "Sign-in", ids.length ? h_flex().child(choice(view, t, "use-target", s.id ? names(s.id) : "Choose…", menu)) : text(t, s.kind === "data" ? "There is no case yet." : "tests/config.yaml has no sign-in yet.")),
      s.kind === "password" ? null : label(t, s.kind === "header" ? "Header" : "Name in the data", h_flex().child(view.fields.box(t, "secret-key", s.key, (v) => { s.key = v; }, { code: true }))),
      s.kind !== "password" && JSON.stringify({ kind: s.kind, id: s.id, field: s.key }) !== s.asked ? h_flex().child(button(view, t, "use-show", "Show the lines", (cx) => preview(view, s, cx), { kind: "link", height: 20 })) : null,
      p?.ok && !p.manual ? text(t, p.file, t.dim).font_family(mono()) : null,
      p?.ok && !p.manual ? code(t, p.lines.map((l) => ({ text: l.text, mark: l.added ? t.ansi2 : null }))) : null,
      p?.manual ? text(t, `This cannot be written for you here. Paste this line into ${p.file}, under ${p.under}`) : null,
      p?.manual ? code(t, [{ text: p.manual }]) : null,
      p?.manual ? h_flex().child(button(view, t, "use-copy", "Copy the line", (cx) => cx.write_to_clipboard(p.manual), { kind: "link", height: 20 })) : null,
      p && !p.ok ? box(t, t.ansi1, p.message) : null,
      p?.ok && !p.manual ? text(t, "Only the name is written.", t.dim) : null,
    ].filter(Boolean)),
    buttons([button(view, t, "not-now", "Not now", (cx) => view.closeDialog(cx)),
      button(view, t, "use-add", "Add to the file", add, { kind: "primary", disabled: !p?.ok || Boolean(p.manual) || JSON.stringify({ kind: s.kind, id: s.id, field: s.key }) !== s.asked })]),
  ];
}

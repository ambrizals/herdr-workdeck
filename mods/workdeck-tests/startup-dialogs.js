// The windows of Startup, each over the tab: the question before a command of the project runs for the first time or
// after it changed, the commands found in the project, and removing a step.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { button, mono, tint } from "./ui.js";
import { andList, askLines, cap, plain } from "./startup-model.js";

const title = (s) => div().flex_none().text_size(14).font_semibold().whitespace_normal().child(s);
const text = (t, s, color) => div().flex_none().text_size(12).text_color(color ?? t.muted).whitespace_normal().child(s);
const buttons = (items) => h_flex().flex_none().gap(8).justify_end().flex_wrap().children(items.filter(Boolean));

/**
 * "Run these commands?": the commands as they are written, each with its folder. `then.allow` runs after the person
 * allowed them and it was remembered; `then.without` (when given) is "Run without startup".
 */
export function askStartup(view, { environment, steps }, then, cx) {
  const changed = steps.every((s) => s.was);
  const files = [...new Set(steps.map((s) => s.file ?? "tests/config.yaml"))];
  const s = { error: null, saving: false };
  const allow = (cx) => {
    if (s.saving) return;
    s.saving = true;
    s.error = null;
    cx.notify();
    cx.spawn(async (cx) => {
      const r = await view.allowSteps(environment, steps);
      s.saving = false;
      if (!r.ok) { s.error = r.message ?? "It could not be remembered. Nothing was started."; return cx.notify(); }
      view.closeDialog(cx);
      await then.allow(cx);
    });
  };
  view.openDialog({
    width: 480,
    body: (t) => [
      title(changed ? (steps.length === 1 ? "A command has changed" : "Commands have changed") : steps.length === 1 ? "Run this command?" : "Run these commands?"),
      text(t, changed ? `${andList(steps.map((x) => x.name))}, in ${andList(files)}. Nothing was started.` : `They come from this project's files and run on your Mac with your account, on ${cap(environment)}.`.replace(/^They come/, steps.length === 1 ? "It comes" : "They come").replace("and run on", steps.length === 1 ? "and runs on" : "and run on")),
      v_flex().id("ask-commands").flex_none().max_h(260).overflow_y_scroll().gap(8).px(12).py(10).rounded(8).bg(t.background).children(steps.map((step, i) => {
        const a = askLines(step);
        return v_flex().id(`ask-${i}`).flex_none().gap(2)
          .child(h_flex().gap(8).items_center().child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child(`${a.name}  ·  ${step.kind}`)).child(div().flex_none().max_w(180).truncate().font_family(mono()).text_size(11).text_color(t.dim).child(a.folder)))
          .children(a.lines.map((l, j) => div().id(`ask-${i}-${j}`).px(4).rounded(3).whitespace_normal().font_family(mono()).text_size(11.5)
            .when(l.sign === "-", (x) => x.bg(tint(t.ansi1, "1c")).text_color(t.ansi1)).when(l.sign === "+", (x) => x.bg(tint(t.ansi2, "1c")).text_color(t.ansi2))
            .child(`${l.sign ? `${l.sign} ` : ""}${l.text}`)));
      })),
      text(t, "Asked once, and again when a command changes.", t.dim),
      s.error ? text(t, s.error, t.ansi1) : null,
      buttons([
        then.without ? button(view, t, "ask-without", "Run without startup", (cx) => { view.closeDialog(cx); then.without(cx); }, { kind: "link" }) : null,
        button(view, t, "ask-not-now", "Not now", (cx) => view.closeDialog(cx)),
        button(view, t, "ask-allow", s.saving ? "Allowing…" : then.words ?? "Allow and run", allow, { kind: "primary", disabled: s.saving }),
      ]),
    ].filter(Boolean),
  }, cx);
}

/** "Found in this project": what to add. Nothing runs here. */
export function chooseFound(view, found, add, cx) {
  const on = new Set(found.filter((c) => c.suggested).map((c) => c.name));
  view.openDialog({
    width: 460,
    body: (t) => [
      title("Found in this project"),
      v_flex().id("found-list").flex_none().max_h(320).overflow_y_scroll().gap(4).children(found.map((c, i) => {
        const picked = on.has(c.name);
        return view.tap(`found-${i}`, h_flex().id(`found-${i}`).flex_none().gap(10).px(10).py(8).items_center().rounded(8).cursor_pointer().when(picked, (x) => x.bg(tint(t.accent, "12"))).hover((x) => x.bg(t.hover))
          .child(div().size(15).flex_none().flex().items_center().justify_center().rounded(4).border_1().border_color(picked ? t.accent : t.dim).when(picked, (x) => x.bg(t.accent).child(div().text_size(9.5).font_semibold().text_color(t.accent_foreground).child("✓"))))
          .child(div().w(96).flex_none().truncate().text_size(12.5).child(c.name))
          .child(v_flex().flex_1().min_w(0)
            .child(div().w_full().truncate().font_family(mono()).text_size(11.5).text_color(picked ? t.foreground : t.dim).child(plain(c.command)))
            .child(div().w_full().truncate().text_size(11).text_color(t.dim).child(c.source))),
        (cx) => { if (picked) on.delete(c.name); else on.add(c.name); cx.notify(); });
      })),
      text(t, "Nothing runs yet. They are written to tests/config.yaml, and you are asked before one runs.", t.dim),
      buttons([button(view, t, "found-back", "Back", (cx) => view.closeDialog(cx)),
        button(view, t, "found-add", `Add ${on.size}`, (cx) => { view.closeDialog(cx); add(found.filter((c) => on.has(c.name)), cx); }, { kind: "primary", disabled: !on.size })]),
    ],
  }, cx);
}

export function askRemoveStep(view, name, last, remove, cx) {
  view.openDialog({
    body: (t) => [
      title(`Remove ${name}?`),
      text(t, last ? "It is the last step. Without steps, a run tests what is already running, as before." : "It is taken out of tests/config.yaml. If Tests started it, it is stopped first."),
      buttons([button(view, t, "cancel", "Cancel", (cx) => view.closeDialog(cx)), button(view, t, "remove-step", "Remove", (cx) => { view.closeDialog(cx); remove(cx); }, { kind: "danger" })]),
    ],
  }, cx);
}

/** After the first steps were saved. */
export function savedForEveryone(view, canRun, cx) {
  view.openDialog({
    body: (t) => [
      title("Saved for everyone"),
      div().flex_none().font_family(mono()).text_size(11).text_color(t.dim).child("tests/config.yaml"),
      text(t, "The steps are in the project, so your team and your agents use the same ones. From now on Run starts them by itself. You are asked once before a command runs."),
      buttons([button(view, t, "saved-close", "Close", (cx) => view.closeDialog(cx)),
        button(view, t, "saved-try", "Try it without tests", (cx) => { view.closeDialog(cx); view.startSteps({}, cx); }, { kind: canRun ? "primary" : "plain" })]),
    ],
  }, cx);
}

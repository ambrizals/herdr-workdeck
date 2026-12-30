// Shown when the program this panel needs isn't ready: what is missing, the command, and the way to the setup check
// (mods/workdeck-setup-check), which runs it. Mods can't import from each other, so kube, branch-pr and branch-issue each have
// this same file.
import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, checking, openOverlay, readTextFile, settings, shared, theme } from "herdr";

const born = Date.now(), asked = {};
let there = null; // whether the setup check is installed

const open = (props, more = {}) => openOverlay({ mod: "workdeck-setup-check", props, kind: "window", frame: "none", at: { x: 320, y: 54 }, ...more });
// The setup check looks at this one program, so the command here is right for this computer.
function ask(id) {
  if (checking() || Date.now() - (asked[id] ?? 0) < 60000) return;
  asked[id] = Date.now();
  readTextFile(`${appHome()}/mods/workdeck-setup-check/mod.json`).then((s) => { there = s !== null; if (there) open({ need: id }); }, () => {});
}
/** Whether the program became ready after `since`: the panel tries again then. */
export function becameReady(id, since = born) { const d = shared("setup-check.done"); return d?.id === id && d.at > since ? d.at : 0; }

/** {id, tile, color, title, text, command: when the setup check doesn't know one, page, retry(cx)} */
export function Needs({ id, tile, color, title, text, command = null, page, retry }) {
  ask(id);
  const t = theme(), help = shared("setup-check")?.help?.[id], line = (help?.state !== "ready" && help?.command) || command;
  const button = (key, label, act, main) => h_flex().id(`needs-${id}-${key}`).h(28).px(12).flex_none().items_center().rounded(7).text_size(12).whitespace_nowrap().cursor_pointer().accessibility_label(label)
    .bg(main ? t.accent : t.raised).text_color(main ? t.accent_foreground : t.foreground).when(Boolean(main), (e) => e.font_medium()).hover((s) => (main ? s.opacity(0.88) : s.bg(t.hover)))
    .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => act(cx)).child(label);
  const run = there && line;
  return v_flex().id(`needs-${id}`).flex_1().min_h(0).px(20).gap(10).items_center().justify_center()
    .child(div().size(36).flex_none().flex().items_center().justify_center().rounded(9).bg(color).text_color("#ffffff").text_size(14).font_bold().child(tile))
    .child(div().text_size(14).font_semibold().text_center().text_color(t.foreground).child(title))
    .child(div().text_size(12).text_center().whitespace_normal().text_color(t.muted).child(text))
    .when(Boolean(line), (e) => e.child(h_flex().w_full().max_w(420).px(10).py(7).gap(8).items_center().rounded(7).bg(t.chrome).border_1().border_color(t.border).text_size(12)
      .child(div().flex_none().font_family(settings().font_family ?? "JetBrains Mono").text_color(t.dim).child("$"))
      .child(div().flex_1().min_w(0).whitespace_normal().font_family(settings().font_family ?? "JetBrains Mono").text_color(t.foreground).child(line))
      .child(button("copy", "Copy", (cx) => cx.write_to_clipboard(line)).h(22).px(9).text_size(11))))
    .child(h_flex().gap(8).pt(2).flex_wrap().justify_center()
      .when(Boolean(run), (e) => e.child(button("run", "Run in a terminal tab", () => open({ go: id, command: line }), true)))
      .when(!line, (e) => e.child(button("page", "Open the official page", (cx) => cx.open_url(page), true)))
      .when(Boolean(there), (e) => e.child(button("all", "See all checks", () => open({ id }))))
      .child(button("retry", "Try again", retry)));
}

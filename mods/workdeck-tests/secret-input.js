// The hidden field for a value. It is the app's own text field, drawn as a password, and it never holds the value:
// every letter in it is swapped for a stand-in as it arrives, so nothing that copies from it gets the value. The value
// is only in this object's memory until it is saved or the window closes.
import { div } from "gpui-kit";
import { h_flex, Input, InputState } from "gpui-base";
import { absorb, pastedText } from "./secret-model.js";
import { mono, tint } from "./ui.js";

export class SecretField {
  constructor({ placeholder = "Type or paste the value", submit, changed }) {
    this.map = new Map();
    this.value = "";
    this.shown = "";
    this.next = undefined;
    this.broken = false;
    this.peek = false;
    this.focused = false;
    this.placeholder = placeholder;
    this.told = changed ?? (() => {});
    this.state = InputState.new({ placeholder });
    this.state.set_masked(true);
    this.state.on("change", (_e, cx) => this.read(cx));
    this.state.on("submit", (_e, cx) => submit?.(cx));
    this.state.on("focus", (_e, cx) => { this.focused = true; cx.notify(); });
    this.state.on("blur", (_e, cx) => { this.focused = false; cx.notify(); });
  }

  read(cx) {
    if (!this.state) return;
    const text = this.state.value();
    if (text === this.shown) return;
    const at = this.state.selected_range?.()?.end ?? text.length;
    let r = absorb(text, this.map, this.next);
    if (r.added.length > 1) {
      const p = pastedText(r.added.join(""), cx.read_from_clipboard?.());
      if (p.text !== r.added.join("")) {
        const whole = [...text].map((c) => this.map.get(c) ?? c).join("").replace(r.added.join(""), () => p.text);
        this.map.clear();
        r = absorb(whole, this.map);
      }
      this.broken = p.broken;
    }
    if (r.value === "") this.broken = false;
    this.value = r.value;
    this.next = r.next;
    this.shown = r.shown; // before set_value: its change event must not count as typing
    if (r.shown !== text) {
      this.state.set_value(r.shown);
      const cursor = Math.min([...text.slice(0, at)].length, r.shown.length);
      this.state.set_selected_range?.({ start: cursor, end: cursor });
    }
    this.told(cx);
    cx.notify();
  }

  focus() { this.state?.focus(); }

  /** Forgets the value. With `cx`, the field itself is given back a moment later, when it is no longer drawn. */
  wipe(cx) {
    this.map.clear();
    this.value = "";
    this.shown = "";
    this.peek = false;
    if (!this.state) return;
    const state = this.state;
    this.state = null; // first: emptying it fires a change, which must find nothing to read
    state.set_value("");
    if (cx) cx.timer.after(200, () => state.release());
    else state.release();
  }

  /** The box: the dots, and "Hold to show", which shows the letters only while the button is held. */
  draw(view, t) {
    const hide = (cx) => { if (this.peek) { this.peek = false; cx.notify(); } };
    return h_flex().id("secret-value").flex_none().h(34).pl(8).pr(5).gap(8).items_center().rounded(7).border_1().border_color(this.focused || this.peek ? t.accent : t.border).bg(t.background)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(this.peek ? div().flex_1().min_w(0).truncate().px(12).font_family(mono()).text_size(12).child(this.value)
        : this.state ? Input.new(this.state).h_full().flex_1().min_w(0).text_size(12).text_color(t.foreground) : div().flex_1())
      .child(div().id("secret-peek").flex_none().h(22).px(8).flex().items_center().rounded(5).text_size(11).cursor_pointer()
        .bg(this.peek ? t.accent : tint(t.foreground, "14")).text_color(this.peek ? t.accent_foreground : t.muted).child("Hold to show")
        .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.peek = this.value !== ""; cx.notify(); })
        .on_mouse_up("left", (_e, cx) => hide(cx))
        .on_window_mouse_up("left", (_e, cx) => hide(cx)));
  }
}

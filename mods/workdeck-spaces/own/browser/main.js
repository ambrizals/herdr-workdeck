// Stands in for the Browser tab in a space's own window: the browser is one window, laid over the main one.
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { theme } from "herdr";
export default class BrowserElsewhere extends View {
  render() {
    const t = theme();
    return v_flex().size_full().items_center().justify_center().gap(6).bg(t.background).text_size(13).text_color(t.foreground)
      .child("This page is in the main window")
      .child(div().text_size(12).text_color(t.dim).child("Browser pages can't be shown in a space's own window yet."));
  }
}

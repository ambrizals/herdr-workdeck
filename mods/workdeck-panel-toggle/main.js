// An empty gap in the desk's color, beside the main window and the right panel.
import { View, div } from "gpui-kit";
import { theme } from "herdr";

export default class Gap extends View {
  render() { const t = theme(); return div().id("panel-gap").size_full().bg(t.canvas ?? t.chrome); }
}

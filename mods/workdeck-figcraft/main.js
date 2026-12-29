import { View, div } from "gpui-kit";
import { run } from "herdr";
// Nothing to look at here: FigCraft is a page of the Browser tab, opened by the top bar (workdeck-topbar.designs).
export default class FigCraft extends View {
  init() { run("workdeck-topbar.designs"); }
  render() { return div(); }
}

// How the checks of the branch's pull request stand, beside "PRs" in the top bar: they run, how many failed, or all
// passed. branch-pr keeps it in shared state (`branch-pr.checks`), also while its panel is closed.
import { div, svg } from "gpui-kit";
import { shared } from "herdr";

// { space, number, kind: "running" | "failure" | "success", failed }, or null when it is another space's.
export function checksOf(space) {
  const c = shared("branch-pr.checks");
  return c && c.space === space ? c : null;
}

export function checksMark(t, { number, kind, failed }) {
  const say = { running: "Checks are running", success: "All checks passed", failure: `${failed} ${failed === 1 ? "check" : "checks"} failed` }[kind];
  const el = div().id("pr-checks-mark").flex_none().h(16).min_w(16).rounded(8).flex().items_center().justify_center().tooltip(`#${number}: ${say}`);
  if (kind === "running") return el.child(svg("mods/workspace-chrome/spinner.svg").size(13).text_color(t.ansi3).spin(1100));
  if (kind === "success") return el.bg(`${t.ansi2.slice(0, 7)}2e`).text_color(t.ansi2).child(svg("mods/workspace-chrome/check.svg").size(10));
  return el.px(5).text_size(10.5).font_bold().bg(`${t.ansi1.slice(0, 7)}2e`).text_color(t.ansi1).child(String(failed));
}

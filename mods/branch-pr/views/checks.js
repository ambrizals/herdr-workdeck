// The Checks tab: how all checks stand, then each workflow with its jobs, the step under way or the one that
// failed, and handing a failure to an agent. A click on a job opens its steps and its log in a window
// (openRun() in github/live.js). It is kept up to date by github/live.js.
import { div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { theme } from "herdr";
import { checkGroups, checkStatus, checkSummary, elapsed, jobIdOf, timeAgo } from "../github/model.js";
import { TEXT, Chevron, Icon, Message, TextButton } from "./ui.js";

const COLORS = { failure: "ansi1", running: "ansi3", pending: "ansi3", success: "ansi2", skipped: "dim" };
const faded = (color, share) => `${color.slice(0, 7)}${share}`;
const since = (start) => elapsed(start, new Date().toISOString());

export const checksMethods = {
  checkIcon(status, t, size = 14) {
    return Icon(`check-${status.kind}`, size)
      .text_color(t[status.color])
      .accessibility_label(status.label)
      .when(status.kind === "running", (el) => el.spin(1400));
  },

  checksView(pr) {
    const t = theme();
    const root = v_flex().id("pr-checks-workflows").min_w(0).p(4).gap(10);
    if (pr.checksError) root.child(Message(pr.checksError, true));
    const checks = pr.checks ?? [];
    if (!checks.length && !pr.checksError) return root.child(Message("No checks reported."));
    root.child(this.checksSummary(checks, t));
    for (const group of checkGroups(checks)) root.child(this.workflowCard(group, checks.length, t));
    return root;
  },

  // One line on all of them, a bar with a part for each, and whether this is live.
  checksSummary(checks, t) {
    const { counts } = checkSummary(checks);
    const running = counts.running + counts.pending;
    const words = [
      counts.failure && `${counts.failure} failed`,
      counts.running && `${counts.running} running`,
      counts.pending && `${counts.pending} waiting`,
    ].filter(Boolean);
    const passed = [counts.success && `${counts.success} passed`, counts.skipped && `${counts.skipped} skipped`].filter(Boolean);
    const starts = checks.map((c) => Date.parse(c.startedAt)).filter((x) => x > 0);
    const ends = checks.map((c) => Date.parse(c.completedAt)).filter((x) => x > 0);
    // A check that was run again much later says nothing about how long they take.
    const until = running || !ends.length ? Date.now() : Math.max(...ends);
    const took = starts.length && until - Math.min(...starts) < 3 * 3600000 ? elapsed(Math.min(...starts), until) : "";
    const parts = ["success", "failure", "running", "pending", "skipped"].filter((k) => counts[k]);
    return v_flex()
      .id("pr-checks-summary")
      .flex_none()
      .p(12)
      .gap(8)
      .rounded(10)
      .border_1()
      .border_color(t.border)
      .bg(t.raised)
      .child(
        h_flex()
          .gap(8)
          .items_center()
          .child(div().flex_1().min_w(0).truncate().font_semibold().child(words.join(", ") || "All checks passed"))
          .when(this.pr?.state === "OPEN", (el) => el.child(this.liveBadge(running, t))),
      )
      .child(
        h_flex()
          .h(5)
          .gap(3)
          .children(
            parts.map((k) =>
              div().h(5).rounded(3).flex_basis(0).flex_grow(counts[k]).bg(k === "pending" || k === "skipped" ? faded(t.dim, "80") : t[COLORS[k]]),
            ),
          ),
      )
      .child(
        h_flex()
          .gap(8)
          .text_size(TEXT.caption)
          .text_color(t.dim)
          .child(div().flex_1().min_w(0).truncate().child(passed.join(" · ") || "None passed yet"))
          .child(took),
      );
  },

  liveBadge(running, t) {
    if (this.liveError)
      return h_flex()
        .flex_none()
        .gap(4)
        .items_center()
        .text_size(TEXT.caption)
        .text_color(t.ansi1)
        .tooltip(this.liveError)
        .child(`Not live${this.liveOkAt ? ` · ${timeAgo(this.liveOkAt)}` : ""}`)
        .child(TextButton({ id: "pr-live-again", label: "Try again", onClick: (cx) => this.readChecks(this.pr, cx) }));
    const s = Math.max(0, Math.round((Date.now() - (this.liveOkAt ?? this.lastUpdated ?? Date.now())) / 1000));
    return h_flex()
      .flex_none()
      .h(18)
      .px(7)
      .gap(5)
      .items_center()
      .rounded(9)
      .bg(faded(t.accent, "1f"))
      .text_size(TEXT.caption)
      .font_medium()
      .text_color(t.accent)
      .tooltip(running ? "Asks GitHub every 5 seconds while checks run" : "Asks GitHub every 20 seconds while this panel is open")
      .child(div().size(6).rounded(3).bg(t.accent))
      .child(running ? `Live · ${s < 2 ? "now" : `${s}s ago`}` : "Live");
  },

  workflowCard(group, total, t) {
    const summary = checkSummary(group.checks.map((x) => x.check));
    const calm = !summary.counts.failure && !summary.counts.running && !summary.counts.pending;
    // Many checks: those that are done and fine start folded.
    const open = this.workflowOpen[group.key] ?? !(calm && total > 12);
    const card = v_flex()
      .flex_none()
      .p(3)
      .gap(1)
      .rounded(10)
      .border_1()
      .border_color(t.border)
      .child(
        h_flex()
          .id(`workflow-toggle-${group.key}`)
          .h(30)
          .pl(5)
          .pr(4)
          .gap(6)
          .items_center()
          .rounded(8)
          .cursor_pointer()
          .hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => {
            this.workflowOpen[group.key] = !open;
            this.rememberDetail();
            cx.notify();
          })
          .child(Chevron(open))
          .when(!open, (el) => el.child(this.checkIcon(summary.status, t)))
          .child(div().flex_1().min_w(0).truncate().text_size(TEXT.small).font_semibold().child(group.name))
          .when(!open, (el) => el.child(div().text_size(TEXT.caption).text_color(t.dim).child(String(group.checks.length))))
          .when(Boolean(group.run), (el) =>
            el.child(
              TextButton({
                id: `run-open-${group.key}`,
                label: "Open run",
                onClick: (cx) => this.openRun({ ...group.checks[0].check, detailsUrl: `/actions/runs/${group.run}` }, cx),
              }).text_color(t.accent),
            ),
          ),
      );
    if (open) for (const item of group.checks) card.child(this.checkRow(group, item, t));
    return card;
  },

  // What a job is doing now, or where it stopped.
  jobLine(group, check, state) {
    if (state.kind !== "running" && state.kind !== "failure") return null;
    const id = jobIdOf(check);
    const job = (this.jobs[group.run]?.jobs ?? []).find((j) => (id ? String(j.id) === id : j.name === check.name));
    const steps = job?.steps ?? [];
    const at = steps.find((s) => checkStatus(s).kind === state.kind);
    if (!at) return null;
    return state.kind === "failure" ? `Failed at: ${at.name}` : `Step ${steps.indexOf(at) + 1} of ${steps.length} · ${at.name}`;
  },

  checkRow(group, { check, index }, t) {
    const state = checkStatus(check);
    const name = check.name || check.context;
    const line = this.jobLine(group, check, state);
    const time = state.kind === "running" ? since(check.startedAt) : state.kind === "pending" ? "Waiting" : elapsed(check.startedAt, check.completedAt) || state.label;
    return h_flex()
      .id(`check-open-${index}`)
      .flex_none()
      .min_h(32)
      .px(9)
      .py(5)
      .gap(9)
      .items_center()
      .rounded(8)
      .cursor_pointer()
      .when(state.kind === "failure", (el) => el.bg(faded(t.ansi1, "14")))
      .hover((s) => s.bg(t.hover))
      .on_click((_e, cx) => this.openRun(check, cx))
      .child(this.checkIcon(state, t, 15))
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .child(div().truncate().tooltip(name).text_size(TEXT.small).font_medium().text_color(state.kind === "pending" || state.kind === "skipped" ? t.muted : t.foreground).child(name))
          .when(Boolean(line), (el) => el.child(div().truncate().tooltip(line).text_size(TEXT.caption).text_color(t[COLORS[state.kind]]).child(line))),
      )
      .when(state.kind === "failure", (el) =>
        el.child(this.agentButton({ id: `pr-fix-${index}`, label: "Fix with agent", send: (agent, cx) => this.fixCheck(check, agent, cx) })),
      )
      .child(div().flex_none().text_size(TEXT.caption).text_color(t.dim).child(time));
  },
};

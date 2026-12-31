import { div } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { theme } from "herdr";
import { Needs } from "../setup.js";
import { Busy, GroupHeader, Icon, IconButton, Message, Row, TEXT } from "../views/ui.js";

function issueSection(list, id, label, issues, repository, empty) {
  list.child(GroupHeader({ id, label, count: issues.length }));
  if (!issues.length && empty) return list.child(Message(empty));
  const t = theme();
  return list.children(issues.map((issue) => {
    const prefix = issue.repository === repository ? "" : issue.repository;
    return Row({
      id: `${id}-${issue.repository}#${issue.number}`,
      onClick: (cx) => cx.open_url(issue.url),
    })
      .child(div().flex_none().text_color(t.muted).child(`${prefix}#${issue.number}`))
      .child(div().flex_1().min_w(0).truncate().child(issue.title))
      .child(Icon("external", 12));
  }));
}

/** What is wrong with gh, by the messages of reads.js; null when it is something else. */
export function ghNeeds(error) {
  if (/^Install GitHub CLI/.test(error ?? "")) return { title: "Issues need the GitHub CLI", text: "It wasn't found on this computer. Install it, then sign in." };
  if (/^GitHub CLI is not authenticated/.test(error ?? "")) return { title: "Sign in to GitHub to see issues", text: "GitHub CLI is installed, but nobody is signed in.", command: "gh auth login" };
  return null;
}

export function renderGitHubPanel(root, { data, error, loading }, settingsProblems, refresh) {
  if (settingsProblems.length)
    root.child(Message(`mod.json settings: ${settingsProblems.join("; ")}`, true));
  const needs = ghNeeds(error);
  if (needs) return root.child(Needs({ id: "gh", tile: "IS", color: "#2f8f5b", page: "https://cli.github.com", retry: refresh, ...needs }));
  if (loading && !data) return root.child(Busy("Loading GitHub issues…"));
  // No title: the tab in the top bar has it. The repository, with the refresh button.
  root.child(h_flex().h(34).mt(4).flex_none().pl(14).pr(10).gap(8).items_center()
    .child(div().flex_1().min_w(0).truncate().text_size(TEXT.small).text_color(theme().dim).child(data?.repository ?? ""))
    .child(IconButton({
      id: "issue-refresh",
      icon: "refresh",
      label: "Refresh issues",
      spinning: loading,
      disabled: loading,
      onClick: refresh,
    })));
  const list = v_flex().id("github-issue-list").flex_1().min_h(0).overflow_y_scrollbar().p(6);
  if (error) list.child(Message(error, true).id("github-issue-error"));
  if (!data) {
    if (!error) list.child(Message("No active checkout."));
    return root.child(list);
  }
  const { repository, linked, items, linkedWarning } = data;
  issueSection(list, "github-linked", "Linked to this checkout", linked, repository,
    linkedWarning ? null : "No linked issues.");
  if (linkedWarning) list.child(Message(linkedWarning, true).id("github-linked-warning"));
  issueSection(list, "github-open", "Open issues", items, repository, "No open issues.");
  return root.child(list);
}

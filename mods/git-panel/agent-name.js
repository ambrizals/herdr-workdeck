// What an agent is called in a list, by the rule of the Tabs list: the name someone gave its pane or its tab, else the
// title of its conversation. Herdr names a tab by its place ("2") when nobody did: that is no name.
// The same file is in git-panel, branch-pr and branch-issue, since a mod imports only from its own folder.
const AGENT = "(?:OC|OpenCode|Kilo(?: CLI| Code)?|Claude(?: Code)?)";
const FRONT = new RegExp(`^${AGENT}\\s+[|·—–-]\\s+`, "i"), ONLY = new RegExp(`^${AGENT}$`, "i");
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").replace(FRONT, "").trim();
const isPath = (s) => /^[~/]|^[A-Za-z]:\\/.test((s ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));

// `tab`: its tab from spaces(). `label`: its terminal's "pane-name" label.
export function nameOf(agent, tab, label) {
  if (!agent) return "agent";
  const program = agent.program?.name;
  const given = label || agent.pane_name || (tab?.named && !/^\d+$/.test(tab.name) && tab.name !== program ? tab.name : null);
  if (given) return given;
  const title = clean(agent.title);
  const tells = title && title !== agent.address && title !== program && !ONLY.test(title) && !isPath(agent.title) && title.toLowerCase() !== agent.program?.key;
  return tells ? title : "New session";
}

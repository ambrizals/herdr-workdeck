// What the Add window says: adding Playwright to a project, or downloading its browser. `info` is what
// `tests.mjs playwright` prints (playwright.mjs). No drawing and no Herdr here, so it can be tested.
const many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** The managers that can be chosen instead of the project's. */
export const others = (info) => ["npm", "pnpm", "yarn", "bun"].filter((x) => x !== info.manager.name);

/** { title, intro, command, rows: [[label, text]] } for kind "add" or "download"; chosen: a manager, else the project's. */
export function windowOf(info, kind, chosen = null) {
  if (kind === "download") {
    const d = info.download;
    return {
      title: `Download Chromium for ${info.project}?`,
      intro: `Playwright${info.version ? ` ${info.version}` : ""} runs pages in it. ${info.state === "global" ? `This is the Playwright installed for ${info.here}.` : "This is the Playwright of this project."}`,
      command: d.command,
      rows: [["Changes", `adds Chromium to ${d.dir}`], ["Your project", "nothing changes in it"], ["Undo with", d.folder ? `delete ${d.folder} there` : "delete it there"]],
    };
  }
  const own = info.manager.name, name = chosen ?? own, add = info.add[name], m = info.manager;
  const uses = !m.lock ? "This project has no lock file" : `This project uses ${own}`;
  const why = name !== own ? `you chose it; ${m.lock ? `this project has ${m.lock}` : "this project has no lock file"}`
    : !m.lock ? "there is no lock file" : m.inProject ? `${m.lock} is in the project` : `${m.lock} is in ${m.where}`;
  const cant = info.state === "unusable" ? ` The one on ${info.here} can't be used: ${info.esm}.` : "";
  return {
    title: `Add Playwright to ${info.project}?`,
    intro: `${many(info.uiCases, "UI case")} ${info.uiCases === 1 ? "runs" : "run"} with it.${cant} ${name === own ? `${uses}, so this will do it:` : `This will do it with ${name}:`}`,
    command: add.command,
    rows: [[`Why ${name}`, why], ["Changes", add.changes],
      ["Chromium", info.downloaded ? "downloaded; a newer version may ask for another" : "not downloaded; Download appears afterwards"],
      ["Undo with", add.undo]],
  };
}

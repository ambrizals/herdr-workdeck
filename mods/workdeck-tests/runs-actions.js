// What the Runs view does: reading the list and one run, running again, keeping values, and removing old runs. These are
// methods of the Tests view (main.js adds them to it).
import { div } from "gpui-kit";
import { h_flex } from "gpui-base";
import * as api from "./api.js";
import * as M from "./model.js";
import { againArgs, firstCase, takersOf, withRow } from "./runs-model.js";
import { button } from "./ui.js";

const text = (t, s) => div().flex_none().text_size(12).text_color(t.muted).whitespace_normal().child(s);
const title = (s) => div().flex_none().text_size(14).font_semibold().whitespace_normal().child(s);

export const runsActions = {
  async loadRuns(cx) {
    try {
      const r = await api.command(this.folder, "runs");
      this.runs = r.runs;
    } catch (e) { this.runs = []; this.runMessage = { title: "The runs could not be read", lines: [String(e?.message ?? e)] }; }
    cx.notify();
  },

  setView(name, cx) {
    this.view = name;
    this.store("view", name);
    this.menu = null;
    this.stopped = null;
    if (name === "runs") { this.runPage = "list"; }
    if (name === "secrets") cx.spawn(async (cx) => { await this.loadSecrets(cx); });
    else if (name === "startup") cx.spawn(async (cx) => { await this.loadStartup(cx); });
    else if (name === "signins") cx.spawn(async (cx) => { await this.loadSignIns(cx); });
    else if (name !== "cases") cx.spawn(async (cx) => { await this.loadRuns(cx); });
    cx.notify();
  },

  runFeature(file, cx) {
    const env = this.environment(), mine = this.data.cases.filter((c) => c.file === file);
    if (this.running || !env?.allowed || M.whyNotCases(mine, this.data.tools)) return;
    this.start(["--env", env.name, "--feature", file.replace(/^tests\/cases\//, "").replace(/\.ya?ml$/, "")], cx);
  },

  /** `file`: a run file, or "live" for the run that goes on. */
  openRun(file, cx) {
    this.view = "runs";
    this.runPage = file;
    this.runData = null;
    this.runCase = null;
    this.runFilter = "all";
    this.runMessage = null;
    if (file === "live") { this.runCase = this.running?.current ?? this.running?.order?.[0] ?? null; return cx.notify(); }
    cx.spawn(async (cx) => {
      try {
        const r = await api.command(this.folder, "run-detail", null, [], [file]);
        if (!r.ok) throw new Error(r.messages.join(" "));
        if (this.runPage !== file) return;
        this.runData = { ...r.run, file };
        this.runContext = r.context ?? null;
        this.runWhat = this.runs?.find((x) => x.file === file)?.what ?? (r.run.cases.length === 1 ? r.run.cases[0].id : "Run");
        // "Why" and "Show" ask for one case of the run.
        const want = this.wantCase;
        this.wantCase = null;
        this.runCase = want && r.run.cases.some((c) => c.id === want) ? want : firstCase(r.run.cases);
        this.loadSent(cx);
      } catch (e) {
        this.runPage = "list";
        this.runMessage = { title: "The run could not be opened", lines: [String(e?.message ?? e)] };
      }
      cx.notify();
    });
    cx.notify();
  },

  pickRunCase(id, cx) {
    this.runCase = id;
    this.runFilter = "all";
    cx.notify();
  },

  editCase(id, cx) {
    this.view = "cases";
    this.store("view", "cases");
    this.runMessage = null;
    this.pick(id, cx);
    cx.notify();
  },

  /** Why the run shown cannot be run again, or null. */
  rerunOff(kind = "same") {
    const env = this.environment();
    if (!env?.allowed) return env?.why ?? "No environment";
    if (!this.runData) return "The run is being read";
    const again = againArgs(this.runData, this.data.cases, kind === "failed");
    if (!again) return "These cases are not in the files any more";
    return M.whyNotCases(this.data.cases.filter((c) => again.ids.includes(c.id)), this.data.tools);
  },

  /** `kind`: "again", "failed", "same" (the same values) or "all". */
  rerun(kind, cx) {
    if (this.running) return;
    const env = this.environment();
    let args = [];
    if (kind !== "all") {
      if (this.rerunOff(kind)) return;
      args = againArgs(this.runData, this.data.cases, kind === "failed").args;
      if (kind === "same") args = [...args, "--same-values", this.runPage];
    } else if (!env?.allowed || M.whyNotCases(this.data.cases, this.data.tools)) return;
    this.start(["--env", env.name, ...args], cx);
  },

  keepValues(id, ran, cx) {
    const now = this.data.cases.find((x) => x.id === id);
    const r = withRow(now?.edit, ran, takersOf(this.data.cases, id));
    if (r.why) return;
    if (this.draft?.id === id && this.dirty()) {
      this.runMessage = { title: "Not added", lines: [`${id} has changes that are not saved. Save or undo them in Cases first.`] };
      return cx.notify();
    }
    cx.spawn(async (cx) => {
      try {
        const file = now.file, seen = this.shaOf(file);
        const done = await api.command(this.data.folder, "save", { file, id, seen, next: r.next });
        this.runMessage = done.ok ? { ok: true, title: `A row was added to the list of values of ${id}.`, lines: [] }
          : { title: "Not added", lines: done.messages ?? [done.reason] };
      } catch (e) { this.runMessage = { title: "Not added", lines: [String(e?.message ?? e)] }; }
      await this.load(cx);
    });
  },

  askRemoveRuns(cx) {
    cx.spawn(async (cx) => {
      let files = [];
      try { files = (await api.command(this.folder, "remove-runs", { dry: true })).files; } catch (e) { this.runMessage = { title: "Nothing was removed", lines: [String(e?.message ?? e)] }; return cx.notify(); }
      if (!files.length) return;
      const n = `${files.length} run file${files.length === 1 ? "" : "s"}`;
      this.openDialog({
        body: (t) => [
          title(`Remove ${n}?`),
          text(t, "The newest 20 runs are kept. The result files of the older ones and their screenshots are deleted from this Mac. This cannot be undone."),
          h_flex().flex_none().gap(8).justify_end().children([
            button(this, t, "cancel", "Cancel", (cx) => this.closeDialog(cx)),
            button(this, t, "do-remove-runs", `Remove ${n}`, (cx) => {
              this.closeDialog(cx);
              cx.spawn(async (cx) => {
                try {
                  const r = await api.command(this.folder, "remove-runs", { files });
                  this.runMessage = { ok: true, title: `Removed ${r.removed.length} run file${r.removed.length === 1 ? "" : "s"}.`, lines: [] };
                } catch (e) { this.runMessage = { title: "Nothing was removed", lines: [String(e?.message ?? e)] }; }
                await this.load(cx);
              });
            }, { kind: "danger" }),
          ]),
        ],
      }, cx);
    });
  },
};

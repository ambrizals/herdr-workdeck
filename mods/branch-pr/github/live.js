// Keeps the checks of a pull request up to date by itself: every few seconds while something runs and the panel is
// open, slower otherwise, and hardly at all when nothing runs. Says so when a check fails or all are done, and tells
// the top bar how the branch's pull request stands (shared `branch-pr.checks`), whatever panel is open.
import { exec, layout, notify, openOverlay, setShared, shared, window as app } from "herdr";
import { checkGroups, checkNews, checkSummary, checkStatus, jobIdOf, panelShown, repoUrl, runIdOf } from "./model.js";

const EVERY = { shownRunning: 5000, shownDone: 20000, hiddenRunning: 15000, hiddenDone: 120000 };
// A space that is only passed through isn't read for its tab's sake.
const STAY_MS = 5000;
const TIMEOUT = 20000;

const isRunning = (checks) => {
  const { counts } = checkSummary(checks ?? []);
  return counts.running + counts.pending > 0;
};

export const liveMethods = {
  branchPR() {
    return this.branchPRs.find((p) => p.state === "OPEN") ?? null;
  },

  liveTarget(shown) {
    if (shown && this.pr?.state === "OPEN") return this.pr;
    const own = this.branchPR();
    if (!own) return null;
    const repository = own.repository ?? own.headRepository?.nameWithOwner ?? this.repo;
    const base = this.pr?.number === own.number ? this.pr : { ...own, repository: this.repo || repository };
    const known = this.liveChecks;
    return known?.id === own.id ? { ...base, checks: known.checks, headRefOid: known.oid } : base;
  },

  // Once a second, from the panel's own timer.
  liveTick(cx) {
    if (!this.sp) return;
    const shown = panelShown(layout(), "branch-pr");
    if (this.liveSpace !== this.spaceKey) {
      this.liveSpace = this.spaceKey;
      this.liveSince = Date.now();
      this.liveAt = 0;
      this.liveError = null;
      this.liveChecks = null;
    }
    // Read once for the tab, in a space that stays in front while the panel is closed.
    if (!shown && !this.branchKnown && !this.busy && !this.mutating && this.liveAsked !== this.spaceKey && Date.now() - this.liveSince > STAY_MS) {
      this.liveAsked = this.spaceKey;
      this.refresh(cx);
      return;
    }
    const pr = this.liveTarget(shown);
    this.publishChecks();
    if (shown && this.pr && this.section === "checks") this.liveJobs(cx);
    if (!pr) return;
    const running = isRunning(pr.checks) || !pr.checks;
    // The times on screen move by the second.
    if (shown && running && this.pr && this.section === "checks") cx.notify();
    if (this.liveBusy || this.mutating || this.detailLoading) return;
    const every = EVERY[`${shown ? "shown" : "hidden"}${running ? "Running" : "Done"}`];
    if (Date.now() - this.liveAt < every) return;
    if (!shown && !running && app()?.active === false) return;
    this.readChecks(pr, cx);
  },

  readChecks(pr, cx) {
    const key = this.spaceKey;
    this.liveBusy = true;
    this.liveAt = Date.now();
    cx.spawn(async (cx) => {
      try {
        const r = await exec(
          this.settings.tools?.github || "gh",
          ["pr", "view", String(pr.number), "--repo", pr.repository, "--json", "statusCheckRollup,headRefOid,state"],
          { timeout: TIMEOUT },
        );
        if (key !== this.spaceKey) return;
        if (r.code !== 0) throw new Error(r.stderr?.trim().split("\n")[0] || "GitHub did not answer");
        const now = JSON.parse(r.stdout);
        const checks = now.statusCheckRollup ?? [];
        const own = this.branchPR();
        if (own?.number === pr.number) this.liveChecks = { id: own.id, checks, oid: now.headRefOid };
        if (this.pr?.number === pr.number && this.pr.repository === pr.repository) {
          // Something was pushed, or it was merged or closed: the rest of it is old too.
          const moved = this.pr.headRefOid !== now.headRefOid || this.pr.state !== now.state;
          this.pr = { ...this.pr, checks, checksError: undefined, headRefOid: now.headRefOid };
          if (moved) this.openPR(pr.number, cx, pr.repository);
        }
        this.liveOkAt = Date.now();
        this.liveError = null;
        this.tellNews(pr, checks, now.headRefOid);
        this.publishChecks();
      } catch (e) {
        if (key === this.spaceKey) this.liveError = e.message;
      } finally {
        this.liveBusy = false;
        cx.notify();
      }
    });
  },

  // The jobs of a run say which step is under way, and at which one it failed.
  liveJobs(cx) {
    for (const group of checkGroups(this.pr.checks ?? [])) {
      if (!group.run) continue;
      const summary = checkSummary(group.checks.map((x) => x.check));
      const busy = summary.counts.running + summary.counts.pending > 0;
      const known = this.jobs[group.run];
      if (known?.loading || (!busy && !summary.counts.failure)) continue;
      if (known && Date.now() - known.at < (busy || known.live || known.error ? EVERY.shownRunning : Infinity)) continue;
      this.loadJobs(group.checks[0].check, cx);
    }
  },

  // What someone would want to hear while they work on something else.
  tellNews(pr, checks, oid) {
    const seen = (this.seenChecks ??= new Map());
    const key = `${pr.repository}#${pr.number}`;
    const now = { oid, kinds: Object.fromEntries(checks.map((c) => [`${c.workflowName ?? ""}:${c.name || c.context}`, checkStatus(c).kind])) };
    const news = checkNews(seen.get(key), now);
    seen.set(key, now);
    const watching = panelShown(layout(), "branch-pr") && this.pr?.number === pr.number && this.section === "checks" && app()?.active !== false;
    if (watching || (!news.failed.length && !news.passed)) return;
    const failed = checks.find((c) => news.failed.includes(`${c.workflowName ?? ""}:${c.name || c.context}`));
    this.told = { pr, check: failed ?? checks[0] };
    const more = news.failed.length - 1;
    notify({
      title: failed ? `${failed.name || failed.context} failed${more ? `, and ${more} more` : ""}` : `All ${news.passed} checks passed`,
      body: `PR #${pr.number} · ${pr.title}`,
      level: failed ? "error" : "success",
      action: { name: "branch-pr.show-run", args: {} },
    });
  },

  // How the branch's pull request stands, for the PRs tab in the top bar. Written only when it changes.
  publishChecks() {
    if (!this.branchKnown) return;
    const own = this.branchPR();
    const checks = own ? ((this.pr?.number === own.number ? this.pr.checks : null) ?? (this.liveChecks?.id === own.id ? this.liveChecks.checks : own.checks)) : null;
    let state = null;
    if (checks?.length) {
      const { counts } = checkSummary(checks);
      const kind = counts.failure ? "failure" : counts.running + counts.pending ? "running" : counts.success ? "success" : null;
      if (kind) state = { space: this.sp.id, number: own.number, kind, failed: counts.failure };
    }
    // Another space's word stays: the top bar looks at whose it is.
    const was = shared("branch-pr.checks") ?? null;
    if (!state && was?.space !== this.sp?.id) return;
    if (JSON.stringify(was) !== JSON.stringify(state)) setShared("branch-pr.checks", state);
  },

  // The Git panel's window for a run (git-panel/run-window.js). A check that isn't GitHub's own opens in the browser.
  openRun(check, cx, pr = this.pr) {
    const run = runIdOf(check);
    const url = check.detailsUrl || check.targetUrl;
    if (!run) {
      if (/^https:\/\//.test(url ?? "")) cx.open_url(url);
      return;
    }
    openOverlay({
      mod: "git-panel",
      kind: "window",
      key: "git-panel.run",
      width: 0.82,
      height: 0.84,
      props: {
        failure: {
          forge: null,
          on: null,
          root: this.sp?.machine ? null : (this.sp?.folder ?? null),
          repo: `github.com/${pr.repository}`,
          run: { id: run, job: jobIdOf(check), name: check.workflowName || check.name, title: pr.title, url: `${repoUrl(pr.repository)}/actions/runs/${run}` },
        },
      },
    });
  },

  showTold(cx) {
    const own = this.branchPR();
    const checks = this.liveChecks?.checks ?? this.pr?.checks ?? [];
    const told = this.told ?? { pr: this.pr ?? { ...own, repository: this.repo }, check: checks.find((c) => checkStatus(c).kind === "failure") ?? checks[0] };
    if (told.check && told.pr?.repository) this.openRun(told.check, cx, told.pr);
  },
};

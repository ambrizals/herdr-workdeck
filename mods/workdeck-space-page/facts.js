// What Git and GitHub say about a space's folder, worked out from what the programs print. No drawing and no Herdr
// here, so it can be tested. facts-view.js reads and draws it.

// The first of the folders that is in a repository: its state, its last tag, and where it comes from.
export const GIT = `export GIT_OPTIONAL_LOCKS=0
top=
for d do [ -n "$d" ] && top=$(git -C "$d" rev-parse --show-toplevel 2>/dev/null) && break; top=; done
[ -n "$top" ] && cd "$top" || exit 3
printf '@top %s\\n' "$top"
git status --porcelain=2 --branch || exit 4
printf '@url %s\\n' "$(git remote get-url origin 2>/dev/null)"
tag=$(git describe --tags --abbrev=0 2>/dev/null)
if [ -n "$tag" ]; then printf '@since %s\\n' "$(git rev-list --count "refs/tags/$tag..HEAD")"
else tag=$(git for-each-ref --sort=-creatordate --count=1 --format='%(refname:strip=2)' refs/tags); fi
[ -n "$tag" ] && printf '@tag %s\\n@date %s\\n' "$tag" "$(git for-each-ref --format='%(creatordate:unix)' "refs/tags/$tag")"
exit 0`;

export function parseGit(text) {
  const g = { top: "", branch: null, oid: null, changes: 0, ahead: 0, behind: 0, upstream: null, tag: null, url: "" };
  for (const line of text.split("\n")) {
    const own = /^@(\w+) (.*)$/.exec(line), head = /^# branch\.(\w+) (.*)$/.exec(line);
    if (own?.[1] === "tag") g.tag = { ...g.tag, name: own[2] };
    else if (own?.[1] === "since") g.tag = { ...g.tag, since: Number(own[2]) };
    else if (own?.[1] === "date") g.tag = { ...g.tag, date: Number(own[2]) * 1000 };
    else if (own) g[own[1]] = own[2];
    else if (head?.[1] === "head") g.branch = head[2] === "(detached)" ? null : head[2];
    else if (head?.[1] === "oid") g.oid = /^[0-9a-f]{40,64}$/.test(head[2]) ? head[2] : null;
    else if (head?.[1] === "upstream") g.upstream = head[2];
    else if (head?.[1] === "ab") [g.ahead, g.behind] = head[2].split(" ").map((n) => Math.abs(Number(n)));
    else if (/^[12u?] /.test(line)) g.changes++;
  }
  return g;
}

/** The web page of a repository on GitHub, or null. */
export function webOf(url) {
  const m = /^(?:[a-z+]+:\/\/)?(?:[^@/]+@)?(?:ssh\.)?github\.com(?::\d+)?[:/]\/*([^/]+\/[^/]+?)(?:\.git)?\/*$/i.exec(url ?? "");
  return m ? `https://github.com/${m[1]}` : null;
}

const DAY = 86400000, many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
export function agoOf(at, now) {
  const m = Math.floor((now - at) / 60000), d = Math.floor((now - at) / DAY);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  if (d < 1) return `${Math.floor(m / 60)}h ago`;
  return d < 30 ? many(d, "day") + " ago" : d < 365 ? many(Math.floor(d / 30), "month") + " ago" : many(Math.floor(d / 365), "year") + " ago";
}
export function span(ms) { const s = Math.max(0, Math.round(ms / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`; }

export function branchLine(g) {
  const parts = [g.changes && many(g.changes, "change"), g.ahead && `${g.ahead} to push`, g.behind && `${g.behind} to pull`].filter(Boolean);
  return parts.join(" · ") || "Nothing to commit";
}
export function tagLine(tag, now) {
  return [tag.date ? agoOf(tag.date, now) : null, tag.since === undefined ? null : tag.since ? `${many(tag.since, "commit")} since` : "This commit"].filter(Boolean).join(" · ");
}

export function kindOf({ status, conclusion }) {
  if (status !== "completed") return status === "in_progress" ? "run" : "wait";
  return conclusion === "success" ? "ok" : ["skipped", "neutral"].includes(conclusion) ? "skip" : "bad";
}
/** The run that speaks for the newest commit that has any: the one that failed, else one that runs, else the newest. */
export function lastRun(runs) {
  const own = (runs ?? []).filter((r) => r.headSha === runs[0].headSha), first = (kind) => own.find((r) => kindOf(r) === kind);
  return first("bad") ?? first("run") ?? first("wait") ?? first("ok") ?? own[0] ?? null;
}
export function runLines(run, jobs, now) {
  const kind = kindOf(run), title = `${run.workflowName || "Checks"} ${{ bad: run.conclusion === "cancelled" ? "cancelled" : "failed", ok: "passed", run: "running", wait: "waiting", skip: "skipped" }[kind]}`;
  if (kind === "run") {
    const job = (jobs ?? []).find((j) => kindOf(j) === "run"), at = (job?.steps ?? []).findIndex((s) => s.status === "in_progress");
    return { kind, title, line: [at >= 0 ? `Step ${at + 1} of ${job.steps.length}` : null, span(now - Date.parse(run.startedAt))].filter(Boolean).join(" · ") };
  }
  const bad = (jobs ?? []).filter((j) => kindOf(j) === "bad").length;
  return { kind, title, line: [jobs?.length ? (bad ? `${bad} of ${many(jobs.length, "job")}` : many(jobs.length, "job")) : null, agoOf(Date.parse(run.updatedAt), now)].filter(Boolean).join(" · ") };
}

const F = "\x1f";
export const REFS = ["for-each-ref", "--sort=-committerdate", `--format=%(HEAD)${"%1f"}%(refname)%1f%(upstream)%1f%(upstream:track,nobracket)%1f%(committerdate:unix)%1f%(authorname)%1f%(symref)`, "refs/heads", "refs/remotes"];
/** The branches to choose from: the local ones, and those on a remote that no local one follows. */
export function parseRefs(text) {
  const all = text.split("\n").filter(Boolean).map((l) => l.split(F)).filter((f) => f.length >= 7 && !f[6])
    .map(([head, ref, upstream, track, date, author]) => ({ ref, upstream, track, author, date: Number(date) * 1000, current: head === "*", remote: ref.startsWith("refs/remotes/"), name: ref.replace(/^refs\/(heads|remotes)\//, "") }));
  const local = all.filter((r) => !r.remote), followed = new Set(local.map((r) => r.upstream)), names = new Set(local.map((r) => r.name));
  return { local: local.sort((a, b) => b.current - a.current), remote: all.filter((r) => r.remote && !followed.has(r.ref) && !names.has(r.name.replace(/^[^/]+\//, ""))) };
}
export const trackLine = (track) => (track === "gone" ? "Not on the remote any more" : (track ?? "").replace(/ahead (\d+)/, "$1 to push").replace(/behind (\d+)/, "$1 to pull").replace(", ", " · "));
export const found = (rows, word) => { const words = word.toLowerCase().split(/\s+/).filter(Boolean); return rows.filter((r) => words.every((w) => r.name.toLowerCase().includes(w))); };
export const switchArgs = (row) => (row.make ? ["switch", "-c", row.make] : row.remote ? ["switch", "--track", row.name] : ["switch", row.name]);

/** A menu right under its button: the same left edge, and as wide. `edges` are the window's pixels, a width is before zoom. */
export function under(edges, zoom = 1) {
  if (!edges?.width) return { width: 436 };
  return { width: Math.round(Math.max(320, edges.width / zoom)), at: { x: Math.round(edges.x), y: Math.round(edges.y + edges.height + 4 * zoom) } };
}

/** How many agents are at work in a folder. */
export function busyIn(top, panes) {
  return panes.filter((p) => p.program?.agent && ["working", "blocked"].includes(p.status) && (p.cwd === top || p.cwd?.startsWith(`${top}/`))).length;
}

/** The Playwright part, from what `tests.mjs playwright` printed; null: not drawn. warn: something is missing. */
export function playwrightPart(info) {
  if (!info?.show) return null;
  const named = `Playwright${info.version ? ` ${info.version}` : ""}`, add = { action: "Add", kind: "add", warn: true };
  if (info.fix === "download") return { title: "Chromium needed", line: `${named} runs pages in it`, action: "Download", kind: "download", warn: true };
  if (info.state === "project") return { title: named, line: "In this project" };
  if (info.state === "global") return { title: named, line: `Installed for ${info.here}` };
  if (info.state === "unusable") return { title: "Playwright needed here", line: `The one on ${info.here} can't be used`, ...add };
  return { title: "Playwright needed", line: `${info.uiCases} UI ${info.uiCases === 1 ? "case" : "cases"} can't run`, ...add };
}
/** The width that shows a part's words whole. */
export const wordsWidth = (p) => Math.ceil(70 + Math.max(p.title.length * 7.4, p.line.length * 6.3) + (p.action ? p.action.length * 7 + 30 : 0));
/** Four parts stand two by two, or one under another when two don't fit; fewer go in one row that wraps.
 *  → the rows, as lists of the parts' places. `room` is the row's width. */
export function factRows(count, room, need) {
  if (count < 4) return null;
  return room >= 2 * Math.max(260, need) + 10 ? [[0, 1], [2, 3]] : [[0], [1], [2], [3]];
}

// Reads one GitHub Actions run with `gh`: the run, its jobs and steps, a job's log, errors and warnings, the
// files it made and the workflow it came from. And what the window can do to it: run again, cancel, download.
// `repo` is "host/owner/name" (runRepo() in hub.js), so nothing depends on the folder the window is in.
import { exec } from "herdr";
import { sh } from "./sh.js";

const TIMEOUT = 30000, LOG_BYTES = 900000;

export function reader(repo, cwd, on) {
  const [host, ...name] = repo.split("/"), base = `repos/${name.join("/")}`, at = { cwd: cwd ?? undefined, on: on ?? undefined, timeout: TIMEOUT };
  const run = async (args) => {
    const r = await exec("gh", args, at);
    if (r.code !== 0) throw new Error((r.stderr || r.stdout || "").trim().split("\n")[0] || "GitHub did not answer");
    return r.stdout;
  };
  const api = async (path, more = []) => JSON.parse(await run(["api", "--hostname", host, ...more, `${base}/${path}`]) || "null");
  const pages = async (path, key) => (await api(path, ["--paginate", "--slurp"]) ?? []).flatMap((p) => p?.[key] ?? []);
  return {
    run: (id) => api(`actions/runs/${id}`),
    jobs: (id) => pages(`actions/runs/${id}/jobs?per_page=100`, "jobs"),
    artifacts: (id) => api(`actions/runs/${id}/artifacts?per_page=50`).then((x) => x?.artifacts ?? []),
    notes: (job) => api(`check-runs/${job}/annotations?per_page=30`).then((x) => (Array.isArray(x) ? x : [])),
    workflow: (path, sha) => run(["api", "--hostname", host, "-H", "Accept: application/vnd.github.raw+json", `${base}/contents/${path.split("/").map(encodeURIComponent).join("/")}?ref=${sha}`]),
    // The end of a job's log: { text, cut }. Bounded before it comes over a remote connection. Newer versions of gh
    // don't print a log with colors unless told to, and older ones don't know that option.
    log: async (job) => {
      const script = `{ gh api --hostname "$1" --allow-escape-sequences "$2" 2>&1 || { printf '\\036AGAIN\\n'; gh api --hostname "$1" "$2" 2>&1; }; printf '\\036%s\\n' "$?"; } | tail -c ${LOG_BYTES}`;
      const r = await sh(["-c", script, "log", host, `${base}/actions/jobs/${job}/logs`], { ...at, timeout: 90000 });
      let text = r.stdout ?? "";
      const end = /\x1e(\d+)\n?$/.exec(text);
      if (!end) throw new Error(r.stderr?.trim() || "The log could not be read.");
      text = text.slice(0, end.index);
      const again = text.lastIndexOf("\x1eAGAIN\n");
      if (again >= 0) text = text.slice(again + 7);
      if (end[1] !== "0") throw new Error(/HTTP 4(?:04|10)/.test(text) ? "GitHub has no log of this job, or doesn't keep it any more." : text.trim().split("\n")[0].slice(0, 300) || "The log could not be read.");
      const cut = text.length >= LOG_BYTES - 20;
      return { text: cut ? text.slice(text.indexOf("\n") + 1) : text, cut };
    },
    again: (id, failed) => run(["run", "rerun", String(id), ...(failed ? ["--failed"] : []), "--repo", repo]),
    againJob: (job) => run(["run", "rerun", "--job", String(job), "--repo", repo]),
    cancel: (id) => run(["run", "cancel", String(id), "--repo", repo]),
    // Into a folder of its own in Downloads, on the machine the repository is on. Answers that folder.
    download: async (id, artifact) => {
      const folder = `${artifact.replace(/[^\w.-]+/g, "-").replace(/^[.-]+/, "") || "artifact"}-${id}`;
      const r = await sh(["-c", 'd="$HOME/Downloads/$4"; [ -e "$d" ] && { echo "$d is already there" >&2; exit 1; }; gh run download "$1" --repo "$2" --name "$3" --dir "$d" && printf %s "$d"', "download", String(id), repo, artifact, folder], { ...at, timeout: 300000 });
      if (r.code !== 0) throw new Error(r.stderr?.trim().split("\n")[0] || "It could not be downloaded.");
      return r.stdout.trim();
    },
  };
}

// Added for this setup: making a repository in a folder that has none, and its remotes. The windows are in connect-window.js.
// Nothing here touches the app: `run([program, ...args], { timeout })` runs one program in the folder and gives
// { code, stdout, stderr }, so that connect.test.mjs runs this with the real git.

const LONG = 120000;
// Never a prompt that nobody sees, and git's own words in English, which are read below.
const NET = 'GIT_TERMINAL_PROMPT=0; LC_ALL=C; export GIT_TERMINAL_PROMPT LC_ALL; exec git "$@"';
const net = (run, args, timeout = LONG) => run(["sh", "-c", NET, "git-net", ...args], { timeout });
const ok = (r) => r?.code === 0;

/** An address as it is shown: without the name and password some have in them. */
export const plain = (url) => String(url ?? "").trim().replace(/^([a-z+]+:\/\/)[^/@]*@/i, "$1");
/** The same, short: "github.com/you/notes". */
export const brief = (url) => plain(url).replace(/^[a-z+]+:\/\//i, "").replace(/^[^@/:]+@([^:/]+):/, "$1/").replace(/\.git\/?$/, "");

/** What git said, in one or two lines, with no password in it. */
export function said(r, fallback) {
  const lines = String(r?.stderr || r?.stdout || "").split("\n").map((l) => l.trim()).filter((l) => l && !/^(hint|remote:\s*$)/i.test(l));
  const best = lines.filter((l) => /^(fatal|error|! \[|remote: error|ssh:)/i.test(l));
  const text = (best.length ? best : lines).slice(0, 2).join(" ").replace(/^(fatal|error): /i, "").replace(/([a-z+]+:\/\/)[^/@\s]*@/gi, "$1");
  return text ? text.slice(0, 260) : fallback;
}

/** What is wrong with a remote's name: null when nothing is, "" when there is none yet. */
export function remoteNameError(name) {
  if (!name) return "";
  return /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) && !name.includes("..") && !/\.(lock)?$/.test(name) ? null : "Use letters, numbers, - and _";
}
/** What is wrong with an address: null when nothing is, "" when it is not written to its end yet. */
export function addressError(url) {
  if (!url) return "";
  // "ext::…" would run a program, and one that starts with "-" would be an option.
  if (/\s/.test(url) || url.startsWith("-") || /^[a-z0-9+.-]+::/i.test(url)) return "This is not an address of a repository";
  if (/^(https?|ssh|git):\/\/[^/]+\/[^/]+/i.test(url) || /^file:\/\/\/./i.test(url) || /^\/./.test(url) || /^([^@/:]+@)?[^@/:]+:[^/].*\/.+/.test(url)) return null;
  return "";
}
export function branchError(name) {
  if (!name) return "";
  return /[\s~^:?*[\\\x00-\x1f\x7f]|\.\.|@\{|\/\/|\/$|^[-/.]|\/\.|\.$|\.lock(\/|$)|^@$/.test(name) ? "Not a name git takes" : null;
}

/** The remotes from `git remote -v`: [{ name, url }]. */
export function remoteList(text) {
  const out = [];
  for (const line of String(text ?? "").split("\n")) {
    const m = /^([^\t]+)\t(.*) \(fetch\)/.exec(line);
    if (m && !out.some((r) => r.name === m[1])) out.push({ name: m[1], url: m[2] });
  }
  return out;
}

// ---- a new repository

const MOST = 5000;
const HERE = 'p=$(pwd -P); h=$(cd "$HOME" 2>/dev/null && pwd -P); case "$h/" in "${p%/}"/*) echo home; exit;; esac; ';
const COUNT = HERE + 'if [ -e .gitignore ]; then i=1; else i=0; fi\n'
  + `a=$(find . \\( -name .git -o -name node_modules -o -name .env -o -name '.env.*' -o -name .DS_Store \\) -prune -o \\( -type f -o -type l \\) -print 2>/dev/null | head -${MOST + 1} | wc -l)\n`
  + `b=$(find . -name .git -prune -o \\( -type f -o -type l \\) -print 2>/dev/null | head -${MOST + 1} | wc -l)\necho $i $a $b`;
/** The folder before anything is done: { home } or { ignore: it has a .gitignore, few, all: how many files without and with
 *  what the .gitignore here leaves out, many: too many to save unasked }. */
export async function survey(run) {
  const r = await run(["sh", "-c", COUNT, "count"], { timeout: 20000 });
  if (r.stdout.trim() === "home") return { home: true };
  const [i, few, all] = r.stdout.trim().split(/\s+/).map(Number);
  return ok(r) && all >= 0 ? { ignore: i === 1, few, all, many: few > MOST } : { ignore: false, few: null, all: null, many: false };
}

export const IGNORE = ".env\n.env.*\n!.env.example\nnode_modules/\n.DS_Store\n";
/** Makes the repository: { error } with nothing made, or {} or { warning } when it was made but its first commit was not. */
export async function create(run, { branch, ignore, commit }) {
  const at = await run(["sh", "-c", HERE + 'LC_ALL=C git rev-parse --git-dir 2>&1', "at"], { timeout: 20000 });
  if (at.stdout.trim() === "home") return { error: "This is your home folder. Open a project folder first." };
  if (ok(at)) return { error: "This folder is in a Git repository already." };
  if (!/not a git repository/i.test(at.stdout)) return { error: said(at, "Git could not read this folder.") };
  const made = await run(["git", "init"], { timeout: LONG });
  if (!ok(made)) return { error: said(made, "Git could not be created here.") };
  // Not `init -b`, which older gits don't have.
  const named = await run(["git", "symbolic-ref", "HEAD", `refs/heads/${branch}`], {});
  if (!ok(named)) return { warning: said(named, "The branch could not be named.") };
  if (ignore) {
    // Only when there is none: an own one is never written over.
    const wrote = await run(["sh", "-c", '[ -e .gitignore ] || [ -L .gitignore ] || printf %s "$1" > .gitignore', "ignore", IGNORE], {});
    // Without it the secrets would be saved too.
    if (!ok(wrote)) return { warning: "The .gitignore could not be written, so nothing was committed." };
  }
  if (!commit) return {};
  const staged = await run(["git", "add", "-A"], { timeout: LONG });
  if (!ok(staged)) return { warning: `The files could not be saved: ${said(staged, "git add failed")}` };
  const saved = await run(["git", "commit", "-m", "First commit"], { timeout: LONG });
  if (ok(saved)) return {};
  if (/tell me who you are|unable to auto-detect email|empty ident/i.test(saved.stderr)) return { warning: "Git doesn't know your name and email yet, so the first commit waits. Set user.name and user.email, then commit in the Git tab." };
  return { warning: `The first commit was not made: ${said(saved, "git commit failed")}` };
}

// ---- remotes

/** What is at an address: { state: "empty" | "commits" | "missing" | "offline" }. */
export async function check(run, url) {
  const r = await net(run, ["ls-remote", "--", url], 20000);
  if (ok(r)) return { state: r.stdout.trim() ? "commits" : "empty" };
  return { state: /could not resolve host|network is (down|unreachable)|timed out|connection refused/i.test(r.stderr) ? "offline" : "missing" };
}
/** Adds one, then pushes the branch to it or fetches it. { error } with nothing added, or {} or { warning }. */
export async function addRemote(run, { name, url, then = null, branch }) {
  const added = await run(["git", "remote", "add", "--", name, url], {});
  if (!ok(added)) return { error: said(added, "The remote could not be added.") };
  if (then === "push") {
    const pushed = await net(run, ["push", "--set-upstream", name, `refs/heads/${branch}:refs/heads/${branch}`]);
    if (!ok(pushed)) return { warning: `${name} was added, but the push didn't work: ${said(pushed, "it was refused")}` };
  } else if (then === "fetch") {
    const got = await net(run, ["fetch", name]);
    if (!ok(got)) return { warning: `${name} was added, but the fetch didn't work: ${said(got, "it was refused")}` };
  }
  return {};
}
/** Another name or address for one there is. */
export async function changeRemote(run, { old, name, url, was }) {
  if (name !== old) {
    const r = await run(["git", "remote", "rename", "--", old, name], {});
    if (!ok(r)) return { error: said(r, "The remote could not be renamed.") };
  }
  if (url !== was) {
    const r = await run(["git", "remote", "set-url", "--", name, url], {});
    if (!ok(r)) return name === old ? { error: said(r, "The address could not be changed.") } : { warning: `It is named ${name} now, but its address could not be changed: ${said(r, "git refused")}` };
  }
  return {};
}

// ---- GitHub

export const repoName = (folder) => String(folder ?? "").replace(/\/+$/, "").split("/").pop().replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|-+$/g, "").slice(0, 100) || "project";
export const repoNameError = (name) => (!name ? "" : /^[A-Za-z0-9._-]{1,100}$/.test(name) && !/^\.{1,2}$|\.git$|^-/.test(name) ? null : "Use letters, numbers, - and _");
/** Who is signed in to GitHub, or null when its program is missing or signed out. */
export async function account(run) {
  const r = await run(["gh", "api", "--hostname", "github.com", "user", "--jq", ".login"], { timeout: 20000 }).catch(() => null);
  return ok(r) ? r.stdout.trim() || null : null;
}
/** Makes the repository on GitHub, private unless `open`, and connects it as `remote`. */
export async function publish(run, { name, open, remote, push }) {
  const r = await run(["gh", "repo", "create", name, open ? "--public" : "--private", "--source", ".", "--remote", remote, ...(push ? ["--push"] : [])], { timeout: LONG });
  if (ok(r)) return {};
  const there = await run(["git", "remote", "get-url", "--", remote], {});
  const why = said(r, "GitHub refused it.");
  return ok(there) ? { warning: `It is on GitHub, but your commits are not there yet: ${why}` } : { error: why };
}

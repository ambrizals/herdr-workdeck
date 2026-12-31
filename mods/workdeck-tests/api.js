// Everything the screen asks of the computer: the tests command, a run that goes on by itself, and stopping it.
import { appHome, exec, readTextFile } from "herdr";

const own = () => `${appHome()}/mods/workdeck-tests`;
const node = () => `${own()}/node.sh`;

const call = async (script, folder, name, input, flags, words, timeout) => {
  const r = await exec("/bin/sh", ["-c", 'input=$1; shift; printf %s "$input" | /bin/sh "$@"', "sh", input === null ? "" : JSON.stringify(input), node(), `${own()}/${script}`, name, ...words, ...flags], { cwd: folder, timeout });
  try { return JSON.parse(r.stdout); } catch { throw new Error((r.stderr || r.stdout).trim().split("\n").slice(-3).join("\n") || `the tests command ended with code ${r.code}`); }
};

/** One JSON command of tests.mjs in the project: `input` (when given) goes to its standard input. */
export const command = (folder, name, input = null, flags = [], words = []) => call("tests.mjs", folder, name, input, flags, words, 60_000);

/** One command of secrets-cli.mjs. `input` is passed as an argument of sh on its way, so it never holds a value. */
export const secrets = (folder, name, input = {}) => call("secrets-cli.mjs", folder, name, input, ["--project", folder], [], 150_000);

/**
 * Saves a value. A program gets no standard input from the app, and a value may be neither an argument nor in a file:
 * a helper is started that waits on this computer for one request, and the value goes in that request's body. What
 * comes back through the file is only its port and a one-time token.
 */
export async function sendSecret(folder, input) {
  const ready = `${runDir()}.ready`;
  const r = await exec("/bin/sh", ["-c", 'f=$1; shift; mkdir -p "${f%/*}" || exit 1; /bin/sh "$@" "$f" </dev/null >/dev/null 2>&1 & i=0; while [ ! -f "$f" ] && [ $i -lt 200 ]; do sleep 0.05; i=$((i+1)); done; cat "$f" && rm -f "$f"', "sh", ready, node(), `${own()}/secrets-cli.mjs`, "receive"], { cwd: folder, timeout: 20_000 });
  let at;
  try { at = JSON.parse(r.stdout); } catch { return { ok: false, message: "The helper that saves a value did not start. Nothing was changed." }; }
  try {
    const answer = await fetch(`http://127.0.0.1:${at.port}/set`, { method: "POST", headers: { "x-token": at.token }, body: JSON.stringify({ ...input, project: folder }) });
    return await answer.json();
  } catch { return { ok: false, message: "No answer from the helper. Look at the list before you try again." }; }
}

export async function init(folder) {
  const r = await exec("/bin/sh", [node(), `${own()}/tests.mjs`, "init"], { cwd: folder, timeout: 60_000 });
  if (r.code !== 0) throw new Error((r.stdout || r.stderr).trim());
}

export async function script(folder, rel) {
  try { return (await readTextFile(`${folder}/${rel}`)) ?? null; } catch (e) { return { bad: String(e?.message ?? e) }; }
}

export const runDir = () => `${appHome()}/data/my-tests-runs/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Starts `run --events` on its own (a run can take longer than exec waits); its events go to a file in `dir`. */
export async function start(folder, dir, args) {
  // $PPID is the app: the run watches it and stops itself when it is gone. Folders of dead runs are cleared here.
  const r = await exec("/bin/sh", ["-c", 'd=$1; shift; mkdir -p "$d" || exit 1; for f in "${d%/*}"/*/pid; do [ -f "$f" ] && ! kill -0 "$(cat "$f")" 2>/dev/null && rm -rf "${f%/pid}"; done; TESTS_OWNER_PID=$PPID /bin/sh "$@" > "$d/events" 2> "$d/errors" < /dev/null & echo $! > "$d/pid"', "sh", dir, node(), `${own()}/tests.mjs`, "run", "--events", ...args], { cwd: folder });
  if (r.code !== 0) throw new Error(r.stderr.trim() || "the run could not be started");
}

/** A short wait, then whether the run still goes, and its events so far. */
export async function look(dir) {
  const r = await exec("/bin/sh", ["-c", 'sleep 0.25; if kill -0 "$(cat "$1/pid")" 2>/dev/null; then echo alive; else echo gone; fi; cat "$1/events"', "sh", dir]);
  const at = r.stdout.indexOf("\n");
  return { alive: r.stdout.slice(0, at) === "alive", events: r.stdout.slice(at + 1) };
}

export async function errorsOf(dir) {
  return (await exec("/bin/cat", [`${dir}/errors`])).stdout.trim();
}

/** SIGTERM to the run: it stops k6, Playwright and what they started. The short wait covers a run that just began. */
export const stop = (dir) => exec("/bin/sh", ["-c", 'sleep 0.1; p=$(cat "$1/pid" 2>/dev/null) && kill -TERM "$p"', "sh", dir]);

export const forget = (dir) => exec("/bin/rm", ["-rf", dir]);

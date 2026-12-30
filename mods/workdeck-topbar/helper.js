// Asks the helper (helper.mjs), and does it the slow way, a program for each look, whenever that doesn't answer. Other
// mods reach it as globalThis[Symbol.for("workdeck-topbar.ask")], and work without it.
import { appHome, checking, exec, readTextFile } from "herdr";

const AGAIN = 15_000;
const at = { known: null, tried: 0 };
const start = () => {
  if (Date.now() - at.tried < AGAIN) return;
  at.tried = Date.now();
  exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-topbar/helper.mjs`, "start"], { timeout: 10_000 }).catch(() => {});
};
/** job: context | asks | sessions | fill. slow(): the same without the helper. Gives what the job gives, or throws. */
export async function ask(cx, job, question, slow) {
  if (checking()) return slow();
  try {
    at.known ??= JSON.parse(await readTextFile(`${appHome()}/data/workdeck-topbar/helper.json`));
    if (at.known) { // no time limit here: the helper has its own, and a timer for each question costs more than it saves
      const r = await fetch(`http://127.0.0.1:${at.known.port}/${at.known.token}/${job}`, { method: "POST", body: JSON.stringify(question) });
      if (r?.ok) return await r.json();
    }
  } catch { /* gone, or not there yet */ }
  at.known = null;
  start();
  return slow();
}
export const share = () => { globalThis[Symbol.for("workdeck-topbar.ask")] = ask; };

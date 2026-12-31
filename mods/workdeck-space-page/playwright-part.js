// What the space's page knows of the space's Playwright (read by mods/workdeck-tests, tests.mjs playwright). A folder without
// tests/config.yaml costs one look for that file. Read again only when something may have changed: the page is opened,
// the window comes back, Git shows another state, or a command started by the Add window ended.
import { appHome, exec, readTextFile, shared, setShared, window as app } from "herdr";

const INSTALL = "tests.install"; // {root, file, at}: workdeck-tests/add-window.js
const WAIT = 1500, LONGEST = 3600000;
const can = (m) => Boolean(m?.root) && !m.machine && !(shared("modules.off") ?? []).includes("tests");

export class PlaywrightPart {
  constructor() { this.known = new Map(); }
  /** What was read is shown at once, and read once more. */
  again() { for (const f of this.known.values()) f.stale = true; }
  info(m) { return can(m) ? this.known.get(m.root)?.info ?? null : null; }
  tick(m, cx) {
    const window = app(), active = window?.active !== false;
    if (active && this.active === false) this.again();
    this.active = active;
    if (!can(m) || window?.visible === false) return;
    const f = this.known.get(m.root) ?? { stale: true };
    this.known.set(m.root, f);
    this.installed(m, f, cx);
    if (f.stale && !f.busy) this.read(m.root, f, cx);
  }
  installed(m, f, cx) {
    const job = shared(INSTALL);
    if (!job || job.root !== m.root || f.looking || Date.now() - (f.lookedAt ?? 0) < WAIT) return;
    if (Date.now() - job.at > LONGEST) return setShared(INSTALL, null);
    f.looking = true;
    cx.spawn(async () => {
      if ((await readTextFile(job.file).catch(() => null)) !== null) {
        setShared(INSTALL, null);
        f.stale = true;
        await exec("/bin/rm", ["-f", job.file]).catch(() => {});
      }
      f.looking = false; f.lookedAt = Date.now();
    });
  }
  read(root, f, cx) {
    f.busy = true; f.stale = false;
    cx.spawn(async (cx) => {
      let info = null;
      try {
        if ((await readTextFile(`${root}/tests/config.yaml`).catch(() => null)) !== null) {
          const tests = `${appHome()}/mods/workdeck-tests`, r = await exec("/bin/sh", [`${tests}/node.sh`, `${tests}/tests.mjs`, "playwright", "--project", root], { timeout: 20000 });
          info = JSON.parse(r.stdout);
        }
      } catch { info = f.info; } // no answer: it stays as it was
      f.busy = false;
      if (JSON.stringify(info) !== JSON.stringify(f.info ?? null)) { f.info = info; cx.notify(); }
    });
  }
}

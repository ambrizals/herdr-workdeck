// What the setup check knows, without the app: the parts, reading versions, deciding a part's state, the counts, the
// banner and the report. Facts are the key=value lines of check.sh.
export const NODE_MIN = "22.13", HERDR_MIN = "0.1.21";
export const GROUPS = [
  { id: "needed", title: "Needed for Workdeck" },
  { id: "agents", title: "Your agents", note: "one is enough" },
  { id: "features", title: "Features", note: "only for the parts you use" },
];
const brew = (name, cask) => ({ command: `brew install ${cask ? "--cask " : ""}${name}`, from: "Homebrew", changes: `adds ${name.split("/").pop()} and what it needs`, undo: `brew uninstall ${cask ? "--cask " : ""}${name.split("/").pop()}` });
/** The parts in the order they are shown. ask: the check in check.sh, when it isn't the id. need: why it is wanted. */
export const PARTS = [
  { id: "herdr", group: "needed", name: "Herdr", about: "The app itself", need: `Workdeck is made for Herdr ${HERDR_MIN} or newer.`, page: "https://herdr.dev", how: "the running app" },
  { id: "git", group: "needed", name: "Git", about: "Files, Git and Changes", need: "Files, Git and Changes read your project with it.", page: "https://git-scm.com/downloads", brew: brew("git"), how: "git --version" },
  { id: "node", group: "needed", name: "Node.js", about: `Context, cost, Inbox and balances. ${NODE_MIN} or newer`, need: "Context, cost, the Inbox and balances are read with it.", page: "https://nodejs.org/en/download", brew: brew("node"), how: "node --version" },
  { id: "claude", ask: "agents", group: "agents", name: "Claude Code", about: "Agent", need: "It is one of the agents you can start from the + menu.", page: "https://code.claude.com/docs/en/setup", brew: brew("claude-code", true), how: "claude --version" },
  { id: "kilo", ask: "agents", group: "agents", name: "Kilo Code", about: "Agent", need: "It is one of the agents you can start from the + menu.", page: "https://kilo.ai/docs/cli", brew: brew("kilo-org/tap/kilo"), how: "kilo --version and its plugin folder" },
  { id: "opencode", ask: "agents", group: "agents", name: "OpenCode", about: "Agent", need: "It is one of the agents you can start from the + menu.", page: "https://opencode.ai/docs/", brew: brew("opencode"), how: "opencode --version" },
  { id: "gh", group: "features", name: "GitHub CLI", about: "Pull requests and Issues", need: "PRs and Issues read GitHub with it.", page: "https://cli.github.com", brew: brew("gh"), how: "gh auth status" },
  { id: "helper", group: "features", name: "Pull request helper", about: "Pull requests", need: "The PRs panel asks GitHub through it.", how: "mods/branch-pr/bin/herdr-pr" },
  { id: "docker", group: "features", name: "Docker", about: "Databases in containers", need: "The DB Explorer finds databases in containers with it.", page: "https://docs.docker.com/get-started/get-docker/", brew: { ...brew("docker-desktop", true), changes: "adds the Docker Desktop app" }, how: "docker version" },
  { id: "psql", group: "features", name: "psql", about: "Saved Postgres connections", need: "The DB Explorer opens saved Postgres connections with it.", page: "https://www.postgresql.org/download/", brew: { ...brew("libpq"), changes: "adds Postgres's command line tools, no server" }, how: "psql --version" },
  { id: "python", group: "features", name: "Python 3", about: "SQLite files", need: "The DB Explorer reads SQLite files with it.", page: "https://www.python.org/downloads/", brew: brew("python3"), how: "python3 --version" },
  { id: "kubectl", group: "features", name: "kubectl", about: "Kubernetes", need: "Kubernetes needs it to talk to your clusters.", page: "https://kubernetes.io/docs/tasks/tools/", brew: brew("kubectl"), how: "kubectl version --client" },
  { id: "figcraft", group: "features", name: "FigCraft", about: "Interface designs", need: "Designs open in it.", how: "data/workdeck-figcraft" },
  { id: "draw", group: "features", name: "Excalidraw", about: "Drawings", need: "Drawings open in it.", how: "data/workdeck-draw" },
  { id: "drawio", group: "features", name: "draw.io", about: "Diagrams", need: "Diagrams open in it.", how: "data/workdeck-diagram" },
  { id: "k6", group: "features", name: "k6", about: "API cases in Tests", need: "API cases run with it. It is installed once and every project uses it.", page: "https://grafana.com/docs/k6/latest/set-up/install-k6/", brew: brew("k6"), how: "k6 version" },
  { id: "chrome", group: "features", name: "Google Chrome", about: "YouTube Music. Needs Allow JavaScript from Apple Events", need: "The YouTube Music player in the sidebar controls a Chrome tab.", page: "https://www.google.com/chrome/", brew: { ...brew("google-chrome", true), changes: "adds the Google Chrome app" }, how: "the Applications folder" },
];
/** What can be turned off (shared "modules.off"), and the programs only it needs. Agents' status and the Inbox can't be: you would miss a question. */
export const MODULES = [
  { id: "db", name: "DB Explorer", about: "The + menu and its shortcut", uses: ["docker", "psql", "python"] },
  { id: "kube", name: "Kubernetes", about: "The + menu and its shortcut", uses: ["kubectl"] },
  { id: "figcraft", name: "FigCraft", about: "Interface designs, in the + menu", uses: ["figcraft"] },
  { id: "draw", name: "Drawings", about: "Excalidraw, in the + menu and its shortcut", uses: ["draw"] },
  { id: "diagram", name: "Diagrams", about: "draw.io, in the + menu", uses: ["drawio"] },
  { id: "tests", name: "Tests", about: "Test cases with k6 and Playwright, in the + menu", uses: ["k6"] },
  { id: "prs", name: "PRs", about: "The panel on the right", uses: ["gh", "helper"] },
  { id: "issues", name: "Issues", about: "The panel on the right", uses: ["gh"] },
  { id: "music", name: "YouTube Music", about: "The player in the sidebar, and its background program", uses: ["chrome"] },
];
export const switched = (off, id) => (off.includes(id) ? off.filter((x) => x !== id) : MODULES.some((m) => m.id === id) ? [...off, id] : off);
/** A program that only parts which are off need. */
export const unneeded = (id, off = []) => { const by = MODULES.filter((m) => m.uses.includes(id)); return by.length > 0 && by.every((m) => off.includes(m.id)); };
export const part = (id) => PARTS.find((p) => p.id === id);
export const ASKS = [...new Set(PARTS.map((p) => p.ask ?? p.id).filter((x) => x !== "herdr"))];

export function parseFacts(text) {
  const out = {};
  for (const line of String(text ?? "").split("\n")) { const m = /^([a-z][\w.]*)=(.*)$/i.exec(line.trim()); if (m) out[m[1]] = m[2].trim(); }
  return out;
}
/** The first version number in what a program prints, or null. */
export function versionIn(text) { return /(?:^|[^\d.])(\d+(?:\.\d+)+)/.exec(String(text ?? ""))?.[1] ?? null; }
/** Below 0 when a is older than b. A part that isn't written counts as 0: 22.13 is 22.13.0. */
export function compare(a, b) {
  const x = String(a).split(".").map(Number), y = String(b).split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return Math.sign(d); }
  return 0;
}
export const nodeFrom = (path) => (/\/\.nvm\//.test(path) ? "nvm" : /\/\.volta\//.test(path) ? "Volta" : /\/(\.local\/share|Application Support)\/fnm\/|fnm_multishells/.test(path) ? "fnm" : /\/mise\//.test(path) ? "mise" : /\/\.asdf\//.test(path) ? "asdf" : /\/(homebrew|Cellar)\//.test(path) ? "Homebrew" : null);
const megabytes = (kb) => (Number(kb) > 0 ? `${Math.max(1, Math.round(Number(kb) / 1024)).toLocaleString("en-US")} MB` : null);
export const quote = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${String(s).replace(/'/g, "'\\''")}'`);
/** A path as it goes in a command: ~ for the home folder, which must stay outside the quotes. */
export function tilde(path, home) { return home && path.startsWith(home + "/") ? `~/${quote(path.slice(home.length + 1))}` : quote(path); }

// The command that brings a newer Node.js, by where this one is from.
const NEWER_NODE = {
  nvm: { command: "nvm install --lts && nvm alias default 'lts/*'", from: "nvm", changes: "adds the newest long-term version and makes it the default" },
  Volta: { command: "volta install node@lts", from: "Volta", changes: "makes the newest long-term version the default" },
  mise: { command: "mise use -g node@lts", from: "mise", changes: "makes the newest long-term version the default" },
  Homebrew: { command: "brew upgrade node", from: "Homebrew", changes: "replaces Node.js with the newest version" },
};

/** What a part's facts mean.
 *  facts: its lines, null while they aren't there, { failed } when the check didn't answer. env: { mac, brew, home, mods, wanted: {id}, anyAgent, version }.
 *  → { state: ready|step|old|missing|off|wait|hidden, label, why, fix?, page?, quiet?, action? }
 *  "off" is "Not used": something optional is missing and nothing says this person uses it. It counts as a problem only when
 *  there are signs of use (a cluster file, saved connections, a GitHub project, a panel opened without it). quiet: shown on the
 *  page, but not worth a banner or a number in the sidebar. */
export function stateOf(id, facts, env = {}) {
  const p = part(id), mac = Boolean(env.mac), here = mac ? "this Mac" : "this computer";
  const wait = { state: "wait", label: "Checking…", why: p.need };
  // Homebrew's names are known; a Linux computer gets the official page instead of a guess.
  const install = () => (mac && env.brew && p.brew ? { fix: p.brew, page: p.page } : { page: p.page });
  const gone = (used, more = {}) => ({ state: used ? "missing" : "off", label: used ? "Not found" : "Not used", why: `${p.need} It wasn't found on ${here}.`, action: used ? "Install" : "Set up", ...install(), ...more });
  if (id === "herdr") {
    const v = versionIn(env.version);
    if (!v) return wait;
    if (compare(v, HERDR_MIN) < 0) return { state: "old", label: `${v}, too old`, why: `${p.need} This is ${v}. Open Settings, Updates to get the newest.`, page: p.page, action: "Details" };
    return { state: "ready", label: v, why: `Herdr ${v} is running. ${p.need}` };
  }
  if (!facts) return wait;
  if (facts.failed) return { state: "step", label: "No answer", why: "The check didn't finish in time. The program may be busy. Check again in a moment.", quiet: true, action: "Details" };
  if (facts.hide) return { state: "hidden", label: "", why: "" };
  const used = Boolean(facts.used || env.wanted?.[id]), v = versionIn(facts.version);
  const ready = (label = v ?? "Installed", why = `${p.name}${v ? ` ${v}` : ""} is installed. ${p.need}`) => ({ state: "ready", label, why });
  const apple = { state: id === "git" || used ? "missing" : "off", label: id === "git" || used ? "Not found" : "Not used", why: `${p.need} macOS has only a stand-in until Apple's command line tools are installed.`, action: id === "git" || used ? "Install" : "Set up", page: p.page,
    fix: { command: "xcode-select --install", from: "Apple", changes: "adds Apple's command line tools. A window asks first", undo: "sudo rm -rf /Library/Developer/CommandLineTools" } };
  const mods = env.mods ?? "~/.config/herdr-app/mods", at = (x) => tilde(`${mods}/${x}`, env.home);
  switch (id) {
    case "git": return facts.standin ? apple : facts.path ? ready() : gone(true);
    case "node": {
      if (!facts.path || !v) return gone(true);
      const from = nodeFrom(facts.path);
      if (compare(v, NODE_MIN) >= 0) return ready(from ? `${v}, from ${from}` : v);
      const newer = NEWER_NODE[from];
      return { state: "old", label: `${v}, too old`, why: `This is Node.js ${v}${from ? ` from ${from}` : ""}. ${p.need.replace("it.", `${NODE_MIN} or newer.`)}${from === "nvm" || from === "fnm" ? " If it still looks old after an update, restart Herdr: it may keep the old folder until then." : ""}`, page: p.page, fix: newer, action: "Update" };
    }
    case "claude": case "kilo": case "opencode": {
      const own = versionIn(facts[`${id}.version`]);
      // One is enough: the others are only "not used". Without any, all three are missing, and count as one.
      if (!facts[`${id}.path`]) return gone(!env.anyAgent, env.anyAgent ? {} : { why: `Workdeck needs one agent, and none was found on ${here}. ${p.name} is one of three.` });
      if (id === "kilo" && !facts["kilo.plugin"]) return { state: "step", label: "Plugin missing", about: "Agent. Its status plugin is not installed, so Running and Needs you stay empty", why: "Kilo Code doesn't tell Herdr by itself when it works or waits for you. This small plugin does. Copy it, then restart Kilo Code:", action: "Install plugin",
        fix: { command: `mkdir -p ~/.config/kilo/plugin && cp ${at("workdeck-setup-check/kilo/herdr-status.js")} ~/.config/kilo/plugin/`, from: "this copy of Workdeck", changes: "adds one file to Kilo Code's plugin folder", undo: "rm ~/.config/kilo/plugin/herdr-status.js" } };
      return { state: "ready", label: own ?? "Installed", why: `${p.name}${own ? ` ${own}` : ""} is installed. ${p.need}${id === "kilo" ? " Its status plugin is installed too." : ""}` };
    }
    case "gh": {
      if (!facts.path) return gone(used);
      const name = `gh${v ? ` ${v}` : ""}`, fix = { command: "gh auth login", from: "GitHub", changes: "signs this computer in to GitHub", undo: "gh auth logout" };
      if (facts.auth === "yes") return ready(v ?? "Signed in", `${name} is installed and signed in. ${p.need}`);
      if (facts.auth === "unsure") return { state: "step", label: "Not confirmed", why: `${name} has a sign-in, but GitHub didn't confirm it. You may be offline: check again later. If it goes on, sign in again:`, fix, quiet: true, action: "Details" };
      return { state: "step", label: "Not signed in", why: `${name} is installed, but nobody is signed in. Run this and follow the steps in your browser:`, fix, action: "Sign in" };
    }
    case "helper":
      if (facts.runs) return ready("Built", "The helper is built and starts. The PRs panel asks GitHub through it.");
      return { state: facts.path ? "step" : "missing", label: facts.path ? "Doesn't start" : "Not found", action: "Details",
        why: `${p.need} ${facts.path ? "The file is there, but it is for another kind of computer." : "It comes with the Branch PR mod, and the file isn't there."} Install Branch PR again to get it back.` };
    case "docker": {
      if (!facts.path) return gone(used);
      const running = versionIn(facts.server);
      if (running) return ready(running, `Docker ${running} is running. ${p.need}`);
      const app = facts.context === "orbstack" && facts["app.OrbStack"] ? "OrbStack" : /^desktop/.test(facts.context ?? "") && facts["app.Docker"] ? "Docker" : facts["app.Docker"] ? "Docker" : facts["app.OrbStack"] ? "OrbStack" : null;
      const fix = !mac ? null : facts.context === "colima" ? { command: "colima start", from: "Colima", changes: "starts Docker, nothing is installed", undo: "colima stop" } : app ? { command: `open -a ${app}`, from: app === "Docker" ? "Docker Desktop" : app, changes: "opens the app, nothing is installed", undo: "quit the app" } : null;
      // Being stopped is normal for many people, so it makes no noise.
      return { state: "step", label: "Not running", why: `Docker ${v ? `${v} ` : ""}is installed, but it isn't running. Databases in containers show once it runs.${fix ? "" : " Start it the way you usually do."}`, fix, page: p.page, quiet: true, action: "Start" };
    }
    case "k6": return facts.path ? ready() : gone(used, { why: used ? `${p.need} It wasn't found on ${here}.` : p.need });
    case "psql": case "kubectl": return facts.path ? ready() : gone(used);
    case "python": return facts.standin ? apple : facts.path ? ready() : gone(used);
    case "figcraft": case "draw": case "drawio": {
      const mb = megabytes(facts.size), mod = { draw: "workdeck-draw", drawio: "workdeck-diagram", figcraft: "workdeck-figcraft" }[id];
      if (facts.ready) return ready(mb ? `Downloaded, ${mb}` : "Downloaded", `${p.name}${v ? ` ${v}` : ""} is downloaded. ${p.need}`);
      const command = id !== "figcraft" && !facts.setup ? null : `sh ${at("workdeck-topbar/node.sh")} ${at(`${mod}/setup.mjs`)}`;
      // Both download the first time they are opened, so nothing is broken before that.
      return { state: used ? "missing" : "off", label: facts.some ? "Newer version needed" : used ? "Not downloaded" : "Not used", action: used ? "Download" : "Set up",
        why: `${p.need} It isn't downloaded yet. Opening one from the + menu offers the download${command ? ", or get it now:" : "."}`,
        fix: command ? { command, from: { draw: "npm's registry, checked", drawio: "draw.io's own repository on GitHub, checked", figcraft: "FigCraft's release on GitHub, checked" }[id], changes: `adds files in data/${mod}`, undo: `rm -r ${tilde(`${mods.replace(/\/mods$/, "")}/data/${mod}/${id === "figcraft" ? "web" : "versions"}`, env.home)}` } : null };
    }
    case "chrome":
      if (!facts.path) return gone(Boolean(env.wanted?.chrome));
      if (facts.jsoff) return { state: "step", label: "JavaScript is off", why: "Chrome is installed, but the player may not read the YouTube Music tab. In Chrome open View, Developer and tick Allow JavaScript from Apple Events.", quiet: true, action: "Details" };
      return ready(v ?? "Installed", `Google Chrome${v ? ` ${v}` : ""} is installed. The player also needs View, Developer, Allow JavaScript from Apple Events in Chrome.`);
  }
  return wait;
}

/** A problem with a part the person said they don't use isn't one. */
export const withChoice = (r, wanted) => (wanted === false && needsYou(r) ? { ...r, state: "off", label: "Not used", action: "Set up", about: undefined } : r);
export const needsYou = (r) => ["step", "old", "missing"].includes(r.state);
/** rows: [{id, ...stateOf}] → the four numbers. With no agent at all the three rows count once: one is enough. */
export function countsOf(rows) {
  const n = { ready: 0, step: 0, missing: 0, off: 0, wait: 0 };
  let agents = false;
  for (const r of rows) {
    if (r.state === "hidden") continue;
    if (r.state === "missing" && part(r.id).group === "agents") { if (agents) continue; agents = true; }
    n[r.state === "old" ? "step" : r.state]++;
  }
  return n;
}
/** What is worth a word outside the page: one entry a part, the agents once. */
export function troubles(rows) {
  const out = [];
  for (const r of rows) {
    if (!needsYou(r) || r.quiet) continue;
    const p = part(r.id), agent = p.group === "agents" && r.state === "missing";
    if (agent && out.some((x) => x.id === "agent")) continue;
    out.push(agent ? { id: "agent", state: "missing", needed: true, name: "an agent" }
      : { id: r.id, state: r.state, needed: p.group === "needed", name: r.id === "kilo" ? "Kilo status" : r.id === "gh" && r.state === "step" ? "GitHub sign-in" : p.name });
  }
  return out;
}
const upper = (s) => s[0].toUpperCase() + s.slice(1);
/** The banner, or null. first: nothing was ever shown here. After that only a needed part that broke is worth one.
 *  seen: the needed parts it was shown for, and that have stayed broken. */
export function bannerFor(list, { first, seen = [] } = {}) {
  const fresh = first ? list : list.filter((x) => x.needed && !seen.includes(x.id));
  if (!fresh.length) return null;
  const step = fresh.filter((x) => x.state !== "missing").length, missing = fresh.length - step, many = (n) => `${n} part${n === 1 ? "" : "s"}`;
  const title = !missing ? `${many(step)} ${step === 1 ? "needs" : "need"} a step` : !step ? `${many(missing)} ${missing === 1 ? "is" : "are"} missing` : `${many(step)} ${step === 1 ? "needs" : "need"} a step, ${missing} ${missing === 1 ? "is" : "are"} missing`;
  return { title, body: `${upper(fresh.map((x) => x.name).join(", "))}.${fresh.length === list.length ? " Everything else is ready." : ""}` };
}
/** What stays remembered: only what is still broken, so a part that breaks again is told again. */
export const stillSeen = (list) => list.filter((x) => x.needed).map((x) => x.id);

/** No name, home folder, address or account may be in a report, whatever a program printed. */
export function clean(text, { home, user } = {}) {
  let s = String(text ?? "");
  if (home) s = s.split(home).join("~");
  s = s.replace(/\/(Users|home)\/[^/\s]+/g, "~").replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<e-mail>");
  if (user && user.length > 1) s = s.replace(new RegExp(`(?<![\\w])${user.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w])`, "gi"), "<user>");
  return s;
}
const WORD = { ready: "Ready", step: "Needs a step", old: "Too old", missing: "Missing", off: "Not used", wait: "Not checked" };
export function report(rows, { when, platform, version, home, user } = {}) {
  const lines = ["Workdeck setup check", [when, platform, version ? `Herdr ${version}` : null].filter(Boolean).join(", ")];
  for (const g of GROUPS) {
    lines.push("", g.title);
    for (const r of rows.filter((x) => x.state !== "hidden" && part(x.id).group === g.id)) lines.push(`  ${WORD[r.state].padEnd(13)} ${part(r.id).name}${r.label && r.label !== WORD[r.state] ? `: ${r.label}` : ""}`);
  }
  return clean(lines.join("\n"), { home, user }) + "\n";
}
export function ago(at, now = Date.now()) {
  const m = Math.floor((now - at) / 60000);
  return m < 1 ? "just now" : m < 60 ? `${m} minute${m === 1 ? "" : "s"} ago` : m < 1440 ? `${Math.floor(m / 60)} hour${m < 120 ? "" : "s"} ago` : `${Math.floor(m / 1440)} day${m < 2880 ? "" : "s"} ago`;
}
/** What to say after a command ran or a second look. code: the command's exit code, null when unknown. */
export function resultOf(id, r, { code = null, mac = true } = {}) {
  const p = part(id);
  if (r.state === "ready") {
    const works = { k6: "API cases in Tests run now.", kubectl: "The Kubernetes tab works now.", gh: "PRs and Issues work now.", psql: "Saved Postgres connections work now.", docker: "Databases in containers show now.", python: "SQLite files open now.", figcraft: "Designs open now.", draw: "Drawings open now.", drawio: "Diagrams open now.", kilo: "Restart Kilo Code to use the plugin." }[id] ?? p.need;
    const v = versionIn(r.label);
    return { ok: true, title: id === "gh" ? "GitHub is signed in" : `${p.name} is ready`, body: `${v ? `Found version ${v}. ` : ""}${works}` };
  }
  if (code) return { ok: false, title: `The command stopped with code ${code}`, body: `${p.name}: ${r.label.toLowerCase()}. The terminal tab says why.` };
  if (r.state === "missing" || r.state === "off") return { ok: false, find: !["figcraft", "draw", "drawio", "helper", "chrome"].includes(id), title: ["figcraft", "draw", "drawio"].includes(id) ? `${p.name} still isn't downloaded` : `Still can't find ${p.name}`, body: ["figcraft", "draw", "drawio"].includes(id) ? "The terminal tab may say why." : `It may be in a folder Herdr doesn't look in${mac ? "" : " yet"}.` };
  return { ok: false, title: `${p.name} still needs a step`, body: `${r.label}.` };
}

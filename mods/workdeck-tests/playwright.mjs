// Where the Playwright of a project is: its own, else the one installed for the whole computer, and whether that one can
// be used here, whether its browser is downloaded, and what would add either. The space's page, the Tests tab and the
// runner all ask here. It only reads files (and asks npm once where its global packages are); it runs nothing of a project.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const PACKAGE = "@playwright/test";
export const MANAGERS = ["pnpm", "yarn", "bun", "npm"];
const LOCKS = { pnpm: ["pnpm-lock.yaml"], yarn: ["yarn.lock"], bun: ["bun.lock", "bun.lockb"], npm: ["package-lock.json", "npm-shrinkwrap.json"] };
const CONFIGS = ["js", "ts", "mjs", "mts", "cjs", "cts"].map((x) => `playwright.config.${x}`);
const NPM_KEPT = 10 * 60 * 1000;

const exists = (file) => fs.existsSync(file);
const readText = (file) => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } };
/** A JSON file as an object, or null when it isn't there or is damaged. */
export function readJson(file) {
  try { const v = JSON.parse(fs.readFileSync(file, "utf8")); return v && typeof v === "object" ? v : null; } catch { return null; }
}
function up(dir) { const out = [path.resolve(dir)]; while (path.dirname(out.at(-1)) !== out.at(-1)) out.push(path.dirname(out.at(-1))); return out; }

/** Whether a folder is the top of a workspace of packages. */
export const workspaceTop = (dir) => exists(path.join(dir, "pnpm-workspace.yaml")) || Boolean(readJson(path.join(dir, "package.json"))?.workspaces);

/** The project's folder and those above it that belong to it: up to the top of its workspace or repository, never the home folder. */
export function projectFolders(root, home = os.homedir()) {
  const all = up(root), out = [];
  for (const dir of all) {
    if (out.length && (dir === path.resolve(home) || dir === path.dirname(dir))) break;
    out.push(dir);
    if (workspaceTop(dir) || exists(path.join(dir, ".git"))) break;
  }
  return out;
}

/** The package manager, by the nearest lock file; npm when there is none. */
export function packageManager(root, home) {
  for (const dir of projectFolders(root, home)) {
    const said = String(readJson(path.join(dir, "package.json"))?.packageManager ?? "").split("@")[0];
    const found = MANAGERS.flatMap((name) => LOCKS[name].filter((f) => exists(path.join(dir, f))).map((lock) => ({ name, lock, dir })));
    if (found.length) return found.find((x) => x.name === said) ?? found[0];
  }
  return { name: "npm", lock: null, dir: path.resolve(root) };
}

export const quote = (s) => (/^[\w@%+=:,./~-]+$/.test(s) ? s : `'${String(s).replace(/'/g, "'\\''")}'`);
const tilde = (file, home) => (home && file.startsWith(`${home}/`) ? `~/${file.slice(home.length + 1)}` : file);
const shellPath = (file, home) => (home && file.startsWith(`${home}/`) ? `~/${quote(file.slice(home.length + 1))}` : quote(file));

/** For each package manager: the command that adds Playwright, what it changes and how to undo it. */
export function addCommands(root, found = packageManager(root), home = os.homedir()) {
  const atTop = workspaceTop(root), berry = exists(path.join(found.dir, ".yarnrc.yml"));
  const flag = { pnpm: atTop ? " -w" : "", yarn: atTop && !berry ? " -W" : "" };
  const words = {
    npm: ["npm install -D", "npm uninstall"], pnpm: [`pnpm add -D${flag.pnpm}`, `pnpm remove${flag.pnpm}`],
    yarn: [`yarn add -D${flag.yarn}`, `yarn remove${flag.yarn}`], bun: ["bun add -d", "bun remove"],
  };
  return Object.fromEntries(MANAGERS.map((name) => {
    const own = name === found.name && found.lock, lock = own ? found.lock : LOCKS[name][0], away = own && found.dir !== path.resolve(root);
    return [name, {
      command: `${words[name][0]} ${PACKAGE}`, undo: `${words[name][1]} ${PACKAGE}`,
      changes: away ? `package.json here; ${lock} and node_modules in ${tilde(found.dir, home)}` : `package.json, ${lock}, node_modules`,
    }];
  }));
}

/** The nearest package.json above a folder decides whether Node reads its .js files as modules. */
function saysModule(dir) {
  for (const d of up(dir)) {
    const file = path.join(d, "package.json");
    if (exists(file)) return readJson(file)?.type === "module" ? file : null;
  }
  return null;
}
/** Why NODE_PATH can't serve this project's tests (Node ignores it for ES modules), or null. */
export function esmReason(root) {
  const ui = path.join(root, "tests/ui");
  let specs = [];
  try { specs = fs.readdirSync(ui); } catch { /* no spec yet */ }
  if (specs.some((f) => /\.(spec|test)\.m[jt]s$/.test(f))) return "its test files are .mjs";
  if (CONFIGS.some((f) => /\.m[jt]s$/.test(f) && exists(path.join(root, f)))) return "its Playwright config is .mjs";
  return saysModule(ui) || (CONFIGS.some((f) => exists(path.join(root, f))) && saysModule(root)) ? 'package.json says "type": "module"' : null;
}

/** Where `name` is for a package in `from`, as Node would find it, or null. */
function packageDir(from, name) {
  let real = from;
  try { real = fs.realpathSync(from); } catch { /* as written */ }
  for (const dir of up(real)) {
    const at = path.basename(dir) === "node_modules" ? path.join(dir, name) : path.join(dir, "node_modules", name);
    if (exists(path.join(at, "package.json"))) return at;
  }
  return null;
}

/** The project's own Playwright (hoisted to the top of a workspace too), or null. */
export function ownPlaywright(root, home) {
  for (const dir of projectFolders(root, home)) {
    const modules = path.join(dir, "node_modules"), pkg = path.join(modules, PACKAGE), bin = path.join(modules, ".bin", "playwright");
    const there = exists(path.join(pkg, "package.json"));
    // The "playwright" library alone has the same program but not what the tests import.
    if (!there && !(exists(bin) && !exists(path.join(modules, "playwright", "package.json")))) continue;
    return { pkg: there ? pkg : null, bin: exists(bin) ? bin : null, cli: there ? path.join(pkg, "cli.js") : null, version: readJson(path.join(pkg, "package.json"))?.version ?? null, nodePath: null };
  }
  return null;
}

/** Asks npm of the running Node where global packages are; the answer is kept for a while in `cache`. */
export function npmRoot({ cache, env = process.env, now = Date.now(), node = process.execPath } = {}) {
  const key = `${node}\n${env.HOME ?? ""}`, kept = cache ? readJson(cache) : null;
  if (kept?.key === key && now - kept.at < NPM_KEPT && typeof kept.root === "string") return kept.root;
  const bin = path.dirname(node);
  const r = spawnSync(path.join(bin, "npm"), ["root", "-g"], { env: { ...env, PATH: `${bin}:${env.PATH ?? "/usr/bin:/bin"}` }, cwd: env.HOME || os.tmpdir(), encoding: "utf8", timeout: 10_000 });
  const printed = r.status === 0 ? r.stdout.trim().split("\n").at(-1) : "";
  // npm hides what looks like a token, so a path can come out as ***: then the folder beside this Node is the guess.
  const root = printed && !printed.includes("***") ? printed : path.join(bin, "..", "lib", "node_modules");
  if (cache) { try { fs.mkdirSync(path.dirname(cache), { recursive: true }); fs.writeFileSync(cache, JSON.stringify({ key, at: now, root })); } catch { /* asked again next time */ } }
  return root;
}

/** The folders that hold packages installed for the whole computer. TESTS_GLOBAL_ROOTS (for tests) replaces them. */
export function globalRoots({ env = process.env, home = env.HOME || os.homedir(), platform = process.platform, cache } = {}) {
  if (env.TESTS_GLOBAL_ROOTS !== undefined) return env.TESTS_GLOBAL_ROOTS.split(path.delimiter).filter(Boolean);
  const pnpm = env.PNPM_HOME || (platform === "darwin" ? path.join(home, "Library/pnpm") : path.join(env.XDG_DATA_HOME || path.join(home, ".local/share"), "pnpm"));
  let versions = [];
  try { versions = fs.readdirSync(path.join(pnpm, "global")).sort((a, b) => Number(b) - Number(a)); } catch { /* no pnpm */ }
  return [npmRoot({ cache, env }), ...versions.map((v) => path.join(pnpm, "global", v, "node_modules")),
    path.join(home, ".config/yarn/global/node_modules"), path.join(home, ".bun/install/global/node_modules")].filter(exists);
}

function globalPlaywright(roots) {
  for (const root of roots) {
    const pkg = path.join(root, PACKAGE), version = readJson(path.join(pkg, "package.json"))?.version;
    if (version && exists(path.join(pkg, "cli.js"))) return { pkg, bin: null, cli: path.join(pkg, "cli.js"), version, nodePath: root };
  }
  return null;
}

export function browsersDir({ env = process.env, home = env.HOME || os.homedir(), platform = process.platform } = {}) {
  if (env.PLAYWRIGHT_BROWSERS_PATH) return env.PLAYWRIGHT_BROWSERS_PATH;
  return platform === "darwin" ? path.join(home, "Library/Caches/ms-playwright") : path.join(env.XDG_CACHE_HOME || path.join(home, ".cache"), "ms-playwright");
}

/**
 * The Chromium that runs of this Playwright need, from playwright-core's browsers.json. Headless runs (the default) use
 * the "headless shell"; a config that asks for another channel or only for other browsers is left alone.
 * Returns { ok, folder, dir }: ok is true when nothing is known to be missing.
 */
export function browser(found, root, options = {}) {
  const env = options.env ?? process.env;
  const playwright = found?.pkg ? packageDir(found.pkg, "playwright") : null;
  const core = found?.pkg ? packageDir(playwright ?? found.pkg, "playwright-core") : null;
  const list = core ? readJson(path.join(core, "browsers.json"))?.browsers : null;
  const config = CONFIGS.map((f) => readText(path.join(root, f))).find((t) => t !== null)?.replace(/^\s*\/\/.*$/gm, "") ?? "";
  const channel = /\bchannel\s*:\s*["'`]([\w-]+)["'`]/.exec(config)?.[1];
  const elsewhere = (channel && channel !== "chromium") || (/\b(firefox|webkit)\b/i.test(config) && !/chrom/i.test(config));
  const dir = env.PLAYWRIGHT_BROWSERS_PATH === "0" && core ? path.join(core, ".local-browsers") : browsersDir(options);
  if (!list || elsewhere) return { ok: true, folder: null, dir };
  const full = channel === "chromium" || /\bheadless\s*:\s*false\b/.test(config);
  const entry = (!full && list.find((b) => b.name === "chromium-headless-shell")) || list.find((b) => b.name === "chromium");
  if (!entry) return { ok: true, folder: null, dir };
  const folders = [entry.revision, ...Object.values(entry.revisionOverrides ?? {})].map((r) => `${entry.name.replace(/-/g, "_")}-${r}`);
  const have = folders.find((f) => exists(path.join(dir, f, "INSTALLATION_COMPLETE")));
  return { ok: Boolean(have), folder: have ?? folders[0], dir };
}

const RUN = { npm: "npx playwright", pnpm: "pnpm exec playwright", yarn: "yarn playwright", bun: "bunx playwright" };

/**
 * Everything about the Playwright of the project at `root`.
 * state: "project" | "global" | "unusable" (one for the computer that this project can't use) | "missing".
 * ready: UI cases can run. fix: "add" | "download" | null. why: the sentence that says what is wrong.
 * options: env, home, platform, cache (a file for npm's answer), roots (the global folders).
 */
export function inspect(root, options = {}) {
  root = path.resolve(root);
  const env = options.env ?? process.env, home = options.home ?? (env.HOME || os.homedir()), platform = options.platform ?? process.platform;
  const here = platform === "darwin" ? "this Mac" : "this computer";
  const manager = packageManager(root, home);
  let found = ownPlaywright(root, home), state = found ? "project" : "missing", esm = null;
  if (!found) {
    found = globalPlaywright(options.roots ?? globalRoots({ env, home, platform, cache: options.cache }));
    if (found) { esm = esmReason(root); state = esm ? "unusable" : "global"; }
  }
  const usable = state === "project" || state === "global";
  const chromium = usable ? browser(found, root, { env, home, platform }) : null;
  const download = state === "global" ? `node ${shellPath(found.cli, home)} install chromium` : `${RUN[manager.name]} install chromium`;
  const why = state === "missing" ? `Playwright is not installed in this project or for ${here}.`
    : state === "unusable" ? `Playwright is not installed in this project. The one on ${here} can't be used: ${esm}.`
      : chromium.ok ? null : `Chromium for Playwright${found.version ? ` ${found.version}` : ""} is not downloaded.`;
  const dir = browsersDir({ env, home, platform });
  let downloaded = false;
  try { downloaded = fs.readdirSync(dir).some((f) => f.startsWith("chromium")); } catch { /* none */ }
  return {
    state, ready: usable && chromium.ok, fix: !usable ? "add" : chromium.ok ? null : "download", why, here,
    version: state === "unusable" || !found ? null : found.version, esm,
    run: usable ? { bin: found.bin, cli: found.cli, nodePath: found.nodePath } : null,
    manager: { name: manager.name, lock: manager.lock, where: manager.lock ? tilde(manager.dir, home) : null, inProject: manager.dir === root },
    add: addCommands(root, manager, home),
    download: chromium && !chromium.ok ? { command: download, dir: tilde(chromium.dir, home), folder: chromium.folder } : null,
    downloaded,
  };
}

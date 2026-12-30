// The closed terminals of a space that Herdr's core still has: `node closed.mjs <space> [t1 t2 …]` prints a list. Names,
// folders and times only; their text is read when someone asks for it. The names after the space are looked up too: a
// space that was opened again has a new id, and its old terminals carry the old one.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";

const hc = (args) => new Promise((done) => execFile("hc", [...args, "--json"], { timeout: 4000, maxBuffer: 8e6 }, (e, text) => { try { done(e ? null : JSON.parse(text)); } catch { done(null); } }));
/** An agent that was opened with one of its conversations says which in its command. */
export function resumed(argv = []) {
  const i = argv.findIndex((x) => x === "--resume" || x === "--session"), agent = i > 0 ? /^(claude|opencode|kilo)$/.exec(path.basename(argv[i - 1]))?.[1] : null;
  return agent && argv[i + 1] ? { agent, session: argv[i + 1] } : {};
}
export function factsOf(t) {
  if (t?.state !== "finished") return null;
  const where = String(t.labels?.where ?? ""), cut = where.indexOf(" / ");
  return { terminal: t.address, name: t.labels?.["pane-name"] || (cut < 0 ? "" : where.slice(cut + 3)), title: t.title ?? "", folder: t.cwd ?? "", at: t.finished_ms ?? null,
    // Closing a tab ends its program too: only one that ended by itself has a code worth showing.
    code: t.reason !== "killed" && t.exit_code ? t.exit_code : 0, ...resumed(t.argv) };
}
export async function closed([space, ...names]) {
  if (!space) return [];
  const list = (await hc(["ls", "--all", "--label", `herdr.space=${space}`]))?.terminals ?? [];
  const all = [...new Set([...list.filter((t) => t.state === "finished").slice(-80).map((t) => t.address), ...names])];
  return (await Promise.all(all.map((t) => hc(["get", t])))).map(factsOf).filter(Boolean);
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.stdout.write(JSON.stringify(await closed(process.argv.slice(2))));

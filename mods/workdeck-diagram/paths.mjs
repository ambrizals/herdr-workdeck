// Where draw.io lives and which one: shared by the server, the setup and the launcher.
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DATA = process.env.DIAGRAM_DATA || path.resolve(HERE, "../../data", path.basename(HERE));
/** What is downloaded: one commit of draw.io's repository, and the files used of it with their checksums. */
export const lock = () => JSON.parse(fs.readFileSync(path.join(HERE, "lock.json"), "utf8"));
export const STATE = path.join(DATA, "server.json");
export const EARLIER = path.join(DATA, "earlier");
export const versionDir = (version) => path.join(DATA, "versions", version);

/** Changes when these files do: a server from before an update is replaced once no diagram is open. */
export const code = () => crypto.createHash("sha256").update(fs.readdirSync(HERE).filter((f) => f.endsWith(".mjs") || f === "lock.json").sort().map((f) => fs.readFileSync(path.join(HERE, f))).join("\n")).digest("hex").slice(0, 16);
/** The key of one folder: only who can read server.json can make it. */
export const sign = (secret, root) => crypto.createHmac("sha256", secret).update(root).digest("hex").slice(0, 32);

/** The project diagrams of `cwd` belong to: the repository it is in, else the folder itself; never the whole home folder or disk. */
export function rootOf(cwd) {
  const home = os.homedir(), start = path.resolve(cwd || home), whole = (at) => at === home || at === path.dirname(at);
  if (whole(start)) return path.join(home, "Diagrams");
  for (let at = start; !whole(at); at = path.dirname(at)) if (fs.existsSync(path.join(at, ".git"))) return at;
  return start;
}

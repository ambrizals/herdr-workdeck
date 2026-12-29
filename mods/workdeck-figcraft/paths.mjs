// Where FigCraft lives and which release: shared by the server, the setup and the launcher.
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const DATA = process.env.FIGCRAFT_DATA || path.resolve(HERE, "../../data", path.basename(HERE));
export const VERSION = "0.21.0";
const SITE = `https://github.com/storytold/figcraft/releases/download/v${VERSION}`;
/** The two parts, with the checksums of the release's SHA256SUMS.txt. */
export const PARTS = {
  web: { url: `${SITE}/figcraft-web-${VERSION}.zip`, sha256: "d67f3efca648206a0c986edb2a23f1fecb8cab4ec7539682abadf1acdad20be9", folder: `figcraft-web-${VERSION}`, probe: "index.html" },
  cli: { url: `${SITE}/figcraft-cli-${VERSION}-macos-universal.zip`, sha256: "e07575ec28a6d822f2233983c6024c3457c151a453e27b486255443e1289a21f", folder: `figcraft-cli-${VERSION}-macos-universal`, probe: "figcraft-cli" },
};
export const partDir = (name) => path.join(DATA, name, PARTS[name].folder);
export const STATE = path.join(DATA, "server.json");

/** The folder designs of `cwd` belong to: the folder itself, but never the whole home folder or disk. */
export function rootOf(cwd) {
  const at = path.resolve(cwd || os.homedir());
  return at === os.homedir() || at === "/" ? path.join(os.homedir(), "Designs") : at;
}

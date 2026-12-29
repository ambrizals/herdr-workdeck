// Downloads FigCraft's web version and command-line tool, checked against the release's checksums.
//   node setup.mjs            both parts      node setup.mjs web|cli   one of them
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { DATA, PARTS, partDir, VERSION } from "./paths.mjs";

export const installed = (name) => fs.existsSync(path.join(partDir(name), PARTS[name].probe));

export async function install(name, tell = () => {}) {
  if (installed(name)) return partDir(name);
  const part = PARTS[name], dir = path.join(DATA, name), work = path.join(DATA, `.${name}-${process.pid}`);
  fs.rmSync(work, { recursive: true, force: true });
  fs.mkdirSync(work, { recursive: true });
  try {
    const answer = await fetch(part.url);
    if (!answer.ok) throw new Error(`The download answered ${answer.status}`);
    const total = Number(answer.headers.get("content-length")) || 0, sum = crypto.createHash("sha256"), zip = path.join(work, "part.zip"), out = fs.openSync(zip, "w");
    let got = 0;
    for await (const chunk of answer.body) { fs.writeSync(out, chunk); sum.update(chunk); got += chunk.length; tell(total ? got / total : 0); }
    fs.closeSync(out);
    if (sum.digest("hex") !== part.sha256) throw new Error("The download doesn't match its checksum, so it was thrown away");
    execFileSync("/usr/bin/unzip", ["-q", zip, "-d", path.join(work, "out")]);
    fs.mkdirSync(dir, { recursive: true });
    fs.rmSync(partDir(name), { recursive: true, force: true });
    fs.renameSync(path.join(work, "out", part.folder), partDir(name));
    return partDir(name);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  for (const name of process.argv.length > 2 ? process.argv.slice(2) : ["web", "cli"]) {
    if (!PARTS[name]) { console.error(`No such part: ${name}`); process.exit(2); }
    console.log(installed(name) ? `${name}: FigCraft ${VERSION} is already there` : `${name}: downloading FigCraft ${VERSION}…`);
    console.log(await install(name));
  }
}

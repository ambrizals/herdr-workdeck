// Writes lock.json for another version of draw.io. Look at what changed before you use it.
//   node make-lock.mjs v33.0.9        (asks GitHub which commit that is, downloads it and writes down each file)
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import zlib from "node:zlib";
import { HERE } from "./paths.mjs";
import { untar } from "./tar.mjs";

// What the editor itself loads, its shape libraries and pictures. Not: the viewers, templates (this mod has its own),
// other languages, plugins, and everything that talks to Google, Microsoft, Trello and the like.
const SCRIPTS = ["app.min", "bootstrap", "extensions.min", "main", "math-print", "orgchart.min", "PostConfig", "PreConfig", "shapes-14-6-5.min", "stencils.min", "elk/drawio-elk.min", "mermaid/drawio-mermaid.min", "plantuml/drawio-plantuml.min"];
const USED = [...SCRIPTS.map((x) => new RegExp(`^js/${x.replaceAll(".", "\\.")}\\.js$`)), /^(images|img|styles|math4|mxgraph\/(css|images)|stencils)\/.+/, /^resources\/dia\.txt$/, /^favicon\.ico$/];
const version = process.argv[2];
if (!/^v[\d.]+$/.test(version ?? "")) { console.error("Which version? For example: node make-lock.mjs v33.0.9"); process.exit(1); }
const ref = await (await fetch(`https://api.github.com/repos/jgraph/drawio/commits/${version}`, { headers: { accept: "application/vnd.github.sha" } })).text();
if (!/^[0-9a-f]{40}$/.test(ref)) throw new Error(`GitHub doesn't know ${version}`);
const url = `https://codeload.github.com/jgraph/drawio/tar.gz/${ref}`, r = await fetch(url), top = `drawio-${ref}/`, web = `${top}src/main/webapp/`, files = {};
let size = 0;
const counted = async function* () { for await (const c of r.body) { size += c.length; yield c; } };
await untar(Readable.from(counted()).pipe(zlib.createGunzip()), (n) => n === `${top}LICENSE` || (n.startsWith(web) && USED.some((u) => u.test(n.slice(web.length)))), (n, b) => {
  files[n === `${top}LICENSE` ? "LICENSE" : n.slice(web.length)] = crypto.createHash("sha256").update(b).digest("base64").replace(/=+$/, "");
});
fs.writeFileSync(path.join(HERE, "lock.json"), JSON.stringify({ version: version.slice(1), commit: ref, url, download: size, files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))) }, null, 1) + "\n");
console.log(`${Object.keys(files).length} files, ${(size / 1e6).toFixed(0)} MB to download`);

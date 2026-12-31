// Makes the pictures of the templates with draw.io itself, light and dark, in a Chrome without a window.
//   node make-previews.mjs          (needs Google Chrome; draw.io must have been downloaded: node setup.mjs)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { HERE } from "./paths.mjs";

const chrome = process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", list = JSON.parse(fs.readFileSync(path.join(HERE, "templates/index.json"), "utf8"));
const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "previews-"))), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const open = (o) => { const d = JSON.parse(execFileSync(process.execPath, [path.join(HERE, "open.mjs"), JSON.stringify(o)], { encoding: "utf8" })); if (d.error) throw new Error(d.error); return d; };
fs.mkdirSync(path.join(work, "project/.git"), { recursive: true });
const browser = spawn(chrome, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${work}/profile`, "--no-first-run", "--disable-extensions", "--window-size=1200,800", "about:blank"], { stdio: "ignore" });
try {
  let port;
  for (let i = 0; i < 100 && !port; i++) { await wait(100); try { port = fs.readFileSync(`${work}/profile/DevToolsActivePort`, "utf8").split("\n")[0]; } catch {} }
  const ws = new WebSocket((await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((x) => x.type === "page").webSocketDebuggerUrl), asked = new Map();
  let n = 0;
  await new Promise((r) => (ws.onopen = r));
  ws.onmessage = (e) => { const m = JSON.parse(e.data); asked.get(m.id)?.(m.result); asked.delete(m.id); };
  const send = (method, params) => new Promise((r) => { asked.set(++n, r); ws.send(JSON.stringify({ id: n, method, params })); }), js = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  await send("Page.navigate", { url: open({ do: "new", folder: `${work}/project`, name: "x", theme: "light" }).url });
  for (let i = 0; i < 80 && (await js("Boolean(document.querySelector('iframe')?.contentWindow?.wd)")) !== true; i++) await wait(200);
  await wait(800);
  for (const theme of ["light", "dark"]) for (const t of list) {
    const xml = fs.readFileSync(path.join(HERE, "templates", `${t.id}.drawio`), "utf8");
    const uri = await js(`new Promise((done) => { const f = document.querySelector("iframe").contentWindow; const on = (e) => { const m = JSON.parse(e.data); if (m.event === "export") { removeEventListener("message", on); done(m.data); } }; addEventListener("message", on);
      f.wd.show(${JSON.stringify(xml)}); f.wd.dark(${theme === "dark"}); f.postMessage(JSON.stringify({ action: "export", format: "png", scale: 1, border: 24, background: "#ffffff", theme: "${theme}", keepTheme: true, spin: null }), location.origin); })`);
    fs.writeFileSync(path.join(HERE, "templates", `${t.id}-${theme}.png`), Buffer.from(uri.split(",")[1], "base64"));
  }
  console.log(`${list.length * 2} pictures`);
  ws.close();
} finally { browser.kill(); await wait(300); fs.rmSync(work, { recursive: true, force: true, maxRetries: 5 }); }

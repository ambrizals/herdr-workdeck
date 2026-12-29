// Follows a Kilo Code subagent in a terminal while it runs, then opens it in Kilo Code itself. A second
// Kilo Code never updates a session another one is writing, so this reads the steps as they are saved.
// It only reads. Usage: node watch.mjs <session>
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isRunning } from "../workdeck-pane-controls/context.mjs";

const c = (code, s) => `\x1b[${code}m${s}\x1b[0m`;
// The steps hold whatever a command printed: no control characters may reach the terminal.
export const clean = (s) => String(s ?? "").replace(/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)?/g, "").replace(/\r\n?/g, "\n").replace(/\t/g, "  ").replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, "");
const cut = (s, most) => { const l = clean(s).trimEnd().split("\n"); return l.length > most ? [...l.slice(0, most), `… ${l.length - most} more lines`] : l; };
const block = (s, most) => cut(s, most).map((l) => `  ${c(90, "┃")} ${l}`).join("\n");

export function about(p) {
  const i = p.state?.input ?? {}, tool = p.tool ?? "tool";
  const what = i.command ?? i.filePath ?? i.pattern ?? i.url ?? i.query ?? i.description ?? i.name ?? p.state?.title ?? "";
  return `${tool === "bash" ? "$" : tool} ${clean(what).split("\n")[0].slice(0, 300)}`.trim();
}
export const ended = (p) => (p.type === "tool" ? ["completed", "error"].includes(p.state?.status) : p.type === "text" || p.type === "reasoning" ? !!p.time?.end || !p.time : true);
export function draw(p, role) {
  if (p.type === "text") {
    if (p.synthetic || p.ignored || !p.text?.trim()) return "";
    return role === "user" ? `${block(p.text, 40)}\n` : `${cut(p.text, 2000).map((l) => `  ${l}`).join("\n")}\n`;
  }
  if (p.type === "reasoning") {
    const ms = p.time?.end - p.time?.start;
    return p.text?.trim() ? c(33, `  + Thought${ms > 0 ? `: ${(ms / 1000).toFixed(1)}s` : ""}`) + "\n" : "";
  }
  if (p.type !== "tool") return "";
  const bad = p.state?.status === "error";
  const out = bad ? p.state.error : p.tool === "bash" ? p.state?.output : "";
  return `  ${bad ? c(31, "✗") : c(32, "✓")} ${c(1, about(p))}\n${out?.trim() ? `${block(out, 20)}\n` : ""}`;
}

async function main(id) {
  const { DatabaseSync } = await import("node:sqlite");
  const file = path.join(os.homedir(), ".local", "share", "kilo", "kilo.db");
  const db = new DatabaseSync(file, { readOnly: true, timeout: 2000 });
  const one = db.prepare("SELECT * FROM session WHERE id=?");
  const last = db.prepare("SELECT json_extract(data,'$.role') AS role, data, time_created AS at FROM message WHERE session_id=? ORDER BY time_created DESC, id DESC LIMIT 1");
  const steps = db.prepare("SELECT p.id, p.data, json_extract(m.data,'$.role') AS role FROM part p JOIN message m ON m.id=p.message_id WHERE p.session_id=? ORDER BY m.time_created, m.id, p.id");
  const out = process.stdout, shown = new Set();
  const FRAMES = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏";
  let frame = 0, now = "", tick = null, child = null;
  const line = () => out.write(`\r\x1b[2K  ${c(36, FRAMES[frame++ % 10])} ${now.slice(0, Math.max(10, (out.columns || 80) - 6))}`);
  const stop = () => { clearInterval(tick); if (child) child.kill("SIGTERM"); else out.write("\x1b[?25h"); process.exit(0); };
  for (const s of ["SIGTERM", "SIGHUP", "SIGINT"]) process.on(s, stop);
  const s0 = one.get(id);
  if (!s0) { out.write("  This subagent is no longer in Kilo Code's history.\n"); return; }
  out.write(`\x1b[?25l\x1b]2;${clean(s0.title)}\x07\n  ${c(1, clean(s0.title))}\n  ${c(90, "Live view. It opens in Kilo Code when the subagent is finished.")}\n\n`);
  tick = setInterval(line, 120);
  for (;;) {
    let text = "", doing = "Working…";
    try {
      const s = one.get(id), l = last.get(id), running = !!s && isRunning(s, l && { ...l, data: JSON.parse(l.data) }, Date.now());
      for (const r of steps.all(id)) {
        if (shown.has(r.id)) continue;
        const p = JSON.parse(r.data);
        if (running && !ended(p)) { doing = p.type === "tool" ? about(p) : p.type === "reasoning" ? "Thinking…" : "Writing…"; break; }
        shown.add(r.id);
        const d = draw(p, r.role);
        if (d) text += `${d}\n`;
      }
      now = doing;
      if (text) { out.write(`\r\x1b[2K${text}`); line(); }
      if (!running) break;
    } catch (e) { if (!/locked|busy/i.test(e.message)) throw e; }
    await new Promise((r) => setTimeout(r, 500));
  }
  clearInterval(tick);
  db.close();
  out.write("\r\x1b[2K\x1b[?25h");
  child = spawn("kilo", ["--session", id], { stdio: "inherit" });
  child.on("error", () => out.write(`  ${c(90, "Finished.")}\n`));
  child.on("exit", (code) => process.exit(code ?? 0));
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv[2]);

// What is left with each provider: `node balances.mjs` prints { at, rows: [...] }.
// Each app's own command asks its provider and handles its own sign-in; no key is read here.
//   Kilo Gateway  `kilo profile --json`: the credit balance (OpenCode uses the same account).
//   Claude        Claude Code's usage request, without sending a message: percent left of each limit.
//   Others (OpenAI, ...)  an API key can't ask for a balance: what Kilo and OpenCode recorded as
//                 spent this calendar month, from their local databases.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const num = (v) => (Number.isFinite(v) ? v : null);
const NAMES = { openai: "OpenAI", anthropic: "Anthropic API", google: "Google", openrouter: "OpenRouter", mistral: "Mistral", deepseek: "DeepSeek", xai: "xAI", groq: "Groq" };

export function kiloRow(text) {
  let d; try { d = JSON.parse(text); } catch { return null; }
  return num(d?.balance) === null ? null : { id: "kilo", name: "Kilo Gateway", usd: d.balance };
}
export function claudeRow(text) {
  for (const line of String(text).split("\n")) {
    let m; try { m = JSON.parse(line); } catch { continue; }
    if (m?.type !== "control_response" || m.response?.request_id !== "usage" || m.response.subtype !== "success") continue;
    const r = m.response.response ?? {}, l = r.rate_limits ?? {};
    const limit = (id, name, w) => (num(w?.utilization) === null ? null : { id, name, left: Math.max(0, Math.min(100, Math.round(100 - w.utilization))), resets: Date.parse(w.resets_at) || null });
    const limits = [limit("5h", "5 hours", l.five_hour), limit("week", "Week", l.seven_day)].filter(Boolean);
    return limits.length ? { id: "claude", name: "Claude", plan: r.subscription_type ?? null, limits } : null;
  }
  return null;
}
// Spent since `from`, by provider, without Kilo's own (it has a balance).
export function spentIn(db, from) {
  const has = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name)), out = {};
  for (const [table, where] of [["message", "json_extract(data,'$.role')='assistant'"], ["session_message", "type='assistant'"]]) {
    if (!has.has(table)) continue;
    for (const r of db.prepare(`SELECT coalesce(json_extract(data,'$.providerID'), json_extract(data,'$.model.providerID')) AS id, sum(json_extract(data,'$.cost')) AS usd
      FROM ${table} WHERE time_created>=? AND ${where} GROUP BY 1`).all(from)) if (r.id && r.id !== "kilo") out[r.id] = (out[r.id] ?? 0) + (num(r.usd) ?? 0);
  }
  return out;
}
export const spentRows = (by) => Object.entries(by).filter(([, usd]) => usd > 0).sort((a, b) => b[1] - a[1]).map(([id, usd]) => ({ id, name: NAMES[id] ?? id, spent: usd }));

function ask(cmd, args, input) {
  return new Promise((done) => {
    const env = { ...process.env }; delete env.ANTHROPIC_API_KEY;
    const child = spawn(cmd, args, { cwd: os.tmpdir(), env, stdio: ["pipe", "pipe", "ignore"] });
    let out = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), 20000);
    child.stdout.on("data", (d) => { if (out.length < 1e6) out += d; });
    child.stdin.on("error", () => {});
    child.on("error", () => { clearTimeout(timer); done(""); });
    child.on("close", () => { clearTimeout(timer); done(out); });
    child.stdin.end(input ?? "");
  });
}
async function main() {
  const now = new Date(), from = new Date(now.getFullYear(), now.getMonth(), 1).getTime(), by = {};
  const { DatabaseSync } = await import("node:sqlite");
  for (const app of ["opencode", "kilo"]) {
    const file = path.join(os.homedir(), ".local", "share", app, `${app}.db`);
    if (!fs.existsSync(file)) continue;
    try {
      const db = new DatabaseSync(file, { readOnly: true, timeout: 1000 });
      try { for (const [id, usd] of Object.entries(spentIn(db, from))) by[id] = (by[id] ?? 0) + usd; } finally { db.close(); }
    } catch { /* an unknown format */ }
  }
  const [kilo, claude] = await Promise.all([
    ask("kilo", ["profile", "--json"]).then(kiloRow),
    ask("claude", ["-p", "--safe-mode", "--no-session-persistence", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"],
      JSON.stringify({ type: "control_request", request_id: "usage", request: { subtype: "get_usage", skip_behaviors: true } }) + "\n").then(claudeRow),
  ]);
  process.stdout.write(JSON.stringify({ at: Date.now(), rows: [kilo, claude, ...spentRows(by)].filter(Boolean), failed: [!kilo && "kilo", !claude && "claude"].filter(Boolean) }));
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) await main();

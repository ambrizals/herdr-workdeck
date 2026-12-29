// Answers an agent from the Inbox, by pressing the keys a person would. Usage: node answer.mjs <terminal> <json>
//   { ask: the card (kind, text, options, id), pick: 1.. | allow: true | allow: false | reply: "text" }
// It reads the agent again first and presses nothing unless the same question is still on its screen.
// Prints { ok } or { ok: false, why }.
import fs from "node:fs";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { askOf } from "./asks.mjs";

const squeeze = (s) => String(s ?? "").replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "").replace(/[\s│┃╌─]+/g, "");
const ofAgent = (term) => /^(claude|opencode|kilo)/i.exec(term?.status?.app ?? "")?.[1].toLowerCase() ?? null;
// The keys, or why there are none. `screen` is what the terminal shows now.
export function plan(agent, now, want, screen) {
  const old = "It is asking something else now";
  const a = want.ask;
  if (!now || now.kind !== a.kind || now.text !== a.text || JSON.stringify(now.options) !== JSON.stringify(a.options)) return { why: old };
  const s = squeeze(screen);
  if (now.can === "reply" && typeof want.reply === "string") return want.reply.trim() ? { send: want.reply.trim() } : { why: "Nothing to send" };
  if (now.can === "pick" && Number.isInteger(want.pick) && want.pick >= 1 && want.pick <= now.options.length) {
    const from = s.lastIndexOf(squeeze(`1. ${now.options[0]}`));
    const there = from >= 0 && now.options.every((o, i) => s.indexOf(squeeze(`${i + 1}. ${o}`), from) >= 0) && s.lastIndexOf(squeeze(now.text)) >= 0;
    return there ? { keys: [String(want.pick)] } : { why: "Its question isn't on the screen" };
  }
  if (now.can === "allow" && typeof want.allow === "boolean") {
    const cmd = squeeze(now.sees);
    if (agent === "claude") {
      const lines = String(screen).split("\n"), at = lines.findLastIndex((l) => /^\s*(❯\s*)?1\.\s+Yes\s*$/.test(l)), top = lines.slice(0, Math.max(0, at)).findLastIndex((l) => /─{8}/.test(l));
      if (at < 0 || !squeeze(lines.slice(top, at).join("")).includes(cmd)) return { why: "This command isn't on its screen" };
      const no = lines.slice(at).map((l) => /^\s*(?:❯\s*)?(\d)\.\s+No\b/.exec(l)?.[1]).find(Boolean);
      return want.allow ? { keys: ["1"] } : no ? { keys: [no] } : { why: "It has no way to say no here" };
    }
    const from = s.lastIndexOf("Permissionrequired"), dialog = from < 0 ? "" : s.slice(from);
    if (!/Allowonce(Allowalways|Alwaysallow)Reject/.test(dialog) || !dialog.includes(cmd)) return { why: "This command isn't on its screen" };
    return { keys: want.allow ? ["enter"] : ["right", "right", "enter"] };
  }
  return { why: "This one needs its own window" };
}

// Without these a message says which terminal sent it, as if an agent wrote it.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^HC_/.test(k)));
const hc = (args, ms = 8000) => new Promise((done) => execFile("hc", args, { env, timeout: ms, maxBuffer: 32e6 }, (e, out, err) => done({ ok: !e, out: String(out), err: String(err) })));
const get = async (t) => { try { const d = JSON.parse((await hc(["get", t, "--json"])).out); return d.terminal ?? d; } catch { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function press(t, keys) {
  for (const k of keys) { if (!(await hc(["keys", t, k])).ok) return { ok: false, why: "It didn't take the key" }; await sleep(120); }
  return null;
}
export async function answer(t, want) {
  const term = await get(t);
  if (!term) return { ok: false, why: "Its window is gone" };
  const [now, screen] = await Promise.all([askOf(term), hc(["read", t])]);
  const p = plan(ofAgent(term), now, want, screen.out);
  if (p.why) return { ok: false, why: p.why };
  if (p.send) {
    const r = await hc(["send", t, "--", p.send], 75000);
    if (!r.ok) return { ok: false, why: "It didn't take the message" };
  } else {
    const r = await press(t, p.keys);
    if (r) return r;
    // A rejection may ask for a reason first: Enter leaves it empty.
    if (want.allow === false) for (let i = 0; i < 6; i++) {
      await sleep(200);
      const s = squeeze((await hc(["read", t])).out);
      if (s.lastIndexOf("Rejectpermission") > s.lastIndexOf("Permissionrequired")) { await press(t, ["enter"]); break; }
      if ((await get(t))?.status?.state !== "blocked") break;
    }
  }
  for (let i = 0; i < 20; i++) {
    await sleep(250);
    const x = await get(t), state = x?.status?.state;
    if (p.send ? state === "working" : state !== "blocked") return { ok: true };
    const y = await askOf(x).catch(() => null);
    if (!y || y.id !== now.id || y.text !== now.text) return { ok: true };
  }
  return { ok: false, why: "It hasn't reacted. Have a look at its window" };
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let r; try { r = await answer(process.argv[2], JSON.parse(process.argv[3])); } catch (e) { r = { ok: false, why: String(e.message).slice(0, 120) }; }
  process.stdout.write(JSON.stringify(r));
}

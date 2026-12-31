// What the usage bar and its popup of subagents show: words, colors, what fits, rows, totals, places and the
// timing of opening and closing. No app calls here, so it can be tested with node.
export const short = (n) => (n >= 999_500 ? `${(n / 1e6).toFixed(n % 1e6 >= 5e4 && n < 1e7 ? 1 : 0)}M` : n >= 1000 ? `${Math.round(n / 1000)}k` : String(Math.round(n)));
export const usd = (n) => (n < 0.01 ? "<$0.01" : n >= 1000 ? `$${Math.round(n).toLocaleString("en-US")}` : `$${n.toFixed(2)}`);
/** A price nobody knows is left out, never shown as $0. */
export const priced = (cost) => Number.isFinite(cost) && cost > 0;
export function took(ms) {
  const s = Math.max(0, Math.round((ms || 0) / 1000)), m = Math.floor(s / 60), two = (x) => String(x).padStart(2, "0");
  return s < 60 ? `${s}s` : m < 60 ? `${m}m ${two(s % 60)}s` : `${Math.floor(m / 60)}h ${two(m % 60)}m`;
}
/** "claude-sonnet-5-6" is "Sonnet 5.6"; other models keep their own name, without the provider. */
export function modelName(id) {
  if (!id) return "";
  const name = String(id).split("/").pop();
  const now = /^claude-(opus|sonnet|haiku|fable)-(\d)(?:[-.](\d))?(?:-\d{8})?$/.exec(name), old = /^claude-(\d)(?:-(\d))?-(opus|sonnet|haiku)(?:-\d{8}|-latest)?$/.exec(name);
  const word = (w) => w[0].toUpperCase() + w.slice(1);
  if (now) return `${word(now[1])} ${now[2]}${now[3] ? `.${now[3]}` : ""}`;
  return old ? `${word(old[3])} ${old[1]}${old[2] ? `.${old[2]}` : ""}` : name;
}
export const percent = (used, max) => (used > 0 && max > 0 ? Math.min(100, Math.round((used / max) * 100)) : null);
/** The theme color of the bar: one color, amber from 70 %, red from 90 %. */
export const tone = (pct) => (pct >= 90 ? "blocked" : pct >= 70 ? "working" : "accent");

/** What the bar says at rest. kind: "new" (no reply yet), "tokens" (no known limit) or "bar". */
export function reading(c) {
  const pct = percent(c.used, c.max);
  return {
    kind: !(c.used > 0) ? "new" : pct === null ? "tokens" : "bar",
    pct, tone: tone(pct ?? 0), tokens: short(c.used ?? 0),
    left: pct === null ? null : `${short(Math.max(0, c.max - c.used))} left`,
    cost: priced(c.cost) ? `${c.agent === "claude" ? "≈" : ""}${usd(c.cost)}` : null,
    model: c.used > 0 && c.model ? modelName(c.model) : null,
  };
}
/** The violet sign: how many run, else how many are done. */
export function sign(subs) {
  if (!subs?.total) return null;
  const running = subs.running > 0, count = running ? subs.running : subs.total;
  return { running, count, text: `${count} ${running ? "running" : "done"}` };
}

const textWidth = (s) => (s ? s.length * 6.8 : 0);
/** About how wide the bar is with these parts. */
export function barWidth(r, s, show) {
  let w = 16; // padding and border
  if (r.kind === "new") w += 80;
  else if (r.kind === "tokens") w += textWidth(r.tokens) + 6;
  else w += show.bar + 8 + textWidth(`${r.pct}%`) + 4;
  if (show.left && r.left) w += 8 + textWidth(r.left);
  if ((show.cost && r.cost) || (show.model && r.model)) w += 17;
  if (show.cost && r.cost) w += textWidth(r.cost);
  if (show.model && r.model) w += 8 + textWidth(r.model);
  if (s) w += 8 + 38 + textWidth(show.signShort ? String(s.count) : s.text);
  return Math.ceil(w);
}
// Left out in this order: the model, "left", the cost, then a short bar with only a number in the sign.
const STEPS = [
  { bar: 140, model: true, left: true, cost: true, signShort: false },
  { bar: 100, model: false, left: true, cost: true, signShort: false },
  { bar: 100, model: false, left: false, cost: true, signShort: false },
  { bar: 90, model: false, left: false, cost: false, signShort: false },
  { bar: 40, model: false, left: false, cost: false, signShort: true },
];
/** bar: the whole bar row's width, for the design's steps; room: what is left for the usage bar in it. short: in a pane. */
export function fit({ r, s, room, bar = Infinity, pane = false }) {
  let i = bar > 900 ? 0 : bar > 640 ? 1 : bar > 520 ? 3 : 4;
  const at = (n) => (pane && n === 0 ? { ...STEPS[0], bar: 90 } : pane && n < 3 ? { ...STEPS[n], bar: 90 } : STEPS[n]);
  while (i < STEPS.length - 1 && barWidth(r, s, at(i)) > room) i++;
  return at(i);
}

/** What the tooltip says: everything about the main agent's context and cost. */
export function tooltip(c, { click = true } = {}) {
  const name = modelName(c.model) || "the model", pct = percent(c.used, c.max), lines = [];
  if (!(c.used > 0)) lines.push("No reply in this session yet");
  else if (c.compacts) lines.push(`Context: ${short(c.used)} of ${short(c.max)}. Claude Code last compacted by itself at ${short(c.compacts)}${c.limit ? `; the model allows ${short(c.limit)}` : ""}.`);
  else if (c.max) lines.push(`Context: ${short(c.used)} of the ${short(c.max)} ${name} allows`);
  else lines.push(`Context: ${short(c.used)}; ${name}'s limit is unknown`);
  if (pct >= 90) lines.push("Nearly full: it will compact soon");
  else for (const [what, v] of parts(c)) lines.push(`${what}: ${short(v)}, ${Math.round((v / c.used) * 100)}%`);
  if (priced(c.cost)) {
    const n = c.subs?.total, others = n ? `, with its ${n} subagent${n === 1 ? "" : "s"}` : "";
    if (c.agent === "claude") lines.push(`This session at API prices: ≈${usd(c.cost)}${c.estimated ? ", the latest replies estimated" : ""}`, "On a Claude subscription this isn't an extra charge");
    else lines.push(`Spent in this session${others}: ${usd(c.cost)}, as ${c.agent === "kilo" ? "Kilo Code" : "OpenCode"} recorded it`, "Models without a price add nothing to it");
  } else if (c.used > 0) lines.push("No price known for this model");
  if (click) lines.push("Click for agent usage");
  return lines.join("\n");
}
/** What fills the context, for the tooltip: [words, tokens]. */
export function parts(c) {
  const k = c.kinds;
  if (!k || !(c.used > 0)) return [];
  return [["Reading files and searches", k.read], ["Writing and editing files", k.write], ["Running commands", k.run], ["Chat, thinking and instructions", Math.max(0, c.used - k.read - k.write - k.run)]].filter((x) => x[1] > 0);
}
export const legend = (c) => {
  const k = c?.kinds;
  if (!k) return [];
  return [["Reads", k.read, "ansi4"], ["Edits", k.write, "ansi2"], ["Commands", k.run, "ansi3"], ["Chat", Math.max(0, c.used - k.read - k.write - k.run), "dim"]].filter((x) => x[1] > 0).map(([name, v, color]) => ({ text: `${name} ${short(v)}`, color }));
};

export const FEW = 5;
export const STATE_WORD = { running: "Running", completed: "Completed", failed: "Failed", stopped: "Stopped" };
/** A row of the popup, and what a click on it opens (the same as view.js takes). */
export function row(x, agent, session) {
  const pct = percent(x.used, x.max);
  return {
    id: x.id, title: x.title, state: x.state, pct,
    context: pct === null ? "—" : `${pct}%`, tokens: x.used ? short(x.used) : "—", cost: priced(x.cost) ? usd(x.cost) : "—",
    time: took(x.ms), model: modelName(x.model) || "—",
    pick: { t: { address: x.id, status: x.running ? "working" : "idle" }, title: x.title, dir: x.dir, open: { agent, session, pick: x.id } },
    tip: `${x.title}\n${STATE_WORD[x.state] ?? "Stopped"} · ${x.agent || "subagent"}${x.model ? ` · ${modelName(x.model)}` : ""}\n${agent === "claude" ? "Click for its history" : "Click to open it, right-click for its history"}`,
  };
}
/** Everything the popup shows, or null without subagents. */
export function popupData(c, { all = false, viewing = null } = {}) {
  const subs = c?.subs;
  if (!subs?.total) return null;
  const list = [...subs.list].sort((a, b) => Boolean(b.running) - Boolean(a.running));
  const rows = (all ? list : list.slice(0, FEW)).map((x) => row(x, c.agent, subs.session));
  const more = subs.total - rows.length, unpriced = subs.unpriced ?? list.filter((x) => x.used && !priced(x.cost)).length;
  return {
    title: `${subs.total} subagent${subs.total === 1 ? "" : "s"}`,
    status: subs.running > 0 ? `${subs.running} running` : `${subs.total} done`, running: subs.running > 0,
    context: `${short(subs.used ?? 0)} context`,
    cost: priced(subs.cost) ? `${usd(subs.cost)}${unpriced ? "+" : ""}` : "—",
    unpriced: unpriced ? `${unpriced} without a known price.` : "",
    rows,
    // While all are asked for, those not read yet are on their way.
    more: more > 0 ? (all ? `Reading ${more} more…` : `${more} more: see all ${subs.total}…`) : "",
    all, viewing,
    main: { size: c.used > 0 ? (c.max ? `${short(c.used)} of ${short(c.max)}` : short(c.used)) : "New session", legend: legend(c), tip: tooltip(c, { click: false }) },
  };
}

// ---- Sizes and places. The popup's height is known from its rows: it rolls to exactly that.
export const WIDTH = 578, GAP = 4, EDGE = 8;
export const H = { pad: 6, head: 36, columns: 22, row: 32, more: 28, line: 9, main: 34 };
export const popupWidth = (win) => Math.min(WIDTH, Math.max(240, win - 2 * EDGE));
export const isNarrow = (width) => width < 540;
/** { card, list }: the card's height and its rows' part, which scrolls when the window is too low for all. */
export function popupHeight(d, room = Infinity) {
  const rest = 2 + 2 * H.pad + H.head + H.columns + (d.more ? H.more : 0) + H.line + H.main;
  const list = Math.min(d.rows.length * H.row, Math.max(H.row * 2, room - rest));
  return { card: rest + list, list };
}
/** Under the bar, lined up with its left edge, kept 8 px from the window's edges. The window starts at the bar's
 * bottom edge: the 4 px between them are part of the popup, so the pointer can cross them. */
export const place = (box, width, win) => ({ x: Math.round(Math.max(EDGE, Math.min(box.x, win - width - EDGE))), y: Math.round(box.y + box.height) });
export const inside = (box, p) => Boolean(box && p) && p.x >= box.x && p.x <= box.x + box.width && p.y >= box.y && p.y <= box.y + box.height;

// ---- When it opens and closes.
export const REST = 120, AWAY = 200, DOWN = 180, UP = 140;
export const closed = () => ({ phase: "closed", pinned: false, over: [], n: 0 });
/** One event: the new state, and what to do: { show }, { hide }, { remove }, { timer, ms, n }. */
export function step(s, e) {
  const out = [];
  let { phase, pinned, over, n } = s;
  const timer = (name, ms) => out.push({ timer: name, ms, n: ++n });
  const show = () => { phase = "open"; out.push({ do: "show" }); };
  const hide = () => { phase = "closing"; pinned = false; out.push({ do: "hide" }); timer("rolled", UP); };
  const drop = () => { if (phase !== "closed") out.push({ do: "remove" }); phase = "closed"; pinned = false; n++; };
  switch (e.type) {
    case "enter":
      over = [...over.filter((x) => x !== e.where), e.where];
      if (phase === "closed" && e.where === "bar") { phase = "waiting"; timer("rest", REST); }
      else if (phase === "closing") { n++; show(); }
      else if (phase === "open") n++; // back before it was time to close
      break;
    case "leave":
      over = over.filter((x) => x !== e.where);
      if (over.length) break;
      if (phase === "waiting") { phase = "closed"; n++; }
      else if (phase === "open" && !pinned) timer("away", AWAY);
      break;
    case "rest": if (phase === "waiting" && e.n === n) show(); break;
    case "away": if (phase === "open" && e.n === n && !over.length && !pinned) hide(); break;
    case "rolled": if (phase === "closing" && e.n === n) drop(); break;
    case "pin": // a click on the sign; a second one lets it go
      if (pinned && phase === "open") hide();
      else { pinned = true; n++; show(); }
      break;
    case "dismiss": // Esc, or a click elsewhere
      if (phase === "open") hide();
      else if (phase === "waiting") { phase = "closed"; n++; }
      break;
    case "drop": drop(); over = []; break; // another tab or space, or the terminal is gone
  }
  return [{ phase, pinned, over, n }, out];
}

// ---- A split: the top bar folds away. Its window tools are in a menu in each window's header; the right sidebar keeps
// its button and its tabs.
/** Only for a split of plain terminals: other windows (browser, files, database) have their tools in the top bar.
 * It stays too where it moves the window (no sidebar) or draws the window's buttons. */
export function folds({ panes = [], header = false, spacePage = false, buttons = false, sidebar = true } = {}) {
  return header && !spacePage && !buttons && sidebar && panes.length > 1 && panes.every((p) => p.terminal && !p.mod && !p.zoomed);
}
/** The menu's rows, the window's tools in the top bar's order. The right sidebar is not in it: it stays on screen. */
export function menuRows({ zoomed = false, canMove = false } = {}) {
  return [
    ...(canMove ? [{ id: "move", label: "Move to another workspace", icon: "mods/workdeck-pane-controls/move-space.svg" }] : []),
    { id: "right", label: "Split right", icon: "mods/workdeck-pane-controls/split-right.svg" },
    { id: "down", label: "Split down", icon: "mods/workdeck-pane-controls/split-down.svg" },
    { id: "zoom", label: zoomed ? "Restore window" : "Zoom window", icon: `mods/workdeck-pane-controls/${zoomed ? "unzoom" : "zoom"}.svg` },
    { id: "close", label: "Close window", icon: "mods/workdeck-pane-controls/close.svg" },
  ];
}
export const MENU = { width: 236, row: 30, pad: 5 };
export const menuHeight = (rows) => 2 + 2 * MENU.pad + rows.length * MENU.row;

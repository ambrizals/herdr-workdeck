// What is left with each provider, above Spaces in the sidebar. balances.mjs asks; this shows it.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { layout, run, theme, shared, exec, appHome, window } from "herdr";
import * as herdrAll from "herdr";

const EVERY = 10 * 60e3, HEAD = 40, ROW = 26;
const ICONS = { kilo: "mods/agent-usage/kilo.svg", claude: "icons/claude.svg" };
function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const found = find(child, id); if (found) return found; }
  return null;
}
// Never narrower than its minimum: dragged past it, the size goes on while the sidebar stops there.
const narrow = () => { const bar = find(layout(), "sidebar"); return Math.max(bar?.min ?? 0, bar?.size?.px ?? Infinity) < 160; };
const usd = (n) => (n > 0 && n < 0.01 ? "<$0.01" : `${n < 0 ? "-" : ""}$${Math.abs(n).toFixed(2)}`);
const two = (n) => String(n).padStart(2, "0");
const clock = (at) => { const d = new Date(at); return `${two(d.getHours())}:${two(d.getMinutes())}`; };
const day = (at) => { const d = new Date(at); return `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getDay()]} ${d.getDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getMonth()]}, ${clock(at)}`; };

export default class Balance extends View {
  init(_props, cx) {
    try { this.data = JSON.parse(localStorage.getItem("last") ?? "null"); } catch { this.data = null; }
    this.busy = false;
    this.tried = 0;
    if (typeof herdrAll.checking === "function" && herdrAll.checking()) return;
    this.refresh(cx);
    cx.timer.every(15000, (cx) => { if (window()?.active !== false && Date.now() - this.tried >= EVERY) this.refresh(cx); });
  }
  refresh(cx) {
    if (this.busy) return;
    this.busy = true;
    this.tried = Date.now();
    cx.notify();
    cx.spawn(async (cx) => {
      try {
        const r = await exec("/bin/sh", [`${appHome()}/mods/workdeck-topbar/node.sh`, `${appHome()}/mods/workdeck-balance/balances.mjs`], { timeout: 30000 });
        if (r.code === 0) {
          const now = JSON.parse(r.stdout);
          // A provider that didn't answer keeps its last reading, marked as old.
          for (const id of now.failed ?? []) {
            const old = this.data?.rows?.find((x) => x.id === id);
            now.rows.push(old ? { ...old, old: old.old ?? this.data.at } : { id, name: id === "kilo" ? "Kilo Gateway" : "Claude", missing: true });
          }
          const order = (x) => ["kilo", "claude"].indexOf(x.id) + 1 || 9;
          now.rows.sort((a, b) => order(a) - order(b));
          this.data = now;
          localStorage.setItem("last", JSON.stringify(now));
        }
      } catch { /* the last reading stays */ } finally { this.busy = false; cx.notify(); }
    });
  }
  // What a row says, its color and its explanation.
  words(t, r) {
    const old = r.old ? `\nCouldn't check just now: this is from ${day(r.old)}.` : "";
    if (r.missing) return { value: "unavailable", color: t.dim, tip: `${r.name} didn't answer. Its command may need a sign-in.` };
    if (r.limits) {
      const least = Math.min(...r.limits.map((l) => l.left));
      return { value: r.limits.map((l) => `${l.id === "week" ? "wk" : l.id} ${l.left}%`).join(" · ") + " left", color: least < 10 ? t.blocked : least < 25 ? t.working : t.foreground,
        tip: [`Claude${r.plan ? ` ${r.plan[0].toUpperCase()}${r.plan.slice(1)}` : ""} plan: what is left of each limit`, ...r.limits.map((l) => `${l.name}: ${l.left}% left${l.resets ? `, resets ${day(l.resets)}` : ""}`)].join("\n") + old };
    }
    if (r.spent !== undefined) return { value: `${usd(r.spent)} spent`, color: t.muted, tip: `${r.name}: spent this month in Kilo and OpenCode, as they recorded it.\nAn API key can't ask for its balance: see the provider's billing page.` };
    return { value: usd(r.usd), color: r.usd < 0.5 ? t.blocked : r.usd < 1 ? t.working : t.foreground, tip: `${r.name}: credit left, shared by Kilo and OpenCode${old}` };
  }
  render() {
    const t = theme(), small = narrow(), rows = this.data?.rows ?? [];
    const px = (small ? 8 : HEAD) + Math.max(1, rows.length) * ROW + 10;
    if (!(typeof herdrAll.checking === "function" && herdrAll.checking()) && this.fitted !== px) {
      this.fitted = px;
      if (find(layout(), "balance")?.size?.px !== px) run("layout.resize", { id: "balance", px });
    }
    if (shared("space.windows")?.only) return v_flex().id("balance-root").size_full().overflow_hidden().bg(t.chrome).px(16).text_size(12.5)
      .child(div().h(HEAD).pt(14).flex_none().text_size(12).text_color(t.dim).child("Balance"))
      .children(rows.map((r) => { const w = this.words(t, r); return h_flex().id(`balance-${r.id}`).h(ROW).flex_none().items_center().justify_between().tooltip(w.tip)
        .child(div().min_w(0).truncate().text_color(t.foreground).child(r.name)).child(div().flex_none().text_size(12).text_color(t.muted).child(w.value)); }));
    const list = rows.map((r) => {
      const w = this.words(t, r), icon = svg(ICONS[r.id] ?? "mods/agent-usage/other.svg").size(14).flex_none().text_color(t.muted);
      const row = h_flex().id(`balance-${r.id}`).h(ROW).flex_none().items_center().gap(8).tooltip(small ? `${r.name}: ${w.value}\n${w.tip}` : w.tip);
      return small ? row.justify_center().child(icon)
        : row.px(8).child(icon).child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(r.name))
          .child(div().flex_none().text_size(12).font_medium().text_color(r.old ? t.dim : w.color).child(w.value));
    });
    const root = v_flex().id("balance-root").size_full().overflow_hidden().bg(t.chrome).text_size(13).border_b(1).border_color(t.border);
    if (small) return root.pt(6).children(list);
    return root
      .child(h_flex().h(HEAD).pt(14).pb(5).flex_none().pl(16).pr(12).items_center().justify_between()
        .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Balance"))
        .child(div().id("balance-refresh").size(22).flex_none().flex().items_center().justify_center().rounded(5).text_color(t.muted)
          .tooltip(this.busy ? "Checking…" : this.data ? `Checked at ${clock(this.data.at)}. Click to check again.` : "Check now")
          .hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => this.refresh(cx))
          .child(this.busy ? svg("mods/workspace-chrome/spinner.svg").size(12).text_color(t.muted).spin(900) : svg("mods/agent-usage/refresh.svg").size(13))))
      .child(v_flex().pl(8).pr(14).children(list.length ? list : [h_flex().h(ROW).px(8).items_center().text_color(t.dim).child(this.busy ? "Checking…" : "No reading yet")]));
  }
}

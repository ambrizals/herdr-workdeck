import { View, div, svg, image } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { appHome, readTextFile, theme, spaces, panes, knownAgents, run, openOverlay, closeOverlay, props, window, keys, shared, setShared } from "herdr";

// The last agents each machine reported, shown at once while knownAgents() checks again.
const KNOWN = "new-menu.agents";

function formatShortcut(keys, mac) {
  const labels = mac
    ? { control: "⌃", alt: "⌥", shift: "⇧", platform: "⌘", function: "Fn" }
    : { control: "Ctrl", alt: "Alt", shift: "⇧", platform: "Super", function: "Fn" };
  const modifier = new Map([
    ["ctrl", "control"], ["alt", "alt"], ["shift", "shift"], ["fn", "function"],
    ["cmd", "platform"], ["super", "platform"], ["win", "platform"],
    ["secondary", mac ? "platform" : "control"],
  ]);
  const keyLabels = new Map([...Object.entries(labels), ["escape", "Esc"], ["pageup", "Page Up"], ["pagedown", "Page Down"]]);
  const lowerAscii = text => text.replace(/[A-Z]/g, letter => letter.toLowerCase());

  return (keys ?? "").split(/\p{White_Space}+/u).filter(Boolean).map(stroke => {
    const parts = stroke.split("-");
    const held = new Set();
    let key;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const lower = lowerAscii(part);
      const mod = modifier.get(lower);
      if (mod) {
        held.add(mod);
      } else if (i === parts.length - 1) {
        if (/^[A-Z]$/.test(part)) held.add("shift");
        key = lower;
      } else if (parts[i + 1] === "" && stroke.endsWith("-")) {
        key = "-";
        break;
      } else if (parts[i + 1].length > 1 && parts[i + 1].startsWith(">")) {
        key = part;
        i++;
      } else {
        return stroke;
      }
    }
    // A modifier-only stroke presses the first held key in GPUI's priority order.
    if (key === undefined) {
      key = ["shift", "control", "alt", "platform", "function"].find(mod => held.has(mod));
      if (key === undefined) return stroke;
      held.delete(key);
    }
    const first = [...key][0] ?? "";
    const label = keyLabels.get(key) ?? first.toUpperCase() + key.slice(first.length);
    return [...Object.keys(labels).filter(mod => held.has(mod)).map(mod => labels[mod]), label].join(mac ? "" : " ");
  }).join(", ");
}

function shortcut(name) {
  const k = keys().find(b => b.section === "global" && b.action === name);
  return formatShortcut(k?.keys, window()?.platform === "macos");
}

// The key whose binding opens `mod` in a tab (an object action in keys.json).
function modShortcut(mod) {
  const k = keys().find(b => b.section === "global" && JSON.stringify(b.action ?? "").includes(mod));
  return formatShortcut(k?.keys, window()?.platform === "macos");
}

export default class NewMenu extends View {
  init(_props, cx) {
    // Only with the Cockpit browser mod installed.
    this.web = this.fig = this.draw = this.diagram = false;
    readTextFile(`${appHome()}/mods/cockpit-browser/pages.js`).then((x) => { if (x) { this.web = true; cx.notify(); } }).catch(() => {});
    readTextFile(`${appHome()}/mods/workdeck-figcraft/mod.json`).then((x) => { if (x) { this.fig = true; cx.notify(); } }).catch(() => {});
    readTextFile(`${appHome()}/mods/workdeck-draw/mod.json`).then((x) => { if (x) { this.draw = true; cx.notify(); } }).catch(() => {});
    readTextFile(`${appHome()}/mods/workdeck-diagram/mod.json`).then((x) => { if (x) { this.diagram = true; cx.notify(); } }).catch(() => {});
    const machine = spaces().find(s => s.active)?.machine;
    const where = machine ?? "";
    this.agents = shared(KNOWN)?.[where] ?? [];
    this.handle = cx.focus_handle();
    this.handle.focus();
    cx.spawn(async cx => {
      try {
        this.agents = await knownAgents({ on: machine });
        setShared(KNOWN, { ...shared(KNOWN), [where]: this.agents });
      }
      catch { this.failed = true; }
      cx.notify();
    });
  }
  row(id, icon, name, action, hint = "", enabled = true, about = "") {
    const t = theme();
    return h_flex().id(id).h(31).px(9).gap(10).rounded(7).items_center().flex_none()
      .text_color(enabled ? t.foreground : t.dim).when(enabled, el => el.hover(s => s.bg(t.selected)))
      .on_click(() => { if (enabled) { closeOverlay(props().overlay); action(); } })
      .child(icon).child(h_flex().flex_1().min_w(0).gap(7).items_center().child(name).when(Boolean(about), el => el.child(div().min_w(0).truncate().text_size(11).text_color(t.dim).child(about)))).child(div().text_size(11).text_color(t.dim).child(hint));
  }
  // Where a row's page opens: a tab here, or the computer's own browser. A click changes it for next time too.
  opens(what, t) {
    const own = shared("web.opens")?.[what] === "own";
    return h_flex().id(`opens-${what}`).h(20).px(8).gap(5).items_center().rounded(10).border(1).border_color(t.border).text_color(own ? t.foreground : t.dim).cursor_pointer()
      .hover(s => s.bg(t.hover).text_color(t.foreground))
      .tooltip(own ? "Opens in your own browser. Click to open it in a tab" : "Opens in a tab. Click to open it in your own browser")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => { cx.stop_propagation(); setShared("web.opens", { ...(shared("web.opens") ?? {}), [what]: own ? "tab" : "own" }); cx.notify(); })
      .when(own, el => el.child(svg("mods/workdeck-topbar/icons-external.svg").size(11).text_color(t.foreground))).child(own ? "browser" : "tab");
  }
  render() {
    const t = theme(), off = new Set(shared("modules.off") ?? []); // turned off in Setup check
    const db = !off.has("db"), kube = !off.has("kube"), fig = this.fig && !off.has("figcraft"), draw = this.draw && !off.has("draw"), diagram = this.diagram && !off.has("diagram"), tests = !off.has("tests");
    const space = spaces().find(s => s.active);
    const startAgent = agent => run("tab.new", { space: space?.id, argv: agent.run });
    const installed = this.agents.filter(a => a.installed);
    const choices = this.failed ? installed : [...installed, ...this.agents.filter(a => !a.installed).slice(0, 2)];
    return v_flex().min_h(0).w_full().h(Math.min(634, 206 + (tests ? 31 : 0) + (db ? 31 : 0) + (kube ? 31 : 0) + (fig ? 31 : 0) + (draw ? 31 : 0) + (diagram ? 31 : 0) + Math.max(1, choices.length + (this.failed ? 1 : 0)) * 31)).bg(t.popover).p(5).text_size(12.8)
      .id("new-menu").track_focus(this.handle)
      .on_key_down((e) => {
        if (e.modifiers.control || e.modifiers.platform || e.modifiers.alt) return;
        const agent = /^[1-9]$/.test(e.key) ? installed[Number(e.key) - 1] : null;
        if (!agent) return;
        closeOverlay(props().overlay);
        startAgent(agent);
      })
      .child(this.row("terminal", svg("icons/shell.svg").size(14), "Terminal", () => run("tab.new", { space: space?.id }), shortcut("tab.new")))
      .when(db, el => el.child(this.row("db-explorer", svg("mods/workdeck-new-menu/database.svg").size(14).text_color(t.foreground), "DB Explorer",
        () => run("tab.new", { space: space?.id, mod: "workdeck-db-explorer", name: "DB Explorer" }), modShortcut("workdeck-db-explorer"))))
      .when(kube, el => el.child(this.row("kube", svg("mods/kube/icons/kube.svg").size(14).text_color(t.foreground), "Kubernetes",
        () => run("tab.new", { space: space?.id, mod: "kube", name: "Kubernetes" }), modShortcut("Kubernetes"))))
      .when(tests && !space?.machine, el => el.child(this.row("tests", svg("mods/workdeck-tests/icons/tests.svg").size(14).text_color(t.foreground), "Tests", () => run("workdeck-topbar.tests"))))
      .when(this.web, el => el.child(this.row("browser", svg("mods/cockpit-browser/icons/globe.svg").size(14).text_color(t.foreground), "Browser",
        () => shared("web.opens")?.browser === "own" ? run("workdeck-topbar.outside") : run("tab.new", { space: space?.id, mod: "cockpit-browser", name: "Browser", props: { terminal: panes().find(p => p.focused)?.terminal ?? null } }), this.opens("browser", t))))
      .when(fig && !space?.machine, el => el.child(this.row("figcraft", svg("mods/workdeck-figcraft/icons/pen.svg").size(14).text_color(t.foreground), "FigCraft", () => run("workdeck-topbar.designs"), this.web ? this.opens("figcraft", t) : "in your browser")))
      .when(draw && !space?.machine, el => el.child(this.row("drawing", svg("mods/workdeck-draw/icons/pencil.svg").size(14).text_color(t.foreground), "Drawing", () => run("workdeck-topbar.drawings"), this.web ? this.opens("drawing", t) : "in your browser", true, diagram ? "quick sketch" : "")))
      .when(diagram && !space?.machine, el => el.child(this.row("diagram", svg("mods/workdeck-diagram/icons/diagram.svg").size(14).text_color(t.foreground), "Diagram", () => run("workdeck-topbar.diagrams"), this.web ? this.opens("diagram", t) : "in your browser", true, "detailed")))
      .child(div().px(9).pt(8).pb(4).text_size(11).text_color(t.dim).child("Start an agent"))
      .child(v_flex().flex_1().min_h(0).overflow_y_scrollbar()
        .children(choices.map((a, i) => this.row(a.key, a.tint ? svg(a.icon).size(14).text_color(t.foreground) : image(a.icon).size(14), a.name,
          () => startAgent(a), a.installed ? (i < 9 ? String(i + 1) : "") : "not installed", a.installed)))
        .when(this.failed || this.agents.length === 0, el => el.child(div().px(9).py(6).text_color(t.dim).child(this.failed ? "Could not check installed agents" : "Checking installed agents…"))))
      .child(div().h(1).mx(4).my(5).bg(t.border))
      .child(this.row("space", div().w(14).child("+"), "New space", () => run("space.new"), shortcut("space.new")))
      .child(this.row("worktree", svg("mods/workspace-chrome/branch.svg").size(14), "New worktree…", () => openOverlay({ mod: "worktree", kind: "dialog", width: 460, height: 280, props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action: "new" } }), "", Boolean(space)))
      .child(this.row("worktree-open", svg("mods/workspace-chrome/branch.svg").size(14), "Open worktree\u2026", () => openOverlay({ mod: "worktree", kind: "dialog", width: 560, height: 480, props: { space: space?.id, folder: panes().find(p => p.focused)?.cwd, action: "open" } }), "", Boolean(space)));
  }
}

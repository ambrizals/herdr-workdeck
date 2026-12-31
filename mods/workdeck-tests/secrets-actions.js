// What Secrets does: asking the helper, the windows' steps, and the check before a run. Methods of the Tests view
// (main.js adds them to it).
import * as api from "./api.js";
import { casesOf, missingIn, runAsked, trimLineEnds } from "./secret-model.js";
import { SecretField } from "./secret-input.js";
import { askAllow, askDelete, newWindow, safeWindow, setWindow } from "./secrets-dialogs.js";
import { askStartup } from "./startup-dialogs.js";

export const secretsActions = {
  /** Looks up which names are set. Entries are looked up, not read. */
  async loadSecrets(cx) {
    if (this.lookingUp) { this.lookAgain = true; return this.lookingUp; }
    this.lookingUp = (async () => {
      do {
        this.lookAgain = false;
        try {
          const r = await api.secrets(this.folder, "list");
          if (r.ok) { this.secrets = r; this.secretsError = null; } else this.secretsError = r.message;
        } catch (e) { this.secretsError = String(e?.message ?? e); }
        cx.notify();
      } while (this.lookAgain);
      this.lookingUp = null;
    })();
    return this.lookingUp;
  },

  secretNamed(name) { return this.secrets?.names.find((n) => n.name === name) ?? null; },
  /** The names without any value: the number on the tab. */
  unset() { return (this.secrets?.names ?? []).filter((n) => n.used && !n.envVar && !n.entries.length); },
  missingHere() { return this.secrets ? missingIn(this.secrets.names, this.environment()?.name) : []; },

  // ---------------------------------------------------------------- set, replace, remove

  /** `how`: { env, replace, setAt, from: "run" | "list" } */
  openSet(name, how, cx) {
    setWindow(this, name, how, cx);
  },

  newSecret(cx) { newWindow(this, cx); },

  secretField(options) { return new SecretField(options); },

  /** Saves what is in the field for `s` ({ name, env, field }); sets s.error or s.phase = "saved". */
  async saveSecret(s, cx) {
    const value = trimLineEnds(s.field.value);
    if (s.phase === "saving" || !value || s.field.broken || !s.name) return false;
    s.phase = "saving";
    s.error = null;
    cx.notify();
    const r = await api.sendSecret(this.folder, { name: s.name, env: s.env, value });
    if (!r.ok) { s.phase = "edit"; s.error = r.message; cx.notify(); return false; }
    s.field.wipe(cx);
    cx.notify(); // draws the window without the field before the field is given back
    await this.loadSecrets(cx);
    s.phase = "saved";
    cx.notify();
    return true;
  },

  askRemoveSecret(name, env, cx) { askDelete(this, name, env, cx); },

  secretCommand(command, input, cx, done = null) {
    cx.spawn(async (cx) => {
      try {
        const r = await api.secrets(this.folder, command, input);
        if (!r.ok) this.runMessage = { title: "Nothing was changed", lines: [r.message] };
        else done?.(r, cx);
      } catch (e) { this.runMessage = { title: "Nothing was changed", lines: [String(e?.message ?? e)] }; }
      await this.load(cx);
      await this.loadSecrets(cx);
    });
  },

  takeOver(name, cx) { this.secretCommand("takeover", { name }, cx); },
  notSecret(id, cx) { this.secretCommand("not-secret", { id }, cx); },
  moveFound(id, cx) {
    this.secretCommand("move", { id }, cx, (r) => {
      this.runMessage = { ok: true, title: `${r.name} is in Secrets, and ${r.file} has its name.`, lines: ["If the old value was already committed, change the password too."] };
    });
  },

  showSafety(cx) { safeWindow(this, cx); },
  setAsk(key, on, cx) {
    this.secrets.ask = { ...this.secrets.ask, [key]: on };
    cx.spawn(async (cx) => {
      try { await api.secrets(this.folder, "ask", this.secrets.ask); } catch (e) { this.runMessage = { title: "Not changed", lines: [String(e?.message ?? e)] }; }
      await this.loadSecrets(cx);
    });
    cx.notify();
  },

  // ---------------------------------------------------------------- before a run

  /** Looks what the run needs: stops with the choice when a value is missing, asks when the environment asks. */
  checkRun(args, cx) {
    if (this.checkingRun) return;
    this.checkingRun = true;
    this.stopped = null;
    cx.spawn(async (cx) => {
      const asked = runAsked(args);
      let plan = null;
      try { plan = await api.secrets(this.folder, "plan", { environment: asked.env, ids: asked.ids, feature: asked.feature, noStart: args.includes("--no-start") }); } catch { /* the run says what is wrong */ }
      this.checkingRun = false;
      // --failed and the like are not planned: the run itself checks.
      if (!plan?.ok) return this.start(args, cx, true);
      if (plan.missing.length && !asked.skip) {
        this.stopped = { args, plan };
        await this.loadSecrets(cx);
        return cx.notify();
      }
      const go = (args, cx) => {
        if (!plan.ask) return this.start(args, cx, true);
        askAllow(this, plan, async (cx) => {
          await api.secrets(this.folder, "allow", { environment: plan.environment });
          this.start(args, cx, true);
        }, cx);
      };
      // Startup commands that are new or have changed: shown first. Nothing starts without a yes.
      if (plan.start) return askStartup(this, { environment: plan.environment, steps: plan.start }, { allow: (cx) => go(args, cx), without: (cx) => go([...args, "--no-start"], cx) }, cx);
      go(args, cx);
    });
  },

  runOthers(cx) {
    const s = this.stopped;
    this.stopped = null;
    if (s) this.checkRun([...s.args, "--skip-missing"], cx);
  },

  /** The cases of a shown run that waited for a value that is set now. */
  waitedFor(name) {
    return casesOf([this.secretNamed(name)].filter(Boolean));
  },
};

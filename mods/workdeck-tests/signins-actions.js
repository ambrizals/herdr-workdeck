// What Sign-ins does: reading the sign-ins with the cases that use each, saving the form into tests/config.yaml,
// removing one, and adding a case to one or taking it out. Methods of the Tests view (main.js adds them to it).
import * as api from "./api.js";
import * as S from "./signin-model.js";
import { addCase, askRemoveSign } from "./signins-dialogs.js";

const clone = (v) => JSON.parse(JSON.stringify(v));
const CHANGED = "tests/config.yaml was changed on disk meanwhile. It was read again: look, and save once more.";

export const signInsActions = {
  /** Reads the sign-ins and who uses them. One reading at a time. */
  async loadSignIns(cx) {
    if (this.signReading) { this.signAgain = true; return this.signReading; }
    this.signReading = (async () => {
      do {
        this.signAgain = false;
        try {
          const r = await api.command(this.folder, "sign-ins");
          if (r.ok) { this.signs = r; this.signError = null; this.syncSign(); }
          else this.signError = (r.messages ?? [r.reason]).join(" ");
        } catch (e) { this.signError = String(e?.message ?? e); }
        cx.notify();
      } while (this.signAgain);
      this.signReading = null;
    })();
    return this.signReading;
  },

  signNamed(name) { return this.signs?.sign_ins.find((s) => s.name === name) ?? null; },
  signDirty() { const e = this.signDraft; return Boolean(e) && !e.local && (e.isNew || !S.sameSign(e.d, e.was)); },

  /** The form beside what was just read: kept while it has changes, else filled again. */
  syncSign() {
    const e = this.signDraft, list = this.signs.sign_ins;
    if (e?.isNew || (e && this.signDirty() && list.some((s) => s.name === e.from))) return;
    const name = e && list.some((s) => s.name === e.from) ? e.from : this.narrowSigns ? null : list[0]?.name ?? null;
    this.openSign(name);
  },

  releaseSignFields() { for (const name of [...this.fields.all.keys()]) if (name.startsWith("sign-")) this.fields.release(name); },

  openSign(name) {
    this.releaseSignFields();
    this.signErrors = null;
    const s = name ? this.signNamed(name) : null;
    if (!s) { this.signDraft = null; return; }
    // A sign-in of config.local.yaml alone is shown as it is, and changed in that file.
    const d = S.fromFile(name, s.edit ?? s.shown);
    this.signDraft = { from: name, d, was: clone(d), isNew: false, local: !s.edit, ui: Boolean(d.ui_case) };
  },

  pickSign(name, cx) {
    if (this.signDirty() && name !== this.signDraft.from) { this.signErrors = ["Save or discard these changes first."]; return cx.notify(); }
    this.signNote = null;
    this.signTook = null;
    this.signAll = false;
    this.openSign(name);
    cx.notify();
  },

  /** A sign-in that is not in the file yet; `from`: one to copy. */
  newSign(cx, from = null) {
    if (this.signDirty()) { this.signErrors = ["Save or discard these changes first."]; return cx.notify(); }
    if (!this.signs) return;
    this.releaseSignFields();
    const names = this.signs.sign_ins.map((s) => s.name);
    const d = from ? S.fromFile(S.freeName(from.name, names), from.edit ?? from.shown) : S.blank(S.freeName("customer", names));
    // Nothing to compare a new one with: it is saved when asked.
    this.signDraft = { from: d.name, d, was: clone(d), isNew: true, local: false, ui: Boolean(d.ui_case) };
    this.signErrors = null;
    this.signNote = null;
    cx.notify();
  },

  duplicateSign(cx) { const s = this.signNamed(this.signDraft?.from); if (s) this.newSign(cx, s); },

  discardSign(cx) {
    const e = this.signDraft;
    this.signDraft = null;
    this.openSign(e && !e.isNew ? e.from : this.narrowSigns ? null : this.signs?.sign_ins[0]?.name ?? null);
    cx.notify();
  },

  saveSign(cx) {
    const e = this.signDraft;
    if (!e || e.local || this.savingSign) return;
    const others = this.signs.sign_ins.map((s) => s.name).filter((n) => e.isNew || n !== e.from);
    const problems = S.draftProblems(e.d, others, this.data.cases);
    if (problems.length) { this.signErrors = problems; return cx.notify(); }
    const name = e.d.name.trim();
    this.savingSign = true;
    this.signErrors = null;
    this.signNote = null;
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try { r = await api.command(this.folder, "signin-save", { seen: this.signs.seen, name, was: e.isNew ? null : e.from, next: S.toFile(e.d) }); } catch (err) { r = { ok: false, messages: [String(err?.message ?? err)] }; }
      if (r.ok) {
        // Saved: the form is what the file has, and it is filled from the file when that is read.
        if (this.signDraft === e) this.signDraft = { ...e, from: name, isNew: false, was: clone(e.d) };
        this.signNote = r.messages?.length ? ["Saved. These comments went with the change:", ...r.messages] : null;
      } else this.signErrors = r.reason === "changed" ? [CHANGED] : r.messages ?? [r.reason];
      await this.load(cx);
      await this.loadSignIns(cx);
      this.savingSign = false;
      cx.notify();
    });
  },

  askRemoveSign(cx) { const s = this.signNamed(this.signDraft?.from); if (s) askRemoveSign(this, s, cx); },

  removeSign(name, cx) {
    cx.spawn(async (cx) => {
      let r;
      try { r = await api.command(this.folder, "signin-save", { seen: this.signs.seen, name, was: name, next: null }); } catch (err) { r = { ok: false, messages: [String(err?.message ?? err)] }; }
      if (r.ok) { this.signDraft = null; this.signNote = r.messages?.length ? [`Removed ${name}. These comments went with it:`, ...r.messages] : null; }
      else this.signErrors = r.reason === "changed" ? [CHANGED] : r.messages ?? [r.reason];
      await this.load(cx);
      await this.loadSignIns(cx);
      cx.notify();
    });
  },

  addSignCase(cx) { const s = this.signNamed(this.signDraft?.from); if (s && !this.signDirty()) { this.signTook = null; addCase(this, s.name, cx); } },

  /** Takes a case out of the shown sign-in: it signs in as nobody. What it was is kept for Undo. */
  dropSignCase(id, cx) {
    const s = this.signNamed(this.signDraft?.from), c = s?.cases.find((x) => x.id === id);
    if (!c || this.signBusy || this.signDirty()) return;
    this.signBusy = true;
    this.signTook = null;
    cx.spawn(async (cx) => {
      const ok = await this.applySignCases(s.name, { use: [], drop: [id] }, cx);
      this.signBusy = false;
      if (ok) this.signTook = { id, name: s.name, fresh: c.login === "fresh" };
      cx.notify();
    });
  },

  undoDropSign(cx) {
    const u = this.signTook;
    if (!u || this.signBusy) return;
    this.signBusy = true;
    this.signTook = null;
    cx.spawn(async (cx) => {
      await this.applySignCases(u.name, { use: [u.id], drop: [], fresh: u.fresh ? [u.id] : [] }, cx);
      this.signBusy = false;
      cx.notify();
    });
  },

  /** The cases that start and stop using a sign-in: { use, drop, fresh }. Answers whether all of them were changed. */
  async applySignCases(name, change, cx) {
    let r;
    try { r = await api.command(this.folder, "signin-use", { name, use: change.use, drop: change.drop, fresh: change.fresh ?? [], seen: this.signs.files }); } catch (err) { r = { ok: false, messages: [String(err?.message ?? err)], done: [] }; }
    if (!r.ok) {
      const done = r.done?.length ? [`Changed before it stopped: ${r.done.join(", ")}.`] : [];
      this.signErrors = r.reason === "changed" ? ["A case file was changed on disk meanwhile. It was read again: try once more.", ...done] : [...(r.messages ?? [r.reason]), ...done];
    } else {
      this.signErrors = null;
      this.signNote = r.messages?.length ? ["Saved. These comments went with the change:", ...r.messages] : null;
    }
    await this.load(cx);
    await this.loadSignIns(cx);
    cx.notify();
    return r.ok;
  },

  /** A case of the list, in Cases. */
  openSignCase(id, cx) {
    this.setView("cases", cx);
    this.pick(id, cx);
  },
};

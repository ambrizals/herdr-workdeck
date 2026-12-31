// Which secrets each case needs (itself, through the cases it needs, and through its sign-in) and where each name is
// written. Logic only; tested in secrets-uses.test.mjs.
import { CONFIG } from "./config.mjs";
import { secretNames } from "./secrets.mjs";

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

/** Map of case id to { names: Set, why: Map(name -> words) } for the cases of a loaded project. */
export function needsByCase(project) {
  const byId = new Map(project.cases.map((c) => [c.id, c])), signs = project.config.sign_ins, out = new Map();
  const visit = (id, open) => {
    if (out.has(id)) return out.get(id);
    const c = byId.get(id), why = new Map();
    if (!c || open.has(id)) return { names: new Set(), why };
    open.add(id);
    const add = (name, words) => { if (!why.has(name)) why.set(name, words); };
    for (const n of secretNames(JSON.stringify({ data: c.data, rows: c.rows }))) add(n, "this case uses it");
    const sign = c.signed_in_as ? signs[c.signed_in_as] : null;
    if (sign) for (const n of sign.secrets) add(n, `this case signs in as ${cap(c.signed_in_as)}`);
    const below = c.needs.map((n) => n.case);
    if (c.type === "ui" && sign?.ui_case && sign.ui_case !== id) below.push(sign.ui_case);
    for (const next of below) for (const n of visit(next, open).names) add(n, `this case needs ${next}`);
    open.delete(id);
    const result = { names: new Set(why.keys()), why };
    out.set(id, result);
    return result;
  };
  for (const c of project.cases) visit(c.id, new Set());
  return out;
}

/**
 * Every name the files use, in the order they are met: { name, uses: [{ kind, label, file }], cases: [ids] }. kind is
 * "signin" (a sign-in's body), "header", "data" or "startup" (the env of a startup step).
 */
export function usedNames(project) {
  const names = new Map();
  const of = (name) => {
    if (!names.has(name)) names.set(name, { name, uses: [], cases: [] });
    return names.get(name);
  };
  for (const [sign, s] of Object.entries(project.config.sign_ins)) {
    for (const n of secretNames(JSON.stringify(s.body ?? null))) of(n).uses.push({ kind: "signin", label: `Sign-in "${cap(sign)}"`, file: CONFIG });
    for (const [header, text] of Object.entries(s.send ?? {})) {
      for (const n of secretNames(String(text))) of(n).uses.push({ kind: "header", label: `Header ${header}`, file: CONFIG });
    }
  }
  for (const c of project.cases) {
    for (const n of secretNames(JSON.stringify({ data: c.data, rows: c.rows }))) of(n).uses.push({ kind: "data", label: `Data of ${c.id}`, file: c.file });
  }
  for (const [env, e] of Object.entries(project.config.environments)) {
    for (const step of e.start ?? []) for (const n of secretNames(Object.values(step.env ?? {}).join("\n"))) of(n).uses.push({ kind: "startup", label: `Startup "${step.name}" on ${env}`, file: step.file ?? CONFIG });
  }
  for (const [id, need] of needsByCase(project)) for (const n of need.names) of(n).cases.push(id);
  return [...names.values()];
}

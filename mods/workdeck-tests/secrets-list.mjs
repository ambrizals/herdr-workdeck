// What the screen and the agents are told about a project's secrets, and what a run would need. Keychain entries are
// only looked up here, never read, so nothing is asked of the person and no value is in any answer.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadProject } from "./config.mjs";
import { lookUp, programOf } from "./keychain.mjs";
import { choose, order } from "./order.mjs";
import { safety } from "./run.mjs";
import { accountOf, oldServiceOf, serviceOf } from "./secrets.mjs";
import { asksFor, readStore } from "./secrets-store.mjs";
import { needsByCase, usedNames } from "./secrets-uses.mjs";
import { kindsOf, neededSteps, permission, secretsOf, startupDirOf } from "./startup.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const inEnv = (env, name) => env[name] !== undefined && env[name] !== "";
/** The environments a value can be for: the ones that may be run. */
export const environmentsOf = (project) => Object.keys(project.config.environments).filter((e) => safety(project.config.environments, e) === null);

/**
 * One name: { name, used, uses, cases, envVar, entries: [{ env, setAt }], old }. `old`: nothing under this project's
 * service, but an entry under the old folder-name service.
 */
async function status({ root, program, env, store, environments }, used) {
  const { name } = used;
  const out = { ...used, used: used.uses.length > 0, envVar: inEnv(env, name), entries: [], old: false };
  if (out.envVar) return out;
  const service = serviceOf(root);
  for (const e of [null, ...environments]) {
    const hit = await lookUp(program, service, accountOf(name, e));
    if (hit) out.entries.push({ env: e, setAt: hit.setAt ?? store.saved.find((x) => x.name === name && x.env === e)?.at ?? null });
  }
  if (out.used && !out.entries.length) out.old = Boolean(await lookUp(program, oldServiceOf(root), name));
  return out;
}

export async function listSecrets({ root, storeDir, env = process.env, program = programOf(env) }) {
  const project = loadProject(root), store = readStore(storeDir, root);
  // A value saved for an environment that the config no longer has is still listed.
  const environments = environmentsOf(project);
  const all = [...new Set([...environments, ...store.saved.map((x) => x.env).filter(Boolean)])];
  const used = usedNames(project), have = new Set(used.map((u) => u.name));
  const unused = [...new Set(store.saved.map((x) => x.name))].filter((n) => !have.has(n)).map((name) => ({ name, uses: [], cases: [] }));
  const ctx = { root, program, env, store, environments: all };
  const names = [];
  for (const u of [...used, ...unused]) names.push(await status(ctx, u));
  return { names: names.filter((n) => n.used || n.entries.length), environments, total: project.cases.length, ask: store.ask };
}

/** What `tests.mjs secrets` prints for agents: names, where they are used, whether set and from where. */
export async function agentList(options) {
  const list = await listSecrets(options);
  return {
    ok: true,
    secrets: list.names.map((n) => ({
      name: n.name,
      used_by: n.uses.map((u) => ({ what: u.label, file: u.file })),
      cases: n.cases,
      set: n.envVar || n.entries.length > 0,
      from: n.envVar ? "environment" : n.entries.length ? "keychain" : null,
      environments: n.envVar ? ["all"] : n.entries.map((e) => e.env ?? "all"),
    })),
  };
}

/** Before a run: which of the chosen cases' names have no value in this environment, and whether to ask first. */
export async function planRun({ root, storeDir, environment, ids = [], feature, noStart = false, env = process.env, program = programOf(env) }) {
  const project = loadProject(root);
  if (project.problems.length || !project.config.environments[environment]) return { ok: false };
  const pick = choose(project.cases, { ids, feature });
  if (pick.error || !pick.ids.length) return { ok: false };
  const plan = order(project.cases, pick.ids), needs = needsByCase(project);
  // The startup steps this run would start need their secrets too; without them no case can run.
  const steps = noStart ? [] : project.config.environments[environment].start ?? [];
  const kinds = kindsOf(project.cases, project.config.sign_ins, plan);
  const forStart = secretsOf(neededSteps(steps, kinds));
  const names = [...new Set([...plan.flatMap((id) => [...(needs.get(id)?.names ?? [])]), ...forStart])];
  const service = serviceOf(root), missing = [];
  for (const name of names) {
    if (inEnv(env, name)) continue;
    if (await lookUp(program, service, accountOf(name, environment))) continue;
    if (await lookUp(program, service, name)) continue;
    missing.push(name);
  }
  const waiting = missing.some((n) => forStart.includes(n)) ? plan : plan.filter((id) => missing.some((n) => needs.get(id)?.names.has(n)));
  const what = feature ? project.cases.find((c) => plan.includes(c.id) && c.file.endsWith(`/${feature}.yaml`))?.feature ?? feature : ids.length === 1 ? ids[0] : null;
  // The steps of this run that the person has not allowed yet, as they are written: the window asks about them.
  const perm = permission(startupDirOf(HERE, env), root, environment, steps);
  const start = neededSteps(steps, kinds).filter((s) => !perm.get(s.name).allowed).map((s) => ({ name: s.name, kind: s.kind, command: s.command, in: s.in, env: s.env, file: s.file, was: perm.get(s.name).was }));
  return { ok: true, environment, names, missing, total: plan.length, waiting, ...(start.length ? { start } : {}), ask: names.length > 0 && asksFor(readStore(storeDir, root).ask, environment), what };
}

// Added for this setup: what Scale and Delete do for the ticked rows. Nothing here draws or runs kubectl.

/** One ticked object, as it was when it was ticked or asked about. */
export const targetOf = (o) => ({ kind: o.kind, ctx: o._ctx, ns: o.metadata.namespace, name: o.metadata.name, replicas: o.spec?.replicas ?? 0, owned: Boolean(o.metadata.ownerReferences?.length) });

/** What to scale for these pods or replica sets: the deployment or stateful set above them, or a replica set of its own;
 *  and those nothing can be scaled for. */
export function workloadsOf(pods, sets, deployments, stateful) {
  const at = (list, ns, name) => list.find((x) => x.metadata.namespace === ns && x.metadata.name === name);
  const found = new Map(), none = [];
  for (const p of pods) {
    const own = p.metadata.ownerReferences?.find((r) => r.controller) ?? p.metadata.ownerReferences?.[0];
    const ns = p.metadata.namespace;
    let w = null;
    if (own?.kind === "StatefulSet") w = at(stateful, ns, own.name);
    if (p.kind === "ReplicaSet") w = !own ? p : own.kind === "Deployment" ? at(deployments, ns, own.name) : null;
    else if (own?.kind === "ReplicaSet") {
      const up = at(sets, ns, own.name)?.metadata.ownerReferences?.find((r) => r.kind === "Deployment");
      if (up) w = at(deployments, ns, up.name);
      else if (at(sets, ns, own.name) && !at(sets, ns, own.name).metadata.ownerReferences?.length) w = at(sets, ns, own.name);
    }
    if (w) found.set(`${w.kind}/${ns}/${w.metadata.name}`, targetOf({ ...w, _ctx: p._ctx })); else none.push(p.metadata.name);
  }
  return { targets: [...found.values()], none };
}

const RES = { Pod: "pod", Deployment: "deployment", StatefulSet: "statefulset", ReplicaSet: "replicaset", Service: "service", Secret: "secret", Ingress: "ingress.networking.k8s.io" };
const SCALES = ["Deployment", "StatefulSet", "ReplicaSet"];
export const NAMES = { Pod: ["pod", "pods"], Deployment: ["deployment", "deployments"], StatefulSet: ["stateful set", "stateful sets"], ReplicaSet: ["replica set", "replica sets"], Service: ["service", "services"], Secret: ["secret", "secrets"], Ingress: ["ingress", "ingresses"] };
/** "2 services", or "3 workloads" when they are of several kinds. */
export function count(targets, n = targets.length) {
  const kinds = new Set(targets.map((t) => t.kind));
  return `${n} ${(kinds.size === 1 ? NAMES[targets[0].kind] : ["workload", "workloads"])[n === 1 ? 0 : 1]}`;
}
/** What deleting these does, said before it is confirmed. */
export function warning(targets) {
  const kind = targets[0].kind, n = targets.length, owned = targets.filter((t) => t.owned).length;
  if (kind === "Pod") return owned === n ? "What runs them starts replacements." : `${owned ? `For ${n - owned} of them nothing` : "Nothing"} will start a replacement.`;
  if (kind === "Deployment") return "All their pods go too. This can't be undone.";
  if (kind === "ReplicaSet") return owned ? "Their pods go too. A deployment makes its current one again; an old one is a version you can no longer roll back to." : "Their pods go too. This can't be undone.";
  if (kind === "Service") return "Apps that use them lose the connection. This can't be undone.";
  if (kind === "Ingress") return "Their web addresses stop working. This can't be undone.";
  if (kind === "Secret") return "Their values are lost, and pods that need them may not start again. This can't be undone.";
  return "This can't be undone.";
}
/** The kubectl calls, one per cluster, namespace and kind: [{ctx, args, names}]. */
export function calls(verb, targets, replicas) {
  if (verb === "scale" && !(Number.isInteger(replicas) && replicas >= 0 && replicas <= 500)) throw new Error("Replicas must be a whole number from 0 to 500");
  const groups = new Map();
  for (const t of targets) {
    const res = RES[t.kind];
    if (!res || !t.ns || !t.name || !t.ctx || (verb === "scale" && !SCALES.includes(t.kind))) throw new Error(`Can't ${verb} ${t.kind} ${t.name}`);
    const key = JSON.stringify([t.ctx, t.ns, res]);
    groups.set(key, [...(groups.get(key) ?? []), t.name]);
  }
  return [...groups].map(([key, names]) => {
    const [ctx, ns, res] = JSON.parse(key), what = names.map((n) => `${res}/${n}`);
    return { ctx, names, args: verb === "scale" ? ["-n", ns, "scale", ...what, `--replicas=${replicas}`] : ["-n", ns, "delete", ...what, "--wait=false"] };
  });
}

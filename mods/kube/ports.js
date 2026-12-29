// Added for this setup: what a port forward is, without running or drawing anything.
const RES = { Pod: "pod", Service: "service", Deployment: "deployment", StatefulSet: "statefulset", ReplicaSet: "replicaset" };
export const FORWARDS = Object.keys(RES);
export const ref = (x) => `${RES[x.kind]}/${x.name}`;

/** The TCP ports an object offers: [{port, name}]. */
export function portsOf(o) {
  const list = o.kind === "Service" ? (o.spec?.ports ?? []).map((p) => ({ port: p.port, name: p.name ?? "", tcp: (p.protocol ?? "TCP") === "TCP" }))
    : ((o.kind === "Pod" ? o.spec : o.spec?.template?.spec)?.containers ?? []).flatMap((c) => (c.ports ?? []).map((p) => ({ port: p.containerPort, name: p.name ?? "", tcp: (p.protocol ?? "TCP") === "TCP" })));
  return list.filter((p, i) => p.tcp && list.findIndex((q) => q.tcp && q.port === p.port) === i).map(({ port, name }) => ({ port, name }));
}
/** What stands in for a pod once it was replaced: the deployment or stateful set above it. */
export function viaOf(o) {
  const own = o.kind === "Pod" ? o.metadata.ownerReferences?.[0] : null, hash = o.metadata.labels?.["pod-template-hash"];
  if (own?.kind === "StatefulSet") return { kind: "StatefulSet", name: own.name };
  if (own?.kind === "ReplicaSet" && hash && own.name.endsWith(`-${hash}`)) return { kind: "Deployment", name: own.name.slice(0, -hash.length - 1) };
  return null;
}
export const port = (text, low = 1) => { const n = Number(String(text).trim()); return /^\d+$/.test(String(text).trim()) && n >= low && n <= 65535 ? n : null; };
/** A port this Mac lets a person use: the same one, or 8000 more for the low ones (80 is 8080). */
export const localFor = (p) => (p >= 1024 ? p : p + 8000);
export const same = (a, b) => ["ctx", "ns", "kind", "name", "port"].every((k) => a[k] === b[k]);
/** `local` 0 is a random port. */
export const args = (f, what) => ["--context", f.ctx, "-n", f.ns, "port-forward", "--address", "127.0.0.1", what, `${f.local || ""}:${f.port}`];
/** The port kubectl listens on, once it says so. */
export const listening = (text) => Number(/Forwarding from 127\.0\.0\.1:(\d+)/.exec(text)?.[1] ?? 0) || null;
export function why(text, f) {
  if (/address already in use|unable to listen on any/i.test(text)) return `Port ${f.local || ""} is already in use on this Mac. Pick another one, or a random port.`.replace("  ", " ");
  const line = String(text).split("\n").map((l) => l.trim()).filter((l) => l && !/^(Forwarding from|Handling connection)/.test(l)).at(-1);
  return (line ?? "The connection ended.").replace(/^error: /, "");
}
export const url = (f, at) => `${f.port === 443 || f.port === 8443 || /https/i.test(f.portName ?? "") ? "https" : "http"}://localhost:${at}`;

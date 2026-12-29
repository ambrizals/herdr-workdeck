import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const { calls, workloadsOf, targetOf, count, warning } = await import("data:text/javascript," + encodeURIComponent(fs.readFileSync(new URL("./bulk.js", import.meta.url), "utf8")));
const o = (kind, name, own, ns = "a", replicas) => ({ kind, _ctx: "c", metadata: { name, namespace: ns, ownerReferences: own ? [{ kind: own[0], name: own[1], controller: true }] : undefined }, spec: { replicas } });
test("one call per cluster and namespace, always with both named", () => {
  const t = [targetOf(o("Pod", "p1")), targetOf(o("Pod", "p2")), targetOf(o("Pod", "p3", null, "b"))];
  assert.deepEqual(calls("delete", t).map((c) => c.args), [["-n", "a", "delete", "pod/p1", "pod/p2", "--wait=false"], ["-n", "b", "delete", "pod/p3", "--wait=false"]]);
  assert.deepEqual(calls("scale", [targetOf(o("Deployment", "d", null, "a", 2))], 3)[0].args, ["-n", "a", "scale", "deployment/d", "--replicas=3"]);
});
test("bad counts, pods to scale and nameless objects are refused", () => {
  const d = [targetOf(o("Deployment", "d"))];
  for (const n of [-1, 1.5, 501, NaN, undefined]) assert.throws(() => calls("scale", d, n));
  assert.throws(() => calls("scale", [targetOf(o("Pod", "p"))], 1));
  assert.throws(() => calls("delete", [{ ...d[0], ns: "" }]));
  assert.throws(() => calls("delete", [{ ...d[0], ctx: undefined }]));
});
test("services, ingresses and secrets can be deleted, not scaled", () => {
  for (const [kind, res] of [["Service", "service"], ["Secret", "secret"], ["Ingress", "ingress.networking.k8s.io"], ["ReplicaSet", "replicaset"]]) {
    const t = [targetOf(o(kind, "x"))];
    assert.deepEqual(calls("delete", t)[0].args, ["-n", "a", "delete", `${res}/x`, "--wait=false"]);
    if (kind !== "ReplicaSet") assert.throws(() => calls("scale", t, 1));
    assert.ok(warning(t).length > 10);
  }
  assert.equal(count([targetOf(o("Ingress", "x")), targetOf(o("Ingress", "y"))]), "2 ingresses");
});
test("a replica set is scaled through its deployment, or itself when it has none", () => {
  const sets = [o("ReplicaSet", "r", ["Deployment", "d"]), o("ReplicaSet", "own", null, "a", 1), o("ReplicaSet", "roll", ["Rollout", "x"])];
  const r = workloadsOf(sets, sets, [o("Deployment", "d", null, "a", 2)], []);
  assert.deepEqual(r.targets.map((t) => [t.kind, t.name]), [["Deployment", "d"], ["ReplicaSet", "own"]]);
  assert.deepEqual(r.none, ["roll"]);
});
test("pods lead to their workload once, in their own namespace", () => {
  const pods = [o("Pod", "p1", ["ReplicaSet", "r"]), o("Pod", "p2", ["ReplicaSet", "r"]), o("Pod", "s-0", ["StatefulSet", "s"]), o("Pod", "job", ["Job", "j"]), o("Pod", "bare")];
  const r = workloadsOf(pods, [o("ReplicaSet", "r", ["Deployment", "wrong"], "b"), o("ReplicaSet", "r", ["Deployment", "d"])], [o("Deployment", "d", null, "a", 2)], [o("StatefulSet", "s", null, "a", 1)]);
  assert.deepEqual(r.targets.map((t) => [t.kind, t.name, t.replicas]), [["Deployment", "d", 2], ["StatefulSet", "s", 1]]);
  assert.deepEqual(r.none, ["job", "bare"]);
});

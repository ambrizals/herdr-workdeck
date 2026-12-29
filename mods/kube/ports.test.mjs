import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const P = await import("data:text/javascript," + encodeURIComponent(fs.readFileSync(new URL("./ports.js", import.meta.url), "utf8")));
const f = { ctx: "c", ns: "a", kind: "Service", name: "web", port: 80, local: 8080 };
test("the kubectl call names cluster, namespace and only this Mac", () => {
  assert.deepEqual(P.args(f, P.ref(f)), ["--context", "c", "-n", "a", "port-forward", "--address", "127.0.0.1", "service/web", "8080:80"]);
  assert.equal(P.args({ ...f, local: 0 }, "x").at(-1), ":80");
});
test("ports come from services, pods and workloads, without UDP or repeats", () => {
  assert.deepEqual(P.portsOf({ kind: "Service", spec: { ports: [{ port: 80, name: "http" }, { port: 53, protocol: "UDP" }] } }), [{ port: 80, name: "http" }]);
  const c = [{ ports: [{ containerPort: 3000 }] }, { ports: [{ containerPort: 3000 }, { containerPort: 53, protocol: "UDP" }] }, {}];
  assert.deepEqual(P.portsOf({ kind: "Pod", spec: { containers: c } }), [{ port: 3000, name: "" }]);
  assert.deepEqual(P.portsOf({ kind: "Deployment", spec: { template: { spec: { containers: c } } } }), [{ port: 3000, name: "" }]);
});
test("a replaced pod leads to its deployment", () => {
  const pod = (own, hash) => ({ kind: "Pod", metadata: { ownerReferences: own, labels: { "pod-template-hash": hash } } });
  assert.deepEqual(P.viaOf(pod([{ kind: "ReplicaSet", name: "my-web-5d76" }], "5d76")), { kind: "Deployment", name: "my-web" });
  assert.deepEqual(P.viaOf(pod([{ kind: "StatefulSet", name: "db" }])), { kind: "StatefulSet", name: "db" });
  assert.equal(P.viaOf(pod([{ kind: "Job", name: "j" }])), null);
  assert.equal(P.viaOf(pod(undefined)), null);
});
test("typed ports", () => {
  assert.deepEqual(["80", " 8080 ", "0", "65536", "8o", "", "-1"].map((x) => P.port(x)), [80, 8080, null, null, null, null, null]);
  assert.equal(P.port("80", 1024), null);
  assert.deepEqual([80, 443, 3000].map(P.localFor), [8080, 8443, 3000]);
});
test("what kubectl says", () => {
  assert.equal(P.listening("Forwarding from 127.0.0.1:54321 -> 80\n"), 54321);
  assert.equal(P.listening("error: x"), null);
  assert.match(P.why("Unable to listen on port 8080: bind: address already in use\nerror: unable to listen on any of the requested ports", f), /Port 8080 is already in use/);
  assert.equal(P.why("Forwarding from 127.0.0.1:1 -> 2\nHandling connection for 1\nerror: lost connection to pod", f), "lost connection to pod");
  assert.equal(P.url({ port: 443 }, 8443), "https://localhost:8443");
});

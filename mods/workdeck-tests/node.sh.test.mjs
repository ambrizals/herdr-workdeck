// The starter script with the PATH of an app that was started from the Dock.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";

const SH = path.join(import.meta.dirname, "node.sh");

test("node is found in nvm, the newest one, and is on PATH for what it starts", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "tests node ")); // a space in the path, on purpose
  try {
    for (const v of ["v9.1.0", "v24.2.0"]) {
      const bin = path.join(home, ".nvm/versions/node", v, "bin");
      fs.mkdirSync(bin, { recursive: true });
      fs.writeFileSync(path.join(bin, "node"), `#!/bin/sh\necho ${v}\necho "$PATH"\nprintf '%s\\n' "$@"\n`, { mode: 0o755 });
    }
    // A shell without a node in the usual folders can't be promised on every computer, so only then nvm's is checked.
    const usual = ["/usr/bin", "/bin", "/opt/homebrew/bin", "/usr/local/bin"].some((d) => fs.existsSync(path.join(d, "node")));
    const out = execFileSync("/bin/sh", [SH, ...(usual ? ["-p", "process.env.PATH"] : ["a b", "c"])], { env: { HOME: home, PATH: "/usr/bin:/bin" }, encoding: "utf8" });
    assert.match(out, /\/opt\/homebrew\/bin/);
    if (usual) return;
    const lines = out.trim().split("\n");
    assert.equal(lines[0], "v24.2.0");
    assert.ok(lines[1].endsWith(path.join(home, ".nvm/versions/node/v24.2.0/bin")));
    assert.deepEqual(lines.slice(2), ["a b", "c"]);
  } finally { fs.rmSync(home, { recursive: true, force: true }); }
});

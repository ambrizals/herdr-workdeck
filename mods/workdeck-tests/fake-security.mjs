// A stand-in for macOS `security` for tests: the parts Secrets uses, with a JSON file as the Keychain. The line that
// `-i` reads is split as Apple's tool splits it (words; double quotes; a backslash takes the next character as it is),
// and `-w` prints a value that is not plain ASCII as hex, as the real one does. FAKE_SECURITY_DIR (or the folder in
// the first argument "--db <folder>") holds: items.json, calls.log (every argument list) and refuse (when there,
// adding fails).
import fs from "node:fs";
import path from "node:path";

export function splitLine(line) {
  const out = [];
  let word = null, quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (word === null) {
      if (/[ \t\n\r\f\v]/.test(c)) continue;
      word = "";
      if (c === '"') { quoted = true; continue; }
    }
    if (c === "\\") word += line[++i] ?? "";
    else if (quoted && c === '"') { out.push(word); word = null; quoted = false; }
    else if (!quoted && /[ \t\n\r\f\v]/.test(c)) { out.push(word); word = null; }
    else word += c;
  }
  if (word !== null) out.push(word);
  return out;
}

function main(argv) {
  let dir = process.env.FAKE_SECURITY_DIR;
  if (argv[0] === "--db") { dir = argv[1]; argv = argv.slice(2); }
  const db = path.join(dir, "items.json");
  const items = () => { try { return JSON.parse(fs.readFileSync(db, "utf8")); } catch { return {}; } };
  const keep = (all) => fs.writeFileSync(db, JSON.stringify(all));
  fs.appendFileSync(path.join(dir, "calls.log"), `${JSON.stringify(argv)}\n`);
  const run = (args) => {
    const option = (flag) => { const i = args.indexOf(flag); return i < 0 ? undefined : args[i + 1]; };
    const id = JSON.stringify([option("-s"), option("-a")]), all = items();
    if (args[0] === "add-generic-password") {
      if (fs.existsSync(path.join(dir, "refuse"))) { process.stderr.write("security: SecKeychainItemCreateFromContent (<default>): The authorization was denied.\n"); return 1; }
      all[id] = { value: option("-w"), mdat: new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14) };
      keep(all);
      return 0;
    }
    const item = all[id];
    if (!item) { process.stderr.write("security: SecKeychainSearchCopyNext: The specified item could not be found in the keychain.\n"); return 44; }
    if (args[0] === "delete-generic-password") { delete all[id]; keep(all); return 0; }
    const plain = /^[\x20-\x7e]*$/.test(item.value), hex = Buffer.from(item.value).toString("hex");
    if (args.includes("-w")) process.stdout.write(`${plain ? item.value : hex}\n`);
    else {
      process.stdout.write(`keychain: "login.keychain-db"\nattributes:\n    "acct"<blob>="${option("-a")}"\n    "mdat"<timedate>=0x00  "${item.mdat}Z\\000"\n`);
      if (args.includes("-g")) process.stderr.write(plain ? `password: "${item.value}"\n` : `password: 0x${hex.toUpperCase()}  "..."\n`);
    }
    return 0;
  };
  if (argv[0] === "-i") {
    let code = 0;
    // The real tool reads a line into 4096 bytes.
    for (const line of fs.readFileSync(0, "utf8").split("\n")) if (line.trim()) code = run(splitLine(line.slice(0, 4095)));
    process.exitCode = code;
  } else process.exitCode = run(argv);
}

/** A fake Keychain in `dir`: { program, items(), calls(), refuse(on) }. */
export function makeFake(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const program = path.join(dir, "security");
  const quote = (s) => `'${s.replace(/'/g, "'\\''")}'`;
  fs.writeFileSync(program, `#!/bin/sh\nexec ${quote(process.execPath)} ${quote(new URL(import.meta.url).pathname.replace(/%20/g, " "))} --db ${quote(dir)} "$@"\n`, { mode: 0o755 });
  const read = (f) => { try { return fs.readFileSync(path.join(dir, f), "utf8"); } catch { return ""; } };
  return {
    program, dir,
    items: () => Object.fromEntries(Object.entries(JSON.parse(read("items.json") || "{}")).map(([k, v]) => [JSON.parse(k).join("|"), v.value])),
    calls: () => read("calls.log").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)),
    refuse: (on) => (on ? fs.writeFileSync(path.join(dir, "refuse"), "") : fs.rmSync(path.join(dir, "refuse"), { force: true })),
  };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]).endsWith("fake-security.mjs")) main(process.argv.slice(2));

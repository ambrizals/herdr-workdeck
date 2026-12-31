// The Keychain, through the `security` program (TESTS_KEYCHAIN names another one; the tests use a fake). A value never
// goes into a program's arguments: it is written through `security -i`, which reads its command from standard input.
import { execFile, spawn } from "node:child_process";

export const programOf = (env = process.env) => env.TESTS_KEYCHAIN ?? "security";

/** `security -i` reads one line into a buffer of 4096 bytes: a longer command would be cut off. */
export const LINE_LIMIT = 4000;

/** Why this value cannot be kept, or null. The words never hold the value. */
export function valueProblem(value) {
  if (typeof value !== "string" || value === "") return "The value is empty.";
  if (/[\r\n]/.test(value)) return "The value has line breaks. A value with line breaks cannot be kept.";
  if (value.includes("\0")) return "The value has a NUL character. It cannot be kept.";
  return null;
}

/** Surrounding line ends are removed (a paste often has one); spaces stay. */
export const trimLineEnds = (value) => String(value ?? "").replace(/^[\r\n]+|[\r\n]+$/g, "");

/**
 * One argument of a `security -i` line: in double quotes, where only the backslash and the double quote are special
 * (`security` splits the line itself; no shell reads it, so $ and ' mean themselves).
 */
export function quote(text) {
  if (/[\r\n\0]/.test(text)) throw new Error("A line break or a NUL character cannot be written to the Keychain.");
  return `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function addLine(service, account, value) {
  const line = `add-generic-password -U -s ${quote(service)} -a ${quote(account)} -w ${quote(value)}\n`;
  if (Buffer.byteLength(line) > LINE_LIMIT) throw new Error("The value is too long for the Keychain program (about 3900 characters at most).");
  return line;
}

const call = (program, args, timeout = 10_000) => new Promise((resolve) => {
  execFile(program, args, { timeout }, (error, stdout, stderr) => resolve({ code: error ? error.code ?? 1 : 0, stdout: String(stdout), stderr: String(stderr) }));
});
const item = (command, service, account, ...more) => [command, "-s", service, "-a", account, ...more];

/** Whether the entry is there, and when it was last changed. Its value is not read, so the Keychain asks nothing. */
export async function lookUp(program, service, account) {
  const r = await call(program, item("find-generic-password", service, account));
  if (r.code !== 0) return null;
  const m = /"mdat"<timedate>=[^"\n]*"(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)Z/.exec(r.stdout);
  return { setAt: m ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}Z` : null };
}

/** The `password:` line of `find-generic-password -g` (on standard error): quoted text, or 0x and the bytes in hex. */
export function passwordOf(stderr) {
  for (const line of String(stderr).split("\n")) {
    if (!line.startsWith("password: ")) continue;
    const rest = line.slice("password: ".length);
    const hex = /^0x([0-9A-Fa-f]*)/.exec(rest);
    if (hex) return Buffer.from(hex[1], "hex").toString("utf8");
    if (rest.startsWith('"') && rest.endsWith('"')) return rest.slice(1, -1);
    return "";
  }
  return null;
}

/**
 * The value, or null. `-w` prints a value that is not plain ASCII as hex digits, which looks like a value made of hex
 * digits; only then `-g` is asked too, which says which of the two it is.
 */
export async function readValue(program, service, account) {
  const r = await call(program, item("find-generic-password", service, account, "-w"), 60_000);
  if (r.code !== 0) return null;
  const out = r.stdout.replace(/\r?\n$/, "");
  if (/^(?:[0-9a-f]{2})+$/.test(out)) {
    const g = await call(program, item("find-generic-password", service, account, "-g"), 60_000);
    const sure = passwordOf(g.stderr);
    if (sure !== null) return sure;
  }
  return out;
}

/** Writes through `security -i`: the value is on the program's standard input only. */
export function writeValue(program, service, account, value) {
  const line = addLine(service, account, value);
  return new Promise((resolve) => {
    const child = spawn(program, ["-i"], { stdio: ["pipe", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => child.kill(), 60_000);
    child.stderr.on("data", (d) => { if (stderr.length < 10_000) stderr += d; });
    child.on("error", () => { clearTimeout(timer); resolve({ code: 127, stderr: "" }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code: code ?? 1, stderr }); });
    child.stdin.on("error", () => {});
    child.stdin.end(line);
  });
}

/** What to tell the person. What the program printed is never passed on: it could repeat the command, value and all. */
export function reasonOf({ code, stderr }) {
  if (code === 127) return "the Keychain program could not be started";
  if (/interaction is not allowed/i.test(stderr)) return "the Keychain is locked or may not ask you";
  if (/not allowed|denied|auth|cancel/i.test(stderr)) return "access was not allowed";
  return `the Keychain program ended with code ${code}`;
}

export const removeValue = async (program, service, account) => (await call(program, item("delete-generic-password", service, account), 60_000)).code === 0;

/** Writes and reads back once to compare. Returns { ok: true } or { ok: false, message }. */
export async function saveValue(program, service, account, value) {
  const problem = valueProblem(value);
  if (problem) return { ok: false, message: problem };
  try { addLine(service, account, value); } catch (e) { return { ok: false, message: e.message }; }
  const before = await readValue(program, service, account);
  const wrote = await writeValue(program, service, account, value);
  const after = await readValue(program, service, account);
  if (after === value) return { ok: true };
  if (after === before) return { ok: false, message: `The Keychain did not save it: ${reasonOf(wrote)}. Nothing was changed.` };
  await removeValue(program, service, account);
  return { ok: false, message: "The Keychain saved something else than you typed, so the entry was removed. Set the value again." };
}

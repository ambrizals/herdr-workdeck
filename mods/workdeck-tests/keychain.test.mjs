import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addLine, passwordOf, quote, readValue, reasonOf, saveValue, trimLineEnds, valueProblem, lookUp, writeValue } from "./keychain.mjs";
import { makeFake, splitLine } from "./fake-security.mjs";

const made = [];
process.on("exit", () => made.forEach((d) => fs.rmSync(d, { recursive: true, force: true })));
const fake = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), "kc test '")); made.push(d); return makeFake(d); };

const HARD = [
  "plain", "two words", "  spaces around  ", 'a "quoted" word', "it's", "back\\slash", "ends in backslash\\", '\\"', "$HOME `id` $(id)",
  "semi; | & > < # *", "tab\there", "Ümlaut äöü ß", "emoji 🔑👍", "-w", "--", "password: \"x\"", "0x41", "deadbeef", "c3bc", "a\u007fb", "x".repeat(3000),
];

test("every kind of value arrives in the Keychain exactly and reads back exactly", async () => {
  const kc = fake();
  const service = "workdeck-tests:my \"shop\" $x:1234abcd";
  for (const [i, value] of HARD.entries()) {
    assert.deepEqual(await saveValue(kc.program, service, `N${i}`, value), { ok: true }, value.slice(0, 40));
    assert.equal(kc.items()[`${service}|N${i}`], value);
    assert.equal(await readValue(kc.program, service, `N${i}`), value);
  }
});

test("the value is never an argument: it goes to the standard input of security -i", async () => {
  const kc = fake(), value = "very-secret-value-93";
  assert.equal((await saveValue(kc.program, "s", "A", value)).ok, true);
  // The fake logs the argument lists it was started with; the line it read from input is not among them.
  assert.ok(kc.calls().some((c) => c.join() === "-i"));
  assert.ok(!JSON.stringify(kc.calls()).includes(value));
});

test("the line for security -i splits back into the same words", () => {
  for (const value of HARD) assert.deepEqual(splitLine(addLine("s v", "A@local", value)), ["add-generic-password", "-U", "-s", "s v", "-a", "A@local", "-w", value]);
});

test("line breaks, NUL, an empty value and a too long one are refused with words that do not hold them", async () => {
  const kc = fake();
  for (const [value, words] of [["a\nb", /line breaks/], ["a\rb", /line breaks/], ["a\0b", /NUL/], ["", /empty/], ["zq".repeat(3000), /too long/]]) {
    const r = await saveValue(kc.program, "s", "A", value);
    assert.equal(r.ok, false);
    assert.match(r.message, words);
    assert.ok(!r.message.includes("zqzq"));
  }
  assert.deepEqual(kc.items(), {});
  assert.throws(() => quote("a\nb"), (e) => !e.message.includes("a\nb"));
  assert.equal(valueProblem(" "), null);
});

test("line ends around a pasted value are removed, spaces stay", () => {
  assert.equal(trimLineEnds("\r\n  pass word  \n\n"), "  pass word  ");
});

test("a Keychain that refuses: nothing changes, and the message does not repeat what it printed", async () => {
  const kc = fake();
  await saveValue(kc.program, "s", "A", "old-value-1");
  kc.refuse(true);
  const r = await saveValue(kc.program, "s", "A", "new-value-2");
  assert.deepEqual(r, { ok: false, message: "The Keychain did not save it: access was not allowed. Nothing was changed." });
  assert.equal(kc.items()["s|A"], "old-value-1");
  assert.equal(reasonOf({ code: 1, stderr: "usage: add -w new-value-2" }), "the Keychain program ended with code 1");
});

test("a look-up does not ask for the value, and gives when it was set", async () => {
  const kc = fake();
  await saveValue(kc.program, "s", "A", "v");
  const before = kc.calls().length;
  const hit = await lookUp(kc.program, "s", "A");
  assert.match(hit.setAt, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  assert.deepEqual(kc.calls().slice(before), [["find-generic-password", "-s", "s", "-a", "A"]]);
  assert.equal(await lookUp(kc.program, "s", "B"), null);
});

test("the password line of -g, quoted or hex", () => {
  assert.equal(passwordOf('password: "a"b"\n'), 'a"b');
  assert.equal(passwordOf('keychain\npassword: 0xC3BC  "\\303\\274"\n'), "ü");
  assert.equal(passwordOf("nothing"), null);
});

test("a program that is not there is told, not thrown", async () => {
  const r = await writeValue("/nonexistent/security", "s", "A", "v");
  assert.equal(reasonOf(r), "the Keychain program could not be started");
});

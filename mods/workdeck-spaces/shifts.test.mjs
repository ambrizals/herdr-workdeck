import test from "node:test";
import assert from "node:assert/strict";
import { shifts } from "./shifts.js";
const h = new Map([["a", 30], ["b", 90], ["c", 30]]);
test("nothing moves when the order stays", () => assert.equal(shifts(["a", "b"], ["a", "b"], h, 8).size, 0));
test("two that change places start from where they were", () => assert.deepEqual([...shifts(["a", "b"], ["b", "a"], h, 8)], [["b", 38], ["a", -98]]));
test("those below a closed one come up", () => assert.deepEqual([...shifts(["a", "b", "c"], ["a", "c"], h, 8)], [["c", 98]]));
test("those below a new one go down", () => assert.deepEqual([...shifts(["a", "c"], ["a", "n", "c"], h, 8)], [["c", -41]]));

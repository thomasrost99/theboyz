import test from "node:test";
import assert from "node:assert/strict";
import { order, INTERVAL } from "./cycle.js";

test("rotation starts on the current photo and walks the history newest first, wrapping", () => {
  assert.deepEqual(order([9, 7, 4, 2], 9), [9, 7, 4, 2]);
  assert.deepEqual(order([9, 7, 4, 2], 4), [4, 2, 9, 7]);
  assert.deepEqual(order([9, 7, 4, 2], 123), [9, 7, 4, 2]); // unknown start: just the history
  assert.deepEqual(order(undefined, 1), []);
  assert.equal(INTERVAL, 10000);
});

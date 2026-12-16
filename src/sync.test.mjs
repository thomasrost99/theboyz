import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { beginWrite, endWrite, beginRead, readOk, _reset } from "./sync.js";
beforeEach(_reset);

test("a poll asked for before a tap is dropped when it lands after the tap", () => {
  const e = beginRead();           // poll leaves with the old count
  beginWrite(); endWrite();        // tap is sent and answered
  assert.equal(readOk(e), false);  // the old poll must not overwrite
  assert.equal(readOk(beginRead()), true);
});
test("a poll that lands while a tap is still in flight is dropped", () => {
  beginWrite();
  assert.equal(readOk(beginRead()), false);
  endWrite();
  assert.equal(readOk(beginRead()), true);
});
test("quick double tap: only the last reply is applied", () => {
  beginWrite(); beginWrite();
  assert.equal(endWrite(), false); // first reply (count 1) is skipped
  assert.equal(endWrite(), true);  // second reply (count 2) wins
});
test("slow network: a poll started mid-write stays dropped after the write ends", () => {
  beginWrite();
  const e = beginRead();
  endWrite();
  assert.equal(readOk(e), false);
});

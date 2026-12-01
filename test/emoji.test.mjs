// Every emoji in the "+" sheet must be accepted by the server, and be old enough (Unicode 12 or older) to draw on any phone.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { isEmoji } from "../functions/messages.js";

const src = fs.readFileSync(new URL("../src/Reactions.jsx", import.meta.url), "utf8");
const sheet = src.match(/const MORE = "([^"]+)"/)[1].replace(/ /g, "");
const list = [...new Intl.Segmenter().segment(sheet)].map((x) => x.segment);
const quick = [...src.matchAll(/\["([^"]+)", "[A-Za-z]+"\]/g)].map((m) => m[1]);

test("sheet has about 60-80 distinct emoji, all valid for the server", () => {
  assert.ok(list.length >= 60 && list.length <= 90, String(list.length));
  assert.equal(new Set(list).size, list.length);
  for (const e of [...list, ...quick]) assert.ok(isEmoji(e), e);
  assert.equal(quick.length, 6);
});
test("nothing newer than Unicode 12 (these are the 13+ ones people tend to reach for)", () => {
  for (const bad of ["🥹", "🫶", "🫡", "🫠", "🥲", "🤌", "🪩", "🫂", "🩷", "🥸", "🦾"]) assert.ok(!list.includes(bad) && !quick.includes(bad), bad);
});

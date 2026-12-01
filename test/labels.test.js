import { test } from "node:test";
import assert from "node:assert/strict";
import { indexOfLabel, labelOf } from "../src/core/logic/labels.js";

test("記号体系（circled を含む）", () => {
  assert.equal(labelOf(0, "kana"), "ア");
  assert.equal(labelOf(9, "digit"), "10");
  assert.equal(labelOf(2, "alpha"), "c");
  assert.equal(labelOf(9, "circled"), "⑩");
  assert.equal(indexOfLabel("③", "circled"), 2);
  assert.equal(indexOfLabel("サ", "kana"), -1);
  assert.throws(() => labelOf(10, "kana"));
  assert.throws(() => labelOf(0, "roman"));
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { toGrade } from "../src/core/logic/grade.js";

test("正誤×自信度の表（設計書 §6.1）", () => {
  for (const cf of [-1, 0, 1, 2]) assert.equal(toGrade(false, cf), 0);
  assert.equal(toGrade(true, -1), 0);
  assert.equal(toGrade(true, 0), 1);
  assert.equal(toGrade(true, 1), 2);
  assert.equal(toGrade(true, 2), 3);
  assert.throws(() => toGrade(true, 5));
});

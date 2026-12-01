import { test } from "node:test";
import assert from "node:assert/strict";
import { choicesHash } from "../src/core/logic/hash.js";
import { dupKey } from "../src/core/logic/normalize.js";

test("choicesHash は選択肢か正解が変わると変わる", () => {
  const q = { choices: ["a", "b"], answer: 0 };
  assert.equal(choicesHash(q), choicesHash({ ...q }));
  assert.notEqual(choicesHash(q), choicesHash({ ...q, answer: 1 }));
  assert.notEqual(choicesHash(q), choicesHash({ ...q, choices: ["a", "c"] }));
  assert.match(choicesHash(q), /^[0-9a-f]{8}$/);
});

test("dupKey：空白・全角半角の違いを畳み、正解の選択肢が違えば別の問題", () => {
  const a = { question: "Ｘの値は どれか。", choices: ["1", "2"], answer: 0 };
  const b = { question: "Xの値は\nどれか。", choices: ["1", "3"], answer: 0 };
  const c = { question: "Xの値はどれか。", choices: ["1", "2"], answer: 1 };
  assert.equal(dupKey(a), dupKey(b));
  assert.notEqual(dupKey(a), dupKey(c));
  const t = { question: "表", choices: [["x", "y"], ["x", "z"]], answer: 1 };
  assert.match(dupKey(t), /#x\|z$/);
});

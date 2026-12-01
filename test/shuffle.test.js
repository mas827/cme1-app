import { test } from "node:test";
import assert from "node:assert/strict";
import { choiceOrder, seededRandom, shuffle } from "../src/core/logic/shuffle.js";

test("シードが同じなら同じ並び", () => {
  const a = shuffle([1, 2, 3, 4, 5, 6], seededRandom(42));
  const b = shuffle([1, 2, 3, 4, 5, 6], seededRandom(42));
  assert.deepEqual(a, b);
  assert.deepEqual([...a].sort(), [1, 2, 3, 4, 5, 6]);
});

test("shuffle: false を守る", () => {
  const q = { choices: ["", "", "", ""], shuffle: false, answer: 2 };
  for (let s = 0; s < 20; s++) assert.deepEqual(choiceOrder(q, seededRandom(s)), [0, 1, 2, 3]);
});

test("表示位置と元の添字の対応で正解を判定できる", () => {
  const q = { choices: ["a", "b", "c", "d"], answer: 2 };
  const order = choiceOrder(q, seededRandom(7));
  const shownAt = order.indexOf(q.answer);
  assert.equal(q.choices[order[shownAt]], "c");
  // いくつかのシードで並びが変わること
  const seen = new Set(Array.from({ length: 20 }, (_, s) => choiceOrder(q, seededRandom(s)).join("")));
  assert.ok(seen.size > 1);
});

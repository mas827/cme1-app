import { test } from "node:test";
import assert from "node:assert/strict";
import { gradeMock, hydrateProgress, mockPool, pickMockSet, recentMockIds } from "../src/core/logic/mock.js";
import { choicesHash } from "../src/core/logic/hash.js";
import { seededRandom } from "../src/core/logic/shuffle.js";

const mk = (id, category, question = `問題${id}`, set = id.split("-")[0]) => ({ id, set, category, question, choices: ["a", "b", "c", "d"], answer: 0 });
const categories = [
  { id: "x", group: "g1" },
  { id: "y", group: "g1" },
  { id: "z", group: "g2" },
];

test("重複を畳み、set の新しい方を代表にする", () => {
  const sets = [{ id: "S1", order: 1 }, { id: "S2", order: 2 }];
  const pool = mockPool([mk("S1-01", "x", "同じ問題"), mk("S2-05", "x", "同じ問題"), mk("S1-02", "x")], sets);
  assert.deepEqual(pool.map((q) => q.id).sort(), ["S1-02", "S2-05"]);
});

test("配分どおり、直近の模試に出た問題を避ける", () => {
  const pool = [...Array.from({ length: 6 }, (_, i) => mk(`A-0${i}`, "x")), ...Array.from({ length: 3 }, (_, i) => mk(`B-0${i}`, "z"))];
  const r = pickMockSet({ pool, blueprint: [["x", 3], ["z", 2]], categories, recentIds: ["A-00", "A-01", "A-02"], rng: seededRandom(3) });
  assert.equal(r.ids.length, 5);
  assert.deepEqual(r.shortBy, {});
  const xs = r.ids.filter((id) => id.startsWith("A"));
  assert.deepEqual(xs.sort(), ["A-03", "A-04", "A-05"]);
});

test("足りなければ同じ分野の全体 → 同じ group から補い、それでも足りない数を返す", () => {
  const pool = [mk("A-01", "x"), mk("A-02", "x"), mk("C-01", "y"), mk("Z-01", "z")];
  const r = pickMockSet({ pool, blueprint: [["x", 4]], categories, recentIds: ["A-01"], rng: seededRandom(1) });
  assert.deepEqual(r.ids.slice().sort(), ["A-01", "A-02", "C-01"]); // z は別の group なので使わない
  assert.deepEqual(r.shortBy, { x: 1 });
});

test("同じ group からの補充は配分の順番に左右されない", () => {
  const pool = [mk("A-01", "x"), mk("A-02", "x"), ...Array.from({ length: 6 }, (_, i) => mk(`B-0${i}`, "y"))];
  for (const blueprint of [[["x", 5], ["y", 5]], [["y", 5], ["x", 5]]]) {
    const r = pickMockSet({ pool, blueprint, categories, rng: seededRandom(2) });
    assert.equal(r.ids.length, 8);
    assert.equal(r.ids.filter((id) => id.startsWith("B")).length, 6);
    assert.deepEqual(r.shortBy, { x: 2 });
  }
});

test("直近3回の ID", () => {
  const runs = [{ ids: ["a"] }, { ids: ["b"] }, { ids: ["c"] }, { ids: ["d"] }];
  assert.deepEqual(recentMockIds(runs), ["a", "b", "c"]);
});

test("採点と corrects の固定", () => {
  const qs = [mk("A-01", "x"), mk("A-02", "x"), mk("A-03", "z")];
  const byId = new Map(qs.map((q) => [q.id, q]));
  const r = gradeMock(byId, ["A-01", "A-02", "A-03"], [0, 2, null]);
  assert.deepEqual(r, { total: 3, correct: 1, byCat: { x: [2, 1], z: [1, 0] }, corrects: "100" });
});

test("hydrateProgress：選択肢や正解が変わった問題・消えた問題の解答を無効にする", () => {
  const q1 = mk("A-01", "x");
  const q2 = mk("A-02", "x");
  const progress = { ids: ["A-01", "A-02", "A-09"], orders: [[3, 2, 1, 0], [1, 0, 2, 3], [0, 1, 2, 3]], answers: [0, 1, 2], hashes: [choicesHash(q1), choicesHash(q2), "deadbeef"] };
  const changed = { ...q2, answer: 1 };
  const r = hydrateProgress(progress, new Map([[q1.id, q1], [changed.id, changed]]));
  assert.deepEqual(r.modified, ["A-02", "A-09"]);
  assert.deepEqual(r.progress.answers, [0, null, null]);
  assert.deepEqual(r.progress.orders[0], [3, 2, 1, 0]);
  assert.deepEqual(r.progress.orders[1], [0, 1, 2, 3]);
  assert.equal(r.progress.hashes[1], choicesHash(changed));
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSession, createQueue, filterQuestions, interleave, needsReview, queueAnswer, queueCurrent, queueCut, queueDone } from "../src/core/logic/session.js";
import { seededRandom } from "../src/core/logic/shuffle.js";

const today = "2026-12-10";
const q = (id, category, skill = "concept") => ({ id, category, skill, set: id.split("-")[0] });
const card = (due, interval, first = 20261101, log = [[20261101, 1, 2, 0]]) => ({ s: { interval, ease: 2.5, due, reps: 1, lapses: 0 }, sch: "sm2", first, log });

test("期限切れは「遅れ日数÷interval」の大きい順", () => {
  const questions = [q("A-01", "x"), q("A-02", "x"), q("A-03", "x")];
  const cards = {
    "A-01": card("2026-12-09", 10), // 2/10
    "A-02": card("2026-12-05", 2), //  6/2
    "A-03": card("2026-12-10", 1), //  1/1
  };
  const r = buildSession({ questions, cards, today, count: 3, order: "block" });
  assert.deepEqual(r.ids, ["A-02", "A-03", "A-01"]);
});

test("新規は1日の上限まで（今日すでに解いた新規を差し引く）", () => {
  const questions = Array.from({ length: 10 }, (_, i) => q(`A-${String(i).padStart(2, "0")}`, "x"));
  const cards = { "A-00": card("2026-12-11", 1, 20261210) }; // 今日の新規1件・期限前
  const r = buildSession({ questions, cards, today, count: 10, newPerDay: 4, rng: seededRandom(1) });
  assert.equal(r.ids.length, 3);
  assert.equal(r.shortBy, 7);
  assert.deepEqual(r.aheadIds, ["A-00"]);
});

test("種別・分野の絞り込みと「要復習」", () => {
  const questions = [q("A-01", "x", "calc"), q("A-02", "y", "recall"), q("A-03", "x", "recall")];
  const cards = { "A-03": card("2026-12-20", 5, 20261101, [[20261209, 0, 1, 0]]) };
  assert.deepEqual(filterQuestions(questions, cards, { skills: ["recall"] }, today).map((x) => x.id), ["A-02", "A-03"]);
  assert.deepEqual(filterQuestions(questions, cards, { categories: ["x"], skills: ["recall"] }, today).map((x) => x.id), ["A-03"]);
  assert.deepEqual(filterQuestions(questions, cards, { review: true }, today).map((x) => x.id), ["A-03"]);
  assert.equal(needsReview(card("2026-12-10", 3), today), true);
  // 再出題の正解は「直近の解答」に数えない
  assert.equal(needsReview(card("2026-12-20", 3, 20261101, [[20261209, 0, 1, 0], [20261209, 1, 2, 1]]), today), true);
});

test("要復習：期限前でも苦手な問題を出す（直近が誤答・勘の正解が2回）", () => {
  const questions = [q("A-01", "x"), q("A-02", "x"), q("A-03", "x")];
  const cards = {
    "A-01": card("2026-12-11", 1, 20261101, [[20261210, 0, 1, 0]]), // 今日誤答・明日が期限
    "A-02": card("2026-12-30", 5, 20261101, [[20261201, 1, 0, 0], [20261205, 1, 0, 0]]), // 勘の正解が2回
    "A-03": card("2026-12-30", 5, 20261101, [[20261205, 1, 2, 0]]),
  };
  const r = buildSession({ questions, cards, today, count: 5, filter: { review: true }, order: "block" });
  assert.deepEqual(r.ids.sort(), ["A-01", "A-02"]);
});

test("混合：同じ分野が続かない並び", () => {
  const items = [q("1", "a"), q("2", "a"), q("3", "a"), q("4", "b"), q("5", "b"), q("6", "c")];
  const out = interleave(items, (x) => x.category);
  for (let i = 1; i < 5; i++) assert.notEqual(out[i].category, out[i - 1].category, out.map((x) => x.category).join(""));
  assert.equal(out.length, 6);
});

test("再出題キュー：誤答は3問あとに入れ直し、正解するまで。スケジュール更新は初回だけ", () => {
  let k = createQueue(["a", "b", "c", "d", "e"]);
  let r = queueAnswer(k, false); // a を誤答
  assert.equal(r.first, true);
  k = r.queue;
  assert.deepEqual(k.pending, ["b", "c", "d", "a", "e"]);
  for (const id of ["b", "c", "d"]) k = queueAnswer(k, true).queue;
  assert.equal(queueCurrent(k), "a");
  r = queueAnswer(k, false); // 2回目も誤答 → 残りが少ないので末尾
  assert.equal(r.first, false);
  assert.deepEqual(r.queue.pending, ["e", "a"]);
  k = queueAnswer(queueAnswer(r.queue, true).queue, true).queue;
  assert.ok(queueDone(k));
});

test("打ち切り：残りの件数を記録する", () => {
  const k = queueCut(createQueue(["a", "b", "c"]));
  assert.ok(queueDone(k));
  assert.equal(k.cut, 3);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { bumpDaily, cardStatus, categoryAccuracy, confidenceMatrix, dueForecast, isMastered, judgePass, streak } from "../src/core/logic/stats.js";

const today = "2026-12-10";
const card = (interval, due, log) => ({ s: { interval, ease: 2.5, due, reps: 1, lapses: 0 }, sch: "sm2", first: 20261101, log });

test("習得は interval 21日以上", () => {
  assert.equal(isMastered(card(21, "2027-01-01", [])), true);
  assert.equal(isMastered(card(20, "2027-01-01", [])), false);
  assert.equal(isMastered(undefined), false);
});

test("分野別正答率：直近30日・再出題を除く", () => {
  const qs = [{ id: "a", category: "x" }, { id: "b", category: "y" }];
  const cards = {
    a: card(1, today, [[20261101, 1, 2, 0], [20261209, 0, 1, 0], [20261209, 1, 2, 1], [20261210, 1, 2, 0]]),
    b: card(1, today, [[20261010, 1, 2, 0]]),
  };
  assert.deepEqual(categoryAccuracy(qs, cards, today), { x: [2, 1] });
});

test("自信度×正誤のマトリクスとスキップの件数", () => {
  const cards = { a: card(1, today, [[20261210, 0, 2, 0], [20261210, 1, 0, 0], [20261210, 0, -1, 0], [20261210, 1, 2, 1]]) };
  const m = confidenceMatrix(cards, today);
  assert.deepEqual(m.cells[2][0], ["a"]);
  assert.deepEqual(m.cells[0][1], ["a"]);
  assert.equal(m.skipped, 1);
});

test("問題の状態", () => {
  assert.equal(cardStatus(undefined, today), "new");
  assert.equal(cardStatus(card(30, "2027-01-01", [[20261201, 0, 1, 0], [20261202, 1, 2, 0]]), today), "weak");
  assert.equal(cardStatus(card(30, "2027-01-01", [[20261201, 1, 0, 0], [20261202, 1, 0, 0]]), today), "weak");
  assert.equal(cardStatus(card(5, today, [[20261201, 1, 2, 0]]), today), "due");
  assert.equal(cardStatus(card(30, "2027-01-01", [[20261201, 1, 2, 0]]), today), "mastered");
  assert.equal(cardStatus(card(5, "2026-12-12", [[20261201, 1, 2, 0]]), today), "learning");
});

test("復習予定数（期限切れは今日に数える）", () => {
  const cards = { a: card(1, "2026-12-01", []), b: card(1, "2026-12-12", []), c: card(1, "2027-02-01", []) };
  assert.deepEqual(dueForecast(cards, today, 3), [1, 0, 1, 0]);
});

test("日ごとの解答数と連続日数", () => {
  let d = {};
  d = bumpDaily(d, "2026-12-08");
  d = bumpDaily(d, "2026-12-09", 3);
  assert.equal(streak(d, today), 2); // 今日まだなら昨日から
  d = bumpDaily(d, today);
  assert.equal(streak(d, today), 3);
  assert.equal(streak({ 20261208: 1 }, today), 0);
  const old = bumpDaily({ 20240101: 5 }, today);
  assert.equal(old["20240101"], undefined);
});

test("合格基準の判定（計算力学1級の例）", () => {
  const rule = { total: 0.5, strong: { rate: 0.7, min: 3 }, zeroMax: 2 };
  const ok = { a: [6, 5], b: [8, 6], c: [7, 5], d: [6, 2], e: [4, 1] };
  assert.deepEqual(judgePass(ok, rule), { total: 19 / 31, strong: 3, zero: 0, ok: true, fails: [] });
  const ng = { a: [6, 6], b: [8, 2], c: [4, 0], d: [4, 0], e: [5, 0] };
  const r = judgePass(ng, rule);
  assert.equal(r.ok, false);
  assert.deepEqual(r.fails, ["total", "strong", "zero"]);
});

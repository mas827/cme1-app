import { test } from "node:test";
import assert from "node:assert/strict";
import { examCap, MAX_INTERVAL, sm2 } from "../src/core/logic/scheduler-sm2.js";
import { addDays } from "../src/core/logic/dates.js";

const today = "2026-12-01";
const ctx = { today, examDate: null };

test("初回の間隔は grade ごとに 1/2/4 日、誤答は1日", () => {
  const s0 = sm2.init();
  assert.equal(sm2.next(s0, 1, ctx).interval, 1);
  assert.equal(sm2.next(s0, 2, ctx).interval, 2);
  assert.equal(sm2.next(s0, 3, ctx).interval, 4);
  const w = sm2.next(s0, 0, ctx);
  assert.deepEqual([w.interval, w.reps, w.lapses], [1, 0, 1]);
  assert.equal(sm2.next(s0, 3, ctx).due, addDays(today, 4));
});

test("ease の増減と下限 1.3", () => {
  const s0 = sm2.init();
  assert.equal(sm2.next(s0, 3, ctx).ease, 2.6);
  assert.equal(sm2.next(s0, 2, ctx).ease, 2.45);
  assert.equal(sm2.next(s0, 1, ctx).ease, 2.35);
  assert.equal(sm2.next(s0, 0, ctx).ease, 2.3);
  let s = s0;
  for (let i = 0; i < 20; i++) s = sm2.next(s, 0, ctx);
  assert.equal(s.ease, 1.3);
  for (let i = 0; i < 100; i++) s = sm2.next(s, 3, ctx);
  assert.equal(s.ease, 5); // 上限（バックアップの検証範囲に収まる）
});

test("正解なら必ず1日以上伸びる（grade 1 の後に ease 1.3 で grade 2・3 が続く経路）", () => {
  let s = { ...sm2.init(), ease: 1.3 };
  s = sm2.next(s, 1, ctx); // interval 1
  assert.equal(s.interval, 1);
  let prev = s.interval;
  for (const g of [2, 3, 3, 1, 2, 3]) {
    s = sm2.next(s, g, ctx);
    assert.ok(s.interval >= prev + 1, `grade ${g}: ${prev} → ${s.interval}`);
    prev = s.interval;
  }
});

test("間隔の上限は180日", () => {
  let s = sm2.init();
  for (let i = 0; i < 30; i++) s = sm2.next(s, 3, ctx);
  assert.equal(s.interval, MAX_INTERVAL);
  assert.equal(s.due, addDays(today, MAX_INTERVAL));
});

test("試験日の上限は due だけにかかり、interval は変わらない", () => {
  const examDate = addDays(today, 100); // 上限は floor(100×0.15)=15日
  const s = sm2.next({ interval: 30, ease: 2.5, due: today, reps: 4, lapses: 0 }, 3, { today, examDate });
  assert.equal(s.interval, 75);
  assert.equal(s.due, addDays(today, 15));
});

test("試験日の上限：最低1日、試験日を過ぎたら外す", () => {
  assert.equal(examCap({ today, examDate: addDays(today, 3) }), 1);
  assert.equal(examCap({ today, examDate: today }), Infinity);
  assert.equal(examCap({ today, examDate: addDays(today, -5) }), Infinity);
  assert.equal(examCap({ today, examDate: null }), Infinity);
});

test("状態を書き換えない", () => {
  const s0 = sm2.init();
  const copy = { ...s0 };
  sm2.next(s0, 3, ctx);
  assert.deepEqual(s0, copy);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { applyAnswer, getScheduler, LOG_MAX } from "../src/core/logic/scheduler.js";

const today = "2026-12-01";

test("未知のスケジューラはエラー", () => {
  assert.equal(getScheduler("sm2").name, "sm2");
  assert.throws(() => getScheduler("fsrs"));
});

test("初めての解答で Card を作る", () => {
  const c = applyAnswer(null, { today, correct: true, confidence: 2 });
  assert.equal(c.sch, "sm2");
  assert.equal(c.first, 20261201);
  assert.deepEqual(c.log, [[20261201, 1, 2, 0]]);
  assert.equal(c.s.interval, 4);
});

test("再出題は記録だけしてスケジュールを変えない", () => {
  const c1 = applyAnswer(null, { today, correct: false, confidence: 1 });
  const c2 = applyAnswer(c1, { today, correct: true, confidence: 2, retry: true });
  assert.deepEqual(c2.s, c1.s);
  assert.deepEqual(c2.log.at(-1), [20261201, 1, 2, 1]);
});

test("log は直近20件まで", () => {
  let c = null;
  for (let i = 0; i < 25; i++) c = applyAnswer(c, { today, correct: true, confidence: 2, retry: i > 0 });
  assert.equal(c.log.length, LOG_MAX);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { addDays, daysBetween, fromNum, isDateString, toNum, today } from "../src/core/logic/dates.js";

test("午前4時より前は前日として扱う", () => {
  assert.equal(today(new Date(2026, 10, 2, 3, 59)), "2026-11-01");
  assert.equal(today(new Date(2026, 10, 2, 4, 0)), "2026-11-02");
  assert.equal(today(new Date(2026, 0, 1, 1, 0)), "2025-12-31");
});

test("ローカルの日付で数える（UTC に変換してずれない）", () => {
  // ローカルの 23:30 は UTC では翌日や前日になる地域があるが、結果はローカルの日付
  assert.equal(today(new Date(2026, 10, 1, 23, 30)), "2026-11-01");
});

test("日付の足し算と差", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2028-02-28", 1), "2028-02-29");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
  assert.equal(daysBetween("2026-11-01", "2027-11-26"), 390);
  assert.equal(daysBetween("2026-11-02", "2026-11-01"), -1);
});

test("数値の日付との変換と形式の検査", () => {
  assert.equal(toNum("2026-11-01"), 20261101);
  assert.equal(fromNum(20261101), "2026-11-01");
  assert.ok(isDateString("2028-02-29"));
  assert.ok(!isDateString("2027-02-29"));
  assert.ok(!isDateString("2026-1-01"));
  assert.ok(!isDateString(20261101));
});

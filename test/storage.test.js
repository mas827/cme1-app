import { test } from "node:test";
import assert from "node:assert/strict";
import { applyIdAliases, keyOf, keys, load, memoryStorage, migrate, migrateValue, MIGRATIONS, parseKey, save, STORE_VERSIONS } from "../src/core/logic/storage.js";

test("キー名は {appId}-{用途}-v{n}", () => {
  assert.equal(keys("cme1").srs, "cme1-srs-v1");
  assert.equal(keyOf("cme1", "mock-progress"), "cme1-mock-progress-v1");
  assert.deepEqual(parseKey("cme1-mock-progress-v1", "cme1"), { store: "mock-progress", version: 1 });
  assert.equal(parseKey("fe-srs-v1", "cme1"), null);
  assert.equal(parseKey("cme1-unknown-v1", "cme1"), null);
});

test("読み書き：壊れた JSON は既定値、容量超過は ok: false", () => {
  const st = memoryStorage({ "x-srs-v1": "{壊れ" }, { quota: 30 });
  assert.equal(load(st, "x-srs-v1", "既定"), "既定");
  assert.deepEqual(save(st, "a", { v: 1 }), { ok: true });
  const r = save(st, "b", "x".repeat(100));
  assert.equal(r.ok, false);
  assert.equal(st.getItem("b"), null);
});

test("版の移行：関数を順にかけ、古いキーは残す", (t) => {
  // 仮に srs を v2 に上げた状態を作って確かめる
  const orig = STORE_VERSIONS.srs;
  STORE_VERSIONS.srs = 2;
  MIGRATIONS.srs = { 1: (v) => ({ migrated: v }) };
  t.after(() => {
    STORE_VERSIONS.srs = orig;
    delete MIGRATIONS.srs;
  });
  const st = memoryStorage({ "x-srs-v1": JSON.stringify({ a: 1 }) });
  assert.deepEqual(migrate(st, "x"), { done: ["srs"], errors: [] });
  assert.deepEqual(load(st, "x-srs-v2"), { migrated: { a: 1 } });
  assert.notEqual(st.getItem("x-srs-v1"), null);
  assert.deepEqual(migrate(st, "x"), { done: [], errors: [] }); // 2回目は何もしない
  assert.throws(() => migrateValue("srs", 3, {}));
});

test("移行関数が欠けていたらエラー", (t) => {
  const orig = STORE_VERSIONS.daily;
  STORE_VERSIONS.daily = 2;
  t.after(() => (STORE_VERSIONS.daily = orig));
  assert.throws(() => migrateValue("daily", 1, {}), /移行関数がありません/);
});

test("起動時の移行：1つの用途で失敗しても他の用途は移行する", (t) => {
  const orig = { daily: STORE_VERSIONS.daily, srs: STORE_VERSIONS.srs };
  STORE_VERSIONS.daily = 2; // 移行関数なし
  STORE_VERSIONS.srs = 2;
  MIGRATIONS.srs = { 1: (v) => v };
  t.after(() => {
    Object.assign(STORE_VERSIONS, orig);
    delete MIGRATIONS.srs;
  });
  const st = memoryStorage({ "x-daily-v1": "{}", "x-srs-v1": "{}" });
  const r = migrate(st, "x");
  assert.deepEqual(r.done, ["srs"]);
  assert.equal(r.errors[0].store, "daily");
});

test("ID の付け替え：srs・模試の結果・中断中の模試", () => {
  const stores = {
    srs: { "OLD-01": { c: 1 }, "OLD-02": { c: 2 }, "NEW-02": { c: 3 } },
    mock: { runs: [{ ids: ["OLD-01", "X-01"] }] },
    "mock-progress": { ids: ["OLD-01"] },
  };
  const r = applyIdAliases(stores, { "OLD-01": "NEW-01", "OLD-02": "NEW-02" });
  assert.deepEqual(r.srs, { "NEW-01": { c: 1 }, "NEW-02": { c: 3 } });
  assert.deepEqual(r.mock.runs[0].ids, ["NEW-01", "X-01"]);
  assert.deepEqual(r["mock-progress"].ids, ["NEW-01"]);
});

test("ID の付け替え：__proto__ や constructor でも prototype を引かない", () => {
  const card = { c: 1 };
  const srs = JSON.parse('{"constructor": {"c": 1}, "A-01": {"c": 2}}');
  const r = applyIdAliases({ srs }, JSON.parse('{"A-01": "__proto__"}'));
  assert.deepEqual(r.srs.constructor, card);
  assert.ok(Object.hasOwn(r.srs, "__proto__"));
  assert.equal(Object.getPrototypeOf(r.srs), Object.prototype);
  assert.equal(Object.keys(r.srs).length, 2);
});

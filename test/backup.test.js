import { test } from "node:test";
import assert from "node:assert/strict";
import { backupFileName, canUndoImport, exportAll, importAll, undoImport, validateBackup } from "../src/core/logic/backup.js";
import { load, memoryStorage } from "../src/core/logic/storage.js";

const appId = "cme1";
const goodCard = { s: { interval: 4, ease: 2.6, due: "2026-12-05", reps: 1, lapses: 0 }, sch: "sm2", first: 20261201, log: [[20261201, 1, 2, 0]] };

function seeded() {
  return memoryStorage({
    "cme1-srs-v1": JSON.stringify({ "C01-01": goodCard }),
    "cme1-daily-v1": JSON.stringify({ 20261201: 3 }),
    "cme1-settings-v1": JSON.stringify({ examDate: "2027-11-26", order: "mixed" }),
    "cme1-mock-progress-v1": JSON.stringify({ ids: ["C01-01"] }),
    "fe-srs-v1": JSON.stringify({ other: 1 }),
  });
}

test("エクスポート：自分のキーだけ・中断中の模試は含めない", () => {
  const b = exportAll(seeded(), appId, { now: new Date("2026-12-01T00:00:00Z"), build: "abc" });
  assert.equal(b.app, appId);
  assert.equal(b.format, 1);
  assert.deepEqual(Object.keys(b.stores).sort(), ["cme1-daily-v1", "cme1-settings-v1", "cme1-srs-v1"]);
  assert.equal(backupFileName(appId, "2026-12-01"), "cme1-backup-2026-12-01.json");
});

test("往復：エクスポートしたものを検証して取り込める", () => {
  const b = exportAll(seeded(), appId);
  const v = validateBackup(JSON.parse(JSON.stringify(b)), appId);
  assert.equal(v.ok, true);
  assert.deepEqual(v.stores.srs, { "C01-01": goodCard });
});

test("不正なファイルを拒否する（形・型・範囲・app・format）", () => {
  const base = () => exportAll(seeded(), appId);
  const bad = [
    null,
    [],
    { ...base(), app: "fe" },
    { ...base(), format: 2 },
    { ...base(), format: "1" },
    { ...base(), stores: [] },
    { ...base(), stores: {} },
  ];
  const card = (patch) => ({ ...base(), stores: { "cme1-srs-v1": { "C01-01": { ...goodCard, ...patch } } } });
  bad.push(card({ sch: "fsrs" }));
  bad.push(card({ s: { ...goodCard.s, interval: -1 } }));
  bad.push(card({ s: { ...goodCard.s, ease: "2.5" } }));
  bad.push(card({ s: { ...goodCard.s, due: "2026-13-01" } }));
  bad.push(card({ first: 20261332 }));
  bad.push(card({ log: [[20261201, 1, 3, 0]] }));
  bad.push(card({ log: [[20261201, 1, 2]] }));
  bad.push({ ...base(), stores: { "cme1-srs-v1": { "<img src=x>": goodCard } } });
  bad.push({ ...base(), stores: { "cme1-srs-v1": JSON.parse('{"__proto__": ' + JSON.stringify(goodCard) + "}") } });
  bad.push({ ...base(), stores: { "cme1-srs-v1": { constructor: goodCard } } });
  bad.push({ ...base(), stores: { "cme1-daily-v1": { "2026-12-01": 3 } } });
  bad.push({ ...base(), stores: { "cme1-settings-v1": { theme: "neon" } } });
  bad.push({ ...base(), stores: { "cme1-mock-v1": { runs: [{ runId: "r", ids: ["C01-01"], total: 1, correct: 2, corrects: "1", byCat: {} }] } } });
  bad.push({ ...base(), stores: { "cme1-srs-v9": {} } });
  for (const [i, b] of bad.entries()) assert.equal(validateBackup(b, appId).ok, false, `bad[${i}]`);
});

test("未知のキー・設定の未知の項目は無視する", () => {
  const b = { app: appId, format: 1, stores: { "cme1-srs-v1": {}, "cme1-unknown-v1": { x: 1 }, "fe-srs-v1": {}, "cme1-settings-v1": { examDate: null, evil: "<script>" } } };
  const v = validateBackup(b, appId);
  assert.equal(v.ok, true);
  assert.deepEqual(Object.keys(v.stores).sort(), ["settings", "srs"]);
  assert.deepEqual(v.stores.settings, { examDate: null });
});

test("取込み：退避してから書き、元に戻せる", () => {
  const st = seeded();
  const v = validateBackup({ app: appId, format: 1, stores: { "cme1-srs-v1": {}, "cme1-daily-v1": { 20261205: 9 } } }, appId);
  assert.deepEqual(importAll(st, appId, v.stores), { ok: true });
  assert.deepEqual(load(st, "cme1-srs-v1"), {});
  assert.ok(canUndoImport(st, appId));
  assert.deepEqual(undoImport(st, appId), { ok: true });
  assert.deepEqual(load(st, "cme1-srs-v1"), { "C01-01": goodCard });
  assert.deepEqual(load(st, "cme1-daily-v1"), { 20261201: 3 });
  assert.equal(canUndoImport(st, appId), false);
});

test("取込みは丸ごと置き換える（バックアップに無い用途は消す）", () => {
  const st = seeded();
  assert.deepEqual(importAll(st, appId, { srs: {} }), { ok: true });
  assert.equal(st.getItem("cme1-daily-v1"), null);
  assert.equal(st.getItem("cme1-settings-v1"), null);
  assert.deepEqual(undoImport(st, appId), { ok: true });
  assert.deepEqual(load(st, "cme1-daily-v1"), { 20261201: 3 });
});

test("元に戻す途中で書けなければ、退避を消さずに残す", () => {
  const big = { "C01-01": goodCard };
  for (let i = 0; i < 40; i++) big[`C02-${String(i).padStart(2, "0")}`] = goodCard;
  const pre = JSON.stringify({ savedAt: "x", stores: { srs: big } });
  // 退避は入っているが、もう一度 srs を書くだけの空きが無い
  const st = memoryStorage({ "cme1-preimport-v1": pre, "cme1-srs-v1": "{}" }, { quota: pre.length + 100 });
  const r = undoImport(st, appId);
  assert.equal(r.ok, false);
  assert.ok(canUndoImport(st, appId));
});

test("自分で書き出した ease の大きい Card も取り込める", () => {
  const b = { app: appId, format: 1, stores: { "cme1-srs-v1": { "C01-01": { ...goodCard, s: { ...goodCard.s, ease: 5 } } } } };
  assert.equal(validateBackup(b, appId).ok, true);
});

test("退避が容量不足なら取り込まない", () => {
  const st = seeded();
  const used = ["cme1-srs-v1", "cme1-daily-v1", "cme1-settings-v1", "cme1-mock-progress-v1", "fe-srs-v1"].reduce((s, k) => s + k.length + st.getItem(k).length, 0);
  const tight = memoryStorage(Object.fromEntries(["cme1-srs-v1", "cme1-daily-v1", "cme1-settings-v1"].map((k) => [k, st.getItem(k)])), { quota: used });
  const r = importAll(tight, appId, { srs: {} });
  assert.equal(r.ok, false);
  assert.deepEqual(load(tight, "cme1-srs-v1"), { "C01-01": goodCard });
});

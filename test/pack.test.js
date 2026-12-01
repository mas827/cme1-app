// データパック（設計書 §5.4・§11.4）
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPack, checkImage, IMAGE_MAX_BYTES, localStamp, packHash, parsePack, toBase64 } from "../src/core/logic/pack.js";
import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { validateDataset } from "../src/core/logic/dataset.js";
import { makePack, unsafeOutput } from "../tools/build_pack.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const config = JSON.parse(readFileSync(path.join(ROOT, "test/fixtures/sample.config.json"), "utf8"));
const appId = config.appId;
const { pack: samplePack } = await makePack(path.join(ROOT, "data"), { now: new Date("2026-12-01T12:00:00Z") });
const clone = () => structuredClone(samplePack);
/** 中身を書き換えたあと、ハッシュも付け直す（ハッシュ以外の検査を確かめるため） */
async function rehash(p) {
  p.sha256 = await packHash(p.data, p.images);
  return p;
}
const parse = (p) => parsePack(typeof p === "string" ? p : JSON.stringify(p), { appId, config });

test("往復：雛形のデータで作ったパックを取り込める", async () => {
  assert.equal(samplePack.format, "exam-pack");
  assert.match(samplePack.packId, new RegExp(`^${appId}-${localStamp(new Date("2026-12-01T12:00:00Z")).day}-[0-9a-f]{6}$`));
  assert.deepEqual(Object.keys(samplePack.images).sort(), ["images/2019A-05-1.png", "images/2019A-22-1.png"]);
  assert.equal(samplePack.data.answer_keys, undefined); // 解答キーは入れない
  const r = await parse(samplePack);
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(r.data.questions.length, 6);
  assert.deepEqual({ ...r.data.tags }, { fig: ["2019A-05", "2019A-22"] });
  assert.ok(r.images["images/2019A-05-1.png"].bytes instanceof Uint8Array);
});

test("形式・版・appId・JSON の誤りを拒否する", async () => {
  for (const [p, re] of [
    ["{壊れ", /JSON として読めません/],
    [{ ...clone(), format: "x" }, /データパックの形式ではありません/],
    [{ ...clone(), formatVersion: 2 }, /対応していない形式の版/],
    [{ ...clone(), appId: "other" }, /別のアプリ/],
    [[], /データパックの形式ではありません/],
    [null, /データパックの形式ではありません/],
  ]) {
    const r = await parse(p);
    assert.equal(r.ok, false);
    assert.match(r.errors[0], re);
  }
});

test("ハッシュが合わなければ拒否する（中身の書き換え）", async () => {
  const p = clone();
  p.data.questions[0].answer = 1;
  const r = await parse(p);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /ハッシュが一致しません/);
});

test("validateDataset のエラーがあれば拒否する（ハッシュを付け直しても）", async () => {
  const p = clone();
  p.data.questions[0].figures = [{ key: "1", src: "javascript:alert(1)", alt: "x" }];
  p.data.questions[0].question += "[[fig:1]]";
  const r = await parse(await rehash(p));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /src は images\//.test(e)));
});

test("図：種類・先頭のバイト列・大きさ", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
  assert.equal(checkImage("image/png", png), null);
  assert.equal(checkImage("image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0])), null);
  assert.equal(checkImage("image/webp", new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")), null);
  assert.match(checkImage("image/svg+xml", png), /png・jpeg・webp/);
  assert.match(checkImage("image/jpeg", png), /中身が image\/jpeg ではありません/);
  const big = new Uint8Array(IMAGE_MAX_BYTES + 1);
  big.set(png);
  assert.match(checkImage("image/png", big), /大きすぎます/);
});

test("図の中身が偽物なら拒否する（HTML を png と名乗る）", async () => {
  const p = clone();
  p.images["images/2019A-05-1.png"] = { type: "image/png", b64: toBase64(new TextEncoder().encode("<svg onload=alert(1)>")) };
  const r = await parse(await rehash(p));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /中身が image\/png ではありません/.test(e)));
});

test("参照されていない図は捨て、参照されている図が無ければ拒否する", async () => {
  const p = clone();
  p.images["images/extra.png"] = p.images["images/2019A-05-1.png"];
  const ok = await parse(await rehash(p));
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.dropped, ["images/extra.png"]);
  assert.equal(ok.images["images/extra.png"], undefined);
  const q = clone();
  delete q.images["images/2019A-22-1.png"];
  const ng = await parse(await rehash(q));
  assert.equal(ng.ok, false);
  assert.ok(ng.errors.some((e) => /図がパックに入っていません: images\/2019A-22-1.png/.test(e)));
});

test("正誤カード（tf）と派生タグの形も検査する", async () => {
  const p = clone();
  p.data.tf = [{ id: "bad" }];
  p.data.tags = { fig: [1] };
  const r = await parse(await rehash(p));
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => /tags の形/.test(e)));
  assert.ok(r.errors.some((e) => /bad: ID の形式/.test(e)));
});

test("日付は端末ローカル・builtAt は時差つき", () => {
  const { day, iso } = localStamp(new Date(2026, 11, 2, 8, 30, 5));
  assert.equal(day, "20261202");
  assert.match(iso, /^2026-12-02T08:30:05[+-]\d{2}:\d{2}$/);
});

test("未知の項目は返さない・問題と正誤カードの区別を検査する", async () => {
  const p = clone();
  p.data.answer_keys = { secret: 1 };
  const ok = await parse(await rehash(p));
  assert.equal(ok.ok, true);
  assert.equal(ok.data.answer_keys, undefined);
  const q = clone();
  q.data.questions[0].from = "x";
  const ng = await parse(await rehash(q));
  assert.ok(ng.errors.some((e) => /問題に from・T の set は使えません/.test(e)));
});

test("各レコードを決まった項目だけで組み立て直す（中の未知の項目を捨て、出典の文字の項目は文字列に）", async () => {
  const p = clone();
  p.data.questions[0].evil = "<script>";
  p.data.questions[0].explanation.extra = 1;
  p.data.questions[0].source.exam = "基本情報技術者試験";
  p.data.questions[0].source.session = 2019;
  p.data.questions[0].source.unknown = { a: 1 };
  p.data.sets[0].x = 1;
  const r = await parse(await rehash(p));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  const q = r.data.questions[0];
  assert.equal(q.evil, undefined);
  assert.deepEqual(Object.keys(q.explanation), ["lead", "choices"]);
  assert.equal(q.source.session, "2019");
  assert.equal(q.source.unknown, undefined);
  assert.equal(r.data.sets[0].x, undefined);
});

test("本文が文字列でなくても例外にせずエラーで返す", async () => {
  const p = clone();
  p.data.questions[0].question = 42;
  const r = await parse(await rehash(p));
  assert.equal(r.ok, false);
});

test("tags は prototype の無いオブジェクトで返す", async () => {
  const p = clone();
  p.data.tags = JSON.parse('{"__proto__": ["2019A-05"], "fig": ["2019A-05"]}');
  const r = await parse(await rehash(p));
  assert.equal(r.ok, true, JSON.stringify(r.errors));
  assert.equal(Object.getPrototypeOf(r.data.tags), null);
  assert.deepEqual(r.data.tags.__proto__, ["2019A-05"]);
});

test("questions や stems が配列でなくても例外にせずエラーで返す", async () => {
  for (const key of ["questions", "stems", "tf"]) {
    const p = clone();
    p.data[key] = {};
    const r = await parse(await rehash(p));
    assert.equal(r.ok, false, key);
  }
});

test("書き出し先：Git に無視されない場所は拒否、無視されるか管理外なら可", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "packout-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(unsafeOutput(path.join(dir, "x-pack-20261201.json")), null); // 管理外
  spawnSync("git", ["init", "-q", dir]);
  assert.match(unsafeOutput(path.join(dir, "x-pack-20261201.json")), /Git に無視されません/);
  writeFileSync(path.join(dir, ".gitignore"), "*-pack-*.json\n");
  assert.equal(unsafeOutput(path.join(dir, "x-pack-20261201.json")), null);
  // 追跡中の同名ファイルは、無視の設定があっても拒否
  writeFileSync(path.join(dir, "x-pack-20261201.json"), "{}");
  spawnSync("git", ["-C", dir, "add", "-f", "x-pack-20261201.json"]);
  assert.match(unsafeOutput(path.join(dir, "x-pack-20261201.json")), /追跡されています/);
});

test("build_pack は端末で拒否される図（偽の png）を含むパックを作らない", async (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "packimg-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(path.join(ROOT, "data"), dir, { recursive: true });
  cpSync(path.join(ROOT, "images"), path.join(dir, "images"), { recursive: true });
  writeFileSync(path.join(dir, "images", "2019A-05-1.png"), "<svg/>");
  const res = await makePack(dir);
  assert.equal(res.pack, undefined);
  assert.ok(res.errors.some((e) => /パックの検査: .*中身が image\/png ではありません/.test(e)));
});

test("buildPack は同じ入力なら同じハッシュ", async () => {
  const data = { questions: [], sets: [], categories: { categories: [] } };
  const a = await buildPack({ appId: "x1", data, images: {}, builtAt: new Date("2026-01-01T00:00:00Z") });
  const b = await buildPack({ appId: "x1", data, images: {}, builtAt: new Date("2026-02-01T00:00:00Z") });
  assert.equal(a.sha256, b.sha256);
});

test("validateDataset：トップレベルや図の項目が文字列でなければエラー（例外にしない）", () => {
  assert.deepEqual(validateDataset(null, config).errors, ["データの形が違います（オブジェクトではありません）"]);
  const d = structuredClone(samplePack.data);
  d.questions[1].figures[0].src = ["images/2019A-05-1.png"];
  d.questions[1].figures[0].alt = 7;
  d.questions[3].choiceCols = [1, 2];
  const r = validateDataset(d, config);
  assert.ok(r.errors.some((e) => /src は images\/ 配下の png・jpg・webp の文字列/.test(e)));
  assert.ok(r.errors.some((e) => /alt は文字列で必須/.test(e)));
  assert.ok(r.errors.some((e) => /choiceCols の見出しは文字列/.test(e)));
});

test("build_pack は validate のエラーがあれば作らない", async () => {
  const res = await makePack(path.join(ROOT, "data"), { configPath: path.join(ROOT, "test/fixtures/sample.config.json") });
  assert.deepEqual(res.errors, []);
  // 存在しないディレクトリ → 読み込みエラー
  const bad = await makePack(path.join(ROOT, "no-such-dir"));
  assert.ok(bad.errors.length > 0);
  assert.equal(bad.pack, undefined);
});

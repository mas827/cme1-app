import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { mkdirSync, symlinkSync } from "node:fs";
import { deriveTags } from "../tools/derive_tags.mjs";
import { isInside } from "../tools/lib.mjs";
import { sampleHighRisk, texCheck } from "../tools/validate.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const run = (args) => spawnSync(process.execPath, [path.join(ROOT, "tools/validate.mjs"), ...args], { encoding: "utf8" });

/** <exam>-data/ に見立てた一時ディレクトリ（data と images をコピー） */
function tempData(t) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "validate-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(path.join(ROOT, "data"), dir, { recursive: true });
  cpSync(path.join(ROOT, "images"), path.join(dir, "images"), { recursive: true });
  return dir;
}
const edit = (dir, f, fn) => {
  const p = path.join(dir, f);
  const v = JSON.parse(readFileSync(p, "utf8"));
  fn(v);
  writeFileSync(p, JSON.stringify(v));
};

test("雛形の data/ はエラー0（終了コード0）", () => {
  const r = run([]);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /OK/);
});

test("壊したデータでエラーが出る（終了コード1・NG: n件）", (t) => {
  const dir = tempData(t);
  edit(dir, "questions.json", (qs) => {
    qs[0].answer = 9;
    qs[1].figures[0].src = "images/none.png";
  });
  const r = run([dir]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /answer が範囲外/);
  assert.match(r.stdout, /図のファイルがありません: images\/none.png/);
  assert.match(r.stdout, /NG: \d+件/);
});

test("解答キーとの照合", (t) => {
  const dir = tempData(t);
  edit(dir, "answer_keys.json", (k) => (k.keys["2019A"]["30"] = "ア"));
  const r = run([dir]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /2019A-30: answer（3）が解答キー「ア」と違います/);
});

test("fix_log.md の見出しの ID", (t) => {
  const dir = tempData(t);
  writeFileSync(path.join(dir, "fix_log.md"), "# 修正記録\n## 2019A-04 解説を直した\n## 2019A-77 存在しない\n");
  const r = run([dir]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /fix_log.md:3: 見出しの ID 2019A-77/);
});

test("<exam>-data/ では publicSources をかけない／data/ ではかける", (t) => {
  const dir = tempData(t);
  edit(dir, "questions.json", (qs) => (qs[0].source.exam = "計算力学技術者1級"));
  assert.equal(run([dir]).status, 0);
  assert.equal(run([path.join(ROOT, "data")]).status, 0); // 元の data/ は変えていない
});

test("fix_log.md の見出しには大問の ID も使える", (t) => {
  const dir = tempData(t);
  edit(dir, "stems.json", (s) => s.push({ id: "2019A-50", text: "前提" }));
  writeFileSync(path.join(dir, "fix_log.md"), "## 2019A-50 大問の前提を直した\n");
  const r = run([dir]);
  assert.equal(r.status, 0, r.stdout);
});

test("解答キーが壊れていても・labels が未知でも、例外で止まらず NG を出す", (t) => {
  const dir = tempData(t);
  writeFileSync(path.join(dir, "answer_keys.json"), "{壊れ");
  const r = run([dir]);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /answer_keys.json: JSON として読めません/);
  assert.doesNotMatch(r.stderr, /at .*\.mjs/);
});

test("--seed は整数だけ", () => {
  const r = run(["--sample", "--seed", "abc"]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /整数/);
  assert.match(run(["--sample", "--seed", "7"]).stdout, /目視の抽出（seed 7）/);
});

test("自分の data/ の判定：大文字小文字・シンボリックリンク・ROOT 配下", (t) => {
  assert.ok(isInside(path.join(ROOT, "data"), ROOT));
  assert.ok(isInside(path.join(ROOT, "DATA"), ROOT));
  assert.ok(isInside(path.join(ROOT, "data", "sub"), ROOT));
  const tmp = mkdtempSync(path.join(os.tmpdir(), "link-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const link = path.join(tmp, "d");
  symlinkSync(path.join(ROOT, "data"), link);
  assert.ok(isInside(link, ROOT));
  mkdirSync(path.join(tmp, "other"));
  assert.ok(!isInside(path.join(tmp, "other"), ROOT));
});

test("KaTeX の構文検査", () => {
  assert.equal(texCheck("\\frac{a}{b}"), null);
  assert.match(texCheck("\\frac{a}{"), /./);
  assert.match(texCheck("\\undefinedmacro"), /./);
});

test("目視の抽出：高リスクから10%（最低1問）・seed で再現", () => {
  const qs = JSON.parse(readFileSync(path.join(ROOT, "data/questions.json"), "utf8"));
  const a = sampleHighRisk(qs, 5);
  assert.deepEqual(a, sampleHighRisk(qs, 5));
  assert.equal(a.length, 1);
  assert.ok(["2019A-04", "2019A-05", "2019A-22", "2019A-30"].includes(a[0]));
});

test("派生タグ：規則どおりに作り、--check はずれを検出する", (t) => {
  const qs = JSON.parse(readFileSync(path.join(ROOT, "data/questions.json"), "utf8"));
  assert.deepEqual(deriveTags(qs), { fig: ["2019A-05", "2019A-22"] });
  const ok = spawnSync(process.execPath, [path.join(ROOT, "tools/derive_tags.mjs"), "--check"], { encoding: "utf8" });
  assert.equal(ok.status, 0, ok.stderr);
  const dir = tempData(t);
  writeFileSync(path.join(dir, "derived", "tags.json"), "{}\n");
  const ng = spawnSync(process.execPath, [path.join(ROOT, "tools/derive_tags.mjs"), dir, "--check"], { encoding: "utf8" });
  assert.equal(ng.status, 1);
  execFileSync(process.execPath, [path.join(ROOT, "tools/derive_tags.mjs"), dir]);
  assert.equal(spawnSync(process.execPath, [path.join(ROOT, "tools/derive_tags.mjs"), dir, "--check"]).status, 0);
});

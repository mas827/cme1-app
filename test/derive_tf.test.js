import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deriveTf, tfSet } from "../tools/derive_tf.mjs";
import { validateDataset } from "../src/core/logic/dataset.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = { exam: "X", session: "S", no: "1-1", modified: false };
const base = (tf, answer = 2) => ({
  id: "C01-01", set: "C01", kind: "choice", skill: "concept", category: "x", tf,
  question: "正しい（誤っている）ものはどれか。",
  choices: ["文A", "文B", "文C", "文D"], answer,
  explanation: { lead: "正解の理由", choices: ["Aの理由", "Bの理由", "", "Dの理由"] },
  source: src,
});

test("set の先頭を T に替える", () => {
  assert.equal(tfSet("C01"), "T01");
  assert.equal(tfSet("C11B"), "T11B");
});

test("「正しいものを選ぶ」問題：正解の文だけ正しい", () => {
  const cards = deriveTf([base("true")], "circled");
  assert.deepEqual(cards.map((c) => [c.id, c.answer]), [["T01-01-1", 1], ["T01-01-2", 1], ["T01-01-3", 0], ["T01-01-4", 1]]);
  assert.equal(cards[2].explanation.lead, "正しい。正解の理由");
  assert.equal(cards[0].explanation.lead, "誤り。Aの理由");
  assert.deepEqual(cards[0].explanation.choices, ["この記述は誤り。Aの理由", ""]);
  assert.equal(cards[0].from, "C01-01");
  assert.equal(cards[0].source.modified, true);
  assert.match(cards[0].source.note, /選択肢①/);
  assert.equal(cards[0].shuffle, false);
});

test("「誤っているものを選ぶ」問題：正解の文だけ誤り", () => {
  const cards = deriveTf([base("false")]);
  assert.deepEqual(cards.map((c) => c.answer), [0, 0, 1, 0]);
  assert.equal(cards[1].explanation.lead, "正しい。Bの理由");
});

test("tf の無い問題からは作らない・計算問題は concept にする", () => {
  assert.deepEqual(deriveTf([base(undefined)]), []);
  assert.equal(deriveTf([{ ...base("true"), skill: "calc" }])[0].skill, "concept");
});

test("生成したカードは validateDataset を通る", () => {
  const cards = deriveTf([base("true")], "circled");
  const data = {
    questions: [base("true"), ...cards],
    sets: [{ id: "C01" }, { id: "T01" }],
    categories: { categories: [{ id: "x", label: "X" }] },
  };
  const r = validateDataset(data, { appId: "cme1", dataSource: "pack", labels: "circled" });
  assert.deepEqual(r.errors, []);
});

test("正誤カードは「選択肢が本文にも並んでいる」の警告の対象外", () => {
  const card = deriveTf([{ ...base("true"), choices: ["誤りのないことを確かめる。正しい手順である", "文B", "文C", "文D"] }])[0];
  const r = validateDataset({ questions: [card], sets: [{ id: "T01" }], categories: { categories: [{ id: "x", label: "X" }] } }, { appId: "cme1", dataSource: "pack", labels: "circled" });
  assert.ok(!r.warnings.some((w) => /本文にも並んでいます/.test(w)), r.warnings.join("\n"));
});

test("tf を付けられない問題はエラー", () => {
  const cfg = { appId: "cme1", dataSource: "pack", labels: "circled" };
  const mk = (patch) => validateDataset({ questions: [{ ...base("true"), ...patch }], sets: [{ id: "C01" }], categories: { categories: [{ id: "x", label: "X" }] } }, cfg);
  assert.ok(mk({ tf: "yes" }).errors.some((e) => /tf は/.test(e)));
  assert.ok(mk({ id: "C01-01-1" }).errors.some((e) => /大問の設問には tf/.test(e)));
  assert.ok(mk({ choices: ["文A", "[[fig:1]] の図", "文C", "文D"], figures: [{ key: "1", src: "images/a.png", alt: "a" }] }).errors.some((e) => /図・選択肢を参照しない文/.test(e)));
});

test("生成できない問題は理由を返し、カードを作らない", () => {
  const errs = [];
  const bad = [
    { ...base("true"), id: "X01-01", set: "X01" },
    { ...base("true"), explanation: { lead: "理由", choices: ["A", "", "", "D"] } },
    { ...base("true"), explanation: { lead: "[[c:1]] が正しい", choices: ["A", "B", "", "D"] } },
    { ...base("true"), choices: [["a", "b"], "B", "C", "D"] },
    { ...base("true"), explanation: undefined },
    { ...base("maybe") },
  ];
  assert.deepEqual(deriveTf(bad, "kana", errs), []);
  assert.equal(errs.length, bad.length, errs.join("\n"));
});

test("tfContext を前置きにし、元の note を残し、10択でも番号順に並ぶ", () => {
  const q = { ...base("true", 0), choices: Array.from({ length: 10 }, (_, i) => `文${i}`), tfContext: "応力集中係数について。",
    explanation: { lead: "理由0", choices: ["", ...Array.from({ length: 9 }, (_, i) => `理由${i + 1}`)] }, source: { ...src, note: "OCR由来" } };
  const cards = deriveTf([q], "circled");
  assert.deepEqual(cards.map((c) => c.id.split("-")[2]), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"]);
  assert.match(cards[0].question, /^応力集中係数について。\n次の記述は正しいか。/);
  assert.match(cards[0].source.note, /^OCR由来／問1-1 の選択肢①/);
});

test("CLI：--config で別の設定を使い、--check と validate で古さを検出する", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "tf-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(path.join(ROOT, "data"), dir, { recursive: true });
  cpSync(path.join(ROOT, "images"), path.join(dir, "images"), { recursive: true });
  const qs = JSON.parse(readFileSync(path.join(dir, "questions.json"), "utf8"));
  const c = { ...structuredClone(qs.find((q) => q.id === "2019A-30")), id: "C01-30", set: "C01", tf: "true", choices: ["24", "30", "80", "96"] };
  qs.push(c);
  writeFileSync(path.join(dir, "questions.json"), JSON.stringify(qs));
  const sets = JSON.parse(readFileSync(path.join(dir, "sets.json"), "utf8"));
  sets.push({ id: "C01", label: "章1" }, { id: "T01", label: "正誤1" });
  writeFileSync(path.join(dir, "sets.json"), JSON.stringify(sets));
  rmSync(path.join(dir, "answer_keys.json")); // 記号を digit に変えるので、カタカナの解答キーは外す（無ければ警告だけ）
  const cfg = path.join(dir, "cfg.json");
  writeFileSync(cfg, JSON.stringify({ ...JSON.parse(readFileSync(path.join(ROOT, "test/fixtures/sample.config.json"), "utf8")), labels: "digit" }));
  const node = (tool, ...a) => spawnSync(process.execPath, [path.join(ROOT, "tools", tool), dir, "--config", cfg, ...a], { encoding: "utf8" });
  assert.equal(node("derive_tf.mjs", "--check").status, 1);
  assert.match(node("validate.mjs").stdout, /derived\/tf.json が最新ではありません/);
  assert.equal(node("derive_tf.mjs").status, 0);
  assert.equal(node("derive_tf.mjs", "--check").status, 0);
  const cards = JSON.parse(readFileSync(path.join(dir, "derived", "tf.json"), "utf8"));
  assert.ok(cards.some((x) => x.id === "T01-30-4" && /選択肢4/.test(x.source.note))); // labels: digit が効いている
  const v = node("validate.mjs");
  assert.equal(v.status, 0, v.stdout);
  assert.match(v.stdout, /正誤カード 4/);
  // 元の問題から tf を外したのに tf.json を作り直さなければ、validate が止める
  writeFileSync(path.join(dir, "questions.json"), JSON.stringify(qs.map((q) => (q.id === "C01-30" ? { ...q, tf: undefined } : q))));
  assert.match(node("validate.mjs").stdout, /derived\/tf.json が最新ではありません/);
});

test("CLI：引数の誤り（値の抜け・未知のオプション）は終了コード2", () => {
  const run = (...a) => spawnSync(process.execPath, [path.join(ROOT, "tools/validate.mjs"), ...a], { encoding: "utf8" });
  assert.equal(run("--config").status, 2);
  assert.equal(run("--sample", "--seed").status, 2);
  assert.equal(run("--confg", "x").status, 2);
  assert.equal(run("a", "b").status, 2);
});

test("CLI：手書きの問題に from や T の set を使うとエラー", (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "tf-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(path.join(ROOT, "data"), dir, { recursive: true });
  cpSync(path.join(ROOT, "images"), path.join(dir, "images"), { recursive: true });
  const qs = JSON.parse(readFileSync(path.join(dir, "questions.json"), "utf8"));
  qs[0].from = "2019A-05";
  writeFileSync(path.join(dir, "questions.json"), JSON.stringify(qs));
  const r = spawnSync(process.execPath, [path.join(ROOT, "tools/validate.mjs"), dir], { encoding: "utf8" });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /from は生成した正誤カードだけ/);
});

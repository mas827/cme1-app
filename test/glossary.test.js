// 用語暗記（設計書 §7.5）
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { distractors, similarity, toQuestion } from "../src/core/logic/glossary.js";
import { seededRandom } from "../src/core/logic/shuffle.js";
import { loadRenderer, questionProps } from "../tools/render_lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const g = (id, term, category, meaning = `${term} の説明`) => ({ id, term, category, meaning });
const glossary = [g("G1", "強連成法", "c"), g("G2", "弱連成法", "c"), g("G3", "分離型解法", "c"), g("G4", "一体型解法", "c"), g("G5", "ロッキング", "e"), g("G6", "低減積分", "e")];

test("字面の近さ", () => {
  assert.equal(similarity("強連成法", "弱連成法"), 0.75);
  assert.equal(similarity("abc", "xyz"), 0);
});

test("誤答は同じ分野・字面の近い用語を優先し、自分は入れない", () => {
  const d = distractors(glossary[0], glossary, 3, seededRandom(1));
  assert.equal(d.length, 3);
  assert.ok(d.every((x) => x.category === "c" && x.id !== "G1"));
  assert.equal(d[0].id, "G2"); // 弱連成法が最も近い
});

test("4択の問題：正解の位置・解説（正解は lead、誤答はその用語の説明）", () => {
  const q = toQuestion({ ...glossary[0], reading: "きょうれんせいほう", tips: "一度に解く" }, glossary, seededRandom(3));
  assert.equal(q.choices.length, 4);
  assert.equal(q.choices[q.answer], "強連成法");
  assert.equal(q.shuffle, false);
  assert.match(q.explanation.lead, /^強連成法（きょうれんせいほう）\n強連成法 の説明\n覚え方：一度に解く$/);
  q.explanation.choices.forEach((e, i) => (i === q.answer ? assert.equal(e, "") : assert.match(e, /^.+：.+ の説明$/)));
  assert.doesNotMatch(q.question, /強連成法/); // 説明に用語が含まれていても、問題文では伏せる
  assert.match(q.question, /^〇〇 の説明/);
});

test("用語が少なくても動く（誤答が足りないときは選択肢が減る）", () => {
  const q = toQuestion(glossary[4], glossary.slice(4), seededRandom(1));
  assert.equal(q.choices.length, 2);
});

test("用語の問題も QuestionView で描け、解答後に誤答の用語の説明が出る", async () => {
  const { renderQuestion } = await loadRenderer();
  const sample = JSON.parse(readFileSync(path.join(ROOT, "data/glossary.json"), "utf8"));
  const q = toQuestion(sample[0], sample, seededRandom(2));
  const wrong = q.choices.findIndex((_, i) => i !== q.answer);
  const html = renderQuestion({ ...questionProps(q, { revealed: true, selected: wrong, confidence: 1 }) });
  assert.match(html, /不正解/);
  assert.match(html, /qv-wrong/);
});

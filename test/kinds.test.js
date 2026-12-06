// 出題形式 multi・numeric（設計書 §3.3）：判定・検証・描画・正誤カード
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { identityOrder, isCorrectAnswer, numericText, parseNumber, wrongResponse } from "../src/core/logic/answer.js";
import { validateDataset } from "../src/core/logic/dataset.js";
import { gradeMock, hydrateProgress } from "../src/core/logic/mock.js";
import { choicesHash } from "../src/core/logic/hash.js";
import { choiceOrder } from "../src/core/logic/shuffle.js";
import { deriveTf } from "../tools/derive_tf.mjs";
import { inspectHtml, loadRenderer, questionProps } from "../tools/render_lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => JSON.parse(readFileSync(path.join(ROOT, f), "utf8"));
const config = read("test/fixtures/sample.config.json");
const sample = read("data/questions.json")[0];

const multiQ = () => ({
  ...structuredClone(sample),
  id: sample.id, kind: "multi",
  choices: ["文A", "文B", "文C", "文D"], answer: [0, 2], shuffle: true,
  explanation: { lead: "A と C が正しい。", choices: ["A は正しい", "B は誤り", "C は正しい", "D は誤り"] },
});
const numQ = () => {
  const q = { ...structuredClone(sample), kind: "numeric", answer: { value: 2.5, tol: 0.05, unit: "MPa" }, explanation: { lead: "σ = F/A = 2.5 MPa" } };
  delete q.choices; delete q.choiceCols; delete q.shuffle; delete q.tf;
  return q;
};
function validateWith(q) {
  const d = { questions: read("data/questions.json"), stems: read("data/stems.json"), sets: read("data/sets.json"), categories: read("data/categories.json"), glossary: read("data/glossary.json") };
  d.questions[0] = q;
  return validateDataset(d, config);
}
const errs = (q) => validateWith(q).errors.join("\n");

test("判定：multi は組がちょうど一致、numeric は許容幅の内側", () => {
  const m = multiQ();
  assert.equal(isCorrectAnswer(m, [2, 0]), true);
  assert.equal(isCorrectAnswer(m, [0]), false);
  assert.equal(isCorrectAnswer(m, [0, 1, 2]), false);
  assert.equal(isCorrectAnswer(m, null), false);
  assert.equal(isCorrectAnswer(m, 0), false);
  const n = numQ();
  assert.equal(isCorrectAnswer(n, 2.5), true);
  assert.equal(isCorrectAnswer(n, 2.55), true);
  assert.equal(isCorrectAnswer(n, 2.56), false);
  assert.equal(isCorrectAnswer(n, "2.5"), false);
  assert.equal(isCorrectAnswer({ ...n, answer: { value: 200, rtol: 0.01 } }, 202), true);
  assert.equal(isCorrectAnswer({ ...n, answer: { value: 200, rtol: 0.01 } }, 202.1), false);
  assert.equal(isCorrectAnswer(m, wrongResponse(m)), false);
  assert.equal(isCorrectAnswer(n, wrongResponse(n)), false);
  assert.equal(numericText(n.answer), "2.5 MPa");
  assert.deepEqual(identityOrder(n), []);
  assert.deepEqual(choiceOrder(n), []);
});

test("数値の読み取り：全角・カンマ・指数を受け付け、読めなければ null", () => {
  assert.equal(parseNumber("２．５"), 2.5);
  assert.equal(parseNumber("1,200"), 1200);
  assert.equal(parseNumber("−3e2"), -300);
  assert.equal(parseNumber(".5"), 0.5);
  for (const s of ["", "abc", "1.2.3", "1e", "Infinity", "0x10"]) assert.equal(parseNumber(s), null, s);
});

test("検証：正しい multi・numeric はエラー0", () => {
  assert.deepEqual(validateWith(multiQ()).errors, []);
  assert.deepEqual(validateWith(numQ()).errors, []);
});

test("検証：multi の answer と解説", () => {
  for (const a of [[], [0, 1, 2, 3], [0, 0], [4], 1]) assert.match(errs({ ...multiQ(), answer: a }), /複数選択の answer/, JSON.stringify(a));
  const q = multiQ();
  q.explanation.choices[1] = "";
  assert.match(errs(q), /すべての選択肢に解説/);
  assert.match(errs({ ...multiQ(), tf: "false" }), /tf は "true"/);
});

test("検証：numeric の answer と禁止項目", () => {
  assert.match(errs({ ...numQ(), answer: 2.5 }), /answer は \{value/);
  assert.match(errs({ ...numQ(), answer: { value: 1, tol: -1 } }), /tol・rtol は0以上/);
  assert.match(errs({ ...numQ(), choices: ["a", "b"] }), /choices は使えません/);
  assert.match(errs({ ...numQ(), explanation: { lead: "x", choices: ["a"] } }), /lead だけ/);
  assert.match(validateWith({ ...numQ(), answer: { value: 2.5 } }).warnings.join("\n"), /許容誤差/);
});

test("模試：multi・numeric を採点し、中断の復元で順番を壊さない", () => {
  const m = { ...multiQ(), id: "M-1" };
  const n = { ...numQ(), id: "N-1" };
  const byId = new Map([[m.id, m], [n.id, n]]);
  const r = gradeMock(byId, [m.id, n.id], [[0, 2], 2.6]);
  assert.equal(r.corrects, "10");
  const changed = { ...n, answer: { value: 3, tol: 0.1 } };
  const p = { ids: [m.id, n.id], answers: [[0, 2], 2.5], orders: [[0, 1, 2, 3], []], hashes: [choicesHash(m), choicesHash(n)] };
  const h = hydrateProgress(p, new Map([[m.id, m], [n.id, changed]]));
  assert.deepEqual(h.modified, ["N-1"]);
  assert.deepEqual(h.progress.answers, [[0, 2], null]);
  assert.deepEqual(h.progress.orders[1], []);
});

test("正誤カード：multi は正解の組に入る文が「正しい」、理由は各選択肢の解説", () => {
  const q = { ...multiQ(), id: "C01-01", set: "C01", tf: "true" };
  const errors = [];
  const cards = deriveTf([q], "circled", errors);
  assert.deepEqual(errors, []);
  assert.deepEqual(cards.map((c) => c.answer), [0, 1, 0, 1]);
  assert.equal(cards[0].explanation.lead, "正しい。A は正しい");
  assert.equal(cards[1].explanation.lead, "誤り。B は誤り");
  const bad = [];
  deriveTf([{ ...q, tf: "false" }], "circled", bad);
  assert.match(bad.join(), /tf は "true" だけ/);
});

test("描画：multi は ☐ と全選択肢の理由、numeric は入力欄と単位・解答後に正解", async () => {
  const { renderQuestion } = await loadRenderer();
  const m = multiQ();
  const before = renderQuestion(questionProps(m));
  assert.match(before, /role="checkbox"/);
  assert.match(before, /全て選んで/);
  const after = renderQuestion(questionProps(m, { revealed: true, selected: [0, 1], confidence: 1 }));
  assert.match(after, /不正解/);
  assert.match(after, /選び漏れ/);
  assert.match(after, /誤って選択/);
  for (const t of ["A は正しい", "B は誤り", "C は正しい", "D は誤り"]) assert.ok(after.includes(t), t);
  assert.deepEqual(inspectHtml(after, m, undefined, { revealed: true }), []);

  const n = numQ();
  const nb = renderQuestion(questionProps(n));
  assert.match(nb, /inputMode="decimal"|inputmode="decimal"/);
  assert.match(nb, /MPa/);
  assert.doesNotMatch(nb, /選択肢を表示/);
  const nHidden = renderQuestion({ ...questionProps(n), hideChoices: true });
  assert.doesNotMatch(nHidden, /選択肢を表示/);
  const na = renderQuestion(questionProps(n, { revealed: true, selected: 2.5, confidence: 2 }));
  assert.match(na, /正解/);
  assert.match(na, /2\.5 MPa/);
  assert.doesNotMatch(na, /不正解/);
  const nw = renderQuestion(questionProps(n, { revealed: true, selected: wrongResponse(n), confidence: 1 }));
  assert.match(nw, /不正解（正解は 2\.5 MPa）/);
});

test("データパック：numeric・multi の問題を取り込め、answer は決まった項目だけ残す", async () => {
  const { packHash, parsePack } = await import("../src/core/logic/pack.js");
  const { makePack } = await import("../tools/build_pack.mjs");
  const { pack } = await makePack(path.join(ROOT, "data"), { now: new Date("2026-12-01T12:00:00Z") });
  for (const q of [numQ(), multiQ()]) {
    const p = structuredClone(pack);
    p.data.questions[0] = { ...q, answer: Array.isArray(q.answer) ? q.answer : { ...q.answer, junk: { x: 1 } } };
    p.sha256 = await packHash(p.data, p.images);
    const r = await parsePack(JSON.stringify(p), { appId: config.appId, config });
    assert.equal(r.ok, true, JSON.stringify(r.errors ?? r.error));
    const got = r.data.questions[0];
    assert.deepEqual(got.answer, q.answer);
    if (q.kind === "numeric") assert.equal(got.explanation.choices, undefined);
  }
});

test("検証：multi に choiceCols は使えない・numeric の判定は小さな値でも甘くならない", () => {
  assert.match(errs({ ...multiQ(), choiceCols: ["x", "y"], choices: [["a", "b"], ["c", "d"], ["e", "f"]], answer: [0], explanation: { lead: "x", choices: ["1", "2", "3"] } }), /choiceCols は使えません/);
  const tiny = { ...numQ(), answer: { value: 1e-14 } };
  assert.equal(isCorrectAnswer(tiny, 1e-14), true);
  assert.equal(isCorrectAnswer(tiny, 0), false);
  assert.equal(isCorrectAnswer({ ...numQ(), answer: { value: 0.3 } }, 0.1 + 0.2), true);
});

test("解答キー：multi は記号の組、numeric は数値で照合する", async () => {
  const { checkAnswerKeys } = await import("../tools/checks/answer_keys.mjs");
  const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
  const os = await import("node:os");
  const dir = mkdtempSync(path.join(os.tmpdir(), "keys-"));
  try {
    const m = { ...multiQ(), id: "C01-01", set: "C01" };
    const n = { ...numQ(), id: "C01-02", set: "C01" };
    const run = (keys) => {
      writeFileSync(path.join(dir, "answer_keys.json"), JSON.stringify({ keys: { C01: keys } }));
      return checkAnswerKeys({ data: { questions: [m, n] }, dir, config: { labels: "circled" } }).errors;
    };
    assert.deepEqual(run({ "01": "③・①", "02": 2.52 }), []);
    assert.deepEqual(run({ "01": ["①", "③"], "02": "2.5" }), []);
    const e = run({ "01": "①", "02": 3 });
    assert.equal(e.length, 2);
    assert.match(run({ "01": "①・ア", "02": "abc" }).join("\n"), /無い記号[\s\S]*数値ではありません/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

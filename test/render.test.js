// 出題画面の描画（設計書 §7.2・§8）。QuestionView を Node の SSR で描いて確かめる
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadRenderer, questionProps } from "../tools/render_lib.mjs";
import { smoke } from "../tools/render_check.mjs";
import { loadData } from "../tools/lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const questions = JSON.parse(readFileSync(path.join(ROOT, "data/questions.json"), "utf8"));
const byId = (id) => structuredClone(questions.find((q) => q.id === id));
const { renderQuestion } = await loadRenderer();
const render = (q, opts) => renderQuestion(questionProps(q, opts));

test("雛形のデータは全問 render_check --smoke を通る", async () => {
  const r = await smoke(loadData());
  assert.deepEqual(r.errors, []);
  assert.equal(r.count, questions.length);
});

test("HTML・スクリプトは文字として出る（XSS にならない）", () => {
  const q = byId("2019A-30");
  q.question = '<script>alert(1)</script><img src=x onerror="alert(2)"> **強調** [x](javascript:alert(3))';
  q.choices[1] = "<b>太字</b>";
  q.explanation.lead = "<iframe src=//evil></iframe>";
  const html = render(q, { revealed: true, selected: 1 });
  assert.doesNotMatch(html, /<script|<img src="x"|<iframe|<b>|href="javascript/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /\*\*強調\*\*/);
});

test("数式の \\href・\\url は描かれない（KaTeX の trust: false）", () => {
  const q = byId("2019A-30");
  q.question = "$\\href{javascript:alert(1)}{x}$ と $\\url{http://evil}$";
  const html = render(q);
  assert.doesNotMatch(html, /<a\s/);
});

test("解答前は解説・正誤・出典を出さない（L1）", () => {
  const q = byId("2019A-30");
  const before = render(q);
  assert.doesNotMatch(before, /qv-result|qv-verdict|出典/);
  assert.doesNotMatch(before, new RegExp(q.explanation.lead.slice(0, 10).replace(/[$\\()^.*+?[\]{}|]/g, "\\$&")));
  const after = render(q, { revealed: true, selected: 0, confidence: 2 });
  assert.match(after, /qv-result/);
  assert.match(after, /出典：令和元年度 秋期 基本情報技術者試験 午前 問30/);
});

test("選択肢の記号と [[c:N]] は表示順に従う", () => {
  const q = byId("2019A-30");
  q.explanation.lead = "正解は [[c:3]] である。";
  const html = render(q, { order: [3, 2, 1, 0], revealed: true, selected: 0 });
  // 元の添字3（正解）は表示位置0 → ア
  assert.match(html, /正解は <\/span><span class="choice-ref">ア<\/span>/);
  assert.match(html, /不正解（正解は ア）/);
});

test("誤答の理由は表示された順に並ぶ", () => {
  const q = byId("2019A-30");
  const html = render(q, { order: [2, 0, 1, 3], revealed: true, selected: 0 });
  const pos = [0, 1, 2].map((i) => html.indexOf(q.explanation.choices[i].slice(0, 8)));
  assert.ok(pos[2] < pos[0] && pos[0] < pos[1], pos.join(","));
});

test("組合せ問題は列見出しつきの表で、行が選択肢", () => {
  const html = render(byId("2019A-28"));
  assert.match(html, /<table class="choice-table">/);
  assert.match(html, /<th><span>遷移前の状態<\/span><\/th>/);
  assert.equal((html.match(/class="choice-row/g) ?? []).length, 4);
});

test("図は resolveSrc で解決した URL で描き、タップで拡大できる", () => {
  const q = byId("2019A-05");
  const html = renderQuestion({ ...questionProps(q), resolveSrc: (s) => `blob:${s}` });
  assert.match(html, /<button type="button" class="fig-btn"[^>]*><img class="fig" src="blob:images\/2019A-05-1.png"/);
});

test("拡大表示に渡す図の src は resolveSrc で解決済み", async () => {
  const { figureHandler } = await loadRenderer();
  let got;
  const h = figureHandler({ 1: { key: "1", src: "images/a.png", alt: "図" } }, (s) => `blob:${s}`, (f) => (got = f));
  h("1");
  assert.deepEqual(got, { key: "1", src: "blob:images/a.png", alt: "図" });
  h("none"); // 無い key は呼ばない
  assert.equal(got.src, "blob:images/a.png");
  assert.equal(figureHandler({}, null, undefined), undefined);
});

test("選択肢を隠す設定（L2）では、ボタンだけを出す", () => {
  const html = renderQuestion({ ...questionProps(byId("2019A-30")), hideChoices: true });
  assert.match(html, /選択肢を表示/);
  assert.doesNotMatch(html, /class="choices"/);
});

test("選択後は自信度の3ボタン、未選択なら「わからない」", () => {
  assert.match(render(byId("2019A-30")), /わからない/);
  const html = render(byId("2019A-30"), { selected: 1 });
  for (const label of ["勘", "うろ覚え", "自信あり"]) assert.match(html, new RegExp(`>${label}<`));
});

test("smoke は KaTeX のエラー・範囲外の記号・無い図の参照を検出する", async () => {
  const ctx = loadData();
  ctx.data = structuredClone(ctx.data);
  ctx.data.questions[0].question += " $\\frac{a}{$";
  ctx.data.questions[2].explanation.lead += " [[c:7]]";
  ctx.data.questions[3].question += " [[fig:none]]";
  const r = await smoke(ctx);
  assert.ok(r.errors.some((e) => /KaTeX のエラー/.test(e)));
  assert.ok(r.errors.some((e) => /（解答後）: \[\[c:N\]\] が選択肢の範囲外/.test(e)));
  assert.ok(r.errors.some((e) => /figures に無い図/.test(e)));
});

test("解説だけで参照する図は、解答前の画面では数えない", async () => {
  const ctx = loadData();
  ctx.data = structuredClone(ctx.data);
  const q = ctx.data.questions.find((x) => x.id === "2019A-30");
  q.figures = [{ key: "z", src: "images/2019A-22-1.png", alt: "参考図" }];
  q.explanation.lead += "\n[[fig:z]]";
  const r = await smoke(ctx);
  assert.deepEqual(r.errors, []);
});

test("選択肢の中の図は拡大ボタンにしない（ボタンの入れ子を作らない）", () => {
  const q = byId("2019A-30");
  q.figures = [{ key: "c", src: "images/2019A-22-1.png", alt: "回路" }];
  q.choices[1] = "[[fig:c]]";
  q.question += " [[fig:c]]";
  const html = render(q);
  const choices = html.slice(html.indexOf('<ol class="choices">'));
  assert.doesNotMatch(choices, /fig-btn/);
  assert.match(html.slice(0, html.indexOf('<ol class="choices">')), /fig-btn/); // 本文の図は拡大できる
});

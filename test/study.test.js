// 学習タブ（設計書 §7.1・§6.2）：ルーティングと画面の描画
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseHash } from "../src/core/ui/router.js";
import { loadRenderer, questionProps } from "../tools/render_lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => JSON.parse(readFileSync(path.join(ROOT, f), "utf8"));
const questions = read("data/questions.json");
const data = { questions, byId: new Map(questions.map((q) => [q.id, q])), stems: [], categories: read("data/categories.json") };
const today = "2026-12-10";
const card = (due, interval, log) => ({ s: { interval, ease: 2.5, due, reps: 1, lapses: 0 }, sch: "sm2", first: 20261201, log });
const store = (cards = {}, daily = {}, settings = {}) => ({ cards, daily, settings: { newPerDay: 20, length: { unit: "count", value: 20 }, order: "mixed", examDate: null, ...settings } });
const { renderScreen, renderQuestion } = await loadRenderer();

test("ハッシュの読み取り：壊れた % の並びでも落ちない", () => {
  assert.deepEqual(parseHash("#/q/%E0%A4").parts, ["q", "%E0%A4"]);
});

test("ハッシュの読み取り", () => {
  assert.deepEqual(parseHash(""), { path: "/study", parts: ["study"], params: {} });
  assert.deepEqual(parseHash("#/list?cat=database&status=weak"), { path: "/list", parts: ["list"], params: { cat: "database", status: "weak" } });
  assert.deepEqual(parseHash("#/q/2019A-04").parts, ["q", "2019A-04"]);
});

test("ホーム：入口ごとの復習数・未着手、連続日数、新規の残り、試験まで", () => {
  const cards = { "2019A-28": card("2026-12-09", 1, [[20261208, 0, 1, 0]]), "2019A-04": card("2026-12-20", 4, [[20261209, 1, 2, 0]]) };
  const html = renderScreen("Home", { data, today, store: store(cards, { 20261209: 5, 20261210: 3 }, { examDate: "2027-11-26" }) });
  assert.match(html, /暗記<\/span><span class="entry-due">復習 1・未着手 3/); // recall+concept の4問のうち 2019A-28 が期限切れ
  assert.match(html, /計算<\/span><span class="entry-due">復習 0・未着手 1/); // calc 2問のうち 2019A-04 は期限前
  assert.match(html, /<dt>連続<\/dt><dd>2日<\/dd>/);
  assert.match(html, /<dt>今日の解答<\/dt><dd>3<\/dd>/);
  assert.match(html, /<dt>試験まで<\/dt><dd>351日<\/dd>/);
});

test("一覧：状態で絞り込む", () => {
  const cards = { "2019A-28": card("2026-12-20", 1, [[20261209, 0, 1, 0]]) };
  const html = renderScreen("List", { data, today, store: store(cards), params: { status: "weak" } });
  assert.match(html, /1 問/);
  assert.match(html, /2019A-28/);
  const all = renderScreen("List", { data, today, store: store(cards), params: {} });
  assert.match(all, new RegExp(`${questions.length} 問`));
  assert.match(all, /未着手/);
});

test("結果：初回の正答数と打ち切り", () => {
  const html = renderScreen("Result", { result: { firstCorrect: 3, firstTotal: 4, cutRetry: 2, cutUnseen: 5, total: 9 } });
  assert.match(html, /3 \/ 4 問正解（初回）/);
  assert.match(html, /再出題の残り 2 問は明日以降に出ます/);
  assert.match(html, /まだ出していない 5 問は次の学習で出ます/);
  assert.doesNotMatch(renderScreen("Result", { result: { firstCorrect: 1, firstTotal: 1, cutRetry: 0, cutUnseen: 0 } }), /時間になった/);
});

test("設定：保存された値を表示し、pack のときだけ問題データの取込みを出す", () => {
  const st = { ...store({}, {}, { examDate: "2027-11-26", theme: "dark", hideChoices: true }), storage: { getItem: () => null }, appId: "tpl" };
  const html = renderScreen("Settings", { config: { appId: "tpl", title: "T", dataSource: "bundled" }, store: st, data, today });
  assert.match(html, /value="2027-11-26"/);
  assert.match(html, /<option value="dark" selected="">ダーク<\/option>/);
  assert.match(html, /type="checkbox" checked=""/);
  assert.match(html, /書き出す/);
  assert.doesNotMatch(html, /問題データの取込み/);
  const pack = renderScreen("Settings", { config: { appId: "tpl", title: "T", dataSource: "pack" }, store: st, data, today });
  assert.match(pack, /問題データの取込み/);
});

test("統計：解答が無いうちは合格の判定を出さず、あれば基準ごとに ◯/✕ と分野別の正答率を出す", () => {
  const cfg = { appId: "tpl", passRule: { total: 0.5, strong: { rate: 0.7, min: 3 }, zeroMax: 2 } };
  const empty = renderScreen("Stats", { config: cfg, data, store: store(), today });
  assert.match(empty, /まだ解答がありません/);
  assert.doesNotMatch(empty, /達成|未達/);
  const cards = {
    "2019A-04": card("2026-12-11", 3, [[20261209, 1, 2, 0]]),
    "2019A-28": card("2026-12-11", 1, [[20261209, 0, 2, 0], [20261209, 1, 2, 1]]),
  };
  const html = renderScreen("Stats", { config: cfg, data, store: store(cards, { 20261209: 2 }), today });
  assert.match(html, /◯ 達成<\/span>全体の正答率 50%/); // 再出題の正解は数えない
  assert.match(html, /✕ 未達<\/span>正答率 70% 以上の分野 0/); // サンプルの分野は1つ（テクノロジ系 50%）
  assert.match(html, /テクノロジ系<\/span>/);
  assert.match(html, /50%（1\/2）/);
  assert.match(html, /class="cell warn"[^>]*>1 ⚠/); // 自信あり×誤答
  assert.match(html, /問題の状態（6問）/);
  // passRule の無い試験では判定の節を出さない
  assert.doesNotMatch(renderScreen("Stats", { config: { appId: "tpl" }, data, store: store(cards), today }), /合格の見込み/);
});

test("用語：復習・未着手の数と始めるボタン、用語が無ければ案内", () => {
  const glossary = JSON.parse(readFileSync(path.join(ROOT, "data/glossary.json"), "utf8"));
  const d = { ...data, glossary };
  const st = { ...store(), glossaryCards: { G001: card("2026-12-09", 1, [[20261208, 0, 1, 0]]) } };
  const html = renderScreen("Glossary", { data: d, store: st, today });
  assert.match(html, /<dt>復習<\/dt><dd>1<\/dd>/);
  assert.match(html, /<dt>未着手<\/dt><dd>4<\/dd>/);
  assert.match(html, /5 語を始める/);
  assert.match(renderScreen("Glossary", { data: { ...data, glossary: [] }, store: st, today }), /用語のデータがまだありません/);
});

test("模試：配分の合計・中断中の案内・これまでの結果（合格圏の判定）", async () => {
  const { byGroupOf } = await loadRenderer();
  const cats = { groups: [{ id: "g1" }, { id: "g2" }], categories: [{ id: "a", group: "g1" }, { id: "b", group: "g1" }, { id: "c", group: "g2" }] };
  assert.deepEqual(byGroupOf({ a: [2, 1], b: [3, 3], c: [1, 0] }, cats), { g1: [5, 4], g2: [1, 0] });
  const cfg = { appId: "tpl", mock: { minutes: 30, blueprint: [["database", 2], ["network", 1]] }, passRule: { total: 0.5, strong: { rate: 0.7, min: 1 }, zeroMax: 0 } };
  const run = { runId: "r1", finishedAt: "2026-12-05T10:00:00Z", startedAt: "2026-12-05T09:30:00Z", elapsedMs: 600000, total: 3, correct: 2, byCat: { database: [2, 2], network: [1, 0] }, ids: ["2019A-28", "2018H-30", "2019A-30"], answers: [1, 2, 0], hashes: ["", "", ""], corrects: "110" };
  const st = { ...store(), mockRuns: [run], mockProgress: { ids: ["a", "b", "c"], answers: [0, null, null], elapsedMs: 60000 } };
  const home = renderScreen("MockHome", { config: cfg, data, store: st });
  assert.match(home, /3 問・30 分/);
  assert.match(home, /中断中の模試があります（1 \/ 3 問解答・残り 29:00）/);
  assert.match(home, /2026-12-05/);
  assert.match(home, /未達/); // サンプルの分野は1グループ（テクノロジ系）にまとまり 2/3＝67%。7割に届かないので未達
  assert.match(renderScreen("MockHome", { config: { appId: "tpl" }, data, store: st }), /模試の設定がありません/);
  const res = renderScreen("MockRun", { config: cfg, data, store: st, runId: "r1", labels: "kana" });
  assert.match(res, /2 \/ 3 問正解（67%）/);
  assert.match(res, /10:00 かかりました/);
  assert.equal((res.match(/<button type="button" class="ok"/g) ?? []).length, 2); // 見直しの正解のマス
  assert.match(renderScreen("MockRun", { config: cfg, data, store: st, runId: "none", labels: "kana" }), /見つかりません/);
});

test("見直し（review）は正誤の判定を出さず、正解と解説を出す", () => {
  const q = questions.find((x) => x.id === "2019A-30");
  const html = renderQuestion({ ...questionProps(q, { revealed: true }), review: true });
  assert.doesNotMatch(html, /qv-verdict/);
  assert.match(html, /qv-lead/);
  assert.match(html, /choice correct/);
});

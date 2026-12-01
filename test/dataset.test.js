import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateDataset } from "../src/core/logic/dataset.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => JSON.parse(readFileSync(path.join(ROOT, f), "utf8"));
const config = read("test/fixtures/sample.config.json");
const base = () => ({
  questions: read("data/questions.json"),
  stems: read("data/stems.json"),
  sets: read("data/sets.json"),
  categories: read("data/categories.json"),
  glossary: read("data/glossary.json"),
});

/** 1問目（または指定IDの問題）を書き換えたデータで検査し、エラー文を返す */
function errorsAfter(mutate, id = "2019A-04", opts = {}) {
  const d = base();
  mutate(d.questions.find((q) => q.id === id), d);
  return validateDataset(d, config, opts);
}
const hasError = (r, re) => r.errors.some((e) => re.test(e));

test("サンプルはエラー0・警告0", () => {
  const r = validateDataset(base(), config, { publicSources: config.publicSources });
  assert.deepEqual(r, { errors: [], warnings: [] });
});

test("ID・set・語彙・種別", () => {
  assert.ok(hasError(errorsAfter((q) => (q.id = "2019a-04")), /ID の形式/));
  assert.ok(hasError(errorsAfter((q, d) => (d.questions[1].id = q.id)), /重複/));
  assert.ok(hasError(errorsAfter((q) => (q.set = "1999A")), /sets.json にありません/));
  assert.ok(hasError(errorsAfter((q) => (q.category = "nothing")), /語彙にありません/));
  assert.ok(hasError(errorsAfter((q) => delete q.skill), /skill は/));
  assert.ok(hasError(errorsAfter((q) => (q.kind = "essay")), /kind が未知/));
  assert.ok(hasError(errorsAfter((q) => (q.id = "2019A-004")), /桁数/));
  assert.ok(hasError(errorsAfter((q) => (q.stem = "2019A-99")), /stems.json にありません/));
});

test("選択肢・解答", () => {
  assert.ok(hasError(errorsAfter((q) => (q.choices = ["a"])), /2〜10件/));
  assert.ok(hasError(errorsAfter((q) => (q.answer = 4)), /answer が範囲外/));
  assert.ok(hasError(errorsAfter((q) => (q.choices[1] = "")), /shuffle: false/));
  assert.ok(hasError(errorsAfter((q) => (q.choices[0] = ["x", "y"]), "2019A-30"), /文字列にしてください/));
  assert.ok(hasError(errorsAfter((q) => q.choices[0].push("余分"), "2019A-28"), /列数が合いません/));
});

test("解説", () => {
  assert.ok(hasError(errorsAfter((q) => (q.explanation.lead = " ")), /lead が空/));
  assert.ok(hasError(errorsAfter((q) => q.explanation.choices.pop()), /長さ/));
  assert.ok(hasError(errorsAfter((q) => (q.explanation.choices[1] = "")), /正解以外の解説/));
  const w = errorsAfter((q) => (q.explanation.choices[1] = "イ．分母の次数が高い"));
  assert.ok(w.warnings.some((x) => /先頭に記号/.test(x)));
  const w2 = errorsAfter((q) => (q.explanation.lead = "正解はアである。アボートは関係ない。"));
  assert.ok(w2.warnings.some((x) => /記号（ア〜コ）を直接/.test(x)));
  // shuffle: false の問題では警告しない
  const w3 = errorsAfter((q) => (q.explanation.lead = "グラフアが正しい"), "2019A-05");
  assert.ok(!w3.warnings.some((x) => /記号（ア〜コ）を直接/.test(x)));
});

test("正解の選択肢の解説は画面に出ないので警告", () => {
  assert.ok(errorsAfter((q) => (q.explanation.choices[0] = "正解の説明")).warnings.some((w) => /画面に出ません/.test(w)));
});

test("リッチテキスト：$ の対応・KaTeX・壊れた表・[[c:N]]", () => {
  assert.ok(hasError(errorsAfter((q) => (q.question += " $x")), /\$ の対応/));
  const tex = (t) => (t.includes("\\frac{") && !t.includes("}") ? "x" : t.includes("\\badcmd") ? "Undefined control sequence" : null);
  assert.ok(hasError(errorsAfter((q) => (q.question += " $\\badcmd$"), "2019A-04", { texCheck: tex }), /KaTeX の構文エラー/));
  assert.ok(hasError(errorsAfter((q) => (q.question += "\n| a | b |\n| 1 | 2 |")), /表が壊れています/));
  assert.ok(hasError(errorsAfter((q) => (q.explanation.lead += " [[c:7]]")), /\[\[c:7\]\] が選択肢の範囲外/));
});

test("図：参照の過不足・src・alt", () => {
  const id = "2019A-05";
  assert.ok(hasError(errorsAfter((q) => (q.question = q.question.replace("[[fig:1]]", "")), id), /参照されていません/));
  assert.ok(hasError(errorsAfter((q) => (q.question += "[[fig:2]]"), id), /\[\[fig:2\]\] が figures にありません/));
  for (const src of ["../secret.png", "https://example.com/a.png", "javascript:alert(1)", "images/../x.png", "images/a.svg"]) {
    assert.ok(hasError(errorsAfter((q) => (q.figures[0].src = src), id), /src は images\//), src);
  }
  assert.ok(hasError(errorsAfter((q) => (q.figures[0].alt = ""), id), /alt は文字列で必須/));
});

test("大問：本文の図の参照と、使われていない図", () => {
  const d = base();
  d.stems = [{ id: "2019A-50", text: "共通の前提 [[fig:zu1]]", figures: [{ key: "zu1", src: "images/2019A-05-1.png", alt: "図" }, { key: "zu2", src: "images/2019A-22-1.png", alt: "図" }] }];
  const q = structuredClone(d.questions[0]);
  Object.assign(q, { id: "2019A-50-1", stem: "2019A-50" });
  d.questions.push(q);
  let r = validateDataset(d, config);
  assert.ok(hasError(r, /大問の figures の zu2 が本文・設問で参照されていません/));
  q.question += " [[fig:zu2]]"; // 設問から大問の図を参照すれば使われたことになる
  r = validateDataset(d, config);
  assert.ok(!hasError(r, /zu2/), r.errors.join("\n"));
  d.stems[0].text = "前提 [[fig:zu9]]";
  assert.ok(hasError(validateDataset(d, config), /\[\[fig:zu9\]\] が大問の figures にありません/));
});

test("壊れた要素（null など）があっても例外を出さずにエラーで返す", () => {
  const d = base();
  d.questions.unshift(null);
  d.sets.push(null);
  d.stems = [null];
  d.glossary = [7];
  d.categories.categories.push(null);
  const r = validateDataset(d, config);
  for (const name of ["questions.json", "sets.json", "stems.json", "glossary.json", "categories.json の categories"]) {
    assert.ok(r.errors.some((e) => e.startsWith(`${name}: `) && /オブジェクトではありません/.test(e)), name);
  }
  assert.ok(hasError(validateDataset({ questions: "x", sets: {}, categories: [] }, config), /配列ではありません/));
});

test("記号の警告：\\$ を含む文でも数式の外の記号を見落とさない", () => {
  const w = errorsAfter((q) => (q.explanation.lead = "\\$100 のとき ア が正しい。$x$ は無関係"));
  assert.ok(w.warnings.some((x) => /記号（ア〜コ）を直接/.test(x)));
});

test("文字：制御文字・キリル文字・ハングル", () => {
  assert.ok(hasError(errorsAfter((q) => (q.question += "\u0007")), /制御文字/));
  assert.ok(hasError(errorsAfter((q) => (q.question += "Б")), /キリル文字かハングル/));
  assert.ok(hasError(errorsAfter((q) => (q.question += "한")), /キリル文字かハングル/));
});

test("出典：必須項目と publicSources（要件 E8）", () => {
  assert.ok(hasError(errorsAfter((q) => delete q.source.modified), /source に/));
  const r = errorsAfter((q) => (q.source.exam = "計算力学技術者1級"), "2019A-04", { publicSources: ["基本情報技術者試験"] });
  assert.ok(hasError(r, /data\/ に置けません/));
  // <exam>-data/ の検査では publicSources を渡さないので通る
  assert.equal(errorsAfter((q) => (q.source.exam = "計算力学技術者1級")).errors.length, 0);
});

test("表の言及の警告：「表記」「代表」には反応せず、「次の表」には反応する", () => {
  assert.ok(!errorsAfter((q) => (q.question = "表記として正しいものは、代表的な値は、発表されたのはどれか。")).warnings.some((w) => /表に言及/.test(w)));
  assert.ok(errorsAfter((q) => (q.question = "次の表に示す値から求めよ。")).warnings.some((w) => /表に言及/.test(w)));
  for (const t of ["下表の値を用いよ。", "次表から求めよ。", "表を用いて求めよ。", "表から読み取れる値はどれか。"]) {
    assert.ok(errorsAfter((q) => (q.question = t)).warnings.some((w) => /表に言及/.test(w)), t);
  }
});

test("重複問題どうしで category が違えば警告", () => {
  const r = errorsAfter((q, d) => {
    const copy = structuredClone(q);
    copy.id = "2019A-99";
    copy.category = "network";
    d.questions.push(copy);
  });
  assert.ok(r.warnings.some((w) => /category が違います/.test(w)));
});

test("用語", () => {
  const d = base();
  d.categories.glossaryCategories = [{ id: "fem", label: "有限要素法" }];
  d.glossary = [
    { id: "G001", term: "パッチテスト", meaning: "…", category: "fem" },
    { id: "G001", term: "パッチテスト", meaning: "", category: "none", freq: 5 },
  ];
  const r = validateDataset(d, config);
  for (const re of [/ID が重複/, /term と meaning/, /用語が重複/, /glossaryCategories にありません/, /freq/]) assert.ok(hasError(r, re), re);
});

test("設定：appId・blueprint・passRule", () => {
  const r = validateDataset(base(), { ...config, appId: "Bad-ID", mock: { blueprint: [["nothing", 1], ["network", 9], ["x"]] }, passRule: { total: 2 } });
  for (const re of [/appId/, /語彙にありません: nothing/, /行の形/, /passRule/]) assert.ok(hasError(r, re), re);
  const w = validateDataset(base(), { ...config, mock: { blueprint: [["network", 9]] } });
  assert.ok(w.warnings.some((x) => /network（9問）/.test(x)));
});

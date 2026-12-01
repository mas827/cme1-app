import { test } from "node:test";
import assert from "node:assert/strict";
import { mathSegments, parseBlocks, parseInline, references, splitRow } from "../src/core/logic/richtext.js";

test("表はヘッダ行の次に区切り行があるときだけ", () => {
  const b = parseBlocks("前文\n| a | b |\n|:---|:---:|\n| 1 | 2 |\n後文");
  assert.deepEqual(b.map((x) => x.type), ["para", "table", "para"]);
  assert.deepEqual(b[1].header, ["a", "b"]);
  assert.deepEqual(b[1].align, ["left", "center"]);
  assert.deepEqual(b[1].rows, [["1", "2"]]);
  assert.deepEqual(parseBlocks("| a | b |\n| 1 | 2 |").map((x) => x.type), ["para"]);
});

test("セルの区切り：$…$ の中の | と \\| は区切りにしない", () => {
  assert.deepEqual(splitRow("| $|x|$ | a \\| b | c |"), ["$|x|$", "a \\| b", "c"]);
});

test("数式・図・選択肢の参照", () => {
  const t = parseInline("値は $x^2$ で \\$5、[[c:2]] と [[fig:1]]");
  assert.deepEqual(t, [
    { t: "text", v: "値は " },
    { t: "math", v: "x^2" },
    { t: "text", v: " で $5、" },
    { t: "choice", n: 2 },
    { t: "text", v: " と " },
    { t: "fig", key: "1" },
  ]);
  assert.deepEqual(parseBlocks("$$E=mc^2$$\n[[fig:a]]").map((x) => x.type), ["math", "figure"]);
});

test("HTML や Markdown は文字として扱う", () => {
  const t = parseInline("<b>太字</b> **強調** [リンク](javascript:x)");
  assert.deepEqual(t, [{ t: "text", v: "<b>太字</b> **強調** [リンク](javascript:x)" }]);
});

test("$ の対応の検査と数式の一覧", () => {
  assert.deepEqual(mathSegments("$a$ と\n| $b$ | c |\n|---|---|\n| $d$ | e |\n$$f$$"), { tex: ["a", "b", "d", "f"], unbalanced: false });
  assert.equal(mathSegments("$a$ と $b").unbalanced, true);
});

test("行に $$…$$ が2つあれば文中の数式として扱う", () => {
  const b = parseBlocks("$$a+b$$ と $$c$$");
  assert.equal(b[0].type, "para");
  assert.deepEqual(parseBlocks("$$x$$")[0], { type: "math", tex: "x" });
});

test("閉じない $ のあとも図と選択肢の参照を読む", () => {
  assert.deepEqual(references("料金は$5です [[fig:q1]] [[c:1]]"), { figs: ["q1"], choices: [1] });
  const t = parseInline("$5 と \\$ と [[c:0]]");
  assert.equal(t.unbalanced, true);
  assert.deepEqual(t.at(-1), { t: "choice", n: 0 });
});

test("改行はそのまま保つ", () => {
  assert.deepEqual(parseBlocks("1行目\n2行目"), [{ type: "para", text: "1行目\n2行目" }]);
});

test("参照の一覧（validate 用）", () => {
  assert.deepEqual(references("[[fig:1]]\n本文 [[c:0]] [[fig:2]]"), { figs: ["1", "2"], choices: [0] });
});

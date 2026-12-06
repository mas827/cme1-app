// QuestionView を Node で描くための読み込み（render_check とテストで共用・設計書 §11.2）
// JSX は Node でそのまま読めないので、esbuild で自前のコードだけを ESM に束ねて node_modules/.cache/ に書き、import する
// （react・katex は束ねずに node_modules から読む。CommonJS を ESM に束ねると Node の組み込みを require できないため）
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import * as esbuild from "esbuild";
import { identityOrder } from "../src/core/logic/answer.js";
import { references } from "../src/core/logic/richtext.js";
import { ROOT } from "./lib.mjs";

let cached;

export async function loadRenderer() {
  if (cached) return cached;
  const entry = `
    import { createElement } from "react";
    import { renderToStaticMarkup } from "react-dom/server";
    import { QuestionView } from "./src/core/ui/QuestionView.jsx";
    export { figureHandler, sourceText } from "./src/core/ui/QuestionView.jsx";
    export function renderQuestion(props) { return renderToStaticMarkup(createElement(QuestionView, props)); }
    import { Home } from "./src/core/ui/screens/Home.jsx";
    import { List } from "./src/core/ui/screens/List.jsx";
    import { Result } from "./src/core/ui/screens/Result.jsx";
    import { Settings } from "./src/core/ui/screens/Settings.jsx";
    import { Stats } from "./src/core/ui/screens/Stats.jsx";
    import { Glossary } from "./src/core/ui/screens/Glossary.jsx";
    import { MockHome, MockRun } from "./src/core/ui/screens/Mock.jsx";
    export { byGroupOf } from "./src/core/ui/screens/Mock.jsx";
    const SCREENS = { Home, List, Result, Settings, Stats, Glossary, MockHome, MockRun };
    export function renderScreen(name, props) { return renderToStaticMarkup(createElement(SCREENS[name], props)); }
  `;
  const result = await esbuild.build({
    stdin: { contents: entry, resolveDir: ROOT, loader: "jsx", sourcefile: "render-entry.jsx" },
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    jsx: "automatic",
    write: false,
    logLevel: "error",
  });
  const code = result.outputFiles[0].text;
  const dir = path.join(ROOT, "node_modules", ".cache", "exam-render-check");
  mkdirSync(dir, { recursive: true });
  const name = `render-${createHash("sha256").update(code).digest("hex").slice(0, 12)}.mjs`;
  const file = path.join(dir, name);
  if (!existsSync(file)) {
    for (const old of readdirSync(dir)) if (old.startsWith("render-") && old !== name) rmSync(path.join(dir, old), { force: true });
    writeFileSync(file, code);
  }
  cached = await import(pathToFileURL(file).href);
  return cached;
}

/** 1問を描く props を組み立てる。order を省略すると元の順 */
export function questionProps(q, { stems = [], labels = "kana", order, revealed = false, selected = null, confidence = null } = {}) {
  const stem = q.stem ? stems.find((s) => s.id === q.stem) : undefined;
  return {
    q,
    stem,
    labels,
    order: order ?? identityOrder(q),
    revealed,
    selected,
    confidence,
    resolveSrc: (src) => src,
    onFigure: () => {},
    onSelect: () => {},
  };
}

/** その状態の画面に出る文字列（解答前は本文・選択肢、解答後は解説と誤答の理由も） */
export function displayedTexts(q, stem, revealed) {
  const texts = [stem?.text, q.question, ...(q.choiceCols ?? []), ...(q.choices ?? []).flat()];
  // 解答後の理由：choice は正解以外、multi はすべての選択肢（numeric は lead だけ）
  if (revealed) texts.push(q.explanation?.lead, ...(q.explanation?.choices ?? []).filter((_, i) => q.kind === "multi" || i !== q.answer));
  return texts.filter((t) => typeof t === "string");
}

/** 描いた HTML の検査：KaTeX のエラー・範囲外の記号・図の画像の過不足（その状態で表示されるはずの図と比べる） */
export function inspectHtml(html, q, stem, { revealed = false } = {}) {
  const problems = [];
  if (html.includes("katex-error")) problems.push("KaTeX のエラーがあります");
  if (html.includes("fig-missing")) problems.push("figures に無い図を参照しています");
  if (html.includes('class="choice-ref">?<')) problems.push("[[c:N]] が選択肢の範囲外です");
  const shown = new Set([...html.matchAll(/<img class="fig[^"]*" src="([^"]*)"/g)].map((m) => decode(m[1])));
  const figs = new Map([...(stem?.figures ?? []), ...(q.figures ?? [])].map((f) => [f.key, f.src]));
  const keys = new Set(displayedTexts(q, stem, revealed).flatMap((t) => references(t).figs));
  const expected = new Set([...keys].filter((k) => figs.has(k)).map((k) => figs.get(k)));
  for (const s of expected) if (!shown.has(s)) problems.push(`図が描かれていません: ${s}`);
  for (const s of shown) if (!expected.has(s)) problems.push(`想定外の画像があります: ${s}`);
  return problems;
}

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

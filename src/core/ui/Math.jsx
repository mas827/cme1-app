// 数式の描画（設計書 §8.2）。dangerouslySetInnerHTML を使うのはアプリ全体でここ1か所だけ
// 中身は KaTeX の出力に限る。オプションは固定（trust: false で \href 等を無効化、maxExpand でマクロ展開の暴走を止める）
import katex from "katex";

const OPTIONS = { throwOnError: false, trust: false, strict: "warn", maxSize: 20, maxExpand: 1000 };

export function renderTex(tex, display = false) {
  return katex.renderToString(String(tex), { ...OPTIONS, displayMode: display });
}

export function MathTex({ tex, display = false }) {
  return <span className={display ? "math-block" : "math"} dangerouslySetInnerHTML={{ __html: renderTex(tex, display) }} />;
}

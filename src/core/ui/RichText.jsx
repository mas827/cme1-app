// リッチテキストの描画（設計書 §8.1）。字句解析は core/logic/richtext.js、ここは React の要素にするだけ
// HTML・Markdown は解釈せず文字として出す（React の文字列として描くので XSS にならない・§8.2）
import { labelOf } from "../logic/labels.js";
import { parseBlocks, parseInline } from "../logic/richtext.js";
import { MathTex } from "./Math.jsx";

/**
 * @param text 本文・選択肢・解説の文字列
 * @param ctx {figures: {key: {src, alt}}, resolveSrc(src) → URL, labels, order（表示位置 → 元の添字）, onFigure(key)}
 */
export function RichText({ text, ctx = {}, inline = false }) {
  if (inline) return <Inline text={text} ctx={ctx} />;
  return (
    <div className="rt">
      {parseBlocks(text).map((b, i) => {
        if (b.type === "para") return <p key={i} className="rt-p"><Inline text={b.text} ctx={ctx} /></p>;
        if (b.type === "math") return <div key={i} className="rt-math"><MathTex tex={b.tex} display /></div>;
        if (b.type === "figure") return <div key={i} className="rt-fig"><Figure figKey={b.key} ctx={ctx} /></div>;
        return <Table key={i} block={b} ctx={ctx} />;
      })}
    </div>
  );
}

function Inline({ text, ctx }) {
  return parseInline(text).map((t, i) => {
    if (t.t === "text") return <span key={i}>{t.v}</span>;
    if (t.t === "math") return <MathTex key={i} tex={t.v} />;
    if (t.t === "fig") return <Figure key={i} figKey={t.key} ctx={ctx} inline />;
    return <span key={i} className="choice-ref">{choiceLabel(t.n, ctx)}</span>;
  });
}

/** [[c:N]]（元の添字）→ その時点の表示記号（設計書 §4.3） */
export function choiceLabel(n, { order, labels = "kana" } = {}) {
  const pos = order ? order.indexOf(n) : n;
  try {
    return pos >= 0 ? labelOf(pos, labels) : "?";
  } catch {
    return "?"; // 範囲外（validate がエラーにするデータ。render_check が ? を検出する）
  }
}

function Table({ block, ctx }) {
  const style = (i) => (block.align[i] ? { textAlign: block.align[i] } : undefined);
  return (
    <div className="rt-table-wrap">
      <table className="rt-table">
        <thead>
          <tr>{block.header.map((h, i) => <th key={i} style={style(i)}><Inline text={h} ctx={ctx} /></th>)}</tr>
        </thead>
        <tbody>
          {block.rows.map((r, j) => (
            <tr key={j}>{r.map((c, i) => <td key={i} style={style(i)}><Inline text={c} ctx={ctx} /></td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Figure({ figKey, ctx, inline = false }) {
  const f = ctx.figures?.[figKey];
  if (!f) return <span className="fig-missing">［図 {figKey}］</span>;
  const src = ctx.resolveSrc ? ctx.resolveSrc(f.src) : f.src;
  const img = <img className={inline ? "fig fig-inline" : "fig"} src={src} alt={f.alt ?? ""} loading="lazy" />;
  if (!ctx.onFigure) return img;
  return (
    <button type="button" className="fig-btn" onClick={() => ctx.onFigure(figKey)} aria-label={`図を拡大：${f.alt ?? figKey}`}>
      {img}
    </button>
  );
}

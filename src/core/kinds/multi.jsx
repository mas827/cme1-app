// 出題形式：複数選択（正しいものを全て選ぶ・設計書 §3.3）。answer は正しい選択肢の番号の配列、選択も番号の配列
import { isCorrectAnswer } from "../logic/answer.js";
import { labelOf } from "../logic/labels.js";
import { choiceLabel, RichText } from "../ui/RichText.jsx";

export const multi = {
  isCorrect: isCorrectAnswer,
  answerText: (q, ctx) => [...q.answer].sort((a, b) => (ctx.order ?? []).indexOf(a) - (ctx.order ?? []).indexOf(b)).map((i) => choiceLabel(i, ctx)).join("・"),
  hasSelection: (selected) => Array.isArray(selected) && selected.length > 0,
  instruction: "正しいものを全て選んでください。",
  View: MultiView,
  Reasons: MultiReasons,
};

function MultiView({ q, order, selected, revealed, labels, ctx: outer, onSelect }) {
  const ctx = { ...outer, onFigure: undefined }; // 選択肢の中の図は拡大ボタンにしない（ボタンの入れ子を避ける）
  const chosen = new Set(Array.isArray(selected) ? selected : []);
  const toggle = (orig) => {
    const next = new Set(chosen);
    if (next.has(orig)) next.delete(orig);
    else next.add(orig);
    onSelect?.(next.size ? [...next].sort((a, b) => a - b) : null); // 何も選んでいなければ未解答
  };
  const state = (orig) => {
    if (!revealed) return chosen.has(orig) ? "selected" : "";
    const ok = q.answer.includes(orig);
    if (ok && chosen.has(orig)) return "correct";
    if (ok) return "correct missed";
    return chosen.has(orig) ? "wrong" : "";
  };
  const mark = (orig) => (revealed ? (q.answer.includes(orig) ? (chosen.has(orig) ? "正解" : "選び漏れ") : chosen.has(orig) ? "誤って選択" : "") : "");
  const disabled = revealed || !onSelect;
  return (
    <ol className="choices multi">
      {order.map((orig, pos) => (
        <li key={orig}>
          <button type="button" className={`choice ${state(orig)}`} disabled={disabled} onClick={() => toggle(orig)} role="checkbox" aria-checked={chosen.has(orig)}>
            <span className="choice-box" aria-hidden="true">{chosen.has(orig) ? "☑" : "☐"}</span>
            <span className="choice-label">{labelOf(pos, labels)}</span>
            {q.choices[orig] !== "" && <span className="choice-text"><RichText text={q.choices[orig]} ctx={ctx} /></span>}
            {mark(orig) && <span className="choice-mark">{mark(orig)}</span>}
          </button>
        </li>
      ))}
    </ol>
  );
}

/** すべての選択肢について、正しい／誤りと理由を表示順に */
function MultiReasons({ q, order, ctx }) {
  return (
    <dl className="qv-wrong">
      {order.map((orig) => (
        <div key={orig} className="qv-wrong-item">
          <dt>{choiceLabel(orig, ctx)}</dt>
          <dd>
            <strong>{q.answer.includes(orig) ? "○ 正しい" : "× 誤り"}</strong>
            {q.explanation.choices[orig] && <RichText text={q.explanation.choices[orig]} ctx={ctx} />}
          </dd>
        </div>
      ))}
    </dl>
  );
}

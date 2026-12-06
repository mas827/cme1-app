// 出題形式：多肢選択（要件 B3・F2）。組合せ（choiceCols）は列見出しつきの表で、各行が選択肢ボタン（設計書 §7.2）
import { isCorrectAnswer } from "../logic/answer.js";
import { labelOf } from "../logic/labels.js";
import { choiceLabel, RichText } from "../ui/RichText.jsx";

export const choice = {
  isCorrect: isCorrectAnswer,
  hasSelection: (selected) => selected != null,
  /** 正解の表示（「不正解（正解は ア）」の ア） */
  answerText: (q, ctx) => choiceLabel(q.answer, ctx),
  View: ChoiceView,
  Reasons: WrongReasons,
};

/** 誤答の理由を、画面に表示された順に（設計書 §4.3） */
function WrongReasons({ q, order, ctx }) {
  const items = order.filter((orig) => orig !== q.answer && q.explanation.choices[orig]);
  if (!items.length) return null;
  return (
    <dl className="qv-wrong">
      {items.map((orig) => (
        <div key={orig} className="qv-wrong-item">
          <dt>{choiceLabel(orig, ctx)}</dt>
          <dd><RichText text={q.explanation.choices[orig]} ctx={ctx} /></dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * @param order 表示位置 → 元の添字。selected・状態はすべて元の添字で持つ
 */
function ChoiceView({ q, order, selected, revealed, labels, ctx: outer, onSelect }) {
  // 選択肢はボタンなので、中の図を拡大ボタンにしない（ボタンの入れ子・拡大のつもりの選択を防ぐ）
  const ctx = { ...outer, onFigure: undefined };
  const state = (orig) => {
    if (!revealed) return orig === selected ? "selected" : "";
    if (orig === q.answer) return "correct";
    return orig === selected ? "wrong" : "";
  };
  const mark = (orig) => (revealed ? (orig === q.answer ? "正解" : orig === selected ? "あなたの解答" : "") : "");
  const disabled = revealed || !onSelect;

  if (q.choiceCols) {
    return (
      <table className="choice-table">
        <thead>
          <tr>
            <th aria-label="記号" />
            {q.choiceCols.map((c, i) => <th key={i}><RichText text={c} ctx={ctx} inline /></th>)}
          </tr>
        </thead>
        <tbody>
          {order.map((orig, pos) => (
            <tr key={orig} className={`choice-row ${state(orig)}`}>
              <td>
                <button type="button" className="choice-label" disabled={disabled} onClick={() => onSelect?.(orig)} aria-pressed={orig === selected}>
                  {labelOf(pos, labels)}
                </button>
                {mark(orig) && <span className="choice-mark">{mark(orig)}</span>}
              </td>
              {q.choices[orig].map((cell, i) => <td key={i}><RichText text={cell} ctx={ctx} inline /></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    );
  }
  return (
    <ol className="choices">
      {order.map((orig, pos) => (
        <li key={orig}>
          <button type="button" className={`choice ${state(orig)}`} disabled={disabled} onClick={() => onSelect?.(orig)} aria-pressed={orig === selected}>
            <span className="choice-label">{labelOf(pos, labels)}</span>
            {q.choices[orig] !== "" && <span className="choice-text"><RichText text={q.choices[orig]} ctx={ctx} /></span>}
            {mark(orig) && <span className="choice-mark">{mark(orig)}</span>}
          </button>
        </li>
      ))}
    </ol>
  );
}

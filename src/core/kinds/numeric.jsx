// 出題形式：数値入力（設計書 §3.3）。answer は {value, tol?, rtol?, unit?}、選択は数値
import { useState } from "react";
import { isCorrectAnswer, numericText, numericTolerance, parseNumber } from "../logic/answer.js";

export const numeric = {
  isCorrect: isCorrectAnswer,
  answerText: (q) => numericText(q.answer),
  hasSelection: (selected) => typeof selected === "number" && Number.isFinite(selected),
  instruction: "数値を入力してください。",
  View: NumericView,
  Reasons: NumericReasons,
};

function NumericView({ q, selected, revealed, onSelect }) {
  const [text, setText] = useState(selected != null ? String(selected) : "");
  const unit = q.answer.unit;
  if (revealed) {
    const ok = isCorrectAnswer(q, selected);
    return (
      <div className="numeric">
        <p className={`numeric-result ${ok ? "correct" : "wrong"}`}>
          あなたの解答：{selected != null ? `${selected}${unit ? ` ${unit}` : ""}` : "（未入力）"}
        </p>
        <p>正解：{numericText(q.answer)}{numericTolerance(q.answer) > 0 ? `（±${+numericTolerance(q.answer).toPrecision(3)} まで正解）` : ""}</p>
      </div>
    );
  }
  return (
    <div className="numeric">
      <label className="numeric-input">
        <input
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          aria-label="解答の数値"
          onChange={(e) => {
            setText(e.target.value);
            onSelect?.(parseNumber(e.target.value)); // 読めない間は未選択（null）
          }}
        />
        {unit && <span className="numeric-unit">{unit}</span>}
      </label>
    </div>
  );
}

function NumericReasons() {
  return null; // 解説は lead だけ
}

// 正誤の判定（設計書 §3.3）。出題形式ごとの規則をここ1か所に置き、画面（kinds/）と模試の採点（mock.js）の両方が使う
//   choice  ：answer は選択肢の番号。response も番号
//   multi   ：answer は正しい選択肢の番号の配列（全て選ぶ）。response も番号の配列。組がちょうど一致で正解
//   numeric ：answer は {value, tol?, rtol?, unit?}。response は数値。|response − value| ≤ tol + rtol×|value| で正解

export const KIND_NAMES = ["choice", "multi", "numeric"]; // validateDataset もこの一覧で検査する

/** 選択肢を持つ形式か */
export const hasChoices = (q) => q.kind !== "numeric";

function sameSet(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  const sb = new Set(b);
  return sb.size === b.length && new Set(a).size === a.length && a.every((v) => sb.has(v));
}

/** 選択肢を元の順に並べた order（選択肢の無い形式は []） */
export const identityOrder = (q) => (Array.isArray(q.choices) ? q.choices.map((_, i) => i) : []);

/** 数値の許容幅 */
export function numericTolerance(answer) {
  return (answer.tol ?? 0) + (answer.rtol ?? 0) * Math.abs(answer.value);
}

export function isCorrectAnswer(q, response) {
  if (response == null) return false;
  if (q.kind === "multi") return sameSet(response, q.answer);
  if (q.kind === "numeric") return typeof response === "number" && Number.isFinite(response) && Math.abs(response - q.answer.value) <= numericTolerance(q.answer) + 1e-9 * Math.abs(q.answer.value); // 浮動小数の誤差だけ相対で見逃す
  return response === q.answer;
}

/** 誤答の例（検査・テスト用）：choice は正解以外の最初の番号、multi は正解の組を1つずらしたもの、numeric は許容幅の外 */
export function wrongResponse(q) {
  if (q.kind === "numeric") return q.answer.value + numericTolerance(q.answer) * 10 + 1;
  if (q.kind === "multi") {
    const n = q.choices.length;
    const set = new Set(q.answer);
    const extra = [...Array(n).keys()].find((i) => !set.has(i));
    return extra != null ? [...q.answer, extra] : q.answer.slice(1);
  }
  return q.choices.findIndex((_, i) => i !== q.answer);
}

/** 数値の答えの表示（有効数字はデータのまま・単位つき） */
export function numericText(answer) {
  return `${answer.value}${answer.unit ? ` ${answer.unit}` : ""}`;
}

/** 全角の数字・記号も受け付けて数値にする。読めなければ null */
export function parseNumber(text) {
  const s = String(text ?? "")
    .normalize("NFKC")
    .replace(/[−ー―]/g, "-")
    .replace(/,/g, "")
    .trim();
  if (!/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? v : null;
}

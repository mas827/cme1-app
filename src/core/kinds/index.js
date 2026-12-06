// 出題形式の登録（設計書 §3.3）。画面の部品はここ、正誤の判定は logic/answer.js、データの形の検査は logic/dataset.js
import { choice } from "./choice.jsx";
import { multi } from "./multi.jsx";
import { numeric } from "./numeric.jsx";

export const kinds = { choice, multi, numeric };

export function kindOf(q) {
  const k = kinds[q.kind];
  if (!k) throw new Error(`未知の出題形式です: ${q.kind}`);
  return k;
}

// 出題形式の登録（設計書 §3.3）。統計準1級で numeric を足すときはここに登録し、他のモジュールは変えない
import { choice } from "./choice.jsx";

export const kinds = { choice };

export function kindOf(q) {
  const k = kinds[q.kind];
  if (!k) throw new Error(`未知の出題形式です: ${q.kind}`);
  return k;
}

// 正誤×自信度 → grade 0〜3（要件 L12・E5・設計書 §6.1）
// 自信度：0 勘／1 うろ覚え／2 自信あり／-1 スキップ（「わからない」）
export const CONFIDENCE = { GUESS: 0, UNSURE: 1, SURE: 2, SKIP: -1 };

export function toGrade(correct, confidence) {
  if (!correct || confidence === CONFIDENCE.SKIP) return 0;
  if (confidence === CONFIDENCE.GUESS) return 1;
  if (confidence === CONFIDENCE.UNSURE) return 2;
  if (confidence === CONFIDENCE.SURE) return 3;
  throw new Error(`自信度の値が違います: ${confidence}`);
}

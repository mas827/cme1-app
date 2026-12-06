// 公式の解答キーとの照合（設計書 §4.5）。answer_keys.json はパックにも配信にも入れない
import { existsSync } from "node:fs";
import path from "node:path";
import { isCorrectAnswer } from "../../src/core/logic/answer.js";
import { indexOfLabel, LABEL_SETS } from "../../src/core/logic/labels.js";
import { readJson } from "../lib.mjs";

export function checkAnswerKeys({ data, dir, config }) {
  const errors = [];
  const warnings = [];
  const p = path.join(dir, "answer_keys.json");
  if (!existsSync(p)) {
    warnings.push("answer_keys.json がありません（解答キーとの照合をしていません）");
    return { errors, warnings };
  }
  let keys;
  try {
    keys = readJson(p).keys ?? {};
  } catch (e) {
    errors.push(`answer_keys.json: JSON として読めません（${e.message}）`);
    return { errors, warnings };
  }
  const labels = config.labels ?? "kana";
  if (!LABEL_SETS[labels]) return { errors, warnings }; // labels の誤りは validateDataset が報告する
  for (const q of data.questions ?? []) {
    if (typeof q?.id !== "string" || !q.id.startsWith(`${q.set}-`)) continue;
    const rest = q.id.slice(q.set.length + 1);
    const key = Object.hasOwn(keys, q.set) && Object.hasOwn(keys[q.set], rest) ? keys[q.set][rest] : undefined;
    if (key === undefined) {
      warnings.push(`${q.id}: 解答キーがありません`);
      continue;
    }
    if (q.kind === "numeric") {
      // 数値：キーは数値（または数値の文字列）。answer の許容幅に入るか
      const v = typeof key === "number" ? key : Number(key);
      if (!Number.isFinite(v)) errors.push(`${q.id}: 数値入力の解答キー「${key}」が数値ではありません`);
      else if (!isCorrectAnswer(q, v)) errors.push(`${q.id}: answer（${q.answer?.value}）が解答キー「${key}」と違います`);
      continue;
    }
    if (q.kind === "multi") {
      // 複数選択：キーは記号の配列か「①・③」「①,③」のような区切り文字列。組が一致するか
      const parts = Array.isArray(key) ? key : String(key).split(/[・,、\s]+/).filter(Boolean);
      const idxs = parts.map((k) => indexOfLabel(k, labels));
      if (idxs.some((i) => i < 0)) errors.push(`${q.id}: 解答キー「${parts.join("・")}」に labels（${labels}）に無い記号があります`);
      else if (!isCorrectAnswer(q, idxs)) errors.push(`${q.id}: answer（${JSON.stringify(q.answer)}）が解答キー「${parts.join("・")}」と違います`);
      continue;
    }
    const idx = indexOfLabel(key, labels);
    if (idx < 0) errors.push(`${q.id}: 解答キーの記号「${key}」が labels（${labels}）にありません`);
    else if (idx !== q.answer) errors.push(`${q.id}: answer（${q.answer}）が解答キー「${key}」と違います`);
  }
  return { errors, warnings };
}

// 公式の解答キーとの照合（設計書 §4.5）。answer_keys.json はパックにも配信にも入れない
import { existsSync } from "node:fs";
import path from "node:path";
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
    const idx = indexOfLabel(key, labels);
    if (idx < 0) errors.push(`${q.id}: 解答キーの記号「${key}」が labels（${labels}）にありません`);
    else if (idx !== q.answer) errors.push(`${q.id}: answer（${q.answer}）が解答キー「${key}」と違います`);
  }
  return { errors, warnings };
}

// 用語暗記（要件 F9・L14・設計書 §7.5）：説明を見せて用語を4択で選ぶ問題を作る
// 誤答の選択肢は、同じ分野で字面の似た用語を優先する（FE の abbrDistractors を一般化）
import { shuffle } from "./shuffle.js";

/** 2つの用語の字面の近さ（共通の文字の割合。0〜1） */
export function similarity(a, b) {
  const A = new Set([...a]);
  const B = new Set([...b]);
  let common = 0;
  for (const ch of A) if (B.has(ch)) common++;
  return common / Math.max(A.size, B.size, 1);
}

/** 誤答の用語を n 個選ぶ：同じ分野 → 他の分野、それぞれ字面の近い順（同点は乱数） */
export function distractors(entry, glossary, n = 3, rng = Math.random) {
  const others = glossary.filter((g) => g.id !== entry.id && g.term !== entry.term);
  const score = (g) => (g.category === entry.category ? 1 : 0) + similarity(entry.term, g.term);
  return shuffle(others, rng)
    .sort((x, y) => score(y) - score(x))
    .slice(0, n);
}

const plain = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
/** 説明の中に出てくる用語そのものを伏せる（問題文に答えが見えないように） */
export const maskTerm = (text, term) => (term ? plain(text).split(term).join("〇〇") : plain(text));
const short = (s, max = 80) => (plain(s).length > max ? `${plain(s).slice(0, max)}…` : plain(s));

/**
 * 用語を4択の問題にする（QuestionView でそのまま描ける形）。選択肢の並びはここで決める（shuffle: false）
 * 解説：正解は 正式名・読み・説明・覚え方、誤答はその用語の説明（取り違えた用語の意味も覚えられる）
 */
export function toQuestion(entry, glossary, rng = Math.random) {
  const pool = [entry, ...distractors(entry, glossary, 3, rng)];
  const choices = shuffle(pool, rng);
  const answer = choices.indexOf(entry);
  const lead = [
    `${entry.term}${entry.reading ? `（${entry.reading}）` : ""}${entry.full ? `：${entry.full}` : ""}`,
    plain(entry.meaning),
    entry.tips ? `覚え方：${plain(entry.tips)}` : null,
  ].filter(Boolean).join("\n");
  return {
    id: entry.id,
    kind: "choice",
    skill: "recall",
    category: entry.category,
    question: `${maskTerm(entry.meaning, entry.term)}\n\nこの説明に当てはまる用語はどれか。`,
    choices: choices.map((g) => g.term),
    shuffle: false,
    answer,
    explanation: { lead, choices: choices.map((g) => (g === entry ? "" : `${g.term}：${short(g.meaning)}`)) },
    source: { exam: "用語", session: "", no: entry.id, modified: true },
  };
}

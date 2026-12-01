// 選択肢記号（設計書 §2.3・要件 E9）
export const LABEL_SETS = {
  kana: ["ア", "イ", "ウ", "エ", "オ", "カ", "キ", "ク", "ケ", "コ"],
  digit: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10"],
  alpha: ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"],
  circled: ["①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨", "⑩"],
};

export function labelOf(index, kind = "kana") {
  const set = LABEL_SETS[kind];
  if (!set) throw new Error(`未知の記号体系です: ${kind}`);
  if (!Number.isInteger(index) || index < 0 || index >= set.length) throw new Error(`記号の添字が範囲外です: ${index}`);
  return set[index];
}

/** 記号 → 添字（解答キーの照合用）。見つからなければ -1 */
export function indexOfLabel(label, kind = "kana") {
  const set = LABEL_SETS[kind];
  if (!set) throw new Error(`未知の記号体系です: ${kind}`);
  return set.indexOf(label);
}

// 重複判定用の正規化（設計書 §6.3・PLAYBOOK §3）
export function normalizeText(s) {
  return String(s ?? "")
    .normalize("NFKC")
    .replace(/\[\[fig:[^\]]*\]\]/g, "")
    .replace(/\s+/g, "")
    .toLowerCase();
}

/** 本文の先頭80字＋正解の選択肢。本文だけだと定型文言の別問題を同一視する */
export function dupKey(q) {
  if (!Array.isArray(q.choices)) return `${normalizeText(q.question).slice(0, 80)}#${JSON.stringify(q.answer)}`; // 数値入力
  if (Array.isArray(q.answer)) return `${normalizeText(q.question).slice(0, 80)}#${q.answer.map((i) => normalizeText([q.choices[i]].flat().join("|"))).join("+")}`; // 複数選択
  const ans = q.choices[q.answer];
  const ansText = Array.isArray(ans) ? ans.join("|") : ans;
  return `${normalizeText(q.question).slice(0, 80)}#${normalizeText(ansText)}`;
}

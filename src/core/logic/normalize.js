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
  const ans = q.choices[q.answer];
  const ansText = Array.isArray(ans) ? ans.join("|") : ans;
  return `${normalizeText(q.question).slice(0, 80)}#${normalizeText(ansText)}`;
}

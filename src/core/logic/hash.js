// choicesHash（設計書 §6.3）：選択肢と正解が変わったかを見分ける32ビットのハッシュ（FNV-1a）
export function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

export function choicesHash(q) {
  return hash32(JSON.stringify([q.choices, q.answer]));
}

// 乱数（シード可）と選択肢の並べ替え（設計書 §6.2）

/** シードつきの乱数（mulberry32）。0以上1未満を返す関数 */
export function seededRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates。新しい配列を返す */
export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 表示位置 i に出す元の添字の配列。shuffle: false なら元の順 */
export function choiceOrder(q, rng = Math.random) {
  if (!Array.isArray(q.choices)) return []; // 数値入力などは選択肢が無い
  const idx = q.choices.map((_, i) => i);
  return q.shuffle === false ? idx : shuffle(idx, rng);
}

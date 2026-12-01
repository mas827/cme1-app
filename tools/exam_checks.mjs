// 試験別のチェックと派生タグの規則（設計書 §11.1・§4.5）。試験アプリではこのファイルだけを書き換える
// checks：(ctx) => ({errors, warnings})。ctx = {data, config, dir, base}
export const checks = [];

// 派生タグ：名前 → 問題を受け取って true/false。derive_tags.mjs が data/derived/tags.json を作る
export const tagRules = {
  fig: (q) => Array.isArray(q.figures) && q.figures.length > 0,
};

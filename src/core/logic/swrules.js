// サービスワーカーの判定規則（設計書 §9.2）。SW 本体（src/sw/sw.js）から使い、Node のテストでも確かめる
const TYPES = {
  html: "text/html",
  js: "text/javascript",
  mjs: "text/javascript",
  css: "text/css",
  json: "application/json",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  svg: "image/svg+xml",
  woff2: "font/woff2",
  webmanifest: "application/manifest+json",
};

/** 拡張子から期待する Content-Type（null は判定しない） */
export function expectedType(pathname) {
  const m = /\.([a-z0-9]+)$/i.exec(pathname);
  if (!m) return pathname.endsWith("/") ? "text/html" : null;
  return TYPES[m[1].toLowerCase()] ?? null;
}

/** Content-Type が期待どおりか（パラメータ ;charset は無視。JS は application/javascript も可） */
export function typeMatches(expected, contentType) {
  if (!expected) return true;
  const got = String(contentType ?? "").split(";")[0].trim().toLowerCase();
  if (expected === "text/javascript") return got === "text/javascript" || got === "application/javascript";
  return got === expected;
}

/**
 * キャッシュしてよい応答か（設計書 §9.2）
 * res = {ok, type, redirected, contentType}、html のときは bodyText と version も渡す
 * HTML は本文の app-build の目印がこの SW の版と一致すること（Wi-Fi のログイン画面や、配信中に入れ替わった別の版の HTML をキャッシュしないため）
 */
export function safeToCache(res, pathname, bodyText, version) {
  if (!res.ok || res.type !== "basic" || res.redirected) return false;
  const expected = expectedType(pathname);
  if (!expected) return false; // 種類の分からないファイルはキャッシュしない（閉じる側に倒す）
  if (!typeMatches(expected, res.contentType)) return false;
  if (expected === "text/html") return typeof bodyText === "string" && typeof version === "string" && bodyText.includes(`<meta name="app-build" content="${version}">`);
  return true;
}

/** アプリ本体（1つでも取れなければ install を失敗させる）か。図と KaTeX のフォントは失敗しても止めない（起動時に取り直す） */
export function isCore(path) {
  return !/^images\//.test(path) && !/^katex\/fonts\//.test(path);
}

/** 画面遷移として index.html を返すべき要求か（./・./?…・./index.html） */
export function isAppShell(url, scope) {
  if (!url.startsWith(scope)) return false;
  const rest = url.slice(scope.length).split("#")[0];
  return rest === "" || rest.startsWith("?") || rest === "index.html" || rest.startsWith("index.html?");
}

/** 古いキャッシュの判定：自分の appId の接頭辞で、今の版でないもの */
export function isStaleCache(name, appId, current) {
  // 「appId-版（16進12桁）」に厳密に合わせる（同じオリジンの別アプリ cme1-b などのキャッシュを消さない）
  return new RegExp(`^${appId}-[0-9a-f]{12}$`).test(name) && name !== current;
}

/** URL のパス（スコープからの相対・エンコード済み）をプリキャッシュ一覧と同じ形（デコード済み）にする。不正なら null */
export function precachePath(url, scope) {
  if (!url.startsWith(scope)) return null;
  try {
    return decodeURIComponent(url.slice(scope.length).split(/[?#]/)[0]);
  } catch {
    return null;
  }
}

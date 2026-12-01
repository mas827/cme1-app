// サービスワーカー（要件 F13・設計書 §9）
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expectedType, isAppShell, isCore, isStaleCache, precachePath, safeToCache, typeMatches } from "../src/core/logic/swrules.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ok = { ok: true, type: "basic", redirected: false };
const html = '<!doctype html><meta name="app-build" content="1a2b3c4d5e6f">';

test("キャッシュしてよい応答：正常・同一オリジン・リダイレクトなし・種類が合う", () => {
  assert.equal(safeToCache({ ...ok, contentType: "text/javascript; charset=utf-8" }, "app.ABC.js"), true);
  assert.equal(safeToCache({ ...ok, contentType: "application/javascript" }, "app.ABC.js"), true);
  assert.equal(safeToCache({ ...ok, contentType: "image/png" }, "images/a.png"), true);
  assert.equal(safeToCache({ ...ok, ok: false, contentType: "image/png" }, "images/a.png"), false);
  assert.equal(safeToCache({ ...ok, type: "opaqueredirect", contentType: "text/css" }, "app.css"), false);
  assert.equal(safeToCache({ ...ok, redirected: true, contentType: "text/css" }, "app.css"), false);
  assert.equal(safeToCache({ ...ok, contentType: "text/html" }, "app.ABC.js"), false); // JS の代わりに HTML（ログイン画面など）
  assert.equal(safeToCache({ ...ok, contentType: "application/octet-stream" }, "data/unknown.bin"), false); // 種類の分からないファイル
});

test("HTML は app-build の目印があるときだけ（Wi-Fi のログイン画面をキャッシュしない）", () => {
  assert.equal(safeToCache({ ...ok, contentType: "text/html; charset=utf-8" }, "index.html", html, "1a2b3c4d5e6f"), true);
  assert.equal(safeToCache({ ...ok, contentType: "text/html" }, "index.html", html, "ffffffffffff"), false); // 配信中に入れ替わった別の版
  assert.equal(safeToCache({ ...ok, contentType: "text/html" }, "index.html", "<html>ログインしてください</html>", "1a2b3c4d5e6f"), false);
  assert.equal(safeToCache({ ...ok, contentType: "text/html" }, "index.html", undefined, "1a2b3c4d5e6f"), false);
});

test("拡張子と Content-Type", () => {
  assert.equal(expectedType("katex/fonts/KaTeX_Main-Regular.woff2"), "font/woff2");
  assert.equal(expectedType("data/questions.json"), "application/json");
  assert.equal(expectedType("unknown.xyz"), null);
  assert.equal(typeMatches(null, "anything"), true);
  assert.equal(typeMatches("image/png", "IMAGE/PNG"), true);
});

test("本体と、失敗しても install を止めないもの（図・フォント）", () => {
  assert.equal(isCore("index.html"), true);
  assert.equal(isCore("app.ABC.js"), true);
  assert.equal(isCore("data/questions.json"), true);
  assert.equal(isCore("images/2019A-05-1.png"), false);
  assert.equal(isCore("katex/fonts/KaTeX_Main-Regular.woff2"), false);
});

test("画面遷移として index.html を返す URL", () => {
  const scope = "https://user.github.io/cme1-app/";
  for (const u of ["", "?x=1", "index.html", "index.html?a", "#/study"]) assert.equal(isAppShell(scope + u, scope), true, u);
  for (const u of ["app.js", "data/questions.json", "other/"]) assert.equal(isAppShell(scope + u, scope), false, u);
  assert.equal(isAppShell("https://user.github.io/fe-app/", scope), false); // 同じオリジンの別アプリ
});

test("古いキャッシュは自分の appId の接頭辞のものだけ消す", () => {
  assert.equal(isStaleCache("cme1-aaaaaaaaaaaa", "cme1", "cme1-bbbbbbbbbbbb"), true);
  assert.equal(isStaleCache("cme1-bbbbbbbbbbbb", "cme1", "cme1-bbbbbbbbbbbb"), false);
  assert.equal(isStaleCache("fe-exam-v3", "cme1", "cme1-bbbbbbbbbbbb"), false); // 同じオリジンの FE アプリのキャッシュ
  assert.equal(isStaleCache("cme1-b-aaaaaaaaaaaa", "cme1", "cme1-bbbbbbbbbbbb"), false); // appId が cme1-b の別アプリ
});

test("URL のパスをデコードしてプリキャッシュ一覧と比べる", () => {
  const scope = "https://u.github.io/app/";
  assert.equal(precachePath(scope + "images/%E5%9B%B31.png?v=1", scope), "images/図1.png");
  assert.equal(precachePath(scope + "images/%E0.png", scope), null);
  assert.equal(precachePath("https://u.github.io/other/a.png", scope), null);
});

test("ビルド：sw.js に版・appId・プリキャッシュ一覧（sw.js を除く全ファイル）が入り、index.html から登録する", () => {
  execFileSync(process.execPath, [path.join(ROOT, "tools/build.mjs")], { cwd: ROOT });
  const dist = path.join(ROOT, "dist");
  const sw = readFileSync(path.join(dist, "sw.js"), "utf8");
  const index = readFileSync(path.join(dist, "index.html"), "utf8");
  const version = /<meta name="app-build" content="([0-9a-f]+)">/.exec(index)[1];
  assert.ok(sw.includes(`tpl-${version}`), "キャッシュ名（appId-版）が入っていない"); // esbuild が `${APP_ID}-${VERSION}` を1つの文字列に畳む
  const list = JSON.parse(/\[("(?:[^"\\]|\\.)*"(?:,"(?:[^"\\]|\\.)*")*)\]/.exec(sw)[0]);
  assert.ok(list.includes("index.html") && list.includes("data/questions.json") && list.includes("images/2019A-05-1.png"));
  assert.ok(list.includes("data/derived/tf.json"), "正誤カードのファイル（無ければ空）がプリキャッシュに無い");
  assert.ok(!list.includes("sw.js"));
  assert.match(index, /<script src="register-sw\.[A-Z0-9]+\.js" defer><\/script>/);
  assert.ok(list.some((f) => /^register-sw\./.test(f)));
});

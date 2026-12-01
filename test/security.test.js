// 静的チェック（設計書 §8.2）：危険な描画の入口と KaTeX のオプションを固定する
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir) {
  return readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const sources = walk(path.join(ROOT, "src")).filter((p) => /\.(jsx?|mjs)$/.test(p));
const rel = (p) => path.relative(ROOT, p).split(path.sep).join("/");

test("dangerouslySetInnerHTML は core/ui/Math.jsx の1か所だけ", () => {
  const hits = sources.filter((p) => readFileSync(p, "utf8").includes("dangerouslySetInnerHTML")).map(rel);
  assert.ok(hits.every((p) => p === "src/core/ui/Math.jsx"), hits.join(", "));
});

test("innerHTML・eval・new Function を使わない", () => {
  const hits = sources.filter((p) => /\.innerHTML\s*=|\beval\s*\(|new Function\s*\(/.test(readFileSync(p, "utf8"))).map(rel);
  assert.deepEqual(hits, []);
});

test("KaTeX の呼び出しは Math.jsx だけで、オプションは固定", () => {
  const callers = sources.filter((p) => /katex\.(render|renderToString)\s*\(/.test(readFileSync(p, "utf8"))).map(rel);
  assert.ok(callers.every((p) => p === "src/core/ui/Math.jsx"), callers.join(", "));
  for (const p of callers) {
    const s = readFileSync(path.join(ROOT, p), "utf8");
    for (const opt of ["throwOnError: false", "trust: false", 'strict: "warn"', "maxSize: 20", "maxExpand: 1000"]) assert.ok(s.includes(opt), `${p}: ${opt}`);
  }
});

test("index.html にインラインスクリプト・インラインのイベント属性が無い", () => {
  const html = readFileSync(path.join(ROOT, "index.html"), "utf8");
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
    assert.match(m[1], /\bsrc=/, "src の無い script がある");
    assert.equal(m[2].trim(), "", "script の中身がある");
  }
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i);
});

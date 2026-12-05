#!/usr/bin/env node
// 模試の通し確認（ローカル専用・CIでは使わない・設計書 §11.3）：開始 → 途中で離れる → 再開 → 採点 → 結果・見直し・統計の推移
// 使い方：node tools/local/mock_check.mjs [dist のディレクトリ]（appId は exam.config.json から読む）
import { createServer } from "node:http";
import { readFileSync, statSync } from "node:fs";
import { launch } from "./cdp.mjs";
import path from "node:path";
const dist = path.resolve(process.argv[2] ?? "dist");
const appId = JSON.parse(readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "../../exam.config.json"), "utf8")).appId;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return res.writeHead(400).end(); }
  if (p.endsWith("/")) p += "index.html";
  const f = path.join(dist, p);
  if (!f.startsWith(dist) || !statSync(f, { throwIfNoEntry: false })?.isFile()) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
});
await new Promise((r) => server.listen(8773, "127.0.0.1", r));
const { send, ev, close } = await launch();
try {
  const click = (sel, text) => ev(`(() => { const el = [...document.querySelectorAll(${JSON.stringify(sel)})].find(e => ${text ? `e.textContent.includes(${JSON.stringify(text)})` : "true"}); if (!el) return false; el.click(); return true; })()`);
  const pickFirst = () => ev("(() => { const b = document.querySelector('.choices .choice, .choice-table .choice-label'); if (!b) return false; b.click(); return true; })()");
  await send("Page.enable"); await send("Page.navigate", { url: "http://127.0.0.1:8773/#/mock" }); await sleep(2500);
  await ev("window.confirm = () => true");
  await click("button", "始める"); await sleep(500);
  console.log("exam:", await ev("location.hash"), "|", await ev("document.querySelector('.mock-bar')?.innerText.replace(/\\n/g,' ')"), "| tabs hidden:", await ev("!document.querySelector('.tabs')"), "| confidence buttons:", await ev("!!document.querySelector('.btn-conf, .btn-skip')"));
  for (let i = 0; i < 3; i++) {
    const ok = await pickFirst(); await sleep(150);
    await click("button", "次へ"); await sleep(150);
  }
  await send("Page.navigate", { url: "http://127.0.0.1:8773/#/study" }); await sleep(800);
  await send("Page.navigate", { url: "http://127.0.0.1:8773/#/mock" }); await sleep(800);
  console.log("resume banner:", await ev("document.querySelector('.mock .banner')?.innerText.replace(/\\n/g,' ')"));
  await click("button", "再開する"); await sleep(500);
  console.log("resumed at:", await ev("document.querySelector('.qv-head')?.innerText.replace(/\\n/g,' ')"), "|", await ev("document.querySelector('.mock-bar span:nth-child(2)')?.innerText"));
  const total = await ev("parseInt(document.querySelector('.mock-bar span:nth-child(2)').innerText.split('/')[1], 10)");
  if (!Number.isInteger(total) || total < 1) throw new Error(`問題数を読み取れません: ${total}`);
  for (let i = 0; i < total; i++) { await pickFirst(); await sleep(120); await click("button", "次へ"); await sleep(120); }
  await ev("window.confirm = () => true");
  console.log("before grade:", await ev("document.querySelector('.mock-bar span:nth-child(2)')?.innerText"));
  await click("button", "採点"); await sleep(800);
  console.log("run answers:", await ev(`JSON.stringify(JSON.parse(localStorage.getItem('${appId}-mock-v1')).runs[0].answers)`));
  console.log("result:", await ev("location.hash.replace(/r[a-z0-9]+/, 'r…')"), "|", await ev("document.querySelector('.mock-run .result-score')?.innerText"), "| review cells:", await ev("document.querySelectorAll('.mock-grid.review li').length"));
  await click(".mock-grid.review button"); await sleep(400);
  console.log("review q1:", await ev("document.querySelector('.qv-verdict')?.innerText"), "| lead:", await ev("!!document.querySelector('.qv-lead')"));
  console.log("storage: srs=", await ev(`localStorage.getItem('${appId}-srs-v1') ?? 'none'`), "| runs=", await ev(`JSON.parse(localStorage.getItem('${appId}-mock-v1')).runs.length`), "| progress=", await ev(`localStorage.getItem('${appId}-mock-progress-v1') ?? 'none'`), "| daily=", await ev(`localStorage.getItem('${appId}-daily-v1')`));
  await send("Page.navigate", { url: "http://127.0.0.1:8773/#/stats" }); await sleep(800);
  console.log("stats trend:", await ev("[...document.querySelectorAll('.stats h3')].map(h=>h.innerText).filter(t=>t.includes('模試')).join()"), await ev("document.querySelector('[aria-label=模試の推移] .bar-value')?.innerText"));
} finally { await close(); server.close(); }

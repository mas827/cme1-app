#!/usr/bin/env node
// 学習タブの通し確認（ローカル専用・CIでは使わない・設計書 §11.3）：ホーム → 暗記 → 始める → 選択・自信度・次へ を結果まで → 一覧 → 詳細
// 使い方：node tools/local/study_check.mjs [dist のディレクトリ]（appId は exam.config.json から読む）
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertPortFree } from "./cdp.mjs";

await assertPortFree(9335);
const dist = path.resolve(process.argv[2] ?? "dist");
const appId = JSON.parse(readFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), "../../exam.config.json"), "utf8")).appId;
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const server = createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, "http://x").pathname); if (p.endsWith("/")) p += "index.html";
  const f = path.join(dist, p);
  if (!statSync(f, { throwIfNoEntry: false })?.isFile()) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[path.extname(f)] ?? "application/octet-stream" }).end(readFileSync(f));
});
await new Promise((r) => server.listen(8769, "127.0.0.1", r));
const profile = mkdtempSync(path.join(os.tmpdir(), "e2e-"));
const chrome = spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`, "--remote-debugging-port=9335", "--window-size=500,900", "about:blank"], { stdio: "ignore" });
try {
  let t; for (let i = 0; i < 50 && !t; i++) { try { t = await (await fetch("http://127.0.0.1:9335/json/list")).json(); } catch { await sleep(200); } }
  const ws = new WebSocket(t.find((x) => x.type === "page").webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0; const pend = new Map();
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true })).result?.result?.value;
  const click = (sel, text) => ev(`(() => { const els = [...document.querySelectorAll(${JSON.stringify(sel)})]; const el = els.find(e => ${text ? `e.textContent.includes(${JSON.stringify(text)})` : "true"}); if (!el) return false; el.click(); return true; })()`);
  await send("Page.enable");
  await send("Page.navigate", { url: "http://127.0.0.1:8769/" }); await sleep(2500);
  console.log("home:", await ev("document.querySelector('.home-entries')?.innerText.replace(/\\n/g,' ')"));
  await click(".entry", "暗記"); await sleep(400);
  console.log("setup:", await ev("document.querySelector('.setup-plan')?.innerText"), await ev("location.hash"));
  await click("button", "始める"); await sleep(400);
  // 戻る操作の確認でキャンセルしても、出題が最初からやり直しにならないこと
  const before = await ev("document.querySelector('.qv-head')?.innerText.replace(/\\n/g,' ')");
  await ev("(() => { const b = document.querySelector('.choices .choice, .choice-table .choice-label'); b.click(); })()"); await sleep(100);
  await click(".btn-conf", "自信あり"); await sleep(150); await click(".btn-next"); await sleep(250);
  const afterOne = await ev("document.querySelector('.qv-head')?.innerText.replace(/\\n/g,' ')");
  await ev("window.confirm = () => false; history.back()"); await sleep(600);
  const afterCancel = await ev("document.querySelector('.qv-head')?.innerText.replace(/\\n/g,' ')");
  console.log("back-cancel:", before, "→", afterOne, "→ (戻る→キャンセル)", afterCancel, afterCancel === afterOne ? "OK" : "NG", await ev("location.hash"));
  const seen = []; let retries = 0;
  const known = {}; // 問題ID → 正解の選択肢の文（解答後の表示から覚え、再出題で選ぶ）
  for (let step = 0; step < 60; step++) {
    if (await ev("!!document.querySelector('.result')")) break;
    const head = await ev("document.querySelector('.qv-head')?.innerText.replace(/\\n/g,' ')");
    const qid = await ev("document.querySelector('.qv-id')?.innerText");
    if (head?.includes("再出題")) retries++;
    seen.push(head);
    // 初回は1番目の選択肢（誤答になりやすい）、再出題では覚えた正解を選ぶ
    await ev(`(() => { const btns = [...document.querySelectorAll('.choices .choice, .choice-table .choice-row')]; const want = ${JSON.stringify(known[qid] ?? null)}; const body = (b) => b.matches('.choice-row') ? [...b.querySelectorAll('td')].slice(1).map(td => td.innerText).join('|') : (b.querySelector('.choice-text')?.innerText ?? ''); const el = (want && btns.find(b => body(b) === want)) || btns[0]; (el.matches('.choice-row') ? el.querySelector('.choice-label') : el).click(); })()`);
    await sleep(150);
    await click(".btn-conf", "自信あり"); await sleep(200);
    seen[seen.length - 1] += ` → ${await ev("document.querySelector('.qv-verdict')?.innerText")}`;
    known[qid] = await ev("(() => { const el = document.querySelector('.choices .choice.correct, .choice-table .choice-row.correct'); return !el ? null : el.matches('.choice-row') ? [...el.querySelectorAll('td')].slice(1).map(td => td.innerText).join('|') : (el.querySelector('.choice-text')?.innerText ?? ''); })()");
    await click(".btn-next"); await sleep(250);
  }
  console.log(seen.map((s, i) => `${i + 1}. ${s}`).join("\n"));
  console.log("retries:", retries);
  console.log("result:", await ev("document.querySelector('.result')?.innerText.replace(/\\n/g,' ')"));
  console.log("saved srs keys:", await ev(`Object.keys(JSON.parse(localStorage.getItem('${appId}-srs-v1')||'{}')).join(',')`));
  console.log("daily:", await ev(`localStorage.getItem('${appId}-daily-v1')`));
  await click(".btn", "ホームへ"); await sleep(300);
  console.log("home after:", await ev("document.querySelector('.home-stats')?.innerText.replace(/\\n/g,' ')"));
  await send("Page.navigate", { url: "http://127.0.0.1:8769/#/list?status=weak" }); await sleep(1500);
  console.log("list weak:", await ev("document.querySelector('.list-count')?.innerText"), await ev("[...document.querySelectorAll('.list-id')].map(e=>e.innerText).join(',')"));
  await click(".list-row"); await sleep(400);
  console.log("detail:", await ev("location.hash"), "verdict shown:", await ev("!!document.querySelector('.qv-verdict')"), "lead:", await ev("!!document.querySelector('.qv-lead')"));
  ws.close();
} finally { chrome.kill(); server.close(); await sleep(300); rmSync(profile, { recursive: true, force: true }); }

#!/usr/bin/env node
// データパックの取込みの通し確認（ローカル専用・CIでは使わない・設計書 §11.3）
// 使い方：node tools/local/pack_check.mjs <pack モードでビルドした dist> <パックのファイル> [図のある問題の ID]
//   取込み画面でファイルを選ぶ → 再読み込みして出題画面と図（blob: の URL）が出るか → オフラインでも出るか
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertPortFree } from "./cdp.mjs";

await assertPortFree(9336);

const [distArg, packArg, figId] = process.argv.slice(2);
if (!distArg || !packArg) {
  console.error("使い方：node tools/local/pack_check.mjs <dist> <pack.json>");
  process.exit(2);
}
const dist = path.resolve(distArg);
const pack = path.resolve(packArg);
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
await new Promise((r) => server.listen(8770, "127.0.0.1", r));
const profile = mkdtempSync(path.join(os.tmpdir(), "pack-check-"));
const start = () => spawn("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`, "--remote-debugging-port=9336", "about:blank"], { stdio: "ignore" });
async function connect() {
  let t;
  for (let i = 0; i < 50 && !t; i++) { try { t = await (await fetch("http://127.0.0.1:9336/json/list")).json(); } catch { await sleep(200); } }
  const page = t?.find((x) => x.type === "page");
  if (!page) throw new Error("Chrome の DevTools に接続できません");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0; const pend = new Map();
  ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true })).result?.result?.value;
  return { ws, send, ev };
}
let chrome = start();
try {
  let { ws, send, ev } = await connect();
  await send("Page.enable");
  await send("Page.navigate", { url: "http://127.0.0.1:8770/" }); await sleep(2500);
  console.log("before:", await ev("document.querySelector('.pack-import h2')?.innerText ?? document.body.innerText.slice(0,60)"));
  const doc = await send("DOM.getDocument");
  const node = await send("DOM.querySelector", { nodeId: doc.result.root.nodeId, selector: "input[type=file]" });
  await send("DOM.setFileInputFiles", { nodeId: node.result.nodeId, files: [pack] });
  await sleep(4000);
  console.log("import:", await ev("document.querySelector('.pack-import .banner')?.innerText.replace(/\\n/g,' ')"));
  await send("Page.reload"); await sleep(3000);
  console.log("after reload:", await ev("document.querySelector('.home-entries')?.innerText.replace(/\\n/g,' ')"));
  await ev("(() => { const e = [...document.querySelectorAll('.entry')][0]; e && e.click(); })()"); await sleep(400);
  await ev("(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.includes('始める')); b && b.click(); })()"); await sleep(600);
  console.log("quiz:", await ev("document.querySelector('.qv-head')?.innerText.replace(/\\n/g,' ')"));
  const imgs = await ev("[...document.querySelectorAll('img.fig')].map(i => i.src.slice(0,5) + ':' + (i.naturalWidth > 0)).join(',')");
  console.log("figures on screen:", imgs || "（この問題に図なし）");
  if (figId) {
    await ev("window.confirm = () => true"); // 出題中に移るときの「中断しますか？」を OK にする（ダイアログで止まらないように）
    await send("Page.navigate", { url: `http://127.0.0.1:8770/#/q/${figId}` }); await sleep(2500);
    console.log(`figure ${figId}:`, await ev("[...document.querySelectorAll('img.fig')].map(i => i.src.slice(0,5) + ' loaded=' + (i.complete && i.naturalWidth > 0)).join(',') || 'なし'"));
  }
  ws.close();
  chrome.kill(); await sleep(800);
  server.close(); await sleep(300);
  chrome = start();
  ({ ws, send, ev } = await connect());
  await send("Page.navigate", { url: "http://127.0.0.1:8770/" }); await sleep(3000);
  console.log("offline:", await ev("document.querySelector('.home-entries')?.innerText.replace(/\\n/g,' ') ?? document.body.innerText.slice(0,80)"));
  ws.close();
} finally {
  chrome.kill(); server.close(); await sleep(500);
  rmSync(profile, { recursive: true, force: true });
}

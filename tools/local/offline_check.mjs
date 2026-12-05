#!/usr/bin/env node
// オフライン起動の確認（ローカル専用・CIでは使わない・設計書 §11.3）。macOS の Chrome を DevTools Protocol で操作する
// 使い方：node tools/local/offline_check.mjs [dist のディレクトリ]
//   1. dist を一時サーバーで配信し、Chrome で2回開いて SW にキャッシュさせる
//   2. サーバーを止めてもう一度開き、本文が出るか・SW が制御しているかを表示する
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertPortFree } from "./cdp.mjs";

await assertPortFree(9334);

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".woff2": "font/woff2" };
const dist = path.resolve(process.argv[2] ?? "dist");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function serve(port) {
  const server = createServer((req, res) => {
    let p;
    try {
      p = decodeURIComponent(new URL(req.url, "http://x").pathname);
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (p.endsWith("/")) p += "index.html";
    const file = path.join(dist, p);
    if (!file.startsWith(dist) || !statSync(file, { throwIfNoEntry: false })?.isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
  });
  return new Promise((r) => server.listen(port, "127.0.0.1", () => r(server)));
}

async function visit(profile, url, wait) {
  const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`, "--remote-debugging-port=9334", "about:blank"], { stdio: "ignore" });
  try {
    let targets;
    for (let i = 0; i < 50 && !targets; i++) {
      try { targets = await (await fetch("http://127.0.0.1:9334/json/list")).json(); } catch { await sleep(200); }
    }
    const page = targets?.find((t) => t.type === "page");
    if (!page) throw new Error("Chrome の DevTools に接続できません（Chrome が無いか、ポート 9334 が使われています）");
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener("open", r));
    let id = 0;
    const pending = new Map();
    ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); pending.get(m.id)?.(m); });
    const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
    await send("Page.navigate", { url });
    await sleep(wait);
    const r = await send("Runtime.evaluate", { expression: "JSON.stringify({text: document.body ? document.body.innerText.slice(0, 80) : null, controlled: !!navigator.serviceWorker?.controller})", returnByValue: true });
    ws.close();
    return r.result?.result?.value;
  } finally {
    chrome.kill();
    await sleep(500);
  }
}

const profile = mkdtempSync(path.join(os.tmpdir(), "offline-check-"));
const port = 8768;
const url = `http://127.0.0.1:${port}/`;
try {
  const server = await serve(port);
  console.log("online 1:", await visit(profile, url, 5000));
  console.log("online 2:", await visit(profile, url, 3000));
  await new Promise((r) => server.close(r));
  console.log("offline :", await visit(profile, url, 3000));
} finally {
  rmSync(profile, { recursive: true, force: true });
}

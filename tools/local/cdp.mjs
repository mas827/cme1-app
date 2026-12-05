// 確認ツール用：ヘッドレスの Chrome を起動して DevTools Protocol でつなぐ（ローカル専用）
// ポートは Chrome に選ばせ、自分のプロファイルの DevToolsActivePort から読む（前の実行で残った Chrome に誤ってつながらないように）
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Chrome を起動してページにつなぐ。返す値：{send, ev, on, close} */
export async function launch({ profile = mkdtempSync(path.join(os.tmpdir(), "cdp-")), keepProfile = false } = {}) {
  const chrome = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-first-run", `--user-data-dir=${profile}`, "--remote-debugging-port=0", "about:blank"], { stdio: "ignore" });
  const portFile = path.join(profile, "DevToolsActivePort");
  let port;
  for (let i = 0; i < 100 && !port; i++) {
    if (existsSync(portFile)) port = Number(readFileSync(portFile, "utf8").split("\n")[0]) || undefined;
    if (!port) await sleep(100);
  }
  if (!port) {
    chrome.kill();
    throw new Error("Chrome の DevTools のポートが分かりません（Chrome が起動しない）");
  }
  let targets;
  for (let i = 0; i < 50 && !targets; i++) {
    try { targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); } catch { await sleep(100); }
  }
  const page = targets?.find((t) => t.type === "page");
  if (!page) throw new Error("Chrome のページにつなげません");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pend = new Map();
  const listeners = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); }
    else listeners.forEach((f) => f(m));
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.result?.value;
  const close = async () => {
    ws.close();
    chrome.kill();
    await sleep(500);
    if (!keepProfile) rmSync(profile, { recursive: true, force: true });
  };
  return { send, ev, on: (f) => listeners.push(f), close, profile };
}

/** 固定のポートを使う確認ツール用：前の実行で残った Chrome がそのポートを使っていたら止める（古い Chrome に誤ってつながらないように） */
export async function assertPortFree(port) {
  try {
    await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(500) });
  } catch {
    return; // つながらない＝空いている
  }
  throw new Error(`ポート ${port} を別の Chrome が使っています。前の実行の Chrome が残っているので、終了してから実行し直してください（例：pkill -f "headless=new"）`);
}

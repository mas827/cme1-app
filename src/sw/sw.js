// サービスワーカー（要件 F13・設計書 §9）。build.mjs が esbuild で束ね、VERSION・APP_ID・PRECACHE を埋めて dist/sw.js に書く
import { isAppShell, isCore, isStaleCache, precachePath, safeToCache } from "../core/logic/swrules.js";

/* global VERSION, APP_ID, PRECACHE */
const CACHE = `${APP_ID}-${VERSION}`;
const PRECACHE_SET = new Set(PRECACHE);
const CONCURRENCY = 6;
const scope = () => self.registration.scope;
const abs = (p) => new URL(p, scope()).href;

/** 1件取って、安全ならキャッシュに入れる。入れたら true */
async function fetchAndCache(cache, path) {
  const res = await fetch(abs(path), { cache: "reload", redirect: "manual" });
  const meta = { ok: res.ok, type: res.type, redirected: res.redirected, contentType: res.headers.get("content-type") };
  const body = path.endsWith(".html") ? await res.clone().text() : undefined;
  if (!safeToCache(meta, path, body, VERSION)) return false;
  await cache.put(abs(path), res);
  return true;
}

/** 一覧を最大 CONCURRENCY 本ずつ並行に処理する。どれかが投げたら全体も投げる */
async function eachLimited(items, fn) {
  let next = 0;
  const worker = async () => {
    while (next < items.length) await fn(items[next++]);
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
}

self.addEventListener("install", (event) => {
  // cache.addAll は使わない（設計書 §9.2）。本体が1つでも取れなければ install を失敗させ、古い版で動き続ける
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await eachLimited(PRECACHE, async (path) => {
        let ok = false;
        try {
          ok = await fetchAndCache(cache, path);
        } catch {
          ok = false;
        }
        if (!ok && isCore(path)) throw new Error(`precache failed: ${path}`);
      });
    })()
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) if (isStaleCache(name, APP_ID, CACHE)) await caches.delete(name);
      await self.clients.claim();
    })()
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = req.url;
  if (req.mode === "navigate" && isAppShell(url, scope())) {
    event.respondWith(caches.match(abs("index.html"), { cacheName: CACHE }).then((r) => r ?? fetch(req)));
    return;
  }
  const path = precachePath(url, scope());
  if (path !== null && PRECACHE_SET.has(path)) event.respondWith(caches.match(abs(path), { cacheName: CACHE }).then((r) => r ?? fetch(req)));
  // それ以外はネットワークに流し、キャッシュしない
});

self.addEventListener("message", (event) => {
  const type = event.data?.type;
  if (type === "SKIP_WAITING") self.skipWaiting();
  // 図の取りこぼし（install で取れなかった画像）を、オンラインのときに取り直す（設計書 §9.2）
  if (type === "REFILL") {
    event.waitUntil(
      (async () => {
        const cache = await caches.open(CACHE);
        await eachLimited(PRECACHE, async (path) => {
          if (await cache.match(abs(path))) return;
          try {
            await fetchAndCache(cache, path);
          } catch {
            /* オフラインなら次の起動で */
          }
        });
      })()
    );
  }
});

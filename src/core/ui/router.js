// ハッシュルーティング（設計書 §7.1）。#/study、#/list?cat=…、#/q/2019A-04 など。Android とブラウザの戻るが効く
import { useEffect, useState } from "react";

let inAppNavs = 0; // このページを開いてからのハッシュの変化の回数（0 なら「戻る」でアプリの外に出てしまう）
if (typeof window !== "undefined") window.addEventListener("hashchange", () => inAppNavs++);
export const canGoBack = () => inAppNavs > 0;

const safeDecode = (s) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s; // 壊れた % の並びでも画面を落とさない
  }
};

/** "#/q/2019A-04?x=1" → {path: "/q/2019A-04", parts: ["q", "2019A-04"], params: {x: "1"}} */
export function parseHash(hash) {
  const raw = String(hash ?? "").replace(/^#/, "") || "/study";
  const [p, q = ""] = raw.split("?");
  const path = p.startsWith("/") ? p : `/${p}`;
  let params;
  try {
    params = Object.fromEntries(new URLSearchParams(q));
  } catch {
    params = {};
  }
  return { path, parts: path.split("/").filter(Boolean).map(safeDecode), params };
}

/** 画面を移る。replace なら履歴を増やさない（絞り込みの変更などに使う） */
export function navigate(path, params, { replace = false } = {}) {
  const clean = Object.fromEntries(Object.entries(params ?? {}).filter(([, v]) => v !== "" && v != null));
  const q = Object.keys(clean).length ? `?${new URLSearchParams(clean)}` : "";
  const hash = `#${path}${q}`;
  if (!replace) {
    window.location.hash = hash;
    return;
  }
  window.history.replaceState(null, "", hash);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
}

export function useRoute() {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

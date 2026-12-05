// 問題データの読み込み：同梱データ（bundled）か、端末に取り込んだデータパック（pack・設計書 §5.4）
// 返す値：{status: "loading" | "ready" | "no-data" | "error", questions, byId, stems, categories, resolveSrc, packMeta, reload}
import { useCallback, useEffect, useRef, useState } from "react";
import { loadPack } from "./packStore.js";

function ready(questions, tf, stems, categories, glossary, sets, extra = {}) {
  const all = [...questions, ...tf];
  if (!all.length) return { status: "no-data" };
  return { status: "ready", questions: all, byId: new Map(all.map((q) => [q.id, q])), stems, categories, glossary: glossary ?? [], sets: sets ?? [], resolveSrc: (s) => s, ...extra };
}

function loadBundled() {
  // stems.json と derived/tf.json（正誤カード）は無くてもよい（設計書 §4.1・§4.4）
  // 省略できるファイルは、通信できないとき（fetch の TypeError。Safari では "Load failed"）だけ「無い」として進む
  const get = (f, optional) =>
    fetch(`data/${f}`)
      .then((r) => (r.ok ? r.json() : optional && r.status === 404 ? [] : Promise.reject(new Error(`${f}: HTTP ${r.status}`))))
      .catch((e) => (optional && e instanceof TypeError ? [] : Promise.reject(e)));
  return Promise.all([get("questions.json"), get("derived/tf.json", true), get("stems.json", true), get("categories.json"), get("glossary.json", true), get("sets.json", true)]).then(([questions, tf, stems, categories, glossary, sets]) => {
    if (!Array.isArray(questions) || !Array.isArray(tf)) throw new Error("questions.json が配列ではありません");
    return ready(questions, tf, stems, categories, Array.isArray(glossary) ? glossary : [], Array.isArray(sets) ? sets : []);
  });
}

async function loadFromPack(appId) {
  const pack = await loadPack(appId);
  if (!pack) return { status: "no-data" };
  // 図は Blob から URL を作る（パックの中のパスを URL として直接使わない・設計書 §8.2）
  const urls = new Map([...pack.images].map(([src, blob]) => [src, URL.createObjectURL(blob)]));
  const d = pack.data;
  const revoke = () => urls.forEach((u) => URL.revokeObjectURL(u));
  const s = ready(d.questions, d.tf, d.stems, d.categories, d.glossary, d.sets, { resolveSrc: (src) => urls.get(src) ?? "", packMeta: pack.meta, revoke });
  if (s.status !== "ready") revoke(); // 空のパックなら作った URL はすぐ解放する
  return s;
}

export function useDataset(config) {
  const [state, setState] = useState({ status: "loading" });
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const shown = useRef(null); // いま画面に出しているデータ（図の URL を持つ）
  useEffect(() => {
    let alive = true;
    const load =
      config.dataSource === "pack" ? loadFromPack(config.appId) : config.dataSource === "bundled" ? loadBundled() : Promise.resolve({ status: "no-data" });
    load
      .then((s) => {
        if (!alive) return s.revoke?.();
        // 新しいデータに切り替えてから、前のデータの図の URL を解放する（読み込み中に画面の図が壊れないように）
        const prev = shown.current;
        shown.current = s;
        setState(s);
        prev?.revoke?.();
      })
      .catch((err) => alive && setState({ status: "error", message: String(err.message || err) }));
    return () => {
      alive = false;
    };
  }, [config.dataSource, config.appId, nonce]);
  useEffect(() => () => shown.current?.revoke?.(), []); // 画面を閉じるときに解放
  return { ...state, reload };
}

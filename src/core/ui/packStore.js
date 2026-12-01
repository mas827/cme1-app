// データパックの保存と読み込み（IndexedDB・設計書 §5.4）。DB名 {appId}-pack、ストア meta・data・images
// 取込みは1つのトランザクションで丸ごと置き換える（失敗したら前のパックのまま）
import { IMAGE_TYPES } from "../logic/pack.js";
const VERSION = 1;
const STORES = ["meta", "data", "images"];

function openDb(appId) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(`${appId}-pack`, VERSION);
    req.onupgradeneeded = () => {
      for (const s of STORES) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const done = (tx) =>
  new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("IndexedDB の書き込みに失敗しました"));
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB の書き込みが中止されました"));
  });

const all = (store) =>
  new Promise((resolve, reject) => {
    const keys = store.getAllKeys();
    const vals = store.getAll();
    vals.onsuccess = () => resolve(keys.result.map((k, i) => [k, vals.result[i]]));
    vals.onerror = () => reject(vals.error);
  });

/** parsePack の結果を保存する（丸ごと置き換え）。保存後に、ブラウザによる自動削除を避けるよう求める */
export async function savePack(appId, parsed) {
  const db = await openDb(appId);
  try {
    const tx = db.transaction(STORES, "readwrite");
    const finished = done(tx);
    try {
      for (const s of STORES) tx.objectStore(s).clear();
      tx.objectStore("meta").put({ ...parsed.meta, importedAt: new Date().toISOString(), count: parsed.data.questions.length + parsed.data.tf.length }, "pack");
      tx.objectStore("data").put(parsed.data, "data");
      for (const [src, img] of Object.entries(parsed.images)) tx.objectStore("images").put(new Blob([img.bytes], { type: img.type }), src);
    } catch (err) {
      tx.abort(); // 途中で例外が出たら、積んだ書き込みも取り消す（中途半端な状態を残さない）
      await finished.catch(() => {});
      throw err;
    }
    await finished;
  } finally {
    db.close();
  }
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* 求めるだけ。断られても動く */
  }
}

/** 保存したパックを読む。無ければ null。図は src → Blob の Map */
export async function loadPack(appId) {
  const db = await openDb(appId);
  try {
    const tx = db.transaction(STORES, "readonly");
    const [meta, data, images] = await Promise.all([
      new Promise((r, j) => { const q = tx.objectStore("meta").get("pack"); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); }),
      new Promise((r, j) => { const q = tx.objectStore("data").get("data"); q.onsuccess = () => r(q.result); q.onerror = () => j(q.error); }),
      all(tx.objectStore("images")),
    ]);
    if (!meta || !data) return null;
    // 画像の種類（png・jpeg・webp）以外の Blob は使わない（取込みで弾いているが、念のため表示の前にも確かめる）
    return { meta, data, images: new Map(images.filter(([, b]) => b instanceof Blob && IMAGE_TYPES.includes(b.type))) };
  } finally {
    db.close();
  }
}

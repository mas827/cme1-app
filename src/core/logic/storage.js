// 学習履歴のキー名・読み書き・版の移行（設計書 §5.1・§5.2）
// localStorage を直接触らず、受け取った Storage 互換オブジェクト（getItem/setItem/removeItem）に書く

/** 用途ごとの現在の版。値の形を変えたら版を上げ、MIGRATIONS に関数を足す */
export const STORE_VERSIONS = {
  srs: 1,
  glossary: 1,
  daily: 1,
  mock: 1,
  "mock-progress": 1,
  settings: 1,
  preimport: 1,
};

/** バックアップに入れる用途（中断中の模試と退避は入れない。設計書 §5.3） */
export const BACKUP_STORES = ["srs", "glossary", "mock", "daily", "settings"];

/** MIGRATIONS[store][n] = 版 n の値 → 版 n+1 の値 */
export const MIGRATIONS = {};

export function keyOf(appId, store, version = STORE_VERSIONS[store]) {
  if (!(store in STORE_VERSIONS)) throw new Error(`未知の用途です: ${store}`);
  return `${appId}-${store}-v${version}`;
}

export function keys(appId) {
  return Object.fromEntries(Object.keys(STORE_VERSIONS).map((s) => [s, keyOf(appId, s)]));
}

/** キー名 → {store, version}。この appId のキーでなければ null */
export function parseKey(key, appId) {
  const prefix = `${appId}-`;
  if (typeof key !== "string" || !key.startsWith(prefix)) return null;
  const m = /^(.+)-v(\d+)$/.exec(key.slice(prefix.length));
  if (!m || !(m[1] in STORE_VERSIONS)) return null;
  return { store: m[1], version: Number(m[2]) };
}

export function load(storage, key, fallback = null) {
  try {
    const raw = storage.getItem(key);
    return raw == null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

/** 保存。容量超過などで失敗したら {ok: false, error} を返す（画面で知らせ、バックアップを促す） */
export function save(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
    return { ok: true };
  } catch (error) {
    return { ok: false, error };
  }
}

/** 値を版 from から現在の版まで移行する。移行関数が欠けていたら例外 */
export function migrateValue(store, from, value) {
  const to = STORE_VERSIONS[store];
  if (from > to) throw new Error(`${store} の版 ${from} はこのアプリより新しい版です`);
  let v = value;
  for (let n = from; n < to; n++) {
    const fn = MIGRATIONS[store]?.[n];
    if (!fn) throw new Error(`${store} の版 ${n} → ${n + 1} の移行関数がありません`);
    v = fn(v);
  }
  return v;
}

/**
 * 起動時の移行：新しいキーが無く古いキーがあれば、移行して新しいキーに書く
 * 古いキーは次の版まで残す（移行の失敗に備える）
 */
export function migrate(storage, appId) {
  const done = [];
  const errors = [];
  for (const [store, version] of Object.entries(STORE_VERSIONS)) {
    if (storage.getItem(keyOf(appId, store)) != null) continue;
    for (let old = version - 1; old >= 1; old--) {
      const value = load(storage, keyOf(appId, store, old));
      if (value == null) continue;
      try {
        const r = save(storage, keyOf(appId, store), migrateValue(store, old, value));
        if (r.ok) done.push(store);
        else errors.push({ store, message: "保存に失敗しました" });
      } catch (e) {
        errors.push({ store, message: e.message }); // 1つの失敗で他の用途の移行を止めない
      }
      break;
    }
  }
  return { done, errors };
}

/**
 * 問題 ID の付け替え（設計書 §4.1・data/id_aliases.json）。aliases = {旧: 新}
 * srs・模試の結果・中断中の模試にかける。新しい ID の Card が既にあれば、旧い方は捨てる
 */
export function applyIdAliases(stores, aliases) {
  // "__proto__" や "constructor" のような ID でも prototype を引かないよう、自分のプロパティだけ見る
  const rename = (id) => (Object.hasOwn(aliases, id) ? aliases[id] : id);
  const out = { ...stores };
  if (stores.srs) {
    const srs = Object.create(null);
    for (const [id, card] of Object.entries(stores.srs)) {
      const to = rename(id);
      if (to !== id && Object.hasOwn(stores.srs, to)) continue;
      srs[to] = card;
    }
    out.srs = { ...srs };
  }
  if (stores.mock) out.mock = { ...stores.mock, runs: stores.mock.runs.map((r) => ({ ...r, ids: r.ids.map(rename) })) };
  if (stores["mock-progress"]) out["mock-progress"] = { ...stores["mock-progress"], ids: stores["mock-progress"].ids.map(rename) };
  return out;
}

/** テストと Node 用の Storage 互換オブジェクト */
export function memoryStorage(initial = {}, { quota = Infinity } = {}) {
  const map = new Map(Object.entries(initial));
  const size = () => [...map].reduce((s, [k, v]) => s + k.length + v.length, 0);
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => {
      const prev = map.get(k);
      map.set(k, String(v));
      if (size() > quota) {
        if (prev == null) map.delete(k);
        else map.set(k, prev);
        const e = new Error("QuotaExceededError");
        e.name = "QuotaExceededError";
        throw e;
      }
    },
    removeItem: (k) => map.delete(k),
    keys: () => [...map.keys()],
  };
}

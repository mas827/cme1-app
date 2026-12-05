// バックアップのエクスポート・検証・取込み・元に戻す（要件 F10・S3・設計書 §5.3）
import { isDateString } from "./dates.js";
import { schedulerNames } from "./scheduler.js";
import { MAX_EASE, MIN_EASE } from "./scheduler-sm2.js";
import { BACKUP_STORES, keyOf, load, migrateValue, parseKey, save } from "./storage.js";

export const BACKUP_FORMAT = 1;
const LIMITS = { cards: 20000, log: 50, daily: 1000, runs: 50, runIds: 500 };

export function exportAll(storage, appId, { now = new Date(), build = null } = {}) {
  const stores = {};
  for (const s of BACKUP_STORES) {
    const v = load(storage, keyOf(appId, s));
    if (v != null) stores[keyOf(appId, s)] = v;
  }
  return { app: appId, format: BACKUP_FORMAT, exportedAt: now.toISOString(), build, stores };
}

export function backupFileName(appId, today) {
  return `${appId}-backup-${today}.json`;
}

// --- 検証 ---
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isInt = (v, min = 0, max = Number.MAX_SAFE_INTEGER) => Number.isInteger(v) && v >= min && v <= max;
const isYmdNum = (v) => isInt(v, 19000101, 29991231) && isDateString(`${String(v).slice(0, 4)}-${String(v).slice(4, 6)}-${String(v).slice(6, 8)}`);
const ID_RE = /^[0-9A-Za-z_-]{1,40}$/;
// オブジェクトのキーとして引くと prototype に当たる名前は、カードの ID に使わせない
const RESERVED_IDS = new Set(["__proto__", "constructor", "prototype", "hasOwnProperty", "toString", "valueOf"]);

function checkCard(c) {
  if (!isObj(c) || !isObj(c.s) || !schedulerNames().includes(c.sch)) return "Card の形が違います";
  const s = c.s;
  if (!isInt(s.interval, 0, 36500) || typeof s.ease !== "number" || !(s.ease >= MIN_EASE && s.ease <= MAX_EASE)) return "Card.s の値が範囲外です";
  if (!(s.due === null || isDateString(s.due)) || !isInt(s.reps) || !isInt(s.lapses)) return "Card.s の値が範囲外です";
  if (!isYmdNum(c.first)) return "Card.first の日付が違います";
  if (!Array.isArray(c.log) || c.log.length > LIMITS.log) return "Card.log の形が違います";
  for (const e of c.log) {
    if (!Array.isArray(e) || e.length !== 4) return "Card.log の要素の形が違います";
    const [d, ok, cf, r] = e;
    if (!isYmdNum(d) || ![0, 1].includes(ok) || ![-1, 0, 1, 2].includes(cf) || ![0, 1].includes(r)) return "Card.log の値が範囲外です";
  }
  return null;
}

function checkCards(v) {
  if (!isObj(v)) return "形が違います";
  const entries = Object.entries(v);
  if (entries.length > LIMITS.cards) return "件数が多すぎます";
  for (const [id, c] of entries) {
    if (!ID_RE.test(id) || RESERVED_IDS.has(id)) return `ID の形が違います: ${id.slice(0, 40)}`;
    const e = checkCard(c);
    if (e) return `${id}: ${e}`;
  }
  return null;
}

function checkDaily(v) {
  if (!isObj(v)) return "形が違います";
  const entries = Object.entries(v);
  if (entries.length > LIMITS.daily) return "件数が多すぎます";
  for (const [k, n] of entries) if (!isYmdNum(Number(k)) || !/^\d{8}$/.test(k) || !isInt(n, 0, 100000)) return `日ごとの値が違います: ${k.slice(0, 20)}`;
  return null;
}

function checkMock(v) {
  if (!isObj(v) || !Array.isArray(v.runs) || v.runs.length > LIMITS.runs) return "形が違います";
  for (const r of v.runs) {
    if (!isObj(r) || typeof r.runId !== "string" || !Array.isArray(r.ids) || r.ids.length > LIMITS.runIds) return "模試の結果の形が違います";
    if (!r.ids.every((id) => typeof id === "string" && ID_RE.test(id) && !RESERVED_IDS.has(id))) return "模試の結果の ID が違います";
    if (!isInt(r.total, 0, LIMITS.runIds) || !isInt(r.correct, 0, r.total) || typeof r.corrects !== "string" || !/^[01]*$/.test(r.corrects)) return "模試の結果の値が違います";
    if (!isObj(r.byCat) || !Object.values(r.byCat).every((x) => Array.isArray(x) && x.length === 2 && isInt(x[0]) && isInt(x[1], 0, x[0]))) return "模試の分野別の値が違います";
  }
  return null;
}

/** 設定は知っている項目だけ型を確かめて残し、知らない項目は捨てる */
export function sanitizeSettings(v) {
  if (!isObj(v)) return { error: "形が違います" };
  const out = {};
  if ("examDate" in v) {
    if (!(v.examDate === null || isDateString(v.examDate))) return { error: "試験日の形式が違います" };
    out.examDate = v.examDate;
  }
  if ("length" in v) {
    const l = v.length;
    if (!isObj(l) || !["count", "minutes"].includes(l.unit) || !isInt(l.value, 1, 300)) return { error: "セッションの長さが違います" };
    out.length = { unit: l.unit, value: l.value };
  }
  if ("order" in v) {
    if (!["mixed", "block"].includes(v.order)) return { error: "並び順が違います" };
    out.order = v.order;
  }
  if ("newPerDay" in v) {
    if (!isInt(v.newPerDay, 0, 500)) return { error: "新規の上限が違います" };
    out.newPerDay = v.newPerDay;
  }
  if ("hideChoices" in v) {
    if (typeof v.hideChoices !== "boolean") return { error: "選択肢を隠す設定が違います" };
    out.hideChoices = v.hideChoices;
  }
  if ("theme" in v) {
    if (!["system", "light", "dark"].includes(v.theme)) return { error: "テーマが違います" };
    out.theme = v.theme;
  }
  return { value: out };
}

const CHECKERS = { srs: checkCards, glossary: checkCards, daily: checkDaily, mock: checkMock };

/**
 * バックアップの検証。1つでも不正なら取り込まない
 * @returns {ok: true, stores: {store: 移行済みの値}} | {ok: false, errors: [...]}
 */
export function validateBackup(obj, appId) {
  if (!isObj(obj)) return { ok: false, errors: ["バックアップの形式ではありません"] };
  if (obj.app !== appId) return { ok: false, errors: ["別のアプリのバックアップです"] };
  if (!isInt(obj.format, 1, BACKUP_FORMAT)) return { ok: false, errors: ["対応していない形式の版です"] };
  if (!isObj(obj.stores)) return { ok: false, errors: ["stores がありません"] };
  const stores = {};
  const errors = [];
  for (const [key, value] of Object.entries(obj.stores)) {
    const p = parseKey(key, appId);
    if (!p || !BACKUP_STORES.includes(p.store)) continue; // 未知のキーは無視
    let v;
    try {
      v = migrateValue(p.store, p.version, value);
    } catch (e) {
      errors.push(`${p.store}: ${e.message}`);
      continue;
    }
    if (p.store === "settings") {
      const r = sanitizeSettings(v);
      if (r.error) errors.push(`settings: ${r.error}`);
      else stores.settings = r.value;
      continue;
    }
    const err = CHECKERS[p.store](v);
    if (err) errors.push(`${p.store}: ${err}`);
    else stores[p.store] = v;
  }
  if (errors.length) return { ok: false, errors };
  if (Object.keys(stores).length === 0) return { ok: false, errors: ["取り込める学習履歴がありません"] };
  return { ok: true, stores };
}

/**
 * 取込み：今のデータを退避してから、学習履歴を丸ごと置き換える（バックアップに無い用途は消す）
 * 退避が容量不足で失敗したら中止する。書き込みの途中で失敗したら、退避から戻す
 */
export function importAll(storage, appId, stores) {
  const current = {};
  for (const s of BACKUP_STORES) current[s] = load(storage, keyOf(appId, s));
  const saved = save(storage, keyOf(appId, "preimport"), { savedAt: new Date().toISOString(), stores: current });
  if (!saved.ok) return { ok: false, error: "退避に失敗したため取り込みを中止しました（空き容量が足りません）" };
  const next = Object.fromEntries(BACKUP_STORES.map((s) => [s, Object.hasOwn(stores, s) ? stores[s] : null]));
  if (!restore(storage, appId, next)) {
    const back = restore(storage, appId, current);
    return { ok: false, error: back ? "書き込みに失敗したため、取り込み前の状態に戻しました" : "書き込みに失敗しました。設定の「取込みを元に戻す」で戻してください" };
  }
  return { ok: true };
}

/** 用途ごとの値を書く（null は消す）。先に全部消して空きを作ってから書く。すべて書けたら true */
function restore(storage, appId, stores) {
  for (const s of BACKUP_STORES) storage.removeItem(keyOf(appId, s));
  let ok = true;
  for (const s of BACKUP_STORES) {
    if (stores[s] == null) continue;
    if (!save(storage, keyOf(appId, s), stores[s]).ok) ok = false;
  }
  return ok;
}

export function canUndoImport(storage, appId) {
  return load(storage, keyOf(appId, "preimport")) != null;
}

/** 取込みを元に戻す（退避から戻し、退避を消す） */
export function undoImport(storage, appId) {
  const pre = load(storage, keyOf(appId, "preimport"));
  if (!pre || !isObj(pre.stores)) return { ok: false, error: "元に戻せるデータがありません" };
  if (!restore(storage, appId, pre.stores)) {
    // 退避は消さずに残す（空きを作ってからもう一度試せる）
    return { ok: false, error: "元に戻す途中で書き込みに失敗しました。退避は残してあります" };
  }
  storage.removeItem(keyOf(appId, "preimport"));
  return { ok: true };
}

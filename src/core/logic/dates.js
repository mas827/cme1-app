// 端末ローカルの日付。1日の切り替わりは午前4時（要件 E4・設計書 §3.2）
// 日付は "YYYY-MM-DD" の文字列、履歴の中では数値 YYYYMMDD で持つ
export const DAY_START_HOUR = 4;

const pad = (n) => String(n).padStart(2, "0");
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isDateString(s) {
  if (typeof s !== "string") return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** 今日の日付（ローカル時刻で午前4時より前なら前日） */
export function today(now = new Date()) {
  const d = new Date(now.getTime());
  d.setHours(d.getHours() - DAY_START_HOUR);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toUtc(dateStr) {
  const m = DATE_RE.exec(dateStr);
  if (!m) throw new Error(`日付の形式が違います: ${dateStr}`);
  return Date.UTC(+m[1], +m[2] - 1, +m[3]);
}

function fromUtc(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** 日付に n 日足す（暦の上の計算。夏時間の影響を受けない） */
export function addDays(dateStr, n) {
  return fromUtc(toUtc(dateStr) + n * 86400000);
}

/** a から b までの日数（b が後なら正） */
export function daysBetween(a, b) {
  return Math.round((toUtc(b) - toUtc(a)) / 86400000);
}

export function toNum(dateStr) {
  return Number(dateStr.replaceAll("-", ""));
}

export function fromNum(n) {
  const s = String(n);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
}

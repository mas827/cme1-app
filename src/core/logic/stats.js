// 統計の集計（設計書 §7.4）。習得の定義はここの isMastered 1つだけ
import { addDays, daysBetween, fromNum, toNum } from "./dates.js";

export const MASTERED_INTERVAL = 21;
export const STATS_DAYS = 30; // 統計の集計期間（直近30日・設計書 §7.4）
export const DAILY_KEEP_DAYS = 400;

export function isMastered(card) {
  return !!card && card.s.interval >= MASTERED_INTERVAL;
}

const within = (entryDate, today, days) => {
  const d = daysBetween(fromNum(entryDate), today);
  return d >= 0 && d < days;
};

/** 分野別正答率：直近 days 日の、再出題を除く解答。{category: [解答数, 正解数]} */
export function categoryAccuracy(questions, cards, today, days = 30, keyOf = (q) => q.category) {
  const out = {};
  for (const q of questions) {
    const c = cards[q.id];
    if (!c) continue;
    for (const [d, ok, , r] of c.log) {
      if (r !== 0 || !within(d, today, days)) continue;
      const k = keyOf(q);
      out[k] ??= [0, 0];
      out[k][0]++;
      out[k][1] += ok;
    }
  }
  return out;
}

/** 自信度×正誤のマトリクス（L11）。cells[自信度][正誤] = 問題IDの配列。スキップは別に数える */
export function confidenceMatrix(cards, today, days = 30) {
  const cells = { 0: [[], []], 1: [[], []], 2: [[], []] };
  let skipped = 0;
  for (const [id, c] of Object.entries(cards)) {
    for (const [d, ok, cf, r] of c.log) {
      if (r !== 0 || !within(d, today, days)) continue;
      if (cf === -1) skipped++;
      else cells[cf][ok].push(id);
    }
  }
  return { cells, skipped };
}

/** 問題の状態：new 未着手／weak 苦手／due 期限切れ／mastered 習得／learning 学習中 */
export function cardStatus(card, today) {
  if (!card) return "new";
  const recent = card.log.filter((e) => e[3] === 0).slice(-3);
  const wrong = recent.some((e) => e[1] === 0);
  const guesses = recent.filter((e) => e[1] === 1 && e[2] === 0).length;
  if (wrong || guesses >= 2) return "weak";
  if (card.s.due && card.s.due <= today) return "due";
  if (isMastered(card)) return "mastered";
  return "learning";
}

/** 復習予定数：today から days 日後まで（期限切れは today に数える）。[今日, 明日, …] */
export function dueForecast(cards, today, days = 7) {
  const out = Array(days + 1).fill(0);
  for (const c of Object.values(cards)) {
    if (!c.s.due) continue;
    const d = Math.max(0, daysBetween(today, c.s.due));
    if (d <= days) out[d]++;
  }
  return out;
}

/** 日ごとの解答数に1を足す（直近400日だけ残す）。新しいオブジェクトを返す */
export function bumpDaily(daily, today, n = 1) {
  const key = String(toNum(today));
  const out = { ...daily, [key]: (daily[key] ?? 0) + n };
  const oldest = toNum(addDays(today, -(DAILY_KEEP_DAYS - 1)));
  for (const k of Object.keys(out)) if (Number(k) < oldest) delete out[k];
  return out;
}

/** 連続日数。今日まだ学習していなければ昨日から数える */
export function streak(daily, today) {
  let day = daily[String(toNum(today))] ? today : addDays(today, -1);
  let n = 0;
  while (daily[String(toNum(day))] > 0) {
    n++;
    day = addDays(day, -1);
  }
  return n;
}

/**
 * 合格基準の判定（設計書 §7.4）。byGroup = {group: [出題数, 正解数]}
 * rule = {total: 0.5, strong: {rate: 0.7, min: 3}, zeroMax: 2}
 */
export function judgePass(byGroup, rule) {
  const groups = Object.values(byGroup).filter(([n]) => n > 0);
  const n = groups.reduce((s, [a]) => s + a, 0);
  const c = groups.reduce((s, [, b]) => s + b, 0);
  const total = n ? c / n : 0;
  const strong = groups.filter(([a, b]) => b / a >= rule.strong.rate).length;
  const zero = groups.filter(([, b]) => b === 0).length;
  const fails = [];
  if (total < rule.total) fails.push("total");
  if (strong < rule.strong.min) fails.push("strong");
  if (zero > rule.zeroMax) fails.push("zero");
  return { total, strong, zero, ok: n > 0 && fails.length === 0, fails };
}

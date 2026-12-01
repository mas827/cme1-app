// セッションの組み立てと再出題キュー（設計書 §6.2）
import { daysBetween, toNum } from "./dates.js";
import { shuffle } from "./shuffle.js";
import { cardStatus } from "./stats.js";

/** 絞り込み。filter = {categories?, sets?, skills?, ids?, review?} */
export function filterQuestions(questions, cards, filter = {}, today) {
  const has = (arr, v) => !arr || arr.length === 0 || arr.includes(v);
  const idSet = filter.ids ? new Set(filter.ids) : null;
  return questions.filter((q) => {
    if (!has(filter.categories, q.category) || !has(filter.sets, q.set) || !has(filter.skills, q.skill)) return false;
    if (idSet && !idSet.has(q.id)) return false;
    if (filter.review) return needsReview(cards[q.id], today);
    return true;
  });
}

/** 「要復習」＝苦手か期限切れ（定義は stats.js の cardStatus に1つだけ置く。設計書 §7.4） */
export function needsReview(card, today) {
  const st = cardStatus(card, today);
  return st === "weak" || st === "due";
}

/** 期限切れ（due ≤ today）か */
export function isDue(card, today) {
  return !!card?.s.due && card.s.due <= today;
}

/** 今日の新規数（first が今日の Card の数） */
export function newCountToday(cards, today) {
  const t = toNum(today);
  return Object.values(cards).filter((c) => c.first === t).length;
}

/**
 * セッションに出す問題を決める
 * @returns {ids, shortBy, aheadIds}  shortBy>0 なら足りない。aheadIds は先取りの候補（期限の近い順）
 */
export function buildSession({ questions, cards, today, count, newPerDay = 20, filter = {}, order = "mixed", rng = Math.random }) {
  const pool = filterQuestions(questions, cards, filter, today);
  const overdueRatio = (c) => (daysBetween(c.s.due, today) + 1) / Math.max(c.s.interval, 1);

  const due = pool
    .filter((q) => isDue(cards[q.id], today))
    .sort((a, b) => overdueRatio(cards[b.id]) - overdueRatio(cards[a.id]) || (a.id < b.id ? -1 : 1));
  const picked = due.slice(0, count);
  // 「要復習」の絞り込みでは、期限前でも苦手な問題を出す（期限切れの次）
  if (filter.review && picked.length < count) {
    const notDue = pool.filter((q) => cards[q.id] && !isDue(cards[q.id], today));
    picked.push(...notDue.slice(0, count - picked.length));
  }

  const newRoom = Math.max(0, newPerDay - newCountToday(cards, today));
  if (picked.length < count && newRoom > 0) {
    const fresh = shuffle(pool.filter((q) => !cards[q.id]), rng);
    picked.push(...fresh.slice(0, Math.min(count - picked.length, newRoom)));
  }

  const shortBy = count - picked.length;
  const aheadIds = shortBy > 0
    ? pool
        .filter((q) => cards[q.id]?.s.due && cards[q.id].s.due > today)
        .sort((a, b) => (cards[a.id].s.due < cards[b.id].s.due ? -1 : cards[a.id].s.due > cards[b.id].s.due ? 1 : 0))
        .slice(0, shortBy)
        .map((q) => q.id)
    : [];

  const ordered = order === "mixed" ? interleave(picked, (q) => q.category) : picked;
  return { ids: ordered.map((q) => q.id), shortBy, aheadIds };
}

/** 直前と同じキーが続かないよう貪欲に並べる（優先順はできるだけ保つ） */
export function interleave(items, keyOf) {
  const rest = items.slice();
  const out = [];
  let prev;
  while (rest.length) {
    let i = rest.findIndex((x) => keyOf(x) !== prev);
    if (i < 0) i = 0;
    const [x] = rest.splice(i, 1);
    out.push(x);
    prev = keyOf(x);
  }
  return out;
}

// --- 連続的再学習のキュー（L5） ---
export const RETRY_GAP = 3;

export function createQueue(ids) {
  return { pending: ids.slice(), answered: [], cut: 0 };
}

export function queueCurrent(q) {
  return q.pending[0] ?? null;
}

/**
 * 今の問題に答える。誤答なら3問あと（残りが少なければ末尾）に入れ直す
 * @returns {queue, first}  first：セッション内の最初の解答か（スケジュールを更新するのはこのときだけ）
 */
export function queueAnswer(q, correct) {
  const [id, ...rest] = q.pending;
  if (id == null) throw new Error("キューが空です");
  const first = !q.answered.includes(id);
  const answered = first ? [...q.answered, id] : q.answered;
  if (!correct) rest.splice(Math.min(RETRY_GAP, rest.length), 0, id);
  return { queue: { ...q, pending: rest, answered }, first };
}

/** 時間切れなどで打ち切る。残っていた件数を cut に記録する */
export function queueCut(q) {
  return { ...q, pending: [], cut: q.pending.length };
}

export const queueDone = (q) => q.pending.length === 0;

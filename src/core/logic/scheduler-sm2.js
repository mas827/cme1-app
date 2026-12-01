// 簡易SM-2（設計書 §6.1）
import { addDays, daysBetween } from "./dates.js";

export const MAX_INTERVAL = 180; // 全体の上限（interval そのものにかける）
export const EXAM_FACTOR = 0.15; // 試験日の上限＝残り日数×0.15（due にだけかける）
export const MIN_EASE = 1.3;
export const MAX_EASE = 5; // 間隔は180日で頭打ちなので、これ以上は意味がない。バックアップの検証範囲を有限にするため

const round2 = (x) => Math.round(x * 100) / 100;

export const sm2 = {
  name: "sm2",

  init() {
    return { interval: 0, ease: 2.5, due: null, reps: 0, lapses: 0 };
  },

  /** @param ctx {today: "YYYY-MM-DD", examDate: null | "YYYY-MM-DD"} */
  next(state, grade, ctx) {
    const s = { ...state };
    const first = state.reps === 0;
    if (grade === 0) {
      s.reps = 0;
      s.lapses = state.lapses + 1;
      s.interval = 1;
      s.ease = Math.max(MIN_EASE, round2(state.ease - 0.2));
    } else {
      const grow = (initial, factor) =>
        first ? initial : Math.max(state.interval + 1, Math.round(state.interval * factor));
      if (grade === 1) {
        s.interval = grow(1, 1.2);
        s.ease = Math.max(MIN_EASE, round2(state.ease - 0.15));
      } else if (grade === 2) {
        s.interval = grow(2, 1.4);
        s.ease = Math.max(MIN_EASE, round2(state.ease - 0.05));
      } else if (grade === 3) {
        s.interval = grow(4, state.ease);
        s.ease = Math.min(MAX_EASE, round2(state.ease + 0.1));
      } else {
        throw new Error(`grade の値が違います: ${grade}`);
      }
      s.reps = state.reps + 1;
    }
    s.interval = Math.min(s.interval, MAX_INTERVAL);
    s.due = addDays(ctx.today, Math.min(s.interval, examCap(ctx)));
    return s;
  },
};

/** 試験日による次の出題日の上限（日数）。試験日なし・過ぎたら Infinity */
export function examCap({ today, examDate }) {
  if (!examDate) return Infinity;
  const left = daysBetween(today, examDate);
  if (left <= 0) return Infinity;
  return Math.max(1, Math.floor(left * EXAM_FACTOR));
}

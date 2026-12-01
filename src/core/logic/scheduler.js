// SRS のインタフェースと登録（要件 B2・L6・設計書 §6.1）
// Scheduler = {name, init(): State, next(state, grade, {today, examDate}): State}
import { toNum } from "./dates.js";
import { toGrade } from "./grade.js";
import { sm2 } from "./scheduler-sm2.js";

const registry = { sm2 };
export const DEFAULT_SCHEDULER = "sm2";
export const LOG_MAX = 20; // Card.log は直近20件まで（設計書 §5.1）

export function getScheduler(name = DEFAULT_SCHEDULER) {
  const s = registry[name];
  if (!s) throw new Error(`未知のスケジューラです: ${name}`);
  return s;
}

export function schedulerNames() {
  return Object.keys(registry);
}

/**
 * 1回の解答を Card に反映した新しい Card を返す（元の Card は変えない）
 * 再出題（retry）は記録だけしてスケジュールは変えない（設計書 §6.2）
 */
export function applyAnswer(card, { today, examDate = null, correct, confidence, retry = false, scheduler = DEFAULT_SCHEDULER }) {
  const sch = getScheduler(card?.sch ?? scheduler);
  const base = card ?? { s: sch.init(), sch: sch.name, first: toNum(today), log: [] };
  const entry = [toNum(today), correct ? 1 : 0, confidence, retry ? 1 : 0];
  const log = [...base.log, entry].slice(-LOG_MAX);
  if (retry) return { ...base, log };
  const s = sch.next(base.s, toGrade(correct, confidence), { today, examDate });
  return { ...base, s, log };
}

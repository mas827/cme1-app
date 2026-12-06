// 模試（要件 L17・F8・設計書 §6.3）
import { identityOrder, isCorrectAnswer } from "./answer.js";
import { choicesHash } from "./hash.js";
import { dupKey } from "./normalize.js";
import { shuffle } from "./shuffle.js";

/** 重複を畳んだ代表問題の一覧。各グループから set の新しい順→ID順で1問 */
export function mockPool(questions, sets = []) {
  const order = new Map(sets.map((s) => [s.id, s.order ?? 0]));
  const groups = new Map();
  for (const q of questions) {
    const k = dupKey(q);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(q);
  }
  return [...groups.values()].map(
    (g) => g.sort((a, b) => (order.get(b.set) ?? 0) - (order.get(a.set) ?? 0) || (a.id < b.id ? -1 : 1))[0]
  );
}

/**
 * 配分どおりに抽選する
 * 行ごとに：直近の模試に出ていない問題 → 同じ分野の全体 → 同じ group の分野（fallback: "group"）
 * @returns {ids, shortBy: {category: 不足数}}
 */
export function pickMockSet({ pool, blueprint, categories = [], recentIds = [], fallback = "group", rng = Math.random }) {
  const groupOf = new Map(categories.map((c) => [c.id, c.group]));
  const recent = new Set(recentIds);
  const used = new Set();
  const ids = [];
  const shortBy = {};
  const take = (cands, n) => {
    const got = shuffle(cands.filter((q) => !used.has(q.id)), rng).slice(0, n);
    got.forEach((q) => used.add(q.id));
    ids.push(...got.map((q) => q.id));
    return got.length;
  };
  // 1周目：各分野を自分の問題だけで埋める（配分の順番で結果が変わらないように）
  const needs = blueprint.map(([cat, n]) => {
    const inCat = pool.filter((q) => q.category === cat);
    let need = n;
    need -= take(inCat.filter((q) => !recent.has(q.id)), need);
    if (need > 0) need -= take(inCat, need);
    return [cat, need];
  });
  // 2周目：足りない分を同じ group の分野から補う
  for (const [cat, n] of needs) {
    let need = n;
    if (need > 0 && fallback === "group" && groupOf.has(cat)) {
      const sameGroup = pool.filter((q) => q.category !== cat && groupOf.get(q.category) === groupOf.get(cat));
      need -= take(sameGroup.filter((q) => !recent.has(q.id)), need);
      if (need > 0) need -= take(sameGroup, need);
    }
    if (need > 0) shortBy[cat] = need;
  }
  return { ids, shortBy };
}

/** 直近 n 回の模試に出た問題 ID */
export function recentMockIds(runs, n = 3) {
  return runs.slice(0, n).flatMap((r) => r.ids);
}

/**
 * 採点。answers[i] は解答（choice は元の添字、multi は添字の配列、numeric は数値）か null（未解答・無効）
 * corrects で結果を固定し、後でデータの answer を直しても過去の点数は変わらない
 */
export function gradeMock(questionsById, ids, answers) {
  const byCat = {};
  let correct = 0;
  let corrects = "";
  ids.forEach((id, i) => {
    const q = questionsById.get(id);
    const ok = !!q && isCorrectAnswer(q, answers[i]);
    const cat = q?.category ?? "_missing";
    byCat[cat] ??= [0, 0];
    byCat[cat][0]++;
    if (ok) {
      byCat[cat][1]++;
      correct++;
    }
    corrects += ok ? "1" : "0";
  });
  return { total: ids.length, correct, byCat, corrects };
}

/**
 * 中断中の模試を今のデータに合わせて直す（FE の hydrateProgress を継承）
 * 問題が消えた・選択肢や正解が変わった問題は解答を無効にし、修正済みとして返す
 */
export function hydrateProgress(progress, questionsById) {
  const answers = progress.answers.slice();
  const orders = progress.orders.slice();
  const modified = [];
  progress.ids.forEach((id, i) => {
    const q = questionsById.get(id);
    const valid = q && choicesHash(q) === progress.hashes[i];
    if (!valid) {
      modified.push(id);
      answers[i] = null;
      if (q) orders[i] = identityOrder(q);
    }
  });
  const hashes = progress.ids.map((id, i) => {
    const q = questionsById.get(id);
    return q ? choicesHash(q) : progress.hashes[i];
  });
  return { progress: { ...progress, answers, orders, hashes }, modified };
}

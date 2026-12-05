// 学習履歴・日ごとの解答数・設定の読み書き（設計書 §5.1・§7.3）。保存に失敗したら saveError を立てる（画面で知らせ、バックアップを促す）
import { useCallback, useMemo, useRef, useState } from "react";
import { sanitizeSettings } from "../logic/backup.js";
import { applyAnswer } from "../logic/scheduler.js";
import { bumpDaily } from "../logic/stats.js";
import { keys, load, migrate, save } from "../logic/storage.js";

export const DEFAULT_SETTINGS = {
  length: { unit: "count", value: 20 },
  order: "mixed",
  newPerDay: 20,
  hideChoices: false,
  theme: "system",
};

/** localStorage が使えない環境（プライベートモードなど）でも動くように、失敗したらメモリに置く */
function getStorage() {
  try {
    const s = window.localStorage;
    const k = "__probe__";
    s.setItem(k, "1");
    s.removeItem(k);
    return s;
  } catch {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  }
}

export function useStore(config) {
  const storage = useMemo(getStorage, []);
  const k = useMemo(() => keys(config.appId), [config.appId]);
  const [state, setStateRaw] = useState(() => {
    migrate(storage, config.appId);
    const stored = sanitizeSettings(load(storage, k.settings, {})); // 壊れた設定は捨てて既定値で動く
    return {
      cards: load(storage, k.srs, {}),
      glossaryCards: load(storage, k.glossary, {}),
      daily: load(storage, k.daily, {}),
      settings: stored.value ?? {},
      mock: load(storage, k.mock, { runs: [] }),
      mockProgress: load(storage, k["mock-progress"], null),
    };
  });
  // 保存は React の更新関数の外で行う（更新関数は純粋に保つ）。最新の値は ref から読む
  const stateRef = useRef(state);
  const setState = (next) => {
    stateRef.current = next;
    setStateRaw(next);
  };
  const [saveError, setSaveError] = useState(null);

  // 設定は 既定値 ← exam.config.json の試験日 ← 保存した値 の順に上書き（試験日のキーが無ければ config の値）
  const settings = useMemo(
    () => ({ ...DEFAULT_SETTINGS, examDate: config.examDate ?? null, ...state.settings }),
    [state.settings, config.examDate]
  );

  const persist = useCallback(
    (key, value) => {
      const r = save(storage, key, value);
      if (!r.ok) setSaveError(r.error ?? new Error("保存に失敗しました"));
      return r.ok;
    },
    [storage]
  );

  /** 1回の解答を記録する（再出題は記録だけ。設計書 §6.2）。kind が "glossary" なら用語の記録（§7.5。問題とは別のキー） */
  const recordAnswer = useCallback(
    (qid, { today, correct, confidence, retry, kind = "question" }) => {
      const s = stateRef.current;
      const field = kind === "glossary" ? "glossaryCards" : "cards";
      const card = applyAnswer(s[field][qid], { today, examDate: settings.examDate, correct, confidence, retry });
      const next = { ...s[field], [qid]: card };
      const daily = bumpDaily(s.daily, today);
      setState({ ...s, [field]: next, daily });
      persist(kind === "glossary" ? k.glossary : k.srs, next);
      persist(k.daily, daily);
    },
    [k, persist, settings.examDate]
  );

  // 模試（設計書 §6.3）：中断中の保存・結果の追加。SRS には書かない。連続日数には数える
  const MOCK_RUNS_MAX = 50;
  const saveMockProgress = useCallback(
    (p) => {
      setState({ ...stateRef.current, mockProgress: p });
      persist(k["mock-progress"], p);
    },
    [k, persist]
  );
  const clearMockProgress = useCallback(() => {
    setState({ ...stateRef.current, mockProgress: null });
    storage.removeItem(k["mock-progress"]);
  }, [k, storage]);
  const addMockRun = useCallback(
    (run, today, answered) => {
      const s = stateRef.current;
      const mock = { runs: [run, ...(s.mock?.runs ?? [])].slice(0, MOCK_RUNS_MAX) };
      const daily = answered > 0 ? bumpDaily(s.daily, today, answered) : s.daily;
      setState({ ...s, mock, daily, mockProgress: null });
      persist(k.mock, mock);
      persist(k.daily, daily);
      storage.removeItem(k["mock-progress"]);
    },
    [k, persist, storage]
  );

  const updateSettings = useCallback(
    (patch) => {
      const s = stateRef.current;
      const next = { ...s.settings, ...patch };
      setState({ ...s, settings: next });
      persist(k.settings, next);
    },
    [k, persist]
  );

  return { storage, appId: config.appId, cards: state.cards, glossaryCards: state.glossaryCards, daily: state.daily,
    mockRuns: state.mock?.runs ?? [], mockProgress: state.mockProgress, saveMockProgress, clearMockProgress, addMockRun, settings, saveError, clearSaveError: () => setSaveError(null), recordAnswer, updateSettings };
}

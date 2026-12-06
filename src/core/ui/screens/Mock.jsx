// 模試（要件 L17・F8・設計書 §6.3）：ホーム（開始・再開・履歴）、本番（時間・移動・採点）、結果と見直し
// SRS には書かない。解答のたびに中断用に保存するので、途中で離れても模試のホームから再開できる
import { useEffect, useMemo, useRef, useState } from "react";
import { identityOrder } from "../../logic/answer.js";
import { choicesHash } from "../../logic/hash.js";
import { gradeMock, hydrateProgress, mockPool, pickMockSet, recentMockIds } from "../../logic/mock.js";
import { choiceOrder } from "../../logic/shuffle.js";
import { judgePass } from "../../logic/stats.js";
import { QuestionView } from "../QuestionView.jsx";
import { navigate } from "../router.js";

const pct = (r) => `${Math.round(r * 100)}%`;
const mmss = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
/** 模試に出すのは手書きの問題だけ（生成した正誤カードは本番の形式ではない） */
const examQuestions = (data) => data.questions.filter((q) => q.from == null);
/** 分野（category）ごとの [出題数, 正解数] を group ごとにまとめる */
export function byGroupOf(byCat, categories) {
  const groupOf = new Map((categories.categories ?? []).map((c) => [c.id, c.group ?? c.id]));
  const out = {};
  for (const [cat, [n, c]] of Object.entries(byCat)) {
    const g = groupOf.get(cat) ?? cat;
    out[g] ??= [0, 0];
    out[g][0] += n;
    out[g][1] += c;
  }
  return out;
}

export function MockHome({ config, data, store }) {
  const mock = config.mock;
  const [msg, setMsg] = useState(null);
  if (!mock?.blueprint?.length) return <p className="placeholder">この試験には模試の設定がありません。</p>;
  const total = mock.blueprint.reduce((s, [, n]) => s + n, 0);
  const runs = store.mockRuns;
  const progress = store.mockProgress;
  const start = () => {
    if (progress && !window.confirm("中断中の模試を破棄して、新しく始めますか？")) return;
    const byId = data.byId;
    const pool = mockPool(examQuestions(data), data.sets);
    const pick = pickMockSet({ pool, blueprint: mock.blueprint, categories: data.categories.categories ?? [], recentIds: recentMockIds(runs, 3), fallback: mock.fallback ?? "group" });
    const ids = pick.ids;
    if (!ids.length) {
      setMsg("出せる問題がありません（配分の分野に問題がありません）。");
      return;
    }
    const now = new Date().toISOString();
    store.saveMockProgress({
      v: 1, startedAt: now, updatedAt: now, elapsedMs: 0, ids,
      orders: ids.map((id) => choiceOrder(byId.get(id))),
      answers: ids.map(() => null),
      hashes: ids.map((id) => choicesHash(byId.get(id))),
      idx: 0, shortBy: pick.shortBy,
    });
    navigate("/mock/exam");
  };
  return (
    <section className="mock">
      <h2>模試</h2>
      <p className="note">本番と同じ配分で {total} 問・{mock.minutes} 分。解答中は正誤を出しません。途中でやめても続きから再開できます。学習の記録（復習の予定）には影響しません。</p>
      {progress && (
        <div className="banner">
          中断中の模試があります（{progress.answers.filter((a) => a != null).length} / {progress.ids.length} 問解答・残り {mmss(mock.minutes * 60000 - progress.elapsedMs)}）。
          <button type="button" className="btn btn-primary" onClick={() => navigate("/mock/exam")}>再開する</button>
          <button type="button" className="btn" onClick={() => window.confirm("中断中の模試を破棄しますか？（解答は記録されません）") && store.clearMockProgress()}>破棄する</button>
        </div>
      )}
      {msg && <p className="banner banner-ng" role="alert">{msg}</p>}
      <button type="button" className="btn btn-wide" onClick={start}>{progress ? "新しく始める" : "始める"}</button>
      <h3>これまでの結果</h3>
      {runs.length === 0 ? <p className="note">まだありません。</p> : (
        <ul className="list-rows">
          {runs.map((r) => {
            const j = config.passRule ? judgePass(byGroupOf(r.byCat, data.categories), config.passRule) : null;
            return (
              <li key={r.runId}>
                <button type="button" className="list-row" onClick={() => navigate(`/mock/run/${r.runId}`)}>
                  <span className="list-id">{r.finishedAt.slice(0, 10)}</span>
                  <span className={`list-st ${j ? (j.ok ? "st-mastered" : "st-weak") : ""}`}>{j ? (j.ok ? "合格圏" : "未達") : ""}</span>
                  <span className="list-text">{r.correct} / {r.total}（{pct(r.correct / Math.max(1, r.total))}）</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function MockExam({ config, data, store, today, labels }) {
  const limit = (config.mock?.minutes ?? 0) * 60000;
  // 開いたときに、今のデータと突き合わせて直す（問題が消えた・選択肢や正解が変わったものは解答を無効に）
  const init = useMemo(() => (store.mockProgress ? hydrateProgress(store.mockProgress, data.byId) : null), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [p, setPState] = useState(init?.progress ?? null);
  // 最新の解答の状態。タイマーや画面を離れるときの処理は、古い描画の値ではなくここを読む（解答を古い値で上書きしないため）
  const pRef = useRef(p);
  const setP = (v) => {
    pRef.current = v;
    setPState(v);
  };
  const [grid, setGrid] = useState(false);
  const base = useRef(p?.elapsedMs ?? 0);
  const since = useRef(Date.now());
  const [now, setNow] = useState(Date.now());
  const elapsed = () => base.current + (Date.now() - since.current);
  const done = useRef(false);

  const save = (next) => {
    if (done.current) return;
    const withTime = { ...next, elapsedMs: elapsed(), updatedAt: new Date().toISOString() };
    setP(withTime);
    store.saveMockProgress(withTime);
  };
  const grade = () => {
    const cur = pRef.current;
    if (done.current || !cur) return;
    done.current = true;
    const r = gradeMock(data.byId, cur.ids, cur.answers);
    const run = { v: 1, runId: `r${Date.now().toString(36)}`, startedAt: cur.startedAt, finishedAt: new Date().toISOString(), elapsedMs: Math.min(elapsed(), limit || Infinity), ...r, ids: cur.ids, answers: cur.answers, hashes: cur.hashes };
    store.addMockRun(run, today, cur.answers.filter((a) => a != null).length);
    navigate(`/mock/run/${run.runId}`, {}, { replace: true });
  };

  useEffect(() => {
    if (!p) {
      navigate("/mock", {}, { replace: true });
      return undefined;
    }
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(t);
      if (!done.current && pRef.current) store.saveMockProgress({ ...pRef.current, elapsedMs: elapsed(), updatedAt: new Date().toISOString() }); // 離れるときに時間を残す（最新の解答で）
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (pRef.current && limit && elapsed() >= limit) grade(); // 時間切れで採点
  }, [now]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!p) return null;
  const q = data.byId.get(p.ids[p.idx]);
  const stem = q?.stem ? data.stems.find((s) => s.id === q.stem) : undefined;
  const answered = p.answers.filter((a) => a != null).length;
  const go = (i) => save({ ...pRef.current, idx: Math.max(0, Math.min(p.ids.length - 1, i)) });
  const submit = () => {
    const left = p.ids.length - answered;
    if (window.confirm(left ? `未解答が ${left} 問あります。採点しますか？` : "採点しますか？")) grade();
  };
  return (
    <section className="mock-exam">
      <div className="mock-bar">
        <span>残り {mmss(limit - elapsed())}</span>
        <span>{answered} / {p.ids.length} 解答</span>
        <button type="button" className="btn" onClick={() => setGrid(!grid)} aria-expanded={grid}>一覧</button>
        <button type="button" className="btn btn-primary" onClick={submit}>採点</button>
      </div>
      {init?.modified.length > 0 && <p className="note">データが更新されたため、{init.modified.length} 問の解答を取り消しました。</p>}
      {grid && (
        <ol className="mock-grid">
          {p.ids.map((id, i) => (
            <li key={id}>
              <button type="button" className={`${p.answers[i] != null ? "done" : ""} ${i === p.idx ? "cur" : ""}`} onClick={() => { go(i); setGrid(false); }}>{i + 1}</button>
            </li>
          ))}
        </ol>
      )}
      {q ? (
        <QuestionView
          q={q}
          stem={stem}
          order={p.orders[p.idx]}
          labels={labels}
          mock
          header={{ pos: p.idx + 1, total: p.ids.length, categoryLabel: data.categories.categories?.find((c) => c.id === q.category)?.label }}
          selected={p.answers[p.idx]}
          resolveSrc={data.resolveSrc}
          onSelect={(orig) => { const c = pRef.current; save({ ...c, answers: c.answers.map((a, i) => (i === c.idx ? orig : a)) }); }}
        />
      ) : <p>この問題はデータから消えています。</p>}
      <div className="mock-nav">
        <button type="button" className="btn" disabled={p.idx === 0} onClick={() => go(p.idx - 1)}>前へ</button>
        <button type="button" className="btn" disabled={p.idx === p.ids.length - 1} onClick={() => go(p.idx + 1)}>次へ</button>
      </div>
    </section>
  );
}

export function MockRun({ config, data, store, runId, index, labels }) {
  const run = store.mockRuns.find((r) => r.runId === runId);
  if (!run) return <p>この模試の結果は見つかりません。</p>;
  if (index != null) {
    const i = Number(index);
    if (!Number.isInteger(i) || i < 0 || i >= run.ids.length) {
      navigate(`/mock/run/${runId}`, {}, { replace: true }); // 壊れた番号は結果の画面へ
      return null;
    }
    const q = data.byId.get(run.ids[i]);
    if (!q) return <p>この問題はデータから消えています。</p>;
    const changed = choicesHash(q) !== run.hashes[i];
    return (
      <>
        {changed && <p className="banner">この問題は模試のあとで修正されました（採点は当時のまま）。</p>}
        <QuestionView
          q={q}
          stem={q.stem ? data.stems.find((s) => s.id === q.stem) : undefined}
          order={identityOrder(q)}
          labels={labels}
          header={{ pos: i + 1, total: run.ids.length }}
          revealed
          skipped={run.answers[i] == null}
          selected={run.answers[i]}
          resolveSrc={data.resolveSrc}
        />
        <div className="mock-nav">
          <button type="button" className="btn" disabled={i === 0} onClick={() => navigate(`/mock/run/${runId}/${i - 1}`, {}, { replace: true })}>前へ</button>
          <button type="button" className="btn" onClick={() => navigate(`/mock/run/${runId}`, {}, { replace: true })}>結果へ</button>
          <button type="button" className="btn" disabled={i === run.ids.length - 1} onClick={() => navigate(`/mock/run/${runId}/${i + 1}`, {}, { replace: true })}>次へ</button>
        </div>
      </>
    );
  }
  const groups = byGroupOf(run.byCat, data.categories);
  const rule = config.passRule;
  const j = rule ? judgePass(groups, rule) : null;
  const units = (data.categories.groups?.length ? data.categories.groups : data.categories.categories ?? []).filter((u) => groups[u.id]);
  return (
    <section className="mock-run">
      <h2>模試の結果</h2>
      <p className="result-score">{run.correct} / {run.total} 問正解（{pct(run.correct / Math.max(1, run.total))}）</p>
      <p className="note">{run.finishedAt.slice(0, 16).replace("T", " ")}・{mmss(run.elapsedMs)} かかりました。</p>
      {j && (
        <ul className="pass-list">
          <li className={j.total >= rule.total ? "ok" : "ng"}><span className="mark">{j.total >= rule.total ? "◯ 達成" : "✕ 未達"}</span>全体 {pct(j.total)}（基準 {pct(rule.total)} 以上）</li>
          <li className={j.strong >= rule.strong.min ? "ok" : "ng"}><span className="mark">{j.strong >= rule.strong.min ? "◯ 達成" : "✕ 未達"}</span>{pct(rule.strong.rate)} 以上の分野 {j.strong}（基準 {rule.strong.min} 以上）</li>
          <li className={j.zero <= rule.zeroMax ? "ok" : "ng"}><span className="mark">{j.zero <= rule.zeroMax ? "◯ 達成" : "✕ 未達"}</span>全問不正解の分野 {j.zero}（基準 {rule.zeroMax} 以下）</li>
        </ul>
      )}
      <h3>分野別</h3>
      <div className="bars">
        {units.map((u) => {
          const [n, c] = groups[u.id];
          return (
            <div key={u.id} className="bar-row">
              <span className="bar-label">{u.label}</span>
              <span className="bar-track"><span className="bar" style={{ width: `${(c / n) * 100}%` }} /></span>
              <span className="bar-value">{c}/{n}</span>
            </div>
          );
        })}
      </div>
      <h3>見直し</h3>
      <ol className="mock-grid review">
        {run.ids.map((id, i) => (
          <li key={id}>
            <button type="button" className={run.corrects[i] === "1" ? "ok" : "ng"} onClick={() => navigate(`/mock/run/${runId}/${i}`)} aria-label={`${i + 1}問目 ${run.corrects[i] === "1" ? "正解" : "不正解"}`}>
              {i + 1}<span>{run.corrects[i] === "1" ? "○" : "×"}</span>
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className="btn btn-wide" onClick={() => navigate("/mock")}>模試のホームへ</button>
    </section>
  );
}

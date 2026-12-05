// 統計（設計書 §7.4・要件 F7・L16・B5）：合格の見込み・分野別の正答率・復習予定・自信度×正誤・問題の状態
import { addDays } from "../../logic/dates.js";
import { cardStatus, categoryAccuracy, confidenceMatrix, dueForecast, judgePass, STATS_DAYS, streak } from "../../logic/stats.js";
import { navigate } from "../router.js";

const DAYS = STATS_DAYS;
const STATUS = [["weak", "苦手"], ["due", "期限切れ"], ["learning", "学習中"], ["mastered", "習得"], ["new", "未着手"]];
const CONF = [[2, "自信あり"], [1, "うろ覚え"], [0, "勘"]];
const pct = (r) => `${Math.round(r * 100)}%`;

export function Stats({ config, data, store, today }) {
  const { cards, daily } = store;
  const cats = data.categories.categories ?? [];
  const groups = data.categories.groups ?? [];
  const groupOf = new Map(cats.map((c) => [c.id, c.group ?? c.id]));
  // 分野（group）ごとの正答率。group が無い試験は category ごと
  const units = groups.length ? groups : cats;
  const byUnit = categoryAccuracy(data.questions, cards, today, DAYS, (q) => (groups.length ? groupOf.get(q.category) : q.category));
  const rule = config.passRule;
  const answered = Object.values(byUnit).some(([n]) => n > 0);
  const judge = rule && answered ? judgePass(byUnit, rule) : null;
  const unanswered = units.filter((u) => !(byUnit[u.id]?.[0] > 0)).length;
  const forecast = dueForecast(cards, today, 7);
  const maxF = Math.max(1, ...forecast);
  const matrix = confidenceMatrix(cards, today, DAYS);
  const counts = Object.fromEntries(STATUS.map(([k]) => [k, 0]));
  for (const q of data.questions) counts[cardStatus(cards[q.id], today)]++;

  return (
    <section className="stats">
      <h2>統計</h2>
      <p className="note">直近{DAYS}日の解答（再出題を除く）から集計します。連続 {streak(daily, today)}日。</p>

      {rule && !judge && (
        <section className="stats-pass" aria-label="合格の見込み">
          <h3>合格の見込み</h3>
          <p className="note">まだ解答がありません。学習すると、直近{DAYS}日の正答率で本番の合格基準を満たすかを判定します。</p>
        </section>
      )}
      {judge && (
        <section className="stats-pass" aria-label="合格の見込み">
          <h3>合格の見込み</h3>
          <ul className="pass-list">
            <li className={judge.total >= rule.total ? "ok" : "ng"}>
              <span className="mark">{judge.total >= rule.total ? "◯ 達成" : "✕ 未達"}</span>
              全体の正答率 {pct(judge.total)}（基準 {pct(rule.total)} 以上）
            </li>
            <li className={judge.strong >= rule.strong.min ? "ok" : "ng"}>
              <span className="mark">{judge.strong >= rule.strong.min ? "◯ 達成" : "✕ 未達"}</span>
              正答率 {pct(rule.strong.rate)} 以上の分野 {judge.strong}（基準 {rule.strong.min} 以上）
            </li>
            <li className={judge.zero <= rule.zeroMax ? "ok" : "ng"}>
              <span className="mark">{judge.zero <= rule.zeroMax ? "◯ 達成" : "✕ 未達"}</span>
              全問不正解の分野 {judge.zero}（基準 {rule.zeroMax} 以下）
            </li>
          </ul>
          {unanswered > 0 && <p className="note">まだ解いていない分野が {unanswered} あります（判定に入りません。本番では全分野が出ます）。</p>}
        </section>
      )}

      <section aria-label="分野別の正答率">
        <h3>分野別の正答率</h3>
        <div className="bars" role="table">
          {rule && <div className="bars-rule" style={{ left: `calc(var(--label-w) + (100% - var(--label-w) - var(--value-w)) * ${rule.strong.rate})` }} aria-hidden="true" />}
          {units.map((u) => {
            const [n, c] = byUnit[u.id] ?? [0, 0];
            const rate = n ? c / n : 0;
            return (
              <div key={u.id} className="bar-row" role="row" title={n ? `${u.label}：${c}/${n}（${pct(rate)}）` : `${u.label}：未解答`}>
                <span className="bar-label" role="cell">{u.label}</span>
                <span className="bar-track" role="cell">{n > 0 && <span className="bar" style={{ width: `${rate * 100}%` }} />}</span>
                <span className="bar-value" role="cell">{n ? `${pct(rate)}（${c}/${n}）` : "—"}</span>
              </div>
            );
          })}
        </div>
        {rule && <p className="note">縦の線は {pct(rule.strong.rate)}（「得意分野」の基準）。</p>}
      </section>

      <section aria-label="復習予定">
        <h3>復習予定（7日）</h3>
        <div className="bars">
          {forecast.map((n, i) => (
            <div key={i} className="bar-row" title={`${i === 0 ? "今日（期限切れを含む）" : addDays(today, i)}：${n}問`}>
              <span className="bar-label">{i === 0 ? "今日" : addDays(today, i).slice(5).replace("-", "/")}</span>
              <span className="bar-track">{n > 0 && <span className="bar" style={{ width: `${(n / maxF) * 100}%` }} />}</span>
              <span className="bar-value">{n}</span>
            </div>
          ))}
        </div>
      </section>

      <section aria-label="自信度と正誤">
        <h3>自信度 × 正誤</h3>
        <table className="matrix">
          <thead><tr><th /><th>正解</th><th>誤答</th></tr></thead>
          <tbody>
            {CONF.map(([cf, label]) => (
              <tr key={cf}>
                <th>{label}</th>
                {[1, 0].map((ok) => {
                  const ids = matrix.cells[cf][ok];
                  const warn = cf === 2 && ok === 0 && ids.length > 0;
                  return (
                    <td key={ok}>
                      <button type="button" className={`cell ${warn ? "warn" : ""}`} disabled={!ids.length} onClick={() => navigate("/list", { cf: String(cf), ok: String(ok) })}>
                        {ids.length}{warn ? " ⚠" : ""}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
        <p className="note">「自信あり×誤答」は思い込みの印です。押すと問題の一覧へ。わからない（スキップ）{matrix.skipped}回。</p>
      </section>

      {store.mockRuns?.length > 0 && (
        <section aria-label="模試の推移">
          <h3>模試の推移（直近5回）</h3>
          <div className="bars">
            {store.mockRuns.slice(0, 5).map((r) => (
              <div key={r.runId} className="bar-row" title={`${r.finishedAt.slice(0, 10)}：${r.correct}/${r.total}`}>
                <span className="bar-label">{r.finishedAt.slice(5, 10).replace("-", "/")}</span>
                <span className="bar-track"><span className="bar" style={{ width: `${(r.correct / Math.max(1, r.total)) * 100}%` }} /></span>
                <span className="bar-value">{pct(r.correct / Math.max(1, r.total))}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section aria-label="問題の状態">
        <h3>問題の状態（{data.questions.length}問）</h3>
        <ul className="status-list">
          {STATUS.map(([k, label]) => (
            <li key={k}>
              <button type="button" className="list-row" onClick={() => navigate("/list", { status: k })}>
                <span>{label}</span>
                <span className="bar-value">{counts[k]}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}

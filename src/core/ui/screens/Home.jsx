// 学習ホーム（設計書 §7.1）：今日の復習数・新規の残り・連続日数・試験まで、暗記と計算の入口（要件 E10）
import { daysBetween, toNum } from "../../logic/dates.js";
import { isDue, newCountToday } from "../../logic/session.js";
import { streak } from "../../logic/stats.js";
import { navigate } from "../router.js";

export const ENTRIES = {
  recall: { label: "暗記", note: "用語・正誤カード。スキマ時間に毎日", skills: ["recall", "concept"], count: 20 },
  calc: { label: "計算", note: "紙と電卓を用意して", skills: ["calc"], count: 5 },
};

export function Home({ data, store, today }) {
  const { cards, daily, settings } = store;
  const due = (skills) => data.questions.filter((q) => skills.includes(q.skill) && isDue(cards[q.id], today)).length;
  const fresh = (skills) => data.questions.filter((q) => skills.includes(q.skill) && !cards[q.id]).length;
  const newLeft = Math.max(0, settings.newPerDay - newCountToday(cards, today));
  const days = settings.examDate ? daysBetween(today, settings.examDate) : null;
  return (
    <section className="home">
      <dl className="home-stats">
        <div><dt>連続</dt><dd>{streak(daily, today)}日</dd></div>
        <div><dt>今日の解答</dt><dd>{daily[String(toNum(today))] ?? 0}</dd></div>
        <div><dt>新規の残り</dt><dd>{newLeft}</dd></div>
        {days != null && days >= 0 && <div><dt>試験まで</dt><dd>{days}日</dd></div>}
      </dl>
      <div className="home-entries">
        {Object.entries(ENTRIES).map(([key, e]) => (
          <button key={key} type="button" className="entry" onClick={() => navigate("/setup", { entry: key })}>
            <span className="entry-label">{e.label}</span>
            <span className="entry-due">復習 {due(e.skills)}・未着手 {fresh(e.skills)}</span>
            <span className="entry-note">{e.note}</span>
          </button>
        ))}
      </div>
      <button type="button" className="btn btn-wide" onClick={() => navigate("/list")}>問題一覧</button>
    </section>
  );
}

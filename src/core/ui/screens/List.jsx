// 問題一覧（要件 F6）：分野と状態（未着手・苦手・期限切れ・習得・学習中）で絞り込む
import { cardStatus, confidenceMatrix, STATS_DAYS } from "../../logic/stats.js";
import { navigate } from "../router.js";

const STATUS = { new: "未着手", weak: "苦手", due: "期限切れ", mastered: "習得", learning: "学習中" };

export function List({ data, store, today, params }) {
  // 絞り込みはハッシュに残す（詳細から戻っても消えないように。履歴は増やさない）
  const cat = params.cat ?? "";
  const status = params.status ?? "";
  const setCat = (v) => navigate("/list", { cat: v, status }, { replace: true });
  const setStatus = (v) => navigate("/list", { cat, status: v }, { replace: true });
  // 統計の「自信度×正誤」のマスから来たとき（cf=自信度, ok=正誤）は、そのマスの問題だけ
  const cell = params.cf != null && params.ok != null ? new Set(confidenceMatrix(store.cards, today, STATS_DAYS).cells[params.cf]?.[params.ok] ?? []) : null;
  const rows = data.questions
    .map((q) => ({ q, st: cardStatus(store.cards[q.id], today) }))
    .filter(({ q, st }) => (!cat || q.category === cat) && (!status || st === status) && (!cell || cell.has(q.id)));
  return (
    <section className="list">
      <div className="list-filters">
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="分野">
          <option value="">すべての分野</option>
          {(data.categories.categories ?? []).map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="状態">
          <option value="">すべての状態</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <p className="list-count">{rows.length} 問{cell ? `（自信度×正誤のマスから）` : ""}</p>
      <ul className="list-rows">
        {rows.map(({ q, st }) => (
          <li key={q.id}>
            <button type="button" className="list-row" onClick={() => navigate(`/q/${encodeURIComponent(q.id)}`)}>
              <span className="list-id">{q.id}</span>
              <span className={`list-st st-${st}`}>{STATUS[st]}</span>
              <span className="list-text">{q.question.replace(/\$[^$]*\$|\[\[[^\]]*\]\]/g, "…").slice(0, 40)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

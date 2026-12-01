// 条件設定（設計書 §6.2）：分野・要復習の絞り込みと問題数。足りなければ先取りを尋ねる
import { useMemo, useState } from "react";
import { buildSession } from "../../logic/session.js";
import { navigate } from "../router.js";
import { ENTRIES } from "./Home.jsx";

export function Setup({ data, store, today, entry, onStart }) {
  const preset = ENTRIES[entry] ?? ENTRIES.recall;
  const { settings, cards } = store;
  const [cats, setCats] = useState([]);
  const [review, setReview] = useState(false);
  const minutes = entry !== "calc" && settings.length.unit === "minutes" ? settings.length.value : null;
  // 時間で区切るときは出せるだけ並べ、時間切れで打ち切る（設計書 §6.2）。計算は時間の設定でも既定5問
  const count = minutes ? 200 : entry === "calc" ? preset.count : settings.length.value;
  const filter = { skills: preset.skills, categories: cats, review };
  const plan = useMemo(
    () => buildSession({ questions: data.questions, cards, today, count, newPerDay: settings.newPerDay, filter, order: settings.order }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.questions, cards, today, count, settings.newPerDay, settings.order, cats.join(","), review, entry]
  );
  const toggle = (id) => setCats((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));
  const start = (ids) => {
    onStart({ ids, minutes, entry });
    navigate("/quiz");
  };
  const usable = new Set(data.questions.filter((q) => preset.skills.includes(q.skill)).map((q) => q.category));
  return (
    <section className="setup">
      <h2>{preset.label}</h2>
      <fieldset className="setup-cats">
        <legend>分野（選ばなければすべて）</legend>
        {(data.categories.categories ?? []).filter((c) => usable.has(c.id)).map((c) => (
          <label key={c.id} className="chip">
            <input type="checkbox" checked={cats.includes(c.id)} onChange={() => toggle(c.id)} /> {c.label}
          </label>
        ))}
      </fieldset>
      <label className="setup-review">
        <input type="checkbox" checked={review} onChange={(e) => setReview(e.target.checked)} /> 要復習だけ（苦手・期限切れ）
      </label>
      <p className="setup-plan">{minutes ? `${minutes}分（最大 ${plan.ids.length} 問）` : `${plan.ids.length} / ${count} 問`}</p>
      {plan.ids.length > 0 && <button type="button" className="btn btn-primary btn-wide" onClick={() => start(plan.ids)}>始める</button>}
      {!minutes && plan.shortBy > 0 && plan.aheadIds.length > 0 && (
        <button type="button" className="btn btn-wide" onClick={() => start([...plan.ids, ...plan.aheadIds])}>
          期限の近い問題を {plan.aheadIds.length} 問先取りして始める
        </button>
      )}
      {plan.ids.length === 0 && (minutes || plan.aheadIds.length === 0) && <p>今日出す問題はありません。</p>}
    </section>
  );
}

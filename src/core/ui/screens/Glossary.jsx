// 用語暗記のホームと一覧（要件 F9・B4・設計書 §7.5）。出題は学習と同じ Quiz（lookup・record を差し替える）
import { useState } from "react";
import { buildSession, isDue, newCountToday } from "../../logic/session.js";
import { cardStatus } from "../../logic/stats.js";
import { navigate } from "../router.js";

const STATUS = { new: "未着手", weak: "苦手", due: "期限切れ", mastered: "習得", learning: "学習中" };
export const GLOSSARY_COUNT = 20;

/** 用語の分野名（glossaryCategories の label。無ければ空） */
export const glossaryCategoryLabel = (categories, id) => categories.glossaryCategories?.find((c) => c.id === id)?.label ?? "";

/** 用語を出題の候補の形にする（buildSession は id・category を使う） */
export const glossaryItems = (glossary) => glossary.map((g) => ({ id: g.id, category: g.category ?? "", skill: "recall" }));

export function Glossary({ data, store, today, onStart }) {
  const cards = store.glossaryCards;
  const glossary = data.glossary;
  const [open, setOpen] = useState(null);
  if (!glossary.length) return <p className="placeholder">この試験には用語のデータがまだありません。</p>;
  const due = glossary.filter((g) => isDue(cards[g.id], today)).length;
  const fresh = glossary.filter((g) => !cards[g.id]).length;
  const plan = buildSession({ questions: glossaryItems(glossary), cards, today, count: GLOSSARY_COUNT, newPerDay: store.settings.newPerDay, order: "mixed" });
  const labelOf = (id) => glossaryCategoryLabel(data.categories, id);
  const start = () => {
    onStart({ ids: plan.ids, kind: "glossary" });
    navigate("/quiz");
  };
  return (
    <section className="glossary">
      <h2>用語</h2>
      <dl className="home-stats">
        <div><dt>復習</dt><dd>{due}</dd></div>
        <div><dt>未着手</dt><dd>{fresh}</dd></div>
        <div><dt>全体</dt><dd>{glossary.length}</dd></div>
        <div><dt>今日の新規</dt><dd>{newCountToday(cards, today)}</dd></div>
      </dl>
      <p className="note">説明を読んで、当てはまる用語を4つから選びます。間違えた選択肢の意味も解説に出ます。</p>
      {plan.ids.length > 0 ? (
        <button type="button" className="btn btn-primary btn-wide" onClick={start}>{plan.ids.length} 語を始める</button>
      ) : (
        <p>今日出す用語はありません。</p>
      )}
      <h3>一覧</h3>
      <ul className="list-rows">
        {glossary.map((g) => {
          const st = cardStatus(cards[g.id], today);
          return (
            <li key={g.id}>
              <button type="button" className="list-row" aria-expanded={open === g.id} onClick={() => setOpen(open === g.id ? null : g.id)}>
                <span className="list-id">{g.term}</span>
                <span className={`list-st st-${st}`}>{STATUS[st]}</span>
                <span className="list-text">{labelOf(g.category)}</span>
              </button>
              {open === g.id && (
                <div className="glossary-detail">
                  {(g.reading || g.full) && <p className="note">{[g.reading, g.full].filter(Boolean).join("・")}</p>}
                  <p>{g.meaning}</p>
                  {g.tips && <p className="note">覚え方：{g.tips}</p>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

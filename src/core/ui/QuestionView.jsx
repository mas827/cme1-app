// 出題画面の表示（設計書 §7.2）。props だけで描く（状態を持たない）ので、Node の SSR（render_check）でも同じ結果になる
import { CONFIDENCE } from "../logic/grade.js";
import { hasChoices } from "../logic/answer.js";
import { kindOf } from "../kinds/index.js";
import { RichText } from "./RichText.jsx";

const CONF_BUTTONS = [
  [CONFIDENCE.GUESS, "勘"],
  [CONFIDENCE.UNSURE, "うろ覚え"],
  [CONFIDENCE.SURE, "自信あり"],
];

/** 図の key → onFigure({key, src, alt}) を呼ぶ関数。src は resolveSrc で解決済みの URL（データパックでは blob:） */
export function figureHandler(figures, resolveSrc, onFigure) {
  if (!onFigure) return undefined;
  return (key) => {
    const f = figures[key];
    if (f) onFigure({ ...f, src: resolveSrc ? resolveSrc(f.src) : f.src });
  };
}

/** 出典の表示：{session} {exam} {part} 問{no}（要件 F12・設計書 §4.2） */
export function sourceText(s) {
  if (!s) return "";
  return [s.session, s.exam, s.part, s.no != null ? `問${s.no}` : null].filter(Boolean).join(" ") + (s.modified ? "（改題）" : "");
}

/**
 * @param props
 *   q, stem（大問の共通文。任意）, order（表示位置 → 元の添字）, labels
 *   header {pos, total, categoryLabel}
 *   selected（元の添字 | null）, confidence, revealed, skipped
 *   hideChoices, choicesShown（「選択肢を隠す」設定のとき・L2）
 *   review（一覧からの見直し：正誤の判定を出さず、正解と解説だけ見せる）
 *   mock（模試の本番：自信度・わからないのボタンを出さず、選び直せる）
 *   resolveSrc(src) → URL、onFigure({key, src（解決済み）, alt})
 *   onSelect(orig), onConfidence(cf), onSkip(), onShowChoices(), onNext()
 */
export function QuestionView(props) {
  const { q, stem, order, labels = "kana", header, selected = null, confidence = null, revealed = false, skipped = false } = props;
  const figures = Object.fromEntries([...(stem?.figures ?? []), ...(q.figures ?? [])].map((f) => [f.key, f]));
  const onFigure = figureHandler(figures, props.resolveSrc, props.onFigure);
  const ctx = { figures, resolveSrc: props.resolveSrc, labels, order, onFigure };
  const kind = kindOf(q);
  const { View, Reasons } = kind;
  const choicesHidden = props.hideChoices && hasChoices(q) && !props.choicesShown && !revealed;
  const correct = revealed && !skipped && kind.isCorrect(q, selected);

  return (
    <article className="qv">
      <header className="qv-head">
        {header && <span className="qv-pos">{header.pos} / {header.total}</span>}
        {header?.categoryLabel && <span className="qv-cat">{header.categoryLabel}</span>}
        <span className="qv-id">{q.id}</span>
      </header>

      {stem && <section className="qv-stem"><RichText text={stem.text} ctx={ctx} /></section>}
      <section className="qv-question"><RichText text={q.question} ctx={ctx} /></section>

      {choicesHidden ? (
        <button type="button" className="btn btn-show" onClick={props.onShowChoices}>選択肢を表示</button>
      ) : (
        <View key={q.id} q={q} order={order} selected={selected} revealed={revealed} labels={labels} ctx={ctx} onSelect={revealed ? undefined : props.onSelect} />
      )}

      {kind.instruction && !revealed && <p className="qv-instruction">{kind.instruction}</p>}
      {!revealed && !choicesHidden && !props.mock && (
        <div className="qv-actions">
          {kind.hasSelection(selected) ? (
            <div className="qv-conf" role="group" aria-label="自信は？">
              <span className="qv-conf-label">自信は？</span>
              {CONF_BUTTONS.map(([cf, label]) => (
                <button key={cf} type="button" className="btn btn-conf" onClick={() => props.onConfidence?.(cf)}>{label}</button>
              ))}
            </div>
          ) : (
            <button type="button" className="btn btn-skip" onClick={props.onSkip}>わからない</button>
          )}
        </div>
      )}

      {revealed && (
        <section className="qv-result" aria-live="polite">
          {!props.review && <p className={`qv-verdict ${correct ? "ok" : "ng"}`}>
            {skipped ? "わからない（正解は " : correct ? "正解" : "不正解（正解は "}
            {!correct && <>{kind.answerText(q, ctx)}）</>}
            {correct && confidence === CONFIDENCE.GUESS && "（勘）"}
          </p>}
          <div className="qv-lead"><RichText text={q.explanation.lead} ctx={ctx} /></div>
          {Reasons && <Reasons q={q} order={order} ctx={ctx} />}
          <p className="qv-source">出典：{sourceText(q.source)}</p>
          {props.onNext && <button type="button" className="btn btn-next" onClick={props.onNext}>次へ</button>}
        </section>
      )}
    </article>
  );
}

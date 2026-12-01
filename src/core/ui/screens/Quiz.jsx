// 出題（設計書 §6.2・§7.2）：誤答は3問あとに再出題し正解するまで（L5）。スケジュールの更新はセッション内の初回だけ
import { useMemo, useRef, useState } from "react";
import { createQueue, queueAnswer, queueCurrent, queueCut, queueDone } from "../../logic/session.js";
import { choiceOrder } from "../../logic/shuffle.js";
import { kindOf } from "../../kinds/index.js";
import { FigureViewer } from "../FigureViewer.jsx";
import { QuestionView } from "../QuestionView.jsx";

const EMPTY = { selected: null, confidence: null, revealed: false, skipped: false, choicesShown: false };

export function Quiz({ data, store, today, session, labels, onFinish }) {
  const [queue, setQueue] = useState(() => createQueue(session.ids));
  const [answer, setAnswer] = useState(EMPTY);
  const [figure, setFigure] = useState(null);
  const [tally, setTally] = useState({ firstCorrect: 0, firstTotal: 0 });
  const [turn, setTurn] = useState(0); // 出題の回数。同じ問題が続けて出ても並びを変えるために使う
  const deadline = useRef(session.minutes ? Date.now() + session.minutes * 60000 : null);
  const id = queueCurrent(queue);
  const q = id ? data.byId.get(id) : null;
  const first = q ? !queue.answered.includes(id) : false;
  // 出題のたびに選択肢を並べ替える（同じ問題の再出題でも並びが変わる）
  const order = useMemo(() => (q ? choiceOrder(q) : []), [q, turn]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!q) return null;
  const stem = q.stem ? data.stems.find((s) => s.id === q.stem) : undefined;
  const cat = data.categories.categories?.find((c) => c.id === q.category);

  const reveal = (selected, confidence, skipped = false) => {
    const correct = !skipped && kindOf(q).isCorrect(q, selected);
    store.recordAnswer(q.id, { today, correct, confidence, retry: !first });
    if (first) setTally((t) => ({ firstTotal: t.firstTotal + 1, firstCorrect: t.firstCorrect + (correct ? 1 : 0) }));
    setAnswer((a) => ({ ...a, selected, confidence, revealed: true, skipped }));
  };
  const next = () => {
    const correct = !answer.skipped && kindOf(q).isCorrect(q, answer.selected);
    let nq = queueAnswer(queue, correct).queue;
    let cutRetry = 0;
    let cutUnseen = 0;
    if (deadline.current && Date.now() >= deadline.current && !queueDone(nq)) {
      // 時間切れ：今の問題が終わった時点で終える。打ち切った残りを「再出題」と「まだ出していない問題」に分けて数える
      cutRetry = nq.pending.filter((x) => nq.answered.includes(x)).length;
      cutUnseen = nq.pending.length - cutRetry;
      nq = queueCut(nq);
    }
    setAnswer(EMPTY);
    setTurn((t) => t + 1);
    if (queueDone(nq)) onFinish({ ...tally, cutRetry, cutUnseen, total: session.ids.length });
    else setQueue(nq);
  };

  return (
    <>
      <QuestionView
        q={q}
        stem={stem}
        order={order}
        labels={labels}
        header={{ pos: queue.answered.length + (first ? 1 : 0), total: session.ids.length, categoryLabel: `${cat?.label ?? ""}${first ? "" : "（再出題）"}` }}
        {...answer}
        hideChoices={store.settings.hideChoices}
        onShowChoices={() => setAnswer((a) => ({ ...a, choicesShown: true }))}
        onSelect={(orig) => setAnswer((a) => ({ ...a, selected: orig }))}
        onConfidence={(cf) => reveal(answer.selected, cf)}
        onSkip={() => reveal(null, -1, true)}
        resolveSrc={data.resolveSrc}
        onFigure={setFigure}
        onNext={next}
      />
      {figure && <FigureViewer src={figure.src} alt={figure.alt} onClose={() => setFigure(null)} />}
    </>
  );
}

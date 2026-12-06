// 問題の詳細（要件 F6）：元の順で、正解と解説を見る（読むだけのモードは作らない方針なので、一覧からの見直し用）
import { identityOrder } from "../../logic/answer.js";
import { useState } from "react";
import { FigureViewer } from "../FigureViewer.jsx";
import { QuestionView } from "../QuestionView.jsx";
import { canGoBack, navigate } from "../router.js";

export function Detail({ data, id, labels }) {
  const [figure, setFigure] = useState(null);
  const q = data.byId.get(id);
  if (!q) return <p>{id} は見つかりません。</p>;
  const stem = q.stem ? data.stems.find((s) => s.id === q.stem) : undefined;
  return (
    <>
      <QuestionView q={q} stem={stem} order={identityOrder(q)} labels={labels} revealed review resolveSrc={data.resolveSrc} onFigure={setFigure} />
      <button type="button" className="btn btn-wide" onClick={() => (canGoBack() ? window.history.back() : navigate("/list", {}, { replace: true }))}>戻る</button>
      {figure && <FigureViewer src={figure.src} alt={figure.alt} onClose={() => setFigure(null)} />}
    </>
  );
}

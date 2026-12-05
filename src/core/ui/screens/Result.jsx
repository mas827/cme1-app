// セッションの結果（設計書 §6.2）：初回の正答数と、時間切れで打ち切った件数
import { navigate } from "../router.js";

export function Result({ result }) {
  if (!result) return <p>結果はありません。</p>;
  return (
    <section className="result">
      <h2>おつかれさまでした</h2>
      <p className="result-score">{result.firstCorrect} / {result.firstTotal} 問正解（初回）</p>
      {(result.cutRetry > 0 || result.cutUnseen > 0) && (
        <p>
          時間になったので終えました。
          {result.cutRetry > 0 && `再出題の残り ${result.cutRetry} 問は明日以降に出ます。`}
          {result.cutUnseen > 0 && `まだ出していない ${result.cutUnseen} 問は次の学習で出ます。`}
          休憩しましょう。
        </p>
      )}
      <button type="button" className="btn btn-primary btn-wide" onClick={() => navigate(result.kind === "glossary" ? "/glossary" : "/study")}>ホームへ</button>
    </section>
  );
}

// 問題データの取込み（設計書 §5.4）：ファイルを選ぶ → parsePack で検査 → IndexedDB に丸ごと置き換え
import { useState } from "react";
import { parsePack } from "../../logic/pack.js";
import { savePack } from "../packStore.js";

export function PackImport({ config, meta, onImported }) {
  const [state, setState] = useState({ status: "idle" });
  const onFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setState({ status: "busy" });
    try {
      const r = await parsePack(await file.text(), { appId: config.appId, config });
      if (!r.ok) return setState({ status: "error", errors: r.errors });
      await savePack(config.appId, r);
      setState({ status: "done", count: r.data.questions.length + r.data.tf.length, dropped: r.dropped.length });
      onImported?.();
    } catch (err) {
      setState({ status: "error", errors: [`取り込めませんでした（${err.message || err}）。前のデータのままです`] });
    }
  };
  return (
    <section className="pack-import">
      <h2>問題データの取込み</h2>
      {meta && <p className="pack-meta">いまのデータ：{meta.count} 枚（{meta.packId}・{meta.builtAt?.slice(0, 10)} 作成）</p>}
      <p className="pack-help">Mac で作ったデータパック（{config.appId}-pack-日付.json）を AirDrop で「ファイル」に送り、ここで選んでください。取り込むと問題データが丸ごと置き換わります。学習の記録は消えません。</p>
      <label className="btn btn-primary btn-wide pack-file">
        ファイルを選ぶ
        <input type="file" accept=".json,application/json" onChange={onFile} disabled={state.status === "busy"} hidden />
      </label>
      {state.status === "busy" && <p>確かめています…</p>}
      {state.status === "done" && <p className="banner">{state.count} 枚を取り込みました{state.dropped ? `（使われていない図 ${state.dropped} 枚は捨てました）` : ""}。</p>}
      {state.status === "error" && (
        <div className="banner banner-ng" role="alert">
          <p>取り込めませんでした。</p>
          <ul>{state.errors.slice(0, 10).map((e, i) => <li key={i}>{e}</li>)}</ul>
          {state.errors.length > 10 && <p>ほか {state.errors.length - 10} 件</p>}
        </div>
      )}
    </section>
  );
}

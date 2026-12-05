// 共通アプリの外枠（設計書 §7.1）：下部タブ・ハッシュルーティング・出題中の保護・保存失敗と更新の通知
import { useEffect, useMemo, useRef, useState } from "react";
import { toQuestion } from "../logic/glossary.js";
import { today as todayOf } from "../logic/dates.js";
import { navigate, useRoute } from "./router.js";
import { Detail } from "./screens/Detail.jsx";
import { Glossary, glossaryCategoryLabel } from "./screens/Glossary.jsx";
import { Home } from "./screens/Home.jsx";
import { List } from "./screens/List.jsx";
import { MockExam, MockHome, MockRun } from "./screens/Mock.jsx";
import { PackImport } from "./screens/PackImport.jsx";
import { Quiz } from "./screens/Quiz.jsx";
import { Result } from "./screens/Result.jsx";
import { Settings } from "./screens/Settings.jsx";
import { Setup } from "./screens/Setup.jsx";
import { Stats } from "./screens/Stats.jsx";
import { useDataset } from "./useDataset.js";
import { useStore } from "./useStore.js";

const TABS = [
  ["study", "学習"],
  ["mock", "模試"],
  ["glossary", "用語"],
  ["stats", "統計"],
  ["settings", "設定"],
];

export function CoreApp({ config }) {
  const data = useDataset(config);
  const store = useStore(config);
  const route = useRoute();
  const [session, setSession] = useState(null);
  const [result, setResult] = useState(null);
  const [update, setUpdate] = useState(() => (typeof window !== "undefined" ? window.__appUpdate ?? null : null));
  const today = todayOf();
  const [top0, arg0] = route.parts;
  const busy = !!session || (top0 === "mock" && arg0 === "exam"); // 模試の本番もタブを隠す（途中で離れても再開できるので確認は出さない）
  // 出題中（セッションがある間は、ハッシュが変わっても出題画面を保つ）
  // 用語のセッションは、開始時に各用語を4択の問題にしておく（選択肢はセッションの間は固定）。
  // 途中でデータを取り込み直して消えた用語は飛ばす
  const glossaryQs = useMemo(() => {
    if (session?.kind !== "glossary" || data.status !== "ready") return null;
    const byId = new Map(data.glossary.map((g) => [g.id, g]));
    return new Map(session.ids.filter((id) => byId.has(id)).map((id) => [id, toQuestion(byId.get(id), data.glossary)]));
  }, [session, data]);
  const lastPath = useRef(route.path);
  const reverting = useRef(false);

  // テーマ（設計書 §7.3）：端末に合わせる以外はルート要素に data-theme を付ける
  useEffect(() => {
    const t = store.settings.theme;
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
    else delete document.documentElement.dataset.theme;
  }, [store.settings.theme]);

  // 新しい版の通知（#7 の register-sw.js）。出題中は出さない
  useEffect(() => {
    const on = (e) => setUpdate(e.detail);
    window.addEventListener("app-update-available", on);
    return () => window.removeEventListener("app-update-available", on);
  }, []);

  // 出題中に戻る操作で離れるときは確認する（設計書 §7.1）。キャンセルなら履歴を「進む」で戻すだけ（出題画面は作り直さない）
  useEffect(() => {
    if (reverting.current) {
      reverting.current = false;
      lastPath.current = route.path;
      return;
    }
    if (lastPath.current === "/quiz" && route.path !== "/quiz" && session) {
      if (!window.confirm("出題を中断しますか？（解答済みの問題は記録されています）")) {
        reverting.current = true;
        window.history.forward();
        return;
      }
      setSession(null);
    }
    // セッションの無い #/quiz（結果から戻った・再読み込み）はホームへ
    if (route.path === "/quiz" && !session) navigate("/study", {}, { replace: true });
    lastPath.current = route.path;
  }, [route.path]); // eslint-disable-line react-hooks/exhaustive-deps

  // 出題中にページを閉じる・再読み込みするときは、ブラウザの確認を出す
  useEffect(() => {
    if (!session) return undefined;
    const on = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", on);
    return () => window.removeEventListener("beforeunload", on);
  }, [session]);

  if (data.status !== "ready") {
    return (
      <main className="app">
        <h1>{config.title}</h1>
        {data.status === "loading" && <p>読み込み中…</p>}
        {data.status === "no-data" && (config.dataSource === "pack" ? <PackImport config={config} onImported={data.reload} /> : <p>問題データがまだありません。</p>)}
        {data.status === "error" && <p role="alert">問題データを読み込めませんでした（{data.message}）。</p>}
      </main>
    );
  }

  const labels = config.labels;
  const [top, arg] = route.parts;
  let screen;
  // セッションがある間は、ハッシュが変わっても出題画面を出し続ける（戻る操作の確認中も作り直さない）
  if (session) {
    // 用語がすべて消えていたら、セッションを終えて用語のホームへ
    if (session.kind === "glossary" && glossaryQs && glossaryQs.size === 0) {
      setTimeout(() => { setSession(null); navigate("/glossary", {}, { replace: true }); }, 0);
    }
    const g = session.kind === "glossary" && glossaryQs
      ? {
          lookup: (id) => glossaryQs.get(id),
          record: (id, a) => store.recordAnswer(id, { ...a, kind: "glossary" }),
          categoryLabel: (q) => glossaryCategoryLabel(data.categories, q.category) || "用語",
        }
      : {};
    screen = <Quiz key={session.ids.join(",")} data={data} store={store} today={today} session={session} labels={labels} {...g} onFinish={(r) => { setResult(r); setSession(null); navigate("/result"); }} />;
  }
  else if (top === "setup") screen = <Setup data={data} store={store} today={today} entry={route.params.entry} onStart={(s) => { setResult(null); setSession(s); }} />;
  else if (top === "result") screen = <Result result={result} />;
  else if (top === "list") screen = <List data={data} store={store} today={today} params={route.params} />;
  else if (top === "q" && arg) screen = <Detail data={data} id={arg} labels={labels} />;
  else if (top === "settings") screen = <Settings config={config} store={store} data={data} today={today} />;
  else if (top === "stats") screen = <Stats config={config} data={data} store={store} today={today} />;
  else if (top === "glossary" && config.glossary?.enabled) screen = <Glossary data={data} store={store} today={today} onStart={(s) => { setResult(null); setSession(s); }} />;
  else if (top === "mock" && arg === "exam") screen = <MockExam config={config} data={data} store={store} today={today} labels={labels} />;
  else if (top === "mock" && arg === "run" && route.parts[2]) screen = <MockRun config={config} data={data} store={store} runId={route.parts[2]} index={route.parts[3]} labels={labels} />;
  else if (top === "mock") screen = <MockHome config={config} data={data} store={store} />;
  else if (["glossary"].includes(top)) screen = <p className="placeholder">この画面は準備中です（設計書 §14.1 #6）。</p>;
  else screen = <Home data={data} store={store} today={today} />;

  return (
    <div className={`shell ${busy ? "busy" : ""}`}>
      <main className="app">
        {store.saveError && (
          <p className="banner banner-ng" role="alert">
            学習の記録を保存できませんでした（空き容量が足りない可能性があります）。設定からバックアップを取ってください。
            <button type="button" className="btn" onClick={store.clearSaveError}>閉じる</button>
          </p>
        )}
        {update && !busy && (
          <p className="banner">
            新しい版があります。
            <button type="button" className="btn" onClick={() => update.apply()}>更新する</button>
          </p>
        )}
        {screen}
      </main>
      {!busy && (
        <nav className="tabs" aria-label="タブ">
          {TABS.filter(([k]) => k !== "glossary" || config.glossary?.enabled).map(([k, label]) => (
            <a key={k} href={`#/${k}`} className={`tab ${(top ?? "study") === k || (k === "study" && ["setup", "result", "list", "q"].includes(top)) ? "on" : ""}`}>{label}</a>
          ))}
        </nav>
      )}
    </div>
  );
}

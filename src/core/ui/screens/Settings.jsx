// 設定（設計書 §7.3）・バックアップ（§5.3）・問題データの取込み（§5.4。pack のとき）
import { useState } from "react";
import { backupFileName, canUndoImport, exportAll, importAll, undoImport, validateBackup } from "../../logic/backup.js";
import { PackImport } from "./PackImport.jsx";

export function Settings({ config, store, data, today }) {
  const s = store.settings;
  const set = (patch) => store.updateSettings(patch);
  const [msg, setMsg] = useState(null);
  const [canUndo, setCanUndo] = useState(() => canUndoImport(store.storage, store.appId));

  const exportBackup = () => {
    const blob = new Blob([JSON.stringify(exportAll(store.storage, store.appId, { build: buildOf() }))], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = backupFileName(store.appId, today);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    setMsg({ ok: true, text: `${a.download} を書き出しました。「ファイル」アプリなど端末の外にも保存してください。` });
  };
  const importBackup = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    let obj;
    try {
      obj = JSON.parse(await file.text());
    } catch {
      return setMsg({ ok: false, text: "JSON として読めません。バックアップのファイルを選んでください。" });
    }
    const v = validateBackup(obj, store.appId);
    if (!v.ok) return setMsg({ ok: false, text: `取り込めませんでした：${v.errors.slice(0, 3).join("／")}` });
    if (!window.confirm("いまの学習の記録を、このバックアップで置き換えますか？（取込みは元に戻せます）")) return;
    const r = importAll(store.storage, store.appId, v.stores);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    window.location.reload(); // 取り込んだ記録で読み直す
  };
  const undo = () => {
    if (!window.confirm("取込み前の学習の記録に戻しますか？")) return;
    const r = undoImport(store.storage, store.appId);
    if (!r.ok) return setMsg({ ok: false, text: r.error });
    setCanUndo(false);
    window.location.reload();
  };

  return (
    <section className="settings">
      <h2>設定</h2>
      <section>
        <h3>試験日</h3>
        <label className="row">
          試験日
          <input type="date" value={s.examDate ?? ""} onChange={(e) => set({ examDate: e.target.value || null })} />
        </label>
        <p className="note">試験日を入れると、復習の間隔が試験日に合わせて詰まります（残り日数の15%まで）。</p>
      </section>
      <section>
        <h3>学習</h3>
        <label className="row">
          1回の長さ
          <span>
            <NumberField value={s.length.value} min={1} max={300} onCommit={(v) => set({ length: { ...s.length, value: v } })} />{" "}
            <select value={s.length.unit} onChange={(e) => set({ length: { ...s.length, unit: e.target.value } })} aria-label="単位">
              <option value="count">問</option>
              <option value="minutes">分</option>
            </select>
          </span>
        </label>
        <label className="row">
          並び
          <select value={s.order} onChange={(e) => set({ order: e.target.value })}>
            <option value="mixed">分野を混ぜる</option>
            <option value="block">分野ごと</option>
          </select>
        </label>
        <label className="row">
          1日の新しい問題
          <NumberField value={s.newPerDay} min={0} max={500} onCommit={(v) => set({ newPerDay: v })} />
        </label>
        <label className="row">
          選択肢を隠して先に考える
          <input type="checkbox" checked={!!s.hideChoices} onChange={(e) => set({ hideChoices: e.target.checked })} />
        </label>
      </section>
      <section>
        <h3>表示</h3>
        <label className="row">
          テーマ
          <select value={s.theme} onChange={(e) => set({ theme: e.target.value })}>
            <option value="system">端末に合わせる</option>
            <option value="light">ライト</option>
            <option value="dark">ダーク</option>
          </select>
        </label>
      </section>
      <section>
        <h3>学習の記録のバックアップ</h3>
        <p className="note">記録はこの端末の中だけにあります。ときどき書き出して、端末の外にも保存してください。</p>
        <div className="btns">
          <button type="button" className="btn" onClick={exportBackup}>書き出す</button>
          <label className="btn">
            取り込む
            <input type="file" accept=".json,application/json" onChange={importBackup} hidden />
          </label>
          {canUndo && <button type="button" className="btn" onClick={undo}>取込みを元に戻す</button>}
        </div>
        {msg && <p className={`banner ${msg.ok ? "" : "banner-ng"}`} role={msg.ok ? undefined : "alert"}>{msg.text}</p>}
      </section>
      {config.dataSource === "pack" && (
        <section>
          <PackImport config={config} meta={data.packMeta} onImported={data.reload} />
        </section>
      )}
      <section>
        <h3>このアプリについて</h3>
        <p className="note">{config.title}・版 {buildOf() ?? "—"}。学習の記録は端末の外へ送りません。</p>
      </section>
    </section>
  );
}

/** 数値の入力欄：入力中の値は欄の中で持ち、範囲内の整数になったときだけ保存する。欄を離れたとき正しくなければ元に戻す */
function NumberField({ value, min, max, onCommit }) {
  const [draft, setDraft] = useState(String(value));
  const [last, setLast] = useState(value);
  if (value !== last) {
    setLast(value);
    setDraft(String(value)); // 外から値が変わったら追従する
  }
  return (
    <input
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        if (validInt(e.target.value, min, max)) onCommit(Number(e.target.value));
      }}
      onBlur={() => !validInt(draft, min, max) && setDraft(String(value))}
    />
  );
}

const validInt = (v, min, max) => /^\d+$/.test(v) && Number(v) >= min && Number(v) <= max;
const buildOf = () => (typeof document !== "undefined" ? document.querySelector('meta[name="app-build"]')?.content ?? null : null);

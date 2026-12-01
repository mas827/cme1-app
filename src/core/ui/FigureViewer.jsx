// 図の全画面表示（要件 F4・設計書 §7.2）。その中だけピンチ拡大・ドラッグ移動。ライブラリは使わず CSS の transform で作る
import { useEffect, useRef, useState } from "react";

const MIN = 1;
const MAX = 6;

export function FigureViewer({ src, alt, onClose }) {
  const [view, setViewState] = useState({ scale: 1, x: 0, y: 0 });
  const viewRef = useRef(view); // ポインタのイベントは再描画より先に来ることがあるので、最新の値は ref から読む
  const setView = (next) => {
    const v = typeof next === "function" ? next(viewRef.current) : next;
    const fixed = v.scale <= 1 ? { scale: 1, x: 0, y: 0 } : v; // 倍率1では位置も元に戻す
    viewRef.current = fixed;
    setViewState(fixed);
  };
  const pointers = useRef(new Map());
  const start = useRef(null);

  useEffect(() => {
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const snapshot = () => {
    const pts = [...pointers.current.values()];
    const dist = pts.length >= 2 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
    const mid = pts.length >= 2 ? { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 } : pts[0];
    return { dist, mid, view: viewRef.current };
  };
  const onDown = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    start.current = snapshot();
  };
  const onMove = (e) => {
    if (!pointers.current.has(e.pointerId) || !start.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = snapshot();
    const s = start.current;
    const scale = s.dist && now.dist ? clamp((s.view.scale * now.dist) / s.dist) : s.view.scale;
    setView({ scale, x: s.view.x + (now.mid.x - s.mid.x), y: s.view.y + (now.mid.y - s.mid.y) });
  };
  const onUp = (e) => {
    pointers.current.delete(e.pointerId);
    start.current = pointers.current.size ? snapshot() : null;
    if (!pointers.current.size) setView((v) => (v.scale <= 1.02 ? { scale: 1, x: 0, y: 0 } : v));
  };
  const onWheel = (e) => setView((v) => ({ ...v, scale: clamp(v.scale * (e.deltaY < 0 ? 1.15 : 1 / 1.15)) }));
  const reset = () => setView((v) => (v.scale > 1 ? { scale: 1, x: 0, y: 0 } : { scale: 2.5, x: 0, y: 0 }));

  return (
    <div className="fv" role="dialog" aria-modal="true" aria-label={alt || "図"}>
      <div className="fv-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onWheel={onWheel} onDoubleClick={reset}>
        <img className="fv-img" src={src} alt={alt ?? ""} draggable={false} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }} />
      </div>
      <button type="button" className="fv-close" onClick={onClose}>閉じる</button>
    </div>
  );
}

const clamp = (s) => Math.min(MAX, Math.max(MIN, s));

// サービスワーカーの登録（CSP でインラインスクリプトを禁止しているので外部ファイル・設計書 §8.3）
// 新しい版が待機状態になったら window.__appUpdate に保存し、"app-update-available" も出す。画面側（#5）は起動時に __appUpdate を見て、
// 出題中でなければ「新しい版があります」を出し、apply() で切り替える（SKIP_WAITING → 制御が移ったら1回だけ再読み込み）
(function () {
  if (!("serviceWorker" in navigator)) return;
  window.addEventListener("load", function () {
    navigator.serviceWorker.register("sw.js").then(function (reg) {
      var applying = false;
      var notify = function (worker) {
        if (window.__appUpdate && window.__appUpdate.worker === worker) return; // 同じ版を二重に知らせない
        var update = {
          worker: worker,
          apply: function () {
            if (applying || worker.state !== "installed") return; // 2度押し・既に入れ替わった版では何もしない
            applying = true;
            navigator.serviceWorker.addEventListener("controllerchange", function () {
              window.location.reload();
            }, { once: true });
            worker.postMessage({ type: "SKIP_WAITING" });
          },
        };
        window.__appUpdate = update;
        window.dispatchEvent(new CustomEvent("app-update-available", { detail: update }));
      };
      if (reg.waiting && navigator.serviceWorker.controller) notify(reg.waiting);
      reg.addEventListener("updatefound", function () {
        var w = reg.installing;
        if (!w) return;
        w.addEventListener("statechange", function () {
          if (w.state === "installed" && navigator.serviceWorker.controller) notify(w);
        });
      });
      if (navigator.onLine && reg.active) reg.active.postMessage({ type: "REFILL" });
    });
  });
})();

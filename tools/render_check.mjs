#!/usr/bin/env node
// 描画の確認（設計書 §11.2）。ブラウザを開かずに、出題画面の HTML を Node で描く
// 使い方：
//   node tools/render_check.mjs <ID> [データのディレクトリ] [--config 設定] [--order 2,0,1,3] [--revealed]
//   node tools/render_check.mjs --smoke [データのディレクトリ] [--config 設定]   全問を描いて検査（CI）
import { existsSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { wrongResponse } from "../src/core/logic/answer.js";
import { ID_RE } from "../src/core/logic/dataset.js";
import { allQuestions, loadData, parseArgsOrExit } from "./lib.mjs";
import { inspectHtml, loadRenderer, questionProps } from "./render_lib.mjs";

/** 全問を、解答前と解答後（誤答を選んだ状態）の2通りで描いて検査する */
export async function smoke(ctx) {
  const { renderQuestion } = await loadRenderer();
  const questions = allQuestions(ctx.data);
  const stems = ctx.data.stems ?? [];
  const labels = ctx.config.labels ?? "kana";
  const errors = [];
  let katexWarnings = 0;
  const warn = console.warn;
  console.warn = () => katexWarnings++; // KaTeX の strict: "warn" の出力は数だけ数える
  try {
    for (const q of questions) {
      const stem = stems.find((s) => s.id === q.stem);
      const wrong = wrongResponse(q);
      for (const opts of [{}, { revealed: true, selected: wrong, confidence: 1 }]) {
        try {
          const html = renderQuestion(questionProps(q, { stems, labels, ...opts }));
          for (const p of inspectHtml(html, q, stem, opts)) errors.push(`${q.id}${opts.revealed ? "（解答後）" : ""}: ${p}`);
        } catch (e) {
          errors.push(`${q.id}: 描画で例外が出ました（${e.message}）`);
        }
      }
    }
  } finally {
    console.warn = warn;
  }
  return { count: questions.length, errors, katexWarnings };
}

async function main(argv) {
  const usage = "node tools/render_check.mjs (<ID> | --smoke) [データのディレクトリ] [--config 設定] [--order 2,0,1,3] [--revealed]";
  const { flags, opts, rest } = parseArgsOrExit(argv.slice(2), { flags: ["--smoke", "--revealed"], valued: ["--config", "--order"], positionals: 2 }, usage);
  const id = rest.find((a) => ID_RE.test(a));
  const dirs = rest.filter((a) => a !== id);
  const fail = (m) => {
    console.error(`${m}\n使い方：${usage}`);
    process.exit(2);
  };
  if (dirs.length > 1) fail(`引数が多すぎます: ${dirs.join(" ")}`);
  const dirArg = dirs[0];
  if (dirArg && !(existsSync(dirArg) && statSync(dirArg).isDirectory())) fail(`ID の形式が違うか、ディレクトリがありません: ${dirArg}`);
  if (flags.has("--smoke") && id) fail("--smoke と ID は同時に指定できません");
  const ctx = loadData(dirArg, { configPath: opts.config });
  if (ctx.loadErrors.length) {
    ctx.loadErrors.forEach((e) => console.error(`[error] ${e}`));
    process.exit(1);
  }
  if (flags.has("--smoke")) {
    const r = await smoke(ctx);
    r.errors.forEach((e) => console.log(`[error] ${e}`));
    console.log(`render_check --smoke: ${r.count} 問（KaTeX の警告 ${r.katexWarnings} 件）`);
    if (r.errors.length) {
      console.log(`NG: ${r.errors.length}件`);
      process.exit(1);
    }
    console.log("OK");
    return;
  }
  if (!id) {
    console.error(`ID か --smoke を指定してください\n使い方：${usage}`);
    process.exit(2);
  }
  const q = allQuestions(ctx.data).find((x) => x.id === id);
  if (!q) {
    console.error(`${id} が見つかりません`);
    process.exit(1);
  }
  const order = opts.order ? opts.order.split(",").map(Number) : undefined;
  const n = q.choices?.length ?? 0;
  if (order && (order.length !== n || [...order].sort((a, b) => a - b).some((v, i) => v !== i))) {
    console.error(n ? `--order は 0〜${n - 1} の並べ替えにしてください` : "この問題には選択肢がありません");
    process.exit(2);
  }
  const { renderQuestion } = await loadRenderer();
  const revealed = flags.has("--revealed");
  const wrong = wrongResponse(q);
  console.log(renderQuestion(questionProps(q, { stems: ctx.data.stems ?? [], labels: ctx.config.labels, order, revealed, selected: revealed ? wrong : null, confidence: revealed ? 1 : null })));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main(process.argv);

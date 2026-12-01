#!/usr/bin/env node
// 問題データの検証（設計書 §11.1）
// 使い方：node tools/validate.mjs [データのディレクトリ] [--config 設定ファイル] [--sample [--seed N]]
//   --config：<exam>-data/ を別の試験の設定（記号・語彙の配分など）で検査するとき
//   省略時は data/。<exam>-data/ も同じツールで検査する（出典の制限 publicSources は data/ のときだけかける）
import path from "node:path";
import { fileURLToPath } from "node:url";
import katex from "katex";
import { validateDataset } from "../src/core/logic/dataset.js";
import { seededRandom, shuffle } from "../src/core/logic/shuffle.js";
import { checkAnswerKeys } from "./checks/answer_keys.mjs";
import { checkFiles } from "./checks/files.mjs";
import { checkFixLog } from "./checks/fix_log.mjs";
import { checks as examChecks } from "./exam_checks.mjs";
import { deriveTf, serialize as serializeTf } from "./derive_tf.mjs";
import { allQuestions, loadData, parseArgsOrExit } from "./lib.mjs";

/** KaTeX の構文検査。アプリと同じオプションで、エラーだけ投げさせる */
export function texCheck(tex) {
  try {
    katex.renderToString(tex, { throwOnError: true, trust: false, strict: "ignore", maxSize: 20, maxExpand: 1000 });
    return null;
  } catch (e) {
    return String(e.message || e).replace(/^KaTeX parse error: /, "").slice(0, 120);
  }
}

export function runValidate(dirArg, { configPath } = {}) {
  const ctx = loadData(dirArg, { configPath });
  const errors = [...ctx.loadErrors];
  const warnings = [];
  if (errors.length === 0) {
    const publicSources = ctx.own ? ctx.config.publicSources ?? [] : null;
    const results = [
      validateDataset({ ...ctx.data, questions: allQuestions(ctx.data) }, ctx.config, { texCheck, publicSources }),
      checkFiles(ctx),
      checkAnswerKeys(ctx),
      checkFixLog(ctx),
      ...examChecks.map((c) => c(ctx)),
    ];
    for (const r of results) {
      errors.push(...r.errors);
      warnings.push(...r.warnings);
    }
    // 手書きの問題に、生成したカード用の項目を使わない
    for (const q of ctx.data.questions ?? []) {
      if (q?.from != null) errors.push(`${q.id}: from は生成した正誤カードだけが持つ項目です（questions.json には書かない）`);
      if (typeof q?.set === "string" && q.set.startsWith("T")) errors.push(`${q.id}: T で始まる set は生成した正誤カード用です`);
    }
    // derived/tf.json が今の questions.json から生成したものと一致するか（直し忘れ・元の問題の削除を検出）
    if (serializeTf(deriveTf(ctx.data.questions ?? [], ctx.config.labels)) !== serializeTf(ctx.data.tf ?? [])) {
      errors.push("derived/tf.json が最新ではありません。node tools/derive_tf.mjs を実行してください");
    }
  }
  return { ...ctx, errors, warnings };
}

/** 目視の抽出（G2・C3）：高リスク（OCR由来・計算・図あり）から10%（最低1問） */
export function sampleHighRisk(questions, seed = Date.now()) {
  const risky = questions.filter((q) => /OCR/i.test(q.source?.note ?? "") || q.skill === "calc" || (q.figures?.length ?? 0) > 0);
  const n = Math.min(risky.length, Math.max(1, Math.ceil(risky.length * 0.1)));
  return shuffle(risky, seededRandom(seed)).slice(0, n).map((q) => q.id).sort();
}

function main(argv) {
  const usage = "node tools/validate.mjs [データのディレクトリ] [--config 設定ファイル] [--sample [--seed N]]";
  const { dir: dirArg, flags, opts } = parseArgsOrExit(argv.slice(2), { flags: ["--sample"], valued: ["--config", "--seed"] }, usage);
  const sample = flags.has("--sample");
  const seed = opts.seed !== undefined ? Number(opts.seed) : undefined;
  if (opts.seed !== undefined && !Number.isInteger(seed)) {
    console.error("--seed には整数を指定してください（例：--seed 123）");
    process.exit(2);
  }
  const r = runValidate(dirArg, { configPath: opts.config });
  const q = r.data.questions ?? [];
  console.log(`validate: ${r.dir}`);
  console.log(`  問題 ${q.length}・正誤カード ${(r.data.tf ?? []).length}・大問 ${(r.data.stems ?? []).length}・用語 ${(r.data.glossary ?? []).length}・set ${(r.data.sets ?? []).length}`);
  for (const w of r.warnings) console.log(`[warn] ${w}`);
  for (const e of r.errors) console.log(`[error] ${e}`);
  if (sample && r.errors.length === 0) {
    const s = seed ?? Date.now() % 100000;
    console.log(`目視の抽出（seed ${s}）: ${sampleHighRisk(q, s).join(" ")}`);
  }
  if (r.errors.length) {
    console.log(`NG: ${r.errors.length}件`);
    process.exit(1);
  }
  console.log(`OK（警告 ${r.warnings.length}件）`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main(process.argv);

#!/usr/bin/env node
// 正誤カード data/derived/tf.json を作る（要件 E11・設計書 §4.1）。手で書かない
// 元の問題に "tf": "true"（正しいものを選ぶ）か "false"（誤っているものを選ぶ）を付けると、選択肢ごとに1枚作る
// 複数選択（kind "multi"・正しいものを全て選ぶ）は "tf": "true" だけ。正解の組に入る選択肢が「正しい」、理由は explanation.choices
// 使い方：node tools/derive_tf.mjs [データのディレクトリ] [--config 設定ファイル] [--check]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { labelOf } from "../src/core/logic/labels.js";
import { loadData, parseArgsOrExit } from "./lib.mjs";

/** set の先頭の C を T に替える（C01 → T01、C11B → T11B）。正誤カードは C で始まる set（書籍の章）だけから作る */
export const tfSet = (set) => `T${set.slice(1)}`;

const REF_RE = /\[\[(c|fig):/;

/** 生成できない問題の理由。null なら生成できる（validate より前に動くので、形をここで確かめる） */
export function tfProblem(q) {
  if (typeof q.id !== "string" || typeof q.set !== "string" || !q.set.startsWith("C")) return "set が C で始まる問題にだけ tf を付けられます";
  if (q.id.split("-").length !== 2) return "大問の設問には tf を付けられません";
  if (!Array.isArray(q.choices) || !q.choices.every((c) => typeof c === "string" && c.trim() && !REF_RE.test(c))) return "選択肢は図・選択肢を参照しない文にしてください";
  const ex = q.explanation;
  if (!ex || typeof ex.lead !== "string" || !Array.isArray(ex.choices) || ex.choices.length !== q.choices.length) return "explanation の lead と choices（選択肢と同じ数）が必要です";
  const multi = q.kind === "multi";
  if (multi && q.tf !== "true") return "複数選択の tf は \"true\" だけです";
  const answers = multi ? q.answer : [q.answer];
  if (!Array.isArray(answers) || !answers.length || !answers.every((a) => Number.isInteger(a) && a >= 0 && a < q.choices.length)) return "answer が範囲外です";
  const reasons = q.choices.map((_, i) => (!multi && i === q.answer ? ex.lead : ex.choices[i]));
  if (!reasons.every((r) => typeof r === "string" && r.trim())) return "すべての選択肢に理由（正解は lead）が必要です";
  if (reasons.some((r) => REF_RE.test(r))) return "解説で [[c:N]]・[[fig:…]] を使わないでください（正誤カードでは参照先が無い）";
  if (q.tfContext != null && (typeof q.tfContext !== "string" || REF_RE.test(q.tfContext))) return "tfContext は参照を含まない文にしてください";
  return null;
}

/**
 * @param errors 生成できなかった問題の理由を足す配列（渡さなければ黙って飛ばす）
 */
export function deriveTf(questions, labels = "kana", errors = []) {
  const out = [];
  for (const q of questions) {
    if (q.tf == null) continue;
    if (q.tf !== "true" && q.tf !== "false") {
      errors.push(`${q.id}: tf は "true" か "false" にしてください`);
      continue;
    }
    const problem = tfProblem(q);
    if (problem) {
      errors.push(`${q.id}: ${problem}`);
      continue;
    }
    const num = q.id.split("-")[1];
    const context = q.tfContext ? `${q.tfContext.trim()}\n` : "";
    q.choices.forEach((choice, i) => {
      const multi = q.kind === "multi";
      const isAnswer = multi ? q.answer.includes(i) : i === q.answer;
      const truth = isAnswer === (q.tf === "true");
      const reason = (isAnswer && !multi ? q.explanation.lead : q.explanation.choices[i]).trim();
      const verdict = truth ? "正しい" : "誤り";
      out.push({
        id: `${tfSet(q.set)}-${num}-${i + 1}`,
        set: tfSet(q.set),
        kind: "choice",
        skill: q.skill === "calc" ? "concept" : q.skill,
        category: q.category,
        from: q.id,
        question: `${context}次の記述は正しいか。\n\n${choice}`,
        choices: ["正しい", "誤り"],
        shuffle: false,
        answer: truth ? 0 : 1,
        explanation: {
          lead: `${verdict}。${reason}`,
          choices: truth ? ["", `この記述は正しい。${reason}`] : [`この記述は誤り。${reason}`, ""],
        },
        source: { ...q.source, modified: true, note: [q.source?.note, `問${q.source?.no} の選択肢${labelOf(i, labels)}を正誤カードにしたもの`].filter(Boolean).join("／") },
      });
    });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true })); // -10 を -2 の後に
}

export const serialize = (cards) => JSON.stringify(cards, null, 2) + "\n";

function main(argv) {
  const usage = "node tools/derive_tf.mjs [データのディレクトリ] [--config 設定ファイル] [--check]";
  const { dir: dirArg, flags, opts } = parseArgsOrExit(argv.slice(2), { flags: ["--check"], valued: ["--config"] }, usage);
  const { dir, data, config, loadErrors } = loadData(dirArg, { configPath: opts.config });
  if (loadErrors.length) {
    loadErrors.forEach((e) => console.error(`[error] ${e}`));
    process.exit(1);
  }
  const file = path.join(dir, "derived", "tf.json");
  const errors = [];
  const next = serialize(deriveTf(data.questions, config.labels, errors));
  if (errors.length) {
    errors.forEach((e) => console.error(`[error] ${e}`));
    console.error(`NG: ${errors.length}件（正誤カードを作れない問題があります）`);
    process.exit(1);
  }
  if (flags.has("--check")) {
    const cur = existsSync(file) ? readFileSync(file, "utf8") : serialize([]);
    if (cur !== next) {
      console.error("NG: derived/tf.json が最新ではありません。node tools/derive_tf.mjs を実行してください");
      process.exit(1);
    }
    console.log("derive_tf: 最新です");
    return;
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, next);
  console.log(`derive_tf: ${JSON.parse(next).length} 枚を ${path.relative(process.cwd(), file) || file} に書きました`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main(process.argv);

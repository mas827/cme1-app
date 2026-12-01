#!/usr/bin/env node
// 派生タグ data/derived/tags.json を作る（設計書 §4.5・要件 E3）。手で書かない
// 使い方：node tools/derive_tags.mjs [データのディレクトリ] [--check]
//   --check：作り直した結果がファイルと違えばエラー（CI）
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { tagRules } from "./exam_checks.mjs";
import { allQuestions, loadData, parseArgsOrExit } from "./lib.mjs";

export function deriveTags(questions, rules = tagRules) {
  const out = {};
  for (const name of Object.keys(rules).sort()) {
    out[name] = questions.filter((q) => rules[name](q)).map((q) => q.id).sort();
  }
  return out;
}

export const serialize = (tags) => JSON.stringify(tags, null, 2) + "\n";

function main(argv) {
  const usage = "node tools/derive_tags.mjs [データのディレクトリ] [--config 設定ファイル] [--check]";
  const { dir: dirArg, flags, opts } = parseArgsOrExit(argv.slice(2), { flags: ["--check"], valued: ["--config"] }, usage);
  const check = flags.has("--check");
  const { dir, data, loadErrors } = loadData(dirArg, { configPath: opts.config });
  if (loadErrors.length) {
    loadErrors.forEach((e) => console.error(`[error] ${e}`));
    process.exit(1);
  }
  const file = path.join(dir, "derived", "tags.json");
  const next = serialize(deriveTags(allQuestions(data)));
  if (check) {
    const cur = existsSync(file) ? readFileSync(file, "utf8") : null;
    if (cur !== next) {
      console.error("NG: data/derived/tags.json が最新ではありません。node tools/derive_tags.mjs を実行してください");
      process.exit(1);
    }
    console.log("derive_tags: 最新です");
    return;
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, next);
  console.log(`derive_tags: ${path.relative(process.cwd(), file)} を書きました`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main(process.argv);

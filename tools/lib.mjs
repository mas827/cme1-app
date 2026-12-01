// validate・derive_tags・build_pack で共用する読み込み
import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** 既定の設定ファイル。環境変数 EXAM_CONFIG で差し替えられる（テストはサンプル用の test/fixtures/sample.config.json を使う） */
export const defaultConfigPath = () => (process.env.EXAM_CONFIG ? path.resolve(ROOT, process.env.EXAM_CONFIG) : path.join(ROOT, "exam.config.json"));

export const DATA_FILES = { questions: "questions.json", stems: "stems.json", sets: "sets.json", categories: "categories.json", glossary: "glossary.json" };
const OPTIONAL = new Set(["stems", "glossary"]);

/** dir が root の中（root 自身を含む）か。実体のパスを大文字小文字を区別せずに比べる（出典の制限を外し損ねないよう、迷ったら中と判定） */
export function isInside(dir, root) {
  const real = (p) => (existsSync(p) ? realpathSync(p) : path.resolve(p)).toLowerCase();
  const d = real(dir);
  const r = real(root);
  return d === r || d.startsWith(r + path.sep);
}

export function readJson(p) {
  return JSON.parse(readFileSync(p, "utf8"));
}

/**
 * コマンドライン引数：位置引数1つ（データのディレクトリ）と、決まったフラグ・値つきオプション
 * 値の抜け・未知のフラグ・位置引数の重複は例外にする（設定を取り違えたまま OK と出さないため）
 */
export function parseArgs(argv, { flags: known = [], valued = [], positionals = 1 } = {}) {
  const flags = new Set();
  const opts = {};
  const rest = [];
  let dir;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (valued.includes(a)) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) throw new Error(`${a} の値がありません`);
      opts[a.slice(2)] = v;
      i++;
    } else if (a.startsWith("--")) {
      if (!known.includes(a)) throw new Error(`未知のオプションです: ${a}`);
      flags.add(a);
    } else if (rest.length < positionals) {
      rest.push(a);
      dir ??= a;
    } else {
      throw new Error(positionals === 1 ? `データのディレクトリは1つだけ指定してください: ${a}` : `引数が多すぎます: ${a}`);
    }
  }
  return { dir, flags, opts, rest };
}

/** parseArgs の例外を、使い方とともに表示して終了コード2で終える */
export function parseArgsOrExit(argv, spec, usage) {
  try {
    return parseArgs(argv, spec);
  } catch (e) {
    console.error(`${e.message}\n使い方：${usage}`);
    process.exit(2);
  }
}

/**
 * データのディレクトリを読む
 * - 省略時はこのリポジトリの data/。図の基準は ROOT（images/ は ROOT 直下）
 * - 別のディレクトリ（<exam>-data/）なら、図の基準はそのディレクトリ
 * - 設定は既定でこのリポジトリの exam.config.json。configPath で別の試験の設定を渡せる
 * - derived/tf.json（正誤カード。derive_tf.mjs が生成）があれば data.tf に読む
 */
export function loadData(dirArg, { configPath } = {}) {
  const dir = path.resolve(dirArg ?? path.join(ROOT, "data"));
  const own = isInside(dir, ROOT);
  const base = own ? ROOT : dir;
  const config = readJson(path.resolve(configPath ?? defaultConfigPath()));
  const data = {};
  const loadErrors = [];
  for (const [k, f] of Object.entries(DATA_FILES)) {
    const p = path.join(dir, f);
    if (!existsSync(p)) {
      if (OPTIONAL.has(k)) data[k] = [];
      else loadErrors.push(`${f}: ファイルがありません`);
      continue;
    }
    try {
      data[k] = readJson(p);
    } catch (e) {
      loadErrors.push(`${f}: JSON として読めません（${e.message}）`);
    }
  }
  const tfPath = path.join(dir, "derived", "tf.json");
  data.tf = [];
  if (existsSync(tfPath)) {
    try {
      data.tf = readJson(tfPath);
      if (!Array.isArray(data.tf)) {
        loadErrors.push("derived/tf.json: 配列ではありません");
        data.tf = [];
      }
    } catch (e) {
      loadErrors.push(`derived/tf.json: JSON として読めません（${e.message}）`);
    }
  }
  return { dir, own, base, config, data, loadErrors };
}

/** 手で書いた問題と、生成した正誤カードを合わせた一覧（アプリが出題する全カード） */
export function allQuestions(data) {
  return [...(data.questions ?? []), ...(data.tf ?? [])];
}

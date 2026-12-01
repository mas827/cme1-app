#!/usr/bin/env node
// データパックを作る（要件 S9・設計書 §5.4）。Mac で実行し、出来たファイルを AirDrop で端末に送る
// 使い方：node tools/build_pack.mjs <データのディレクトリ> [--config 設定ファイル] [--out 出力先ディレクトリ]
//   validate を内部で実行し、エラーがあれば作らない。出力先の既定はデータのディレクトリ（*-pack-*.json は .gitignore 済みにしておく）
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPack, parsePack, referencedImages } from "../src/core/logic/pack.js";
import { deriveTags } from "./derive_tags.mjs";
import { allQuestions, parseArgsOrExit } from "./lib.mjs";
import { runValidate, texCheck } from "./validate.mjs";

const TYPES = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" };

export async function makePack(dirArg, { configPath, now = new Date() } = {}) {
  const r = runValidate(dirArg, { configPath });
  if (r.errors.length) return { errors: r.errors };
  const data = { ...r.data, tags: deriveTags(allQuestions(r.data)) };
  const images = {};
  for (const src of [...referencedImages(data)].sort()) {
    const ext = path.extname(src).toLowerCase();
    images[src] = { type: TYPES[ext], bytes: new Uint8Array(readFileSync(path.join(r.base, src))) };
  }
  const pack = await buildPack({ appId: r.config.appId, data, images, builtAt: now });
  // 端末と同じ検査を通す（図の先頭のバイト列・大きさなど。端末で必ず拒否されるパックを作らない）
  const check = await parsePack(pack, { appId: r.config.appId, config: r.config, texCheck });
  if (!check.ok) return { errors: check.errors.map((e) => `パックの検査: ${e}`) };
  return { errors: [], pack, dir: r.dir, config: r.config };
}

/**
 * 書き出してよい場所か：Git の管理外か、Git に無視されるファイルなら可（書籍のデータをコミットしないため）
 * @returns null（可）| 理由
 */
export function unsafeOutput(file) {
  const dir = path.dirname(file);
  const inside = spawnSync("git", ["-C", dir, "rev-parse", "--is-inside-work-tree"], { encoding: "utf8" });
  if (inside.error) return null; // git が無い環境ではコミットのしようがない
  if (inside.status !== 0) return null; // Git の管理外
  // 過去に誤って追加された同名のファイルがあれば、無視の設定があっても上書きでコミットされうる
  const tracked = spawnSync("git", ["-C", dir, "ls-files", "--error-unmatch", file], { stdio: "ignore" });
  if (tracked.status === 0) return `${file} は Git で追跡されています。git rm --cached で外してから作り直してください`;
  const ignored = spawnSync("git", ["-C", dir, "check-ignore", "-q", "--no-index", file]);
  if (ignored.status === 0) return null;
  return `${file} は Git に無視されません。.gitignore に *-pack-*.json を足すか、--out で Git の管理外を指定してください`;
}

async function main(argv) {
  const usage = "node tools/build_pack.mjs <データのディレクトリ> [--config 設定ファイル] [--out 出力先]";
  const { dir, opts } = parseArgsOrExit(argv.slice(2), { valued: ["--config", "--out"] }, usage);
  if (!dir) {
    console.error(`データのディレクトリを指定してください\n使い方：${usage}`);
    process.exit(2);
  }
  const res = await makePack(dir, { configPath: opts.config });
  if (res.errors.length) {
    res.errors.forEach((e) => console.error(`[error] ${e}`));
    console.error(`NG: ${res.errors.length}件。validate のエラーを直してから作り直してください`);
    process.exit(1);
  }
  const outDir = path.resolve(opts.out ?? res.dir);
  mkdirSync(outDir, { recursive: true });
  const day = res.pack.packId.split("-")[1]; // packId の日付（端末ローカル）と同じ
  const file = path.join(outDir, `${res.config.appId}-pack-${day}.json`);
  const unsafe = unsafeOutput(file);
  if (unsafe) {
    console.error(`NG: ${unsafe}`);
    process.exit(1);
  }
  const text = JSON.stringify(res.pack);
  writeFileSync(file, text);
  const q = res.pack.data.questions.length + (res.pack.data.tf?.length ?? 0);
  console.log(`build_pack: ${file}`);
  console.log(`  ${q} 枚・図 ${Object.keys(res.pack.images).length} 枚・${(text.length / 1024 / 1024).toFixed(2)} MB・packId ${res.pack.packId}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main(process.argv);

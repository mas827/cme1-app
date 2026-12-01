#!/usr/bin/env node
// dist/ を作る（設計書 §9.1）。使い方：node tools/build.mjs
// 1. esbuild で src/main.jsx → app.{hash}.js、src/styles.css → app.{hash}.css
// 2. KaTeX の CSS と woff2 フォント、icons/ をコピー。dataSource が bundled なら data/ と images/ も
// 3. manifest.json を exam.config.json から作る
// 4. 全ファイルの内容から版 version を決め、index.html に title・CSP・アセット名・app-build を埋める
// 5. src/sw/sw.js を esbuild で束ね、版・appId・プリキャッシュ一覧（dist の全ファイル。sw.js を除く）を埋めて dist/sw.js に書く
import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";
import { defaultConfigPath } from "./lib.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.join(ROOT, "dist");

// 外部CDNは使わない。インラインスクリプトは禁止（設計書 §8.3）
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "manifest-src 'self'",
  "worker-src 'self'",
].join("; ");

// 同梱する問題データ。answer_keys.json・README.md は検証用なので配信しない（設計書 §5.4）
const DATA_FILES = ["questions.json", "stems.json", "sets.json", "categories.json", "glossary.json"];

// ブラウザの枠・起動画面の色。styles.css の --bg / --accent と合わせる（設計書 §7.6）
const THEME = { light: "#ffffff", dark: "#0d1117" };

function fail(message) {
  console.error(`build: ${message}`);
  process.exit(1);
}

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

async function loadConfig() {
  // 設定ファイルの決め方はツールと同じ（EXAM_CONFIG で差し替え可。既定は exam.config.json）
  const config = JSON.parse(await readFile(defaultConfigPath(), "utf8"));
  if (!/^[a-z0-9]{2,8}$/.test(config.appId ?? "")) fail("exam.config.json の appId は英小文字・数字2〜8字にしてください");
  if (!config.title || !config.shortTitle) fail("exam.config.json に title と shortTitle が必要です");
  if (!["bundled", "pack"].includes(config.dataSource)) fail("exam.config.json の dataSource は bundled か pack にしてください");
  return config;
}

async function bundle() {
  const result = await esbuild.build({
    absWorkingDir: ROOT,
    // .js と .css は拡張子が違うので、どちらも app.{hash} で出せる
    entryPoints: [
      { in: "src/main.jsx", out: "app" },
      { in: "src/styles.css", out: "app" },
      { in: "src/register-sw.js", out: "register-sw" },
    ],
    entryNames: "[name].[hash]",
    outdir: DIST,
    bundle: true,
    minify: true,
    format: "iife",
    target: ["es2020", "safari16"],
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
    legalComments: "none",
    metafile: true,
    logLevel: "warning",
  });
  let js = null;
  let css = null;
  let register = null;
  for (const [out, info] of Object.entries(result.metafile.outputs)) {
    const name = path.basename(out);
    if (info.entryPoint === "src/main.jsx" && name.endsWith(".js")) js = name;
    if (info.entryPoint === "src/styles.css" && name.endsWith(".css")) css = name;
    if (info.entryPoint === "src/register-sw.js" && name.endsWith(".js")) register = name;
  }
  if (!js || !css || !register) fail("esbuild の出力からアセット名を取れませんでした");
  return { js, css, register };
}

async function copyKatex() {
  const src = path.join(ROOT, "node_modules", "katex", "dist");
  const dest = path.join(DIST, "katex");
  await mkdir(path.join(dest, "fonts"), { recursive: true });
  await cp(path.join(src, "katex.min.css"), path.join(dest, "katex.min.css"));
  for (const f of await readdir(path.join(src, "fonts"))) {
    if (f.endsWith(".woff2")) await cp(path.join(src, "fonts", f), path.join(dest, "fonts", f));
  }
}

async function copyStatic(config) {
  await cp(path.join(ROOT, "icons"), path.join(DIST, "icons"), { recursive: true });
  if (config.dataSource !== "bundled") return; // pack：問題も図も入れない（設計書 §5.4）
  await mkdir(path.join(DIST, "data"), { recursive: true });
  for (const f of DATA_FILES) {
    const p = path.join(ROOT, "data", f);
    if (!(await exists(p))) fail(`data/${f} がありません`);
    await cp(p, path.join(DIST, "data", f));
  }
  if (await exists(path.join(ROOT, "data", "derived"))) {
    await cp(path.join(ROOT, "data", "derived"), path.join(DIST, "data", "derived"), { recursive: true });
  }
  // 正誤カードが無い試験でも空の配列を置き、プリキャッシュに入れる（オフラインで「無い」と「通信できない」を区別しなくて済む）
  const tf = path.join(DIST, "data", "derived", "tf.json");
  if (!(await exists(tf))) {
    await mkdir(path.dirname(tf), { recursive: true });
    await writeFile(tf, "[]\n");
  }
  await cp(path.join(ROOT, "images"), path.join(DIST, "images"), {
    recursive: true,
    filter: (p) => path.basename(p) !== ".gitkeep",
  });
}

async function writeManifest(config) {
  const manifest = {
    name: config.title,
    short_name: config.shortTitle,
    lang: "ja",
    start_url: "./",
    scope: "./",
    display: "standalone",
    // manifest は色を1つしか持てないのでライトの値。ダークは index.html の theme-color（media つき）で出す
    background_color: THEME.light,
    theme_color: THEME.light,
    icons: [
      { src: "icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
  await writeFile(path.join(DIST, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
}

async function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(p, base)));
    else out.push(path.relative(base, p).split(path.sep).join("/"));
  }
  return out.sort();
}

// 版は dist/ の全ファイルと、埋め込み後の index.html（版の目印だけ未置換）から決める
// （CSP や色を変えただけでも版が変わる。版の上げ忘れ・二重上げをなくす。設計書 §9.1）
async function computeVersion(files, htmlWithoutBuild) {
  const contents = await Promise.all(files.map((f) => readFile(path.join(DIST, f))));
  const h = createHash("sha256");
  files.forEach((f, i) => h.update(f).update("\0").update(contents[i]).update("\0"));
  h.update(htmlWithoutBuild);
  return h.digest("hex").slice(0, 12);
}

function renderIndex(config, assets, template) {
  const html = template
    .replaceAll("{{CSP}}", CSP)
    .replaceAll("{{THEME_LIGHT}}", THEME.light)
    .replaceAll("{{THEME_DARK}}", THEME.dark)
    .replaceAll("{{TITLE}}", escapeHtml(config.title))
    .replaceAll("{{CSS}}", assets.css)
    .replaceAll("{{JS}}", assets.js)
    .replaceAll("{{REGISTER}}", assets.register);
  const rest = html.replaceAll("{{BUILD}}", "");
  if (/\{\{[A-Z_]+\}\}/.test(rest)) fail("index.html に埋めていない目印が残っています");
  if (!html.includes("{{BUILD}}")) fail("index.html に {{BUILD}} の目印がありません");
  return html;
}

/** SW を束ねて dist/sw.js に書く（ファイル名は固定。プリキャッシュには入れない・設計書 §9.2） */
async function buildServiceWorker(config, version, precache) {
  await esbuild.build({
    absWorkingDir: ROOT,
    entryPoints: ["src/sw/sw.js"],
    outfile: path.join(DIST, "sw.js"),
    bundle: true,
    minify: true,
    format: "iife",
    target: ["es2020", "safari16"],
    define: { VERSION: JSON.stringify(version), APP_ID: JSON.stringify(config.appId), PRECACHE: JSON.stringify(precache) },
    legalComments: "none",
    logLevel: "warning",
  });
}

async function main() {
  const config = await loadConfig();
  await rm(DIST, { recursive: true, force: true });
  await mkdir(DIST, { recursive: true });
  const assets = await bundle();
  await copyKatex();
  await copyStatic(config);
  await writeManifest(config);
  const template = await readFile(path.join(ROOT, "index.html"), "utf8");
  const html = renderIndex(config, assets, template);
  const files = await listFiles(DIST);
  const version = await computeVersion(files, html);
  await writeFile(path.join(DIST, "index.html"), html.replaceAll("{{BUILD}}", version));
  const precache = [...files, "index.html"].sort();
  await buildServiceWorker(config, version, precache);
  console.log(`build: dist/ に ${files.length + 2} ファイル（版 ${version}、プリキャッシュ ${precache.length} 件、dataSource=${config.dataSource}）`);
}

main().catch((err) => fail(err.stack || String(err)));

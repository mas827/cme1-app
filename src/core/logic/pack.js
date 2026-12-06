// データパックの組み立てと検査（要件 S9・設計書 §5.4）。IndexedDB には触らない（取込み画面と storage 側が担う）
// ブラウザと Node の両方で動く（ハッシュは Web Crypto、Base64 は atob/btoa）
import { FIG_SRC_RE, isObj, validateDataset } from "./dataset.js";

export const PACK_FORMAT = "exam-pack";
export const PACK_FORMAT_VERSION = 1;
export const IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const IMAGES_TOTAL_MAX_BYTES = 200 * 1024 * 1024;
export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];
const DATA_KEYS = ["questions", "tf", "stems", "sets", "categories", "glossary", "tags"];

/** 文字列の SHA-256（16進） */
export async function sha256Hex(text) {
  const buf = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * パックのハッシュ：data の JSON と、図ごとの（src・type・b64 のハッシュ）をまとめてハッシュする
 * 図を1本の巨大な文字列にしないので、端末のメモリを食わない。JSON.parse はキーの順を保つので、取込み側で同じ値を作れる
 */
export async function packHash(data, images) {
  const parts = [await sha256Hex(JSON.stringify(data))];
  for (const src of Object.keys(images).sort()) {
    const img = images[src];
    parts.push(`${src}\t${img?.type}\t${await sha256Hex(String(img?.b64))}`);
  }
  return sha256Hex(parts.join("\n"));
}

/** 端末ローカルの日付 YYYYMMDD と、時差つきの ISO 8601（例 2026-12-01T21:00:00+09:00） */
export function localStamp(date) {
  const pad = (n) => String(n).padStart(2, "0");
  const off = -date.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const day = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}`;
  const iso = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}${sign}${pad(Math.floor(Math.abs(off) / 60))}:${pad(Math.abs(off) % 60)}`;
  return { day, iso };
}

export function toBase64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function fromBase64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** 先頭のバイト列が type と合うか（設計書 §5.4） */
export function checkImage(type, bytes) {
  if (!IMAGE_TYPES.includes(type)) return `図の種類が png・jpeg・webp ではありません: ${type}`;
  const b = bytes;
  const ok =
    type === "image/png"
      ? [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)
      : type === "image/jpeg"
        ? b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
        : String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP";
  if (!ok) return `図の中身が ${type} ではありません`;
  if (b.length > IMAGE_MAX_BYTES) return `図が大きすぎます（${b.length} バイト。上限 ${IMAGE_MAX_BYTES}）`;
  return null;
}

/** 問題・大問・正誤カードから参照されている図の src */
export function referencedImages(data) {
  const srcs = new Set();
  const arr = (v) => (Array.isArray(v) ? v : []); // 信頼できない入力なので、配列でなければ無視（形の誤りは validateDataset が報告する）
  for (const r of [...arr(data.questions), ...arr(data.tf), ...arr(data.stems)]) {
    for (const f of Array.isArray(r?.figures) ? r.figures : []) if (typeof f?.src === "string") srcs.add(f.src);
  }
  return srcs;
}

/**
 * パックを組み立てる（Mac 側。tools/build_pack.mjs から）
 * @param images {src: {type, bytes: Uint8Array}}（参照されている図だけを渡す）
 */
export async function buildPack({ appId, data, images, builtAt = new Date() }) {
  const packData = Object.fromEntries(DATA_KEYS.filter((k) => data[k] !== undefined).map((k) => [k, data[k]]));
  const packImages = {};
  for (const src of Object.keys(images).sort()) packImages[src] = { type: images[src].type, b64: toBase64(images[src].bytes) };
  const sha256 = await packHash(packData, packImages);
  const { day, iso } = localStamp(builtAt);
  return {
    format: PACK_FORMAT,
    formatVersion: PACK_FORMAT_VERSION,
    appId,
    packId: `${appId}-${day}-${sha256.slice(0, 6)}`,
    builtAt: iso,
    sha256,
    data: packData,
    images: packImages,
  };
}

/**
 * 取込み前の検査（端末側。設計書 §5.4 の手順1〜3）。1つでもエラーがあれば取り込まない（警告は無視）
 * @param input パックの JSON 文字列か、JSON.parse 済みの値
 * @param options {appId, config, texCheck?}
 * @returns {ok: true, meta, data, images: {src: {type, bytes}}, dropped: [参照されない図]} | {ok: false, errors}
 */
export async function parsePack(input, { appId, config = {}, texCheck } = {}) {
  let pack;
  try {
    pack = typeof input === "string" ? JSON.parse(input) : input;
  } catch {
    return { ok: false, errors: ["JSON として読めません（データパックのファイルを選んでください）"] };
  }
  if (!isObj(pack) || pack.format !== PACK_FORMAT) return { ok: false, errors: ["データパックの形式ではありません"] };
  if (pack.formatVersion !== PACK_FORMAT_VERSION) return { ok: false, errors: [`対応していない形式の版です（${pack.formatVersion}）`] };
  if (pack.appId !== appId) return { ok: false, errors: [`別のアプリのデータパックです（${String(pack.appId).slice(0, 20)}）`] };
  if (!isObj(pack.data) || !isObj(pack.images) || typeof pack.sha256 !== "string") return { ok: false, errors: ["データパックの中身が壊れています"] };
  if ((await packHash(pack.data, pack.images)) !== pack.sha256) {
    return { ok: false, errors: ["ハッシュが一致しません（ファイルが壊れているか、書き換えられています）"] };
  }

  const d = pack.data;
  const errors = [];
  if (d.tf !== undefined && !Array.isArray(d.tf)) errors.push("tf が配列ではありません");
  if (d.tags !== undefined && !isTags(d.tags)) errors.push("tags の形が違います");
  const dataset = { questions: Array.isArray(d.questions) ? [...d.questions, ...(Array.isArray(d.tf) ? d.tf : [])] : d.questions, stems: d.stems, sets: d.sets, categories: d.categories, glossary: d.glossary };
  errors.push(...validateDataset(dataset, { ...config, appId }, { texCheck }).errors);
  // 手書きの問題と生成した正誤カードの区別（Mac 側の validate と同じ規則）
  for (const q of Array.isArray(d.questions) ? d.questions : []) {
    if (isObj(q) && (q.from != null || (typeof q.set === "string" && q.set.startsWith("T")))) errors.push(`${q.id}: 問題に from・T の set は使えません`);
  }
  for (const q of Array.isArray(d.tf) ? d.tf : []) {
    if (isObj(q) && (typeof q.from !== "string" || typeof q.set !== "string" || !q.set.startsWith("T"))) errors.push(`${q.id}: 正誤カードには from と T の set が必要です`);
  }

  const referenced = referencedImages({ questions: dataset.questions, stems: d.stems });
  const images = {};
  const dropped = [];
  const failed = new Set();
  let total = 0;
  for (const [src, img] of Object.entries(pack.images)) {
    if (!referenced.has(src)) {
      dropped.push(src);
      continue;
    }
    if (!FIG_SRC_RE.test(src) || !isObj(img) || typeof img.type !== "string" || typeof img.b64 !== "string") {
      errors.push(`図の形が違います: ${src.slice(0, 80)}`);
      failed.add(src);
      continue;
    }
    let bytes;
    try {
      bytes = fromBase64(img.b64);
    } catch {
      errors.push(`図の Base64 が壊れています: ${src}`);
      failed.add(src);
      continue;
    }
    const e = checkImage(img.type, bytes);
    if (e) errors.push(`${src}: ${e}`);
    total += bytes.length;
    images[src] = { type: img.type, bytes };
  }
  if (total > IMAGES_TOTAL_MAX_BYTES) errors.push(`図の合計が大きすぎます（${total} バイト。上限 ${IMAGES_TOTAL_MAX_BYTES}）`);
  for (const src of referenced) if (!Object.hasOwn(images, src) && !failed.has(src)) errors.push(`図がパックに入っていません: ${src}`);

  if (errors.length) return { ok: false, errors };
  const meta = { appId: pack.appId, packId: String(pack.packId ?? ""), builtAt: String(pack.builtAt ?? ""), sha256: pack.sha256 };
  // 知っている項目だけで各レコードを組み立て直す（未知の項目を端末に保存しない・型の揃わない値を描画に渡さない）
  // tags は "__proto__" のようなキーでも安全に引けるよう、prototype の無いオブジェクトに作り直す
  const tags = Object.create(null);
  for (const [k, ids] of Object.entries(d.tags ?? {})) tags[k] = [...ids];
  const data = {
    questions: d.questions.map(pickQuestion),
    tf: (d.tf ?? []).map(pickQuestion),
    stems: (d.stems ?? []).map((s) => ({ id: s.id, text: s.text, ...(s.figures ? { figures: s.figures.map(pickFigure) } : {}) })),
    sets: d.sets.map((s) => ({ id: s.id, label: str(s.label), order: typeof s.order === "number" ? s.order : 0 })),
    categories: {
      groups: (d.categories.groups ?? []).map((g) => ({ id: str(g.id), label: str(g.label) })),
      categories: (d.categories.categories ?? []).map((c) => ({ id: c.id, label: c.label, ...(c.group != null ? { group: str(c.group) } : {}) })),
      glossaryCategories: (d.categories.glossaryCategories ?? []).map((c) => ({ id: str(c.id), label: str(c.label) })),
    },
    glossary: (d.glossary ?? []).map((g) => pick(g, ["id", "term", "reading", "full", "meaning", "tips", "category", "freq"])),
    tags,
  };
  return { ok: true, meta, data, images, dropped };
}
const str = (v) => (typeof v === "string" ? v : v == null ? "" : String(v));
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
const pickFigure = (f) => ({ key: f.key, src: f.src, alt: f.alt });
const SOURCE_KEYS = ["exam", "session", "part", "no", "edition", "note"];
/** 問題・正誤カードを決まった項目だけで組み立て直す。出典の文字の項目は文字列にそろえる */
function pickQuestion(q) {
  const out = pick(q, ["id", "set", "kind", "skill", "category", "stem", "question", "choiceCols", "choices", "shuffle", "tf", "tfContext", "from"]);
  // answer：数値入力は決まった項目だけ、複数選択は配列を写す（形は validateDataset が確かめ済み）
  const a = q.answer;
  out.answer = Array.isArray(a) ? [...a] : isObj(a) ? pick(a, ["value", "tol", "rtol", "unit"]) : a;
  out.explanation = { lead: q.explanation.lead, ...(Array.isArray(q.explanation.choices) ? { choices: [...q.explanation.choices] } : {}) };
  if (q.figures) out.figures = q.figures.map(pickFigure);
  const s = q.source;
  out.source = { modified: s.modified === true };
  for (const k of SOURCE_KEYS) if (s[k] != null) out.source[k] = str(s[k]);
  return out;
}
const isTags = (v) => isObj(v) && Object.values(v).every((ids) => Array.isArray(ids) && ids.every((id) => typeof id === "string"));


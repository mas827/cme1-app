// 問題データの検証（設計書 §11.1）。validate.mjs とデータパックの取込み（§5.4）で共用する
// ファイルの実在・解答キー・fix_log など端末で見られないものは tools/checks/ に置く
// KaTeX の構文検査は options.texCheck(tex) → エラー文 | null を渡したときだけ行う（Node 側から注入）
import { KIND_NAMES } from "./answer.js";
import { LABEL_SETS } from "./labels.js";
import { dupKey } from "./normalize.js";
import { mathSegments, parseBlocks, parseInline, references } from "./richtext.js";

export const ID_RE = /^[0-9A-Z]{2,8}-\d{2,3}(-\d{1,2})?$/;
export const SET_RE = /^[0-9A-Z]{2,8}$/;
export const CATEGORY_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const GLOSSARY_ID_RE = /^G\d{3,4}$/;
export const APP_ID_RE = /^[a-z0-9]{2,8}$/;
export const FIG_SRC_RE = /^images\/[A-Za-z0-9][A-Za-z0-9._-]*\.(png|jpe?g|webp)$/;
export const KINDS = KIND_NAMES; // 出題形式（設計書 §3.3・core/logic/answer.js）
export const SKILLS = ["recall", "concept", "calc"]; // 要件 E10

const CONTROL_RE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const FOREIGN_RE = /[Ѐ-ӿᄀ-ᇿ㄰-㆏가-힯]/; // キリル文字・ハングル
const KANA_LABEL_RE = /(^|[^゠-ヿ])([アイウエオカキクケコ])(?![゠-ヿ])/;
// 表を指す言い方（「表記」「代表」「発表」は拾わない）
const TABLE_MENTION_RE = /(次|下|上|以下|左|右|この)の表|[次下上前後]表|表\s*[0-9０-９]|表(に|の)(示す|ように|とおり)|表(を|から|より|中|で)/;
const LEADING_LABEL_RE = /^\s*([アイウエオカキクケコ]|[a-j]|\d{1,2}|[①-⑩])\s*[．.、:：)）]/;

/**
 * @param data {questions, stems, sets, categories, glossary}
 * @param config exam.config.json
 * @param options {texCheck?, publicSources?: string[] | null}
 *   publicSources を渡すと、それ以外の出典（source.exam）をエラーにする（アプリのリポジトリの data/ を検査するとき・要件 E8）
 * @returns {errors: string[], warnings: string[]}
 */
export function validateDataset(data, config = {}, options = {}) {
  const errors = [];
  const warnings = [];
  if (data === null || typeof data !== "object" || Array.isArray(data)) return { errors: ["データの形が違います（オブジェクトではありません）"], warnings };
  const err = (where, msg) => errors.push(`${where}: ${msg}`);
  const warn = (where, msg) => warnings.push(`${where}: ${msg}`);

  // 配列でない・要素がオブジェクトでないものはエラーにして除く（データパックは信頼できない入力なので、例外を出さずに errors で返す）
  const list = (v, name, optional = false) => {
    if (v == null && optional) return [];
    if (!Array.isArray(v)) {
      err(name, "配列ではありません");
      return [];
    }
    return v.filter((x, i) => isObj(x) || (err(name, `${i}番目の要素がオブジェクトではありません`), false));
  };
  const questions = list(data.questions, "questions.json");
  const stems = list(data.stems, "stems.json", true);
  const sets = list(data.sets, "sets.json");
  const glossary = list(data.glossary, "glossary.json", true);
  const vocab = isObj(data.categories) ? data.categories : (err("categories.json", "オブジェクトではありません"), {});
  const groups = list(vocab.groups, "categories.json の groups", true);
  const cats = list(vocab.categories, "categories.json の categories");
  const gCats = list(vocab.glossaryCategories, "categories.json の glossaryCategories", true);

  // --- 語彙 ---
  const groupIds = new Set(groups.map((g) => g.id));
  const catIds = new Set();
  for (const c of cats) {
    if (!CATEGORY_RE.test(c.id ?? "")) err("categories.json", `分野の id の形式が違います: ${c.id}`);
    if (catIds.has(c.id)) err("categories.json", `分野の id が重複しています: ${c.id}`);
    catIds.add(c.id);
    if (typeof c.label !== "string" || !c.label) err("categories.json", `分野 ${c.id} の label は文字列にしてください`);
    if (c.group != null && !groupIds.has(c.group)) err("categories.json", `分野 ${c.id} の group が groups にありません: ${c.group}`);
  }
  const setIds = new Set();
  for (const s of sets) {
    if (!SET_RE.test(s.id ?? "")) err("sets.json", `set の id の形式が違います: ${s.id}`);
    if (setIds.has(s.id)) err("sets.json", `set の id が重複しています: ${s.id}`);
    setIds.add(s.id);
  }
  const labels = config.labels ?? "kana";
  if (!LABEL_SETS[labels]) err("exam.config.json", `labels が未知の値です: ${labels}`);

  // --- 大問 ---
  const stemById = new Map();
  const stemFigKeys = new Map(); // 大問 id → 図の key の集合
  const stemFigUsed = new Map(); // 大問 id → 大問の本文・設問から参照された key
  for (const s of stems) {
    if (!/^[0-9A-Z]{2,8}-\d{2,3}$/.test(s.id ?? "")) err("stems.json", `大問の id の形式が違います: ${s.id}`);
    if (stemById.has(s.id)) err("stems.json", `大問の id が重複しています: ${s.id}`);
    stemById.set(s.id, s);
    const keys = figureKeys(s, `${s.id}`, err);
    stemFigKeys.set(s.id, keys);
    stemFigUsed.set(s.id, new Set());
    if (typeof s.text !== "string" || !s.text.trim()) err(`${s.id}`, "大問の text が空です");
    checkText(`${s.id}.text`, s.text, { err, warn, options });
    for (const k of references(s.text ?? "").figs) {
      if (!keys.has(k)) err(`${s.id}`, `text の [[fig:${k}]] が大問の figures にありません`);
      else stemFigUsed.get(s.id).add(k);
    }
  }

  // --- 問題 ---
  const seen = new Set();
  const digits = new Map(); // set → 番号の桁数
  const byDup = new Map();
  for (const q of questions) {
    const id = q?.id;
    const at = typeof id === "string" ? id : "(id なし)";
    if (!isObj(q)) {
      err(at, "レコードがオブジェクトではありません");
      continue;
    }
    if (!ID_RE.test(id ?? "")) err(at, "ID の形式が違います（{set}-{番号}[-{設問}]）");
    if (seen.has(id)) err(at, "ID が重複しています");
    seen.add(id);
    if (!setIds.has(q.set)) err(at, `set が sets.json にありません: ${q.set}`);
    if (typeof id === "string" && !id.startsWith(`${q.set}-`)) err(at, `ID が set（${q.set}-）で始まっていません`);
    const num = typeof id === "string" ? id.split("-")[1] : null;
    if (num) {
      if (digits.has(q.set) && digits.get(q.set) !== num.length) err(at, `set ${q.set} の番号の桁数がそろっていません`);
      else digits.set(q.set, num.length);
    }
    if (!KINDS.includes(q.kind)) err(at, `kind が未知の値です: ${q.kind}`);
    if (!SKILLS.includes(q.skill)) err(at, `skill は ${SKILLS.join("・")} のどれかにしてください`);
    if (!catIds.has(q.category)) err(at, `category が語彙にありません: ${q.category}`);
    if (q.stem != null && !stemById.has(q.stem)) err(at, `stem が stems.json にありません: ${q.stem}`);

    // 選択肢・解答（形式ごと）
    const numeric = q.kind === "numeric";
    const multi = q.kind === "multi";
    const choices = Array.isArray(q.choices) ? q.choices : [];
    if (numeric) {
      for (const f of ["choices", "choiceCols", "shuffle", "tf"]) if (q[f] != null) err(at, `数値入力の問題に ${f} は使えません`);
      const a = q.answer;
      const nonNeg = (v) => v == null || (typeof v === "number" && Number.isFinite(v) && v >= 0);
      if (!isObj(a) || typeof a.value !== "number" || !Number.isFinite(a.value)) err(at, "数値入力の answer は {value: 数値, tol?, rtol?, unit?} にしてください");
      else if (!nonNeg(a.tol) || !nonNeg(a.rtol)) err(at, "answer の tol・rtol は0以上の数値にしてください");
      else if (a.unit != null && typeof a.unit !== "string") err(at, "answer の unit は文字列にしてください");
      else if (a.tol == null && a.rtol == null && !Number.isInteger(a.value)) warn(at, "小数の答えに許容誤差（tol か rtol）がありません（丸め方で不正解になります）");
    } else if (!Array.isArray(q.choices) || choices.length < 2 || choices.length > 10) err(at, "選択肢は2〜10件にしてください");
    const cols = q.choiceCols;
    if (multi && cols != null) err(at, "複数選択の問題に choiceCols は使えません");
    else if (cols != null) {
      if (!Array.isArray(cols) || cols.length < 2) err(at, "choiceCols は2列以上の配列にしてください");
      else if (!cols.every((c) => typeof c === "string")) err(at, "choiceCols の見出しは文字列にしてください");
      else if (!choices.every((c) => Array.isArray(c) && c.length === cols.length)) err(at, "choiceCols と各選択肢の列数が合いません");
      else if (!choices.every((c) => c.every((cell) => typeof cell === "string"))) err(at, "表の選択肢のセルは文字列にしてください");
    } else if (!choices.every((c) => typeof c === "string")) {
      err(at, "選択肢は文字列にしてください（表の選択肢は choiceCols を使う）");
    }
    const inRange = (i) => Number.isInteger(i) && i >= 0 && i < choices.length;
    if (multi) {
      const a = q.answer;
      if (!Array.isArray(a) || a.length < 1 || a.length >= choices.length || !a.every(inRange) || new Set(a).size !== a.length) {
        err(at, "複数選択の answer は、正しい選択肢の番号（0始まり・重複なし・1つ以上で全部ではない）の配列にしてください");
      }
    } else if (!numeric && !inRange(q.answer)) err(at, "answer が範囲外です（0始まり）");
    const isAnswer = (i) => (multi ? Array.isArray(q.answer) && q.answer.includes(i) : i === q.answer);
    const hasEmpty = choices.some((c) => c === "");
    if (hasEmpty && q.shuffle !== false) err(at, "空の選択肢がある問題は shuffle: false にしてください");
    if (q.shuffle != null && typeof q.shuffle !== "boolean") err(at, "shuffle は true/false にしてください");

    // 解説
    const ex = q.explanation;
    if (!isObj(ex) || typeof ex.lead !== "string" || !ex.lead.trim()) err(at, "explanation.lead が空です");
    const exChoices = isObj(ex) && Array.isArray(ex.choices) ? ex.choices : null;
    if (numeric) {
      if (exChoices && exChoices.length) err(at, "数値入力の問題の解説は lead だけにしてください（explanation.choices は使わない）");
    } else if (!exChoices || exChoices.length !== choices.length) err(at, "explanation.choices の長さが choices と違います");
    else {
      exChoices.forEach((e, i) => {
        if (typeof e !== "string") err(at, `explanation.choices[${i}] が文字列ではありません`);
        else if (multi && !e.trim()) err(at, `複数選択の問題は、すべての選択肢に解説（なぜ正しいか／誤りか）が要ります：explanation.choices[${i}]`);
        else if (!multi && !isAnswer(i) && !e.trim()) err(at, `正解以外の解説 explanation.choices[${i}] が空です`);
        else if (!multi && isAnswer(i) && e.trim()) warn(at, `正解の explanation.choices[${i}] は画面に出ません（正解の説明は lead に書く）`);
        else if (LEADING_LABEL_RE.test(e)) warn(at, `explanation.choices[${i}] の先頭に記号を書いています（アプリが付ける）`);
      });
    }

    // 図
    const figKeys = figureKeys(q, at, err);
    const stemFigs = stemFigKeys.get(q.stem) ?? new Set();
    const used = new Set();
    const texts = [
      ["question", q.question],
      ...choices.flatMap((c, i) => (Array.isArray(c) ? c.map((x, j) => [`choices[${i}][${j}]`, x]) : [[`choices[${i}]`, c]])),
      ...(Array.isArray(cols) ? cols.map((c, i) => [`choiceCols[${i}]`, c]) : []),
      ["explanation.lead", ex?.lead],
      ...(exChoices ?? []).map((e, i) => [`explanation.choices[${i}]`, e]),
    ];
    if (typeof q.question !== "string" || !q.question.trim()) err(at, "question が空です");
    for (const [field, text] of texts) {
      if (typeof text !== "string") continue;
      const allowEmpty = field.startsWith("choices") || field.startsWith("explanation.choices");
      checkText(`${at}.${field}`, text, { err, warn, options, allowEmpty });
      const refs = references(text);
      for (const k of refs.figs) {
        if (figKeys.has(k)) used.add(k);
        else if (stemFigs.has(k)) stemFigUsed.get(q.stem).add(k);
        else err(at, `${field} の [[fig:${k}]] が figures にありません`);
      }
      for (const n of refs.choices) if (n >= choices.length) err(at, `${field} の [[c:${n}]] が選択肢の範囲外です`);
      if (labels === "kana" && q.shuffle !== false && (field === "question" || field.startsWith("explanation")) && KANA_LABEL_RE.test(stripMath(text))) {
        warn(at, `${field} に記号（ア〜コ）を直接書いています。[[c:N]] を使ってください`);
      }
    }
    for (const k of figKeys) if (!used.has(k)) err(at, `figures の ${k} が本文・選択肢・解説で参照されていません`);
    if (typeof q.question === "string" && TABLE_MENTION_RE.test(q.question) && figKeys.size === 0 && stemFigs.size === 0 && !parseBlocks(q.question).some((b) => b.type === "table") && cols == null) {
      warn(at, "本文が表に言及していますが、表も図もありません");
    }
    // 生成した正誤カード（from あり）は選択肢が「正しい／誤り」なので、文中の「誤り」などに当たる誤検知を避けて対象外にする
    if (q.from == null && typeof q.question === "string" && choices.length > 0 && choices.every((c) => typeof c === "string" && c.length >= 2 && q.question.includes(c))) {
      warn(at, "選択肢がすべて本文にも並んでいます（転記の重複の疑い）");
    }

    // 正誤カードの元（要件 E11・tools/derive_tf.mjs）
    if (q.tf != null) {
      if (!["true", "false"].includes(q.tf)) err(at, "tf は \"true\"（正しいものを選ぶ問題）か \"false\"（誤っているものを選ぶ問題）にしてください");
      if (multi && q.tf !== "true") err(at, "複数選択の問題の tf は \"true\"（answer が正しい記述）だけにしてください");
      if (typeof id === "string" && id.split("-").length > 2) err(at, "大問の設問には tf を付けられません");
      if (typeof q.set === "string" && !q.set.startsWith("C")) err(at, "tf は set が C で始まる問題（書籍の章）にだけ付けられます");
      if (cols != null || choices.some((c) => typeof c !== "string" || !c.trim() || /\[\[(c|fig):/.test(c))) {
        err(at, "tf を付ける問題の選択肢は、図・選択肢を参照しない文にしてください");
      }
      const reasons = [ex?.lead, ...(exChoices ?? [])];
      if (reasons.some((r) => typeof r === "string" && /\[\[(c|fig):/.test(r))) err(at, "tf を付ける問題の解説では [[c:N]]・[[fig:…]] を使わないでください（正誤カードでは参照先が無い）");
      if (q.tfContext != null && (typeof q.tfContext !== "string" || /\[\[(c|fig):/.test(q.tfContext))) err(at, "tfContext は参照を含まない文にしてください");
    }

    // 出典
    const src = q.source;
    if (!isObj(src) || !src.exam || !src.session || src.no == null || typeof src.modified !== "boolean") {
      err(at, "source に exam・session・no・modified（true/false）が必要です");
    } else if (options.publicSources && !options.publicSources.includes(src.exam)) {
      err(at, `出典「${src.exam}」はこのリポジトリの data/ に置けません（exam.config.json の publicSources・要件 E8）`);
    }

    const dupReady = numeric ? isObj(q.answer) : multi ? Array.isArray(q.answer) && q.answer.every(inRange) : inRange(q.answer);
    if ((numeric || choices.length >= 2) && dupReady) {
      const k = dupKey(q);
      if (!byDup.has(k)) byDup.set(k, []);
      byDup.get(k).push(q);
    }
  }
  for (const [id, keys] of stemFigKeys) {
    for (const k of keys) if (!stemFigUsed.get(id).has(k)) err(id, `大問の figures の ${k} が本文・設問で参照されていません`);
  }
  for (const group of byDup.values()) {
    const cats = new Set(group.map((q) => q.category));
    if (cats.size > 1) warn(group.map((q) => q.id).join("・"), "重複問題どうしで category が違います");
  }

  // --- 用語 ---
  const glossaryCats = new Set(gCats.map((c) => c.id));
  const gIds = new Set();
  const terms = new Set();
  for (const g of glossary) {
    const at = g.id ?? "(用語 id なし)";
    if (!GLOSSARY_ID_RE.test(g.id ?? "")) err(at, "用語の ID は G＋3〜4桁にしてください");
    if (gIds.has(g.id)) err(at, "用語の ID が重複しています");
    gIds.add(g.id);
    if (typeof g.term !== "string" || !g.term || typeof g.meaning !== "string" || !g.meaning) err(at, "term と meaning は必須の文字列です");
    for (const f of ["reading", "full", "tips", "category"]) if (g[f] != null && typeof g[f] !== "string") err(at, `${f} は文字列にしてください`);
    if (g.term && terms.has(g.term)) err(at, `用語が重複しています: ${g.term}`);
    terms.add(g.term);
    if (g.category != null && !glossaryCats.has(g.category)) err(at, `用語の category が glossaryCategories にありません: ${g.category}`);
    if (g.freq != null && ![1, 2, 3].includes(g.freq)) err(at, "freq は 1〜3 にしてください");
    for (const f of ["term", "reading", "full", "meaning", "tips"]) if (typeof g[f] === "string") checkText(`${at}.${f}`, g[f], { err, warn, options, allowEmpty: f !== "term" && f !== "meaning" });
  }

  // --- 設定 ---
  checkConfig(config, questions, catIds, { err, warn });

  return { errors, warnings };
}

function checkConfig(config, questions, catIds, { err, warn }) {
  const at = "exam.config.json";
  if (!APP_ID_RE.test(config.appId ?? "")) err(at, "appId は英小文字・数字2〜8字にしてください");
  if (!["bundled", "pack"].includes(config.dataSource)) err(at, "dataSource は bundled か pack にしてください");
  const bp = config.mock?.blueprint;
  if (bp != null) {
    if (!Array.isArray(bp)) err(at, "mock.blueprint は配列にしてください");
    else {
      const count = new Map();
      for (const q of questions) count.set(q.category, (count.get(q.category) ?? 0) + 1);
      for (const row of bp) {
        if (!Array.isArray(row) || row.length !== 2 || !Number.isInteger(row[1]) || row[1] < 1) {
          err(at, `mock.blueprint の行の形が違います: ${JSON.stringify(row)}`);
          continue;
        }
        const [cat, n] = row;
        if (!catIds.has(cat)) err(at, `mock.blueprint の分野が語彙にありません: ${cat}`);
        else if ((count.get(cat) ?? 0) < n) warn(at, `mock.blueprint の ${cat}（${n}問）に対して問題が ${count.get(cat) ?? 0} 問しかありません`);
      }
    }
  }
  const pr = config.passRule;
  if (pr != null) {
    const ok = isObj(pr) && isRate(pr.total) && isObj(pr.strong) && isRate(pr.strong.rate) && Number.isInteger(pr.strong.min) && Number.isInteger(pr.zeroMax);
    if (!ok) err(at, "passRule は {total, strong: {rate, min}, zeroMax} の形にしてください");
  }
}

/** 図の key の集合。src と key の形式も検査する */
function figureKeys(rec, at, err) {
  const keys = new Set();
  if (rec.figures == null) return keys;
  if (!Array.isArray(rec.figures)) {
    err(at, "figures は配列にしてください");
    return keys;
  }
  for (const f of rec.figures) {
    if (!isObj(f) || typeof f.key !== "string" || !/^[A-Za-z0-9_-]+$/.test(f.key)) err(at, `図の key の形式が違います: ${f?.key}`);
    else if (keys.has(f.key)) err(at, `図の key が重複しています: ${f.key}`);
    else keys.add(f.key);
    if (typeof f?.src !== "string" || !FIG_SRC_RE.test(f.src)) err(at, `図の src は images/ 配下の png・jpg・webp の文字列にしてください: ${f?.src}`);
    if (typeof f?.alt !== "string" || !f.alt) err(at, `図 ${f?.key} の alt は文字列で必須です`);
  }
  return keys;
}

/** 文字・数式・表の共通チェック */
function checkText(where, text, { err, warn, options, allowEmpty = false }) {
  if (typeof text !== "string") return;
  if (!allowEmpty && text.trim() === "") err(where, "空文字列です");
  if (CONTROL_RE.test(text)) err(where, "制御文字が含まれています");
  if (FOREIGN_RE.test(text)) err(where, "キリル文字かハングルが含まれています（OCR の誤認識の疑い）");
  const { tex, unbalanced } = mathSegments(text);
  if (unbalanced) err(where, "$ の対応が取れていません（文字のドルは \\$）");
  if (options.texCheck) {
    for (const t of tex) {
      const e = options.texCheck(t);
      if (e) err(where, `KaTeX の構文エラー: ${e}`);
    }
  }
  for (const b of parseBlocks(text)) {
    if (b.type === "para" && b.text.split("\n").some((l) => l.trim().startsWith("|"))) {
      err(where, "表が壊れています（| で始まる行の次に区切り行 |---| が必要）");
      break;
    }
    if (b.type === "table" && b.rows.some((r) => r.length !== b.header.length)) {
      warn(where, "表の行によって列の数が違います");
    }
  }
}

/** 数式を除いた文字の部分（\$ の扱いはアプリと同じ richtext の解析に任せる） */
const stripMath = (s) => parseInline(s).filter((t) => t.t === "text").map((t) => t.v).join(" ");
export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isRate = (v) => typeof v === "number" && v >= 0 && v <= 1;

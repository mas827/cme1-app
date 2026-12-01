// リッチテキストの字句解析（設計書 §8.1）。描画はしない（core/ui/RichText.jsx が担う）
// 記法：改行はそのまま／表（ヘッダ行＋区切り行）／$…$・行全体の $$…$$／\$／[[fig:key]]／[[c:N]]
// これ以外（HTML タグ・Markdown の強調やリンク）は文字として扱う

const SEP_CELL = /^\s*:?-{3,}:?\s*$/;
const FIG_LINE = /^\s*\[\[fig:([A-Za-z0-9_-]+)\]\]\s*$/;
const MATH_LINE = /^\s*\$\$((?:(?!\$\$).)+)\$\$\s*$/; // 行に $$…$$ が1つだけのとき

/** 表の1行をセルに分ける。$…$ の中の | と \| は区切りにしない */
export function splitRow(line) {
  let s = line.trim();
  if (s.startsWith("|")) s = s.slice(1);
  if (s.endsWith("|") && !s.endsWith("\\|")) s = s.slice(0, -1);
  const cells = [];
  let cur = "";
  let inMath = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\" && (s[i + 1] === "|" || s[i + 1] === "$")) {
      cur += c + s[i + 1];
      i++;
    } else if (c === "$") {
      inMath = !inMath;
      cur += c;
    } else if (c === "|" && !inMath) {
      cells.push(cur.trim());
      cur = "";
    } else {
      cur += c;
    }
  }
  cells.push(cur.trim());
  return cells;
}

function isSeparator(line) {
  if (!line || !line.includes("-")) return false;
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((c) => SEP_CELL.test(c));
}

function alignOf(cell) {
  const c = cell.trim();
  if (c.startsWith(":") && c.endsWith(":")) return "center";
  if (c.endsWith(":")) return "right";
  if (c.startsWith(":")) return "left";
  return null;
}

const isRowLine = (line) => line.trim().startsWith("|");

/**
 * ブロックに分ける
 * {type:"para", text} | {type:"table", header, align, rows} | {type:"math", tex} | {type:"figure", key}
 */
export function parseBlocks(text) {
  const lines = String(text ?? "").split("\n");
  const blocks = [];
  let para = [];
  const flush = () => {
    if (para.length) blocks.push({ type: "para", text: para.join("\n") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isRowLine(line) && isSeparator(lines[i + 1])) {
      flush();
      const header = splitRow(line);
      const align = splitRow(lines[i + 1]).map(alignOf);
      const rows = [];
      i += 2;
      while (i < lines.length && isRowLine(lines[i])) rows.push(splitRow(lines[i++]));
      i--;
      blocks.push({ type: "table", header, align, rows });
      continue;
    }
    const fig = FIG_LINE.exec(line);
    if (fig) {
      flush();
      blocks.push({ type: "figure", key: fig[1] });
      continue;
    }
    const math = MATH_LINE.exec(line);
    if (math) {
      flush();
      blocks.push({ type: "math", tex: math[1].trim() });
      continue;
    }
    para.push(line);
  }
  flush();
  return blocks;
}

/**
 * 文中の要素に分ける
 * {t:"text", v} | {t:"math", v} | {t:"fig", key} | {t:"choice", n}
 * 閉じていない $ は文字として残し、unbalanced: true を付ける
 */
export function parseInline(text) {
  const s = String(text ?? "");
  const tokens = [];
  let buf = "";
  let unbalanced = false;
  const pushText = () => {
    if (buf) tokens.push({ t: "text", v: buf });
    buf = "";
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === "\\" && s[i + 1] === "$") {
      buf += "$";
      i++;
      continue;
    }
    if (c === "$") {
      let j = i + 1;
      while (j < s.length && !(s[j] === "$" && s[j - 1] !== "\\")) j++;
      if (j >= s.length) {
        // 閉じない $ は文字として扱い、続き（[[fig]]・[[c]]・\$）は解析を続ける
        unbalanced = true;
        buf += "$";
        continue;
      }
      pushText();
      tokens.push({ t: "math", v: s.slice(i + 1, j) });
      i = j;
      continue;
    }
    if (c === "[" && s[i + 1] === "[") {
      const m = /^\[\[(fig|c):([A-Za-z0-9_-]+)\]\]/.exec(s.slice(i));
      if (m) {
        pushText();
        if (m[1] === "fig") tokens.push({ t: "fig", key: m[2] });
        else if (/^\d+$/.test(m[2])) tokens.push({ t: "choice", n: Number(m[2]) });
        else tokens.push({ t: "text", v: m[0] });
        i += m[0].length - 1;
        continue;
      }
    }
    buf += c;
  }
  pushText();
  if (unbalanced) tokens.unbalanced = true;
  return tokens;
}

/** 数式の一覧と、$ の対応が取れているか（validate・render_check 用） */
export function mathSegments(text) {
  const tex = [];
  let unbalanced = false;
  const visit = (t) => {
    const toks = parseInline(t);
    if (toks.unbalanced) unbalanced = true;
    for (const k of toks) if (k.t === "math") tex.push(k.v);
  };
  for (const b of parseBlocks(text)) {
    if (b.type === "math") tex.push(b.tex);
    else if (b.type === "para") visit(b.text);
    else if (b.type === "table") [b.header, ...b.rows].flat().forEach(visit);
  }
  return { tex, unbalanced };
}

/** 参照している図の key と選択肢の番号（validate 用） */
export function references(text) {
  const figs = new Set();
  const choices = new Set();
  const visit = (t) => {
    for (const k of parseInline(t)) {
      if (k.t === "fig") figs.add(k.key);
      if (k.t === "choice") choices.add(k.n);
    }
  };
  for (const b of parseBlocks(text)) {
    if (b.type === "figure") figs.add(b.key);
    else if (b.type === "para") visit(b.text);
    else if (b.type === "table") [b.header, ...b.rows].flat().forEach(visit);
  }
  return { figs: [...figs], choices: [...choices] };
}

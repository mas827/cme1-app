// fix_log.md の見出しの ID が存在するか（設計書 §11.1）。見出しは「## {ID} …」
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const HEADING_RE = /^#{2,3}\s+([0-9A-Z]{2,8}-\d{2,3}(?:-\d{1,2})?|G\d{3,4})\b/;

export function checkFixLog({ data, dir, base }) {
  const errors = [];
  const p = [path.join(dir, "fix_log.md"), path.join(base, "fix_log.md")].find((x) => existsSync(x));
  if (!p) return { errors, warnings: [] };
  const ids = new Set([...(data.questions ?? []), ...(data.stems ?? []), ...(data.glossary ?? [])].map((r) => r?.id));
  readFileSync(p, "utf8").split("\n").forEach((line, i) => {
    const m = HEADING_RE.exec(line);
    if (m && !ids.has(m[1])) errors.push(`fix_log.md:${i + 1}: 見出しの ID ${m[1]} がデータにありません`);
  });
  return { errors, warnings: [] };
}

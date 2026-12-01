// 図のファイルの実在と、参照されていない画像（設計書 §11.1）
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

export function checkFiles({ data, base }) {
  const errors = [];
  const warnings = [];
  const referenced = new Set();
  const recs = [...(data.questions ?? []), ...(data.stems ?? [])];
  for (const r of recs) {
    for (const f of Array.isArray(r?.figures) ? r.figures : []) {
      if (typeof f?.src !== "string") continue;
      referenced.add(f.src);
      if (!existsSync(path.join(base, f.src))) errors.push(`${r.id}: 図のファイルがありません: ${f.src}`);
    }
  }
  const imagesDir = path.join(base, "images");
  if (existsSync(imagesDir)) {
    for (const f of readdirSync(imagesDir)) {
      if (f.startsWith(".")) continue;
      if (!referenced.has(`images/${f}`)) warnings.push(`images/${f}: どの問題からも参照されていません`);
    }
  }
  return { errors, warnings };
}

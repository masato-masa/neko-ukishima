import { RULE_BY_ID, humanSolve, levelAllow, puzOf, type LevelDef } from '../src/logic.ts';

// 難しさの めやす（build-levels と audit が 共有）。 手筋の 使った 回数 × 重み（RULES の w）。重みで 足すだけ（条件では 縛らない）。
export function hardOf(def: LevelDef): number {
  const wi = Number(def.id.split('-')[0]) - 1;
  const li = Number(def.id.split('-')[1]) - 1;
  const hs = humanSolve(puzOf(def), levelAllow(wi, li));
  let s = 0;
  for (const [r, c] of Object.entries(hs.used)) s += (RULE_BY_ID[Number(r)]?.w ?? 1) * c;
  return s;
}

import { R } from '../src/logic.ts';

// 面の 設計図（build-levels と audit が 共有）。 1 ワールド = 5 面。
export interface Plan {
  sizes: number[]; // 盤の 大きさ（面ごと）
  need: Record<number, number>; // 面（0 始まり）→ その 面で なければ 解けない 手筋
  pNew: number; // しまの ならべ方: あたらしい 小さな 島を 作る 重み（大きいほど 小さな 島が ふえる）
  maxIsl: number; // 島の 大きさの 上限
  awa?: number[]; // あわの 数（面ごと）
  grass?: number[]; // くさの ヒントの 数の 上限（面ごと。抜ける だけ 抜く）
  hide?: number[]; // ？に する 島の 数（面ごと）
  ramp?: number[]; // 前の 面より どれだけ 難しく したいか（面ごと、重み。条件では ない）。急な 山を ならす
  oddsT?: number[]; // でたらめ成功率の ねらい（面ごと、log10。重み。なければ 面番号から 決める）
  K: number; // 候補を 集める 数
  tries: number; // 試す 回数の 上限
}
export const PLAN: Plan[] = [
  { sizes: [5, 5, 6, 6, 6], need: { 0: R.DONE }, pNew: 0.45, maxIsl: 5, ramp: [1, 1.4, 1.4, 1.4, 1.4], K: 100, tries: 300000 },
  { sizes: [5, 6, 6, 6, 6], need: { 0: R.SEP }, pNew: 0.5, maxIsl: 5, K: 100, tries: 300000 },
  { sizes: [6, 6, 7, 7, 7], need: { 0: R.BOX }, pNew: 0.45, maxIsl: 6, K: 100, tries: 400000 },
  { sizes: [6, 7, 7, 7, 8], need: { 0: R.UNREACH }, pNew: 0.4, maxIsl: 7, K: 100, tries: 500000 },
  { sizes: [7, 7, 8, 8, 8], need: { 0: R.LINK }, pNew: 0.4, maxIsl: 8, K: 100, tries: 600000 },
  { sizes: [8, 8, 8, 8, 9], need: { 0: R.AWA }, pNew: 0.35, maxIsl: 8, awa: [4, 4, 3, 3, 3], K: 100, tries: 600000 },
  { sizes: [8, 9, 9, 9, 9], need: { 0: R.GRASS }, pNew: 0.35, maxIsl: 9, awa: [2, 2, 2, 2, 2], grass: [8, 7, 6, 5, 4], K: 400, tries: 600000 },
  { sizes: [9, 9, 9, 9, 10], need: { 0: R.TOTAL, 3: R.TRY, 4: R.TRY }, pNew: 0.35, maxIsl: 10, awa: [2, 2, 2, 2, 2], grass: [8, 6, 5, 4, 4], hide: [1, 1, 2, 2, 2], ramp: [1, 1.2, 1.35, 1.4, 1.1], oddsT: [13.3, 13.8, 14.2, 14.8, 15.9], K: 400, tries: 600000 },
];

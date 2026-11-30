// 面を 作って src/levels.json に 書く。  npm run levels   （引数 1〜8: そのワールドだけ → scripts/lv-w<n>.tmp.json / combine: 合わせて levels.json）
// 面の番号（ワールド・面）→ 種 → 同じ 面。環境変数は 読まない（同じ コマンドで 同じ 面）。
// しまの ならべ方を 作り、数字の 位置を えらんで、その ワールドで 使える 手筋だけで 解ける ものを 集める。
// 手筋だけで 解けるので、解は かならず ひとつ（solveAll と audit の 実装 B で 確かめる）。
import { readFileSync, writeFileSync } from 'node:fs';
import { RULE_BY_ID, WORLD_TEXT, humanSolve, levelAllow, puzOf, randomLog10, solveAll, type LevelDef } from '../src/logic.ts';
import { hash2, mulberry32 } from '../src/rng.ts';
import { PLAN, type Plan } from './plan.ts';
import { hardOf } from './hard.ts';
import { makeLayout } from './gen-core.ts';

const SEED = 20261130;
const ODDS_W = 5; // 前の 面より でたらめ成功率が 下がる 分の 重み
const GROW = 1.12; // 同じ ワールドの 中で、前の 面より これだけ 難しく したい（重み。条件では ない）
const ODDS_T = (t: number): number => 1.2 + t * 0.38; // 面（0〜39）ごとの でたらめ成功率の ねらい（log10。重み。条件では ない）
const T_W = 0.8;

interface Cand {
  def: LevelDef;
  hard: number;
  odds: number;
  nGiv: number;
}
const why: Record<string, number> = {};
const no = (k: string): null => {
  why[k] = (why[k] ?? 0) + 1;
  return null;
};
const givCount = (d: LevelDef): number => [...d.giv].filter((c) => c === 'g').length;
const shuffle = <T>(a: T[], rnd: () => number): T[] => {
  for (let k = a.length - 1; k > 0; k--) {
    const q = Math.floor(rnd() * (k + 1));
    [a[k], a[q]] = [a[q]!, a[k]!];
  }
  return a;
};

function attempt(w: number, j: number, pl: Plan, rnd: () => number): Cand | null {
  const n = pl.sizes[j]!;
  const N = n * n;
  const allow = levelAllow(w, j);
  const L = makeLayout(n, rnd, pl.pNew, pl.maxIsl);
  if (!L) return no('layout');
  const sol = L.land.map((b) => (b ? '#' : '.')).join('');
  const landCount = L.land.filter(Boolean).length;
  const isl: number[][] = L.sizes.map(() => []);
  for (let i = 0; i < N; i++) if (L.isl[i]! >= 0) isl[L.isl[i]!]!.push(i);
  const clue = new Array<number>(N).fill(0);
  isl.forEach((cs, id) => {
    clue[cs[Math.floor(rnd() * cs.length)]!] = L.sizes[id]!;
  });
  const seaCells: number[] = [];
  for (let i = 0; i < N; i++) if (!L.land[i]) seaCells.push(i);
  const giv = new Array<string>(N).fill('.');
  const nAwa = pl.awa?.[j] ?? 0;
  shuffle(seaCells, rnd)
    .slice(0, nAwa)
    .forEach((i) => (giv[i] = 'a'));
  const hasG = pl.grass !== undefined;
  if (hasG) for (let i = 0; i < N; i++) if (L.land[i] && clue[i] === 0) giv[i] = 'g';
  const hide = pl.hide?.[j] ?? 0;
  let def: LevelDef = { id: `${w + 1}-${j + 1}`, n, sol, clue, giv: giv.join(''), total: pl.hide ? landCount : -1, use: [] };
  if (!humanSolve(puzOf(def), allow).solved) return no('full-unsolvable');
  // ？に する
  let hid = 0;
  if (hide > 0) {
    for (const id of shuffle(isl.map((_, k) => k), rnd)) {
      if (hid >= hide) break;
      const cell = def.clue.findIndex((k, i) => k > 0 && L.isl[i] === id);
      if (cell < 0 || L.sizes[id]! < 2) continue;
      const tr: LevelDef = { ...def, clue: def.clue.map((k, i) => (i === cell ? -1 : k)) };
      if (humanSolve(puzOf(tr), allow).solved) {
        def = tr;
        hid++;
      }
    }
    if (hid < hide) return no('hide');
  }
  // くさを ぬく
  if (hasG) {
    const gs: number[] = [];
    for (let i = 0; i < N; i++) if (def.giv[i] === 'g') gs.push(i);
    shuffle(gs, rnd);
    const target = pl.grass![j]!;
    void target;
    for (const i of gs) {
      if (givCount(def) <= target) break;
      const tr: LevelDef = { ...def, giv: def.giv.slice(0, i) + '.' + def.giv.slice(i + 1) };
      if (humanSolve(puzOf(tr), allow).solved) def = tr;
    }
  }
  if (hasG && givCount(def) > pl.grass![j]!) return no('grass');
  const p = puzOf(def);
  const hs = humanSolve(p, allow);
  if (!hs.solved) return no('unsolved');
  const need = pl.need[j];
  if (need !== undefined) {
    if ((hs.used[need] ?? 0) < 1 || humanSolve(p, allow, new Set([need])).solved) return no('need');
  }
  def = { ...def, use: Object.keys(hs.used).map(Number).sort((a, b) => a - b) };
  return { def, hard: hardOf(def), odds: randomLog10(p, def.sol), nGiv: givCount(def) };
}

const arg = process.argv[2] ?? '';
if (arg === 'combine') {
  const all = [1, 2, 3, 4, 5, 6, 7, 8].map((w) => JSON.parse(readFileSync(new URL(`./lv-w${w}.tmp.json`, import.meta.url), 'utf8')));
  writeFileSync(new URL('../src/levels.json', import.meta.url), JSON.stringify(all));
  console.log('combined');
  process.exit(0);
}
const out: { name: string; levels: LevelDef[] }[] = [];
const seen = new Set<string>();
const t00 = Date.now();
let prevWorldOdds = 0;
for (let w = 0; w < PLAN.length; w++) {
  if (/^[1-8]$/.test(arg) && Number(arg) !== w + 1) continue;
  const pl = PLAN[w]!;
  const levels: LevelDef[] = [];
  let prev = null as Cand | null;
  const picks: Cand[] = [];
  for (let j = 0; j < 5; j++) {
    const rnd = mulberry32(hash2(w * 10 + j + 1, SEED));
    const cands: Cand[] = [];
    let tries = 0;
    const t0 = Date.now();
    while (cands.length < pl.K && tries < pl.tries) {
      tries++;
      const a = attempt(w, j, pl, rnd);
      if (!a) continue;
      if (seen.has(a.def.sol)) continue;
      cands.push(a);
    }
    if (!cands.length) throw new Error(`W${w + 1}-${j + 1} が 作れない（n=${pl.sizes[j]}）${JSON.stringify(why)}`);
    const same: boolean = !!prev && prev.def.n === pl.sizes[j];
    const hmin = Math.min(...cands.map((c) => c.hard));
    const cost = (c: Cand): number => {
      const floor = (j === 0 ? ODDS_W * Math.max(0, prevWorldOdds - c.odds) : 0) + T_W * Math.abs(c.odds - (pl.oddsT?.[j] ?? ODDS_T(w * 5 + j))) + (j > 0 && !c.def.use.includes(pl.need[0]!) ? 1.5 : 0);
      const dg = Math.abs(givCount(c.def) - (pl.grass?.[j] ?? 0)) * 0.15;
      if (!prev) return floor + dg + 0.7 * Math.log(c.hard / hmin);
      const inv = ODDS_W * Math.max(0, prev.odds - c.odds);
      const drop = 4 * Math.max(0, Math.log(prev.hard / c.hard));
      const g = pl.ramp?.[j] ?? (same ? GROW : 1.2);
      const steep = 8 * Math.max(0, Math.log(c.hard / prev.hard) - Math.log(1.45)); // 急な 山（前の 面の 1.45 倍より 上）を 避ける（重み）
      return floor + dg + inv + drop + steep + 1.5 * Math.abs(Math.log(c.hard / (prev.hard * g)));
    };
    cands.sort((a, b) => cost(a) - cost(b));
    const pick = cands[0]!;
    seen.add(pick.def.sol);
    prev = pick;
    picks.push(pick);
    levels.push(pick.def);
    console.log(`${w + 1}-${j + 1} n=${pick.def.n} くさ=${pick.nGiv} 難=${pick.hard.toFixed(1)} 成功率=${pick.odds.toFixed(2)} 候補=${cands.length} 成功率の はば=${Math.min(...cands.map((c) => c.odds)).toFixed(1)}〜${Math.max(...cands.map((c) => c.odds)).toFixed(1)} tries=${tries} ${(Date.now() - t0) / 1000}s ${pick.def.use.map((r) => RULE_BY_ID[r]!.name).join(',')}`);
    const sols = solveAll(puzOf(pick.def), 2);
    if (sols.length !== 1 || sols[0] !== pick.def.sol) throw new Error(`解が ${sols.length} 個`);
  }
  prevWorldOdds = picks.reduce((a, c) => a + c.odds, 0) / picks.length;
  out.push({ name: WORLD_TEXT[w]!.name, levels });
  if (/^[1-8]$/.test(arg)) writeFileSync(new URL(`./lv-w${arg}.tmp.json`, import.meta.url), JSON.stringify(out[0]));
}
if (!/^[1-8]$/.test(arg)) writeFileSync(new URL('../src/levels.json', import.meta.url), JSON.stringify(out));
console.log('done', (Date.now() - t00) / 1000, 's', JSON.stringify(why));

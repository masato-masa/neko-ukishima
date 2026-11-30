// 監査（npm test）。実装 A（src/logic.ts: 手筋の推論 + 深さ優先）と、まったく別の 実装 B
// （この ファイル: マスを 左上から 順に しま / うみと きめて いく 全探索）が 一致することを 確かめる。
//   一致させるもの: 解の数（1）・解・でたらめ成功率（BigInt で 正確に 数える）
// そのうえで 面の 並び・各 ワールドの 手筋の 必須性・ヒント完走（途中・まちがいの あと）・まちがい検出を 測る。
import { readFileSync } from 'node:fs';
import { R, RULE_BY_ID, WORLD_TEXT, errorsOf, hintFor, humanSolve, isSolved, levelAllow, puzOf, randomLog10, solveAll, uiVal, type LevelDef } from '../src/logic.ts';
import { mulberry32 } from '../src/rng.ts';
import { PLAN } from './plan.ts';
import { hardOf } from './hard.ts';

const worlds = JSON.parse(readFileSync(new URL('../src/levels.json', import.meta.url), 'utf8')) as { name: string; levels: LevelDef[] }[];
const fails: string[] = [];
const ok = (cond: boolean, msg: string): void => {
  if (!cond) fails.push(msg);
};

// ====== 実装 B ======
/** 全部の 解（'#' / '.' の 文字列）。左上から 1 マスずつ きめ、その 場で 確かめられる 条件で 枝を 切る。 */
function solveB(d: LevelDef, limit = 3): string[] {
  const n = d.n;
  const N = n * n;
  const sumK = d.clue.reduce((a, k) => a + (k > 0 ? k : 0), 0);
  const L = d.total >= 0 ? d.total : sumK;
  const g = new Array<number>(N).fill(-1); // -1 まだ / 0 うみ / 1 しま
  const sols: string[] = [];
  let land = 0;
  let sea = 0;
  const at = (r: number, c: number): number => (r < 0 || c < 0 || r >= n || c >= n ? -2 : g[r * n + c]!);
  /** r 行目までに きまった マスの なかの しまの かたまり */
  const comp = (s: number, maxRow: number): { cells: number[]; clues: number; k: number; touchesLast: boolean } => {
    const seen = new Set<number>([s]);
    const st = [s];
    let clues = 0;
    let k = 0;
    let touch = false;
    while (st.length) {
      const c = st.pop()!;
      const r = Math.floor(c / n);
      if (r === maxRow) touch = true;
      if (d.clue[c] !== 0) {
        clues++;
        k = d.clue[c]!;
      }
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const rr = r + dr;
        const cc = (c % n) + dc;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n || rr > maxRow) continue;
        const y = rr * n + cc;
        if (g[y] === 1 && !seen.has(y)) {
          seen.add(y);
          st.push(y);
        }
      }
    }
    return { cells: [...seen], clues, k, touchesLast: touch };
  };
  const finalOk = (): boolean => {
    if (land !== L) return false;
    const seen = new Set<number>();
    for (let s = 0; s < N; s++) {
      if (g[s] !== 1 || seen.has(s)) continue;
      const cp = comp(s, n - 1);
      for (const x of cp.cells) seen.add(x);
      if (cp.clues !== 1) return false;
      if (cp.k > 0 && cp.cells.length !== cp.k) return false;
    }
    // うみの つながり
    const s0 = g.indexOf(0);
    if (s0 < 0) return false;
    const vis = new Set<number>([s0]);
    const st = [s0];
    while (st.length) {
      const c = st.pop()!;
      const r = Math.floor(c / n);
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const rr = r + dr;
        const cc = (c % n) + dc;
        if (rr < 0 || cc < 0 || rr >= n || cc >= n) continue;
        const y = rr * n + cc;
        if (g[y] === 0 && !vis.has(y)) {
          vis.add(y);
          st.push(y);
        }
      }
    }
    return vis.size === sea;
  };
  const rowEndOk = (r: number): boolean => {
    // 最後に きまった 行に ふれない しまは もう のびない → できあがって いなければ ならない
    const seen = new Set<number>();
    for (let s = 0; s <= r * n + n - 1; s++) {
      if (g[s] !== 1 || seen.has(s)) continue;
      const cp = comp(s, r);
      for (const x of cp.cells) seen.add(x);
      if (cp.touchesLast) continue;
      if (cp.clues !== 1) return false;
      if (cp.k > 0 && cp.cells.length !== cp.k) return false;
    }
    // うみ: 最後の 行に ふれない かたまりが あれば、それが うみの ぜんぶ
    const seenS = new Set<number>();
    for (let s = 0; s <= r * n + n - 1; s++) {
      if (g[s] !== 0 || seenS.has(s)) continue;
      const cells = [s];
      seenS.add(s);
      let touch = false;
      for (let h = 0; h < cells.length; h++) {
        const c = cells[h]!;
        const rr = Math.floor(c / n);
        if (rr === r) touch = true;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const r2 = rr + dr;
          const c2 = (c % n) + dc;
          if (r2 < 0 || c2 < 0 || r2 > r || c2 >= n) continue;
          const y = r2 * n + c2;
          if (g[y] === 0 && !seenS.has(y)) {
            seenS.add(y);
            cells.push(y);
          }
        }
      }
      if (!touch && cells.length !== N - L) return false;
    }
    return true;
  };
  const rec = (i: number): void => {
    if (sols.length >= limit) return;
    if (i === N) {
      if (finalOk()) sols.push(g.map((v) => (v === 1 ? '#' : '.')).join(''));
      return;
    }
    const r = Math.floor(i / n);
    const c = i % n;
    const mustLand = d.clue[i] !== 0 || d.giv[i] === 'g';
    const mustSea = d.giv[i] === 'a';
    for (const v of [1, 0]) {
      if (v === 1 && mustSea) continue;
      if (v === 0 && mustLand) continue;
      if (v === 1 && land + 1 > L) continue;
      if (v === 0 && sea + 1 > N - L) continue;
      if (v === 0 && at(r - 1, c) === 0 && at(r, c - 1) === 0 && at(r - 1, c - 1) === 0) continue;
      g[i] = v;
      if (v === 1) land++;
      else sea++;
      let good = true;
      if (v === 1) {
        const cp = comp(i, r);
        if (cp.clues > 1 || (cp.k > 0 && cp.cells.length > cp.k)) good = false;
      }
      if (good && c === n - 1 && !rowEndOk(r)) good = false;
      if (good) rec(i + 1);
      g[i] = -1;
      if (v === 1) land--;
      else sea--;
    }
  };
  rec(0);
  return sols;
}

/** B の でたらめ成功率: C(free, 正解の free の しま) を BigInt で 正確に 数えて 常用対数 */
function oddsB(d: LevelDef, sol: string): number {
  let free = 0;
  let land = 0;
  for (let i = 0; i < d.n * d.n; i++) {
    if (d.clue[i] !== 0 || d.giv[i] !== '.') continue;
    free++;
    if (sol[i] === '#') land++;
  }
  let num = 1n;
  for (let k = 0; k < land; k++) num = (num * BigInt(free - k)) / BigInt(k + 1);
  const s = num.toString();
  const lead = Number(s.slice(0, 15)) / 10 ** Math.min(14, s.length - 1);
  return s.length - 1 + Math.log10(lead);
}

// ====== 面の 検査 ======
const tbl: string[][] = [];
ok(worlds.length === 8, `ワールド数 ${worlds.length}`);
let total = 0;
const worldOdds: number[][] = [];
const hardRows: string[] = [];
let hintMax = 0;
let fallback = 0;
let mistakeRuns = 0;
let partialRuns = 0;
let falseAlarm = 0;
let falseTrials = 0;
let boxDetected = 0;
let boxTrials = 0;
let bigDetected = 0;
let bigTrials = 0;
let longText = 0;
const rnd = mulberry32(777);

worlds.forEach((w, wi) => {
  const pl = PLAN[wi]!;
  ok(w.levels.length === 5, `W${wi + 1} の 面数 ${w.levels.length}`);
  const odds: number[] = [];
  const kinds = WORLD_TEXT[wi]!.kinds;
  w.levels.forEach((l, li) => {
    total++;
    const id = `${wi + 1}-${li + 1}`;
    ok(l.id === id, `id ${l.id} != ${id}`);
    const n = l.n;
    const N = n * n;
    ok(n === pl.sizes[li], `${id} n=${n}`);
    ok(l.sol.length === N && l.giv.length === N && l.clue.length === N, `${id} 長さ`);
    const p = puzOf(l);
    // 正解を 独立に 確かめなおす: 2×2 の うみが ない・うみが つながる・しまごとに 数字ひとつ
    const sl = (r: number, c: number): boolean => r >= 0 && c >= 0 && r < n && c < n && l.sol[r * n + c] === '#';
    for (let r = 0; r + 1 < n; r++) for (let c = 0; c + 1 < n; c++) ok(sl(r, c) || sl(r + 1, c) || sl(r, c + 1) || sl(r + 1, c + 1), `${id} 正解に うみの 2×2`);
    let landN = 0;
    for (let i = 0; i < N; i++) if (l.sol[i] === '#') landN++;
    let hidden = 0;
    let nAwa = 0;
    let nGrass = 0;
    {
      const seen = new Set<number>();
      for (let s = 0; s < N; s++) {
        if (l.sol[s] !== '#' || seen.has(s)) continue;
        const cells = [s];
        seen.add(s);
        for (let h = 0; h < cells.length; h++) {
          const c = cells[h]!;
          for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
            const rr = Math.floor(c / n) + dr;
            const cc = (c % n) + dc;
            if (sl(rr, cc) && !seen.has(rr * n + cc)) {
              seen.add(rr * n + cc);
              cells.push(rr * n + cc);
            }
          }
        }
        const cl = cells.filter((x) => l.clue[x] !== 0);
        ok(cl.length === 1, `${id} しまに 数字が ${cl.length} 個`);
        if (cl.length === 1) {
          const k = l.clue[cl[0]!]!;
          ok(k === cells.length || k === -1, `${id} 数字 ${k} != 大きさ ${cells.length}`);
          if (k === -1) hidden++;
        }
      }
      const s0 = l.sol.indexOf('.');
      const vis = new Set<number>([s0]);
      const st = [s0];
      while (st.length) {
        const c = st.pop()!;
        for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const rr = Math.floor(c / n) + dr;
          const cc = (c % n) + dc;
          if (rr >= 0 && cc >= 0 && rr < n && cc < n && l.sol[rr * n + cc] === '.' && !vis.has(rr * n + cc)) {
            vis.add(rr * n + cc);
            st.push(rr * n + cc);
          }
        }
      }
      ok(vis.size === N - landN, `${id} 正解の うみが つながらない`);
    }
    for (let i = 0; i < N; i++) {
      ok(l.clue[i] === 0 || l.sol[i] === '#', `${id} 数字が うみの 上`);
      const ch = l.giv[i]!;
      if (ch === 'a') {
        nAwa++;
        ok(l.sol[i] === '.', `${id} あわが しまの 上`);
      } else if (ch === 'g') {
        nGrass++;
        ok(l.sol[i] === '#' && l.clue[i] === 0, `${id} くさの 位置`);
      } else ok(ch === '.', `${id} しるし ${ch}`);
    }
    ok(nAwa === 0 || kinds.includes('a'), `${id} まだ 出ない あわ`);
    ok(nAwa === (pl.awa?.[li] ?? 0), `${id} あわの 数 ${nAwa}`);
    ok(nGrass === 0 || kinds.includes('g'), `${id} まだ 出ない くさ`);
    ok(nGrass <= (pl.grass?.[li] ?? 0), `${id} くさの 数 ${nGrass}`);
    ok(hidden === 0 || kinds.includes('q'), `${id} まだ 出ない ？`);
    ok(hidden === (pl.hide?.[li] ?? 0), `${id} ？の 数 ${hidden}`);
    ok(l.total === (pl.hide ? landN : -1), `${id} ぜんぶの かず ${l.total}`);
    // A / B の 解
    const a = solveAll(p, 2);
    const b = solveB(l);
    ok(a.length === 1, `${id} A の 解の数 ${a.length}`);
    ok(b.length === 1, `${id} B の 解の数 ${b.length}`);
    ok(a[0] === l.sol && b[0] === l.sol, `${id} 解が 一致しない`);
    // でたらめ成功率
    const oa = randomLog10(p, l.sol);
    const ob = oddsB(l, b[0] ?? l.sol);
    ok(Math.abs(oa - ob) < 1e-6, `${id} でたらめ成功率 A=${oa} B=${ob}`);
    odds.push(oa);
    // 手筋: そのワールドで 使える 手筋だけで 解ける・必須性
    const allow = levelAllow(wi, li);
    const hs = humanSolve(p, allow);
    ok(hs.solved, `${id} 手筋だけで 解けない`);
    ok(JSON.stringify(Object.keys(hs.used).map(Number).sort((x, y) => x - y)) === JSON.stringify(l.use), `${id} use が 保存と ちがう`);
    const need = pl.need[li];
    if (need !== undefined) {
      ok((hs.used[need] ?? 0) >= 1, `${id} で ${RULE_BY_ID[need]!.name} を 使わない`);
      ok(!humanSolve(p, allow, new Set([need])).solved, `${id} は ${RULE_BY_ID[need]!.name} なしでも 解ける`);
    }
    for (const r of l.use) ok(((allow >> r) & 1) === 1, `${id} まだ 出ない 手筋 ${RULE_BY_ID[r]!.name} を 使う`);
    // ヒント: 最初から 手筋だけで 最後まで
    {
      const val = uiVal(p);
      let hints = 0;
      for (; hints < 400 && !isSolved(p, val); hints++) {
        const h = hintFor(p, val, l.sol, allow);
        if (h.kind !== 'move') {
          fails.push(`${id} ヒント ${h.kind}`);
          break;
        }
        if (h.rule < 0) fallback++;
        if (h.text.length + h.name.length > 90) longText++;
        ok(h.land.every((c) => l.sol[c] === '#' && val[c] !== 2) && h.sea.every((c) => l.sol[c] === '.' && val[c] !== 1), `${id} ヒントが 正解と ちがう`);
        for (const c of h.land) val[c] = 2;
        for (const c of h.sea) val[c] = 1;
      }
      ok(isSolved(p, val), `${id} ヒントで 完走できない`);
      hintMax = Math.max(hintMax, hints);
    }
    // ヒント: 途中の 正しい 状態 / まちがいの あと から
    for (let r = 0; r < 8; r++) {
      const val = uiVal(p);
      const partial = r % 2 === 0;
      for (let i = 0; i < N; i++) if (val[i] === 0 && rnd() < 0.3) val[i] = l.sol[i] === '#' ? 2 : 1;
      if (!partial) {
        for (let m = 0; m < 1 + Math.floor(rnd() * 3); m++) {
          const c = Math.floor(rnd() * N);
          if (l.clue[c] !== 0 || l.giv[c] !== '.') continue;
          val[c] = l.sol[c] === '#' ? 1 : 2;
        }
        mistakeRuns++;
      } else partialRuns++;
      let guard = 0;
      for (; guard < 400 && !isSolved(p, val); guard++) {
        const h = hintFor(p, val, l.sol, allow);
        if (h.kind === 'done') break;
        if (h.kind === 'mistake') {
          ok(!partial, `${id} 正しい 途中なのに まちがい と 言った`);
          for (const c of h.cells) val[c] = 0;
          continue;
        }
        if (h.rule < 0) fallback++;
        for (const c of h.land) val[c] = 2;
        for (const c of h.sea) val[c] = 1;
      }
      ok(isSolved(p, val), `${id} 途中 / まちがいの あとから 完走できない`);
    }
    // まちがい検出: 正解に 向かう 途中の 状態では 赤が 出ない
    for (let r = 0; r < 25; r++) {
      const val = uiVal(p);
      for (let i = 0; i < N; i++) if (val[i] === 0 && rnd() < 0.6) val[i] = l.sol[i] === '#' ? 2 : rnd() < 0.5 ? 1 : 0;
      falseTrials++;
      const e = errorsOf(p, val);
      if (e.cells.size || e.total) falseAlarm++;
    }
    // うみの 2×2 は 赤に なる
    for (let r = 0; r < 4; r++) {
      const val = new Int8Array(N);
      const rr = Math.floor(rnd() * (n - 1));
      const cc = Math.floor(rnd() * (n - 1));
      const cs = [rr * n + cc, rr * n + cc + 1, (rr + 1) * n + cc, (rr + 1) * n + cc + 1];
      for (const x of cs) val[x] = 1;
      boxTrials++;
      const e = errorsOf(p, val);
      if (cs.every((x) => e.cells.has(x))) boxDetected++;
    }
    // 数字より 大きい しまは 赤に なる
    for (let r = 0; r < 3; r++) {
      const c0 = p.clues.filter((c) => l.clue[c]! > 0 && l.clue[c]! < 4)[0];
      if (c0 === undefined) break;
      const val = new Int8Array(N);
      val[c0] = 2;
      let cur = [c0];
      const k = l.clue[c0]!;
      for (let step = 0; step < k; step++) {
        const x = cur[cur.length - 1]!;
        const nbs = [x + 1, x - 1, x + n, x - n].filter((y) => y >= 0 && y < N && val[y] === 0 && !(Math.abs((y % n) - (x % n)) > 1));
        if (!nbs.length) break;
        val[nbs[Math.floor(rnd() * nbs.length)]!] = 2;
        cur = [...cur, x];
      }
      bigTrials++;
      const e = errorsOf(p, val);
      let cnt = 0;
      for (const x of val) if (x === 2) cnt++;
      if (cnt > k ? e.cells.has(c0) : true) bigDetected++;
    }
  });
  for (let k = 1; k < odds.length; k++) ok(odds[k]! >= odds[k - 1]! - 0.5, `W${wi + 1}-${k + 1} でたらめ成功率が 前の 面より 下がった（${odds[k - 1]!.toFixed(2)} → ${odds[k]!.toFixed(2)}）`);
  worldOdds.push(odds);
  // 難しさの 山: どの 面も そのワールドの 最終面の 1.25 倍を こえない
  const hs = w.levels.map((l) => hardOf(l));
  hs.forEach((h, k) => {
    const l = w.levels[k]!;
    const pl2 = w.levels[k - 1];
    if (pl2 && pl2.n === l.n) ok(h >= hs[k - 1]! * 0.5, `${l.id} 難しさが 前の 面より 大きく 下がった（${hs[k - 1]!.toFixed(1)} → ${h.toFixed(1)}）`);
    ok(h <= hs[hs.length - 1]! * 1.25, `${l.id} 難しさが 最終面を こえる 山（${h.toFixed(1)} > 最終面 ${hs[hs.length - 1]!.toFixed(1)} × 1.25）`);
  });
  hardRows.push(`W${wi + 1}: ${hs.map((h) => h.toFixed(1)).join(' ')}`);
  tbl.push([`W${wi + 1} ${WORLD_TEXT[wi]!.name}`, w.levels.map((l) => l.n).join(','), w.levels.map((l) => l.clue.filter((k) => k !== 0).length).join(','), w.levels.map((l) => l.use.length).join(',')]);
});

// でたらめ成功率: ワールド順に 下がる（5 面の 平均 = 常用対数の 平均 が 上がる）
const meanLog = worldOdds.map((o) => o.reduce((x, y) => x + y, 0) / o.length);
for (let i = 1; i < meanLog.length; i++) ok(meanLog[i]! > meanLog[i - 1]!, `でたらめ成功率が W${i} → W${i + 1} で 下がらない（${meanLog[i - 1]!.toFixed(2)} → ${meanLog[i]!.toFixed(2)}）`);
ok(falseAlarm === 0, `正しい 途中の 状態で 赤が 出た ${falseAlarm} 回`);
ok(boxDetected === boxTrials, `うみの 2×2 を 赤に できない ${boxTrials - boxDetected}`);
ok(bigDetected === bigTrials, `大きすぎる しまを 赤に できない ${bigTrials - bigDetected}`);
ok(fallback === 0, `手筋で 進めず 正解から 教えた ヒント ${fallback} 回`);
ok(longText === 0, `ヒントの 文が 長すぎる ${longText} 回`);
ok(total === 40, `面の 数 ${total}`);
void R;

console.log('ワールド | 盤 | 数字の 数 | 使った 手筋の 数');
for (const r of tbl) console.log(r.join(' | '));
console.log('難しさ（重みつきの 手筋の 回数）:');
for (const r of hardRows) console.log('  ' + r);
console.log('でたらめ成功率（1 / 10^x の x, 5 面の 平均）:', meanLog.map((x) => x.toFixed(2)).join(' → '));
console.log(`ヒント完走 最大 ${hintMax} 回 / 途中 ${partialRuns} 回・まちがいの あと ${mistakeRuns} 回 / 手筋で 進めず ${fallback} / 偽の 赤 ${falseAlarm}/${falseTrials} / 2×2 検出 ${boxDetected}/${boxTrials} / 大きすぎ 検出 ${bigDetected}/${bigTrials}`);
if (fails.length) {
  console.log(`\n失敗 ${fails.length} 件`);
  for (const f of fails.slice(0, 40)) console.log(' ×', f);
  process.exit(1);
}
console.log('\nすべて OK');

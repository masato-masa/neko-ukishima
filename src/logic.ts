// ねこのうきしま（島づくりパズル系）の 論理。実装 A: 手筋ごとの 推論 + 深さ優先。
// 実装 B（マスを 順に きめる 全探索）は scripts/audit.ts にある。2 つが 解の数・解・でたらめ成功率で 一致することを 毎回 確かめる。
//
// 盤 n×n。各マスは 「しま（land）」か「うみ（sea）」。
//   ルール 1: 数字の マスは しまの 一部。しまの 大きさ = 数字。ひとつの しまに 数字は ひとつ（？ は 大きさが かくれた 数字）
//   ルール 2: しまと しまは たて・よこで ふれない
//   ルール 3: うみは ひとつに つながる
//   ルール 4: うみの 2×2 は ない
//   giv（ヒントの マス）: a あわ（うみ）/ g くさ（数字の ない しまの 一部）
// 状態: val[c] = 0（まだ）/ 1（うみ）/ 2（しま）。

export interface LevelDef {
  id: string; // '1-1'
  n: number;
  sol: string; // n*n 文字。'#' しま / '.' うみ
  clue: number[]; // n*n。0 = なし、k>0 = 大きさ k の 数字、-1 = ？（大きさが かくれた 数字）
  giv: string; // n*n 文字。'.' なし / 'a' あわ / 'g' くさ
  total: number; // しまの マスの ぜんぶの 数（わからない とき -1）
  use: number[]; // 解くのに つかった 手筋
}

export const R = { DONE: 0, EXTEND: 1, SEP: 2, BOX: 3, UNREACH: 4, LINK: 5, AWA: 6, GRASS: 7, TOTAL: 8, TRY: 9 } as const;
export interface RuleMeta {
  id: number;
  name: string;
  text: string;
  world: number; // 登場する ワールド（0 始まり）
  w: number; // 難しさの 重み
}
export const RULES: RuleMeta[] = [
  { id: R.DONE, name: 'できあがり', text: '数字と おなじ 大きさに なった 島の まわりは 海（ぜんぶ できたら のこりも 海）', world: 0, w: 0.4 },
  { id: R.EXTEND, name: 'のびる 先', text: '島が まだ 小さくて、のびられる マスが ひとつだけ → そこは 島', world: 0, w: 0.5 },
  { id: R.SEP, name: 'ふたつの 島の あいだ', text: 'ここを 島に すると ふたつの 島が くっつく（か 大きすぎる）→ 海', world: 1, w: 1.0 },
  { id: R.BOX, name: '2×2 は だめ', text: '海の 2×2 は できない。3 マスが 海なら、のこりは 島', world: 2, w: 1.5 },
  { id: R.UNREACH, name: 'とどかない', text: 'どの 島も とどかない マスは 海', world: 3, w: 2.2 },
  { id: R.LINK, name: '海を つなぐ', text: 'ここを 島に すると 海が とぎれる → 海', world: 4, w: 3 },
  { id: R.AWA, name: 'あわは 海', text: 'あわの マスは 海', world: 5, w: 0.2 },
  { id: R.GRASS, name: 'くさの のびる 先', text: '数字の ない 島の かたまりは どこかの 島に つながる。のびる 先が ひとつだけ → 島', world: 6, w: 1.6 },
  { id: R.TOTAL, name: 'ぜんぶの かず', text: '島の マスの ぜんぶの 数から、？の 島の 大きさや のこりが わかる', world: 7, w: 1.6 },
  { id: R.TRY, name: 'ためしてみる', text: 'ここを 島に（海に）すると 進めて 矛盾する → 反対が 正しい', world: 7, w: 3 },
];
export const RULE_BY_ID: Record<number, RuleMeta> = Object.fromEntries(RULES.map((r) => [r.id, r]));
const ORDER: number[] = [R.AWA, R.DONE, R.EXTEND, R.GRASS, R.SEP, R.BOX, R.TOTAL, R.UNREACH, R.LINK];
export function allowOf(w: number, tryOk = false): number {
  let m = 0;
  for (const r of RULES) if (r.world <= w && (r.id !== R.TRY || tryOk)) m |= 1 << r.id;
  return m;
}
/** 面（ワールド wi・面 li、どちらも 0 始まり）で 使える 手筋。ためしてみるは W8 の 4・5 面目だけ。 */
export const levelAllow = (wi: number, li: number): number => allowOf(wi, wi === 7 && li >= 3);
export const ALL_RULES = RULES.reduce((m, r) => m | (1 << r.id), 0);
const on = (allow: number, r: number): boolean => ((allow >> r) & 1) === 1;

export interface WorldText {
  name: string;
  teach: string;
  kinds: string; // 出てくる しるし（n 数字 / q ？ / a あわ / g くさ）
}
export const WORLD_TEXT: WorldText[] = [
  { name: 'しまと うみ', teach: '数字の 猫が いる 島は、その 数の 大きさ。できあがったら まわりは 海', kinds: 'n' },
  { name: 'ふたつの 島', teach: 'ふたつの 島に はさまれる マスは 海。島どうしは ふれない', kinds: 'n' },
  { name: 'すきまの 海', teach: '海の 2×2 は できない。3 マスが 海なら、のこりは 島', kinds: 'n' },
  { name: 'とどかない', teach: 'どの 島の 手も とどかない マスは 海', kinds: 'n' },
  { name: 'つながる 海', teach: '海は ひとつに つながる。島に すると 海が とぎれる マスは 海', kinds: 'n' },
  { name: 'あわの 海', teach: 'あわの マスは はじめから 海', kinds: 'na' },
  { name: 'くさの 島', teach: 'くさの マスは 島の 一部。数字の ない かたまりは どこかの 島に つながる', kinds: 'nag' },
  { name: 'かくれた 島', teach: '？の 島は 大きさが かくれている。島の マスの ぜんぶの 数から わかる', kinds: 'nagq' },
];

// ---------------------------------------------------------------- 盤の 下ごしらえ
export interface Puz {
  n: number;
  N: number;
  clue: number[];
  giv: string[];
  total: number;
  nb: Int16Array; // 上 下 左 右（なければ -1）
  clues: number[]; // 数字（？ も ふくむ）の マス
  sumK: number; // 数字の 大きさの 合計（？ は のぞく）
  nQ: number; // ？ の 数
  Q: number; // ？の 島の 大きさの 合計（total が わかる とき）。わからなければ -1
}
export function puzOf(def: LevelDef): Puz {
  const n = def.n;
  const N = n * n;
  const nb = new Int16Array(N * 4).fill(-1);
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const i = r * n + c;
      if (r > 0) nb[i * 4] = i - n;
      if (r < n - 1) nb[i * 4 + 1] = i + n;
      if (c > 0) nb[i * 4 + 2] = i - 1;
      if (c < n - 1) nb[i * 4 + 3] = i + 1;
    }
  const clues: number[] = [];
  let sumK = 0;
  let nQ = 0;
  def.clue.forEach((k, i) => {
    if (k !== 0) clues.push(i);
    if (k > 0) sumK += k;
    if (k < 0) nQ++;
  });
  return { n, N, clue: def.clue, giv: def.giv.split(''), total: def.total, nb, clues, sumK, nQ, Q: def.total >= 0 ? def.total - sumK : -1 };
}
export const isFixed = (p: Puz, i: number): boolean => p.clue[i] !== 0 || p.giv[i] !== '.';

/** 解く ときの はじまりの 状態。数字・くさ（しま）だけ 置く。あわは 手筋「あわは 海」で 海に する。 */
export function initVal(p: Puz): Int8Array {
  const v = new Int8Array(p.N);
  for (let i = 0; i < p.N; i++) if (p.clue[i] !== 0 || p.giv[i] === 'g') v[i] = 2;
  return v;
}
/** 画面の はじまりの 状態。あわは 海として 見せる。 */
export function uiVal(p: Puz): Int8Array {
  const v = initVal(p);
  for (let i = 0; i < p.N; i++) if (p.giv[i] === 'a') v[i] = 1;
  return v;
}

// ---------------------------------------------------------------- しまの かたまり
export interface Comp {
  cells: number[];
  clueCell: number; // 数字の マス（なければ -1）
  nClue: number;
  k: number; // 数字の 大きさ（0 = 数字なし、-1 = ？）
  size: number;
  unk: number[]; // となりの まだの マス（かさなりなし）
  target: number; // 大きさが きまって いるなら その 数、わからなければ -1
  maxSz: number; // 大きさの 上限
  done: boolean; // これ以上 のびない
}
export interface Info {
  cid: Int16Array; // しまの マス → 何番目の かたまりか（なければ -1）
  list: Comp[];
}
export function compsOf(p: Puz, val: ArrayLike<number>, allowTotal: boolean): Info {
  const N = p.N;
  const cid = new Int16Array(N).fill(-1);
  const list: Comp[] = [];
  const stamp = new Int32Array(N).fill(-1);
  for (let s = 0; s < N; s++) {
    if (val[s] !== 2 || cid[s]! >= 0) continue;
    const id = list.length;
    const cells = [s];
    cid[s] = id;
    let clueCell = -1;
    let nClue = 0;
    let k = 0;
    const unk: number[] = [];
    for (let h = 0; h < cells.length; h++) {
      const c = cells[h]!;
      if (p.clue[c] !== 0) {
        nClue++;
        if (clueCell < 0) {
          clueCell = c;
          k = p.clue[c]!;
        }
      }
      for (let d = 0; d < 4; d++) {
        const y = p.nb[c * 4 + d]!;
        if (y < 0) continue;
        if (val[y] === 2) {
          if (cid[y]! < 0) {
            cid[y] = id;
            cells.push(y);
          }
        } else if (val[y] === 0 && stamp[y] !== id) {
          stamp[y] = id;
          unk.push(y);
        }
      }
    }
    list.push({ cells, clueCell, nClue, k, size: cells.length, unk, target: k > 0 ? k : -1, maxSz: k > 0 ? k : 1e9, done: false });
  }
  // ？ の 島の 大きさ: ぜんぶの かずが わかる とき
  if (allowTotal && p.Q >= 0 && p.nQ > 0) {
    const qs = list.filter((c) => c.k < 0 && c.nClue === 1);
    const sumQ = qs.reduce((a, c) => a + c.size, 0);
    // まだ 数字が みつかって いない ？（かたまりが ない）は ありえない（？ の マスは しま）
    for (const c of qs) {
      c.maxSz = p.Q - (sumQ - c.size) - (p.nQ - qs.length);
      if (p.nQ === 1) c.target = p.Q;
    }
    if (qs.length === p.nQ && sumQ === p.Q) for (const c of qs) c.target = c.size;
  }
  for (const c of list) c.done = c.target > 0 && c.size === c.target;
  return { cid, list };
}

const seaConnected = (p: Puz, val: ArrayLike<number>): boolean => {
  // うみ（1）が ぜんぶ、うみ か まだ（0）の マスを たどって つながるか
  let s = -1;
  let cnt = 0;
  for (let i = 0; i < p.N; i++)
    if (val[i] === 1) {
      cnt++;
      if (s < 0) s = i;
    }
  if (s < 0) return true;
  const seen = new Uint8Array(p.N);
  const st = [s];
  seen[s] = 1;
  let got = 0;
  while (st.length) {
    const c = st.pop()!;
    if (val[c] === 1) got++;
    for (let d = 0; d < 4; d++) {
      const y = p.nb[c * 4 + d]!;
      if (y >= 0 && !seen[y] && val[y] !== 2) {
        seen[y] = 1;
        st.push(y);
      }
    }
  }
  return got === cnt;
};

/** しまに なれる マス（うみで ない マス）の つながり（region）ごとの 数字の 数・大きさ */
function regionsOf(p: Puz, val: ArrayLike<number>): { rid: Int16Array; size: number[]; clues: number[]; land: number[] } {
  const rid = new Int16Array(p.N).fill(-1);
  const size: number[] = [];
  const clues: number[] = [];
  const land: number[] = [];
  for (let s = 0; s < p.N; s++) {
    if (val[s] === 1 || rid[s]! >= 0) continue;
    const id = size.length;
    const st = [s];
    rid[s] = id;
    let sz = 0;
    let cl = 0;
    let ld = 0;
    while (st.length) {
      const c = st.pop()!;
      sz++;
      if (p.clue[c] !== 0) cl++;
      if (val[c] === 2) ld++;
      for (let d = 0; d < 4; d++) {
        const y = p.nb[c * 4 + d]!;
        if (y >= 0 && val[y] !== 1 && rid[y]! < 0) {
          rid[y] = id;
          st.push(y);
        }
      }
    }
    size.push(sz);
    clues.push(cl);
    land.push(ld);
  }
  return { rid, size, clues, land };
}

/** 矛盾（ルールに かならず 反する）か */
function contra(p: Puz, val: ArrayLike<number>, allowTotal: boolean): boolean {
  const n = p.n;
  for (let r = 0; r + 1 < n; r++)
    for (let c = 0; c + 1 < n; c++) {
      const i = r * n + c;
      if (val[i] === 1 && val[i + 1] === 1 && val[i + n] === 1 && val[i + n + 1] === 1) return true;
    }
  const { list } = compsOf(p, val, allowTotal);
  let land = 0;
  let unk = 0;
  for (let i = 0; i < p.N; i++) {
    if (val[i] === 2) land++;
    else if (val[i] === 0) unk++;
  }
  for (const c of list) {
    if (c.nClue > 1) return true;
    if (c.k > 0 && c.size > c.k) return true;
    if (c.nClue === 1 && c.size > c.maxSz) return true;
    if (c.unk.length === 0) {
      if (c.nClue === 0) return true;
      if (c.target > 0 && c.size !== c.target) return true;
    }
  }
  if (allowTotal && p.total >= 0 && (land > p.total || land + unk < p.total)) return true;
  if (!seaConnected(p, val)) return true;
  const reg = regionsOf(p, val);
  for (let g = 0; g < reg.size.length; g++) if (reg.clues[g] === 0 && reg.land[g]! > 0) return true;
  for (const c of p.clues) {
    if (p.clue[c]! > 0 && reg.size[reg.rid[c]!]! < p.clue[c]!) return true;
  }
  return false;
}

// ---------------------------------------------------------------- 手筋
export interface Inf {
  cell: number;
  v: 1 | 2;
  why: number[];
  text?: string;
  rule?: number;
}
export interface Step {
  rule: number;
  infs: Inf[];
}
type Out = Inf[];
export const CONTRA = 'contra' as const;
export type Found = Step | null | typeof CONTRA;

const unkCells = (p: Puz, val: ArrayLike<number>): number[] => {
  const o: number[] = [];
  for (let i = 0; i < p.N; i++) if (val[i] === 0) o.push(i);
  return o;
};
const clueOf = (c: Comp): number[] => (c.clueCell >= 0 ? [c.clueCell] : c.cells.slice(0, 1));

type Collect = (p: Puz, val: Int8Array, info: Info, out: Out, allowTotal: boolean) => void;
const COLLECT: Record<number, Collect> = {
  [R.AWA]: (p, val, _i, out) => {
    for (let i = 0; i < p.N; i++) if (p.giv[i] === 'a' && val[i] === 0) out.push({ cell: i, v: 1, why: [i], text: 'あわの マスは 海' });
  },
  [R.DONE]: (p, val, info, out) => {
    let all = info.list.length > 0 || p.clues.length === 0;
    let seenClue = 0;
    for (const c of info.list) {
      if (c.nClue === 0) {
        all = false;
        continue;
      }
      seenClue++;
      if (!c.done) all = false;
      else for (const u of c.unk) out.push({ cell: u, v: 1, why: c.cells.slice(), text: '数字と おなじ 大きさに なった 島の まわりは 海' });
    }
    if (all && seenClue === p.clues.length) {
      const wh = p.clues.slice(0, 3);
      for (const u of unkCells(p, val)) out.push({ cell: u, v: 1, why: wh, text: 'ぜんぶの 島が できあがった → のこりは 海' });
    }
  },
  [R.EXTEND]: (p, val, info, out) => {
    for (const c of info.list) {
      if (c.nClue !== 1 || c.target <= 0 || c.size >= c.target) continue;
      if (c.unk.length === 1) out.push({ cell: c.unk[0]!, v: 2, why: clueOf(c), text: `この 島は あと ${c.target - c.size} マス。のびられる 先が ここだけ` });
    }
  },
  [R.GRASS]: (p, val, info, out) => {
    for (const c of info.list) if (c.nClue === 0 && c.unk.length === 1) out.push({ cell: c.unk[0]!, v: 2, why: c.cells.slice(0, 2), text: '数字の ない 島の かたまりは のびて つながる。のびる 先が ここだけ' });
  },
  [R.SEP]: (p, val, info, out) => {
    for (const u of unkCells(p, val)) {
      const ids: number[] = [];
      for (let d = 0; d < 4; d++) {
        const y = p.nb[u * 4 + d]!;
        if (y >= 0 && val[y] === 2) {
          const id = info.cid[y]!;
          if (!ids.includes(id)) ids.push(id);
        }
      }
      if (ids.length === 0) continue;
      const cs = ids.map((id) => info.list[id]!);
      const withClue = cs.filter((c) => c.nClue > 0);
      if (withClue.length >= 2) {
        out.push({ cell: u, v: 1, why: withClue.slice(0, 2).map((c) => c.clueCell), text: 'ここを 島に すると ふたつの 数字の 島が くっつく → 海' });
        continue;
      }
      if (withClue.length === 1 && ids.length >= 1) {
        const w = withClue[0]!;
        const sum = 1 + cs.reduce((a, c) => a + c.size, 0);
        if (w.k > 0 && sum > w.k) out.push({ cell: u, v: 1, why: [w.clueCell, ...cs.filter((c) => c !== w).map((c) => c.cells[0]!)].slice(0, 3), text: `ここを 島に すると 大きすぎる（${w.k} を こえる）→ 海` });
      }
    }
  },
  [R.BOX]: (p, val, _i, out) => {
    const n = p.n;
    for (let r = 0; r + 1 < n; r++)
      for (let c = 0; c + 1 < n; c++) {
        const cs = [r * n + c, r * n + c + 1, (r + 1) * n + c, (r + 1) * n + c + 1];
        let sea = 0;
        let u = -1;
        for (const x of cs) {
          if (val[x] === 1) sea++;
          else if (val[x] === 0) u = x;
        }
        if (sea === 3 && u >= 0) out.push({ cell: u, v: 2, why: cs.filter((x) => x !== u), text: '海の 2×2 は できない → ここは 島' });
      }
  },
  [R.TOTAL]: (p, val, _i, out, allowTotal) => {
    if (!allowTotal || p.total < 0) return;
    let land = 0;
    const us = unkCells(p, val);
    for (let i = 0; i < p.N; i++) if (val[i] === 2) land++;
    if (!us.length) return;
    const wh = p.clues.slice(0, 3);
    if (land === p.total) for (const u of us) out.push({ cell: u, v: 1, why: wh, text: `島の マスが ぜんぶで ${p.total} そろった → のこりは 海` });
    else if (land + us.length === p.total) for (const u of us) out.push({ cell: u, v: 2, why: wh, text: `島の マスが ぜんぶで ${p.total}。のこりの マスが ちょうど ぜんぶ 島` });
  },
  [R.UNREACH]: (p, val, info, out) => {
    const N = p.N;
    const reach = new Uint8Array(N);
    const near: number[][] = [];
    for (let ci = 0; ci < info.list.length; ci++) {
      const c = info.list[ci]!;
      if (c.nClue !== 1 || c.done) continue;
      const rem = c.maxSz - c.size;
      if (rem <= 0) continue;
      const dist = new Int16Array(N).fill(-1);
      const q: number[] = [];
      for (const x of c.cells) {
        dist[x] = 0;
        q.push(x);
      }
      for (let h = 0; h < q.length; h++) {
        const x = q[h]!;
        if (dist[x]! >= rem) continue;
        for (let d = 0; d < 4; d++) {
          const y = p.nb[x * 4 + d]!;
          if (y < 0 || dist[y]! >= 0 || val[y] === 1) continue;
          if (val[y] === 2) {
            const o = info.cid[y]!;
            if (o !== ci && info.list[o]!.nClue > 0) continue; // ほかの 数字の 島
          } else {
            let touch = false; // ほかの 数字の 島に ふれる マスは はいれない
            for (let e = 0; e < 4; e++) {
              const z = p.nb[y * 4 + e]!;
              if (z >= 0 && val[z] === 2) {
                const o = info.cid[z]!;
                if (o !== ci && info.list[o]!.nClue > 0) touch = true;
              }
            }
            if (touch) continue;
          }
          dist[y] = dist[x]! + 1;
          q.push(y);
        }
      }
      for (let i = 0; i < N; i++) if (dist[i]! > 0 && val[i] === 0) reach[i] = 1;
      near.push([c.clueCell]);
    }
    const allClues = info.list.filter((c) => c.nClue === 1 && !c.done).map((c) => c.clueCell);
    for (let u = 0; u < N; u++) {
      if (val[u] !== 0 || reach[u]) continue;
      const ur = Math.floor(u / p.n);
      const uc = u % p.n;
      const wh = allClues
        .slice()
        .sort((a, b) => Math.abs(Math.floor(a / p.n) - ur) + Math.abs((a % p.n) - uc) - (Math.abs(Math.floor(b / p.n) - ur) + Math.abs((b % p.n) - uc)))
        .slice(0, 2);
      out.push({ cell: u, v: 1, why: wh.length ? wh : [u], text: 'どの 島の 手も ここまで とどかない → 海' });
    }
  },
  [R.LINK]: (p, val, _i, out) => {
    const sea: number[] = [];
    for (let i = 0; i < p.N; i++) if (val[i] === 1) sea.push(i);
    if (sea.length < 1) return;
    for (let u = 0; u < p.N; u++) {
      if (val[u] !== 0) continue;
      const seen = new Uint8Array(p.N);
      seen[u] = 1;
      const st = [sea[0]!];
      seen[sea[0]!] = 1;
      while (st.length) {
        const c = st.pop()!;
        for (let d = 0; d < 4; d++) {
          const y = p.nb[c * 4 + d]!;
          if (y >= 0 && !seen[y] && val[y] !== 2) {
            seen[y] = 1;
            st.push(y);
          }
        }
      }
      const lost = sea.filter((x) => !seen[x]);
      if (lost.length) out.push({ cell: u, v: 1, why: [sea[0]!, lost[0]!], text: 'ここを 島に すると 海が ふたつに わかれる → 海' });
    }
  },
};

/** 手筋 1 つぶん（そのときの 全部）を 見つける。状態が かわる ものだけ。矛盾を 見つけたら CONTRA。 */
export function findStep(p: Puz, val: Int8Array, allow: number): Found {
  const allowTotal = on(allow, R.TOTAL);
  const info = compsOf(p, val, allowTotal);
  for (const rule of ORDER) {
    if (!on(allow, rule)) continue;
    const raw: Out = [];
    COLLECT[rule]!(p, val, info, raw, allowTotal);
    if (!raw.length) continue;
    const seen = new Map<number, Inf>();
    const infs: Inf[] = [];
    for (const f of raw) {
      const cur = val[f.cell]!;
      if (cur !== 0) {
        if (cur !== f.v) return CONTRA;
        continue;
      }
      const prev = seen.get(f.cell);
      if (prev) {
        if (prev.v !== f.v) return CONTRA;
        continue;
      }
      seen.set(f.cell, f);
      infs.push(f);
    }
    if (infs.length) return { rule: infs[0]!.rule ?? rule, infs };
  }
  if (on(allow, R.TRY)) return tryStep(p, val, allow & ~(1 << R.TRY));
  return null;
}
function tryStep(p: Puz, val: Int8Array, allow: number): Found {
  // しまに なる / うみに なる 可能性の あるところから（数字の まわりを さきに）
  const us = unkCells(p, val);
  for (const i of us) {
    for (const v of [2, 1] as const) {
      const t = val.slice();
      t[i] = v;
      if (propagate(p, t, allow).contra) {
        const o: 1 | 2 = v === 2 ? 1 : 2;
        const word = v === 2 ? '島に' : '海に';
        return { rule: R.TRY, infs: [{ cell: i, v: o, why: [i], text: `ここを ${word} すると 進めて 矛盾する → ${o === 1 ? '海' : '島'}` }] };
      }
    }
  }
  return null;
}

export function applyStep(val: Int8Array, s: Step): void {
  for (const f of s.infs) val[f.cell] = f.v;
}

export function propagate(p: Puz, val: Int8Array, allow: number, trace?: Step[], onStep?: (s: Step) => boolean): { contra: boolean; used: Record<number, number> } {
  const used: Record<number, number> = {};
  const allowTotal = on(allow, R.TOTAL);
  for (let guard = 0; guard < 4000; guard++) {
    if (contra(p, val, allowTotal)) return { contra: true, used };
    const f = findStep(p, val, allow);
    if (f === null) break;
    if (f === CONTRA) return { contra: true, used };
    applyStep(val, f);
    used[f.rule] = (used[f.rule] ?? 0) + 1;
    trace?.push(f);
    if (onStep && onStep(f)) break;
  }
  return { contra: contra(p, val, allowTotal), used };
}

const decided = (p: Puz, val: ArrayLike<number>): boolean => {
  for (let i = 0; i < p.N; i++) if (val[i] === 0) return false;
  return true;
};

/** 手筋だけで（allow の 範囲で）最後まで 解けるか。used は 手筋ごとの 使った 回数 */
export function humanSolve(p: Puz, allow: number, disabled?: ReadonlySet<number>): { solved: boolean; used: Record<number, number>; val: Int8Array } {
  let a = allow;
  if (disabled) for (const r of disabled) a &= ~(1 << r);
  const val = initVal(p);
  const r = propagate(p, val, a);
  return { solved: !r.contra && decided(p, val) && validate(p, val), used: r.used, val };
}

// ---------------------------------------------------------------- 完成の 検算
/** 全体の 検算（実装 A 側）: val が 2 の マスを しま、それ以外を うみと みて、すべての 条件を みたすか */
export function validate(p: Puz, val: ArrayLike<number>): boolean {
  const n = p.n;
  const v = Int8Array.from({ length: p.N }, (_, i) => (val[i] === 2 ? 2 : 1));
  for (let i = 0; i < p.N; i++) {
    if (p.clue[i] !== 0 || p.giv[i] === 'g') if (v[i] !== 2) return false;
    if (p.giv[i] === 'a' && v[i] === 2) return false;
  }
  for (let r = 0; r + 1 < n; r++)
    for (let c = 0; c + 1 < n; c++) {
      const i = r * n + c;
      if (v[i] === 1 && v[i + 1] === 1 && v[i + n] === 1 && v[i + n + 1] === 1) return false;
    }
  const { list } = compsOf(p, v, false);
  let land = 0;
  for (const c of list) {
    if (c.nClue !== 1) return false;
    if (c.k > 0 && c.size !== c.k) return false;
    land += c.size;
  }
  if (p.total >= 0 && land !== p.total) return false;
  if (!seaConnected(p, v)) return false;
  let sea = 0;
  for (let i = 0; i < p.N; i++) if (v[i] === 1) sea++;
  return sea > 0;
}
export const isSolved = (p: Puz, val: ArrayLike<number>): boolean => validate(p, val);

/** 解を すべて（limit まで）。実装 A: 手筋の 伝播（ためしてみる 以外）+ 深さ優先。 */
export function solveAll(p: Puz, limit = 2): string[] {
  const sols: string[] = [];
  const allow = ALL_RULES & ~(1 << R.TRY);
  const rec = (val: Int8Array): void => {
    if (sols.length >= limit) return;
    if (propagate(p, val, allow).contra) return;
    let best = -1;
    let bu = 99;
    // のびる 先の すくない しまの まわりの マスから 分岐
    const info = compsOf(p, val, true);
    for (const c of info.list) {
      if (c.unk.length > 0 && c.unk.length < bu) {
        bu = c.unk.length;
        best = c.unk[0]!;
      }
    }
    if (best < 0) best = val.findIndex((x) => x === 0);
    if (best < 0) {
      if (validate(p, val)) sols.push(Array.from(val, (x) => (x === 2 ? '#' : '.')).join(''));
      return;
    }
    for (const x of [2, 1]) {
      const nx = val.slice();
      nx[best] = x;
      rec(nx);
    }
  };
  rec(initVal(p));
  return sols;
}

// ---------------------------------------------------------------- まちがい検出
export interface Errs {
  cells: Set<number>;
  total: boolean; // 島の マスが ぜんぶの 数を こえた
}
/** ルールに 反することが たしかな マスを 返す。正解に 向かう 途中の 状態では 何も 出さない（偽の 赤は 出さない）。 */
export function errorsOf(p: Puz, val: ArrayLike<number>): Errs {
  const n = p.n;
  const cells = new Set<number>();
  for (let r = 0; r + 1 < n; r++)
    for (let c = 0; c + 1 < n; c++) {
      const i = r * n + c;
      if (val[i] === 1 && val[i + 1] === 1 && val[i + n] === 1 && val[i + n + 1] === 1) for (const x of [i, i + 1, i + n, i + n + 1]) cells.add(x);
    }
  const { list } = compsOf(p, val, false);
  let land = 0;
  for (const c of list) {
    land += c.size;
    const bad = c.nClue > 1 || (c.k > 0 && c.size > c.k) || (c.unk.length === 0 && (c.nClue === 0 || (c.k > 0 && c.size !== c.k)));
    if (bad) for (const x of c.cells) cells.add(x);
  }
  // うみが ふたつ いじょうの かたまりに わかれて いる（まだの マスを とおっても つながらない）
  const seaIds = new Int16Array(p.N).fill(-1);
  const groups: number[][] = [];
  for (let s = 0; s < p.N; s++) {
    if (val[s] === 2 || seaIds[s]! >= 0) continue;
    const g: number[] = [];
    const st = [s];
    seaIds[s] = groups.length;
    while (st.length) {
      const c = st.pop()!;
      if (val[c] === 1) g.push(c);
      for (let d = 0; d < 4; d++) {
        const y = p.nb[c * 4 + d]!;
        if (y >= 0 && val[y] !== 2 && seaIds[y]! < 0) {
          seaIds[y] = groups.length;
          st.push(y);
        }
      }
    }
    groups.push(g);
  }
  const withSea = groups.filter((g) => g.length > 0);
  if (withSea.length > 1) {
    withSea.sort((a, b) => a.length - b.length);
    for (const g of withSea.slice(0, withSea.length - 1)) for (const x of g) cells.add(x);
  }
  // しまに なれる マスの つながりに 数字が ない / せまい
  const reg = regionsOf(p, val);
  for (let i = 0; i < p.N; i++) {
    if (val[i] !== 2) continue;
    const g = reg.rid[i]!;
    if (reg.clues[g] === 0) cells.add(i);
  }
  for (const c of p.clues) if (p.clue[c]! > 0 && reg.size[reg.rid[c]!]! < p.clue[c]!) cells.add(c);
  return { cells, total: p.total >= 0 && land > p.total };
}

// ---------------------------------------------------------------- ヒント
export type Hint =
  | { kind: 'done' }
  | { kind: 'mistake'; cells: number[]; text: string }
  | { kind: 'move'; rule: number; name: string; text: string; cells: number[]; land: number[]; sea: number[] };

/** val = 今の 盤（0 / 1 / 2）。sol = 正解（'#' / '.'）。 */
export function hintFor(p: Puz, val: Int8Array, sol: string, allow: number): Hint {
  const landOnly = Int8Array.from(val, (v) => (v === 2 ? 2 : 0));
  if (isSolved(p, landOnly)) return { kind: 'done' };
  const wrong: number[] = [];
  for (let i = 0; i < p.N; i++) if ((val[i] === 2 && sol[i] !== '#') || (val[i] === 1 && sol[i] === '#')) wrong.push(i);
  if (wrong.length) {
    const wl = wrong.filter((i) => val[i] === 2);
    return { kind: 'mistake', cells: wrong, text: wl.length ? 'ここの 島は ちがうみたい（オレンジの ところ）。けすか、もどして みて' : 'ここの 海は ちがうみたい。ここは 島だよ' };
  }
  const cur = val.slice();
  const f = findStep(p, cur, allow);
  if (f && f !== CONTRA) {
    const m = RULE_BY_ID[f.rule]!;
    const text = f.infs[0]!.text ?? m.text;
    const why = [...new Set(f.infs.flatMap((x) => x.why))];
    return {
      kind: 'move',
      rule: f.rule,
      name: m.name,
      text,
      cells: why,
      land: f.infs.filter((x) => x.v === 2).map((x) => x.cell),
      sea: f.infs.filter((x) => x.v === 1).map((x) => x.cell),
    };
  }
  // 手筋で 進めない とき（ふつうは 起きない）: 正解の 島を 1 つ 教える
  for (let i = 0; i < p.N; i++) if (sol[i] === '#' && val[i] !== 2) return { kind: 'move', rule: -1, name: 'ここは 島', text: 'ここは 島の 一部', cells: [], land: [i], sea: [] };
  return { kind: 'done' };
}

// ---------------------------------------------------------------- でたらめ成功率
const lgC = (n: number, k: number): number => {
  let s = 0;
  for (let i = 0; i < k; i++) s += Math.log10((n - i) / (i + 1));
  return s;
};
/** 数字・あわ・くさ以外の マス（free）から、正解と おなじ 数だけ しまの マスを でたらめに えらんで ぴったり あたる 確率の 常用対数の 符号を かえた もの（= log10 C(free, 正解の しまの free の 数)）。 */
export function randomLog10(p: Puz, sol: string): number {
  let free = 0;
  let land = 0;
  for (let i = 0; i < p.N; i++) {
    if (isFixed(p, i)) continue;
    free++;
    if (sol[i] === '#') land++;
  }
  return lgC(free, land);
}

// ---------------------------------------------------------------- 画面用の 小道具
/** できあがった 島の 数 と 数字の 数（？ は のぞく）。 */
export function islandProgress(p: Puz, val: ArrayLike<number>): { done: number; all: number; land: number } {
  const { list } = compsOf(p, val, false);
  let done = 0;
  let land = 0;
  for (const c of list) {
    land += c.size;
    if (c.nClue === 1 && c.k > 0 && c.size === c.k) done++;
  }
  return { done, all: p.clues.filter((c) => p.clue[c]! > 0).length, land };
}
/** いま できあがっている 数字の マス */
export function doneClues(p: Puz, val: ArrayLike<number>): Set<number> {
  const { list } = compsOf(p, val, false);
  const s = new Set<number>();
  for (const c of list) if (c.nClue === 1 && c.k > 0 && c.size === c.k) s.add(c.clueCell);
  return s;
}

/** 面の 説明（1 面目は ワールドの 説明、2〜5 面目は その 面で 使う いちばん あたらしい 手筋）。 */
export function tipFor(wi: number, li: number, use: number[]): string {
  if (li === 0) return WORLD_TEXT[wi]!.teach;
  const cand = use.filter((r) => r !== R.AWA && r !== R.DONE);
  if (!cand.length) return '';
  cand.sort((a, b) => RULE_BY_ID[b]!.world - RULE_BY_ID[a]!.world || b - a);
  return `手筋「${RULE_BY_ID[cand[0]!]!.name}」`;
}
export const WORLD_NAMES = WORLD_TEXT.map((w) => w.name);

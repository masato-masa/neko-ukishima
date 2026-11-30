// 面の もとに なる「しまの ならべ方」を 作る（build-levels と 試作が 共有）。
// うみ（ぜんぶ）から はじめて、2×2 の うみが のこる かぎり、そのなかの 1 マスを しまに かえる。
// しまに かえる とき うみが とぎれない・しま どうしが ふれない・大きすぎない ものだけ えらぶ。
export interface Layout {
  n: number;
  land: boolean[]; // n*n
  isl: Int16Array; // マス → しまの 番号（うみは -1）
  sizes: number[];
}

export function makeLayout(n: number, rnd: () => number, pNew: number, maxIsl: number): Layout | null {
  const N = n * n;
  const land = new Array<boolean>(N).fill(false);
  const isl = new Int16Array(N).fill(-1);
  const sizes: number[] = [];
  const nbOf = (i: number): number[] => {
    const r = Math.floor(i / n);
    const c = i % n;
    const o: number[] = [];
    if (r > 0) o.push(i - n);
    if (r < n - 1) o.push(i + n);
    if (c > 0) o.push(i - 1);
    if (c < n - 1) o.push(i + 1);
    return o;
  };
  const seaOk = (x: number): boolean => {
    // x を しまに した あとも うみが つながる
    let s = -1;
    let cnt = 0;
    for (let i = 0; i < N; i++)
      if (!land[i] && i !== x) {
        cnt++;
        if (s < 0) s = i;
      }
    if (s < 0) return false;
    const seen = new Uint8Array(N);
    const st = [s];
    seen[s] = 1;
    let got = 0;
    while (st.length) {
      const c = st.pop()!;
      got++;
      for (const y of nbOf(c)) if (!seen[y] && !land[y] && y !== x) {
        seen[y] = 1;
        st.push(y);
      }
    }
    return got === cnt;
  };
  for (let guard = 0; guard < 400; guard++) {
    const blocks: number[][] = [];
    for (let r = 0; r + 1 < n; r++)
      for (let c = 0; c + 1 < n; c++) {
        const i = r * n + c;
        if (!land[i] && !land[i + 1] && !land[i + n] && !land[i + n + 1]) blocks.push([i, i + 1, i + n, i + n + 1]);
      }
    if (!blocks.length) return { n, land, isl, sizes };
    const b = blocks[Math.floor(rnd() * blocks.length)]!;
    // 候補: このブロックの マス（や そのとなり）で しまに できる もの
    const cand: { x: number; to: number }[] = [];
    const pool = new Set<number>(b);
    if (rnd() < 0.5) for (const x of b) for (const y of nbOf(x)) pool.add(y);
    for (const x of pool) {
      if (land[x]) continue;
      const adj = new Set<number>();
      for (const y of nbOf(x)) if (land[y]) adj.add(isl[y]!);
      if (adj.size >= 2) continue;
      if (adj.size === 1) {
        const id = [...adj][0]!;
        if (sizes[id]! >= maxIsl) continue;
        cand.push({ x, to: id });
      } else cand.push({ x, to: -1 });
    }
    if (!cand.length) return null;
    // 新しい しま か のばす か
    const ext = cand.filter((c) => c.to >= 0);
    const nw = cand.filter((c) => c.to < 0);
    const order: { x: number; to: number }[] = [];
    const first = ext.length && (!nw.length || rnd() >= pNew) ? ext : nw.length ? nw : ext;
    const second = first === ext ? nw : ext;
    for (const grp of [first, second]) {
      const g = grp.slice();
      for (let k = g.length - 1; k > 0; k--) {
        const q = Math.floor(rnd() * (k + 1));
        [g[k], g[q]] = [g[q]!, g[k]!];
      }
      order.push(...g);
    }
    let done = false;
    for (const c of order) {
      if (!seaOk(c.x)) continue;
      land[c.x] = true;
      if (c.to < 0) {
        isl[c.x] = sizes.length;
        sizes.push(1);
      } else {
        isl[c.x] = c.to;
        sizes[c.to]!++;
      }
      done = true;
      break;
    }
    if (!done) return null;
  }
  return null;
}

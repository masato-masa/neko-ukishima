// タッチの 判定（画面に 依存しない 純粋な 部分）。game.ts と 測定（scripts/touch-sim.ts）が 同じ ものを 使う。
//   タップ: 動きが TAP_PX 以内で 何も 塗って いなければ、触って いる あいだの 重心の マスを 切りかえる（境界の すぐ 近くは えらばない）。
//   ドラッグ: DRAG_PX 以上 動いたら 塗りはじめる。はじめの 向き（たて か よこ）に 線を 固定して、横ぶれで となりの 行に はみださない。
//     イベントの 間の マスは 補間して 塗りのこしを なくす。はじめに 触った マスが すでに 今の ブラシと 同じなら「消す」、ちがえば「塗る」。
// ?old は FA-2 前の 方式（測定の「前」）。?naive を つけると 最初の 素朴な 方式（触った 瞬間に 切りかえ・ドラッグは 指の 下の マスを そのまま 塗る）。測定の「前」。
const q = typeof location === 'undefined' ? '' : location.search;
export const MODE: 'naive' | 'old' | 'new' = /[?&]naive\b/.test(q) ? 'naive' : /[?&]old\b/.test(q) ? 'old' : 'new';

export interface Tune {
  DRAG_PX: number; // これ以上 動いたら ドラッグ
  TAP_PX: number; // 何も 塗らずに これ以内なら タップ
  LOCK: boolean; // ドラッグを はじめの 向きの 線に 固定する
  CENTROID: boolean; // タップは 触っている あいだの 重心で えらぶ（false: 指を はなした 点）
  DEAD: number; // タップ位置が マスの ふちから この 割合（マス単位）より 近い ときは えらばない
  AVGLINE?: boolean; // ドラッグの 線（行・列）は 触りはじめから ドラッグが 始まるまでの 平均の 位置で えらぶ
  IMMEDIATE: boolean; // 触った 瞬間に 切りかえる（素朴）
}
export const TUNES: Record<string, Tune> = {
  naive: { DRAG_PX: 0, TAP_PX: 7, LOCK: false, CENTROID: false, DEAD: 0, IMMEDIATE: true },
  old: { DRAG_PX: 18, TAP_PX: 24, LOCK: true, CENTROID: true, DEAD: 0.06, IMMEDIATE: false },
  new: { DRAG_PX: 34, TAP_PX: 32, LOCK: true, CENTROID: true, DEAD: 0.04, AVGLINE: true, IMMEDIATE: false },
};

export interface Env {
  t: number; // 1 マスの px
  n: number; // 盤の 大きさ
  brush: 1 | 2; // 今の ブラシ（1 みず / 2 ふね）
  editable(i: number): boolean;
  get(i: number): number; // 0 まだ / 1 みず / 2 ふね
  /** マスを v（0 / 1 / 2）に する。変えたら 呼ばれる */
  set(i: number, v: number): void;
  tune?: Tune;
}

/** 点(x,y)（盤の 左上が 0,0）の マス。盤の 外は -1 */
export function cellAt(x: number, y: number, t: number, n: number): number {
  const c = Math.floor(x / t);
  const r = Math.floor(y / t);
  return c < 0 || r < 0 || c >= n || r >= n ? -1 : r * n + c;
}
/** マスの ふち（4 辺）までの いちばん 近い 距離（マス単位） */
export function edgeDist(x: number, y: number, t: number): number {
  const fx = (x / t) % 1;
  const fy = (y / t) % 1;
  const ax = Math.min(fx < 0 ? fx + 1 : fx, 1 - (fx < 0 ? fx + 1 : fx));
  const ay = Math.min(fy < 0 ? fy + 1 : fy, 1 - (fy < 0 ? fy + 1 : fy));
  return Math.min(ax, ay);
}

/** 指 1 本ぶんの 動き。 */
export class Stroke {
  changed = false;
  private env: Env;
  private tune: Tune;
  private x0: number;
  private y0: number;
  private px: number;
  private py: number;
  private sx: number;
  private sy: number;
  private cnt = 1;
  private far = 0;
  private dragging = false;
  private intent: 'paint' | 'erase' | null = null;
  private axis: 'h' | 'v' = 'h';
  private fixed = 0; // 固定した 行（よこ）/ 列（たて）
  private last = -1; // 線の 上の 最後の 位置
  constructor(env: Env, x: number, y: number) {
    this.env = env;
    this.tune = env.tune ?? TUNES[MODE]!;
    this.x0 = this.px = this.sx = x;
    this.y0 = this.py = this.sy = y;
    if (this.tune.IMMEDIATE) {
      const i = cellAt(x, y, env.t, env.n);
      if (i >= 0) {
        this.dragging = true;
        this.visit(i, true);
      }
    }
  }
  private visit(i: number, first = false): void {
    const e = this.env;
    if (!e.editable(i)) return;
    const cur = e.get(i);
    if (this.intent === null) {
      this.intent = cur === e.brush ? 'erase' : 'paint';
      if (first && this.tune.IMMEDIATE && cur !== 0 && cur !== e.brush) {
        e.set(i, e.brush);
        this.changed = true;
        return;
      }
    }
    if (this.intent === 'erase') {
      if (cur === e.brush) {
        e.set(i, 0);
        this.changed = true;
      }
    } else if (cur === 0) {
      e.set(i, e.brush);
      this.changed = true;
    }
  }
  private along(x: number, y: number): number {
    const { t, n } = this.env;
    const v = Math.floor((this.axis === 'h' ? x : y) / t);
    return Math.max(0, Math.min(n - 1, v));
  }
  private cellOn(k: number): number {
    return this.axis === 'h' ? this.fixed * this.env.n + k : k * this.env.n + this.fixed;
  }
  private paintTo(x: number, y: number): void {
    const { t, n } = this.env;
    if (!this.tune.LOCK) {
      const i = cellAt(x, y, t, n);
      if (i >= 0) this.visit(i);
      return;
    }
    const k = this.along(x, y);
    if (this.last < 0) {
      this.last = k;
      this.visit(this.cellOn(k));
      return;
    }
    const dir = k >= this.last ? 1 : -1;
    for (let c = this.last + dir; dir > 0 ? c <= k : c >= k; c += dir) this.visit(this.cellOn(c));
    this.last = k;
  }
  private beginDrag(x: number, y: number): void {
    const { t, n } = this.env;
    this.dragging = true;
    const dx = x - this.x0;
    const dy = y - this.y0;
    this.axis = Math.abs(dx) >= Math.abs(dy) ? 'h' : 'v';
    const s = cellAt(this.x0, this.y0, t, n);
    const sc = s >= 0 ? s : cellAt(Math.max(0, Math.min(n * t - 1, this.x0)), Math.max(0, Math.min(n * t - 1, this.y0)), t, n);
    this.fixed = this.axis === 'h' ? Math.floor(sc / n) : sc % n;
    if (this.tune.AVGLINE) {
      const m = (this.axis === 'h' ? this.sy : this.sx) / this.cnt;
      this.fixed = Math.max(0, Math.min(n - 1, Math.floor(m / t)));
    }
    this.last = -1;
    // はじめの マスから 今の 位置まで
    const k0 = this.axis === 'h' ? sc % n : Math.floor(sc / n);
    this.last = k0;
    this.visit(this.cellOn(k0));
    this.paintTo(x, y);
  }
  move(x: number, y: number): void {
    this.sx += x;
    this.sy += y;
    this.cnt++;
    this.far = Math.max(this.far, Math.hypot(x - this.x0, y - this.y0));
    if (this.tune.IMMEDIATE) {
      const dist = Math.hypot(x - this.px, y - this.py);
      const steps = Math.max(1, Math.ceil(dist / (this.env.t * 0.25)));
      for (let k = 1; k <= steps; k++) this.paintTo(this.px + ((x - this.px) * k) / steps, this.py + ((y - this.py) * k) / steps);
    } else if (this.dragging) this.paintTo(x, y);
    else if (this.far > this.tune.DRAG_PX) this.beginDrag(x, y);
    this.px = x;
    this.py = y;
  }
  /** 指を はなす。タップなら 切りかえる マス、そうでなければ -1 */
  up(x: number, y: number): number {
    this.move(x, y);
    if (this.tune.IMMEDIATE || this.dragging || this.changed || this.far > this.tune.TAP_PX) return -1;
    const { t, n } = this.env;
    const cx = this.tune.CENTROID ? this.sx / this.cnt : x;
    const cy = this.tune.CENTROID ? this.sy / this.cnt : y;
    const i = cellAt(cx, cy, t, n);
    if (i < 0 || !this.env.editable(i)) return -1;
    // ふちの すぐ そばは 迷う。ただし ふちの 向こうが さわれない マス（ヒント・盤の 外）なら 迷わない
    const D = this.tune.DEAD * t;
    const c = i % n;
    const r = Math.floor(i / n);
    const fx = cx - c * t;
    const fy = cy - r * t;
    const amb = (j: number): boolean => j >= 0 && this.env.editable(j);
    if (fx < D && c > 0 && amb(i - 1)) return -1;
    if (fx > t - D && c < n - 1 && amb(i + 1)) return -1;
    if (fy < D && r > 0 && amb(i - n)) return -1;
    if (fy > t - D && r < n - 1 && amb(i + n)) return -1;
    return i;
  }
}

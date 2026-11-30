// 絵はすべてコード製の SVG（画像ファイルは持たない）。
// しま = 草の 地面。つながった マスは ひとつの 島に 見える。数字の マスは 猫の 顔（おなかに 数字）。うみ = 波。あわ = 泡のある うみ。

export const INK = '#3b2a3c';
const CAT_COLORS = ['#fff6e6', '#f6c88a', '#e6e1ee', '#d9c2a3'];
const LAND = '#cfe8a6';
const LAND_EDGE = '#78a652';
const wrap = (w: number, h: number, body: string, cls = ''): string => `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true" class="${cls}">${body}</svg>`;

export interface Conn {
  u: boolean;
  d: boolean;
  l: boolean;
  r: boolean;
}
export const NO_CONN: Conn = { u: false, d: false, l: false, r: false };

/** 角丸の 四角（四隅の 半径が 別々） */
function rr(x0: number, y0: number, x1: number, y1: number, tl: number, tr: number, br: number, bl: number): string {
  return `M${x0 + tl} ${y0} H${x1 - tr} ${tr ? `A${tr} ${tr} 0 0 1 ${x1} ${y0 + tr}` : ''} V${y1 - br} ${br ? `A${br} ${br} 0 0 1 ${x1 - br} ${y1}` : ''} H${x0 + bl} ${bl ? `A${bl} ${bl} 0 0 1 ${x0} ${y1 - bl}` : ''} V${y0 + tl} ${tl ? `A${tl} ${tl} 0 0 1 ${x0 + tl} ${y0}` : ''} Z`;
}

/** しまの 1 マス（0,0 〜 t,t）。conn = つながって いる 向き。tuft = くさ（はじめから ある しま）。ふちの 線は つながって いない 辺だけ */
export function landCell(t: number, conn: Conn, tuft = false, bad = false): string {
  const m = t * 0.07;
  const ov = 0.6; // つなぎめの すきまを けす
  const x0 = conn.l ? 0 : m;
  const x1 = conn.r ? t : t - m;
  const y0 = conn.u ? 0 : m;
  const y1 = conn.d ? t : t - m;
  const R = t * 0.3;
  const tl = !conn.u && !conn.l ? R : 0;
  const tr = !conn.u && !conn.r ? R : 0;
  const br = !conn.d && !conn.r ? R : 0;
  const bl = !conn.d && !conn.l ? R : 0;
  const edge = bad ? '#c4553e' : LAND_EDGE;
  const sw = Math.max(1.2, t * 0.06);
  let o = `<path d="${rr(x0 - (conn.l ? ov : 0), y0 - (conn.u ? ov : 0), x1 + (conn.r ? ov : 0), y1 + (conn.d ? ov : 0), tl, tr, br, bl)}" fill="${bad ? '#f2c9b8' : LAND}" />`;
  let d = '';
  if (!conn.u) d += `M${x0 + tl} ${y0} H${x1 - tr} `;
  if (!conn.r) d += `M${x1} ${y0 + tr} V${y1 - br} `;
  if (!conn.d) d += `M${x1 - br} ${y1} H${x0 + bl} `;
  if (!conn.l) d += `M${x0} ${y1 - bl} V${y0 + tl} `;
  if (tl) d += `M${x0} ${y0 + tl} A${tl} ${tl} 0 0 1 ${x0 + tl} ${y0} `;
  if (tr) d += `M${x1 - tr} ${y0} A${tr} ${tr} 0 0 1 ${x1} ${y0 + tr} `;
  if (br) d += `M${x1} ${y1 - br} A${br} ${br} 0 0 1 ${x1 - br} ${y1} `;
  if (bl) d += `M${x0 + bl} ${y1} A${bl} ${bl} 0 0 1 ${x0} ${y1 - bl} `;
  o += `<path d="${d}" fill="none" stroke="${edge}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" />`;
  if (tuft) {
    const cx = t / 2;
    const by = t * 0.68;
    const w = Math.max(1.4, t * 0.07);
    o += `<path d="M${cx - t * 0.14} ${by} q${t * 0.02} ${-t * 0.2} ${-t * 0.06} ${-t * 0.28} M${cx} ${by} q0 ${-t * 0.26} 0 ${-t * 0.36} M${cx + t * 0.14} ${by} q${-t * 0.02} ${-t * 0.2} ${t * 0.06} ${-t * 0.28}" fill="none" stroke="#4f8a37" stroke-width="${w}" stroke-linecap="round" />`;
  }
  return o;
}

/** 猫の 顔の 数字（中心に 数字）。state: done = できあがり（金）/ over = 大きすぎ */
export function clueCat(t: number, label: string, variant: number, state: 'normal' | 'done' | 'over' = 'normal'): string {
  const col = state === 'done' ? '#ffe39a' : CAT_COLORS[variant % CAT_COLORS.length]!;
  const stroke = state === 'over' ? '#c4553e' : state === 'done' ? '#b98a1e' : '#7a6a58';
  const s = t * 0.37;
  const cx = t / 2;
  const cy = t * 0.55;
  const sw = Math.max(1, t * 0.05);
  let o = `<path d="M${cx - s * 0.98} ${cy - s * 0.1} L${cx - s * 0.86} ${cy - s * 1.2} L${cx - s * 0.1} ${cy - s * 0.78} Z M${cx + s * 0.98} ${cy - s * 0.1} L${cx + s * 0.86} ${cy - s * 1.2} L${cx + s * 0.1} ${cy - s * 0.78} Z" fill="${col}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" />`;
  o += `<circle cx="${cx}" cy="${cy}" r="${s}" fill="${col}" stroke="${stroke}" stroke-width="${sw}" />`;
  o += `<text x="${cx}" y="${cy + s * 0.06}" text-anchor="middle" dominant-baseline="central" font-size="${t * 0.5}" font-weight="800" fill="${state === 'over' ? '#c4553e' : INK}">${label}</text>`;
  return o;
}

export const waveCell = (t: number, color = '#6aa9cc'): string => {
  const a = t * 0.2;
  const y = t * 0.52;
  return `<path d="M${a} ${y} q${t * 0.15} ${-t * 0.16} ${t * 0.3} 0 t${t * 0.3} 0" fill="none" stroke="${color}" stroke-width="${Math.max(1.4, t * 0.08)}" stroke-linecap="round" />`;
};
/** あわ: 泡の ある うみ（はじめから 海と わかっている） */
export const awaCell = (t: number): string =>
  `<circle cx="${t * 0.34}" cy="${t * 0.6}" r="${t * 0.15}" fill="#fff" fill-opacity="0.75" stroke="#6aa9cc" stroke-width="${Math.max(1, t * 0.05)}" />` +
  `<circle cx="${t * 0.62}" cy="${t * 0.36}" r="${t * 0.1}" fill="#fff" fill-opacity="0.75" stroke="#6aa9cc" stroke-width="${Math.max(1, t * 0.05)}" />` +
  `<circle cx="${t * 0.68}" cy="${t * 0.68}" r="${t * 0.07}" fill="#fff" fill-opacity="0.75" stroke="#6aa9cc" stroke-width="${Math.max(1, t * 0.045)}" />`;

/** ヘルプ・凡例用の 絵（100×100 の 1 マス） */
export function pieceSvg(kind: string, cls = 'lg-svg'): string {
  const T = 100;
  let body = '';
  const bg = `<rect x="2" y="2" width="96" height="96" rx="16" fill="#f7f4ea" stroke="#d9d2bd" stroke-width="3" />`;
  const sea = `<rect x="2" y="2" width="96" height="96" rx="16" fill="#c3e6f4" stroke="#9fcbe0" stroke-width="3" />`;
  if (kind === 'sea') body = sea + waveCell(T);
  else if (kind === 'land') body = bg + landCell(T, NO_CONN);
  else if (kind === 'clue') body = bg + landCell(T, NO_CONN) + clueCat(T, '3', 0);
  else if (kind === 'q') body = bg + landCell(T, NO_CONN) + clueCat(T, '？', 1);
  else if (kind === 'awa') body = sea + awaCell(T);
  else if (kind === 'grass') body = bg + landCell(T, NO_CONN, true);
  return wrap(100, 100, body, cls);
}

/** あそびかた用: 4×4 の 小さな 例（3 の 島と 1 の 島） */
export function demoSvg(): string {
  const s = 26;
  const o0 = 10;
  const land: [number, number, Conn][] = [
    [0, 0, { ...NO_CONN, r: true }],
    [0, 1, { ...NO_CONN, l: true, d: true }],
    [1, 1, { ...NO_CONN, u: true }],
    [3, 3, NO_CONN],
  ];
  let o = `<rect x="2" y="2" width="116" height="116" rx="12" fill="#a9d3e6" />`;
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o += `<rect x="${o0 + c * s + 1}" y="${o0 + r * s + 1}" width="${s - 2}" height="${s - 2}" rx="5" fill="#c3e6f4" />`;
  for (const [r, c, cn] of land) o += `<g transform="translate(${o0 + c * s} ${o0 + r * s})">${landCell(s, cn)}</g>`;
  o += `<g transform="translate(${o0} ${o0})">${clueCat(s, '3', 0)}</g>`;
  o += `<g transform="translate(${o0 + 3 * s} ${o0 + 3 * s})">${clueCat(s, '1', 1)}</g>`;
  return `<svg viewBox="0 0 120 120" class="demo" aria-hidden="true">${o}</svg>`;
}

/** アプリアイコン: うみに うかぶ 猫の しま */
export function iconSvg(): string {
  let o = `<rect width="100" height="100" fill="#f6f5ef" />`;
  o += `<rect x="8" y="8" width="84" height="84" rx="18" fill="#cfe9f4" stroke="#9fcbe0" stroke-width="4" />`;
  o += `<path d="M14 80 q9 -8 18 0 t18 0 t18 0 t18 0" fill="none" stroke="#6aa9cc" stroke-width="4" stroke-linecap="round" />`;
  o += `<g transform="translate(16 18)">${landCell(34, { ...NO_CONN, r: true, d: true })}</g>`;
  o += `<g transform="translate(50 18)">${landCell(34, { ...NO_CONN, l: true })}</g>`;
  o += `<g transform="translate(16 52)">${landCell(34, { ...NO_CONN, u: true })}</g>`;
  o += `<g transform="translate(16 18)">${clueCat(34, '3', 0)}</g>`;
  o += `<g transform="translate(58 56)">${landCell(26, NO_CONN)}${clueCat(26, '1', 1)}</g>`;
  return o;
}

/** ホームの 絵: うみに うかぶ 猫の しま。ゆらゆら（CSS） */
export function heroHtml(): string {
  let o = `<rect x="6" y="6" width="288" height="288" rx="26" fill="#cfe9f4" stroke="#9fcbe0" stroke-width="6" />`;
  for (const y of [90, 160, 230, 280]) o += `<path d="M24 ${y} q18 -14 36 0 t36 0 t36 0 t36 0 t36 0 t36 0 t36 0 t36 0" fill="none" stroke="#a6d2e6" stroke-width="6" stroke-linecap="round" />`;
  const isle = (x: number, y: number, cells: [number, number][], label: string, s: number, delay: number, v: number): void => {
    const has = (r: number, c: number): boolean => cells.some(([a, b]) => a === r && b === c);
    let b = '';
    for (const [r, c] of cells) b += `<g transform="translate(${c * s} ${r * s})">${landCell(s, { u: has(r - 1, c), d: has(r + 1, c), l: has(r, c - 1), r: has(r, c + 1) })}</g>`;
    const [r0, c0] = cells[0]!;
    b += `<g transform="translate(${c0 * s} ${r0 * s})">${clueCat(s, label, v)}</g>`;
    o += `<g class="hero-tw" style="animation-delay:${delay}s"><g transform="translate(${x} ${y})">${b}</g></g>`;
  };
  isle(40, 40, [[0, 0], [0, 1], [1, 1]], '3', 54, 0, 0);
  isle(170, 130, [[0, 0], [0, 1]], '2', 54, 0.5, 1);
  isle(44, 190, [[0, 0]], '1', 54, 1, 2);
  isle(190, 220, [[0, 0]], '1', 44, 1.5, 3);
  return `<div class="hero" role="img" aria-label="うみに うかぶ 猫の しまの 絵"><svg class="hero-svg" viewBox="0 0 300 300">${o}</svg></div>`;
}

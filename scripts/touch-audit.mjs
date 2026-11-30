// 320px タッチの 誤爆を ブラウザで 測る（常設の 監査）。純粋な 判定の 大量測定は scripts/touch-sim.ts。
//   node scripts/touch-audit.mjs <url> [面] [回数]   例: node scripts/touch-audit.mjs http://localhost:5415 8-3 200
//   NAIVE=1 を つけると ?naive（最初の 素朴な 方式）を 測る。
// ぶれモデル（仮定）: 狙いの ずれ z0 ~ N(0, σ²)、そのあと 6 歩で AR(1)（ρ=0.8、定常 σ）に ゆれて 離す。
//   タップ: マスの まんなかを 狙って タップ → そのマスだけが しまに なったか
//   ドラッグ: 同じ 行の 4 マスを なぞる → ちょうど その 4 マスだけが しまに なったか
import { launch } from './pw.mjs';
import { readFileSync } from 'node:fs';
const [url = 'http://localhost:5415', id = '8-3', count = '200'] = process.argv.slice(2);
const SIGMAS = (process.env.SIGMAS ?? '5,7').split(',').map(Number);
const q = process.env.NAIVE ? 'naive&mute' : process.env.OLD ? 'old&mute' : 'mute';
const worlds = JSON.parse(readFileSync(new URL('../src/levels.json', import.meta.url), 'utf8'));
const lv = Object.fromEntries(worlds.flatMap((w) => w.levels.map((l) => [l.id, l])))[id];
const mulberry = (a) => () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

const b = await launch();
const ctx = await b.newContext({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const pg = await ctx.newPage();
await pg.goto(`${url}/?${q}#/`);
await pg.evaluate(() => { const d = {}; for (let w = 1; w <= 8; w++) for (let l = 1; l <= 5; l++) d[`${w}-${l}`] = { stars: 1 }; localStorage.setItem('ukishima:v1', JSON.stringify(d)); localStorage.removeItem('ukishima:save:v1'); });
await pg.goto(`${url}/?${q}#/play/${id}`);
await pg.reload();
await pg.waitForSelector('.board');
await pg.waitForTimeout(400);
const cdp = await ctx.newCDPSession(pg);
const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
const geo = await pg.evaluate(() => { const bd = document.querySelector('.board'), r = bd.getBoundingClientRect(); return { x: r.left + +bd.dataset.gx, y: r.top + +bd.dataset.gy, t: +bd.dataset.t, n: +bd.dataset.n }; });
const { n, t } = geo;
const free = (i) => lv.giv[i] === '.' && lv.clue[i] === 0;
const centre = (i) => [geo.x + ((i % n) + 0.5) * t, geo.y + (Math.floor(i / n) + 0.5) * t];
const state = () => pg.evaluate(() => ({ boat: [...document.querySelectorAll('[data-role=water]')].map((e) => +e.dataset.cell).sort((a, b) => a - b), water: [...document.querySelectorAll('[data-role=land]')].map((e) => +e.dataset.cell) }));
const undo = async () => { await pg.evaluate(() => { const e = document.querySelector('.undo-btn'); if (!e.disabled) e.click(); }); };
const gesture = async (pts, sigma, r) => {
  const rho = 0.8, k = Math.sqrt(1 - rho * rho);
  let zx = gauss(r) * sigma, zy = gauss(r) * sigma;
  await touch('touchStart', pts[0][0] + zx, pts[0][1] + zy);
  for (const [px, py] of pts.slice(1)) { zx = rho * zx + k * sigma * gauss(r); zy = rho * zy + k * sigma * gauss(r); await touch('touchMove', px + zx, py + zy); }
  await touch('touchEnd', 0, 0);
};
const out = { id, n, t, naive: !!process.env.NAIVE, tap: {}, drag: {} };
const cells = Array.from({ length: n * n }, (_, i) => i).filter(free);
for (const sigma of SIGMAS) {
  const r = mulberry(1234 + sigma);
  let ok = 0, wrong = 0, none = 0;
  const N = +count;
  for (let a = 0; a < N; a++) {
    const tg = cells[Math.floor(r() * cells.length)];
    const [mx, my] = centre(tg);
    await gesture([[mx, my], ...Array(6).fill([mx, my])], sigma, r);
    await pg.waitForTimeout(6);
    const s = await state();
    if (s.boat.length === 1 && s.boat[0] === tg && !s.water.length) ok++; else if (!s.boat.length && !s.water.length) none++; else wrong++;
    await undo();
    await pg.waitForTimeout(4);
  }
  out.tap[sigma] = { N, ok, wrong, none, okPct: +(100 * ok / N).toFixed(1), wrongPct: +(100 * wrong / N).toFixed(1), nonePct: +(100 * none / N).toFixed(1) };
}
const runs = [];
for (let r0 = 0; r0 < n; r0++) for (let c0 = 0; c0 + 3 < n; c0++) if ([0, 1, 2, 3].every((k) => free(r0 * n + c0 + k))) runs.push([r0, c0]);
for (const sigma of SIGMAS) {
  const r = mulberry(99 + sigma);
  let ok = 0, bad = 0;
  const N = +count;
  for (let a = 0; a < N; a++) {
    const [r0, c0] = runs[Math.floor(r() * runs.length)];
    const want = [0, 1, 2, 3].map((k) => r0 * n + c0 + k);
    const pa = centre(want[0]), pc = centre(want[3]);
    const pts = [];
    for (let k = 0; k <= 8; k++) pts.push([pa[0] + ((pc[0] - pa[0]) * k) / 8, pa[1] + ((pc[1] - pa[1]) * k) / 8]);
    await gesture(pts, sigma, r);
    await pg.waitForTimeout(6);
    const s = await state();
    if (JSON.stringify(s.boat) === JSON.stringify(want) && !s.water.length) ok++; else bad++;
    await undo();
    await pg.waitForTimeout(4);
  }
  out.drag[sigma] = { N, ok, bad, badPct: +(100 * bad / N).toFixed(1) };
}
console.log(JSON.stringify(out));
await b.close();

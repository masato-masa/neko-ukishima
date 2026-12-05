import { getLevel, nextLevelId, worldIndexOf, ALL_LEVELS } from '../../levels.ts';
import { R, WORLD_TEXT, compsOf, errorsOf, hintFor, islandProgress, isFixed, isSolved, levelAllow, puzOf, tipFor, uiVal, type Errs, type Hint } from '../../logic.ts';
import { NO_CONN, awaCell, clueCat, landCell, waveCell, type Conn } from '../art.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import { Stroke, type Env } from '../touch.ts';
import type { Deps } from '../types.ts';


/** 画面の見出し用: 全ステージを通した番号（1 始まり） */
const stageNo = (id: string): number => ALL_LEVELS.findIndex((l) => l.id === id) + 1;
const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const MAX_T = 64; // 1 マスの最大（px）
const MIN_T = 22;
const PAD = 2; // 盤の ふちの 余白（px）
const SVGNS = 'http://www.w3.org/2000/svg';
const HINT = '#ff9d2e';
export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const n = level.n;
  const wi = worldIndexOf(level.id);
  const li = Number(level.id.split('-')[1]) - 1;
  const next = nextLevelId(level.id);
  const noMotion = reduced();
  const P = puzOf(level);
  const allow = levelAllow(wi, li);
  const kinds = WORLD_TEXT[wi]!.kinds;

  // ---- 状態 ----
  let st = uiVal(P);
  let undoStack: Uint8Array[] = [];
  let stash: { cur: Uint8Array; undo: Uint8Array[] } | null = null;
  let cleared = false;
  let disposed = false;
  let hintsUsed = 0;
  let curHint: Hint | null = null;
  let hintStage = 1; // 1 = どの あたりか だけ、2 = 答えの マスまで
  let hintTimer = 0;
  let noteTimer = 0;
  let overlayTimer = 0;
  let t = 36;
  let brush: 1 | 2 = 1;
  let errs: Errs = { cells: new Set(), total: false };
  const saved = deps.store.progress(level.id);
  if (saved && saved.s.length === P.N) {
    for (let i = 0; i < P.N; i++) if (!isFixed(P, i) && P.giv[i] !== 'a') st[i] = Number(saved.s[i]);
    hintsUsed = saved.h;
  }
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number): void => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      if (!disposed) fn();
    }, ms);
    timers.add(id);
  };

  // ---- DOM ----
  root.innerHTML = `
    <div class="app game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="戻る">${iconBack()}</button></div>
          <h1 class="title">ステージ ${stageNo(level.id)}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar"><span class="stat prog" aria-label="島のようす"></span></div>
      </header>
      <div class="board-wrap"><div class="stage"><svg class="board" xmlns="${SVGNS}" role="img" aria-label="盤。マスをタップかなぞってしま・海をぬる"></svg></div><p class="msg" aria-live="polite"></p></div>
      <p class="sr-only" aria-live="polite"></p>
      <footer class="footer tools">
        <div class="mode" role="group" aria-label="ぬるもの">
          <button class="mode-btn" type="button" data-brush="1" aria-pressed="true">海</button>
          <button class="mode-btn" type="button" data-brush="2" aria-pressed="false">島</button>
        </div>
        <button class="tool undo-btn" type="button" aria-label="一つ戻す" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やり直し">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">全部の島ができあがった！</p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">次へ</button>
            <button class="sheet-btn quiet again-btn" type="button">もう一度</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(sel2: string): T => root.querySelector<T>(sel2)!;
  const wrap = q('.board-wrap');
  const stage = q('.stage');
  const board = root.querySelector<SVGSVGElement>('.board')!;
  const msgEl = q('.msg');
  const srEl = q('.sr-only');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  const progEl = q('.prog');
  if (!next) q('.next-btn').setAttribute('hidden', '');

  const mk = (tag: string, attrs: Record<string, string | number>, parent?: Element): SVGElement => {
    const e = document.createElementNS(SVGNS, tag);
    for (const [a, v] of Object.entries(attrs)) e.setAttribute(a, String(v));
    parent?.appendChild(e);
    return e;
  };
  // レイヤー: 床 → うみ → しま → まちがい → ヒント
  const gBg = mk('g', { class: 'l-bg' }, board);
  const gWater = mk('g', { class: 'l-water', 'pointer-events': 'none' }, board);
  const gLand = mk('g', { class: 'l-land', 'pointer-events': 'none' }, board);
  const gErr = mk('g', { class: 'l-err', 'pointer-events': 'none' }, board);
  const gHint = mk('g', { class: 'l-hint', 'pointer-events': 'none' }, board);
  const ox = (i: number): number => PAD + (i % n) * t;
  const oy = (i: number): number => PAD + Math.floor(i / n) * t;
  const landAt = (i: number): boolean => i >= 0 && st[i] === 2;
  const rad = (): number => Math.max(3, t * 0.14);

  // ---- 描く ----
  const drawFloor = (): void => {
    gBg.replaceChildren();
    mk('rect', { x: 0, y: 0, width: n * t + PAD * 2, height: n * t + PAD * 2, rx: 12, fill: '#a9d3e6' }, gBg);
    for (let i = 0; i < P.N; i++) mk('rect', { x: ox(i) + 1, y: oy(i) + 1, width: t - 2, height: t - 2, rx: rad(), fill: '#f8f5ea', 'data-role': 'cell', 'data-cell': i }, gBg);
  };
  const drawWater = (): void => {
    gWater.replaceChildren();
    for (let i = 0; i < P.N; i++) {
      if (st[i] !== 1) continue;
      const awa = P.giv[i] === 'a';
      const e = mk('g', { transform: `translate(${ox(i)} ${oy(i)})`, 'data-role': awa ? 'awa' : 'water', 'data-cell': i }, gWater);
      e.innerHTML = `<rect x="1" y="1" width="${t - 2}" height="${t - 2}" rx="${rad()}" fill="${awa ? '#a6d2e6' : '#c3e6f4'}" />${awa ? awaCell(t) : waveCell(t)}`;
    }
  };
  const drawLand = (): void => {
    gLand.replaceChildren();
    const info = compsOf(P, st, false);
    for (let i = 0; i < P.N; i++) {
      if (!landAt(i)) continue;
      const r = Math.floor(i / n);
      const c = i % n;
      const conn: Conn = { u: landAt(r > 0 ? i - n : -1), d: landAt(r < n - 1 ? i + n : -1), l: landAt(c > 0 ? i - 1 : -1), r: landAt(c < n - 1 ? i + 1 : -1) };
      const k = P.clue[i]!;
      const comp = info.list[info.cid[i]!]!;
      const bad = errs.cells.has(i);
      const role = k !== 0 ? 'clue' : P.giv[i] === 'g' ? 'giv-land' : 'land';
      const grp = mk('g', { transform: `translate(${ox(i)} ${oy(i)})`, class: 'pc', 'data-role': role, 'data-cell': i }, gLand);
      let inner = landCell(t, conn, P.giv[i] === 'g', bad && k === 0);
      if (k !== 0) {
        const done = k > 0 && comp.size === k;
        const over = k > 0 && (comp.size > k || bad);
        inner += clueCat(t, k > 0 ? String(k) : '？', (Math.floor(i / n) * 3 + (i % n) * 5) % 4, over ? 'over' : done ? 'done' : 'normal');
      }
      grp.innerHTML = `<g class="pc-in">${inner}</g>`;
    }
  };
  const drawErrors = (): void => {
    gErr.replaceChildren();
    for (const i of errs.cells) {
      if (st[i] === 2) continue; // しまは 色で しめす
      mk('rect', { x: ox(i) + 1.5, y: oy(i) + 1.5, width: t - 3, height: t - 3, rx: rad(), fill: '#e5484d', 'fill-opacity': 0.14, stroke: '#d12f3a', 'stroke-width': 2.4, class: 'err-in', 'data-role': 'err', 'data-cell': i }, gErr);
    }
  };
  const clearHint = (): void => {
    window.clearTimeout(hintTimer);
    curHint = null;
    gHint.replaceChildren();
  };
  const ring = (i: number, role: string, dash: boolean, fill: boolean): void => {
    mk('rect', { x: ox(i) + 1.5, y: oy(i) + 1.5, width: t - 3, height: t - 3, rx: rad(), fill: fill ? HINT : 'none', 'fill-opacity': fill ? 0.3 : 0, stroke: HINT, 'stroke-width': 2.8, 'stroke-dasharray': dash ? '6 4' : '0', class: 'hint-ring', 'data-role': role, 'data-cell': i }, gHint);
  };
  const drawHint = (): void => {
    gHint.replaceChildren();
    const h = curHint;
    if (!h || h.kind === 'done') return;
    if (h.kind === 'mistake') {
      for (const i of h.cells) ring(i, 'hint-mistake', false, true);
      return;
    }
    for (const i of h.cells) ring(i, 'hint-why', true, false);
    if (hintStage < 2) return;
    for (const i of h.land) ring(i, 'hint-land', false, true);
    for (const i of h.sea) {
      ring(i, 'hint-sea', false, false);
      const e = mk('g', { transform: `translate(${ox(i)} ${oy(i)})`, class: 'hint-ring', opacity: 0.9 }, gHint);
      e.innerHTML = waveCell(t, HINT);
    }
  };
  const drawProg = (): void => {
    const pr = islandProgress(P, st);
    let html = `<span class="stat-label">できた島</span><b class="stat-num">${pr.done}</b><span class="stat-label">/ ${pr.all}</span>`;
    if (P.total >= 0) html += `<span class="stat-sep"></span><span class="stat-label">島のマス</span><b class="stat-num${pr.land > P.total ? ' over' : ''}">${pr.land}</b><span class="stat-label">/ ${P.total}</span>`;
    progEl.innerHTML = html;
  };
  const layout = (): void => {
    const w = wrap.clientWidth - 2 - PAD * 2;
    const h = wrap.clientHeight - msgEl.offsetHeight - 6 - PAD * 2;
    t = Math.max(MIN_T, Math.min(MAX_T, Math.floor(Math.min(w, h) / n)));
    const W = n * t + PAD * 2;
    stage.style.width = `${W}px`;
    stage.style.height = `${W}px`;
    board.setAttribute('width', String(W));
    board.setAttribute('height', String(W));
    board.setAttribute('viewBox', `0 0 ${W} ${W}`);
    board.dataset.t = String(t);
    board.dataset.n = String(n);
    board.dataset.gx = String(PAD);
    board.dataset.gy = String(PAD);
    drawFloor();
    redraw();
  };
  const redraw = (): void => {
    drawWater();
    drawLand();
    drawErrors();
    drawHint();
    drawProg();
  };

  // ---- 表示 ----
  const baseMsg = (): string => tipFor(wi, li, level.use);
  const setMsg = (text: string, note = false, ms = 0): void => {
    window.clearTimeout(noteTimer);
    msgEl.textContent = text;
    msgEl.classList.toggle('note', note);
    if (ms) noteTimer = window.setTimeout(() => setMsg(baseMsg()), ms);
  };
  const landOnly = (): Int8Array => Int8Array.from(st, (v) => (v === 2 ? 2 : 0));
  const refresh = (): void => {
    errs = errorsOf(P, st);
    undoBtn.disabled = (undoStack.length === 0 && !stash) || cleared;
    redraw();
  };
  const persist = (): void => {
    if (cleared) return;
    const base = uiVal(P);
    if (st.every((v, i) => v === base[i]) && hintsUsed === 0) deps.store.dropSave(level.id);
    else deps.store.setProgress(level.id, { s: Array.from(st).join(''), h: hintsUsed });
  };

  // ---- クリア ----
  const win = (): void => {
    cleared = true;
    clearHint();
    window.clearTimeout(noteTimer);
    setMsg('');
    for (let i = 0; i < P.N; i++) if (st[i] === 0) st[i] = 1;
    const stn = deps.store.record(level.id, hintsUsed);
    refresh();
    board.classList.add('solved');
    root.classList.add('is-cleared');
    let k = 0;
    for (const grp of Array.from(gLand.querySelectorAll<SVGGElement>('.pc-in'))) {
      grp.classList.add('win');
      grp.style.setProperty('--wd', `${(k++ % 8) * 60 + 300}ms`);
    }
    later(() => sfx.clear(), noMotion ? 0 : 400);
    if (!noMotion) {
      for (let i = 0; i < 14; i++) {
        const sp = document.createElement('i');
        sp.className = 'spark';
        sp.style.left = `${6 + Math.random() * 88}%`;
        sp.style.top = `${6 + Math.random() * 88}%`;
        sp.style.animationDelay = `${0.4 + Math.random() * 0.5}s`;
        sp.textContent = '✦';
        stage.appendChild(sp);
      }
    }
    srEl.textContent = '全部の島ができあがったよ';
    overlayTimer = window.setTimeout(() => {
      if (disposed) return;
      q('.message-stars').innerHTML = stars(stn);
      q('.message-sub').textContent = hintsUsed ? `ヒント ${hintsUsed} 回` : 'ヒントなし';
      q('.game-message').hidden = false;
    }, noMotion ? 300 : 1400);
  };

  // ---- 書きこみ ----
  const snap = (): void => {
    undoStack.push(Uint8Array.from(st));
    if (undoStack.length > 300) undoStack.shift();
    stash = null;
  };
  const afterEdit = (v: number): void => {
    const eb = errs.cells.size + (errs.total ? 1 : 0);
    refresh();
    persist();
    if (isSolved(P, landOnly())) {
      win();
      return;
    }
    if (v === 2) sfx.land(st.reduce((a, x) => a + (x === 2 ? 1 : 0), 0));
    else if (v === 1) sfx.water();
    else sfx.erase();
    const now = errs.cells.size + (errs.total ? 1 : 0);
    if (now) {
      if (now > eb || !msgEl.classList.contains('note')) {
        setMsg('ルールに合わないところがあるよ（赤いところ）', true);
        if (now > eb) sfx.wrong();
      }
    } else if (msgEl.classList.contains('note')) setMsg(baseMsg());
  };

  // ---- ポインタ ----（判定は ui/touch.ts。測定は scripts/touch-sim.ts）
  let stroke: Stroke | null = null;
  let downId = -1;
  let snapped = false;
  const env: Env = {
    t: 36,
    n,
    brush: 1,
    editable: (i) => !isFixed(P, i) && P.giv[i] !== 'a' && !cleared,
    get: (i) => st[i]!,
    set: (i, v) => {
      if (cleared) return;
      if (!snapped) {
        if (curHint) clearHint();
        snap();
        snapped = true;
      }
      st[i] = v;
      afterEdit(v);
    },
  };
  const local = (ev: PointerEvent): [number, number] => {
    const r = board.getBoundingClientRect();
    return [ev.clientX - r.left - PAD, ev.clientY - r.top - PAD];
  };
  const onDown = (ev: PointerEvent): void => {
    if (cleared || stroke || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    ev.preventDefault();
    env.t = t;
    env.brush = brush;
    const [x, y] = local(ev);
    snapped = false;
    stroke = new Stroke(env, x, y);
    downId = ev.pointerId;
    try {
      board.setPointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
  };
  const onMove = (ev: PointerEvent): void => {
    const d = stroke;
    if (!d || ev.pointerId !== downId || cleared) return;
    const evs = typeof ev.getCoalescedEvents === 'function' ? ev.getCoalescedEvents() : [];
    for (const e2 of evs.length ? evs : [ev]) {
      const [x, y] = local(e2);
      d.move(x, y);
    }
  };
  const onUp = (ev: PointerEvent): void => {
    const d = stroke;
    if (!d || ev.pointerId !== downId) return;
    stroke = null;
    const [x, y] = local(ev);
    const i = cleared ? -1 : d.up(x, y);
    if (i < 0) return;
    if (curHint) clearHint();
    snap();
    st[i] = st[i] === brush ? 0 : brush;
    afterEdit(st[i]!);
  };
  const onCancel = (ev: PointerEvent): void => {
    if (stroke && ev.pointerId === downId) stroke = null;
  };

  const restore = (s2: Uint8Array): void => {
    st = Int8Array.from(s2);
    refresh();
    persist();
    if (errs.cells.size || errs.total) setMsg('ルールに合わないところがあるよ（赤いところ）', true);
    else setMsg(baseMsg());
  };
  const undo = (): void => {
    if (cleared) return;
    clearHint();
    if (undoStack.length) restore(undoStack.pop()!);
    else if (stash) {
      const sh = stash;
      undoStack = sh.undo;
      stash = null;
      restore(sh.cur);
    } else return;
    sfx.back();
  };
  const retry = (): void => {
    if (cleared) return;
    clearHint();
    const base = uiVal(P);
    if (st.every((v, i) => v === base[i])) return;
    stash = { cur: Uint8Array.from(st), undo: undoStack };
    undoStack = [];
    sfx.back();
    restore(Uint8Array.from(base));
  };
  const armHint = (): void => {
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
      clearHint();
      setMsg(baseMsg());
    }, 12000);
  };
  // 1 段目で 教える 範囲（行・列の 番号）。答えの マスは 言わない
  const rangeText = (h: Extract<Hint, { kind: 'move' }>): string => {
    const rows = new Set<number>();
    const cols = new Set<number>();
    for (const i of h.cells) {
      rows.add(Math.floor(i / n) + 1);
      cols.add((i % n) + 1);
    }
    if (!rows.size || (rows.size > 2 && cols.size > 2)) return 'オレンジの輪のあたり';
    const parts = rows.size <= cols.size ? [...rows].sort((a, b) => a - b).map((r) => `${r} 行目`) : [...cols].sort((a, b) => a - b).map((c) => `${c} 列目`);
    return parts.join('と ');
  };
  // 1 段目の ことば（手筋ごと）。答えの マスは 言わない
  const lookText = (h: Extract<Hint, { kind: 'move' }>): string => {
    const rg = rangeText(h);
    switch (h.rule) {
      case R.DONE:
        return `${rg}（オレンジの輪）の島はもう数がそろっているよ`;
      case R.EXTEND:
        return `${rg}（オレンジの輪）の島はのびる先が一つだけ`;
      case R.SEP:
        return `${rg}（オレンジの輪）の二つの島のあいだを見てみよう`;
      case R.BOX:
        return `${rg}（オレンジの輪）の海の 2×2 に気をつけて`;
      case R.UNREACH:
        return `${rg}（オレンジの輪）でどの島も届かないマスはないかな`;
      case R.LINK:
        return `${rg}（オレンジの輪）を島にしたら海がとぎれないかな`;
      case R.GRASS:
        return `${rg}（オレンジの輪）のくさはどこへつながるかな`;
      case R.TOTAL:
        return '島のマスの全部の数と ？の島をくらべてみよう';
      case R.TRY:
        return 'オレンジの輪のマスを島と考えて進めるとどうなるかな';
      default:
        return `${rg}を見てみよう`;
    }
  };
  const cellName = (i: number): string => `${Math.floor(i / n) + 1} 行 ${(i % n) + 1} 列`;
  const listCells = (a: number[]): string => (a.length <= 3 ? a.map(cellName).join('・') : `${a.length} マス`);
  // 2 段目 = 答え（島・海の マス）。ヒントの 数には 数えない
  const answerText = (h: Extract<Hint, { kind: 'move' }>): string => {
    const parts: string[] = [];
    if (h.land.length) parts.push(`${listCells(h.land)}は島`);
    if (h.sea.length) parts.push(`${listCells(h.sea)}は海${h.sea.length > 3 ? '（オレンジの波）' : ''}`);
    return h.rule < 0 ? h.text : `${parts.join('、')} ― ${h.name}`;
  };
  // ヒントは 2 段。1 回目 = 手筋の 名前と 見る 範囲、もう 1 回 おすと 答えの マスと わけ。2 段目は ヒントの 数に 数えない（★に ひびかない）。
  const doHint = (): void => {
    if (cleared) return;
    if (curHint && curHint.kind === 'move' && hintStage === 1) {
      hintStage = 2;
      sfx.hint();
      setMsg(answerText(curHint), true);
      drawHint();
      armHint();
      return;
    }
    clearHint();
    const h = hintFor(P, st, level.sol, allow);
    if (h.kind === 'done') return;
    sfx.hint();
    hintsUsed++;
    curHint = h;
    hintStage = h.kind === 'move' && h.rule >= 0 && h.cells.length ? 1 : 2;
    if (h.kind === 'move') setMsg(hintStage === 1 ? `手筋「${h.name}」― ${lookText(h)}。もう一度で答え（★はそのまま）` : answerText(h), true);
    else setMsg(h.text, true);
    drawHint();
    persist();
    armHint();
  };

  // もどすを おしつづけると 連続で もどる
  let holdTimer = 0;
  let holdRepeat = false;
  const stopHold = (): void => {
    window.clearTimeout(holdTimer);
    window.clearInterval(holdTimer);
  };
  const onHoldDown = (ev: PointerEvent): void => {
    if (!(ev.target as HTMLElement).closest('.undo-btn') || undoBtn.disabled) return;
    holdRepeat = false;
    stopHold();
    holdTimer = window.setTimeout(() => {
      holdRepeat = true;
      undo();
      holdTimer = window.setInterval(() => {
        if (undoBtn.disabled) stopHold();
        else undo();
      }, 110);
    }, 420);
  };

  const setBrush = (b: 1 | 2): void => {
    brush = b;
    env.brush = b;
    root.querySelectorAll<HTMLElement>('.mode-btn').forEach((e) => e.setAttribute('aria-pressed', String(Number(e.dataset.brush) === b)));
  };
  const onClick = (ev: Event): void => {
    const el = ev.target as HTMLElement;
    if (el.closest('.undo-btn') && holdRepeat) {
      holdRepeat = false;
      return;
    }
    const mb = el.closest<HTMLElement>('.mode-btn');
    if (mb) setBrush(Number(mb.dataset.brush) === 1 ? 1 : 2);
    else if (el.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (el.closest('.help-btn')) openHelpSheet(kinds);
    else if (el.closest('.settings-btn')) openSettingsSheet();
    else if (el.closest('.undo-btn')) undo();
    else if (el.closest('.retry-btn')) retry();
    else if (el.closest('.hint-btn')) doHint();
    else if (el.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (el.closest('.again-btn')) deps.go({ screen: 'play', levelId: level.id });
    else if (el.closest('.select-btn')) deps.go({ screen: 'select' });
  };
  const onKey = (ev: KeyboardEvent): void => {
    if (document.querySelector('.overlay:not([hidden]):not(.game-message)') || ev.ctrlKey || ev.metaKey) return;
    if (ev.key === 'z') undo();
    else if (ev.key === 'x') setBrush(brush === 2 ? 1 : 2);
  };

  board.addEventListener('pointerdown', onDown);
  board.addEventListener('pointermove', onMove);
  board.addEventListener('pointerup', onUp);
  board.addEventListener('pointercancel', onCancel);
  root.addEventListener('click', onClick);
  root.addEventListener('pointerdown', onHoldDown);
  root.addEventListener('pointerup', stopHold);
  root.addEventListener('pointercancel', stopHold);
  document.addEventListener('keydown', onKey);
  const ro = new ResizeObserver(() => layout());
  ro.observe(wrap);
  layout();
  errs = errorsOf(P, st);
  refresh();
  setMsg(baseMsg());
  void NO_CONN;

  return () => {
    disposed = true;
    stopHold();
    window.clearTimeout(hintTimer);
    window.clearTimeout(noteTimer);
    window.clearTimeout(overlayTimer);
    for (const id of timers) window.clearTimeout(id);
    ro.disconnect();
    document.removeEventListener('keydown', onKey);
    root.removeEventListener('click', onClick);
    root.removeEventListener('pointerdown', onHoldDown);
    root.removeEventListener('pointerup', stopHold);
    root.removeEventListener('pointercancel', stopHold);
  };
}

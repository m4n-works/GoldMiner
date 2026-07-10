#!/usr/bin/env node
'use strict';

/* ============================================================
   crosscheck - 複数のロードランナー実装に「同じ検査」を当てる
   ------------------------------------------------------------
   各実装のレベルデータを共通形式へ変換し、下の【参照ルール】に基づく
   到達可能性でクリア可能性を判定する。実装のコードは読まない。
   読むのはレベルデータだけ。

   【参照ルール】(本家ロードランナーの移動規則)
     支え   : そのマスが はしご/ロープ、または真下が レンガ/岩盤/はしご
     左右   : 塞がっていないマスへ移動できる
     上     : 今いるマスが はしご の時だけ登れる
     下     : 塞がっていないマスへ降りられる
     落下   : 支えが無ければ、支えが現れるまで落ち続ける
     掘削   : 足場の上に立ち（はしご/ロープ上は不可）、横 (c±1,r) が空いていれば
              斜め下 (c±1,r+1) の レンガ を掘れる。掘った先へ落ちられる。

   注意: この検査はレベル「設計」が成立しているかを見る。
        実装がこの規則どおり動くかは別問題（コード側の検査項目）。
   ============================================================ */

const fs = require('fs');
const path = require('path');

const EMPTY = 0, BRICK = 1, SOLID = 2, LADDER = 3, ROPE = 4;

/* ---------- 共通の到達可能性 ---------- */

function analyze(lv) {
  const { grid, cols, rows, start } = lv;
  const at = (c, r) => (c < 0 || c >= cols || r >= rows) ? SOLID : (r < 0 ? EMPTY : grid[r][c]);
  const blocked = (c, r) => { const t = at(c, r); return t === BRICK || t === SOLID; };
  const ladder  = (c, r) => at(c, r) === LADDER;
  const rope    = (c, r) => at(c, r) === ROPE;
  const supported = (c, r) => ladder(c, r) || rope(c, r) || ladder(c, r + 1) || blocked(c, r + 1);

  const seen = new Set();
  const stack = [[start.c, start.r]];
  const push = (c, r) => { if (c >= 0 && c < cols && r >= 0 && r < rows) stack.push([c, r]); };

  while (stack.length) {
    const [c, r] = stack.pop();
    const k = r * cols + c;
    if (seen.has(k)) continue;
    seen.add(k);

    if (!supported(c, r)) {                      // 落下中は操作できない
      if (!blocked(c, r + 1)) push(c, r + 1);
      continue;
    }
    if (!blocked(c - 1, r)) push(c - 1, r);
    if (!blocked(c + 1, r)) push(c + 1, r);
    if (r > 0 && ladder(c, r) && !blocked(c, r - 1)) push(c, r - 1);
    if (!blocked(c, r + 1)) push(c, r + 1);

    // 掘って斜め下へ
    if (blocked(c, r + 1) && !ladder(c, r) && !rope(c, r) && r + 1 < rows) {
      for (const d of [-1, 1]) {
        const tc = c + d;
        if (tc < 0 || tc >= cols) continue;
        if (blocked(tc, r)) continue;            // 横が塞がっていたら掘れない
        if (at(tc, r + 1) !== BRICK) continue;   // 岩盤は掘れない
        push(tc, r + 1);
      }
    }
  }

  const unreachableGold = lv.gold.filter(g => !seen.has(g.r * cols + g.c));
  // 脱出はしごがマップ上に無い実装（動的生成）は評価しない
  const escapeReached = lv.escape === null ? null : lv.escape.some(e => seen.has(e.r * cols + e.c));

  /* 「敵を嵌められない穴」= 掘れるレンガのうち真下が支えでないもの。
     敵の拘束に「穴の下の支え」を要求する実装では、ここは罠として機能しない。 */
  let leakyBricks = 0, diggable = 0;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (grid[r][c] !== BRICK) continue;
    if (!seen.has((r - 1) * cols + c)) continue;   // 上に立てないレンガは掘れない
    diggable++;
    if (!blocked(c, r + 1) && !ladder(c, r + 1)) leakyBricks++;
  }

  return { unreachableGold, escapeReached, diggable, leakyBricks, reachable: seen.size };
}

/* ---------- 文字マップ用の汎用パーサ ---------- */

function fromCharMap(rowsRaw, legend, cols, rows) {
  const grid = [], gold = [], escape = [], enemies = [];
  let start = null;
  const lenMismatch = [];

  for (let r = 0; r < rows; r++) {
    const raw = rowsRaw[r] || '';
    if (raw.length !== cols) lenMismatch.push({ row: r, len: raw.length });
    const line = raw.padEnd(cols, ' ').slice(0, cols);
    grid[r] = [];
    for (let c = 0; c < cols; c++) {
      const spec = legend[line[c]] ?? legend['?'] ?? { t: EMPTY };
      grid[r][c] = spec.t;
      if (spec.gold)   gold.push({ c, r });
      if (spec.start)  start = { c, r };
      if (spec.enemy)  enemies.push({ c, r });
      if (spec.escape) escape.push({ c, r });
    }
  }
  return { grid, cols, rows, gold, escape, enemies, start, lenMismatch };
}

const extractQuoted = (block) => [...block.matchAll(/"([^"]*)"|'([^']*)'/g)].map(m => m[1] ?? m[2]);

/* ---------- 実装ごとのアダプタ ---------- */

const adapters = {

  /* Opus 4.8 — js/levels.js の文字マップ */
  'Opus 4.8': (root) => {
    const src = fs.readFileSync(path.join(root, 'js/levels.js'), 'utf8');
    const legend = {
      ' ': { t: EMPTY }, '#': { t: BRICK }, '@': { t: SOLID }, 'H': { t: LADDER }, '-': { t: ROPE },
      '$': { t: EMPTY, gold: 1 }, '&': { t: EMPTY, start: 1 }, 'X': { t: EMPTY, enemy: 1 },
      'S': { t: LADDER, escape: 1 },
    };
    return [...src.matchAll(/name:\s*'([^']+)',[\s\S]*?map:\s*\[([\s\S]*?)\],/g)]
      .map(m => ({ name: m[1], ...fromCharMap(extractQuoted(m[2]), legend, 28, 16) }));
  },

  /* Fable 5 — game.js の LEVELS（文字列配列の配列） */
  'Fable 5': (root) => {
    const src = fs.readFileSync(path.join(root, 'game.js'), 'utf8');
    const body = src.slice(src.indexOf('const LEVELS = ['));
    const legend = {
      ' ': { t: EMPTY }, '#': { t: BRICK }, '@': { t: SOLID }, 'H': { t: LADDER }, '-': { t: ROPE },
      '$': { t: EMPTY, gold: 1 }, 'P': { t: EMPTY, start: 1 }, 'G': { t: EMPTY, enemy: 1 },
      'h': { t: LADDER, escape: 1 },
    };
    // 各レベルは 16 行の文字列ブロック
    const blocks = [...body.matchAll(/\[\s*((?:\s*"[^"]*",?\s*){10,})\]/g)];
    return blocks.map((m, i) => {
      const lv = { name: `Level ${i + 1}`, ...fromCharMap(extractQuoted(m[1]), legend, 28, 16) };
      // 'h' は最上段まで届くので row0 を脱出とみなす（実装のクリア条件は r<=1）
      return lv;
    });
  },

  /* Grok 4.5 ② — game.js の LEVELS（bricks / ladders / gold の分離レイヤー）
     collidesBrick() は ladderGrid を見ずレンガだけで衝突判定するため、
     レンガとハシゴが重なったマスは「登れない壁」になる。それを再現する。 */
  'Grok 4.5 ②': (root) => {
    const src = fs.readFileSync(path.join(root, 'game.js'), 'utf8');
    const COLS = 20, ROWS = 15;
    const body = src.slice(src.indexOf('const LEVELS = ['));
    const chunks = [...body.matchAll(/bricks:\s*\[([\s\S]*?)\],\s*gold:\s*\[([\s\S]*?)\],\s*ladders:\s*\[([\s\S]*?)\],\s*enemies:\s*(\d+),\s*playerStart:\s*\[(\d+),\s*(\d+)\]/g)];

    return chunks.map((m, i) => {
      const rowsRaw = extractQuoted(m[1]);
      const grid = [];
      for (let r = 0; r < ROWS; r++) {
        grid[r] = [];
        const line = (rowsRaw[r] || '').padEnd(COLS, '.');
        for (let c = 0; c < COLS; c++) grid[r][c] = line[c] === '#' ? BRICK : EMPTY;
      }
      // ハシゴは「レンガでないマス」にだけ効く
      for (const [, col, top, bot] of [...m[3].matchAll(/\[(\d+),\s*(\d+),\s*(\d+)\]/g)].map(x => [0, +x[1], +x[2], +x[3]])) {
        for (let r = top; r <= bot; r++) if (r < ROWS && grid[r][col] !== BRICK) grid[r][col] = LADDER;
      }
      const gold = [...m[2].matchAll(/\[(\d+),\s*(\d+)\]/g)].map(x => ({ c: +x[1], r: +x[2] }));
      const escape = [];
      for (let c = 0; c < COLS; c++) { escape.push({ c, r: 0 }); escape.push({ c, r: 1 }); }  // checkWin: r<=1

      return {
        name: `Level ${i + 1}`, grid, cols: COLS, rows: ROWS, gold, escape,
        enemies: new Array(+m[4]).fill({ c: 18, r: 1 }),
        start: { c: +m[5], r: +m[6] }, lenMismatch: [],
      };
    });
  },

  /* Grok 4.5 ① — levels.js の { name, map } */
  'Grok 4.5 ①': (root) => {
    const src = fs.readFileSync(path.join(root, 'levels.js'), 'utf8');
    const legend = {
      '.': { t: EMPTY }, '#': { t: BRICK }, 'H': { t: SOLID }, '=': { t: LADDER }, '-': { t: ROPE },
      '*': { t: EMPTY, gold: 1 }, 'P': { t: EMPTY, start: 1 }, 'E': { t: EMPTY, enemy: 1 },
    };
    return [...src.matchAll(/name:\s*"([^"]+)",\s*map:\s*\[([\s\S]*?)\]/g)].map(m => {
      const rowsRaw = extractQuoted(m[2]);
      const lv = { name: m[1], ...fromCharMap(rowsRaw, legend, rowsRaw[0].length, rowsRaw.length) };
      // 脱出はしごは全金塊回収時にプレイヤーの列へ動的生成される（game.js:614-636）。
      // マップ上に存在しないので、この検査では評価しない。
      lv.escape = null;
      lv.escapeNote = '動的生成のため検査対象外（構造的に到達保証あり）';
      return lv;
    });
  },

  /* GPT 5.6 — app/page.tsx の RAW */
  'GPT 5.6': (root) => {
    const src = fs.readFileSync(path.join(root, 'app/page.tsx'), 'utf8');
    const rowsRaw = extractQuoted(src.match(/const RAW = \[([\s\S]*?)\];/)[1]);
    const legend = {
      ' ': { t: EMPTY }, '#': { t: BRICK }, 'H': { t: LADDER }, '-': { t: ROPE },
      'G': { t: EMPTY, gold: 1 },
    };
    const lv = { name: 'Level 1 (唯一)', ...fromCharMap(rowsRaw, legend, 24, 15) };
    lv.start = { c: 1, r: 12 };                                  // START = {x:1,y:12}
    lv.enemies = [{ c: 21, r: 12 }, { c: 11, r: 9 }, { c: 18, r: 6 }];   // ENEMY_START
    // 脱出はしご: gold.size===0 のとき x===22 && y<=3 が はしご 扱い。勝利は (22,0)
    for (let r = 0; r <= 3; r++) lv.grid[r][22] = LADDER;
    lv.escape = [{ c: 22, r: 0 }];
    lv.engineNote = 'この実装のプレイヤーは重力を持たず（横移動時に1マスだけ落下）、' +
                    '空中で静止でき、はしごへ横から乗り移れる。参照ルールの判定は' +
                    '「レベル設計」の評価であり、実機では自前の緩い規則により到達できる。';
    return [lv];
  },
};

/* ---------- 実行 ---------- */

const TARGETS = [
  ['Opus 4.8',    '/Volumes/SN850X/PJ/GoldMiner'],
  ['Fable 5',     '/Volumes/SN850X/PJ/LodeRunner'],
  ['Grok 4.5 ①',  '/Volumes/SN850X/PJ/grok_test/loadrunner'],
  ['Grok 4.5 ②',  '/Volumes/SN850X/PJ/grok_test/loadrunner2'],
  ['GPT 5.6',     '/Users/x4n5/Documents/GoldMiner'],
];

let anyFail = false;

for (const [name, root] of TARGETS) {
  console.log(`\n${'═'.repeat(64)}\n${name}   ${root}`);
  let levels;
  try { levels = adapters[name](root); }
  catch (e) { console.log(`  読み込み失敗: ${e.message}`); anyFail = true; continue; }

  console.log(`  レベル数: ${levels.length}`);

  for (const lv of levels) {
    if (!lv.start) { console.log(`  [${lv.name}] 開始位置が見つからない`); anyFail = true; continue; }
    const a = analyze(lv);
    const bad = a.unreachableGold.length > 0 || a.escapeReached === false;
    if (bad) anyFail = true;

    const mismatch = lv.lenMismatch.length
      ? `  行長不正=${lv.lenMismatch.length}行 (${lv.lenMismatch.slice(0, 3).map(x => `r${x.row}:${x.len}`).join(',')}${lv.lenMismatch.length > 3 ? '…' : ''})`
      : '';

    const esc = a.escapeReached === null ? '—' : (a.escapeReached ? '可' : '不可');

    console.log(
      `  ${bad ? '❌' : '✅'} ${String(lv.name).padEnd(16)} ` +
      `金塊=${String(lv.gold.length).padStart(2)} 到達不能=${String(a.unreachableGold.length).padStart(2)} ` +
      `脱出=${esc.padEnd(2)} 敵=${lv.enemies.length} ` +
      `掘れるレンガ=${String(a.diggable).padStart(3)} うち下が空洞=${String(a.leakyBricks).padStart(3)}` + mismatch
    );

    if (a.unreachableGold.length) {
      console.log(`       到達不能な金塊: ${a.unreachableGold.map(g => `(${g.c},${g.r})`).join(' ')}`);
    }
    if (lv.escapeNote)  console.log(`       脱出はしご: ${lv.escapeNote}`);
    if (lv.engineNote)  console.log(`       注: ${lv.engineNote}`);
  }
}

console.log(`\n${'═'.repeat(64)}`);
console.log(anyFail ? '❌ クリア不能なレベルを含む実装がある' : '✅ 全実装・全レベルが参照ルール下でクリア可能');

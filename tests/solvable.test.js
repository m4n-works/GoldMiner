/* 各レベルがクリア可能か（全金塊に到達でき、脱出はしごまで戻れるか）を静的に検証 */
const fs = require('fs');
const vm = require('vm');
const B = require('path').join(__dirname, '..', 'js') + '/';

const src = ['config.js', 'levels.js', 'audio.js', 'world.js', 'ai.js', 'entities.js']
  .map(f => fs.readFileSync(B + f, 'utf8')).join('\n');
const stub = `
class Renderer { constructor(){this.particles=[]} burst(){} addShake(){} updateParticles(){} draw(){} flash(){} }
const ui = { toast(){}, showOverlay(){}, hideOverlay(){}, setScore(){}, setLevel(){}, setGold(){}, setLives(){} };
`;
const gameSrc = fs.readFileSync(B + 'game.js', 'utf8');
const epi = `globalThis.__x = { Game, World, Player, Enemy, T, TILE, COLS, ROWS, LEVELS, TIME, ui };`;

const ctx = { window: {}, console, Math, performance: { now: () => 0 }, setTimeout: () => {} };
vm.createContext(ctx);
vm.runInContext(src + stub + gameSrc + epi, ctx);
const { Game, World, Enemy, T, TILE, COLS, ROWS, LEVELS, TIME } = ctx.__x;

let fails = 0;
const ok = (c, m) => { if (!c) { console.log('  FAIL: ' + m); fails++; } };

/**
 * 到達可能セル集合。通常移動に加えて「掘って下の階へ降りる」辺も含める。
 * （穴が塞がるリスクは無視した楽観的な解析。詰みの検出が目的。）
 */
function reachable(w, sc, sr) {
  const seen = new Set();
  const stack = [[sc, sr]];
  const push = (s, c, r) => { if (c >= 0 && c < COLS && r >= 0 && r < ROWS) s.push([c, r]); };

  while (stack.length) {
    const [c, r] = stack.pop();
    const k = r * COLS + c;
    if (seen.has(k)) continue;
    seen.add(k);

    if (!w.isSupported(c, r)) {                       // 落下中は操作できない
      if (!w.isBlocked(c, r + 1)) push(stack, c, r + 1);
      continue;
    }
    if (!w.isBlocked(c - 1, r)) push(stack, c - 1, r);
    if (!w.isBlocked(c + 1, r)) push(stack, c + 1, r);
    if (r > 0 && w.isLadder(c, r) && !w.isBlocked(c, r - 1)) push(stack, c, r - 1);
    if (!w.isBlocked(c, r + 1)) push(stack, c, r + 1);

    // 掘って斜め下のマスへ落ちる
    if (w.isBlocked(c, r + 1) && !w.isLadder(c, r) && !w.isRope(c, r) && r + 1 < ROWS) {
      for (const d of [-1, 1]) {
        const tc = c + d;
        if (tc < 0 || tc >= COLS) continue;
        if (w.isBlocked(tc, r)) continue;             // 横が塞がっていたら掘れない
        if (w.grid[r + 1][tc] !== T.BRICK) continue;  // 岩盤は掘れない
        push(stack, tc, r + 1);
      }
    }
  }
  return seen;
}

for (let i = 0; i < LEVELS.length; i++) {
  const w = new World(LEVELS[i]);
  console.log(`\n=== L${i + 1}: ${w.name} ===`);

  // 金塊を全部取ったあとの世界（＝はしご出現後）で解析する
  w.revealEscape();
  const R = reachable(w, w.start.c, w.start.r);

  const unreachableGold = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++)
    if (w.gold[r][c] && !R.has(r * COLS + c)) unreachableGold.push(`(${c},${r})`);

  ok(unreachableGold.length === 0, `unreachable gold: ${unreachableGold.join(' ') || '-'}`);

  const escTop = [];
  for (let c = 0; c < COLS; c++) if (w.grid[0][c] === T.ESCAPE && R.has(c)) escTop.push(c);
  ok(escTop.length > 0, 'escape ladder top row reachable');

  const spawnsOk = w.spawns.every(s => !w.isBlocked(s.c, s.r));
  ok(spawnsOk, 'enemy spawns valid');

  console.log(`  gold=${w.goldTotal} reachable=${w.goldTotal - unreachableGold.length} escapeTopCols=[${escTop}]`);
}

/* ---- L4 金庫室のクリティカルパスを実機で再現 ---- */
console.log('\n=== L4 vault: dig in, grab, dig out ===');
{
  const g = new Game({ getContext: () => ({}) }, ctx.__x.ui);
  g.loadLevel(3);
  g.state = 'playing';
  g.enemies = [];
  const w = g.world;
  const I = (dx = 0, dy = 0, dl = false, dr = false) => ({ dx, dy, digLeft: dl, digRight: dr });

  ok(w.gold[12][12], 'vault gold present at (12,12)');
  ok(w.grid[11][12] === T.BRICK, 'vault ceiling is brick');
  ok(w.grid[13][11] === T.BRICK, 'vault floor is brick');
  ok(w.grid[12][9] === T.SOLID && w.grid[12][18] === T.SOLID, 'vault side walls are solid');

  // 天井の上に立って右下を掘る
  g.player.setCell(11, 10);
  for (let f = 0; f < TIME.DIG_DURATION + 2; f++) g.update(I(0, 0, false, true));
  ok(w.holeAt(12, 11), 'dug through vault ceiling');

  // 穴へ歩いて落ちる → 金塊
  for (let f = 0; f < 60; f++) {
    g.update(I(1, 0));
    // 着地確定まで待つ（整列した次のフレームで falling が解除される）
    if (!g.player.falling && g.player.aligned && g.player.col === 12 && g.player.row === 12) break;
  }
  ok(g.player.row === 12 && g.player.col === 12, `player landed in vault (${g.player.col},${g.player.row})`);
  ok(!g.player.falling, 'player is standing, not mid-fall');
  ok(w.goldLeft === w.goldTotal - 1, `vault gold collected (left=${w.goldLeft})`);

  // 床を掘って脱出
  let dugOut = false;
  for (let f = 0; f < TIME.DIG_DURATION + 30; f++) { g.update(I(0, 0, true, false)); if (w.holeAt(11, 13)) { dugOut = true; break; } }
  ok(dugOut, 'dug through vault floor');

  for (let f = 0; f < 80 && g.player.row < 14; f++) g.update(I(-1, 0));
  ok(g.player.row === 14, `escaped vault to floor (row=${g.player.row})`);
  ok(g.state === 'playing', 'still alive');
}

console.log(`\n${fails === 0 ? '✅ ALL LEVELS SOLVABLE' : `❌ ${fails} PROBLEM(S)`}`);
process.exit(fails === 0 ? 0 : 1);

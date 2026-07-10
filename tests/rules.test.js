/* GoldMiner ヘッドレス検証 */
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

// vm のトップレベル const/class はコンテキストのプロパティにならないので明示的に公開する
const epilogue = `
globalThis.__x = { Game, World, Player, Enemy, T, TILE, COLS, ROWS, LEVELS, TIME, firstStepToward, ui };
`;

const ctx = { window: {}, console, Math, performance: { now: () => 0 }, setTimeout: () => {} };
vm.createContext(ctx);
vm.runInContext(src + stub + gameSrc + epilogue, ctx);
Object.assign(ctx, ctx.__x);

const { Game, World, Player, Enemy, T, TILE, COLS, ROWS, LEVELS, TIME, firstStepToward } = ctx;

let fails = 0;
const ok = (cond, msg) => { if (!cond) { console.log('  FAIL: ' + msg); fails++; } };

/* ---------- 1. 全レベルの静的検査 ---------- */
console.log('== static ==');
for (let i = 0; i < LEVELS.length; i++) {
  const w = new World(LEVELS[i]);
  ok(w.goldTotal > 0, `L${i + 1} gold>0`);
  ok(w.spawns.length > 0, `L${i + 1} enemies>0`);
  ok(!w.isBlocked(w.start.c, w.start.r), `L${i + 1} start not in wall`);
  ok(w.isSupported(w.start.c, w.start.r), `L${i + 1} start supported`);

  // 隠しはしごは reveal 前は登れない / 後は登れる
  let esc = null;
  for (let r = 0; r < ROWS && !esc; r++) for (let c = 0; c < COLS; c++)
    if (w.grid[r][c] === T.ESCAPE) { esc = { c, r }; break; }
  ok(esc, `L${i + 1} has escape tile`);
  if (esc) {
    ok(!w.isLadder(esc.c, esc.r), `L${i + 1} escape hidden before reveal`);
    w.revealEscape();
    ok(w.isLadder(esc.c, esc.r), `L${i + 1} escape climbable after reveal`);
  }
}
console.log(fails === 0 ? '  static ok' : '  static had failures');

/* ---------- 2. 不変条件つきシミュレーション ---------- */
function invariants(g, tag, frame) {
  const p = g.player;
  if (!Number.isInteger(p.x) || !Number.isInteger(p.y)) {
    console.log(`  FAIL[${tag}@${frame}]: player coords not integer (${p.x},${p.y})`); fails++;
  }
  if (Number.isNaN(p.x) || Number.isNaN(p.y)) { console.log(`  FAIL[${tag}@${frame}]: NaN`); fails++; }
  if (p.x < 0 || p.x > (COLS - 1) * TILE || p.y < 0 || p.y > (ROWS - 1) * TILE) {
    console.log(`  FAIL[${tag}@${frame}]: player out of bounds (${p.x},${p.y})`); fails++;
  }
  if (g.state === 'playing' && g.world.isBlocked(p.col, p.row)) {
    console.log(`  FAIL[${tag}@${frame}]: player inside wall c${p.col} r${p.row}`); fails++;
  }
  for (const e of g.enemies) {
    if (e.isDead || e.state === 2 /* climbout */) continue;
    if (Number.isNaN(e.x) || Number.isNaN(e.y)) { console.log(`  FAIL[${tag}@${frame}]: enemy NaN`); fails++; }
    if (g.world.isBlocked(e.col, e.row)) {
      console.log(`  FAIL[${tag}@${frame}]: enemy inside wall c${e.col} r${e.row}`); fails++;
    }
  }
}

const mkInput = (dx = 0, dy = 0, dl = false, dr = false) => ({ dx, dy, digLeft: dl, digRight: dr });

console.log('== sim: walk & fall (L1) ==');
{
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.state = 'playing';
  for (let f = 0; f < 400; f++) {
    g.update(mkInput(1, 0));
    invariants(g, 'walk', f);
    if (g.state !== 'playing') break;   // 敵に触れたら終わり
  }
  console.log(`  survived to state=${g.state}`);
}

console.log('== sim: dig / hole refill ==');
{
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.state = 'playing';
  g.enemies = [];                       // 敵を除いて掘削だけ見る
  const w = g.world;

  // レベル1: 行11 はレンガの床。行10 に立って掘る。
  g.player.setCell(8, 10);
  ok(w.isBlocked(8, 11), 'brick under player');

  let dug = false;
  for (let f = 0; f < TIME.DIG_DURATION + 5; f++) {
    g.update(mkInput(0, 0, false, true));   // 右下を掘る
    if (w.holeAt(9, 11)) { dug = true; break; }
  }
  ok(dug, 'hole created at (9,11)');
  ok(w.grid[11][9] === T.EMPTY, 'brick removed');

  // 穴に落ちられる
  g.player.setCell(9, 10);
  for (let f = 0; f < 40; f++) g.update(mkInput());
  ok(g.player.row > 10, `player fell through hole (row=${g.player.row})`);

  // 埋め戻る
  let refilled = false;
  for (let f = 0; f < TIME.HOLE_LIFETIME + 20; f++) {
    g.update(mkInput());
    if (!w.holeAt(9, 11)) { refilled = true; break; }
  }
  ok(refilled, 'hole refilled');
  ok(w.grid[11][9] === T.BRICK, 'brick restored');
}

/* 穴を掘ってから n フレーム待ち、敵を穴の真上に落として結果を見る */
function trapScenario(waitFrames) {
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.state = 'playing';
  g.enemies = [];
  const w = g.world;

  g.player.setCell(8, 10);
  for (let f = 0; f < TIME.DIG_DURATION + 2; f++) g.update(mkInput(0, 0, false, true));
  if (!w.holeAt(9, 11)) return { err: 'no hole' };

  for (let f = 0; f < waitFrames; f++) g.update(mkInput());
  if (!w.holeAt(9, 11)) return { err: 'hole gone before enemy' };

  // 敵が這い出てくる先にプレイヤーが居ると接触死してしまうので退避させる
  g.player.setCell(2, 10);

  const e = new Enemy(9, 10);
  g.enemies = [e];

  let trapped = false;
  for (let f = 0; f < TIME.HOLE_LIFETIME + 60; f++) {
    g.update(mkInput());
    if (e.state === 1) trapped = true;
    if (e.isDead) return { trapped, crushed: true, score: g.score };
    if (trapped && e.state === 0 && e.row <= 10) return { trapped, escaped: true, score: g.score };
    if (g.state !== 'playing') break;
  }
  return { trapped, stuck: true, state: e.state };
}

console.log('== sim: 掘った直後に落ちた敵は這い出る ==');
{
  const r = trapScenario(0);
  ok(r.trapped, 'enemy got trapped');
  ok(r.escaped, `enemy climbed out (${JSON.stringify(r)})`);
}

console.log('== sim: 時間の経った穴に落ちた敵は埋まって死ぬ ==');
{
  const r = trapScenario(TIME.HOLE_LIFETIME - TIME.ENEMY_TRAPPED + 40);
  ok(r.trapped, 'enemy got trapped');
  ok(r.crushed, `enemy crushed (${JSON.stringify(r)})`);
  ok(r.score > 0, 'score awarded for crush');
}

console.log('== sim: もがく敵の頭の上を走れる ==');
{
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.state = 'playing';
  g.enemies = [];
  const w = g.world;

  g.player.setCell(8, 10);
  for (let f = 0; f < TIME.DIG_DURATION + 2; f++) g.update(mkInput(0, 0, false, true));

  // まず敵なし: (9,10) は穴の真上なので落ちるはず
  g.player.setCell(9, 10);
  for (let f = 0; f < 20; f++) g.update(mkInput());
  ok(g.player.row > 10, `player falls into hole without enemy (row=${g.player.row})`);

  // 敵を穴に嵌める
  const e = new Enemy(9, 10);
  g.enemies = [e];
  for (let f = 0; f < 30; f++) g.update(mkInput());
  ok(e.state === 1, `enemy trapped (state=${e.state})`);

  // 敵の頭の上に立てる
  g.player.setCell(8, 10);
  let fell = false;
  for (let f = 0; f < 24; f++) {          // 右へ2マス歩いて穴を渡る
    g.update(mkInput(1, 0));
    if (g.state !== 'playing') break;
    if (g.player.row > 10) { fell = true; break; }
  }
  ok(!fell, 'player runs over trapped enemy head');
  ok(g.player.col >= 10, `player crossed the hole (col=${g.player.col})`);
}

console.log('== sim: BFS reaches player on every level ==');
for (let i = 0; i < LEVELS.length; i++) {
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.levelIndex = i; g.loadLevel(i); g.state = 'playing';
  const w = g.world;
  let reachable = 0;
  for (const e of g.enemies) {
    const step = firstStepToward(w, e.col, e.row, g.player.col, g.player.row);
    if (step) reachable++;
  }
  ok(reachable > 0, `L${i + 1}: at least one enemy can path to player (${reachable}/${g.enemies.length})`);
}

console.log('== sim: 全金塊回収 → 脱出はしご → クリア → 次面 ==');
{
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.startGame();
  g.state = 'playing';

  for (let lv = 0; lv < LEVELS.length; lv++) {
    ok(g.levelIndex === lv, `on level ${lv + 1}`);
    const w = g.world;
    g.enemies.length = 0;

    // 脱出はしごは金塊を取り切るまで登れない
    let esc = null;
    for (let c = 0; c < COLS; c++) if (w.grid[0][c] === T.ESCAPE) { esc = c; break; }
    ok(esc !== null, `L${lv + 1} escape column found`);
    ok(!w.escapeRevealed, `L${lv + 1} escape hidden initially`);

    // 全金塊を回収
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++)
      if (w.gold[r][c]) w.takeGoldByPlayer(c, r);
    ok(w.escapeRevealed, `L${lv + 1} escape revealed after all gold`);
    ok(w.isLadder(esc, 0), `L${lv + 1} escape climbable`);

    // はしごの一番下に立って登る
    let bottom = 0;
    while (bottom + 1 < ROWS && w.grid[bottom + 1][esc] === T.ESCAPE) bottom++;
    g.player.setCell(esc, bottom);

    let cleared = false;
    for (let f = 0; f < 400; f++) {
      g.update(mkInput(0, -1));
      if (g.state === 'clear') { cleared = true; break; }
    }
    ok(cleared, `L${lv + 1} cleared by climbing to row 0 (row=${g.player.row})`);

    const scoreBefore = g.score;
    for (let f = 0; f < TIME.LEVEL_CLEAR + 5; f++) g.update(mkInput());
    ok(g.score >= scoreBefore, `L${lv + 1} score kept`);

    if (lv < LEVELS.length - 1) {
      ok(g.state === 'playing', `advanced to level ${lv + 2} (state=${g.state})`);
    } else {
      ok(g.state === 'allclear', `final level → allclear (state=${g.state})`);
    }
  }
}

/* ============================================================
   敵が持ち去った金塊は必ず回収できること。
   1個でも失われるとステージは永久にクリア不能になる。
   ============================================================ */

console.log('== sim: 穴に嵌った敵は金塊を落とす ==');
{
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.state = 'playing';
  g.enemies = [];
  const w = g.world;

  g.player.setCell(8, 10);
  for (let f = 0; f < TIME.DIG_DURATION + 2; f++) g.update(mkInput(0, 0, false, true));
  ok(w.holeAt(9, 11), 'hole dug');

  g.player.setCell(3, 10);           // 金塊の無いマスへ退避（拾うと計数がぶれる）
  ok(!w.hasGold(3, 10), 'player parked on an empty cell');

  const e = new Enemy(9, 10);
  e.hasGold = true;
  e.carryTimer = TIME.ENEMY_CARRY;   // まだ手放す時間ではない
  g.enemies = [e];

  const before = w.goldOnMap;
  for (let f = 0; f < 60; f++) { g.update(mkInput()); if (e.state === 1) break; }
  ok(e.state === 1, `enemy trapped (state=${e.state})`);
  ok(!e.hasGold, 'trapped enemy dropped its gold');
  ok(w.goldOnMap === before + 1, `gold returned to map (${before} -> ${w.goldOnMap})`);
}

console.log('== sim: 敵は金塊を無限に抱え込まない（はしごの上に居ても） ==');
{
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.state = 'playing';
  const w = g.world;

  // プレイヤーをはしごの真上に置くと、敵ははしごを登り続ける（＝空きマスに立たない）
  g.player.setCell(13, 10);
  const e = new Enemy(13, 14);
  e.hasGold = true;
  e.carryTimer = TIME.ENEMY_CARRY;
  g.enemies = [e];

  let droppedAt = -1;
  for (let f = 0; f < TIME.ENEMY_CARRY + 60 * 10; f++) {
    g.update(mkInput());
    if (g.state !== 'playing') { g.player.setCell(13, 10); g.state = 'playing'; }  // 接触死は無視
    if (!e.hasGold && !e.isDead) { droppedAt = f; break; }
  }
  ok(droppedAt >= 0, `enemy dropped gold within cap (at ${droppedAt}F)`);
  ok(droppedAt <= TIME.ENEMY_CARRY + 300, `dropped promptly after cap (${droppedAt}F)`);
}

console.log('== invariant: 金塊は決して消滅しない（埋め殺しを含む） ==');
{
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.loadLevel(0);
  g.state = 'playing';
  const total = g.world.goldTotal;

  let rs = 987654321;
  const rr = () => (rs = (rs * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

  for (let f = 0; f < 6000; f++) {
    const inp = mkInput([-1, 0, 1][Math.floor(rr() * 3)], [-1, 0, 1][Math.floor(rr() * 3)], rr() < 0.05, rr() < 0.05);
    g.update(inp);
    if (g.state !== 'playing') { g.state = 'playing'; }   // 死んでも同じワールドで続行

    const w = g.world;
    const carried = g.enemies.filter(e => e.hasGold).length;   // 死亡中でも保持し得る
    const collected = w.goldTotal - w.goldLeft;

    let onMap = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (w.gold[r][c]) onMap++;

    if (onMap !== w.goldOnMap) { console.log(`  FAIL@${f}: goldOnMap=${w.goldOnMap} but counted ${onMap}`); fails++; break; }
    if (onMap + carried + collected !== total) {
      console.log(`  FAIL@${f}: onMap=${onMap} carried=${carried} collected=${collected} != ${total}`);
      fails++; break;
    }
  }
  console.log('  gold never destroyed');
}

console.log('== invariant: 置けない金塊を捨てない ==');
{
  // 置き場所が一切無い世界を作り、敵が金塊を持ったまま死んでも失われないことを確認
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.state = 'playing';
  const w = g.world;

  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) w.grid[r][c] = T.SOLID;
  const e = new Enemy(0, 0);
  e.hasGold = true;
  ok(!w.placeGoldNear(0, 0), 'placeGoldNear fails when nowhere is valid');
  ok(!e.dropGold(w, 0, 0), 'dropGold reports failure');
  ok(e.hasGold, 'enemy keeps the gold instead of destroying it');

  e.kill(w, g);
  ok(e.hasGold, 'crushed enemy keeps gold when it cannot be placed');
}

console.log('== fuzz: random input, all levels, 3000 frames ==');
let rngState = 12345;
const rnd = () => (rngState = (rngState * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
for (let i = 0; i < LEVELS.length; i++) {
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.loadLevel(i); g.state = 'playing';
  let deaths = 0, clears = 0;
  for (let f = 0; f < 3000; f++) {
    const inp = mkInput(
      [-1, 0, 1][Math.floor(rnd() * 3)],
      [-1, 0, 1][Math.floor(rnd() * 3)],
      rnd() < 0.03, rnd() < 0.03
    );
    try { g.update(inp); } catch (err) {
      console.log(`  FAIL: L${i + 1} threw at frame ${f}: ${err.message}`); fails++; break;
    }
    invariants(g, `fuzz-L${i + 1}`, f);
    if (g.state === 'dying') deaths++;
    if (g.state === 'clear') clears++;
    if (g.state === 'gameover' || g.state === 'allclear') { g.loadLevel(i); g.state = 'playing'; g.lives = 3; }
  }
  console.log(`  L${i + 1}: ok (deathFrames=${deaths}, clearFrames=${clears})`);
}

/* ---------- 3. 金塊の総数保存 ---------- */
console.log('== invariant: gold conservation ==');
{
  const g = new Game({ getContext: () => ({}) }, ctx.ui);
  g.loadLevel(4); g.state = 'playing';
  const total = g.world.goldTotal;

  for (let f = 0; f < 2500; f++) {
    const inp = mkInput([-1, 0, 1][Math.floor(rnd() * 3)], [-1, 0, 1][Math.floor(rnd() * 3)], rnd() < 0.02, rnd() < 0.02);
    g.update(inp);
    if (g.state !== 'playing') { g.loadLevel(4); g.state = 'playing'; continue; }

    const w = g.world;    // レベル再読込で差し替わるので毎フレーム取り直す
    let onMap = 0;
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (w.gold[r][c]) onMap++;
    const carried = g.enemies.filter(e => e.hasGold).length;
    const collected = w.goldTotal - w.goldLeft;

    if (onMap + carried + collected !== total) {
      console.log(`  FAIL@${f}: onMap=${onMap} carried=${carried} collected=${collected} != ${total}`);
      fails++; break;
    }
  }
  console.log('  gold conserved');
}

console.log(`\n${fails === 0 ? '✅ ALL CHECKS PASSED' : `❌ ${fails} FAILURE(S)`}`);
process.exit(fails === 0 ? 0 : 1);

'use strict';

/* ============================================================
   GoldMiner - 基本設定
   ------------------------------------------------------------
   速度は必ず TILE の約数にすること。エンティティの移動は
   「格子に整列している瞬間」にのみ判定するため、約数でないと
   整列が永久に成立せず、壁抜け・浮遊が発生する。
   ============================================================ */

const TILE = 24;
const COLS = 28;
const ROWS = 16;
const W = COLS * TILE;   // 672
const H = ROWS * TILE;   // 384

const FPS = 60;

/* タイル種別 */
const T = {
  EMPTY:  0,
  BRICK:  1,  // 掘れる
  SOLID:  2,  // 掘れない岩盤
  LADDER: 3,
  ROPE:   4,  // ぶら下がる（上端に張られている）
  ESCAPE: 5,  // 金塊を全部取ると LADDER になる隠しハシゴ
};

/* レベル文字マップの対応表 */
const CHAR_TO_TILE = {
  ' ': T.EMPTY,
  '#': T.BRICK,
  '@': T.SOLID,
  'H': T.LADDER,
  '-': T.ROPE,
  'S': T.ESCAPE,
  '$': T.EMPTY,   // 金塊は別レイヤー
  '&': T.EMPTY,   // プレイヤー開始位置
  'X': T.EMPTY,   // 敵開始位置
};

/* 速度（px/frame）— すべて TILE=24 の約数 */
const SPEED = {
  PLAYER_WALK:  3,   // 24/3 = 8 frame/tile
  PLAYER_CLIMB: 3,
  PLAYER_FALL:  4,   // 24/4 = 6 frame/tile
  ENEMY_WALK:   2,   // 24/2 = 12 frame/tile（プレイヤーより遅い）
  ENEMY_CLIMB:  2,
  ENEMY_FALL:   3,   // 24/3 = 8 frame/tile
};

/* タイミング（frame）
   ------------------------------------------------------------
   HOLE_LIFETIME と ENEMY_TRAPPED の大小関係がゲーム性を決める。
   敵は「穴に落ちた時点の穴の残り寿命」だけ埋まるのを待つので:

     残り寿命 >  ENEMY_TRAPPED  → 這い出て逃げる（掘った直後に落ちた敵）
     残り寿命 <= ENEMY_TRAPPED  → 埋まって死ぬ  （時間が経った穴に落ちた敵）

   つまり「追ってくる敵の足元を掘る」＝足止め、
        「敵の進路の先に穴を掘って待つ」＝撃破。
   この差が生まれるよう ENEMY_TRAPPED < HOLE_LIFETIME を必ず保つこと。 */
const TIME = {
  DIG_DURATION:    22,   // 掘るモーション中は操作不能
  HOLE_LIFETIME:   300,  // 穴が塞がるまで（5秒）
  HOLE_WARNING:    72,   // 残りこのフレーム数から点滅開始
  ENEMY_TRAPPED:   170,  // 穴でもがく時間（掘ってから約2.2秒以内に落ちれば逃げられる）
  ENEMY_CLIMB_OUT: 18,   // 穴から這い出るモーション
  ENEMY_RESPAWN:   90,
  DEATH_FREEZE:    70,   // 死亡演出
  LEVEL_CLEAR:     110,  // クリア演出

  /* 敵が金塊を抱えていられる上限。これを過ぎたら必ず落とす。
     上限が無いと「マップ上に金塊ゼロ・敵が保持・はしご出現せず」で
     プレイヤーからは詰みに見える状態が続く。 */
  ENEMY_CARRY:            240,
  ENEMY_PICKUP_COOLDOWN:   90,   // 落とした直後に拾い直さないための猶予
};

/* スコア */
const SCORE = {
  GOLD:        250,
  ENEMY_TRAP:   75,
  ENEMY_CRUSH: 300,
  LEVEL_CLEAR: 1500,
  LIFE_BONUS:   100,
};

const START_LIVES = 3;

/* 敵が金塊を拾う/落とす確率（1フレームあたりの試行ではなく到達時に評価） */
const ENEMY_GOLD_PICKUP_CHANCE = 0.55;
const ENEMY_GOLD_DROP_CHANCE   = 0.02;

/* 配色 */
const COLOR = {
  bg:        '#05070c',
  bgGrid:    '#0b1120',
  brick:     '#a3502c',
  brickTop:  '#c9663a',
  brickDark: '#6b3117',
  brickLine: '#3d1c0d',
  solid:     '#3c4560',
  solidTop:  '#525d7d',
  solidDark: '#242b40',
  ladder:    '#e0b352',
  ladderDk:  '#9c7627',
  rope:      '#c9a227',
  gold:      '#ffc63b',
  goldHi:    '#fff3b0',
  goldDk:    '#b87b12',
  player:    '#4fd1ff',
  playerDk:  '#1c7fa8',
  playerSkin:'#ffd9a8',
  enemy:     '#ff4d5e',
  enemyDk:   '#a01827',
  enemyEye:  '#ffe9a8',
  hole:      '#020306',
};

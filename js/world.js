'use strict';

/* ============================================================
   World - ステージの状態（グリッド / 金塊 / 穴）
   ============================================================ */

class World {
  constructor(levelDef) {
    const lv = parseLevel(levelDef);

    this.name      = lv.name;
    this.hint      = lv.hint;
    this.grid      = lv.grid;
    this.gold      = lv.gold;
    this.spawns    = lv.spawns;
    this.start     = lv.start;
    this.goldTotal = lv.goldTotal;
    this.goldLeft  = lv.goldTotal;
    this.goldOnMap = lv.goldTotal;

    this.escapeRevealed = false;

    /** key = r*COLS+c -> { c, r, timer } */
    this.holes = new Map();

    /** 穴に嵌っている敵のセル。プレイヤーはこの上を走れる（頭を踏み台にする）。 */
    this.trappedCells = new Set();
  }

  /** そのマスに、もがいている敵がいるか */
  trappedAt(c, r) {
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
    return this.trappedCells.has(this.key(c, r));
  }

  /* ---------- タイル問い合わせ ---------- */

  /** 画面外は「壁」扱い。ただし上方向だけは抜けられる（脱出用）。 */
  tile(c, r) {
    if (c < 0 || c >= COLS || r >= ROWS) return T.SOLID;
    if (r < 0) return T.EMPTY;
    return this.grid[r][c];
  }

  /** 通り抜けできないタイルか */
  isBlocked(c, r) {
    const t = this.tile(c, r);
    return t === T.BRICK || t === T.SOLID;
  }

  isLadder(c, r) {
    const t = this.tile(c, r);
    if (t === T.LADDER) return true;
    // 隠しはしごは出現後のみ登れる
    return t === T.ESCAPE && this.escapeRevealed;
  }

  isRope(c, r) {
    return this.tile(c, r) === T.ROPE;
  }

  /**
   * (c,r) に静止していられるか。
   *  - そのマスがはしご/ロープ
   *  - 真下がはしご
   *  - 真下が塞がっている
   */
  isSupported(c, r) {
    if (this.isLadder(c, r) || this.isRope(c, r)) return true;
    if (this.isLadder(c, r + 1)) return true;
    return this.isBlocked(c, r + 1);
  }

  /* ---------- 穴 ---------- */

  key(c, r) { return r * COLS + c; }

  holeAt(c, r) { return this.holes.get(this.key(c, r)); }

  /** 掘れるか。真上が塞がっていると掘り出せない（本家と同じ）。 */
  canDig(c, r) {
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
    if (this.grid[r][c] !== T.BRICK) return false;
    if (this.holes.has(this.key(c, r))) return false;
    if (this.isBlocked(c, r - 1)) return false;      // 掘った土の出口がない
    return true;
  }

  /** 掘削完了の瞬間に呼ばれる（掘削モーション自体は Player.digTimer が持つ） */
  dig(c, r) {
    this.grid[r][c] = T.EMPTY;
    this.holes.set(this.key(c, r), { c, r, timer: TIME.HOLE_LIFETIME });
  }

  /**
   * 穴の寿命を進める。塞がった穴の配列を返す（潰されたエンティティの判定用）。
   */
  updateHoles() {
    const filled = [];
    for (const [k, h] of this.holes) {
      h.timer--;
      if (h.timer <= 0) {
        this.grid[h.r][h.c] = T.BRICK;
        this.holes.delete(k);
        filled.push(h);
      }
    }
    return filled;
  }

  /* ---------- 金塊 ----------
     gold[][]   … 今マップ上に「見えている」金塊
     goldOnMap  … その個数
     goldLeft   … プレイヤーがまだ回収していない金塊（マップ上 ＋ 敵が保持中）
     敵が拾っても goldLeft は減らない。減らせるのはプレイヤーだけ。

     不変条件: goldOnMap + 敵が保持中の数 + 回収済み === goldTotal
     金塊を1つでも消すとステージが永久にクリア不能になる。 */

  hasGold(c, r) {
    return r >= 0 && r < ROWS && c >= 0 && c < COLS && this.gold[r][c];
  }

  /** プレイヤーが回収。全部集まれば隠しはしごを出す。 */
  takeGoldByPlayer(c, r) {
    if (!this.hasGold(c, r)) return false;
    this.gold[r][c] = false;
    this.goldOnMap--;
    this.goldLeft--;
    if (this.goldLeft <= 0) this.revealEscape();
    return true;
  }

  /** 敵が拾う（マップから消えるだけ。総数は変わらない） */
  takeGoldByEnemy(c, r) {
    if (!this.hasGold(c, r)) return false;
    this.gold[r][c] = false;
    this.goldOnMap--;
    return true;
  }

  /** その位置に金塊を置けるか（空きマス・穴でない・浮かない） */
  canPlaceGold(c, r) {
    if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return false;
    if (this.gold[r][c]) return false;
    if (this.grid[r][c] !== T.EMPTY) return false;
    if (this.holes.has(this.key(c, r))) return false;
    return this.isSupported(c, r);
  }

  /**
   * 敵が金塊を落とす。(c,r) に置けなければ最寄りの置けるマスを探す。
   * どこにも置けなければ false を返す。呼び出し側は金塊を捨ててはならない
   * （持ったままにする）。支えの無いマスには決して置かない — 空中の金塊は
   * 取りに行けず、それ自体が詰みになる。
   */
  placeGoldNear(c, r) {
    if (this.canPlaceGold(c, r)) { this.gold[r][c] = true; this.goldOnMap++; return true; }

    for (let radius = 1; radius <= Math.max(COLS, ROWS); radius++) {
      for (let dr = -radius; dr <= radius; dr++) {
        for (let dc = -radius; dc <= radius; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== radius) continue;
          const nc = c + dc, nr = r + dr;
          if (this.canPlaceGold(nc, nr)) { this.gold[nr][nc] = true; this.goldOnMap++; return true; }
        }
      }
    }
    return false;
  }

  revealEscape() {
    this.escapeRevealed = true;
  }

  get allGoldCollected() {
    return this.goldLeft <= 0;
  }
}

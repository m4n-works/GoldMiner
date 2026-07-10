'use strict';

/* ============================================================
   Entity / Player / Enemy
   ------------------------------------------------------------
   移動モデル:
     ・x,y は 24px ボックスの左上（常に整数）
     ・移動は「両軸が格子に整列している瞬間」にのみ開始する
     ・開始したら次の整列まで同じ軸を進み続ける（速度は TILE の約数）
   これにより壁抜け・宙吊り・斜め移動が原理的に起きない。
   ============================================================ */

class Entity {
  constructor(c, r, speed, climbSpeed, fallSpeed) {
    this.x = c * TILE;
    this.y = r * TILE;
    this.speed      = speed;
    this.climbSpeed = climbSpeed;
    this.fallSpeed  = fallSpeed;

    this.stepDx = 0;
    this.stepDy = 0;
    this.face   = 1;      // 1=右, -1=左
    this.falling = false;
    this.dropRow = -1;    // ロープから飛び降りた行（再掴み防止）
    this.moving  = false;
    this.anim    = 0;     // アニメ用カウンタ
  }

  get alignedX() { return this.x % TILE === 0; }
  get alignedY() { return this.y % TILE === 0; }
  get aligned()  { return this.alignedX && this.alignedY; }

  /** 整列時のみ正しい。非整列時は「中心が属するマス」を返す */
  get col() { return Math.floor((this.x + TILE / 2) / TILE); }
  get row() { return Math.floor((this.y + TILE / 2) / TILE); }

  setCell(c, r) {
    this.x = c * TILE;
    this.y = r * TILE;
    this.stepDx = this.stepDy = 0;
    this.falling = false;
    this.dropRow = -1;
  }

  /* ---------- 通行判定のフック ----------
     Player と Enemy で「何を壁とみなすか」が違うのでここで分岐させる。 */

  blockedFor(world, c, r) { return world.isBlocked(c, r); }

  supportedAt(world, c, r) { return world.isSupported(c, r); }

  /* ---------- 落下 ---------- */

  canLand(world, c, r) {
    if (world.isLadder(c, r)) return true;
    if (world.isRope(c, r) && this.dropRow !== r) return true;
    if (this.blockedFor(world, c, r + 1)) return true;
    if (world.isLadder(c, r + 1)) return true;
    return false;
  }

  doFall(world) {
    if (this.alignedY) {
      const c = this.x / TILE, r = this.y / TILE;
      if (this.canLand(world, c, r)) {
        this.falling = false;
        this.dropRow = -1;
        this.stepDx = this.stepDy = 0;
        if (this.onLanded) this.onLanded();
        return;
      }
    }
    this.y += this.fallSpeed;
    if (this.y > (ROWS - 1) * TILE) this.y = (ROWS - 1) * TILE;   // 安全弁
  }

  /* ---------- 移動 ---------- */

  /** 整列時に呼ぶ。1マス分の移動を開始する。 */
  tryStartMove(world, dx, dy) {
    const c = this.x / TILE, r = this.y / TILE;

    if (dy < 0) {
      // 上へはハシゴの中からのみ
      if (r > 0 && world.isLadder(c, r) && !this.blockedFor(world, c, r - 1)) {
        this.stepDx = 0; this.stepDy = -1;
        this.y -= this.climbSpeed;
        this.moving = true;
        return true;
      }
      return false;
    }

    if (dy > 0) {
      if (this.blockedFor(world, c, r + 1)) return false;
      // ロープからの飛び降り
      if (world.isRope(c, r) && !world.isLadder(c, r + 1)) {
        this.falling = true;
        this.dropRow = r;
        this.moving  = false;
        return true;
      }
      this.stepDx = 0; this.stepDy = 1;
      this.y += this.climbSpeed;
      this.moving = true;
      return true;
    }

    if (dx !== 0) {
      this.face = dx;
      if (this.blockedFor(world, c + dx, r)) return false;
      this.stepDx = dx; this.stepDy = 0;
      this.x += dx * this.speed;
      this.moving = true;
      return true;
    }

    return false;
  }

  /** 移動後に整列したら、支えが無いか調べて落下に移る */
  afterMove(world) {
    if (!this.aligned) return;
    this.stepDx = this.stepDy = 0;
    const c = this.x / TILE, r = this.y / TILE;
    if (!this.supportedAt(world, c, r)) {
      this.falling = true;
      this.dropRow = -1;
    }
  }

  /** 進行中の移動を継続する。継続したら true */
  continueMove(world) {
    if (!this.alignedX) {
      this.x += this.stepDx * this.speed;
      this.afterMove(world);
      return true;
    }
    if (!this.alignedY) {
      this.y += this.stepDy * this.climbSpeed;
      this.afterMove(world);
      return true;
    }
    return false;
  }

  /** 矩形の重なり（少し内側で判定して理不尽死を減らす） */
  overlaps(other, inset = 7) {
    return this.x + TILE - inset > other.x + inset &&
           this.x + inset < other.x + TILE - inset &&
           this.y + TILE - inset > other.y + inset &&
           this.y + inset < other.y + TILE - inset;
  }
}

/* ============================================================
   Player
   ============================================================ */

class Player extends Entity {
  constructor(c, r) {
    super(c, r, SPEED.PLAYER_WALK, SPEED.PLAYER_CLIMB, SPEED.PLAYER_FALL);
    this.digTimer   = 0;
    this.pendingDig = null;
    this.digDir     = 1;
    this.dead       = false;
  }

  get isDigging() { return this.digTimer > 0; }

  onLanded() { Sfx.land(); }

  /* もがいている敵は「壁」であり「床」でもある。
     → その上を走れるが、そのマスには入れない。 */
  blockedFor(world, c, r) {
    return world.isBlocked(c, r) || world.trappedAt(c, r);
  }

  supportedAt(world, c, r) {
    return world.isSupported(c, r) || world.trappedAt(c, r + 1);
  }

  update(world, input, game) {
    this.anim++;

    /* 掘削モーション中は完全に硬直 */
    if (this.digTimer > 0) {
      this.digTimer--;
      if (this.digTimer === 0 && this.pendingDig) {
        world.dig(this.pendingDig.c, this.pendingDig.r);
        this.pendingDig = null;
      }
      return;
    }

    if (this.falling) {
      this.doFall(world);
      this.collect(world, game);
      return;
    }

    /* 掘る（完全整列 & 固い足場の上でのみ） */
    if (this.aligned && (input.digLeft || input.digRight)) {
      if (this.tryDig(world, input.digLeft ? -1 : 1, game)) return;
    }

    /* 進行中の移動を優先して完了させる */
    if (this.continueMove(world)) {
      this.collect(world, game);
      return;
    }

    /* 新しい入力を受理。縦を先に試し、ダメなら横。 */
    let moved = false;
    if (input.dy !== 0) moved = this.tryStartMove(world, 0, input.dy);
    if (!moved && input.dx !== 0) moved = this.tryStartMove(world, input.dx, 0);

    this.moving = moved;
    if (!moved) {
      // 支えを失っていないか（穴が開いた / 踏んでいた敵が消えた 等）
      const c = this.x / TILE, r = this.y / TILE;
      if (!this.supportedAt(world, c, r)) { this.falling = true; this.dropRow = -1; }
    }

    this.collect(world, game);
  }

  tryDig(world, dir, game) {
    const c = this.x / TILE, r = this.y / TILE;

    if (world.isLadder(c, r) || world.isRope(c, r)) return false;
    if (!world.isBlocked(c, r + 1)) return false;      // 足場が無いと掘れない

    const tc = c + dir, tr = r + 1;
    if (!world.canDig(tc, tr)) return false;
    if (game.enemyAtCell(tc, tr)) return false;

    this.face       = dir;
    this.digDir     = dir;
    this.digTimer   = TIME.DIG_DURATION;
    this.pendingDig = { c: tc, r: tr };
    Sfx.dig();
    return true;
  }

  collect(world, game) {
    const c = this.col, r = this.row;
    if (world.hasGold(c, r)) {
      world.takeGoldByPlayer(c, r);
      game.onGoldCollected();
    }
  }
}

/* ============================================================
   Enemy
   ============================================================ */

const E_NORMAL   = 0;
const E_TRAPPED  = 1;
const E_CLIMBOUT = 2;
const E_DEAD     = 3;

class Enemy extends Entity {
  constructor(c, r) {
    super(c, r, SPEED.ENEMY_WALK, SPEED.ENEMY_CLIMB, SPEED.ENEMY_FALL);
    this.state       = E_NORMAL;
    this.trapTimer   = 0;
    this.climbTimer  = 0;
    this.climbFrom   = null;
    this.climbTo     = null;
    this.respawnTimer = 0;
    this.hasGold        = false;
    this.carryTimer     = 0;   // 抱えていられる残り時間。0 になったら必ず落とす
    this.pickupCooldown = 0;   // 落とした直後の拾い直し防止
  }

  get isDead() { return this.state === E_DEAD; }

  /* 本家と同じ非対称ルール:
     プレイヤーは掘った穴を通り抜けて落ちていくが、
     敵は穴の底に嵌って出られなくなる（穴の下が空洞でも同じ）。 */
  canLand(world, c, r) {
    if (world.holeAt(c, r)) return true;
    return super.canLand(world, c, r);
  }

  update(world, game) {
    this.anim++;

    // 抱え込みの計時は状態に関わらず毎フレーム進める
    if (this.pickupCooldown > 0) this.pickupCooldown--;
    if (this.hasGold && this.carryTimer > 0) this.carryTimer--;

    switch (this.state) {
      case E_DEAD:     this.updateDead(world, game);     return;
      case E_CLIMBOUT: this.updateClimbOut(world);       return;
      case E_TRAPPED:  this.updateTrapped(world, game);  return;
    }

    if (this.falling) {
      this.doFall(world);
      this.checkTrap(world);
      return;
    }

    if (this.continueMove(world)) return;

    /* --- ここから先は完全整列している --- */
    if (this.checkTrap(world)) return;

    const c = this.x / TILE, r = this.y / TILE;

    // 静止中に足場を失った場合（真下を掘られた等）も落ちる
    if (!this.supportedAt(world, c, r)) {
      this.falling = true;
      this.dropRow = -1;
      return;
    }

    this.handleGold(world);

    const p = game.player;

    let step = firstStepToward(world, c, r, p.col, p.row);
    if (!step) step = greedyStep(world, c, r, p.col, p.row);
    if (!step) return;

    // 敵同士は重ならない
    const tc = c + step.dc, tr = r + step.dr;
    if (game.enemyAtCell(tc, tr, this)) return;

    this.tryStartMove(world, step.dc, step.dr);
  }

  /** 穴に嵌ったか */
  checkTrap(world) {
    if (!this.aligned || this.falling) return false;
    const c = this.x / TILE, r = this.y / TILE;
    if (world.holeAt(c, r)) {
      this.state     = E_TRAPPED;
      this.trapTimer = TIME.ENEMY_TRAPPED;
      this.stepDx = this.stepDy = 0;
      // 穴に落ちた敵は金塊を穴の縁に落とす。これがプレイヤーの確実な回収手段。
      this.dropGold(world, c, r - 1);
      return true;
    }
    return false;
  }

  updateTrapped(world, game) {
    // 穴が塞がったかどうかは Game 側で判定する（潰され死）
    const c = this.x / TILE, r = this.y / TILE;

    // 掘り直された等で穴が消えた
    if (!world.holeAt(c, r)) { this.state = E_NORMAL; return; }

    if (--this.trapTimer > 0) return;

    // 這い上がる方向を決める（プレイヤー側を優先）
    const prefer = Math.sign(game.player.col - c) || this.face || 1;
    const dirs = [prefer, -prefer];

    for (const d of dirs) {
      const tc = c + d, tr = r - 1;
      if (tc < 0 || tc >= COLS || tr < 0) continue;
      if (world.isBlocked(tc, tr)) continue;
      if (world.isBlocked(c, r - 1)) continue;   // 頭上が塞がっている
      if (game.enemyAtCell(tc, tr, this)) continue;

      this.state      = E_CLIMBOUT;
      this.climbTimer = TIME.ENEMY_CLIMB_OUT;
      this.climbFrom  = { x: this.x, y: this.y };
      this.climbTo    = { x: tc * TILE, y: tr * TILE };
      this.face       = d;
      return;
    }

    // 出られない → もがき直し
    this.trapTimer = TIME.ENEMY_TRAPPED;
  }

  updateClimbOut(world) {
    this.climbTimer--;
    const t = 1 - this.climbTimer / TIME.ENEMY_CLIMB_OUT;

    this.x = Math.round(this.climbFrom.x + (this.climbTo.x - this.climbFrom.x) * t);
    this.y = Math.round(this.climbFrom.y + (this.climbTo.y - this.climbFrom.y) * t);

    if (this.climbTimer <= 0) {
      // 必ず格子にスナップして整列を回復する
      this.x = this.climbTo.x;
      this.y = this.climbTo.y;
      this.stepDx = this.stepDy = 0;
      this.state  = E_NORMAL;
      this.afterMove(world);
    }
  }

  updateDead(world, game) {
    if (--this.respawnTimer > 0) return;
    const cell = game.findRespawnCell(this);
    this.setCell(cell.c, cell.r);
    this.state = E_NORMAL;
    // 埋められた時に置き場所が無くて持ち越した金塊があれば、ここで返す
    this.dropGold(world, cell.c, cell.r);
  }

  /** 穴に埋められて死ぬ */
  kill(world, game) {
    if (this.state === E_DEAD) return;
    // 這い出る途中に潰された場合は座標が格子上に無いので col/row を使う。
    // 置けなければ持ったままにする（捨てるとステージがクリア不能になる）。
    this.dropGold(world, this.col, this.row - 1);
    this.state = E_DEAD;
    this.respawnTimer = TIME.ENEMY_RESPAWN;
    this.falling = false;
    this.stepDx = this.stepDy = 0;
    Sfx.enemyDie();
  }

  /** 金塊を手放す。置き場所が無ければ持ったまま false を返す。 */
  dropGold(world, c, r) {
    if (!this.hasGold) return true;
    if (!world.placeGoldNear(c, r)) return false;
    this.hasGold = false;
    this.pickupCooldown = TIME.ENEMY_PICKUP_COOLDOWN;
    return true;
  }

  handleGold(world) {
    const c = this.x / TILE, r = this.y / TILE;

    if (this.hasGold) {
      // 抱え込みの上限に達したら必ず手放す。上限が無いと
      // 「マップ上に金塊が無いのにクリアできない」状態が延々と続く。
      if (this.carryTimer <= 0 || Math.random() < ENEMY_GOLD_DROP_CHANCE) {
        this.dropGold(world, c, r);
      }
      return;
    }

    if (this.pickupCooldown > 0) return;

    if (world.hasGold(c, r) && Math.random() < ENEMY_GOLD_PICKUP_CHANCE) {
      world.takeGoldByEnemy(c, r);
      this.hasGold    = true;
      this.carryTimer = TIME.ENEMY_CARRY;
    }
  }
}

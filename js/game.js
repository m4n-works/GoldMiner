'use strict';

/* ============================================================
   Game - 状態機械とルール判定
   ============================================================ */

const S_TITLE     = 'title';
const S_PLAYING   = 'playing';
const S_DYING     = 'dying';
const S_CLEAR     = 'clear';
const S_GAMEOVER  = 'gameover';
const S_ALLCLEAR  = 'allclear';
const S_PAUSED    = 'paused';

class Game {
  constructor(canvas, ui) {
    this.renderer = new Renderer(canvas);
    this.ui = ui;

    this.state      = S_TITLE;
    this.levelIndex = 0;
    this.score      = 0;
    this.lives      = START_LIVES;
    this.timer      = 0;
    this.playerHidden = false;

    this.world   = null;
    this.player  = null;
    this.enemies = [];

    this.loadLevel(0);
  }

  /* ---------- ライフサイクル ---------- */

  loadLevel(i) {
    this.levelIndex = i;
    this.world   = new World(LEVELS[i]);
    this.player  = new Player(this.world.start.c, this.world.start.r);
    this.enemies = this.world.spawns.map(s => new Enemy(s.c, s.r));
    this.playerHidden = false;
    this.timer = 0;
    this.carriedHintShown = false;
    this.syncHud();
  }

  restartLevel() {
    this.loadLevel(this.levelIndex);
    this.state = S_PLAYING;
  }

  startGame() {
    this.score = 0;
    this.lives = START_LIVES;
    this.loadLevel(0);
    this.state = S_PLAYING;
    this.announceLevel();
  }

  announceLevel() {
    const lv = this.world;
    let msg = `STAGE ${this.levelIndex + 1} — ${lv.name}`;
    if (lv.hint) msg += `　/　${lv.hint}`;
    this.ui.toast(msg, 2600);
  }

  nextLevel() {
    if (this.levelIndex + 1 >= LEVELS.length) {
      this.state = S_ALLCLEAR;
      Sfx.clear();
      this.ui.showOverlay('allclear', this);
      return;
    }
    this.loadLevel(this.levelIndex + 1);
    this.state = S_PLAYING;
    this.announceLevel();
  }

  /* ---------- 問い合わせ（エンティティから使う） ---------- */

  enemyAtCell(c, r, except = null) {
    for (const e of this.enemies) {
      if (e === except || e.isDead) continue;
      if (e.col === c && e.row === r) return e;
    }
    return null;
  }

  findRespawnCell(enemy) {
    const p = this.player;
    const free = (c, r) =>
      !this.world.isBlocked(c, r) &&
      !this.world.holeAt(c, r) &&
      !this.enemyAtCell(c, r, enemy) &&
      !(p.col === c && p.row === r) &&
      this.world.isSupported(c, r);

    const dist = (c, r) => Math.abs(c - p.col) + Math.abs(r - p.row);

    // まずは元の湧き位置から、プレイヤーから遠い順に
    const spawns = this.world.spawns
      .filter(s => free(s.c, s.r))
      .sort((a, b) => dist(b.c, b.r) - dist(a.c, a.r));
    if (spawns.length) return spawns[0];

    // 次善: 上の方の足場
    let best = null, bestD = -1;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!free(c, r)) continue;
        const d = dist(c, r);
        if (d > bestD) { bestD = d; best = { c, r }; }
      }
    }
    return best || { c: 0, r: 0 };
  }

  onGoldCollected() {
    this.score += SCORE.GOLD;
    Sfx.gold();
    this.renderer.burst(this.player.x + TILE / 2, this.player.y + TILE / 2, COLOR.gold, 12, 2.4);
    this.syncHud();

    if (this.world.allGoldCollected) {
      Sfx.escape();
      this.ui.toast('金塊を全て回収！ 光る はしご を登って脱出せよ', 2600);
      this.renderer.addShake(3);
    }
  }

  /* ---------- 更新 ---------- */

  update(input) {
    this.renderer.updateParticles();

    switch (this.state) {
      case S_PLAYING: this.updatePlaying(input); break;

      case S_DYING:
        this.timer--;
        this.playerHidden = (Math.floor(this.timer / 5) % 2) === 0;
        if (this.timer <= 0) {
          this.lives--;
          this.syncHud();
          if (this.lives <= 0) {
            this.state = S_GAMEOVER;
            Sfx.gameover();
            this.ui.showOverlay('gameover', this);
          } else {
            this.restartLevel();
          }
        }
        break;

      case S_CLEAR:
        this.timer--;
        if (this.timer <= 0) this.nextLevel();
        break;
    }
  }

  updatePlaying(input) {
    const world = this.world;

    /* もがいている敵の位置を先に確定させる。
       プレイヤーはこのマスを床として踏める（＝敵の頭の上を走れる）。 */
    world.trappedCells.clear();
    for (const e of this.enemies) {
      if (e.state === E_TRAPPED) world.trappedCells.add(world.key(e.col, e.row));
    }

    this.player.update(world, input, this);
    for (const e of this.enemies) e.update(world, this);

    /* 穴の埋め戻し → 巻き込み判定 */
    const filled = world.updateHoles();
    for (const h of filled) {
      Sfx.fill();
      this.renderer.burst(h.c * TILE + TILE / 2, h.r * TILE + TILE / 2, COLOR.brick, 8, 1.8);

      for (const e of this.enemies) {
        if (e.isDead) continue;
        if (e.col === h.c && e.row === h.r) {
          e.kill(world, this);
          this.score += SCORE.ENEMY_CRUSH;
          this.renderer.burst(h.c * TILE + TILE / 2, h.r * TILE + TILE / 2, COLOR.enemy, 16, 3);
          this.renderer.addShake(4);
          this.syncHud();
        }
      }

      if (this.player.col === h.c && this.player.row === h.r) {
        this.killPlayer('レンガに埋められた');
        return;
      }
    }

    /* 敵との接触 */
    for (const e of this.enemies) {
      if (e.isDead) continue;
      // 穴に嵌っている敵は踏み台になる（触れても死なない）
      if (e.state === E_TRAPPED) continue;
      if (this.player.overlaps(e)) {
        this.killPlayer('見つかった');
        return;
      }
    }

    /* マップ上から金塊が消えたのにクリアできない＝敵が抱えている。
       黙っていると「全部取ったのに進めない」バグにしか見えないので必ず伝える。 */
    if (!world.allGoldCollected && world.goldOnMap === 0 && !this.carriedHintShown) {
      this.carriedHintShown = true;
      this.ui.toast('敵が金塊を持ち逃げしている！穴に落として取り返せ', 3200);
    }
    if (world.goldOnMap > 0) this.carriedHintShown = false;

    /* 脱出判定 */
    if (world.allGoldCollected && this.player.row === 0 && this.player.aligned) {
      this.clearLevel();
    }
  }

  killPlayer(reason) {
    if (this.state !== S_PLAYING) return;
    this.state = S_DYING;
    this.timer = TIME.DEATH_FREEZE;
    this.playerHidden = false;
    Sfx.death();
    this.renderer.burst(this.player.x + TILE / 2, this.player.y + TILE / 2, COLOR.player, 20, 3);
    this.renderer.addShake(5);
    this.ui.toast(reason, 1400);
  }

  clearLevel() {
    this.state = S_CLEAR;
    this.timer = TIME.LEVEL_CLEAR;
    this.score += SCORE.LEVEL_CLEAR + this.lives * SCORE.LIFE_BONUS;
    Sfx.clear();
    this.renderer.burst(this.player.x + TILE / 2, this.player.y + TILE / 2, COLOR.gold, 30, 3.5);
    this.syncHud();
    this.ui.toast(`STAGE ${this.levelIndex + 1} クリア！`, 1800);
  }

  togglePause() {
    if (this.state === S_PLAYING) {
      this.state = S_PAUSED;
      this.ui.showOverlay('paused', this);
    } else if (this.state === S_PAUSED) {
      this.state = S_PLAYING;
      this.ui.hideOverlay();
    }
  }

  /* ---------- 描画 ---------- */

  render() {
    this.renderer.draw(this);

    if (this.state === S_DYING) {
      const a = 0.35 * (this.timer / TIME.DEATH_FREEZE);
      this.renderer.flash(COLOR.danger, a);
    } else if (this.state === S_CLEAR) {
      const a = 0.3 * Math.abs(Math.sin(this.timer * 0.15));
      this.renderer.flash(COLOR.gold, a);
    }
  }

  syncHud() {
    this.ui.setScore(this.score);
    this.ui.setLevel(this.levelIndex + 1);
    this.ui.setGold(this.world.goldTotal - this.world.goldLeft, this.world.goldTotal);
    this.ui.setLives(this.lives);
  }
}

'use strict';

/* ============================================================
   Renderer - すべて Canvas のベクター描画（外部画像なし）
   ============================================================ */

const RS = 2;   // レンダースケール（内部解像度倍率）

class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.canvas.width  = W * RS;
    this.canvas.height = H * RS;
    this.ctx = canvas.getContext('2d');
    this.particles = [];
    this.shake = 0;
    this.t = 0;
  }

  /* ---------- パーティクル ---------- */

  burst(x, y, color, count = 10, power = 2.2) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = Math.random() * power + 0.4;
      this.particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s - 0.8,
        life: 26 + Math.random() * 14,
        max: 40,
        color,
        size: 1 + Math.random() * 2,
      });
    }
  }

  addShake(n) { this.shake = Math.min(6, this.shake + n); }

  updateParticles() {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.12;
      p.vx *= 0.98;
      if (--p.life <= 0) this.particles.splice(i, 1);
    }
    if (this.shake > 0) this.shake *= 0.86;
    if (this.shake < 0.05) this.shake = 0;
  }

  /* ---------- メイン ---------- */

  draw(game) {
    const ctx = this.ctx;
    this.t++;

    ctx.save();
    ctx.setTransform(RS, 0, 0, RS, 0, 0);

    if (this.shake > 0) {
      ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake);
    }

    this.drawBackground(ctx);

    const world = game.world;
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        this.drawTile(ctx, world, c, r);
      }
    }

    this.drawHoles(ctx, world);
    this.drawGold(ctx, world);

    for (const e of game.enemies) if (!e.isDead) this.drawEnemy(ctx, e);

    if (game.player && !game.playerHidden) this.drawPlayer(ctx, game.player, world);

    this.drawDigging(ctx, game);
    this.drawParticles(ctx);

    ctx.restore();
  }

  drawBackground(ctx) {
    ctx.fillStyle = COLOR.bg;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = COLOR.bgGrid;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let c = 0; c <= COLS; c++) { ctx.moveTo(c * TILE + 0.5, 0); ctx.lineTo(c * TILE + 0.5, H); }
    for (let r = 0; r <= ROWS; r++) { ctx.moveTo(0, r * TILE + 0.5); ctx.lineTo(W, r * TILE + 0.5); }
    ctx.stroke();
  }

  drawTile(ctx, world, c, r) {
    const t = world.grid[r][c];
    const x = c * TILE, y = r * TILE;

    switch (t) {
      case T.BRICK:  this.drawBrick(ctx, x, y); break;
      case T.SOLID:  this.drawSolid(ctx, x, y); break;
      case T.LADDER: this.drawLadder(ctx, x, y, false); break;
      case T.ROPE:   this.drawRope(ctx, x, y); break;
      case T.ESCAPE:
        if (world.escapeRevealed) this.drawLadder(ctx, x, y, true);
        break;
    }
  }

  drawBrick(ctx, x, y) {
    ctx.fillStyle = COLOR.brick;
    ctx.fillRect(x, y, TILE, TILE);

    // 上面ハイライト / 下面シャドウ
    ctx.fillStyle = COLOR.brickTop;
    ctx.fillRect(x, y, TILE, 3);
    ctx.fillStyle = COLOR.brickDark;
    ctx.fillRect(x, y + TILE - 3, TILE, 3);
    ctx.fillRect(x + TILE - 3, y, 3, TILE);

    // 目地
    ctx.strokeStyle = COLOR.brickLine;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x, y + TILE / 2 + 0.5); ctx.lineTo(x + TILE, y + TILE / 2 + 0.5);
    ctx.moveTo(x + TILE / 2 + 0.5, y); ctx.lineTo(x + TILE / 2 + 0.5, y + TILE / 2);
    ctx.moveTo(x + 0.5, y + TILE / 2); ctx.lineTo(x + 0.5, y + TILE);
    ctx.stroke();
  }

  drawSolid(ctx, x, y) {
    ctx.fillStyle = COLOR.solid;
    ctx.fillRect(x, y, TILE, TILE);
    ctx.fillStyle = COLOR.solidTop;
    ctx.fillRect(x, y, TILE, 2);
    ctx.fillStyle = COLOR.solidDark;
    ctx.fillRect(x, y + TILE - 4, TILE, 4);

    // 岩肌のノイズ（座標から決まる固定パターン）
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 4; i++) {
      const px = x + ((x * 7 + y * 13 + i * 29) % (TILE - 4)) + 2;
      const py = y + ((x * 11 + y * 5 + i * 17) % (TILE - 6)) + 3;
      ctx.fillRect(px, py, 2, 2);
    }
  }

  drawLadder(ctx, x, y, glow) {
    if (glow) {
      ctx.save();
      ctx.shadowColor = COLOR.gold;
      ctx.shadowBlur = 8;
    }
    const rail = glow ? COLOR.gold : COLOR.ladder;
    const dark = glow ? COLOR.goldDk : COLOR.ladderDk;

    ctx.fillStyle = rail;
    ctx.fillRect(x + 3, y, 3, TILE);
    ctx.fillRect(x + TILE - 6, y, 3, TILE);

    ctx.fillStyle = dark;
    ctx.fillRect(x + 3, y + 5, TILE - 9, 2);
    ctx.fillRect(x + 3, y + 15, TILE - 9, 2);
    ctx.fillStyle = rail;
    ctx.fillRect(x + 3, y + 4, TILE - 9, 2);
    ctx.fillRect(x + 3, y + 14, TILE - 9, 2);

    if (glow) ctx.restore();
  }

  drawRope(ctx, x, y) {
    const sag = Math.sin((x * 0.05) + this.t * 0.04) * 0.8;
    ctx.strokeStyle = COLOR.rope;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y + 4);
    ctx.quadraticCurveTo(x + TILE / 2, y + 5 + sag, x + TILE, y + 4);
    ctx.stroke();

    ctx.fillStyle = COLOR.goldDk;
    ctx.fillRect(x + TILE / 2 - 1, y + 4 + sag, 2, 3);
  }

  drawHoles(ctx, world) {
    for (const h of world.holes.values()) {
      const x = h.c * TILE, y = h.r * TILE;

      ctx.fillStyle = COLOR.hole;
      ctx.fillRect(x, y, TILE, TILE);

      // 掘り跡のギザギザな縁
      ctx.fillStyle = 'rgba(163,80,44,0.35)';
      ctx.fillRect(x, y, TILE, 2);
      ctx.fillRect(x, y, 2, TILE);
      ctx.fillRect(x + TILE - 2, y, 2, TILE);

      // 埋め戻し直前は点滅 + レンガが再生していく
      if (h.timer <= TIME.HOLE_WARNING) {
        const p = 1 - h.timer / TIME.HOLE_WARNING;   // 0 → 1
        const blink = (Math.floor(this.t / 4) % 2) === 0;

        ctx.save();
        ctx.globalAlpha = 0.35 + p * 0.5;
        ctx.fillStyle = blink ? COLOR.brickTop : COLOR.brick;
        const hgt = Math.max(2, TILE * p);
        ctx.fillRect(x, y + TILE - hgt, TILE, hgt);
        ctx.restore();
      }
    }
  }

  drawGold(ctx, world) {
    const pulse = 0.5 + 0.5 * Math.sin(this.t * 0.08);

    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        if (!world.gold[r][c]) continue;
        const cx = c * TILE + TILE / 2;
        const cy = r * TILE + TILE / 2 + 2;
        this.drawCoin(ctx, cx, cy, 7, pulse);
      }
    }
  }

  drawCoin(ctx, cx, cy, rad, pulse) {
    ctx.save();
    ctx.shadowColor = COLOR.gold;
    ctx.shadowBlur = 6 + pulse * 6;

    ctx.fillStyle = COLOR.goldDk;
    ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = COLOR.gold;
    ctx.beginPath(); ctx.arc(cx, cy - 0.5, rad - 1.5, 0, Math.PI * 2); ctx.fill();

    ctx.shadowBlur = 0;
    ctx.fillStyle = COLOR.goldHi;
    ctx.beginPath(); ctx.arc(cx - 2, cy - 2.5, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  /* ---------- プレイヤー ---------- */

  drawPlayer(ctx, p, world) {
    const x = p.x, y = p.y;
    const c = p.col, r = p.row;

    const onLadder = world.isLadder(c, r);
    const onRope   = world.isRope(c, r) && !p.falling;

    ctx.save();
    ctx.translate(x + TILE / 2, y + TILE / 2);

    if (p.isDigging) {
      this.drawMiner(ctx, p, 'dig');
    } else if (p.falling) {
      this.drawMiner(ctx, p, 'fall');
    } else if (onRope) {
      this.drawMiner(ctx, p, 'hang');
    } else if (onLadder && p.moving) {
      this.drawMiner(ctx, p, 'climb');
    } else if (onLadder) {
      this.drawMiner(ctx, p, 'climbIdle');
    } else if (p.moving) {
      this.drawMiner(ctx, p, 'walk');
    } else {
      this.drawMiner(ctx, p, 'idle');
    }

    ctx.restore();
  }

  drawMiner(ctx, p, pose) {
    const f = p.face;
    const swing = Math.sin(p.anim * 0.35) * 3;

    // 脚
    ctx.strokeStyle = COLOR.playerDk;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();

    if (pose === 'walk') {
      ctx.moveTo(-1, 3); ctx.lineTo(-1 - swing, 10);
      ctx.moveTo(1, 3);  ctx.lineTo(1 + swing, 10);
    } else if (pose === 'climb' || pose === 'climbIdle') {
      const s = pose === 'climb' ? swing : 2;
      ctx.moveTo(-2, 3); ctx.lineTo(-4, 9 - Math.abs(s) * 0.4);
      ctx.moveTo(2, 3);  ctx.lineTo(4, 9 + Math.abs(s) * 0.4);
    } else if (pose === 'hang') {
      ctx.moveTo(-1, 3); ctx.lineTo(-3, 10);
      ctx.moveTo(1, 3);  ctx.lineTo(3, 10);
    } else if (pose === 'fall') {
      ctx.moveTo(-1, 3); ctx.lineTo(-5, 8);
      ctx.moveTo(1, 3);  ctx.lineTo(5, 8);
    } else {
      ctx.moveTo(-2, 3); ctx.lineTo(-2, 10);
      ctx.moveTo(2, 3);  ctx.lineTo(2, 10);
    }
    ctx.stroke();

    // 胴
    ctx.fillStyle = COLOR.player;
    ctx.fillRect(-4, -4, 8, 8);
    ctx.fillStyle = COLOR.playerDk;
    ctx.fillRect(-4, 1, 8, 2);

    // 腕
    ctx.strokeStyle = COLOR.player;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    if (pose === 'dig') {
      const t = 1 - p.digTimer / TIME.DIG_DURATION;
      const a = Math.sin(t * Math.PI) * 6;
      ctx.moveTo(0, -2); ctx.lineTo(f * (5 + a), 2 + a * 0.6);
    } else if (pose === 'climb' || pose === 'climbIdle') {
      ctx.moveTo(0, -3); ctx.lineTo(-4, -7 + (pose === 'climb' ? swing * 0.5 : 0));
      ctx.moveTo(0, -3); ctx.lineTo(4, -7 - (pose === 'climb' ? swing * 0.5 : 0));
    } else if (pose === 'hang') {
      ctx.moveTo(0, -3); ctx.lineTo(-4, -9);
      ctx.moveTo(0, -3); ctx.lineTo(4, -9);
    } else if (pose === 'fall') {
      ctx.moveTo(0, -3); ctx.lineTo(-6, -7);
      ctx.moveTo(0, -3); ctx.lineTo(6, -7);
    } else {
      ctx.moveTo(0, -2); ctx.lineTo(f * 5, 2 + (pose === 'walk' ? -swing * 0.4 : 0));
    }
    ctx.stroke();

    // 頭
    ctx.fillStyle = COLOR.playerSkin;
    ctx.beginPath(); ctx.arc(0, -8, 4, 0, Math.PI * 2); ctx.fill();

    // ヘルメット + ランプ
    ctx.fillStyle = COLOR.gold;
    ctx.beginPath();
    ctx.arc(0, -9, 4.4, Math.PI, 0);
    ctx.fill();
    ctx.fillRect(-4.4, -9.4, 8.8, 1.6);

    ctx.fillStyle = COLOR.goldHi;
    ctx.beginPath(); ctx.arc(f * 2.4, -9.6, 1.2, 0, Math.PI * 2); ctx.fill();

    // ツルハシ（掘っている時だけ）
    if (pose === 'dig') {
      const t = 1 - p.digTimer / TIME.DIG_DURATION;
      const a = Math.sin(t * Math.PI);
      ctx.save();
      ctx.translate(f * (6 + a * 5), 3 + a * 4);
      ctx.rotate(f * (0.6 + a * 0.8));
      ctx.strokeStyle = '#c8cfe0';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-4, 0); ctx.lineTo(4, 0); ctx.stroke();
      ctx.strokeStyle = '#7a4b22';
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, 5); ctx.stroke();
      ctx.restore();
    }
  }

  /* ---------- 敵 ---------- */

  drawEnemy(ctx, e) {
    ctx.save();
    ctx.translate(e.x + TILE / 2, e.y + TILE / 2);

    const trapped = e.state === E_TRAPPED;
    const shake = trapped ? Math.sin(e.anim * 0.9) * 1.6 : 0;
    ctx.translate(shake, 0);

    const swing = Math.sin(e.anim * 0.3) * 3;

    // 脚
    ctx.strokeStyle = COLOR.enemyDk;
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (e.moving && !e.falling) {
      ctx.moveTo(-1, 3); ctx.lineTo(-1 - swing, 10);
      ctx.moveTo(1, 3);  ctx.lineTo(1 + swing, 10);
    } else {
      ctx.moveTo(-2, 3); ctx.lineTo(-2, 10);
      ctx.moveTo(2, 3);  ctx.lineTo(2, 10);
    }
    ctx.stroke();

    // 胴
    ctx.fillStyle = COLOR.enemy;
    ctx.fillRect(-4.5, -4, 9, 8);
    ctx.fillStyle = COLOR.enemyDk;
    ctx.fillRect(-4.5, 1, 9, 2);

    // 腕
    ctx.strokeStyle = COLOR.enemy;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    if (trapped) {
      ctx.moveTo(0, -3); ctx.lineTo(-5, -9 + shake);
      ctx.moveTo(0, -3); ctx.lineTo(5, -9 - shake);
    } else {
      ctx.moveTo(0, -2); ctx.lineTo(e.face * 5, 2);
    }
    ctx.stroke();

    // 頭（フード）
    ctx.fillStyle = COLOR.enemyDk;
    ctx.beginPath(); ctx.arc(0, -8, 4.6, 0, Math.PI * 2); ctx.fill();

    // 目
    ctx.fillStyle = COLOR.enemyEye;
    ctx.fillRect(e.face * 1.2 - 2.6, -9.4, 2, 2);
    ctx.fillRect(e.face * 1.2 + 0.6, -9.4, 2, 2);

    // 金塊を持っている印
    if (e.hasGold) {
      ctx.save();
      ctx.shadowColor = COLOR.gold;
      ctx.shadowBlur = 6;
      ctx.fillStyle = COLOR.gold;
      ctx.beginPath(); ctx.arc(0, -15, 2.8, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  /* ---------- 掘削中のレンガ ---------- */

  drawDigging(ctx, game) {
    const p = game.player;
    if (!p || !p.isDigging || !p.pendingDig) return;

    const { c, r } = p.pendingDig;
    const x = c * TILE, y = r * TILE;
    const t = 1 - p.digTimer / TIME.DIG_DURATION;   // 0 → 1

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, TILE, TILE);
    ctx.clip();

    // 上から削れていく
    ctx.fillStyle = COLOR.hole;
    ctx.fillRect(x, y, TILE, TILE * t);

    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 0; i < 5; i++) {
      const px = x + ((i * 7 + this.t) % TILE);
      const py = y + TILE * t - (i % 3) * 2;
      ctx.fillRect(px, py, 2, 2);
    }
    ctx.restore();

    if (this.t % 3 === 0) {
      this.burst(x + TILE / 2, y + TILE * t, COLOR.brick, 2, 1.2);
    }
  }

  drawParticles(ctx) {
    for (const p of this.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.max);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  /** 画面全体のフラッシュ（死亡・クリア演出） */
  flash(color, alpha) {
    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(RS, 0, 0, RS, 0, 0);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }
}

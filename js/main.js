'use strict';

/* ============================================================
   main - 入力 / UI / ゲームループ
   ============================================================ */

(function () {

  const canvas = document.getElementById('game');

  /* ---------- 入力 ---------- */

  const keys = Object.create(null);

  const input = {
    get dx() {
      const l = keys['ArrowLeft'] || keys['KeyA'];
      const r = keys['ArrowRight'] || keys['KeyD'];
      return (r ? 1 : 0) - (l ? 1 : 0);
    },
    get dy() {
      const u = keys['ArrowUp'] || keys['KeyW'];
      const d = keys['ArrowDown'] || keys['KeyS'];
      return (d ? 1 : 0) - (u ? 1 : 0);
    },
    get digLeft()  { return !!(keys['KeyZ'] || keys['Comma']); },
    get digRight() { return !!(keys['KeyX'] || keys['Period']); },
  };

  const BLOCK_SCROLL = new Set([
    'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space',
  ]);

  window.addEventListener('keydown', (e) => {
    if (BLOCK_SCROLL.has(e.code)) e.preventDefault();
    Sfx.unlock();

    if (e.repeat) return;
    keys[e.code] = true;

    switch (e.code) {
      case 'KeyP':
        if (game.state === 'playing' || game.state === 'paused') game.togglePause();
        break;

      case 'KeyR':
        if (game.state === 'playing') game.restartLevel();
        break;

      case 'Enter':
      case 'Space':
        handleConfirm();
        break;
    }
  });

  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  /* タッチ操作 */
  document.querySelectorAll('.tbtn').forEach((btn) => {
    const code = btn.dataset.key;
    const on  = (e) => { e.preventDefault(); Sfx.unlock(); keys[code] = true; };
    const off = (e) => { e.preventDefault(); keys[code] = false; };
    btn.addEventListener('pointerdown', on);
    btn.addEventListener('pointerup', off);
    btn.addEventListener('pointerleave', off);
    btn.addEventListener('pointercancel', off);
  });

  /* ---------- UI ---------- */

  const el = {
    score:   document.getElementById('hud-score'),
    level:   document.getElementById('hud-level'),
    gold:    document.getElementById('hud-gold'),
    lives:   document.getElementById('hud-lives'),
    overlay: document.getElementById('overlay'),
    toast:   document.getElementById('toast'),
    sound:   document.getElementById('btn-sound'),
  };

  let toastTimer = 0;

  const ui = {
    setScore(v) { el.score.textContent = String(v).padStart(6, '0'); },
    setLevel(v) { el.level.textContent = v; },
    setGold(got, total) { el.gold.textContent = `${got}/${total}`; },
    setLives(v) { el.lives.textContent = v > 0 ? '♦'.repeat(v) : '—'; },

    toast(msg, ms = 1800) {
      el.toast.textContent = msg;
      el.toast.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.toast.classList.remove('show'), ms);
    },

    hideOverlay() {
      el.overlay.classList.add('hidden');
    },

    showOverlay(kind, g) {
      const inner = el.overlay.querySelector('.overlay-inner');

      if (kind === 'paused') {
        inner.innerHTML = `
          <h1 class="logo">PA<span>USE</span></h1>
          <p class="tagline">一息つけ。金塊は逃げない。</p>
          <button id="btn-resume" class="btn">再開する</button>`;
        inner.querySelector('#btn-resume').onclick = () => g.togglePause();

      } else if (kind === 'gameover') {
        inner.innerHTML = `
          <h1 class="logo" style="color:var(--danger);text-shadow:0 0 24px rgba(255,77,94,.35)">GAME<span>OVER</span></h1>
          <p class="tagline">STAGE ${g.levelIndex + 1} で力尽きた。</p>
          <div class="controls-card"><div class="ctrl-row"><span>最終スコア</span><b style="color:var(--gold);margin-left:auto">${g.score}</b></div></div>
          <p class="hint">&nbsp;</p>
          <button id="btn-retry" class="btn">もう一度</button>`;
        inner.querySelector('#btn-retry').onclick = () => startFromOverlay();

      } else if (kind === 'allclear') {
        inner.innerHTML = `
          <h1 class="logo">ALL<span>CLEAR</span></h1>
          <p class="tagline">全 ${LEVELS.length} ステージ制覇。名採掘者よ。</p>
          <div class="controls-card"><div class="ctrl-row"><span>最終スコア</span><b style="color:var(--gold);margin-left:auto">${g.score}</b></div></div>
          <p class="hint">&nbsp;</p>
          <button id="btn-again" class="btn">最初から</button>`;
        inner.querySelector('#btn-again').onclick = () => startFromOverlay();
      }

      el.overlay.classList.remove('hidden');
    },
  };

  /* ---------- ゲーム ---------- */

  const game = new Game(canvas, ui);

  // デバッグ用ハンドル（コンソールから状態を覗く / 動作確認用）
  window.GoldMiner = { game, Sfx, LEVELS };

  function startFromOverlay() {
    Sfx.unlock();
    ui.hideOverlay();
    game.startGame();
  }

  function handleConfirm() {
    if (game.state === 'title' || game.state === 'gameover' || game.state === 'allclear') {
      startFromOverlay();
    } else if (game.state === 'paused') {
      game.togglePause();
    }
  }

  document.getElementById('btn-start').onclick = startFromOverlay;

  el.sound.onclick = () => {
    Sfx.unlock();
    const on = Sfx.toggle();
    el.sound.textContent = on ? '🔊' : '🔇';
    el.sound.classList.toggle('off', !on);
  };

  /* ---------- ループ（固定タイムステップ） ---------- */

  const STEP = 1000 / FPS;
  let last = performance.now();
  let acc = 0;

  function frame(now) {
    let dt = now - last;
    last = now;
    if (dt > 250) dt = 250;      // タブ復帰時の暴走を防ぐ

    acc += dt;
    let guard = 0;
    while (acc >= STEP && guard++ < 5) {
      game.update(input);
      acc -= STEP;
    }
    if (guard >= 5) acc = 0;

    game.render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);

})();

'use strict';

/* ============================================================
   Sfx - 外部アセット無しの WebAudio 効果音
   ブラウザの自動再生制限があるため、初回の入力で unlock する。
   ============================================================ */

const Sfx = {
  ctx: null,
  enabled: true,

  unlock() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { this.enabled = false; return; }
    this.ctx = new AC();
    if (this.ctx.state === 'suspended') this.ctx.resume();
  },

  /** 単発トーン */
  tone(freq, dur, type = 'square', gain = 0.06, slideTo = null) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g   = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(1, slideTo), t0 + dur);

    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    osc.connect(g).connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  },

  /** ホワイトノイズ（掘る音・崩れる音） */
  noise(dur, gain = 0.05, filterFreq = 900) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);

    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const filt = this.ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = filterFreq;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t0);

    src.connect(filt).connect(g).connect(this.ctx.destination);
    src.start(t0);
  },

  /* ---------- 効果音プリセット ---------- */
  dig()        { this.noise(0.18, 0.05, 700); this.tone(180, 0.12, 'sawtooth', 0.03, 90); },
  gold()       { this.tone(880, 0.07, 'square', 0.05); setTimeout(() => this.tone(1320, 0.12, 'square', 0.05), 60); },
  land()       { this.tone(120, 0.05, 'square', 0.03, 70); },
  climb()      { this.tone(300, 0.03, 'triangle', 0.02); },
  fill()       { this.noise(0.22, 0.07, 500); },
  enemyDie()   { this.tone(420, 0.28, 'sawtooth', 0.05, 60); },
  death()      { this.tone(400, 0.6, 'sawtooth', 0.07, 40); },
  escape()     { [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => this.tone(f, 0.16, 'square', 0.05), i * 90)); },
  clear()      { [523, 659, 784, 1047, 1319].forEach((f, i) => setTimeout(() => this.tone(f, 0.2, 'square', 0.055), i * 110)); },
  gameover()   { [392, 330, 262, 196].forEach((f, i) => setTimeout(() => this.tone(f, 0.35, 'triangle', 0.06), i * 180)); },

  toggle() {
    this.enabled = !this.enabled;
    return this.enabled;
  },
};

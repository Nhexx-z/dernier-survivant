// Son : effets synthétisés (Web Audio, aucun fichier à télécharger) + musique générative qui suit l'intensité.
const GAP = { shoot: 85, kill: 40, hit: 55, gem: 35, coin: 40, nova: 100, bolt: 80, deny: 150, hurt: 120, shotgun: 110, flame: 110, rocket: 120, boom: 70, spit: 120, step: 60 };

export class Audio {
  constructor(settings) {
    this.s = settings; // { master, sfx, music, muted }
    this.ctx = null; this.last = {};
    this.listener = { x: 0, y: 0 };
    this.intensity = 0; this.musicOn = false; this.night = 0;
  }
  init() {
    try {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        const a = this.ctx = new AC();
        this.master = a.createGain(); this.master.connect(a.destination);
        // Compresseur doux : évite la saturation quand tout explose
        this.comp = a.createDynamicsCompressor();
        this.comp.threshold.value = -14; this.comp.ratio.value = 4; this.comp.attack.value = 0.003; this.comp.release.value = 0.2;
        this.comp.connect(this.master);
        this.sfxBus = a.createGain(); this.sfxBus.connect(this.comp);
        this.musBus = a.createGain(); this.musBus.connect(this.comp);
        const len = a.sampleRate;
        this.noiseBuf = a.createBuffer(1, len, a.sampleRate);
        const d = this.noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        this.apply();
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch (e) { this.ctx = null; }
  }
  apply() {
    if (!this.ctx) return;
    const s = this.s;
    this.master.gain.value = s.muted ? 0 : s.master;
    this.sfxBus.gain.value = s.sfx * 0.9;
    this.musBus.gain.value = s.music * 0.35;
  }
  tone(f, dur, type, vol, f2, delay, bus) {
    const a = this.ctx, t = a.currentTime + (delay || 0);
    const o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(Math.max(1, f2), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(bus || this.out);
    o.start(t); o.stop(t + dur + 0.05);
  }
  noise(dur, vol, freq, delay, ftype, bus, q) {
    const a = this.ctx, t = a.currentTime + (delay || 0);
    const s = a.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = a.createBiquadFilter(); f.type = ftype || 'lowpass'; f.frequency.value = freq; if (q) f.Q.value = q;
    const g = a.createGain();
    g.gain.setValueAtTime(Math.max(0.0002, vol), t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(bus || this.out);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  groan(vol) {
    const a = this.ctx, t = a.currentTime, base = 70 + Math.random() * 40, dur = 0.8 + Math.random() * 0.6;
    const o = a.createOscillator(), lfo = a.createOscillator(), lg = a.createGain(), f = a.createBiquadFilter(), g = a.createGain();
    o.type = 'sawtooth'; o.frequency.setValueAtTime(base, t); o.frequency.linearRampToValueAtTime(base * 0.75, t + dur);
    lfo.frequency.value = 5 + Math.random() * 3; lg.gain.value = base * 0.06;
    lfo.connect(lg); lg.connect(o.frequency);
    f.type = 'lowpass'; f.frequency.value = 520; f.Q.value = 4;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05 * vol, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(this.sfxBus);
    o.start(t); lfo.start(t); o.stop(t + dur + 0.05); lfo.stop(t + dur + 0.05);
  }
  /**
   * Joue un effet. `pos` (facultatif) : position dans le monde → atténuation selon la distance au joueur.
   */
  play(name, x, pos) {
    if (!this.ctx || this.s.muted) return;
    const now = performance.now(), gap = GAP[name] || 0;
    if (gap && this.last[name] && now - this.last[name] < gap) return;
    let vol = 1;
    if (pos) {
      const d = Math.hypot(pos.x - this.listener.x, pos.y - this.listener.y);
      vol = Math.max(0, 1 - d / 1100);
      if (vol < 0.05) return;
    }
    this.last[name] = now;
    // Sous-bus à volume variable pour cet effet
    this.out = this.sfxBus;
    if (vol < 0.99) { const g = this.ctx.createGain(); g.gain.value = vol; g.connect(this.sfxBus); this.out = g; }
    try { this.fx(name, x); } catch (e) { /* son indisponible */ }
  }
  fx(name, x) {
    const T = (...a) => this.tone(...a), N = (...a) => this.noise(...a);
    switch (name) {
      case 'shoot': N(0.06, 0.09, 2600, 0, 'highpass'); T(240, 0.07, 'square', 0.03, 90); break;
      case 'shotgun': N(0.24, 0.3, 1300); T(95, 0.18, 'square', 0.07, 45); N(0.05, 0.1, 3200, 0.2, 'highpass'); N(0.05, 0.1, 2600, 0.27, 'highpass'); break;
      case 'flame': N(0.17, 0.06, 700, 0, 'bandpass', null, 0.8); break;
      case 'rocket': N(0.35, 0.09, 900, 0, 'bandpass'); T(260, 0.3, 'sawtooth', 0.03, 820); break;
      case 'hit': T(520, 0.03, 'square', 0.018, 300); break;
      case 'kill': N(0.12, 0.12, 900); T(180 + Math.random() * 60, 0.12, 'sine', 0.08, 55); break;
      case 'gem': T(900 + Math.min(x || 0, 20) * 45, 0.07, 'sine', 0.045); break;
      case 'coin': T(1320, 0.05, 'square', 0.025); T(1980, 0.1, 'triangle', 0.045, null, 0.04); break;
      case 'levelup': [523, 659, 784, 1047].forEach((f, i) => T(f, 0.18, 'triangle', 0.11, null, i * 0.07)); T(1568, 0.35, 'sine', 0.05, null, 0.28); break;
      case 'chest': [784, 988, 1175, 1568, 1976].forEach((f, i) => T(f, 0.2, 'triangle', 0.09, null, i * 0.06)); break;
      case 'rare': [1175, 1568, 2093, 2637].forEach((f, i) => T(f, 0.25, 'sine', 0.06, null, 0.15 + i * 0.05)); break;
      case 'evo': [523, 784, 1047, 1568, 2093].forEach((f, i) => T(f, 0.3, 'triangle', 0.1, null, i * 0.08)); N(0.6, 0.12, 6000, 0.1, 'highpass'); break;
      case 'mission': [660, 880, 1320].forEach((f, i) => T(f, 0.16, 'triangle', 0.09, null, i * 0.08)); break;
      case 'combo': T(500, 0.3, 'square', 0.04, 1400); T(1000, 0.25, 'triangle', 0.05, null, 0.1); break;
      case 'hurt': T(180, 0.22, 'sawtooth', 0.11, 55); N(0.12, 0.11, 1200); break;
      case 'dash': N(0.2, 0.18, 1800, 0, 'bandpass'); break;
      case 'bomb': T(70, 1.3, 'sawtooth', 0.22, 25); N(1.3, 0.4, 700); N(0.3, 0.25, 4000, 0, 'highpass'); break;
      case 'rage': T(110, 0.5, 'sawtooth', 0.1, 220); [330, 440, 660].forEach((f, i) => T(f, 0.12, 'square', 0.04, null, i * 0.06)); break;
      case 'tornado': N(2.2, 0.14, 500, 0, 'bandpass'); T(90, 1.8, 'sine', 0.09, 140); break;
      case 'boom': T(100, 0.5, 'sawtooth', 0.14, 30); N(0.5, 0.25, 700); break;
      case 'boss': T(55, 1.4, 'sawtooth', 0.12, 40); this.groan(1.4); [0, 0.5].forEach(d => T(220, 0.3, 'square', 0.05, 180, d)); break;
      case 'horde': [0, 0.35, 0.7].forEach(d => T(196, 0.28, 'sawtooth', 0.05, 160, d)); break;
      case 'nova': T(140, 0.3, 'sine', 0.12, 45); N(0.25, 0.1, 600); break;
      case 'bolt': N(0.15, 0.1, 5000, 0, 'highpass'); T(1800, 0.08, 'square', 0.025, 400); break;
      case 'spit': N(0.15, 0.06, 500, 0, 'bandpass'); T(300, 0.12, 'sine', 0.03, 120); break;
      case 'deny': T(160, 0.1, 'square', 0.045, 120); break;
      case 'heal': T(660, 0.15, 'sine', 0.07, 990); break;
      case 'click': T(700, 0.04, 'triangle', 0.04); break;
      case 'hover': T(1200, 0.025, 'sine', 0.015); break;
      case 'buy': T(880, 0.08, 'triangle', 0.07); T(1320, 0.12, 'triangle', 0.07, null, 0.06); break;
      case 'groan': this.groan(1); break;
      case 'curse': T(300, 0.6, 'sawtooth', 0.06, 80); N(0.6, 0.1, 400, 0, 'bandpass'); break;
      case 'win': [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => T(f, 0.3, 'triangle', 0.1, null, i * 0.1)); break;
      case 'gameover': T(440, 0.3, 'triangle', 0.09); T(349, 0.3, 'triangle', 0.09, null, 0.25); T(262, 0.7, 'triangle', 0.09, null, 0.5); break;
    }
  }

  /* ---------- Musique générative ---------- */
  // Boucle à 96 BPM : basse, nappe, percussions. Plus il y a de danger (intensité 0→1), plus elle s'étoffe.
  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    this.step = 0;
    this.nextT = this.ctx.currentTime + 0.1;
    const loop = () => {
      if (!this.musicOn) return;
      const a = this.ctx;
      while (this.nextT < a.currentTime + 0.25) { this.musicStep(this.nextT); this.nextT += 60 / 96 / 4; this.step++; }
      this.musTimer = setTimeout(loop, 60);
    };
    loop();
  }
  stopMusic() { this.musicOn = false; clearTimeout(this.musTimer); }
  musicStep(t) {
    const s = this.step % 64, I = this.intensity, bar = Math.floor(this.step / 16) % 4;
    const roots = [45, 45, 41, 43]; // La, La, Fa, Sol (mineur)
    const root = roots[bar], hz = n => 440 * Math.pow(2, (n - 69) / 12);
    const b = this.musBus, a = this.ctx;
    const env = (f, dur, type, vol, when, cut) => {
      const o = a.createOscillator(), g = a.createGain(), fl = a.createBiquadFilter();
      o.type = type; o.frequency.value = f;
      fl.type = 'lowpass'; fl.frequency.value = cut || 1800;
      g.gain.setValueAtTime(0.0001, when); g.gain.exponentialRampToValueAtTime(vol, when + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
      o.connect(fl); fl.connect(g); g.connect(b); o.start(when); o.stop(when + dur + 0.05);
    };
    // Basse
    if (s % 4 === 0 || (I > 0.4 && s % 4 === 2)) env(hz(root - 12), 0.28, 'sawtooth', 0.16, t, 420 + I * 600);
    // Nappe (accord) au début de chaque mesure
    if (s % 16 === 0) for (const iv of [0, 3, 7]) env(hz(root + iv), 2.3, 'triangle', 0.035, t, 1200);
    // Arpège quand ça chauffe
    if (I > 0.25 && s % 2 === 0) { const arp = [0, 7, 12, 15, 12, 7, 3, 7]; env(hz(root + 12 + arp[(s / 2) % 8]), 0.12, 'square', 0.02 + I * 0.02, t, 2500); }
    // Percussions
    const kick = s % 8 === 0 || (I > 0.6 && s % 8 === 6);
    if (kick) { const o = a.createOscillator(), g = a.createGain(); o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15); g.gain.setValueAtTime(0.35, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2); o.connect(g); g.connect(b); o.start(t); o.stop(t + 0.25); }
    if (I > 0.15 && s % 8 === 4) this.noise(0.12, 0.12, 1800, t - a.currentTime, 'bandpass', b);
    if (I > 0.45 && s % 2 === 1) this.noise(0.04, 0.05 + I * 0.04, 7000, t - a.currentTime, 'highpass', b);
  }
}

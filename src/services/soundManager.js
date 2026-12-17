const MUTE_STORAGE_KEY = 'grimy_rooms_muted_v1';

const sfxModules = import.meta.glob('../assets/sfx/*.{mp3,ogg,wav}', {
  eager: true,
  query: '?url',
  import: 'default'
});

const customSfxUrls = new Map();
for (const [filePath, url] of Object.entries(sfxModules)) {
  const fileName = filePath.split('/').pop() || '';
  const key = fileName.replace(/\.(mp3|ogg|wav)$/i, '');
  if (key && typeof url === 'string') {
    customSfxUrls.set(key, url);
  }
}

class SoundManager {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();
    this.loading = new Set();
    this.muted = this.loadMutePref();
    this.setupUnlockListeners();
  }

  loadMutePref() {
    try {
      return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  }

  isMuted() {
    return this.muted;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, this.muted ? '1' : '0');
    } catch {
      // Ignore restricted iframe storage
    }
    return this.muted;
  }

  toggleMute() {
    const next = this.setMuted(!this.muted);
    if (!next) {
      this.unlock();
      this.play('coin', 0.45);
    }
    return next;
  }

  setupUnlockListeners() {
    const onGesture = () => {
      this.unlock();
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
  }

  ensureContext() {
    if (this.ctx) return this.ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    this.ctx = new AudioCtx();
    return this.ctx;
  }

  unlock() {
    try {
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }
      // Decode any custom audio files right after unlock so first play has zero lag
      for (const key of customSfxUrls.keys()) {
        this.preloadBuffer(key);
      }
    } catch {
      // Ignore audio context failures
    }
  }

  async preloadBuffer(key) {
    if (this.buffers.has(key) || this.loading.has(key)) return;
    const url = customSfxUrls.get(key);
    const ctx = this.ensureContext();
    if (!url || !ctx) return;

    this.loading.add(key);
    try {
      const res = await fetch(url);
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      this.buffers.set(key, decoded);
    } catch {
      // Fall back silently to synth sound if decoding fails
    } finally {
      this.loading.delete(key);
    }
  }

  play(key, volume = 0.6) {
    if (this.muted) return;

    try {
      const ctx = this.ensureContext();
      if (!ctx) return;
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      // 1. Play custom audio file if present and decoded
      if (customSfxUrls.has(key)) {
        const buffer = this.buffers.get(key);
        if (buffer) {
          const src = ctx.createBufferSource();
          const gain = ctx.createGain();
          src.buffer = buffer;
          gain.gain.value = volume;
          src.connect(gain);
          gain.connect(ctx.destination);
          src.start(0);
          return;
        }
        // Kick off decode for next play and fall through to synth this once
        this.preloadBuffer(key);
      }

      // 2. Fallback procedural Web Audio SFX
      this.playSynthFallback(ctx, key, volume);
    } catch {
      // Never let audio issues interrupt gameplay
    }
  }

  playTone(ctx, { freq, endFreq = null, type = 'triangle', duration = 0.1, delay = 0, vol = 0.2 }) {
    const start = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), start + duration);
    }

    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.linearRampToValueAtTime(vol, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(start);
    osc.stop(start + duration + 0.02);
  }

  playSynthFallback(ctx, key, volume) {
    const v = Math.min(0.4, volume * 0.35);

    switch (key) {
      case 'coin':
        this.playTone(ctx, { freq: 880, type: 'sine', duration: 0.08, vol: v });
        this.playTone(ctx, { freq: 1320, type: 'sine', duration: 0.14, delay: 0.06, vol: v });
        break;
      case 'jackpot':
        this.playTone(ctx, { freq: 523, type: 'triangle', duration: 0.11, delay: 0.0, vol: v });
        this.playTone(ctx, { freq: 659, type: 'triangle', duration: 0.11, delay: 0.09, vol: v });
        this.playTone(ctx, { freq: 784, type: 'triangle', duration: 0.11, delay: 0.18, vol: v });
        this.playTone(ctx, { freq: 1046, type: 'triangle', duration: 0.28, delay: 0.27, vol: v * 1.1 });
        break;
      case 'slot_tick':
        this.playTone(ctx, { freq: 340, endFreq: 220, type: 'square', duration: 0.035, vol: v * 0.5 });
        break;
      case 'roulette_tick':
        this.playTone(ctx, { freq: 520, endFreq: 260, type: 'triangle', duration: 0.03, vol: v * 0.55 });
        break;
      case 'jump':
        this.playTone(ctx, { freq: 240, endFreq: 620, type: 'square', duration: 0.13, vol: v * 0.7 });
        break;
      case 'hit':
        this.playTone(ctx, { freq: 170, endFreq: 55, type: 'sawtooth', duration: 0.18, vol: v });
        break;
      case 'place':
        this.playTone(ctx, { freq: 180, endFreq: 90, type: 'triangle', duration: 0.08, vol: v * 0.9 });
        break;
      case 'chat':
        this.playTone(ctx, { freq: 580, endFreq: 760, type: 'sine', duration: 0.06, vol: v * 0.55 });
        break;
      case 'stairs':
        this.playTone(ctx, { freq: 220, type: 'triangle', duration: 0.06, delay: 0.0, vol: v * 0.65 });
        this.playTone(ctx, { freq: 280, type: 'triangle', duration: 0.06, delay: 0.07, vol: v * 0.65 });
        this.playTone(ctx, { freq: 340, type: 'triangle', duration: 0.08, delay: 0.14, vol: v * 0.65 });
        break;
      default:
        this.playTone(ctx, { freq: 440, type: 'sine', duration: 0.06, vol: v * 0.5 });
    }
  }
}

export const soundManager = new SoundManager();
import type { SfxName } from '@shared/types';

class StageAudioEngine {
  private ctx: AudioContext | null = null;
  private bgmEl: HTMLAudioElement | null = null;
  private currentBgmSrc = '';
  private volume = 0.85;
  private muted = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setVolume(vol: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.muted = muted;
    if (this.bgmEl) {
      this.bgmEl.volume = this.muted ? 0 : this.volume * 0.65;
    }
  }

  public setBgm(src?: string): void {
    const clean = src?.trim() ?? '';
    if (clean === this.currentBgmSrc) return;
    this.currentBgmSrc = clean;

    if (this.bgmEl) {
      this.bgmEl.pause();
      this.bgmEl.src = '';
      this.bgmEl = null;
    }
    if (!clean) return;

    const audio = new Audio(clean);
    audio.loop = true;
    audio.volume = this.muted ? 0 : this.volume * 0.65;
    this.bgmEl = audio;
    void audio.play().catch(() => {
      // Browser autoplay policy until first click
    });
  }

  public playSfx(name: SfxName): void {
    if (this.muted || this.volume <= 0.01) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime;
    const masterGain = ctx.createGain();
    masterGain.gain.value = this.volume * 0.45;
    masterGain.connect(ctx.destination);

    switch (name) {
      case 'splash': {
        this.playNoiseBurst(ctx, masterGain, now, 0.38, 1200, 320);
        break;
      }
      case 'catch': {
        this.playNoiseBurst(ctx, masterGain, now, 0.28, 1600, 480);
        this.playTone(ctx, masterGain, 'triangle', 523.25, 659.25, now + 0.04, 0.16, 0.45);
        this.playTone(ctx, masterGain, 'triangle', 783.99, 1046.5, now + 0.14, 0.25, 0.5);
        break;
      }
      case 'vote_start': {
        this.playTone(ctx, masterGain, 'sine', 440, 587.33, now, 0.14, 0.45);
        this.playTone(ctx, masterGain, 'sine', 587.33, 880, now + 0.12, 0.24, 0.5);
        break;
      }
      case 'vote_tick': {
        this.playTone(ctx, masterGain, 'square', 920, 880, now, 0.06, 0.22);
        break;
      }
      case 'vote_lock': {
        this.playTone(ctx, masterGain, 'triangle', 392, 523.25, now, 0.18, 0.45);
        this.playTone(ctx, masterGain, 'triangle', 659.25, 783.99, now + 0.12, 0.35, 0.55);
        break;
      }
      case 'warning': {
        this.playTone(ctx, masterGain, 'sawtooth', 260, 180, now, 0.32, 0.32);
        this.playTone(ctx, masterGain, 'sawtooth', 260, 170, now + 0.38, 0.36, 0.32);
        break;
      }
      case 'heartbeat': {
        this.playTone(ctx, masterGain, 'sine', 78, 42, now, 0.22, 0.85);
        this.playTone(ctx, masterGain, 'sine', 70, 38, now + 0.28, 0.25, 0.65);
        break;
      }
      case 'transition': {
        this.playTone(ctx, masterGain, 'sine', 220, 330, now, 0.45, 0.28);
        break;
      }
      case 'ending': {
        this.playTone(ctx, masterGain, 'sine', 196, 130.81, now, 1.4, 0.45);
        this.playTone(ctx, masterGain, 'triangle', 293.66, 261.63, now + 0.2, 1.3, 0.25);
        break;
      }
      case 'whoosh': {
        this.playNoiseBurst(ctx, masterGain, now, 0.32, 380, 2600);
        break;
      }
      case 'ignite': {
        this.playNoiseBurst(ctx, masterGain, now, 0.75, 260, 1500);
        this.playTone(ctx, masterGain, 'sine', 95, 55, now, 0.6, 0.5);
        break;
      }
      case 'sizzle': {
        this.playNoiseBurst(ctx, masterGain, now, 1.3, 3200, 5200);
        break;
      }
      case 'ding': {
        this.playTone(ctx, masterGain, 'triangle', 1046.5, 1046.5, now, 0.7, 0.45);
        this.playTone(ctx, masterGain, 'sine', 1318.5, 1318.5, now + 0.1, 0.8, 0.3);
        break;
      }
      case 'pop': {
        this.playTone(ctx, masterGain, 'sine', 520, 1240, now, 0.16, 0.4);
        this.playTone(ctx, masterGain, 'triangle', 1568, 1568, now + 0.06, 0.18, 0.18);
        break;
      }
      case 'thud': {
        this.playTone(ctx, masterGain, 'sine', 140, 48, now, 0.28, 0.55);
        this.playNoiseBurst(ctx, masterGain, now, 0.08, 400, 200);
        break;
      }
      case 'bonk': {
        this.playTone(ctx, masterGain, 'square', 210, 90, now, 0.12, 0.4);
        this.playTone(ctx, masterGain, 'triangle', 880, 420, now + 0.03, 0.2, 0.4);
        this.playNoiseBurst(ctx, masterGain, now, 0.06, 1400, 500);
        break;
      }
      case 'bite': {
        this.playNoiseBurst(ctx, masterGain, now, 0.07, 900, 600);
        this.playNoiseBurst(ctx, masterGain, now + 0.1, 0.09, 1100, 500);
        break;
      }
    }
  }

  private playTone(
    ctx: AudioContext,
    dest: AudioNode,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    startTime: number,
    duration: number,
    peakGain: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  private playNoiseBurst(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    duration: number,
    startCutoff: number,
    endCutoff: number
  ): void {
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(startCutoff, startTime);
    filter.frequency.exponentialRampToValueAtTime(Math.max(80, endCutoff), startTime + duration);
    filter.Q.value = 1.4;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, startTime);
    gain.gain.linearRampToValueAtTime(0.6, startTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(dest);
    noise.start(startTime);
    noise.stop(startTime + duration + 0.02);
  }
}

export const stageAudio = new StageAudioEngine();

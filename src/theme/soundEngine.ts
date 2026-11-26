import type { ChaosPowerupType, DevilPowerType, TimingQuality } from '../game/types';

/**
 * Motore audio procedurale 8-bit (GDD §9):
 * Effetti sintetizzati in tempo reale con Web Audio API (nessun file esterno / licenze al 100% originali)
 * + loop chiptune arcade con intensità e tempo crescenti in base alla velocità della palla.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private userUnlocked = false;
  private muted = false;
  private sfxVolume = 0.7;
  private musicVolume = 0.45;
  private musicActive = false;
  private wantMusic = false;
  private speedIntensity = 0; // 0..1
  private musicTimer: number | null = null;
  private stepIndex = 0;

  public unlock(): void {
    this.userUnlocked = true;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    if (this.wantMusic && !this.muted && !this.musicActive) {
      this.startMusicLoop();
    }
  }

  public configure(opts: { muted: boolean; sfxVolume: number; musicVolume: number }): void {
    this.muted = opts.muted;
    this.sfxVolume = opts.sfxVolume;
    this.musicVolume = opts.musicVolume;
    if (this.muted) {
      this.stopMusicLoop();
    } else if (this.wantMusic && this.userUnlocked && !this.musicActive) {
      this.startMusicLoop();
    }
  }

  public setIntensity(ratio: number): void {
    this.speedIntensity = Math.max(0, Math.min(1, ratio));
  }

  public startMusic(): void {
    this.wantMusic = true;
    if (this.muted || this.musicActive || !this.userUnlocked) return;
    this.startMusicLoop();
  }

  public stopMusic(): void {
    this.wantMusic = false;
    this.stopMusicLoop();
  }

  private startMusicLoop(): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    this.musicActive = true;
    this.scheduleNextBeat();
  }

  private stopMusicLoop(): void {
    this.musicActive = false;
    if (this.musicTimer !== null) {
      window.clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private scheduleNextBeat(): void {
    if (!this.musicActive || this.muted || !this.ctx) return;

    // Tempo cresce da 124 BPM a 164 BPM con l'intensità dello scambio
    const bpm = 124 + this.speedIntensity * 40;
    const stepMs = (60 / bpm / 2) * 1000; // Crome 8-bit

    this.playChiptuneStep(this.stepIndex);
    this.stepIndex = (this.stepIndex + 1) % 32;

    this.musicTimer = window.setTimeout(() => {
      this.scheduleNextBeat();
    }, stepMs);
  }

  private playChiptuneStep(step: number): void {
    if (!this.ctx || this.muted || this.musicVolume <= 0.01) return;
    const now = this.ctx.currentTime;
    const vol = this.musicVolume * 0.14;

    // Linea di basso vulcanica in Re minore (D2, F2, G2, A2, Bb2, C3)
    const bassPattern = [
      73.42, 0, 73.42, 110.0, 87.31, 0, 98.0, 110.0,
      73.42, 0, 73.42, 116.54, 110.0, 98.0, 87.31, 82.41,
      73.42, 0, 146.83, 110.0, 87.31, 0, 98.0, 130.81,
      116.54, 0, 110.0, 98.0, 87.31, 82.41, 73.42, 0,
    ];

    const leadPattern = [
      293.66, 0, 349.23, 392.0, 440.0, 0, 392.0, 349.23,
      329.63, 0, 293.66, 0, 261.63, 293.66, 329.63, 0,
      293.66, 349.23, 440.0, 523.25, 466.16, 0, 440.0, 392.0,
      349.23, 0, 392.0, 440.0, 587.33, 0, 440.0, 0,
    ];

    const bassFreq = bassPattern[step];
    if (bassFreq > 0) {
      this.playTone('triangle', bassFreq, bassFreq * 0.98, 0.11, vol * 1.4, now);
    }

    const leadFreq = leadPattern[step];
    if (leadFreq > 0 && (step % 2 === 0 || this.speedIntensity > 0.35)) {
      const oct = this.speedIntensity > 0.72 && step % 4 === 0 ? 2 : 1;
      this.playTone('square', leadFreq * oct, leadFreq * oct, 0.08, vol * 0.65, now);
    }

    // Hi-hat 8-bit a rumore sui battiti dispari quando la tensione sale
    if (step % 2 === 1 && this.speedIntensity > 0.2) {
      this.playNoise(0.03, vol * 0.35 * this.speedIntensity, now);
    }
  }

  private playTone(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    gainVal: number,
    startTime?: number
  ): void {
    if (!this.userUnlocked || !this.ctx || this.ctx.state !== 'running' || this.muted || gainVal <= 0.001) return;
    const t0 = startTime ?? this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, t0);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + durationSec);
    }
    gain.gain.setValueAtTime(gainVal, t0);
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + durationSec);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + durationSec + 0.01);
  }

  private playNoise(durationSec: number, gainVal: number, startTime?: number): void {
    if (!this.userUnlocked || !this.ctx || this.ctx.state !== 'running' || this.muted || gainVal <= 0.001) return;
    const t0 = startTime ?? this.ctx.currentTime;
    const bufferSize = Math.max(1, Math.floor(this.ctx.sampleRate * durationSec));
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(gainVal, t0);
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + durationSec);
    noise.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(t0);
  }

  public playKick(quality: TimingQuality, isCurve: boolean = false): void {
    if (!this.ctx || this.muted) return;
    const v = this.sfxVolume * 0.22;
    const jitter = 0.95 + Math.random() * 0.1;

    if (quality === 'PERFECT') {
      this.playTone('square', 220 * jitter, 880 * jitter, 0.11, v * 1.15);
      this.playTone('triangle', 140, 55, 0.14, v * 1.3);
      this.playTone('square', 659.25, 1046.5, 0.14, v * 0.8, this.ctx.currentTime + 0.04);
    } else if (quality === 'GOOD') {
      this.playTone('square', 190 * jitter, 520 * jitter, 0.09, v);
      this.playTone('triangle', 120, 60, 0.1, v);
    } else if (quality === 'NORMAL') {
      this.playTone('triangle', 150 * jitter, 280 * jitter, 0.08, v * 0.9);
    } else {
      // EARLY / LATE errore
      this.playTone('sawtooth', 180, 95, 0.16, v * 0.85);
    }

    if (isCurve && (quality === 'PERFECT' || quality === 'GOOD' || quality === 'NORMAL')) {
      this.playTone('sine', 420, 760, 0.15, v * 0.5, this.ctx.currentTime + 0.03);
    }
  }

  public playLifeLoss(): void {
    if (!this.ctx || this.muted) return;
    const v = this.sfxVolume * 0.25;
    const now = this.ctx.currentTime;
    this.playTone('sawtooth', 260, 75, 0.28, v, now);
    this.playTone('square', 170, 55, 0.32, v * 0.8, now + 0.06);
    this.playNoise(0.22, v * 0.65, now);
  }

  public playShieldBlock(): void {
    if (!this.ctx || this.muted) return;
    const v = this.sfxVolume * 0.22;
    const now = this.ctx.currentTime;
    this.playTone('square', 523.25, 1046.5, 0.12, v, now);
    this.playTone('triangle', 783.99, 1318.5, 0.16, v * 0.9, now + 0.06);
  }

  public playElimination(): void {
    if (!this.ctx || this.muted) return;
    const v = this.sfxVolume * 0.24;
    const now = this.ctx.currentTime;
    const notes = [440, 415, 392, 349, 293, 220];
    notes.forEach((n, i) => {
      this.playTone('square', n, n * 0.94, 0.09, v, now + i * 0.07);
    });
  }

  public playPowerup(_type: ChaosPowerupType): void {
    if (!this.ctx || this.muted) return;
    const v = this.sfxVolume * 0.22;
    const now = this.ctx.currentTime;
    const arp = [523.25, 659.25, 783.99, 1046.5];
    arp.forEach((n, i) => {
      this.playTone('square', n, n, 0.08, v, now + i * 0.055);
    });
  }

  public playDevilPower(type: DevilPowerType): void {
    if (!this.ctx || this.muted) return;
    const v = this.sfxVolume * 0.22;
    const now = this.ctx.currentTime;
    if (type === 'wind') {
      this.playNoise(0.32, v * 0.7, now);
      this.playTone('sine', 280, 620, 0.3, v * 0.6, now);
    } else if (type === 'flame') {
      this.playNoise(0.24, v * 0.8, now);
      this.playTone('sawtooth', 140, 320, 0.22, v * 0.9, now);
    } else if (type === 'fog') {
      this.playTone('triangle', 320, 140, 0.38, v * 0.8, now);
    } else {
      this.playTone('square', 220, 560, 0.1, v, now);
      this.playTone('square', 560, 340, 0.12, v * 0.8, now + 0.09);
    }
  }

  public playNeutralBounce(): void {
    if (!this.ctx || this.muted) return;
    const v = this.sfxVolume * 0.18;
    this.playTone('triangle', 330, 440, 0.12, v);
  }

  public playCountdown(val: number): void {
    if (!this.ctx || this.muted) return;
    const v = this.sfxVolume * 0.22;
    if (val > 0) {
      this.playTone('square', 440, 440, 0.11, v);
    } else {
      this.playTone('square', 880, 1174.66, 0.24, v * 1.15);
    }
  }

  public playVictory(): void {
    if (!this.ctx || this.muted) return;
    const v = this.sfxVolume * 0.24;
    const now = this.ctx.currentTime;
    const fanfare = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    const times = [0, 0.1, 0.2, 0.32, 0.48, 0.6];
    fanfare.forEach((n, i) => {
      this.playTone('square', n, n, i === fanfare.length - 1 ? 0.35 : 0.1, v, now + times[i]);
    });
  }

  public playUiClick(): void {
    this.unlock();
    if (!this.ctx || this.muted) return;
    this.playTone('square', 620, 740, 0.045, this.sfxVolume * 0.12);
  }
}

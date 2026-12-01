/**
 * Procedural Web Audio API synthesizer for SHATTER-01.
 * Zero external audio files; muted by default until user enables SOUND.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private masterFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private enabled = false;
  private timeScale = 1.0;
  private lastShatterAt = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    if (on) {
      this.ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    }
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(on ? 0.42 : 0.0, now, 0.02);
    }
  }

  public toggle(): boolean {
    this.setEnabled(!this.enabled);
    return this.enabled;
  }

  public setTimeScale(scale: number): void {
    const prev = this.timeScale;
    this.timeScale = scale;
    if (!this.ctx || !this.masterFilter || !this.enabled) return;

    const now = this.ctx.currentTime;
    const cutoff = scale < 0.5 ? 1150 : 18500;
    this.masterFilter.frequency.cancelScheduledValues(now);
    this.masterFilter.frequency.setTargetAtTime(cutoff, now, 0.055);

    if (Math.abs(prev - scale) > 0.3) {
      this.playSlowMoSweep(scale < 0.5);
    }
  }

  private ensureContext(): void {
    if (this.ctx) return;
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    this.masterFilter = this.ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = this.timeScale < 0.5 ? 1150 : 18500;
    this.masterFilter.Q.value = 0.8;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.enabled ? 0.42 : 0.0;

    this.masterFilter.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    // Pre-generate 1.5s white noise buffer for reuse
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 1.5);
    this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  }

  private pitchFactor(): number {
    return this.timeScale < 0.5 ? 0.46 : 1.0;
  }

  /** Punchy railgun crack + sub kick + high-tech laser snap */
  public playRailgun(): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterFilter || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const pf = this.pitchFactor();

    // 1. Sharp metallic transient crack (bandpass noise)
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2600 * pf, now);
    bp.frequency.exponentialRampToValueAtTime(520 * pf, now + 0.14);
    bp.Q.value = 1.4;

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.95, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    noise.connect(bp);
    bp.connect(noiseGain);
    noiseGain.connect(this.masterFilter);
    noise.start(now);
    noise.stop(now + 0.18);

    // 2. High-energy rail chirp
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1180 * pf, now);
    osc.frequency.exponentialRampToValueAtTime(140 * pf, now + 0.11);

    const oscGain = this.ctx.createGain();
    oscGain.gain.setValueAtTime(0.32, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    osc.connect(oscGain);
    oscGain.connect(this.masterFilter);
    osc.start(now);
    osc.stop(now + 0.14);

    // 3. Punchy low-end kick
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(165 * pf, now);
    sub.frequency.exponentialRampToValueAtTime(42 * pf, now + 0.12);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(0.65, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);

    sub.connect(subGain);
    subGain.connect(this.masterFilter);
    sub.start(now);
    sub.stop(now + 0.16);
  }

  /** Rocket launch whoosh */
  public playRocketLaunch(): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterFilter || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const pf = this.pitchFactor();

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(360 * pf, now);
    filter.frequency.exponentialRampToValueAtTime(1450 * pf, now + 0.22);
    filter.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.01, now);
    gain.gain.linearRampToValueAtTime(0.5, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterFilter);
    noise.start(now);
    noise.stop(now + 0.3);
  }

  /** Massive bassy shockwave detonation */
  public playShockwaveBoom(): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterFilter || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const pf = this.pitchFactor();
    const durScale = this.timeScale < 0.5 ? 1.8 : 1.0;

    // Deep seismic sub drop
    const sub = this.ctx.createOscillator();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(135 * pf, now);
    sub.frequency.exponentialRampToValueAtTime(24 * pf, now + 0.55 * durScale);

    const subGain = this.ctx.createGain();
    subGain.gain.setValueAtTime(1.15, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.65 * durScale);

    sub.connect(subGain);
    subGain.connect(this.masterFilter);
    sub.start(now);
    sub.stop(now + 0.7 * durScale);

    // Mid-bass shock roar
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1900 * pf, now);
    lp.frequency.exponentialRampToValueAtTime(160 * pf, now + 0.55 * durScale);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.95, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.6 * durScale);

    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(this.masterFilter);
    noise.start(now);
    noise.stop(now + 0.65 * durScale);
  }

  /** Crisp cascading ceramic/voxel shatter clicks */
  public playVoxelShatter(intensity = 1.0): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterFilter) return;

    const nowMs = performance.now();
    if (nowMs - this.lastShatterAt < 38) return;
    this.lastShatterAt = nowMs;

    const now = this.ctx.currentTime;
    const pf = this.pitchFactor();
    const clicks = Math.min(6, Math.max(2, Math.round(2 + intensity * 4)));

    for (let i = 0; i < clicks; i++) {
      const offset = i * (0.014 + Math.random() * 0.022);
      const osc = this.ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'triangle' : 'square';
      const baseFreq = (750 + Math.random() * 1450) * pf;
      osc.frequency.setValueAtTime(baseFreq, now + offset);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.45, now + offset + 0.045);

      const gain = this.ctx.createGain();
      const vol = (0.11 + Math.random() * 0.08) * Math.min(1.2, intensity);
      gain.gain.setValueAtTime(vol, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.055);

      osc.connect(gain);
      gain.connect(this.masterFilter);
      osc.start(now + offset);
      osc.stop(now + offset + 0.06);
    }
  }

  /** Crisp hit-marker tick */
  public playHitMarker(): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterFilter) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1950 * this.pitchFactor(), now);
    osc.frequency.exponentialRampToValueAtTime(2800 * this.pitchFactor(), now + 0.032);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

    osc.connect(gain);
    gain.connect(this.masterFilter);
    osc.start(now);
    osc.stop(now + 0.045);
  }

  /** Directional dash whoosh */
  public playDash(): void {
    if (!this.enabled) return;
    this.ensureContext();
    if (!this.ctx || !this.masterFilter || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const pf = this.pitchFactor();
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1400 * pf, now);
    bp.frequency.exponentialRampToValueAtTime(320 * pf, now + 0.18);
    bp.Q.value = 1.2;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);

    noise.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterFilter);
    noise.start(now);
    noise.stop(now + 0.22);
  }

  /** Slow-mo bullet-time pitch drop / restore sweep */
  private playSlowMoSweep(enteringSlowMo: boolean): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    if (enteringSlowMo) {
      osc.frequency.setValueAtTime(420, now);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.34);
    } else {
      osc.frequency.setValueAtTime(72, now);
      osc.frequency.exponentialRampToValueAtTime(460, now + 0.22);
    }

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.34, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (enteringSlowMo ? 0.38 : 0.25));

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }
}

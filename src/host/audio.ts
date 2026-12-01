export class HostAudio {
  private context: AudioContext | null = null;
  private engineOscillator: OscillatorNode | null = null;
  private engineHarmonic: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private crowdSource: AudioBufferSourceNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdFilter: BiquadFilterNode | null = null;
  private lastTurboAt = 0;
  enabled = true;

  async unlock(): Promise<void> {
    if (!this.enabled) return;
    if (!this.context) {
      this.context = new AudioContext();
    }
    if (this.context.state === 'suspended') await this.context.resume();
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    if (!this.enabled && this.context) {
      void this.context.suspend();
    } else if (this.enabled) {
      void this.unlock();
    }
    return this.enabled;
  }

  private tone(
    frequency: number,
    duration: number,
    type: OscillatorType = 'sine',
    volume = 0.06,
    delay = 0,
    endFrequency?: number,
  ): void {
    if (!this.enabled) return;
    const ctx = this.context;
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (endFrequency) {
      oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), start + duration);
    }
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.03);
  }

  private noiseBuffer(seconds = 2): AudioBuffer | null {
    const ctx = this.context;
    if (!ctx) return null;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i += 1) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  startRace(): void {
    if (!this.enabled) return;
    const ctx = this.context;
    if (!ctx) return;
    this.stopRace(true);

    const engine = ctx.createOscillator();
    engine.type = 'sawtooth';
    engine.frequency.setValueAtTime(58, ctx.currentTime);
    const harmonic = ctx.createOscillator();
    harmonic.type = 'triangle';
    harmonic.frequency.setValueAtTime(116, ctx.currentTime);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(420, ctx.currentTime);
    filter.Q.setValueAtTime(0.8, ctx.currentTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.018, ctx.currentTime + 0.8);
    engine.connect(filter);
    harmonic.connect(filter);
    filter.connect(gain).connect(ctx.destination);
    engine.start();
    harmonic.start();
    this.engineOscillator = engine;
    this.engineHarmonic = harmonic;
    this.engineFilter = filter;
    this.engineGain = gain;

    const buffer = this.noiseBuffer(2.5);
    if (buffer) {
      const crowd = ctx.createBufferSource();
      crowd.buffer = buffer;
      crowd.loop = true;
      const crowdFilter = ctx.createBiquadFilter();
      crowdFilter.type = 'bandpass';
      crowdFilter.frequency.setValueAtTime(520, ctx.currentTime);
      crowdFilter.Q.setValueAtTime(0.5, ctx.currentTime);
      const crowdGain = ctx.createGain();
      crowdGain.gain.setValueAtTime(0.0001, ctx.currentTime);
      crowdGain.gain.exponentialRampToValueAtTime(0.014, ctx.currentTime + 1.5);
      crowd.connect(crowdFilter).connect(crowdGain).connect(ctx.destination);
      crowd.start();
      this.crowdSource = crowd;
      this.crowdFilter = crowdFilter;
      this.crowdGain = crowdGain;
    }
  }

  updateRace(speed: number, turbo: boolean): void {
    const ctx = this.context;
    if (!ctx || !this.engineOscillator || !this.engineHarmonic || !this.engineFilter || !this.engineGain) return;
    const now = ctx.currentTime;
    const base = 52 + Math.min(36, speed * 2.5) + (turbo ? 12 : 0);
    this.engineOscillator.frequency.setTargetAtTime(base, now, 0.18);
    this.engineHarmonic.frequency.setTargetAtTime(base * 2.02, now, 0.18);
    this.engineFilter.frequency.setTargetAtTime(360 + speed * 14 + (turbo ? 280 : 0), now, 0.2);
    this.engineGain.gain.setTargetAtTime(0.014 + Math.min(0.013, speed * 0.00045) + (turbo ? 0.008 : 0), now, 0.3);
  }

  turbo(): void {
    if (!this.enabled) return;
    const now = performance.now();
    if (now - this.lastTurboAt < 420) return;
    this.lastTurboAt = now;
    this.tone(210, 0.32, 'sawtooth', 0.025, 0, 520);
    this.tone(900, 0.22, 'sine', 0.012, 0, 380);
  }

  finish(): void {
    const ctx = this.context;
    if (ctx && this.crowdGain) {
      const now = ctx.currentTime;
      this.crowdGain.gain.cancelScheduledValues(now);
      this.crowdGain.gain.setValueAtTime(Math.max(0.012, this.crowdGain.gain.value), now);
      this.crowdGain.gain.exponentialRampToValueAtTime(0.055, now + 0.4);
      this.crowdGain.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);
    }
    this.stopEngine();
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((frequency, index) => {
      this.tone(frequency, 0.42, 'triangle', 0.05, index * 0.13);
      this.tone(frequency / 2, 0.5, 'sine', 0.021, index * 0.13);
    });
    this.tone(1568, 0.7, 'sine', 0.03, 0.52);
  }

  countdown(label: string): void {
    if (label === 'GO!' || label === 'GO') {
      this.tone(880, 0.26, 'square', 0.055);
      this.tone(1318, 0.34, 'sine', 0.035, 0.02);
    } else {
      this.tone(330, 0.11, 'square', 0.035);
    }
  }

  stopRace(stopCrowd = true): void {
    this.stopEngine();
    if (stopCrowd && this.crowdGain && this.context) {
      const now = this.context.currentTime;
      this.crowdGain.gain.cancelScheduledValues(now);
      this.crowdGain.gain.setValueAtTime(Math.max(0.001, this.crowdGain.gain.value), now);
      this.crowdGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.5);
    }
    if (this.crowdSource) {
      try {
        this.crowdSource.stop(this.context ? this.context.currentTime + 0.6 : 0);
      } catch {
        // already stopped
      }
      this.crowdSource = null;
      this.crowdGain = null;
      this.crowdFilter = null;
    }
  }

  private stopEngine(): void {
    if (this.engineOscillator) {
      try {
        this.engineOscillator.stop();
      } catch {
        // ignore
      }
      this.engineOscillator.disconnect();
      this.engineOscillator = null;
    }
    if (this.engineHarmonic) {
      try {
        this.engineHarmonic.stop();
      } catch {
        // ignore
      }
      this.engineHarmonic.disconnect();
      this.engineHarmonic = null;
    }
    if (this.engineGain) {
      this.engineGain.disconnect();
      this.engineGain = null;
    }
    if (this.engineFilter) {
      this.engineFilter.disconnect();
      this.engineFilter = null;
    }
  }
}

export class PlayerAudio {
  private context: AudioContext | null = null;
  enabled = true;

  constructor() {
    try {
      this.enabled = localStorage.getItem('mini-race-live:sound') !== 'off';
    } catch {
      this.enabled = true;
    }
  }

  async unlock(): Promise<void> {
    if (!this.enabled) return;
    if (!this.context) this.context = new AudioContext();
    if (this.context.state === 'suspended') await this.context.resume();
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    try {
      localStorage.setItem('mini-race-live:sound', this.enabled ? 'on' : 'off');
    } catch {
      // ignore
    }
    if (!this.enabled) {
      if (this.context) void this.context.suspend();
    } else {
      void this.unlock();
    }
    return this.enabled;
  }

  private tone(frequency: number, duration: number, type: OscillatorType, volume: number): void {
    if (!this.enabled) return;
    const ctx = this.context;
    if (!ctx) return;
    const start = ctx.currentTime;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  tap(): void {
    this.tone(620 + Math.random() * 100, 0.045, 'square', 0.018);
  }

  countdown(label: string): void {
    if (label === 'GO!') {
      this.tone(880, 0.22, 'square', 0.05);
      this.tone(1320, 0.3, 'sine', 0.025);
    } else {
      this.tone(300, 0.09, 'square', 0.03);
    }
  }

  win(): void {
    [523, 659, 784, 1046].forEach((frequency, index) => {
      window.setTimeout(() => this.tone(frequency, 0.3, 'triangle', 0.04), index * 110);
    });
  }
}

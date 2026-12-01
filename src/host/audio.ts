export class HostAudio {
  private context: AudioContext | null = null;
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
  ): void {
    if (!this.enabled) return;
    const ctx = this.context;
    if (!ctx) return;
    const start = ctx.currentTime + delay;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.03);
  }

  countdown(label: string): void {
    if (label === 'GO!' || label === 'GO') {
      this.tone(880, 0.26, 'square', 0.055);
      this.tone(1318, 0.34, 'sine', 0.035, 0.02);
    } else {
      this.tone(330, 0.11, 'square', 0.035);
    }
  }

  finish(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((frequency, index) => {
      this.tone(frequency, 0.42, 'triangle', 0.05, index * 0.13);
      this.tone(frequency / 2, 0.5, 'sine', 0.025, index * 0.13);
    });
    this.tone(1568, 0.7, 'sine', 0.03, 0.52);
  }
}

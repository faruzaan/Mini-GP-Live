import type { CarId } from '../../shared/cars';
import type { RoomState } from '../../shared/protocol';

export interface InterpolatedCar {
  id: CarId;
  progress: number;
  speed: number;
  energy: number;
  turboRemaining: number;
  finished: boolean;
}

export interface InterpolationSample {
  cars: InterpolatedCar[];
  latestServerTime: number;
  targetServerTime: number;
  bufferDepthMs: number;
  snapshotGapMs: number;
  extrapolated: boolean;
  offsetMs: number;
}

interface Snapshot {
  serverTime: number;
  arrival: number;
  cars: InterpolatedCar[];
}

function cloneCars(cars: InterpolatedCar[]): InterpolatedCar[] {
  return cars.map((car) => ({ ...car }));
}

function carSnapshot(state: RoomState): InterpolatedCar[] {
  return state.cars.map((car) => ({
    id: car.id,
    progress: car.progress,
    speed: car.speed,
    energy: car.energy,
    turboRemaining: car.turboRemaining,
    finished: car.finished,
  }));
}

/**
 * Buffer snapshot server + interpolasi berdasarkan server clock.
 *
 * Snapshot datang lewat jaringan dengan jitter; mengejar snapshot terbaru
 * setiap frame membuat mobil tersendat. Kita render beberapa milidetik di
 * belakang clock server dan interpolasi dua snapshot yang mengapit waktu itu.
 */
export class SnapshotBuffer {
  private snapshots: Snapshot[] = [];
  private offsetMin = Infinity;

  constructor(
    /** Visual delay. 100–150 ms is a good trade-off for live races. */
    readonly delayMs = 120,
    private readonly maxAgeMs = 3000,
    private readonly maxExtrapolationMs = 120,
  ) {}

  get hasData(): boolean {
    return this.snapshots.length > 0;
  }

  push(state: RoomState, arrival = Date.now()): void {
    if (state.phase === 'lobby') return;
    const last = this.snapshots[this.snapshots.length - 1];
    if (last && state.serverTime <= last.serverTime) return;

    const snapshot: Snapshot = {
      serverTime: state.serverTime,
      arrival,
      cars: carSnapshot(state),
    };
    this.snapshots.push(snapshot);
    this.offsetMin = Math.min(this.offsetMin, arrival - state.serverTime);
    this.trim(arrival);
  }

  clear(): void {
    this.snapshots = [];
    this.offsetMin = Infinity;
  }

  private trim(arrival: number): void {
    const cutoff = arrival - this.maxAgeMs;
    let firstKept = 0;
    while (firstKept < this.snapshots.length - 1 && this.snapshots[firstKept].arrival < cutoff) {
      firstKept += 1;
    }
    if (firstKept > 0) this.snapshots.splice(0, firstKept);
  }

  sample(clientNow = Date.now()): InterpolationSample | null {
    if (!this.snapshots.length) return null;
    const first = this.snapshots[0];
    const last = this.snapshots[this.snapshots.length - 1];
    const offset = Number.isFinite(this.offsetMin) ? this.offsetMin : 0;
    const target = clientNow - offset - this.delayMs;
    const latestServerTime = last.serverTime;
    const previous = this.snapshots.length > 1
      ? this.snapshots[this.snapshots.length - 2]
      : null;
    const snapshotGapMs = previous ? last.serverTime - previous.serverTime : 0;

    let cars: InterpolatedCar[];
    let extrapolated = false;

    if (target <= first.serverTime) {
      cars = cloneCars(first.cars);
    } else if (target >= last.serverTime) {
      const extraMs = Math.min(this.maxExtrapolationMs, target - last.serverTime);
      const extraSeconds = extraMs / 1000;
      cars = last.cars.map((car) =>
        car.finished
          ? { ...car }
          : { ...car, progress: car.progress + car.speed * extraSeconds },
      );
      extrapolated = target > last.serverTime + 1;
    } else {
      let low = 0;
      let high = this.snapshots.length - 1;
      while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        if (this.snapshots[mid].serverTime <= target) low = mid;
        else high = mid;
      }
      const a = this.snapshots[low];
      const b = this.snapshots[high];
      const span = Math.max(1, b.serverTime - a.serverTime);
      const t = Math.max(0, Math.min(1, (target - a.serverTime) / span));
      cars = a.cars.map((carA, index) => {
        const carB = b.cars[index] ?? carA;
        return {
          id: carA.id,
          progress: carA.progress + (carB.progress - carA.progress) * t,
          speed: carA.speed + (carB.speed - carA.speed) * t,
          energy: carA.energy + (carB.energy - carA.energy) * t,
          turboRemaining:
            carA.turboRemaining + (carB.turboRemaining - carA.turboRemaining) * t,
          finished: carA.finished || carB.finished,
        };
      });
    }

    return {
      cars,
      latestServerTime,
      targetServerTime: target,
      bufferDepthMs: latestServerTime - target,
      snapshotGapMs,
      extrapolated,
      offsetMs: offset,
    };
  }
}

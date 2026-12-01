import { CARS } from '../src/shared/cars';
import type { CarId } from '../src/shared/cars';
import { RACE, type RaceCarState, type RacePhase, type RoomState } from '../src/shared/protocol';
import { LANE_COUNT, TRACK_LENGTH, sampleAtDistance } from '../src/shared/track';

interface CarRuntime {
  id: CarId;
  progress: number;
  speed: number;
  energy: number;
  turboRemaining: number;
  cooldownRemaining: number;
  finished: boolean;
  finishTimeMs: number | null;
  pendingTaps: number;
  /** Tiny per-race form variation so an unboosted pack is not a perfect tie. */
  form: number;
}

const BASE_SPEED = TRACK_LENGTH / RACE.targetLapSeconds;

export class RaceEngine {
  phase: RacePhase = 'lobby';
  countdownEndsAt: number | null = null;
  raceStartedAt: number | null = null;
  finishedAt: number | null = null;
  winnerCarId: CarId | null = null;
  finishOrder: CarId[] = [];

  private cars: CarRuntime[] = [];
  private lastTick = 0;
  private standings: CarId[] = [];
  private supporters: Record<CarId, number> = {
    merah: 0,
    biru: 0,
    hijau: 0,
    kuning: 0,
    ungu: 0,
    oranye: 0,
  };

  constructor() {
    this.resetCars();
  }

  setSupporters(counts: Record<CarId, number>): void {
    this.supporters = counts;
  }

  private resetCars(): void {
    this.cars = CARS.map((car) => ({
      id: car.id,
      progress: 0,
      speed: 0,
      energy: 0,
      turboRemaining: 0,
      cooldownRemaining: 0,
      finished: false,
      finishTimeMs: null,
      pendingTaps: 0,
      form: 0.986 + Math.random() * 0.028,
    }));
    this.standings = CARS.map((car) => car.id);
  }

  reset(now = Date.now()): void {
    this.phase = 'lobby';
    this.countdownEndsAt = null;
    this.raceStartedAt = null;
    this.finishedAt = null;
    this.winnerCarId = null;
    this.finishOrder = [];
    this.lastTick = now;
    this.resetCars();
  }

  start(now = Date.now()): void {
    this.resetCars();
    this.phase = 'countdown';
    this.countdownEndsAt = now + RACE.countdownMs;
    this.raceStartedAt = null;
    this.finishedAt = null;
    this.winnerCarId = null;
    this.finishOrder = [];
    this.lastTick = now;
  }

  addTaps(carId: CarId, count: number): void {
    if (this.phase !== 'racing' || !Number.isFinite(count) || count <= 0) return;
    const car = this.cars.find((item) => item.id === carId);
    if (!car || car.finished) return;
    car.pendingTaps += Math.min(count, 24);
  }

  tick(now = Date.now()): void {
    if (this.phase === 'lobby') {
      this.lastTick = now;
      return;
    }

    if (this.phase === 'countdown') {
      if (this.countdownEndsAt !== null && now >= this.countdownEndsAt) {
        this.phase = 'racing';
        this.raceStartedAt = this.countdownEndsAt;
        this.lastTick = now;
      } else {
        this.lastTick = now;
        return;
      }
    }

    if (this.phase === 'finished' && this.finishedAt !== null) {
      if (now - this.finishedAt > RACE.resultHoldMs) {
        this.lastTick = now;
        return;
      }
    }

    const dt = Math.min(0.1, Math.max(0, (now - this.lastTick) / 1000));
    this.lastTick = now;
    if (dt <= 0) return;

    const raceDistance = TRACK_LENGTH * RACE.laps;
    const leaderProgress = Math.max(...this.cars.map((car) => car.progress));
    const maxSupporters = Math.max(1, ...Object.values(this.supporters));

    for (const car of this.cars) {
      if (car.turboRemaining > 0) car.turboRemaining = Math.max(0, car.turboRemaining - dt);
      if (car.cooldownRemaining > 0) car.cooldownRemaining = Math.max(0, car.cooldownRemaining - dt);

      const gainAllowed = RACE.energyGainCapPerSec * dt;
      if (car.pendingTaps > 0) {
        const gain = Math.min(car.pendingTaps * RACE.energyPerTap, gainAllowed);
        car.energy = Math.min(RACE.energyMax, car.energy + gain);
        // Do not discard taps that exceed this tick's cap; carry them into the
        // next tick so a batch that arrives every 200 ms is still fully counted.
        car.pendingTaps = Math.max(0, car.pendingTaps - gain / RACE.energyPerTap);
      } else {
        car.energy = Math.max(0, car.energy - RACE.energyDecayPerSec * dt);
      }

      if (!car.finished && car.energy >= RACE.energyMax && car.cooldownRemaining <= 0) {
        car.energy = 0;
        car.turboRemaining = RACE.turboSeconds;
        car.cooldownRemaining = RACE.turboCooldownSeconds;
      }

      if (car.finished) {
        car.progress = raceDistance;
        car.speed = 0;
        continue;
      }

      const sample = sampleAtDistance(car.progress);
      const base = BASE_SPEED * sample.speedFactor;
      const gap = Math.max(0, leaderProgress - car.progress);
      const rubber = 1 + Math.min(RACE.rubberBandMax, (gap / RACE.rubberBandDistance) * RACE.rubberBandMax);
      const supportRatio = Math.min(1, (this.supporters[car.id] ?? 0) / maxSupporters);
      const supportBonus = Math.sqrt(supportRatio) * RACE.supportBoostBonus;
      const boost = car.turboRemaining > 0 ? RACE.boostSpeedMultiplier + supportBonus : 1;
      const targetSpeed = base * rubber * boost * car.form;
      const accel = car.turboRemaining > 0 ? 4.5 : 2.4;
      car.speed += (targetSpeed - car.speed) * Math.min(1, dt * accel);
      car.progress += car.speed * dt;

      if (car.progress >= raceDistance) {
        car.progress = raceDistance;
        car.finished = true;
        car.finishTimeMs = this.raceStartedAt === null ? 0 : now - this.raceStartedAt;
        car.speed = 0;
        if (!this.finishOrder.includes(car.id)) this.finishOrder.push(car.id);
        if (!this.winnerCarId) {
          this.winnerCarId = car.id;
          this.phase = 'finished';
          this.finishedAt = now;
        }
      }
    }

    // Safety valve: never allow a live race to run forever.
    if (
      this.phase === 'racing' &&
      this.raceStartedAt !== null &&
      now - this.raceStartedAt > RACE.maxRaceSeconds * 1000
    ) {
      this.phase = 'finished';
      this.finishedAt = now;
      this.winnerCarId = this.currentLeader();
    }

    this.updateStandings();
  }

  private currentLeader(): CarId {
    return [...this.cars].sort((a, b) => b.progress - a.progress)[0]?.id ?? 'merah';
  }

  private updateStandings(): void {
    const sorted = [...this.cars].sort((a, b) => {
      if (a.finished && b.finished) {
        return (a.finishTimeMs ?? Infinity) - (b.finishTimeMs ?? Infinity);
      }
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    this.standings = sorted.map((car) => car.id);
  }

  buildState(
    roomCode: string,
    eventTitle: string,
    eventSubtitle: string,
    players: number,
    supporters: Record<CarId, number>,
  ): RoomState {
    const rankMap = new Map<CarId, number>();
    this.standings.forEach((id, index) => rankMap.set(id, index + 1));
    const carStates: RaceCarState[] = this.cars.map((car) => ({
      id: car.id,
      progress: car.progress,
      speed: car.speed,
      energy: car.energy,
      turboRemaining: car.turboRemaining,
      cooldownRemaining: car.cooldownRemaining,
      rank: rankMap.get(car.id) ?? 1,
      finished: car.finished,
      finishTimeMs: car.finishTimeMs,
      supporters: supporters[car.id] ?? 0,
    }));

    return {
      roomCode,
      eventTitle,
      eventSubtitle,
      phase: this.phase,
      players,
      supporters,
      cars: carStates,
      laps: RACE.laps,
      raceDistance: TRACK_LENGTH * RACE.laps,
      countdownEndsAt: this.countdownEndsAt,
      raceStartedAt: this.raceStartedAt,
      finishedAt: this.finishedAt,
      winnerCarId: this.winnerCarId,
      finishOrder: [...this.finishOrder],
      serverTime: Date.now(),
    };
  }

  /** Exposed for tests. */
  getCar(carId: CarId): Readonly<CarRuntime> | undefined {
    return this.cars.find((car) => car.id === carId);
  }

  get raceLength(): number {
    return TRACK_LENGTH;
  }

  get laneCount(): number {
    return LANE_COUNT;
  }
}

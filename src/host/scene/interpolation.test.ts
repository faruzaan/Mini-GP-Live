import { describe, expect, it } from 'vitest';
import { CARS } from '../../shared/cars';
import type { RoomState } from '../../shared/protocol';
import { SnapshotBuffer } from './interpolation';

const BASE_TIME = 1_000_000;

function stateAt(serverTime: number, progress: number, speed = 20): RoomState {
  return {
    roomCode: 'TEST',
    eventTitle: 'Test',
    eventSubtitle: '',
    phase: 'racing',
    players: 0,
    supporters: { merah: 0, biru: 0, hijau: 0, kuning: 0, ungu: 0, oranye: 0 },
    cars: CARS.map((car) => ({
      id: car.id,
      progress,
      speed,
      energy: 0,
      turboRemaining: 0,
      cooldownRemaining: 0,
      rank: 1,
      finished: false,
      finishTimeMs: null,
      supporters: 0,
    })),
    laps: 3,
    raceDistance: 1000,
    countdownEndsAt: null,
    raceStartedAt: BASE_TIME,
    finishedAt: null,
    winnerCarId: null,
    finishOrder: [],
    serverTime,
  };
}

describe('SnapshotBuffer', () => {
  it('interpolates by server time even when packets arrive with jitter', () => {
    const buffer = new SnapshotBuffer(100);
    // Server spacing is 33 ms; arrival spacing is deliberately irregular.
    buffer.push(stateAt(1000, 0), 100_000);
    buffer.push(stateAt(1033, 0.66), 100_090);
    buffer.push(stateAt(1066, 1.32), 100_110);

    const sample = buffer.sample(100_116); // target server time 1016
    expect(sample).not.toBeNull();
    expect(sample!.targetServerTime).toBeCloseTo(1016, 3);
    expect(sample!.cars[0].progress).toBeCloseTo(0.32, 2);
    expect(sample!.extrapolated).toBe(false);
    expect(sample!.snapshotGapMs).toBe(33);
  });

  it('extrapolates briefly when the newest snapshot is late', () => {
    const buffer = new SnapshotBuffer(100);
    buffer.push(stateAt(1000, 0, 20), 100_000);

    // Target server time 1050: 50 ms beyond the snapshot.
    const sample = buffer.sample(100_150);
    expect(sample).not.toBeNull();
    expect(sample!.extrapolated).toBe(true);
    expect(sample!.cars[0].progress).toBeCloseTo(1, 1);
  });

  it('does not interpolate backwards when a state is reset', () => {
    const buffer = new SnapshotBuffer(100);
    buffer.push(stateAt(1000, 50), 100_000);
    buffer.push(stateAt(1033, 51), 100_033);
    buffer.clear();
    buffer.push(stateAt(2000, 0), 101_000);
    const sample = buffer.sample(101_050);
    expect(sample).not.toBeNull();
    expect(sample!.cars[0].progress).toBe(0);
  });
});

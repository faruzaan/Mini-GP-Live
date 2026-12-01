import { describe, expect, it } from 'vitest';
import { RACE } from '../src/shared/protocol';
import { RaceEngine } from './race-engine';

function runFor(engine: RaceEngine, ms: number, start: number): number {
  const steps = Math.ceil(ms / 33);
  let now = start;
  for (let i = 0; i < steps; i += 1) {
    now += 33;
    engine.tick(now);
  }
  return now;
}

describe('RaceEngine', () => {
  it('runs a countdown, accepts boost, and produces a winner', () => {
    const engine = new RaceEngine();
    const t0 = 1_000_000;
    engine.start(t0);
    expect(engine.phase).toBe('countdown');

    let now = runFor(engine, RACE.countdownMs + 100, t0);
    expect(engine.phase).toBe('racing');

    // The red car gets a steady stream of taps; it should eventually finish.
    let ticks = 0;
    while (engine.phase !== 'finished' && ticks < 5000) {
      engine.addTaps('merah', 4);
      now += 33;
      engine.tick(now);
      ticks += 1;
    }

    expect(engine.phase).toBe('finished');
    expect(engine.winnerCarId).toBeTruthy();
    expect(engine.finishOrder.length).toBeGreaterThan(0);
    expect(ticks).toBeLessThan(5000);
  });

  it('does not discard tap batches when the per-tick energy cap is reached', () => {
    const engine = new RaceEngine();
    const t0 = 2_000_000;
    engine.start(t0);
    let now = runFor(engine, RACE.countdownMs + 100, t0);
    engine.addTaps('biru', 20);
    const before = engine.getCar('biru')?.energy ?? 0;
    for (let i = 0; i < 30; i += 1) {
      now += 33;
      engine.tick(now);
    }
    const after = engine.getCar('biru')?.energy ?? 0;
    expect(after).toBeGreaterThan(before);
    expect(after).toBeGreaterThan(10);
  });

  it('reset returns the room to the lobby and clears the result', () => {
    const engine = new RaceEngine();
    engine.start(3_000_000);
    expect(engine.phase).toBe('countdown');
    engine.reset(3_000_100);
    expect(engine.phase).toBe('lobby');
    expect(engine.winnerCarId).toBeNull();
    expect(engine.getCar('merah')?.progress).toBe(0);
    expect(engine.getCar('merah')?.energy).toBe(0);
  });
});

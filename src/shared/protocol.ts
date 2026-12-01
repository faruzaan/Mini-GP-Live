import type { CarId } from './cars';

export const EVENT = {
  title: 'Mini GP Live',
  subtitle: 'Balap mini, dukungan nyata.',
  tagline: 'Pilih mobilmu. Kalahkan mereka.',
};

export const RACE = {
  laps: 3,
  countdownMs: 4200,
  targetLapSeconds: 24,
  maxRaceSeconds: 150,

  energyMax: 100,
  energyPerTap: 1.35,
  energyDecayPerSec: 2.2,
  energyGainCapPerSec: 18,
  turboSeconds: 2.4,
  turboCooldownSeconds: 4.6,
  boostSpeedMultiplier: 1.36,
  // Extra speed on top of boostSpeedMultiplier for the most-supported car.
  // Keeps the audience's team choice meaningful even when every car is full.
  supportBoostBonus: 0.22,
  rubberBandMax: 0.075,
  rubberBandDistance: 24,

  maxTapsPerPlayerPerSecond: 9,
  clientBatchMs: 200,

  finishOverlayDelayMs: 1100,
  resultHoldMs: 4000,

  snapshotHzHost: 30,
  snapshotHzPlayer: 5,
  lobbyHz: 3,
} as const;

export interface RaceCarState {
  id: CarId;
  progress: number;
  speed: number;
  energy: number;
  turboRemaining: number;
  cooldownRemaining: number;
  rank: number;
  finished: boolean;
  finishTimeMs: number | null;
  supporters: number;
}

export type RacePhase = 'lobby' | 'countdown' | 'racing' | 'finished';

export interface RoomState {
  roomCode: string;
  eventTitle: string;
  eventSubtitle: string;
  phase: RacePhase;
  players: number;
  supporters: Record<CarId, number>;
  cars: RaceCarState[];
  laps: number;
  raceDistance: number;
  countdownEndsAt: number | null;
  raceStartedAt: number | null;
  finishedAt: number | null;
  winnerCarId: CarId | null;
  finishOrder: CarId[];
  serverTime: number;
}

export interface PlayerJoinResult {
  ok: boolean;
  error?: string;
  token?: string;
  playerId?: string;
  carId?: CarId | null;
  state?: RoomState;
}

export interface HostAttachResult {
  ok: boolean;
  error?: string;
  roomCode?: string;
  hostToken?: string;
  state?: RoomState;
}

export interface PlayerTapPayload {
  count: number;
}

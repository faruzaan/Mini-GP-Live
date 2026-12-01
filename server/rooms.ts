import { randomBytes } from 'node:crypto';
import type { CarId } from '../src/shared/cars';
import { isCarId } from '../src/shared/cars';
import { EVENT, RACE, type RoomState } from '../src/shared/protocol';
import { RaceEngine } from './race-engine';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface PlayerRecord {
  token: string;
  id: string;
  socketId: string;
  carId: CarId | null;
  connected: boolean;
  tapTokens: number;
  tapUpdatedAt: number;
  lastSeenAt: number;
  joinedAt: number;
}

export interface JoinOutcome {
  ok: boolean;
  error?: string;
  player?: PlayerRecord;
  state?: RoomState;
  reconnected?: boolean;
}

export interface PickOutcome {
  ok: boolean;
  error?: string;
}

function makeRoomCode(): string {
  let code = '';
  const bytes = randomBytes(4);
  for (let i = 0; i < 4; i += 1) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

function makeToken(): string {
  return randomBytes(24).toString('base64url');
}

export class Room {
  readonly code: string;
  readonly hostToken: string;
  hostSocketId: string | null = null;
  hostDisconnectedAt: number | null = null;
  createdAt = Date.now();

  readonly engine = new RaceEngine();
  readonly players = new Map<string, PlayerRecord>();

  private nextPlayerNumber = 1;

  constructor(
    code: string,
    hostToken: string,
    readonly eventTitle = EVENT.title,
    readonly eventSubtitle = EVENT.subtitle,
  ) {
    this.code = code;
    this.hostToken = hostToken;
  }

  attachHost(socketId: string): void {
    this.hostSocketId = socketId;
    this.hostDisconnectedAt = null;
  }

  detachHost(socketId: string): void {
    if (this.hostSocketId === socketId) {
      this.hostSocketId = null;
      this.hostDisconnectedAt = Date.now();
    }
  }

  get connectedPlayers(): number {
    let count = 0;
    for (const player of this.players.values()) {
      if (player.connected) count += 1;
    }
    return count;
  }

  supporterCounts(): Record<CarId, number> {
    const counts = {
      merah: 0,
      biru: 0,
      hijau: 0,
      kuning: 0,
      ungu: 0,
      oranye: 0,
    } satisfies Record<CarId, number>;
    for (const player of this.players.values()) {
      if (player.connected && player.carId) counts[player.carId] += 1;
    }
    return counts;
  }

  state(): RoomState {
    return this.engine.buildState(
      this.code,
      this.eventTitle,
      this.eventSubtitle,
      this.connectedPlayers,
      this.supporterCounts(),
    );
  }

  joinPlayer(params: {
    token?: string;
    carId?: string | null;
    socketId: string;
    now?: number;
  }): JoinOutcome {
    const now = params.now ?? Date.now();
    const requestedCar = isCarId(params.carId) ? params.carId : null;

    if (params.token) {
      const existing = this.players.get(params.token);
      if (existing) {
        existing.socketId = params.socketId;
        existing.connected = true;
        existing.lastSeenAt = now;
        if (!existing.carId && requestedCar) existing.carId = requestedCar;
        return {
          ok: true,
          player: existing,
          state: this.state(),
          reconnected: true,
        };
      }
    }

    if (this.players.size >= 1200) {
      return { ok: false, error: 'Room penuh.' };
    }

    const token = makeToken();
    const player: PlayerRecord = {
      token,
      id: `P${this.nextPlayerNumber++}`,
      socketId: params.socketId,
      carId: requestedCar,
      connected: true,
      tapTokens: RACE.maxTapsPerPlayerPerSecond,
      tapUpdatedAt: now,
      lastSeenAt: now,
      joinedAt: now,
    };
    this.players.set(token, player);
    return { ok: true, player, state: this.state(), reconnected: false };
  }

  pickCar(token: string, carId: CarId, now = Date.now()): PickOutcome {
    const player = this.players.get(token);
    if (!player) return { ok: false, error: 'Pemain tidak ditemukan.' };
    if (this.engine.phase === 'countdown' || this.engine.phase === 'racing') {
      if (player.carId) {
        return { ok: false, error: 'Pilihan mobil dikunci selama balapan.' };
      }
    }
    player.carId = carId;
    player.lastSeenAt = now;
    return { ok: true };
  }

  markPlayerDisconnected(token: string, socketId: string): void {
    const player = this.players.get(token);
    if (!player || player.socketId !== socketId) return;
    player.connected = false;
    player.lastSeenAt = Date.now();
  }

  addTapBatch(
    token: string,
    socketId: string,
    count: number,
    now = Date.now(),
  ): { accepted: number; carId?: CarId } {
    const player = this.players.get(token);
    if (!player || player.socketId !== socketId) return { accepted: 0 };
    if (!player.connected || !player.carId) return { accepted: 0 };
    if (this.engine.phase !== 'racing') return { accepted: 0 };
    if (!Number.isInteger(count) || count <= 0) return { accepted: 0 };

    const rate = RACE.maxTapsPerPlayerPerSecond;
    const elapsed = Math.max(0, (now - player.tapUpdatedAt) / 1000);
    player.tapTokens = Math.min(rate, player.tapTokens + elapsed * rate);
    player.tapUpdatedAt = now;
    const accepted = Math.min(Math.min(count, 20), Math.floor(player.tapTokens));
    if (accepted <= 0) return { accepted: 0 };
    player.tapTokens -= accepted;
    player.lastSeenAt = now;
    this.engine.addTaps(player.carId, accepted);
    return { accepted, carId: player.carId };
  }

  startRace(now = Date.now()): boolean {
    if (this.engine.phase === 'countdown' || this.engine.phase === 'racing') return false;
    this.engine.start(now);
    return true;
  }

  resetRace(now = Date.now()): boolean {
    this.engine.reset(now);
    return true;
  }

  cleanupPlayers(now = Date.now()): void {
    for (const [token, player] of this.players) {
      if (!player.connected && now - player.lastSeenAt > 10 * 60 * 1000) {
        this.players.delete(token);
      }
    }
  }
}

export interface RoomManagerOptions {
  eventTitle?: string;
  eventSubtitle?: string;
  publicUrl?: string;
}

export class RoomManager {
  readonly rooms = new Map<string, Room>();
  readonly eventTitle: string;
  readonly eventSubtitle: string;
  readonly publicUrl: string;

  constructor(options: RoomManagerOptions = {}) {
    this.eventTitle = options.eventTitle || EVENT.title;
    this.eventSubtitle = options.eventSubtitle || EVENT.subtitle;
    this.publicUrl = options.publicUrl || '';
  }

  createRoom(hostSocketId: string): Room {
    let code = makeRoomCode();
    while (this.rooms.has(code)) code = makeRoomCode();
    const room = new Room(code, makeToken(), this.eventTitle, this.eventSubtitle);
    room.attachHost(hostSocketId);
    this.rooms.set(code, room);
    return room;
  }

  attachHost(params: { roomCode?: string; hostToken?: string; socketId: string }): {
    room?: Room;
    created: boolean;
    error?: string;
  } {
    const code = (params.roomCode || '').trim().toUpperCase();
    if (code && params.hostToken) {
      const room = this.rooms.get(code);
      if (room && room.hostToken === params.hostToken) {
        room.attachHost(params.socketId);
        return { room, created: false };
      }
    }
    return { room: this.createRoom(params.socketId), created: true };
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code.trim().toUpperCase());
  }

  cleanup(now = Date.now()): void {
    for (const [code, room] of this.rooms) {
      room.cleanupPlayers(now);
      const hostGoneFor = room.hostDisconnectedAt ? now - room.hostDisconnectedAt : 0;
      const noPlayers = room.connectedPlayers === 0;
      if (room.hostSocketId === null && hostGoneFor > 30 * 60 * 1000 && noPlayers) {
        this.rooms.delete(code);
        continue;
      }
      if (now - room.createdAt > 12 * 60 * 60 * 1000 && room.hostSocketId === null) {
        this.rooms.delete(code);
      }
    }
  }
}

export function hostRoomName(code: string): string {
  return `host:${code}`;
}

export function playerRoomName(code: string): string {
  return `players:${code}`;
}

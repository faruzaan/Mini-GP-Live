/**
 * Load test: creates one host and N phone-like players, starts a race, and
 * has every player tap at 5 taps/second. Run against the production server:
 *
 *   npm run loadtest -- --url http://127.0.0.1:3300 --players 100
 *
 * Use 50–200 players for capacity checks. The server was designed for a single
 * live event room, so keep the test on a non-event room.
 */
import { io, type Socket } from 'socket.io-client';

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) {
  const key = process.argv[i]?.replace(/^--/, '');
  const value = process.argv[i + 1];
  if (key && value) args.set(key, value);
}

const url = args.get('url') || process.env.LOAD_URL || 'http://127.0.0.1:3300';
const playerCount = Number(args.get('players') || process.env.LOAD_PLAYERS || 100);
const durationSec = Number(args.get('duration') || 8);
const tapHz = Number(args.get('tap-hz') || 5);

const cars = ['merah', 'biru', 'hijau', 'kuning', 'ungu', 'oranye'];
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

interface State {
  phase: string;
  players: number;
  cars: Array<{ id: string; energy: number; turboRemaining: number; progress: number; rank: number }>;
}

const host: Socket = io(url, { transports: ['websocket'], reconnection: false });
let latest: State | null = null;
let stateCount = 0;
host.on('room:state', (state: State) => {
  latest = state;
  stateCount += 1;
});

function getLatest(): State | null {
  return latest;
}

const roomCode = await new Promise<string>((resolve, reject) => {
  host.emit('host:attach', {}, (result: { ok: boolean; roomCode?: string; error?: string }) => {
    if (!result.ok || !result.roomCode) reject(new Error(result.error || 'host attach failed'));
    else resolve(result.roomCode);
  });
});
console.log(`[load] room ${roomCode}, connecting ${playerCount} players…`);

const players: Socket[] = [];
for (let i = 0; i < playerCount; i += 1) {
  const socket: Socket = io(url, {
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
  players.push(socket);
}

await Promise.all(
  players.map(
    (socket, index) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`join timeout for player ${index}`)), 15_000);
        socket.on('connect', () => {
          socket.emit(
            'player:join',
            { roomCode },
            (result: { ok: boolean; error?: string }) => {
              clearTimeout(timer);
              if (!result.ok) {
                reject(new Error(result.error || 'join failed'));
                return;
              }
              socket.emit('player:pick', { carId: cars[index % cars.length] });
              resolve();
            },
          );
        });
        socket.on('connect_error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
      }),
  ),
);

console.log(`[load] all players joined; starting race`);
await new Promise<void>((resolve) => {
  host.emit('host:start', () => resolve());
});
await delay(4_600);

const intervalMs = Math.round(1000 / tapHz);
let tapsSent = 0;
const timer = setInterval(() => {
  for (const socket of players) {
    if (socket.connected) {
      socket.emit('player:taps', { count: 1 });
      tapsSent += 1;
    }
  }
}, intervalMs);

const started = Date.now();
stateCount = 0;
while (Date.now() - started < durationSec * 1000) {
  await delay(500);
  if (stateCount % 20 === 0) {
    const snapshot = getLatest();
    const phase = snapshot?.phase ?? 'unknown';
    const loaded = snapshot?.cars.map((car) => `${car.id}:${car.energy.toFixed(0)}`).join(' ');
    console.log(`[load] ${((Date.now() - started) / 1000).toFixed(1)}s phase=${phase} states=${stateCount} energy ${loaded}`);
  }
}
clearInterval(timer);

const finalState = getLatest();
console.log(
  JSON.stringify(
    {
      roomCode,
      players: playerCount,
      tapHz,
      tapsSent,
      hostStates: stateCount,
      hostStateHz: (stateCount / ((Date.now() - started) / 1000)).toFixed(1),
      phase: finalState?.phase,
      cars: finalState?.cars.map((car) => ({
        id: car.id,
        rank: car.rank,
        energy: Number(car.energy.toFixed(1)),
        turbo: Number(car.turboRemaining.toFixed(1)),
        progress: Number(car.progress.toFixed(1)),
      })),
    },
    null,
    2,
  ),
);

for (const socket of players) socket.close();
host.close();
await delay(300);
process.exit(0);

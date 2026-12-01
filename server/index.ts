import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { CARS, isCarId, type CarId } from '../src/shared/cars';
import { RACE, type HostAttachResult, type PlayerJoinResult, type RoomState } from '../src/shared/protocol';
import { RoomManager, hostRoomName, playerRoomName, type Room } from './rooms';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(__dirname, '../dist');

const PORT = Number(process.env.PORT || 3300);
const BIND_HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const EVENT_TITLE = process.env.EVENT_TITLE || '';
const EVENT_SUBTITLE = process.env.EVENT_SUBTITLE || '';
const NODE_ENV = process.env.NODE_ENV || 'development';

interface ClientToServerEvents {
  'host:attach': (
    payload: { roomCode?: string; hostToken?: string },
    ack: (result: HostAttachResult) => void,
  ) => void;
  'player:join': (
    payload: { roomCode: string; token?: string; carId?: string | null },
    ack: (result: PlayerJoinResult) => void,
  ) => void;
  'player:pick': (
    payload: { carId: CarId },
    ack: (result: { ok: boolean; error?: string; state?: RoomState }) => void,
  ) => void;
  'player:taps': (payload: { count: number }) => void;
  'host:start': (ack?: (result: { ok: boolean; error?: string }) => void) => void;
  'host:reset': (ack?: (result: { ok: boolean; error?: string }) => void) => void;
}

interface ServerToClientEvents {
  'room:state': (state: RoomState) => void;
  'room:closed': () => void;
  notice: (message: string) => void;
}

interface InterServerEvents {
  ping: () => void;
}

interface SocketData {
  roomCode?: string;
  host?: boolean;
  playerToken?: string;
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

const server = http.createServer(app);
const io = new Server<ClientToServerEvents, ServerToClientEvents, InterServerEvents, SocketData>(server, {
  path: '/socket.io',
  serveClient: false,
  maxHttpBufferSize: 32 * 1024,
  pingInterval: 20_000,
  pingTimeout: 25_000,
  connectionStateRecovery: {
    maxDisconnectionDuration: 2 * 60 * 1000,
    skipMiddlewares: true,
  },
});

const manager = new RoomManager({
  eventTitle: EVENT_TITLE || undefined,
  eventSubtitle: EVENT_SUBTITLE || undefined,
  publicUrl: PUBLIC_URL,
});

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

app.get('/api/health', (_req, res) => {
  let players = 0;
  for (const room of manager.rooms.values()) players += room.connectedPlayers;
  res.json({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    rooms: manager.rooms.size,
    players,
    publicUrl: PUBLIC_URL || null,
  });
});

app.get('/api/config', (_req, res) => {
  res.json({
    eventTitle: manager.eventTitle,
    eventSubtitle: manager.eventSubtitle,
    publicUrl: manager.publicUrl || null,
    laps: RACE.laps,
    cars: CARS,
  });
});

if (NODE_ENV === 'production') {
  app.use(
    express.static(distDir, {
      index: false,
      maxAge: '1y',
      immutable: true,
      setHeaders(res, filePath) {
        if (filePath.endsWith('.html')) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        } else if (!filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=3600');
        }
      },
    }),
  );

  app.get(['/', '/index.html'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(distDir, 'index.html'));
  });

  app.get(['/play', '/play/', '/play.html'], (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(distDir, 'play.html'));
  });
} else {
  app.get('/', (_req, res) => {
    res.type('text/plain').send(
      'Mini GP Live API is running.\nOpen the Vite dev server (usually http://localhost:5173) for the host screen.',
    );
  });
}

app.use((req, res) => {
  res.status(404).json({ ok: false, error: 'Not found', path: req.path });
});

function broadcastLobby(room: Room): void {
  const state = room.state();
  io.to(hostRoomName(room.code)).emit('room:state', state);
  io.to(playerRoomName(room.code)).emit('room:state', state);
}

io.on('connection', (socket) => {
  socket.on('host:attach', (payload, ack) => {
    try {
      const result = manager.attachHost({
        roomCode: typeof payload?.roomCode === 'string' ? payload.roomCode : undefined,
        hostToken: typeof payload?.hostToken === 'string' ? payload.hostToken : undefined,
        socketId: socket.id,
      });
      if (!result.room) {
        ack({ ok: false, error: 'Gagal membuat room.' });
        return;
      }
      const room = result.room;
      if (socket.data.roomCode && socket.data.roomCode !== room.code) {
        socket.leave(hostRoomName(socket.data.roomCode));
      }
      socket.data.roomCode = room.code;
      socket.data.host = true;
      socket.join(hostRoomName(room.code));
      ack({
        ok: true,
        roomCode: room.code,
        hostToken: room.hostToken,
        state: room.state(),
      });
    } catch (error) {
      console.error('host:attach failed', error);
      ack({ ok: false, error: 'Server error.' });
    }
  });

  socket.on('player:join', (payload, ack) => {
    try {
      const roomCode = typeof payload?.roomCode === 'string' ? payload.roomCode.trim().toUpperCase() : '';
      const room = manager.get(roomCode);
      if (!room) {
        ack({ ok: false, error: 'Room tidak ditemukan. Cek kode dari layar utama.' });
        return;
      }
      const outcome = room.joinPlayer({
        token: typeof payload?.token === 'string' ? payload.token : undefined,
        carId: typeof payload?.carId === 'string' ? payload.carId : null,
        socketId: socket.id,
      });
      if (!outcome.ok || !outcome.player) {
        ack({ ok: false, error: outcome.error || 'Gagal bergabung.' });
        return;
      }
      socket.data.roomCode = room.code;
      socket.data.playerToken = outcome.player.token;
      socket.data.host = false;
      socket.join(playerRoomName(room.code));
      ack({
        ok: true,
        token: outcome.player.token,
        playerId: outcome.player.id,
        carId: outcome.player.carId,
        state: room.state(),
      });
      const state = room.state();
      io.to(hostRoomName(room.code)).emit('room:state', state);
      io.to(playerRoomName(room.code)).emit('room:state', state);
    } catch (error) {
      console.error('player:join failed', error);
      ack({ ok: false, error: 'Server error.' });
    }
  });

  socket.on('player:pick', (payload, ack) => {
    const roomCode = socket.data.roomCode;
    const token = socket.data.playerToken;
    const room = roomCode ? manager.get(roomCode) : undefined;
    if (!room || !token) {
      ack?.({ ok: false, error: 'Kamu belum bergabung ke room.' });
      return;
    }
    if (!isCarId(payload?.carId)) {
      ack?.({ ok: false, error: 'Mobil tidak valid.' });
      return;
    }
    const result = room.pickCar(token, payload.carId);
    if (!result.ok) {
      ack?.({ ok: false, error: result.error });
      return;
    }
    const state = room.state();
    ack?.({ ok: true, state });
    io.to(hostRoomName(room.code)).emit('room:state', state);
    io.to(playerRoomName(room.code)).emit('room:state', state);
  });

  socket.on('player:taps', (payload) => {
    const roomCode = socket.data.roomCode;
    const token = socket.data.playerToken;
    const room = roomCode ? manager.get(roomCode) : undefined;
    if (!room || !token) return;
    const count = typeof payload?.count === 'number' ? payload.count : 0;
    room.addTapBatch(token, socket.id, count);
  });

  socket.on('host:start', (ack) => {
    const roomCode = socket.data.roomCode;
    const room = roomCode ? manager.get(roomCode) : undefined;
    if (!room || room.hostSocketId !== socket.id) {
      ack?.({ ok: false, error: 'Hanya layar host yang bisa memulai.' });
      return;
    }
    const started = room.startRace();
    ack?.({ ok: started, error: started ? undefined : 'Balapan sudah berjalan.' });
    if (started) broadcastLobby(room);
  });

  socket.on('host:reset', (ack) => {
    const roomCode = socket.data.roomCode;
    const room = roomCode ? manager.get(roomCode) : undefined;
    if (!room || room.hostSocketId !== socket.id) {
      ack?.({ ok: false, error: 'Hanya layar host yang bisa reset.' });
      return;
    }
    room.resetRace();
    ack?.({ ok: true });
    broadcastLobby(room);
  });

  socket.on('disconnect', () => {
    const roomCode = socket.data.roomCode;
    const room = roomCode ? manager.get(roomCode) : undefined;
    if (!room) return;
    if (socket.data.host) {
      room.detachHost(socket.id);
    }
    if (socket.data.playerToken) {
      room.markPlayerDisconnected(socket.data.playerToken, socket.id);
      const state = room.state();
      io.to(hostRoomName(room.code)).emit('room:state', state);
      io.to(playerRoomName(room.code)).emit('room:state', state);
    }
  });
});

let lastPlayerBroadcast = 0;
let lastCleanup = 0;

setInterval(() => {
  const now = Date.now();
  const playerDue = now - lastPlayerBroadcast >= Math.round(1000 / RACE.snapshotHzPlayer);

  for (const room of manager.rooms.values()) {
    const beforePhase = room.engine.phase;
    const beforeWinner = room.engine.winnerCarId;
    room.engine.setSupporters(room.supporterCounts());
    room.engine.tick(now);
    const state = room.state();

    io.to(hostRoomName(room.code)).emit('room:state', state);

    if (playerDue || room.engine.phase !== beforePhase || room.engine.winnerCarId !== beforeWinner) {
      io.to(playerRoomName(room.code)).emit('room:state', state);
    }
  }

  if (playerDue) lastPlayerBroadcast = now;

  if (now - lastCleanup > 60_000) {
    lastCleanup = now;
    manager.cleanup(now);
  }
}, Math.round(1000 / RACE.snapshotHzHost));

server.listen(PORT, BIND_HOST, () => {
  console.log(`[mini-race-live] listening on ${BIND_HOST}:${PORT} (${NODE_ENV})`);
  if (PUBLIC_URL) console.log(`[mini-race-live] public URL: ${PUBLIC_URL}`);
});

function shutdown(): void {
  console.log('[mini-race-live] shutting down…');
  io.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

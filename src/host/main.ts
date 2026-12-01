import { io, type Socket } from 'socket.io-client';
import { RACE, type HostAttachResult, type RoomState } from '../shared/protocol';
import './host.css';
import { HostAudio } from './audio';
import { QUALITY_LABEL, storeQuality, type QualityMode } from './quality';
import { RaceScene } from './scene';
import { HostUI } from './ui';

interface ServerToClientEvents {
  'room:state': (state: RoomState) => void;
  'room:closed': () => void;
  notice: (message: string) => void;
}

interface ClientToServerEvents {
  'host:attach': (
    payload: { roomCode?: string; hostToken?: string },
    ack: (result: HostAttachResult) => void,
  ) => void;
  'host:start': (ack?: (result: { ok: boolean; error?: string }) => void) => void;
  'host:reset': (ack?: (result: { ok: boolean; error?: string }) => void) => void;
}

interface HostSession {
  roomCode: string;
  hostToken: string;
}

const SESSION_KEY = 'mini-race-live:host-session';

function readSession(): HostSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HostSession;
    if (typeof parsed.roomCode !== 'string' || typeof parsed.hostToken !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSession(session: HostSession): void {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
  } catch {
    // Session storage can be unavailable in strict privacy modes.
  }
}

function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}

const canvas = document.getElementById('world') as HTMLCanvasElement;
const audio = new HostAudio();
const scene = new RaceScene(canvas);
const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io();

let currentState: RoomState | null = null;
let currentRoomCode = '';
let publicUrlOverride = '';
let lastPhase: RoomState['phase'] | null = null;
let attaching = false;
let previousTurbo = new Set<string>();

const ui = new HostUI({
  onStart: () => startRace(),
  onReset: () => resetRace(),
  onCamera: (mode) => {
    scene.setCameraMode(mode);
  },
  onSoundToggle: () => {
    const enabled = audio.toggle();
    if (enabled) void audio.unlock();
    return enabled;
  },
  onFullscreen: () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  },
  onCountdownLabel: (label) => {
    audio.countdown(label);
  },
  onQuality: (mode: QualityMode) => {
    scene.setQuality(mode);
    storeQuality(mode);
    ui.showToast(`Kualitas: ${QUALITY_LABEL[mode]}`, 1400);
  },
});

ui.setQuality(scene.getQuality());

function joinUrlFor(roomCode: string): string {
  const base = (publicUrlOverride || window.location.origin).replace(/\/+$/, '');
  return `${base}/play?room=${encodeURIComponent(roomCode)}`;
}

function refreshJoinInfo(roomCode: string): void {
  if (!roomCode) return;
  void ui.setJoinInfo(roomCode, joinUrlFor(roomCode));
}

async function loadConfig(): Promise<void> {
  try {
    const response = await fetch('/api/config', { cache: 'no-store' });
    if (!response.ok) throw new Error('config request failed');
    const config = (await response.json()) as {
      eventTitle?: string;
      eventSubtitle?: string;
      publicUrl?: string | null;
      laps?: number;
    };
    ui.setEventConfig(config.eventTitle || 'Mini GP Live', config.eventSubtitle || '');
    if (config.publicUrl) publicUrlOverride = config.publicUrl;
    if (currentRoomCode) refreshJoinInfo(currentRoomCode);
  } catch {
    ui.setEventConfig('Mini GP Live', 'Balap mini, dukungan nyata.');
  }
}

function attachHost(): void {
  if (attaching) return;
  attaching = true;
  const saved = readSession();
  socket.emit('host:attach', saved ?? {}, (result) => {
    attaching = false;
    if (!result.ok || !result.roomCode || !result.hostToken || !result.state) {
      ui.showToast(result.error || 'Gagal menyiapkan room.');
      ui.setWaiting(false);
      return;
    }
    const isNew = result.roomCode !== saved?.roomCode || result.hostToken !== saved?.hostToken;
    if (isNew) {
      writeSession({ roomCode: result.roomCode, hostToken: result.hostToken });
      currentRoomCode = result.roomCode;
      refreshJoinInfo(result.roomCode);
      if (saved) ui.showToast('Room baru dibuat setelah server restart.');
    } else {
      currentRoomCode = result.roomCode;
      refreshJoinInfo(result.roomCode);
    }
    ui.setWaiting(false);
    ui.setConnected(true);
    applyState(result.state, true);
  });
}

function startRace(): void {
  void audio.unlock();
  socket.emit('host:start', (result) => {
    if (!result.ok) ui.showToast(result.error || 'Tidak bisa memulai balapan.');
  });
}

function resetRace(): void {
  socket.emit('host:reset', (result) => {
    if (!result.ok) ui.showToast(result.error || 'Tidak bisa reset.');
  });
}

function applyState(state: RoomState, initial = false): void {
  if (state.roomCode !== currentRoomCode) return;
  if (currentState && state.serverTime < currentState.serverTime - 5) return;

  const previousPhase = lastPhase;
  currentState = state;
  ui.applyState(state);
  scene.setState(state);

  if (state.phase === 'racing' && previousPhase !== 'racing') {
    audio.startRace();
    previousTurbo = new Set();
  }
  if (state.phase === 'finished' && previousPhase !== 'finished') {
    audio.finish();
  }
  if (state.phase === 'lobby' && previousPhase && previousPhase !== 'lobby') {
    audio.stopRace();
    previousTurbo = new Set();
    ui.selectCamera('auto');
  }

  if (state.phase === 'racing') {
    for (const car of state.cars) {
      if (car.turboRemaining > 0 && !previousTurbo.has(car.id)) {
        audio.turbo();
      }
      if (car.turboRemaining > 0) previousTurbo.add(car.id);
      else previousTurbo.delete(car.id);
    }
  }

  if (initial && state.phase === 'countdown') {
    ui.showToast('Balapan sedang berlangsung.', 2000);
  }
  lastPhase = state.phase;
}

socket.on('connect', () => {
  ui.setConnected(true);
  attachHost();
});

socket.on('disconnect', () => {
  ui.setConnected(false);
});

socket.on('connect_error', () => {
  ui.setConnected(false);
});

socket.on('room:state', (state) => {
  applyState(state);
});

socket.on('room:closed', () => {
  clearSession();
  currentRoomCode = '';
  ui.showToast('Room ditutup. Muat ulang halaman.', 6000);
});

socket.on('notice', (message) => {
  ui.showToast(message);
});

document.addEventListener('keydown', (event) => {
  if (event.repeat) return;
  const key = event.key.toLowerCase();
  if (key === 's') {
    event.preventDefault();
    startRace();
  } else if (key === 'r') {
    event.preventDefault();
    resetRace();
  } else if (key === 'f') {
    event.preventDefault();
    if (!document.fullscreenElement) void document.documentElement.requestFullscreen?.();
    else void document.exitFullscreen?.();
  } else if (key === 'h') {
    event.preventDefault();
    ui.toggleControls();
  } else if (key === 'q') {
    event.preventDefault();
    ui.toggleQrModal();
  } else if (key === '0' || key === '1' || key === '2' || key === '3') {
    const modes = ['auto', 'chase', 'wide', 'finish'] as const;
    ui.selectCamera(modes[Number(key)]);
  }
});

window.setInterval(() => {
  ui.tick();
}, 100);

window.setInterval(() => {
  if (!currentState || currentState.phase !== 'racing') return;
  const leader = [...currentState.cars].sort((a, b) => a.rank - b.rank)[0];
  if (leader) audio.updateRace(leader.speed, leader.turboRemaining > 0);
}, 200);

ui.setWaiting(true);
ui.setConnected(socket.connected);
ui.setSoundEnabled(audio.enabled);

const hostParams = new URLSearchParams(window.location.search);
if (hostParams.get('broadcast') === '1') {
  document.body.classList.add('controls-hidden');
}

const perfHud = document.getElementById('perf-hud');
if (hostParams.get('perf') === '1' && perfHud) {
  perfHud.hidden = false;
  window.setInterval(() => {
    const stats = scene.getPerfStats();
    perfHud.textContent = [
      `FPS ${stats.fps.toFixed(0)}  ${stats.frameMs.toFixed(1)} ms`,
      `CALLS ${stats.calls}  TRI ${(stats.triangles / 1000).toFixed(0)}k`,
      `RENDER ${stats.width}x${stats.height}  SCALE ${stats.scale.toFixed(2)}`,
      `QUALITY ${stats.quality.toUpperCase()}  SHADOW ${stats.shadows ? 'ON' : 'OFF'}`,
      `SNAP ${stats.snapshotGapMs.toFixed(0)}ms  BUF ${stats.bufferDepthMs.toFixed(0)}ms  EXT ${stats.extrapolated ? 'YES' : 'no'}`,
    ].join('\n');
  }, 500);
}

void loadConfig();

// If the socket reconnects, Socket.IO calls connect again and attachHost reuses
// the stored host token, keeping the same room across refreshes.

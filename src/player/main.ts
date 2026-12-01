import { io, type Socket } from 'socket.io-client';
import { CARS } from '../shared/cars';
import type { CarId } from '../shared/cars';
import { carSvg } from '../shared/car-svg';
import {
  RACE,
  type PlayerJoinResult,
  type RaceCarState,
  type RoomState,
} from '../shared/protocol';
import './player.css';
import { PlayerAudio } from './audio';

interface ServerToClientEvents {
  'room:state': (state: RoomState) => void;
  'room:closed': () => void;
  notice: (message: string) => void;
}

interface ClientToServerEvents {
  'player:join': (
    payload: { roomCode: string; token?: string; carId?: string | null },
    ack: (result: PlayerJoinResult) => void,
  ) => void;
  'player:pick': (
    payload: { carId: CarId },
    ack: (result: { ok: boolean; error?: string; state?: RoomState }) => void,
  ) => void;
  'player:taps': (payload: { count: number }) => void;
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

type View = 'boot' | 'error' | 'pick' | 'race';

const phone = el<HTMLElement>('phone');
const boot = el<HTMLElement>('boot');
const errorPanel = el<HTMLElement>('join-error');
const pickPanel = el<HTMLElement>('pick');
const racePanel = el<HTMLElement>('race');
const roomLabel = el<HTMLElement>('p-room');
const carGrid = el<HTMLElement>('car-grid');
const pickNote = el<HTMLElement>('pick-note');
const pickNoteText = el<HTMLElement>('pick-note-text');
const pickSub = el<HTMLElement>('pick-sub');
const pickEyebrow = el<HTMLElement>('pick-eyebrow');
const pickPlayers = el<HTMLElement>('pick-players');
const chipNumber = el<HTMLElement>('chip-number');
const chipName = el<HTMLElement>('chip-name');
const rankEl = el<HTMLElement>('rank');
const lapEl = el<HTMLElement>('lap');
const lapTotalEl = el<HTMLElement>('lap-total');
const racePhaseLabel = el<HTMLElement>('race-phase-label');
const miniStandingsEl = el<HTMLElement>('mini-standings');
const progressFill = el<HTMLElement>('progress-fill');
const countdownEl = el<HTMLElement>('p-countdown');
const countdownNumber = el<HTMLElement>('p-countdown-number');
const countdownLabel = el<HTMLElement>('p-countdown-label');
const booster = el<HTMLElement>('booster');
const boostButton = el<HTMLButtonElement>('boost');
const boostPlus = el<HTMLElement>('boost-plus');
const energyPct = el<HTMLElement>('energy-pct');
const supportersEl = el<HTMLElement>('p-supporters');
const turboLabel = el<HTMLElement>('p-turbo-label');
const statusEl = el<HTMLElement>('p-status');
const winnerBanner = el<HTMLElement>('winner-banner');
const winnerKicker = el<HTMLElement>('winner-kicker');
const winnerText = el<HTMLElement>('winner-text');
const winnerDetail = el<HTMLElement>('winner-detail');
const connEl = el<HTMLElement>('p-conn');
const footState = el<HTMLElement>('foot-state');
const soundToggle = el<HTMLButtonElement>('sound-toggle');
const joinForm = el<HTMLFormElement>('join-form');
const roomInput = el<HTMLInputElement>('room-input');
const joinErrorTitle = el<HTMLElement>('join-error-title');
const joinErrorText = el<HTMLElement>('join-error-text');
const retryBtn = el<HTMLButtonElement>('retry-btn');
const reloadBtn = el<HTMLButtonElement>('reload-btn');

const audio = new PlayerAudio();

const params = new URLSearchParams(window.location.search);
let roomCode = (params.get('room') || '').trim().toUpperCase();
let playerToken = loadToken(roomCode);
let myCarId: CarId | null = null;
let currentState: RoomState | null = null;
let serverOffset = 0;
let currentView: View | null = null;
let joined = false;
let joining = false;
let pendingTaps = 0;
let lastCountdownLabel = '';
let lastHaptic = 0;
let lastClickSound = 0;
let lastFinishRound = false;
let joinTimeout = 0;
let wakeLock: { release: () => Promise<void> } | null = null;

const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io({
  autoConnect: false,
  reconnection: true,
  reconnectionDelay: 500,
  reconnectionDelayMax: 4000,
});

const carRefs = new Map<
  CarId,
  { button: HTMLButtonElement; count: HTMLElement; svg: HTMLElement }
>();
const miniRefs = new Map<
  CarId,
  { root: HTMLElement; rank: HTMLElement; bar: HTMLElement }
>();

function loadToken(code: string): string | null {
  if (!code) return null;
  try {
    return localStorage.getItem(`mini-race-live:player:${code}`);
  } catch {
    return null;
  }
}

function saveToken(code: string, token: string): void {
  try {
    localStorage.setItem(`mini-race-live:player:${code}`, token);
  } catch {
    // ignore
  }
}

function clearToken(code: string): void {
  try {
    localStorage.removeItem(`mini-race-live:player:${code}`);
  } catch {
    // ignore
  }
}

function formatRoom(code: string): string {
  return code || '----';
}

function resetPhoneScroll(): void {
  phone.scrollTop = 0;
  phone.scrollLeft = 0;
}

function setView(view: View): void {
  if (currentView === view) return;
  currentView = view;
  boot.hidden = view !== 'boot';
  errorPanel.hidden = view !== 'error';
  pickPanel.hidden = view !== 'pick';
  racePanel.hidden = view !== 'race';
  resetPhoneScroll();
  if (view !== 'race') {
    countdownEl.hidden = true;
  }
}

function showBoot(): void {
  setView('boot');
  roomLabel.textContent = formatRoom(roomCode);
  window.clearTimeout(joinTimeout);
  joinTimeout = window.setTimeout(() => {
    if (!joined) retryBtn.hidden = false;
  }, 8000);
}

function showError(title: string, text: string): void {
  window.clearTimeout(joinTimeout);
  setView('error');
  joinErrorTitle.textContent = title;
  joinErrorText.textContent = text;
  roomInput.value = roomCode;
  roomLabel.textContent = formatRoom(roomCode);
  retryBtn.hidden = true;
}

function showPick(): void {
  setView('pick');
  updatePickUI();
}

function showRace(): void {
  setView('race');
  updateRaceUI();
}

function setTheme(carId: CarId | null): void {
  const car = carId ? CARS.find((item) => item.id === carId) : undefined;
  if (!car) {
    phone.style.removeProperty('--car');
    phone.style.removeProperty('--car-soft');
    phone.style.removeProperty('--car-dark');
    return;
  }
  phone.style.setProperty('--car', car.colorHex);
  phone.style.setProperty('--car-soft', car.colorSoft);
  phone.style.setProperty('--car-dark', car.colorDark);
}

function buildCarCards(): void {
  carGrid.innerHTML = '';
  for (const car of CARS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'p-car';
    button.dataset.car = car.id;
    button.style.setProperty('--car', car.colorHex);
    button.style.setProperty('--car-soft', car.colorSoft);
    button.innerHTML = `
      <span class="p-car-number">${car.number}</span>
      <span class="p-car-svg">${carSvg(car.colorHex, car.colorSoft, car.number)}</span>
      <span class="p-car-name">${car.name}</span>
      <span class="p-car-support"><b data-count>0</b> pendukung</span>
    `;
    button.addEventListener('click', () => pickCar(car.id));
    carGrid.appendChild(button);
    carRefs.set(car.id, {
      button,
      count: button.querySelector('[data-count]') as HTMLElement,
      svg: button.querySelector('.p-car-svg') as HTMLElement,
    });
  }
}

function buildMiniStandings(): void {
  miniStandingsEl.innerHTML = '';
  for (const car of CARS) {
    const root = document.createElement('div');
    root.className = 'mini-standing';
    root.style.setProperty('--row-car', car.colorHex);
    root.innerHTML = `
      <span class="mini-standing-top"><i class="mini-standing-dot"></i><span data-rank>–</span></span>
      <span class="mini-standing-bar"><span data-bar></span></span>
    `;
    miniStandingsEl.appendChild(root);
    miniRefs.set(car.id, {
      root,
      rank: root.querySelector('[data-rank]') as HTMLElement,
      bar: root.querySelector('[data-bar]') as HTMLElement,
    });
  }
}

function updatePickUI(): void {
  const state = currentState;
  const selected = myCarId ? CARS.find((car) => car.id === myCarId) : null;
  pickEyebrow.textContent = state?.phase === 'racing' || state?.phase === 'countdown'
    ? 'BALAPAN BERJALAN'
    : 'DUKUNG TIM-MU';
  pickSub.textContent = selected
    ? `Kamu mendukung ${selected.name}. Tap secepat mungkin saat balapan dimulai.`
    : 'Tap mobil yang ingin kamu dorong sampai finis. Tim teramai mendapat turbo lebih kuat.';
  for (const [carId, refs] of carRefs) {
    const isSelected = myCarId === carId;
    refs.button.classList.toggle('selected', isSelected);
    refs.button.setAttribute('aria-pressed', String(isSelected));
    const support = state?.supporters[carId] ?? 0;
    refs.count.textContent = String(support);
  }
  pickPlayers.textContent = `${state?.players ?? 0} pendukung`;
  if (selected) {
    pickNote.hidden = false;
    if (state?.phase === 'lobby') {
      pickNoteText.textContent = `Kamu siap mendukung ${selected.name}. Tunggu host memulai — kamu masih bisa ganti mobil.`;
    } else if (state?.phase === 'countdown') {
      pickNoteText.textContent = `${selected.name} bersiap di garis start.`;
    } else if (state?.phase === 'racing') {
      pickNoteText.textContent = `Balapan berjalan! Dukung ${selected.name} dengan tap cepat.`;
    } else {
      pickNoteText.textContent = `Ronde selesai. Tetap bersama ${selected.name} untuk ronde berikutnya.`;
    }
  } else if (state?.phase === 'racing' || state?.phase === 'countdown') {
    pickNote.hidden = false;
    pickNoteText.textContent = 'Pilih mobil sekarang — kamu masih bisa ikut mendorong di tengah balapan.';
  } else {
    pickNote.hidden = true;
  }
}

function updateRaceUI(): void {
  const state = currentState;
  if (!state) return;
  const car = myCarId ? state.cars.find((item) => item.id === myCarId) : undefined;
  const config = myCarId ? CARS.find((item) => item.id === myCarId) : undefined;
  if (!car || !config) {
    showPick();
    return;
  }

  phone.style.setProperty('--car', config.colorHex);
  phone.style.setProperty('--car-soft', config.colorSoft);
  phone.style.setProperty('--car-dark', config.colorDark);
  chipNumber.textContent = config.number;
  chipName.textContent = config.name;
  rankEl.innerHTML = `${car.rank}<em>/${CARS.length}</em>`;
  const lapSpan = state.raceDistance / state.laps;
  const lap = Math.min(state.laps, Math.floor(car.progress / lapSpan) + 1);
  lapEl.textContent = String(state.phase === 'finished' ? state.laps : lap);
  lapTotalEl.textContent = String(state.laps);
  racePhaseLabel.textContent = state.phase === 'countdown'
    ? 'BERSIAP'
    : state.phase === 'racing'
      ? 'LIVE'
      : state.phase === 'finished'
        ? 'FINISH'
        : 'MENUNGGU';

  const myCar = car;
  miniRefs.forEach((refs, carId) => {
    const raceCar = state.cars.find((item) => item.id === carId);
    if (!raceCar) return;
    refs.root.style.order = String(raceCar.rank);
    refs.rank.textContent = String(raceCar.rank);
    refs.bar.style.width = `${Math.min(100, (raceCar.progress / Math.max(1, state.raceDistance)) * 100)}%`;
    refs.root.classList.toggle('is-me', carId === myCarId);
  });

  progressFill.style.width = `${Math.min(100, (myCar.progress / Math.max(1, state.raceDistance)) * 100)}%`;
  supportersEl.textContent = `${myCar.supporters} pendukung`;
  const energy = Math.round(myCar.energy);
  energyPct.textContent = `${energy}%`;
  phone.style.setProperty('--energy', String(energy));
  const turbo = myCar.turboRemaining > 0;
  boostButton.classList.toggle('turbo', turbo);
  boostButton.classList.toggle('locked', state.phase !== 'racing');
  if (turbo) {
    turboLabel.textContent = 'TURBO AKTIF';
    statusEl.textContent = 'TURBO! Terus tap untuk mengisi energi berikutnya.';
  } else if (energy >= 100) {
    turboLabel.textContent = 'TURBO SIAP';
    statusEl.textContent = 'Energi penuh — turbo akan menyala!';
  } else if (state.phase === 'racing') {
    turboLabel.textContent = 'ISI ENERGI';
    statusEl.textContent = 'Tap cepat untuk mengisi energi tim!';
  } else if (state.phase === 'countdown') {
    turboLabel.textContent = 'BERSIAP';
    statusEl.textContent = 'Siap di garis start…';
  } else if (state.phase === 'finished') {
    turboLabel.textContent = 'SELESAI';
    statusEl.textContent = 'Balapan selesai.';
  } else {
    turboLabel.textContent = 'MENUNGGU';
    statusEl.textContent = 'Menunggu host memulai balapan…';
  }

  if (state.phase === 'finished') {
    showWinner(state, myCar);
  } else {
    winnerBanner.hidden = true;
    lastFinishRound = false;
  }
}

function showWinner(state: RoomState, myCar: RaceCarState): void {
  const winner = state.cars.find((car) => car.rank === 1);
  const winnerConfig = winner ? CARS.find((car) => car.id === winner.id) : undefined;
  if (!winner || !winnerConfig) return;
  const isWinner = myCar.id === winner.id;
  const otherSupporters = Math.max(0, myCar.supporters - 1);
  winnerKicker.textContent = isWinner ? 'FINISH · JUARA' : 'FINISH';
  winnerText.textContent = isWinner ? 'MOBILMU MENANG!' : `Posisi #${myCar.rank}`;
  winnerDetail.textContent = isWinner
    ? otherSupporters > 0
      ? `${winnerConfig.name} finis pertama! Kamu dan ${otherSupporters} pendukung lain membawa mereka juara.`
      : `${winnerConfig.name} finis pertama! Kamu satu-satunya pendukung yang membawa mereka juara.`
    : `${winnerConfig.name} finis pertama. Terima kasih sudah mendukung ${CARS.find((car) => car.id === myCar.id)?.name ?? 'timmu'}!`;
  winnerBanner.hidden = false;
  if (!lastFinishRound) {
    lastFinishRound = true;
    if (isWinner) audio.win();
  }
}

function applyState(state: RoomState): void {
  if (state.roomCode !== roomCode) return;
  if (currentState && state.serverTime < currentState.serverTime - 5) return;
  const previousPhase = currentState?.phase ?? null;
  currentState = state;
  serverOffset = state.serverTime - Date.now();
  resetPhoneScroll();
  lapTotalEl.textContent = String(state.laps);
  for (const [carId, refs] of carRefs) {
    refs.count.textContent = String(state.supporters[carId] ?? 0);
  }
  pickPlayers.textContent = `${state.players} pendukung`;
  roomLabel.textContent = formatRoom(roomCode);
  footState.textContent = 'LIVE';

  const shouldShowRace = Boolean(myCarId) && state.phase !== 'lobby';
  if (shouldShowRace) showRace();
  else if (joined) showPick();

  if (state.phase === 'racing') {
    winnerBanner.hidden = true;
    lastFinishRound = false;
    void requestWakeLock();
  } else {
    void releaseWakeLock();
  }

  if (previousPhase === 'finished' && state.phase === 'lobby') {
    lastFinishRound = false;
  }

  if (shouldShowRace) updateRaceUI();
  else if (joined) updatePickUI();
}

function pickCar(carId: CarId): void {
  void audio.unlock();
  const state = currentState;
  if (state && (state.phase === 'countdown' || state.phase === 'racing') && myCarId) {
    pickNote.hidden = false;
    pickNoteText.textContent = 'Pilihan mobil dikunci selama balapan. Tetap dukung timmu!';
    return;
  }
  if (myCarId === carId && state?.phase === 'lobby') {
    pickNote.hidden = false;
    pickNoteText.textContent = 'Kamu sudah siap. Tunggu host memulai balapan.';
    return;
  }
  socket.emit('player:pick', { carId }, (result) => {
    if (!result.ok) {
      pickNote.hidden = false;
      pickNoteText.textContent = result.error || 'Gagal memilih mobil.';
      return;
    }
    myCarId = carId;
    setTheme(carId);
    resetPhoneScroll();
    if (result.state) applyState(result.state);
    if (currentState?.phase !== 'lobby') showRace();
    else showPick();
  });
}

function onTap(event?: Event): void {
  event?.preventDefault();
  const state = currentState;
  if (!state || !myCarId) return;
  if (state.phase !== 'racing') {
    statusEl.textContent = state.phase === 'countdown'
      ? 'Tunggu aba-aba GO!'
      : state.phase === 'finished'
        ? 'Balapan selesai.'
        : 'Tunggu host memulai.';
    return;
  }
  pendingTaps = Math.min(36, pendingTaps + 1);
  void audio.unlock();
  const now = performance.now();
  if (now - lastClickSound > 70) {
    lastClickSound = now;
    audio.tap();
  }
  if (now - lastHaptic > 60 && 'vibrate' in navigator) {
    lastHaptic = now;
    navigator.vibrate(10);
  }
  boostPlus.textContent = '+1';
  boostPlus.classList.remove('pop');
  void boostPlus.offsetWidth;
  boostPlus.classList.add('pop');
  const car = state.cars.find((item) => item.id === myCarId);
  if (car) {
    phone.style.setProperty('--energy', String(Math.round(car.energy)));
  }
}

function updateCountdown(): void {
  const state = currentState;
  if (!state || state.phase !== 'countdown' || state.countdownEndsAt === null) {
    countdownEl.hidden = true;
    lastCountdownLabel = '';
    return;
  }
  const remaining = Math.max(0, state.countdownEndsAt - (Date.now() + serverOffset));
  let label = '';
  if (remaining > 3000) label = '3';
  else if (remaining > 2000) label = '2';
  else if (remaining > 1000) label = '1';
  else label = 'GO!';
  countdownEl.hidden = false;
  if (label !== lastCountdownLabel) {
    lastCountdownLabel = label;
    countdownNumber.textContent = label;
    countdownLabel.textContent = label === 'GO!' ? 'MULAI' : 'BERSIAP';
    countdownNumber.style.animation = 'none';
    void countdownNumber.offsetWidth;
    countdownNumber.style.animation = '';
    audio.countdown(label);
  }
}

function joinRoom(): void {
  if (!roomCode || joining) return;
  joining = true;
  const token = playerToken || undefined;
  window.clearTimeout(joinTimeout);
  socket.emit('player:join', { roomCode, token }, (result) => {
    joining = false;
    if (!result.ok || !result.token || !result.state) {
      clearToken(roomCode);
      showError('Room tidak ditemukan.', result.error || 'Gunakan QR/link terbaru dari layar utama.');
      return;
    }
    joined = true;
    playerToken = result.token;
    saveToken(roomCode, result.token);
    myCarId = result.carId ?? null;
    setTheme(myCarId);
    roomLabel.textContent = formatRoom(roomCode);
    retryBtn.hidden = true;
    connEl.hidden = true;
    footState.textContent = 'LIVE';
    applyState(result.state);
    if (!myCarId) showPick();
    else if (result.state.phase === 'lobby') showPick();
    else showRace();
  });
}

function requestWakeLock(): void {
  if (wakeLock || document.visibilityState !== 'visible') return;
  const nav = navigator as Navigator & {
    wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
  };
  if (!nav.wakeLock) return;
  nav.wakeLock
    .request('screen')
    .then((lock) => {
      wakeLock = lock;
    })
    .catch(() => {
      wakeLock = null;
    });
}

async function releaseWakeLock(): Promise<void> {
  if (!wakeLock) return;
  try {
    await wakeLock.release();
  } catch {
    // ignore
  }
  wakeLock = null;
}

function setSoundButton(): void {
  soundToggle.textContent = audio.enabled ? 'SUARA ON' : 'SUARA OFF';
  soundToggle.classList.toggle('on', audio.enabled);
}

buildCarCards();
buildMiniStandings();
setSoundButton();
setView('boot');
roomLabel.textContent = formatRoom(roomCode);

if (!roomCode) {
  showError('Masukkan kode room.', 'Kode 4 huruf ada di layar utama. Atau scan QR dari layar tersebut.');
} else if (!/^[A-Z0-9]{4}$/.test(roomCode)) {
  showError('Kode tidak valid.', 'Kode room terdiri dari 4 huruf/angka. Cek kembali layar utama.');
} else {
  showBoot();
  const rejoinOnConnect = () => {
    if (!joined) {
      showBoot();
      joinRoom();
    } else {
      connEl.hidden = true;
      // Re-register the socket with the room after a reconnect.
      socket.emit('player:join', { roomCode, token: playerToken || undefined }, (result) => {
        if (result.ok && result.state) {
          joined = true;
          if (result.token) {
            playerToken = result.token;
            saveToken(roomCode, result.token);
          }
          if (result.carId !== undefined) {
            myCarId = result.carId ?? myCarId;
            setTheme(myCarId);
          }
          applyState(result.state);
        } else {
          showError('Room sudah tidak aktif.', 'Muat ulang atau minta QR baru dari layar utama.');
        }
      });
    }
  };
  socket.on('connect', rejoinOnConnect);
  socket.on('disconnect', () => {
    connEl.hidden = false;
    footState.textContent = 'OFFLINE';
    retryBtn.hidden = false;
    window.clearTimeout(joinTimeout);
  });
  socket.on('connect_error', () => {
    footState.textContent = 'OFFLINE';
    retryBtn.hidden = false;
  });
}

socket.on('room:state', (state) => {
  applyState(state);
});

socket.on('room:closed', () => {
  showError('Room ditutup.', 'Muat ulang halaman atau scan QR baru.');
});

socket.on('notice', (message) => {
  pickNote.hidden = false;
  pickNoteText.textContent = message;
});

boostButton.addEventListener('pointerdown', onTap);
boostButton.addEventListener('contextmenu', (event) => event.preventDefault());
carGrid.addEventListener('contextmenu', (event) => event.preventDefault());

soundToggle.addEventListener('click', () => {
  const enabled = audio.toggle();
  setSoundButton();
  if (enabled) void audio.unlock();
});

retryBtn.addEventListener('click', () => window.location.reload());
reloadBtn.addEventListener('click', () => window.location.reload());
joinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const code = roomInput.value.trim().toUpperCase();
  if (!/^[A-Z0-9]{4}$/.test(code)) {
    joinErrorText.textContent = 'Kode harus 4 huruf/angka.';
    return;
  }
  const url = new URL(window.location.href);
  url.searchParams.set('room', code);
  window.location.replace(url.toString());
});

window.setInterval(() => {
  updateCountdown();
}, 100);

window.setInterval(() => {
  if (pendingTaps > 0) {
    const count = pendingTaps;
    pendingTaps = 0;
    if (socket.connected && joined) socket.emit('player:taps', { count });
  }
}, RACE.clientBatchMs);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && currentState?.phase === 'racing') {
    void requestWakeLock();
  }
});

window.addEventListener('beforeunload', () => {
  void releaseWakeLock();
});

if (roomCode && /^[A-Z0-9]{4}$/.test(roomCode)) {
  socket.connect();
}

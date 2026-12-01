import QRCode from 'qrcode';
import { CARS } from '../shared/cars';
import type { CarId } from '../shared/cars';
import { carSvg } from '../shared/car-svg';
import { RACE, type RaceCarState, type RoomState } from '../shared/protocol';
import type { QualityMode } from './quality';
import {
  LANE_OFFSETS,
  TRACK_WIDTH,
  centerlineSamples,
  positionFor,
  sampleAtDistance,
} from '../shared/track';

type CameraMode = 'auto' | 'chase' | 'wide' | 'finish';

export interface HostUICallbacks {
  onStart: () => void;
  onReset: () => void;
  onCamera: (mode: CameraMode) => void;
  onSoundToggle: () => boolean;
  onFullscreen: () => void;
  onCountdownLabel: (label: string) => void;
  onQuality: (mode: QualityMode) => void;
}

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

const CARS_BY_ID = new Map(CARS.map((car) => [car.id, car]));

class Confetti {
  private readonly ctx: CanvasRenderingContext2D;
  private particles: Array<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    size: number;
    width: number;
    rotation: number;
    spin: number;
    color: string;
    life: number;
  }> = [];
  private raf = 0;
  private running = false;
  private spawnUntil = 0;
  private last = 0;
  private readonly colors = ['#d7ff3f', '#ff5a4e', '#4f8cff', '#ffd028', '#8b6bff', '#ffffff', '#24d17e'];

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not available');
    this.ctx = ctx;
    window.addEventListener('resize', this.resize);
    this.resize();
  }

  private resize = (): void => {
    this.canvas.width = Math.floor(window.innerWidth * Math.min(window.devicePixelRatio || 1, 2));
    this.canvas.height = Math.floor(window.innerHeight * Math.min(window.devicePixelRatio || 1, 2));
    this.canvas.style.width = `${window.innerWidth}px`;
    this.canvas.style.height = `${window.innerHeight}px`;
  };

  private spawn(count: number): void {
    const width = this.canvas.width;
    for (let i = 0; i < count; i += 1) {
      this.particles.push({
        x: Math.random() * width,
        y: -20 - Math.random() * 80,
        vx: (Math.random() - 0.5) * 130,
        vy: 70 + Math.random() * 150,
        size: 4 + Math.random() * 8,
        width: 6 + Math.random() * 10,
        rotation: Math.random() * Math.PI,
        spin: (Math.random() - 0.5) * 7,
        color: this.colors[Math.floor(Math.random() * this.colors.length)],
        life: 1,
      });
    }
  }

  start(durationMs = 6000): void {
    this.stop();
    this.running = true;
    this.spawnUntil = performance.now() + durationMs;
    this.last = performance.now();
    this.spawn(160);
    const loop = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      if (now < this.spawnUntil) this.spawn(4);
      this.draw(dt);
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.particles = [];
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  private draw(dt: number): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    const scale = this.canvas.width / window.innerWidth;
    for (const particle of this.particles) {
      particle.vy += 260 * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.rotation += particle.spin * dt;
      particle.life -= dt * 0.13;
      if (particle.y > this.canvas.height + 40) particle.life = 0;
      if (particle.life <= 0) continue;
      ctx.save();
      ctx.translate(particle.x, particle.y);
      ctx.rotate(particle.rotation);
      ctx.globalAlpha = Math.min(1, particle.life * 2);
      ctx.fillStyle = particle.color;
      ctx.fillRect((-particle.width / 2) * scale, (-particle.size / 2) * scale, particle.width * scale, particle.size * scale);
      ctx.restore();
    }
    this.particles = this.particles.filter((particle) => particle.life > 0);
  }
}

export class HostUI {
  private readonly eventTitle = el<HTMLHeadingElement>('event-title');
  private readonly roomCode = el<HTMLElement>('room-code');
  private readonly topRoom = el<HTMLElement>('top-room');

  private readonly joinUrl = el<HTMLElement>('join-url');
  private readonly qrImage = el<HTMLImageElement>('qr');
  private readonly qrShell = el<HTMLElement>('qr-shell');
  private readonly qrModal = el<HTMLElement>('qr-modal');
  private readonly qrLarge = el<HTMLImageElement>('qr-large');
  private readonly qrModalClose = el<HTMLButtonElement>('qr-modal-close');
  private readonly qrModalCode = el<HTMLElement>('qr-modal-code');
  private readonly playerCount = el<HTMLElement>('player-count');
  private readonly hudPlayers = el<HTMLElement>('hud-players');
  private readonly lobby = el<HTMLElement>('lobby');
  private readonly raceHud = el<HTMLElement>('race-hud');
  private readonly finish = el<HTMLElement>('finish');
  private readonly countdown = el<HTMLElement>('countdown');
  private readonly raceStatus = el<HTMLElement>('race-status');
  private readonly lapCurrent = el<HTMLElement>('lap-current');
  private readonly lapTotal = el<HTMLElement>('lap-total');
  private readonly lobbyLap = el<HTMLElement>('lobby-lap');
  private readonly carCards = el<HTMLElement>('car-cards');
  private readonly standings = el<HTMLElement>('standings');
  private readonly minimapCanvas = el<HTMLCanvasElement>('minimap');
  private readonly startBtn = el<HTMLButtonElement>('start-btn');
  private readonly btnStart = el<HTMLButtonElement>('btn-start');
  private readonly againBtn = el<HTMLButtonElement>('again-btn');
  private readonly btnReset = el<HTMLButtonElement>('btn-reset');
  private readonly btnSound = el<HTMLButtonElement>('btn-sound');
  private readonly btnFullscreen = el<HTMLButtonElement>('btn-fullscreen');
  private readonly btnHide = el<HTMLButtonElement>('btn-hide');
  private readonly toast = el<HTMLElement>('toast');
  private readonly connBanner = el<HTMLElement>('conn-banner');
  private readonly reloadingNote = el<HTMLElement>('reloading-note');
  private readonly finishCard = el<HTMLElement>('finish-card');
  private readonly winnerNumber = el<HTMLElement>('winner-number');
  private readonly winnerTitle = el<HTMLElement>('winner-title');
  private readonly winnerSub = el<HTMLElement>('winner-sub');
  private readonly podium = el<HTMLElement>('podium');
  private readonly broadcastBanner = el<HTMLElement>('broadcast-banner');
  private readonly broadcastBannerText = el<HTMLElement>('broadcast-banner-text');
  private readonly confetti = new Confetti(el<HTMLCanvasElement>('confetti'));
  private readonly minimapCtx: CanvasRenderingContext2D;
  private readonly minimapTrack = centerlineSamples(220);

  private readonly cardRefs = new Map<CarId, { meter: HTMLElement; count: HTMLElement }>();
  private readonly standingRefs = new Map<
    CarId,
    {
      row: HTMLElement;
      rank: HTMLElement;
      name: HTMLElement;
      energy: HTMLElement;
      supporters: HTMLElement;
    }
  >();

  private currentState: RoomState | null = null;
  private serverOffset = 0;
  private lastJoinUrl = '';
  private finishShown = false;
  private countdownLabel = '';
  private toastTimer = 0;
  private lastMinimapDraw = 0;
  private finalLapAnnounced = false;
  private photoFinishAnnounced = false;
  private broadcastTimer = 0;
  private readonly cameraButtons: Array<[HTMLButtonElement, CameraMode]>;
  private readonly qualityButtons: Array<[HTMLButtonElement, QualityMode]>;

  constructor(private readonly callbacks: HostUICallbacks) {
    const minimapContext = this.minimapCanvas.getContext('2d');
    if (!minimapContext) throw new Error('Canvas 2D not available');
    this.minimapCtx = minimapContext;
    this.minimapCanvas.width = 720;
    this.minimapCanvas.height = 420;

    this.buildCarCards();
    this.buildStandings();

    this.startBtn.addEventListener('click', () => callbacks.onStart());
    this.btnStart.addEventListener('click', () => callbacks.onStart());
    this.againBtn.addEventListener('click', () => callbacks.onStart());
    this.btnReset.addEventListener('click', () => callbacks.onReset());
    this.btnSound.addEventListener('click', () => {
      const enabled = callbacks.onSoundToggle();
      this.btnSound.textContent = enabled ? 'SOUND ON' : 'SOUND OFF';
      this.btnSound.classList.toggle('active', enabled);
    });
    this.btnFullscreen.addEventListener('click', () => callbacks.onFullscreen());
    this.btnHide.addEventListener('click', () => this.toggleControls());

    this.qrShell.addEventListener('click', () => this.openQrModal());
    this.qrShell.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.openQrModal();
      }
    });
    this.qrModalClose.addEventListener('click', () => this.closeQrModal());
    this.qrModal.addEventListener('click', (event) => {
      if (event.target === this.qrModal) this.closeQrModal();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') this.closeQrModal();
    });

    this.cameraButtons = [
      [el<HTMLButtonElement>('cam-auto'), 'auto'],
      [el<HTMLButtonElement>('cam-chase'), 'chase'],
      [el<HTMLButtonElement>('cam-wide'), 'wide'],
      [el<HTMLButtonElement>('cam-finish'), 'finish'],
    ];
    for (const [button, mode] of this.cameraButtons) {
      button.addEventListener('click', () => this.selectCamera(mode));
    }

    this.qualityButtons = [
      [el<HTMLButtonElement>('quality-auto'), 'auto'],
      [el<HTMLButtonElement>('quality-high'), 'high'],
      [el<HTMLButtonElement>('quality-low'), 'low'],
    ];
    for (const [button, mode] of this.qualityButtons) {
      button.addEventListener('click', () => this.selectQuality(mode));
    }

    this.lapTotal.textContent = String(RACE.laps);
    this.lobbyLap.textContent = String(RACE.laps);
  }

  private buildCarCards(): void {
    this.carCards.innerHTML = '';
    for (const car of CARS) {
      const card = document.createElement('article');
      card.className = 'car-card';
      card.style.setProperty('--car', car.colorHex);
      card.style.setProperty('--car-soft', car.colorSoft);
      card.innerHTML = `
        <div class="car-card-top">
          <span class="car-number">${car.number}</span>
          <span class="car-support"><b data-support>0</b></span>
        </div>
        <div class="car-name">${car.name}</div>
        <div class="car-role">TIM ${car.name.toUpperCase()}</div>
        <div class="car-mini">${carSvg(car.colorHex, car.colorSoft, car.number)}</div>
        <div class="car-meter"><span data-meter></span></div>
      `;
      this.carCards.appendChild(card);
      this.cardRefs.set(car.id, {
        meter: card.querySelector('[data-meter]') as HTMLElement,
        count: card.querySelector('[data-support]') as HTMLElement,
      });
    }
  }

  private buildStandings(): void {
    this.standings.innerHTML = '';
    for (const car of CARS) {
      const row = document.createElement('div');
      row.className = 'standing-row';
      row.style.setProperty('--car', car.colorHex);
      row.innerHTML = `
        <span class="standing-rank" data-rank>–</span>
        <span class="standing-color"></span>
        <span class="standing-name">${car.name} <small>#${car.number}</small></span>
        <span class="standing-meta">
          <span class="standing-energy"><span data-energy></span></span>
          <span class="standing-supporters" data-supporters>0 pendukung</span>
        </span>
      `;
      this.standings.appendChild(row);
      this.standingRefs.set(car.id, {
        row,
        rank: row.querySelector('[data-rank]') as HTMLElement,
        name: row.querySelector('.standing-name') as HTMLElement,
        energy: row.querySelector('[data-energy]') as HTMLElement,
        supporters: row.querySelector('[data-supporters]') as HTMLElement,
      });
    }
  }

  setEventConfig(title: string, subtitle: string): void {
    this.eventTitle.textContent = title;
    if (subtitle) this.eventTitle.title = subtitle;
    document.title = `${title} — Host`;
  }

  async setJoinInfo(roomCode: string, joinUrl: string): Promise<void> {
    this.roomCode.textContent = roomCode;
    this.topRoom.textContent = roomCode;
    this.joinUrl.textContent = joinUrl.replace(/^https?:\/\//, '');
    if (joinUrl === this.lastJoinUrl) return;
    this.lastJoinUrl = joinUrl;
    try {
      const dataUrl = await QRCode.toDataURL(joinUrl, {
        width: 512,
        margin: 3,
        errorCorrectionLevel: 'M',
        color: { dark: '#071018', light: '#eef2f6' },
      });
      this.qrImage.src = dataUrl;
      this.qrImage.alt = `QR untuk bergabung ke room ${roomCode}`;
      this.qrLarge.src = dataUrl;
      this.qrModalCode.textContent = roomCode;
    } catch {
      this.showToast('QR gagal dibuat. Gunakan link di bawah.');
    }
  }

  setWaiting(visible: boolean): void {
    this.reloadingNote.hidden = !visible;
  }

  setConnected(connected: boolean): void {
    this.connBanner.hidden = connected;
  }

  applyState(state: RoomState): void {
    this.currentState = state;
    this.serverOffset = state.serverTime - Date.now();
    const wasFinished = this.finishShown;
    if (state.phase !== 'finished') {
      this.finishShown = false;
      if (wasFinished) this.confetti.stop();
      this.finish.hidden = true;
    }
    if (state.phase === 'lobby') {
      this.lobby.hidden = false;
      this.raceHud.hidden = true;
      this.finish.hidden = true;
      this.countdown.hidden = true;
      this.countdownLabel = '';
    } else {
      this.lobby.hidden = true;
      this.raceHud.hidden = false;
      this.qrModal.hidden = true;
    }

    if (state.phase !== 'racing') {
      this.hideBroadcastBanner();
      this.finalLapAnnounced = false;
      this.photoFinishAnnounced = false;
    }

    this.playerCount.textContent = String(state.players);
    this.hudPlayers.textContent = String(state.players);
    this.lapTotal.textContent = String(state.laps);
    this.lobbyLap.textContent = String(state.laps);
    this.updateSupporters(state);
    this.updateStandings(state.cars);
    this.updateHud(state);
    this.updateMinimap(state);
    this.startBtn.disabled = state.phase === 'countdown' || state.phase === 'racing';
    this.btnStart.disabled = state.phase === 'countdown' || state.phase === 'racing';

    if (state.phase === 'finished' && !this.finishShown) {
      const now = Date.now() + this.serverOffset;
      const elapsed = state.finishedAt ? now - state.finishedAt : 0;
      if (elapsed >= RACE.finishOverlayDelayMs) this.showFinish(state);
    }
  }

  tick(): void {
    const state = this.currentState;
    if (!state) return;
    const serverNow = Date.now() + this.serverOffset;
    this.updateHud(state);

    if (state.phase === 'countdown' && state.countdownEndsAt) {
      const remaining = Math.max(0, state.countdownEndsAt - serverNow);
      let label = '';
      if (remaining > 3000) label = '3';
      else if (remaining > 2000) label = '2';
      else if (remaining > 1000) label = '1';
      else label = 'GO!';

      this.countdown.hidden = false;
      this.countdown.classList.toggle('go', label === 'GO!');
      if (label !== this.countdownLabel) {
        this.countdownLabel = label;
        this.countdown.textContent = label;
        this.countdown.style.animation = 'none';
        void this.countdown.offsetWidth;
        this.countdown.style.animation = '';
        this.callbacks.onCountdownLabel(label);
      }
    } else {
      this.countdown.hidden = true;
      this.countdownLabel = '';
    }

    if (state.phase === 'finished' && !this.finishShown && state.finishedAt) {
      if (serverNow - state.finishedAt >= RACE.finishOverlayDelayMs) {
        this.showFinish(state);
      }
    }

    if (state.phase === 'racing') {
      const leader = [...state.cars].sort((a, b) => a.rank - b.rank)[0];
      const second = [...state.cars].sort((a, b) => a.rank - b.rank)[1];
      if (leader) {
        const lapSpan = state.raceDistance / state.laps;
        if (!this.finalLapAnnounced && leader.progress >= lapSpan * (state.laps - 1)) {
          this.finalLapAnnounced = true;
          this.announceBroadcast('FINAL LAP');
        }
        const remaining = state.raceDistance - leader.progress;
        if (
          !this.photoFinishAnnounced &&
          second &&
          remaining < 24 &&
          leader.progress - second.progress < 3
        ) {
          this.photoFinishAnnounced = true;
          this.announceBroadcast('PHOTO FINISH');
        }
      }
    }

    if (serverNow - this.lastMinimapDraw > 110) {
      this.lastMinimapDraw = serverNow;
      this.updateMinimap(state);
    }
  }

  private updateHud(state: RoomState): void {
    const leader = [...state.cars].sort((a, b) => a.rank - b.rank)[0];
    const lapSpan = state.raceDistance / state.laps;
    const lap = leader ? Math.min(state.laps, Math.floor(leader.progress / lapSpan) + 1) : 1;
    this.lapCurrent.textContent = String(state.phase === 'finished' ? state.laps : lap);
    const serverNow = Date.now() + this.serverOffset;
    if (state.phase === 'countdown') {
      this.raceStatus.textContent = 'SIAP DI GARIS START';
    } else if (state.phase === 'racing') {
      const elapsed = state.raceStartedAt ? Math.max(0, serverNow - state.raceStartedAt) : 0;
      this.raceStatus.textContent = `LIVE · LAP ${lap}/${state.laps} · ${this.formatTime(elapsed)}`;
    } else if (state.phase === 'finished') {
      this.raceStatus.textContent = 'BALAPAN SELESAI';
    } else {
      this.raceStatus.textContent = 'MENUNGGU PESERTA';
    }
  }

  private formatTime(ms: number): string {
    const total = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  private updateSupporters(state: RoomState): void {
    const max = Math.max(1, ...Object.values(state.supporters));
    for (const car of CARS) {
      const count = state.supporters[car.id] ?? 0;
      const refs = this.cardRefs.get(car.id);
      if (!refs) continue;
      refs.count.textContent = String(count);
      refs.meter.style.width = `${Math.round((count / max) * 100)}%`;
    }
  }

  private updateStandings(cars: RaceCarState[]): void {
    const sorted = [...cars].sort((a, b) => a.rank - b.rank);
    for (const car of sorted) {
      const refs = this.standingRefs.get(car.id);
      if (!refs) continue;
      refs.row.style.order = String(car.rank);
      refs.rank.textContent = String(car.rank);
      refs.row.classList.toggle('is-finished', car.finished);
      refs.energy.style.width = `${Math.round(car.energy)}%`;
      refs.supporters.textContent = `${car.supporters} pendukung`;
    }
  }

  private updateMinimap(state: RoomState): void {
    const ctx = this.minimapCtx;
    const width = this.minimapCanvas.width;
    const height = this.minimapCanvas.height;
    ctx.clearRect(0, 0, width, height);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const point of this.minimapTrack) {
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
    }
    const padding = 54;
    const scale = Math.min((width - padding * 2) / (maxX - minX), (height - padding * 2) / (maxZ - minZ));
    const offsetX = (width - (maxX - minX) * scale) / 2 - minX * scale;
    const offsetZ = (height - (maxZ - minZ) * scale) / 2 - minZ * scale;
    const map = (x: number, z: number): [number, number] => [offsetX + x * scale, offsetZ + z * scale];

    const drawTrackPath = (lineWidth: number, color: string): void => {
      ctx.beginPath();
      this.minimapTrack.forEach((point, index) => {
        const [x, y] = map(point.x, point.z);
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.lineWidth = lineWidth;
      ctx.strokeStyle = color;
      ctx.lineJoin = 'round';
      ctx.stroke();
    };

    drawTrackPath(32, 'rgba(0,0,0,0.4)');
    drawTrackPath(25, '#101824');
    drawTrackPath(17, '#1c2736');
    drawTrackPath(1.6, 'rgba(190,206,230,0.28)');

    const start = sampleAtDistance(0);
    const [sx, sy] = map(start.x - start.nx * (TRACK_WIDTH / 2), start.z - start.nz * (TRACK_WIDTH / 2));
    const [ex, ey] = map(start.x + start.nx * (TRACK_WIDTH / 2), start.z + start.nz * (TRACK_WIDTH / 2));
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(247,249,255,0.9)';
    ctx.stroke();

    const leader = [...state.cars].sort((a, b) => a.rank - b.rank)[0];
    for (const car of state.cars) {
      const index = CARS.findIndex((item) => item.id === car.id);
      const point = positionFor(car.progress, LANE_OFFSETS[index] ?? 0);
      const [x, y] = map(point.x, point.z);
      const config = CARS_BY_ID.get(car.id);
      if (!config) continue;
      if (car.id === leader?.id) {
        ctx.beginPath();
        ctx.arc(x, y, 15, 0, Math.PI * 2);
        ctx.fillStyle = `${config.colorHex}22`;
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(x, y, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = config.colorHex;
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#f4f7ff';
      ctx.stroke();
    }
  }

  private announceBroadcast(text: string): void {
    this.broadcastBannerText.textContent = text;
    this.broadcastBanner.hidden = false;
    this.broadcastBanner.classList.add('show');
    window.clearTimeout(this.broadcastTimer);
    this.broadcastTimer = window.setTimeout(() => {
      this.broadcastBanner.classList.remove('show');
      window.setTimeout(() => {
        this.broadcastBanner.hidden = true;
      }, 280);
    }, 3200);
  }

  private hideBroadcastBanner(): void {
    window.clearTimeout(this.broadcastTimer);
    this.broadcastBanner.classList.remove('show');
    this.broadcastBanner.hidden = true;
  }

  private showFinish(state: RoomState): void {
    this.finishShown = true;
    const winner = state.winnerCarId ? CARS_BY_ID.get(state.winnerCarId) : undefined;
    if (!winner) return;
    this.finishCard.style.setProperty('--winner', winner.colorHex);
    this.winnerNumber.textContent = `#${winner.number} · ${winner.name.toUpperCase()}`;
    this.winnerTitle.textContent = `${winner.name.toUpperCase()} MENANG!`;
    this.winnerSub.textContent = `Didukung ${state.supporters[winner.id] ?? 0} penonton. Energi tim membawa mereka ke garis finis.`;
    this.podium.innerHTML = '';
    const sorted = [...state.cars].sort((a, b) => a.rank - b.rank).slice(0, 3);
    for (const car of sorted) {
      const config = CARS_BY_ID.get(car.id);
      if (!config) continue;
      const row = document.createElement('div');
      row.className = `podium-row${car.rank === 1 ? ' first' : ''}`;
      row.style.setProperty('--car', config.colorHex);
      const time = car.finishTimeMs ? this.formatTime(car.finishTimeMs) : '—';
      row.innerHTML = `
        <span class="podium-place">P${car.rank}</span>
        <span class="podium-color"></span>
        <span class="podium-name">${config.name} <small>#${config.number}</small></span>
        <span class="podium-time">${time}</span>
      `;
      this.podium.appendChild(row);
    }
    this.finish.hidden = false;
    this.confetti.start(6500);
  }

  openQrModal(): void {
    if (!this.qrImage.src) return;
    this.qrModal.hidden = false;
  }

  closeQrModal(): void {
    this.qrModal.hidden = true;
  }

  toggleQrModal(): void {
    if (this.qrModal.hidden) this.openQrModal();
    else this.closeQrModal();
  }

  selectCamera(mode: CameraMode): void {
    for (const [button, buttonMode] of this.cameraButtons) {
      button.classList.toggle('active', buttonMode === mode);
    }
    this.callbacks.onCamera(mode);
  }

  setQuality(mode: QualityMode): void {
    for (const [button, buttonMode] of this.qualityButtons) {
      button.classList.toggle('active', buttonMode === mode);
    }
  }

  selectQuality(mode: QualityMode): void {
    this.setQuality(mode);
    this.callbacks.onQuality(mode);
  }

  toggleControls(): void {
    const hidden = document.body.classList.toggle('controls-hidden');
    this.btnHide.textContent = hidden ? 'SHOW' : 'HIDE';
  }

  showToast(message: string, duration = 2600): void {
    this.toast.textContent = message;
    this.toast.classList.add('show');
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('show'), duration);
  }

  setSoundEnabled(enabled: boolean): void {
    this.btnSound.textContent = enabled ? 'SOUND ON' : 'SOUND OFF';
    this.btnSound.classList.toggle('active', enabled);
  }
}

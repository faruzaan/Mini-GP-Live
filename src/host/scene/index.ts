import * as THREE from 'three';
import { CARS } from '../../shared/cars';
import type { CarId } from '../../shared/cars';
import { RACE, type RoomState } from '../../shared/protocol';
import {
  LANE_OFFSETS,
  TRACK_LENGTH,
  positionFor,
  sampleAtDistance,
} from '../../shared/track';
import { CarVisual } from './car';
import { TrackEnvironment } from './environment';

type CameraMode = 'auto' | 'chase' | 'wide' | 'finish';

function normalizeAngle(angle: number): number {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

function targetPixelRatio(): number {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const budget = 3_600_000;
  const byBudget = Math.sqrt(budget / (width * height));
  return Math.max(0.75, Math.min(window.devicePixelRatio || 1, 1.75, byBudget));
}

class CameraDirector {
  mode: CameraMode = 'auto';
  private readonly position = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private fov = 52;
  private initialised = false;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  private startView(): { position: THREE.Vector3; look: THREE.Vector3; fov: number } {
    const start = sampleAtDistance(0);
    return {
      position: new THREE.Vector3(start.x - 15, 12, start.z + 20),
      look: new THREE.Vector3(start.x + 3, 1.2, start.z),
      fov: 46,
    };
  }

  update(
    state: RoomState,
    leaderProgress: number,
    displayProgress: Map<CarId, number>,
    dt: number,
    elapsed: number,
  ): void {
    let desiredPosition: THREE.Vector3;
    let desiredLook: THREE.Vector3;
    let desiredFov = 52;

    const effectiveMode: CameraMode = this.mode === 'auto'
      ? state.phase === 'lobby'
        ? 'auto'
        : state.phase === 'finished'
          ? 'finish'
          : state.phase === 'countdown'
            ? 'auto'
            : 'chase'
      : this.mode;

    if (state.phase === 'lobby' && this.mode === 'auto') {
      desiredPosition = new THREE.Vector3(
        34 + Math.sin(elapsed * 0.08) * 4,
        14.5 + Math.sin(elapsed * 0.17) * 0.7,
        24 + Math.cos(elapsed * 0.08) * 1.5,
      );
      desiredLook = new THREE.Vector3(0, 1.1, 33);
      desiredFov = 47;
    } else if (state.phase === 'countdown' || state.phase === 'finished' || effectiveMode === 'finish') {
      const view = this.startView();
      desiredPosition = view.position;
      desiredLook = view.look;
      desiredFov = view.fov;
    } else if (effectiveMode === 'wide') {
      desiredPosition = new THREE.Vector3(20, 96, 80);
      desiredLook = new THREE.Vector3(14, 0, -8);
      desiredFov = 48;
    } else if (effectiveMode === 'chase') {
      const s = sampleAtDistance(Math.max(0, leaderProgress));
      const forward = new THREE.Vector3(s.tx, 0, s.tz);
      const side = new THREE.Vector3(s.nx, 0, s.nz);
      desiredPosition = new THREE.Vector3(
        s.x - forward.x * 17 + side.x * 1.6,
        9.2,
        s.z - forward.z * 17 + side.z * 1.6,
      );
      desiredLook = new THREE.Vector3(
        s.x + forward.x * 15 + side.x * 0.6,
        1.1,
        s.z + forward.z * 15 + side.z * 0.6,
      );
      desiredFov = 55;
    } else {
      const view = this.startView();
      desiredPosition = view.position;
      desiredLook = view.look;
      desiredFov = view.fov;
    }

    if (state.phase === 'racing' && effectiveMode === 'chase') {
      const s = sampleAtDistance(Math.max(0, leaderProgress));
      desiredPosition.y += Math.sin(elapsed * 1.3) * 0.12;
      void s;
    }

    const smoothing = this.initialised ? 1 - Math.exp(-dt * 3.4) : 1;
    this.position.lerp(desiredPosition, smoothing);
    this.look.lerp(desiredLook, smoothing);
    this.fov += (desiredFov - this.fov) * smoothing;
    this.initialised = true;

    this.camera.position.copy(this.position);
    this.camera.lookAt(this.look);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  reset(): void {
    this.initialised = false;
  }
}

function placeholderState(): RoomState {
  return {
    roomCode: '----',
    eventTitle: 'Mini GP Live',
    eventSubtitle: '',
    phase: 'lobby',
    players: 0,
    supporters: { merah: 0, biru: 0, hijau: 0, kuning: 0, ungu: 0, oranye: 0 },
    cars: CARS.map((car, index) => ({
      id: car.id,
      progress: 0,
      speed: 0,
      energy: 0,
      turboRemaining: 0,
      cooldownRemaining: 0,
      rank: index + 1,
      finished: false,
      finishTimeMs: null,
      supporters: 0,
    })),
    laps: RACE.laps,
    raceDistance: TRACK_LENGTH * RACE.laps,
    countdownEndsAt: null,
    raceStartedAt: null,
    finishedAt: null,
    winnerCarId: null,
    finishOrder: [],
    serverTime: Date.now(),
  };
}

export class RaceScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  private readonly environment: TrackEnvironment;
  private readonly director: CameraDirector;
  private readonly cars = new Map<CarId, CarVisual>();
  private readonly displayProgress = new Map<CarId, number>();
  private readonly clock = new THREE.Clock();
  private state: RoomState = placeholderState();
  private serverOffset = 0;
  private running = false;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(targetPixelRatio());
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.32;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setClearColor(0x03060c, 1);

    this.scene.fog = new THREE.Fog(0x050912, 155, 400);
    this.camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.1, 500);
    this.camera.position.set(120, 60, 90);
    this.director = new CameraDirector(this.camera);

    const anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.environment = new TrackEnvironment(this.scene, anisotropy);

    CARS.forEach((config, index) => {
      const visual = new CarVisual(config, anisotropy);
      this.cars.set(config.id, visual);
      this.displayProgress.set(config.id, 0);
      const sample = positionFor(0, LANE_OFFSETS[index]);
      visual.root.position.set(sample.x, 0.055, sample.z);
      visual.root.rotation.y = sample.heading;
      this.scene.add(visual.root);
    });

    window.addEventListener('resize', this.resize);
    this.resize();
    this.running = true;
    this.renderer.setAnimationLoop(this.animate);
    this.updateCars(0, 0);

    // QA-only hooks used by scripts/smoke-test.mjs. They are not exposed on the
    // normal event URL, and they are handy when tuning cameras on a remote box.
    const qaMode = import.meta.env.DEV || new URLSearchParams(window.location.search).get('qa') === '1';
    if (qaMode) {
      const resizeDebug = () => this.resize();
      (window as unknown as { __miniRaceScene?: RaceScene }).__miniRaceScene = this;
      (window as unknown as { __miniRaceResize?: () => void }).__miniRaceResize = resizeDebug;
      (window as unknown as { __miniRaceFreeze?: () => void }).__miniRaceFreeze = () => {
        this.running = false;
        this.renderer.setAnimationLoop(null);
        this.updateCars(0.016, this.clock.elapsedTime);
        this.director.update(this.state, 0, this.displayProgress, 1, this.clock.elapsedTime);
        const countdownMs = this.state.countdownEndsAt
          ? Math.max(0, this.state.countdownEndsAt - (Date.now() + this.serverOffset))
          : 0;
        this.environment.update(this.state, countdownMs, performance.now());
        this.renderer.render(this.scene, this.camera);
      };
      (window as unknown as { __miniRaceResume?: () => void }).__miniRaceResume = () => {
        if (this.running) return;
        this.running = true;
        this.director.reset();
        this.clock.start();
        this.renderer.setAnimationLoop(this.animate);
      };
      (window as unknown as { __miniRaceSnap?: () => void }).__miniRaceSnap = () => {
        this.running = false;
        this.renderer.setAnimationLoop(null);
        for (const car of this.state.cars) this.displayProgress.set(car.id, car.progress);
        this.updateCars(0.1, this.clock.elapsedTime);
        const leader = [...this.state.cars].sort((a, b) => a.rank - b.rank)[0];
        const leaderProgress = leader ? this.displayProgress.get(leader.id) ?? 0 : 0;
        const countdownMs = this.state.countdownEndsAt
          ? Math.max(0, this.state.countdownEndsAt - (Date.now() + this.serverOffset))
          : 0;
        this.director.reset();
        this.director.update(this.state, leaderProgress, this.displayProgress, 1, this.clock.elapsedTime);
        this.environment.update(this.state, countdownMs, performance.now());
        this.renderer.render(this.scene, this.camera);
      };
    }
  }

  setState(state: RoomState): void {
    const previous = this.state;
    this.state = state;
    this.serverOffset = state.serverTime - Date.now();
    if (state.phase === 'lobby') {
      for (const car of state.cars) this.displayProgress.set(car.id, car.progress);
    } else {
      for (const car of state.cars) {
        const current = this.displayProgress.get(car.id) ?? car.progress;
        if (Math.abs(car.progress - current) > 8) this.displayProgress.set(car.id, car.progress);
      }
    }
    if (previous.phase !== 'lobby' && state.phase === 'lobby') {
      this.director.reset();
    }
  }

  setCameraMode(mode: CameraMode): void {
    this.director.setMode(mode);
  }

  getCameraMode(): CameraMode {
    return this.director.mode;
  }

  private resize = (): void => {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(targetPixelRatio());
    this.renderer.setSize(width, height, false);
  };

  private updateCars(dt: number, elapsed: number): void {
    for (const carState of this.state.cars) {
      const visual = this.cars.get(carState.id);
      if (!visual) continue;
      const index = CARS.findIndex((car) => car.id === carState.id);
      const lane = LANE_OFFSETS[index] ?? 0;
      const previous = this.displayProgress.get(carState.id) ?? carState.progress;
      let display = previous;
      if (this.state.phase === 'lobby') {
        display = carState.progress;
      } else if (Math.abs(carState.progress - previous) > 8) {
        display = carState.progress;
      } else {
        display += (carState.progress - previous) * Math.min(1, dt * 14);
      }
      this.displayProgress.set(carState.id, display);

      const sample = positionFor(display, lane);
      const ahead = sampleAtDistance(display + 3.1);
      const turn = normalizeAngle(ahead.heading - sample.heading);
      visual.update(dt, {
        x: sample.x,
        z: sample.z,
        heading: sample.heading,
        turn,
        speed: carState.speed,
        turbo: carState.turboRemaining,
        energy: carState.energy,
        finished: carState.finished,
      });
    }
  }

  private animate = (): void => {
    if (!this.running) return;
    const dt = Math.min(0.06, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;
    this.updateCars(dt, elapsed);

    const leader = [...this.state.cars].sort((a, b) => a.rank - b.rank)[0];
    const leaderId = leader?.id;
    const leaderProgress = leaderId ? this.displayProgress.get(leaderId) ?? 0 : 0;

    const countdownMs = this.state.countdownEndsAt
      ? Math.max(0, this.state.countdownEndsAt - (Date.now() + this.serverOffset))
      : 0;

    this.environment.update(this.state, countdownMs, performance.now());
    this.director.update(this.state, leaderProgress, this.displayProgress, dt, elapsed);
    this.renderer.render(this.scene, this.camera);
  };

  dispose(): void {
    this.running = false;
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.resize);
    this.renderer.dispose();
  }
}

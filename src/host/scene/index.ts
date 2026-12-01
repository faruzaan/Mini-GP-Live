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
import {
  CarVisual,
  createWheelGeometry,
  createWheelMaterial,
} from './car';
import { TrackEnvironment } from './environment';
import { SnapshotBuffer, type InterpolatedCar, type InterpolationSample } from './interpolation';
import { ParticleField } from './particles';
import { createGlowTexture, createSmokeTexture } from './textures';
import {
  QUALITY_PROFILES,
  readStoredQuality,
  type QualityMode,
} from '../quality';

type CameraMode = 'auto' | 'chase' | 'wide' | 'finish';

export interface PerfStats {
  fps: number;
  frameMs: number;
  calls: number;
  triangles: number;
  width: number;
  height: number;
  scale: number;
  quality: QualityMode;
  shadows: boolean;
  bufferDepthMs: number;
  snapshotGapMs: number;
  extrapolated: boolean;
}

function normalizeAngle(angle: number): number {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

type AutoShotType = 'chase' | 'trackside' | 'ahead' | 'high';

interface AutoShot {
  type: AutoShotType;
  side: -1 | 1;
  fov: number;
}

class CameraDirector {
  mode: CameraMode = 'auto';
  private readonly position = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private fov = 52;
  private initialised = false;
  private lastPhase: RoomState['phase'] = 'lobby';
  private autoShotIndex = 0;
  private autoCutAt = 0;
  private autoShot: AutoShot | null = null;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  setMode(mode: CameraMode): void {
    this.mode = mode;
    this.initialised = false;
    this.autoShot = null;
  }

  private startView(): { position: THREE.Vector3; look: THREE.Vector3; fov: number } {
    const start = sampleAtDistance(0);
    return {
      position: new THREE.Vector3(start.x - 15, 11.2, start.z + 20),
      look: new THREE.Vector3(start.x + 3, 1.2, start.z),
      fov: 43,
    };
  }

  private trackPosition(distance: number, side: -1 | 1, offset: number, height: number): THREE.Vector3 {
    const s = sampleAtDistance(distance);
    return new THREE.Vector3(
      s.x + s.nx * side * offset,
      height,
      s.z + s.nz * side * offset,
    );
  }

  private chooseAutoShot(now: number, leaderProgress: number): void {
    const sequence: AutoShot[] = [
      { type: 'chase', side: 1, fov: 52 },
      { type: 'trackside', side: -1, fov: 40 },
      { type: 'trackside', side: 1, fov: 38 },
      { type: 'ahead', side: -1, fov: 36 },
      { type: 'chase', side: 1, fov: 52 },
      { type: 'high', side: 1, fov: 35 },
      { type: 'trackside', side: 1, fov: 38 },
    ];
    const shot = sequence[this.autoShotIndex % sequence.length];
    this.autoShotIndex += 1;
    this.autoShot = shot;
    const duration = shot.type === 'chase' ? 5.6 : shot.type === 'high' ? 4.8 : shot.type === 'ahead' ? 4.2 : 3.4;
    this.autoCutAt = now + duration;

    this.initialised = false;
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
    let cut = false;

    const progressValues = [...displayProgress.values()];
    const packCenter = progressValues.length
      ? progressValues.reduce((sum, value) => sum + value, 0) / progressValues.length
      : leaderProgress;
    const packSample = sampleAtDistance(packCenter);
    const packLook = new THREE.Vector3(packSample.x, 1.15, packSample.z);

    if (state.phase !== this.lastPhase) {
      this.lastPhase = state.phase;
      this.autoShot = null;
      this.autoCutAt = 0;
      this.autoShotIndex = 0;
      this.initialised = false;
    }

    const manual = this.mode !== 'auto';
    let effectiveMode: CameraMode = this.mode;
    if (!manual) {
      if (state.phase === 'lobby') effectiveMode = 'auto';
      else if (state.phase === 'finished') effectiveMode = 'finish';
      else if (state.phase === 'countdown') effectiveMode = 'finish';
      else effectiveMode = 'chase';
    }

    if (state.phase === 'lobby' && !manual) {
      desiredPosition = new THREE.Vector3(
        34 + Math.sin(elapsed * 0.08) * 4,
        14.5 + Math.sin(elapsed * 0.17) * 0.7,
        24 + Math.cos(elapsed * 0.08) * 1.5,
      );
      desiredLook = new THREE.Vector3(0, 1.1, 33);
      desiredFov = 47;
    } else if (state.phase === 'countdown' || state.phase === 'finished' || (manual && effectiveMode === 'finish')) {
      const view = this.startView();
      desiredPosition = view.position;
      desiredLook = view.look;
      desiredFov = view.fov;
    } else if (manual && effectiveMode === 'wide') {
      desiredPosition = new THREE.Vector3(20, 96, 80);
      desiredLook = new THREE.Vector3(14, 0, -8);
      desiredFov = 48;
    } else if (manual && effectiveMode === 'chase') {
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
        1.15,
        s.z + forward.z * 15 + side.z * 0.6,
      );
      desiredFov = 55;
    } else if (state.phase === 'racing') {
      const finishApproach = state.raceDistance - leaderProgress < 62;
      if (finishApproach) {
        const view = this.startView();
        desiredPosition = view.position;
        desiredLook = new THREE.Vector3(view.look.x, view.look.y, view.look.z);
        desiredFov = 40;
      } else {
        // The launch stays on the grid camera until the pack has cleared the
        // start banner; after that the director starts cutting between shots.
        const launch = state.raceStartedAt !== null && leaderProgress < 28;
        const gameTime = elapsed;
        if (launch) {
          const view = this.startView();
          desiredPosition = view.position;
          desiredLook = view.look;
          desiredFov = 42;
        } else {
          if (!this.autoShot || gameTime >= this.autoCutAt) {
            this.chooseAutoShot(gameTime, leaderProgress);
            cut = true;
          }
          const shot = this.autoShot as AutoShot;
          if (shot.type === 'chase') {
            const s = sampleAtDistance(Math.max(0, leaderProgress));
            const forward = new THREE.Vector3(s.tx, 0, s.tz);
            const side = new THREE.Vector3(s.nx, 0, s.nz);
            desiredPosition = new THREE.Vector3(
              s.x - forward.x * 15 + side.x * 2,
              8.4,
              s.z - forward.z * 15 + side.z * 2,
            );
            desiredLook = new THREE.Vector3(
              s.x + forward.x * 13,
              1.3,
              s.z + forward.z * 13,
            );
          } else {
            // Trackside/ahead/high cameras track the pack instead of being
            // planted at a stale point on the circuit. This guarantees the
            // cars are in frame while still giving distinct broadcast angles.
            const ahead = shot.type === 'trackside' ? 6 : shot.type === 'ahead' ? 24 : 4;
            const offset = shot.type === 'trackside' ? 18 : shot.type === 'ahead' ? 11 : 28;
            const height = shot.type === 'trackside' ? 10.8 : shot.type === 'ahead' ? 8 : 24;
            desiredPosition = this.trackPosition(leaderProgress + ahead, shot.side, offset, height);
            desiredLook = packLook.clone();
          }
          desiredFov = shot.fov;
        }
      }
    } else {
      const view = this.startView();
      desiredPosition = view.position;
      desiredLook = view.look;
      desiredFov = view.fov;
    }

    if (cut) {
      this.position.copy(desiredPosition);
      this.look.copy(desiredLook);
      this.fov = desiredFov;
      this.initialised = true;
    } else {
      const smoothing = this.initialised ? 1 - Math.exp(-dt * 3.4) : 1;
      this.position.lerp(desiredPosition, smoothing);
      this.look.lerp(desiredLook, smoothing);
      this.fov += (desiredFov - this.fov) * (this.initialised ? 1 - Math.exp(-dt * 4) : 1);
      this.initialised = true;
    }

    this.camera.position.copy(this.position);
    this.camera.lookAt(this.look);
    if (Math.abs(this.camera.fov - this.fov) > 0.01) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
  }

  reset(): void {
    this.initialised = false;
    this.autoShot = null;
    this.autoCutAt = 0;
    this.autoShotIndex = 0;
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
  private readonly snapshotBuffer = new SnapshotBuffer(120);
  private readonly frameCars = new Map<CarId, InterpolatedCar>();
  private lastInterpolation: InterpolationSample | null = null;
  private wheelMesh!: THREE.InstancedMesh;
  private readonly wheelMatrix = new THREE.Matrix4();
  private readonly wheelPosition = new THREE.Vector3();
  private readonly wheelScale = new THREE.Vector3(1, 1, 1);
  private readonly wheelQuaternion = new THREE.Quaternion();
  private readonly yawQuaternion = new THREE.Quaternion();
  private readonly steerQuaternion = new THREE.Quaternion();
  private readonly spinQuaternion = new THREE.Quaternion();
  private readonly axisX = new THREE.Vector3(1, 0, 0);
  private readonly axisY = new THREE.Vector3(0, 1, 0);
  private readonly clock = new THREE.Clock();
  private smoke!: ParticleField;
  private sparks!: ParticleField;
  private smokeTimer = 0;
  private sparkTimer = 0;
  private state: RoomState = placeholderState();
  private serverOffset = 0;
  private running = false;
  private visibilityPaused = false;

  private qualityMode: QualityMode = readStoredQuality();
  private maxPixels = QUALITY_PROFILES.auto.maxPixels;
  private renderScale = 1;
  private fpsEma = 60;
  private frameMsEma = 16.7;
  private lastRenderAt = 0;
  private lastAdaptAt = 0;
  private lastFrameMeasuredAt = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.38;
    this.renderer.shadowMap.enabled = false;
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
    this.syncFrameFromState(this.state);

    this.wheelMesh = new THREE.InstancedMesh(
      createWheelGeometry(),
      createWheelMaterial(),
      CARS.length * 4,
    );
    this.wheelMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.wheelMesh.frustumCulled = false;
    this.wheelMesh.castShadow = false;
    this.wheelMesh.receiveShadow = false;
    this.scene.add(this.wheelMesh);

    this.smoke = new ParticleField(this.scene, {
      count: 180,
      texture: createSmokeTexture(anisotropy),
      color: 0xd9dee8,
      size: 1.1,
      opacity: 0.16,
    });
    this.sparks = new ParticleField(this.scene, {
      count: 120,
      texture: createGlowTexture('#ffb15a', anisotropy),
      color: 0xffb15a,
      size: 0.45,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
    });

    window.addEventListener('resize', this.resize);
    document.addEventListener('visibilitychange', this.handleVisibility);
    this.resize();
    this.setQuality(this.qualityMode, true);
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
        this.syncFrameFromState(this.state);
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
        this.snapshotBuffer.clear();
        this.syncFrameFromState(this.state);
        this.director.reset();
        this.clock.start();
        this.renderer.setAnimationLoop(this.animate);
      };
      (window as unknown as { __miniRaceSnap?: () => void }).__miniRaceSnap = () => {
        this.running = false;
        this.renderer.setAnimationLoop(null);
        this.syncFrameFromState(this.state);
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
      (window as unknown as { __miniRaceShot?: (elapsed: number) => void }).__miniRaceShot = (elapsed: number) => {
        this.running = false;
        this.renderer.setAnimationLoop(null);
        this.syncFrameFromState(this.state);
        this.updateCars(0.1, elapsed);
        const leader = [...this.state.cars].sort((a, b) => a.rank - b.rank)[0];
        const leaderProgress = leader ? this.displayProgress.get(leader.id) ?? 0 : 0;
        const countdownMs = this.state.countdownEndsAt
          ? Math.max(0, this.state.countdownEndsAt - (Date.now() + this.serverOffset))
          : 0;
        this.director.update(this.state, leaderProgress, this.displayProgress, 0.016, elapsed);
        this.environment.update(this.state, countdownMs, performance.now());
        this.renderer.render(this.scene, this.camera);
      };
      (window as unknown as { __miniRaceDirectorSim?: (end: number) => void }).__miniRaceDirectorSim = (end: number) => {
        this.running = false;
        this.renderer.setAnimationLoop(null);
        this.syncFrameFromState(this.state);
        this.updateCars(0.1, end);
        const leader = [...this.state.cars].sort((a, b) => a.rank - b.rank)[0];
        const leaderProgress = leader ? this.displayProgress.get(leader.id) ?? 0 : 0;
        this.director.reset();
        for (let t = 1 / 30; t <= end; t += 1 / 30) {
          this.director.update(this.state, leaderProgress, this.displayProgress, 1 / 30, t);
        }
        const countdownMs = this.state.countdownEndsAt
          ? Math.max(0, this.state.countdownEndsAt - (Date.now() + this.serverOffset))
          : 0;
        this.environment.update(this.state, countdownMs, performance.now());
        this.renderer.render(this.scene, this.camera);
      };
    }
  }

  setState(state: RoomState): void {
    const previous = this.state;
    this.state = state;
    this.serverOffset = state.serverTime - Date.now();
    if (previous.phase === 'countdown' && state.phase === 'racing') {
      this.fpsEma = 60;
      this.frameMsEma = 16.7;
      this.lastAdaptAt = performance.now();
      this.smoke.clear();
      this.sparks.clear();
      this.smokeTimer = 0;
      this.sparkTimer = 0;
    }

    const newRace =
      state.phase === 'lobby'
      || (state.phase === 'countdown' && previous.phase !== 'countdown');
    const backwards = state.cars.some(
      (car) => car.progress + 2 < (this.frameCars.get(car.id)?.progress ?? 0),
    );
    if (newRace || backwards) {
      this.snapshotBuffer.clear();
      this.syncFrameFromState(state);
    } else if (!this.snapshotBuffer.hasData && state.phase !== 'lobby') {
      this.syncFrameFromState(state);
    }

    if (state.phase === 'lobby') {
      this.smoke.clear();
      this.sparks.clear();
    } else {
      this.snapshotBuffer.push(state);
    }

    if (previous.phase !== 'lobby' && state.phase === 'lobby') {
      this.director.reset();
    }
  }

  private syncFrameFromState(state: RoomState): void {
    for (const car of state.cars) {
      this.frameCars.set(car.id, {
        id: car.id,
        progress: car.progress,
        speed: car.speed,
        energy: car.energy,
        turboRemaining: car.turboRemaining,
        finished: car.finished,
      });
      this.displayProgress.set(car.id, car.progress);
    }
  }

  setCameraMode(mode: CameraMode): void {
    this.director.setMode(mode);
  }

  getCameraMode(): CameraMode {
    return this.director.mode;
  }

  setQuality(mode: QualityMode, initial = false): void {
    this.qualityMode = mode;
    const profile = QUALITY_PROFILES[mode];
    this.maxPixels = profile.maxPixels;
    this.renderer.shadowMap.enabled = profile.shadows;
    this.environment.setShadows(profile.shadows, profile.shadowMapSize);
    this.applyRenderSize();
    this.fpsEma = 60;
    this.frameMsEma = 16.7;
    this.lastAdaptAt = performance.now();
    if (!initial) {
      // Keep the current camera but let the new scale take effect immediately.
      this.renderer.render(this.scene, this.camera);
    }
  }

  getQuality(): QualityMode {
    return this.qualityMode;
  }

  getPerfStats(): PerfStats {
    const size = new THREE.Vector2();
    this.renderer.getDrawingBufferSize(size);
    return {
      fps: this.fpsEma,
      frameMs: this.frameMsEma,
      calls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      width: size.x,
      height: size.y,
      scale: this.renderScale,
      quality: this.qualityMode,
      shadows: this.renderer.shadowMap.enabled,
      bufferDepthMs: this.lastInterpolation?.bufferDepthMs ?? 0,
      snapshotGapMs: this.lastInterpolation?.snapshotGapMs ?? 0,
      extrapolated: this.lastInterpolation?.extrapolated ?? false,
    };
  }

  private applyRenderSize(): void {
    const width = Math.max(1, window.innerWidth);
    const height = Math.max(1, window.innerHeight);
    const byBudget = Math.sqrt(this.maxPixels / (width * height));
    this.renderScale = Math.max(0.55, Math.min(1, byBudget));
    this.renderer.setPixelRatio(this.renderScale);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private handleVisibility = (): void => {
    if (document.hidden) {
      if (this.running) {
        this.visibilityPaused = true;
        this.renderer.setAnimationLoop(null);
      }
    } else if (this.visibilityPaused && this.running) {
      this.visibilityPaused = false;
      this.snapshotBuffer.clear();
      this.syncFrameFromState(this.state);
      this.lastFrameMeasuredAt = 0;
      this.clock.start();
      this.renderer.setAnimationLoop(this.animate);
    }
  };

  private resize = (): void => {
    this.applyRenderSize();
  };

  private adaptQuality(now: number, phase: RoomState['phase']): void {
    if (this.qualityMode !== 'auto' || phase !== 'racing') return;
    if (now - this.lastAdaptAt < 2500) return;
    if (this.frameMsEma > 21.5 && this.maxPixels > 700_000) {
      this.lastAdaptAt = now;
      this.maxPixels = Math.max(700_000, Math.round(this.maxPixels * 0.82));
      this.applyRenderSize();
      this.frameMsEma = 16.7;
    }
  }

  private updateCars(dt: number, elapsed: number): void {
    void elapsed;
    const wheelOffsets: Array<[number, number, boolean]> = [
      [0.74, 0.84, true],
      [-0.74, 0.84, true],
      [0.74, -0.84, false],
      [-0.74, -0.84, false],
    ];

    for (const carState of this.state.cars) {
      const visual = this.cars.get(carState.id);
      if (!visual) continue;
      const frame = this.frameCars.get(carState.id) ?? {
        id: carState.id,
        progress: carState.progress,
        speed: carState.speed,
        energy: carState.energy,
        turboRemaining: carState.turboRemaining,
        finished: carState.finished,
      };
      const index = CARS.findIndex((car) => car.id === carState.id);
      const lane = LANE_OFFSETS[index] ?? 0;
      const display = frame.progress;
      this.displayProgress.set(carState.id, display);

      const sample = positionFor(display, lane);
      const ahead = sampleAtDistance(display + 3.1);
      const turn = normalizeAngle(ahead.heading - sample.heading);
      visual.update(dt, {
        x: sample.x,
        z: sample.z,
        heading: sample.heading,
        turn,
        speed: frame.speed,
        turbo: frame.turboRemaining,
        energy: frame.energy,
        finished: frame.finished,
      });

      // All four wheels of all six cars live in a single InstancedMesh.
      this.yawQuaternion.setFromAxisAngle(this.axisY, sample.heading);
      const steer = THREE.MathUtils.clamp(-turn * 2.2, -0.3, 0.3);
      // Distance-derived spin that stays readable at broadcast speeds instead
      // of aliasing/strobing when the wheel would turn >1 revolution per frame.
      const spin = display * 0.55;
      const cos = Math.cos(sample.heading);
      const sin = Math.sin(sample.heading);
      for (let wheel = 0; wheel < wheelOffsets.length; wheel += 1) {
        const [localX, localZ, front] = wheelOffsets[wheel];
        this.wheelPosition.set(
          sample.x + localX * cos + localZ * sin,
          0.055 + 0.34,
          sample.z - localX * sin + localZ * cos,
        );
        this.steerQuaternion.setFromAxisAngle(this.axisY, front ? steer : 0);
        this.spinQuaternion.setFromAxisAngle(this.axisX, spin);
        this.wheelQuaternion
          .copy(this.yawQuaternion)
          .multiply(this.steerQuaternion)
          .multiply(this.spinQuaternion);
        this.wheelMatrix.compose(
          this.wheelPosition,
          this.wheelQuaternion,
          this.wheelScale,
        );
        this.wheelMesh.setMatrixAt(index * 4 + wheel, this.wheelMatrix);
      }
    }
    this.wheelMesh.instanceMatrix.needsUpdate = true;
  }

  private updateParticles(dt: number, now: number): void {
    if (this.state.phase !== 'racing') {
      this.smoke.update(dt);
      this.sparks.update(dt);
      return;
    }
    const raceElapsed = this.state.raceStartedAt
      ? now + this.serverOffset - this.state.raceStartedAt
      : 99999;

    this.smokeTimer += dt;
    this.sparkTimer += dt;

    if (raceElapsed < 2200 && this.smokeTimer > 0.045) {
      this.smokeTimer = 0;
      for (const car of this.state.cars) {
        const frame = this.frameCars.get(car.id);
        if (!frame || frame.finished) continue;
        const index = CARS.findIndex((item) => item.id === car.id);
        const lane = LANE_OFFSETS[index] ?? 0;
        const display = frame.progress;
        const sample = positionFor(display, lane);
        const side = (Math.random() - 0.5) * 0.9;
        this.smoke.spawn(
          sample.x - sample.tx * 1.1 + sample.nx * side,
          0.23,
          sample.z - sample.tz * 1.1 + sample.nz * side,
          -sample.tx * 0.5 + sample.nx * (Math.random() - 0.5) * 0.8,
          0.6 + Math.random() * 0.5,
          -sample.tz * 0.5 + sample.nz * (Math.random() - 0.5) * 0.8,
          0.8 + Math.random() * 0.9,
        );
      }
    }

    if (this.sparkTimer > 0.055) {
      this.sparkTimer = 0;
      for (const car of this.state.cars) {
        const frame = this.frameCars.get(car.id);
        if (!frame || frame.turboRemaining <= 0 || frame.finished) continue;
        const index = CARS.findIndex((item) => item.id === car.id);
        const lane = LANE_OFFSETS[index] ?? 0;
        const display = frame.progress;
        const sample = positionFor(display, lane);
        this.sparks.spawn(
          sample.x - sample.tx * 1.25 + sample.nx * (Math.random() - 0.5) * 0.5,
          0.4 + Math.random() * 0.2,
          sample.z - sample.tz * 1.25 + sample.nz * (Math.random() - 0.5) * 0.5,
          -sample.tx * 2.6 + sample.nx * (Math.random() - 0.5) * 1.6,
          0.3 + Math.random() * 0.8,
          -sample.tz * 2.6 + sample.nz * (Math.random() - 0.5) * 1.6,
          0.25 + Math.random() * 0.25,
        );
      }
    }

    this.smoke.update(dt);
    this.sparks.update(dt);
  }

  private animate = (): void => {
    if (!this.running) return;
    const now = performance.now();
    const profile = QUALITY_PROFILES[this.qualityMode];
    if (this.state.phase === 'lobby' && now - this.lastRenderAt < 1000 / profile.lobbyFps) {
      return;
    }

    const epochNow = Date.now();
    const sample = this.snapshotBuffer.sample(epochNow);
    if (sample) {
      this.lastInterpolation = sample;
      for (const car of sample.cars) {
        this.frameCars.set(car.id, {
          ...car,
          progress: Math.max(0, Math.min(this.state.raceDistance, car.progress)),
        });
      }
    }

    const dt = Math.min(0.06, this.clock.getDelta());
    const elapsed = this.clock.elapsedTime;
    this.updateCars(dt, elapsed);
    this.updateParticles(dt, epochNow);

    let leaderProgress = 0;
    for (const car of this.frameCars.values()) {
      if (car.progress > leaderProgress) leaderProgress = car.progress;
    }

    const countdownMs = this.state.countdownEndsAt
      ? Math.max(0, this.state.countdownEndsAt - (Date.now() + this.serverOffset))
      : 0;

    this.environment.update(this.state, countdownMs, now);
    this.director.update(this.state, leaderProgress, this.displayProgress, dt, elapsed);
    this.renderer.render(this.scene, this.camera);

    this.lastRenderAt = now;
    if (this.lastFrameMeasuredAt > 0) {
      const frameMs = now - this.lastFrameMeasuredAt;
      if (frameMs > 0 && frameMs < 250) {
        this.frameMsEma = this.frameMsEma * 0.9 + frameMs * 0.1;
        this.fpsEma = 1000 / this.frameMsEma;
      }
    }
    this.lastFrameMeasuredAt = now;
    this.adaptQuality(now, this.state.phase);
  };

  dispose(): void {
    this.running = false;
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.resize);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.renderer.dispose();
  }
}

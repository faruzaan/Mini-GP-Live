import * as THREE from 'three';
import type { CarConfig } from '../../shared/cars';
import {
  createGlowTexture,
  createNumberTexture,
  createUnderglowTexture,
  makeSoftShadowTexture,
} from './textures';

export interface CarFrame {
  x: number;
  z: number;
  heading: number;
  turn: number;
  speed: number;
  turbo: number;
  energy: number;
  finished: boolean;
}

function makeWheel(tireMaterial: THREE.Material, rimMaterial: THREE.Material): THREE.Group {
  const group = new THREE.Group();
  const tireGeometry = new THREE.CylinderGeometry(0.33, 0.33, 0.28, 18);
  tireGeometry.rotateZ(Math.PI / 2);
  const tire = new THREE.Mesh(tireGeometry, tireMaterial);
  tire.castShadow = true;
  group.add(tire);

  const hubGeometry = new THREE.CylinderGeometry(0.17, 0.17, 0.3, 14);
  hubGeometry.rotateZ(Math.PI / 2);
  const hub = new THREE.Mesh(hubGeometry, rimMaterial);
  group.add(hub);

  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.29, 0.045), rimMaterial);
  spoke.position.x = 0.15;
  group.add(spoke);
  const spoke2 = spoke.clone();
  spoke2.rotation.x = Math.PI / 2;
  spoke2.position.x = 0.15;
  group.add(spoke2);

  return group;
}

export class CarVisual {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly wheels: THREE.Group[] = [];
  private readonly flames: THREE.Mesh[] = [];
  private readonly flameGlow: THREE.Sprite;
  private readonly underglow: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly bodyMaterial: THREE.MeshStandardMaterial;
  private readonly flameMaterials: THREE.MeshBasicMaterial[] = [];
  private roll = 0;
  private bob = 0;
  private time = 0;

  constructor(readonly car: CarConfig, anisotropy = 1) {
    this.root.name = `car-${car.id}`;
    this.root.add(this.body);

    const color = new THREE.Color(car.color);
    this.bodyMaterial = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.3,
      metalness: 0.48,
      emissive: color,
      emissiveIntensity: 0.06,
    });
    const darkMaterial = new THREE.MeshStandardMaterial({
      color: 0x0c1017,
      roughness: 0.42,
      metalness: 0.55,
    });
    const accentMaterial = new THREE.MeshStandardMaterial({
      color: car.color,
      roughness: 0.35,
      metalness: 0.4,
    });
    const glassMaterial = new THREE.MeshStandardMaterial({
      color: 0x09111f,
      roughness: 0.16,
      metalness: 0.8,
      transparent: true,
      opacity: 0.92,
    });
    const tireMaterial = new THREE.MeshStandardMaterial({ color: 0x07080a, roughness: 0.93 });
    const rimMaterial = new THREE.MeshStandardMaterial({ color: 0xdce6f2, roughness: 0.24, metalness: 0.9 });
    const headlightMaterial = new THREE.MeshStandardMaterial({
      color: 0xfff7dc,
      emissive: 0xffeec2,
      emissiveIntensity: 3,
    });
    const tailMaterial = new THREE.MeshStandardMaterial({
      color: 0xff1b1b,
      emissive: 0xff1b1b,
      emissiveIntensity: 2.2,
    });

    const addMesh = (
      geometry: THREE.BufferGeometry,
      material: THREE.Material,
      x = 0,
      y = 0,
      z = 0,
    ): THREE.Mesh => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.body.add(mesh);
      return mesh;
    };

    // Chassis and aero floor
    addMesh(new THREE.BoxGeometry(1.44, 0.2, 2.5), darkMaterial, 0, 0.27, 0);
    addMesh(new THREE.BoxGeometry(1.3, 0.38, 1.72), this.bodyMaterial, 0, 0.53, -0.08);
    addMesh(new THREE.BoxGeometry(1.12, 0.25, 0.82), this.bodyMaterial, 0, 0.47, 1.04).rotation.x = 0.04;
    addMesh(new THREE.BoxGeometry(1.16, 0.14, 0.42), accentMaterial, 0, 0.44, 1.41);
    addMesh(new THREE.BoxGeometry(0.2, 0.26, 1.36), accentMaterial, 0.73, 0.48, 0.08);
    addMesh(new THREE.BoxGeometry(0.2, 0.26, 1.36), accentMaterial, -0.73, 0.48, 0.08);

    // Cabin and helmet
    addMesh(new THREE.BoxGeometry(0.84, 0.35, 0.78), glassMaterial, 0, 0.8, -0.25);
    addMesh(new THREE.BoxGeometry(0.62, 0.07, 0.58), this.bodyMaterial, 0, 0.99, -0.22);
    const helmet = addMesh(
      new THREE.SphereGeometry(0.19, 12, 8),
      new THREE.MeshStandardMaterial({ color: car.colorSoft, roughness: 0.5 }),
      0,
      0.89,
      -0.16,
    );
    helmet.scale.set(1, 0.9, 1);
    const visor = addMesh(new THREE.BoxGeometry(0.28, 0.08, 0.08), darkMaterial, 0, 0.92, -0.02);
    visor.rotation.x = 0.1;

    // Front splitter and wing
    addMesh(new THREE.BoxGeometry(1.72, 0.055, 0.4), darkMaterial, 0, 0.22, 1.5);
    addMesh(new THREE.BoxGeometry(0.06, 0.2, 0.4), accentMaterial, 0.85, 0.3, 1.5);
    addMesh(new THREE.BoxGeometry(0.06, 0.2, 0.4), accentMaterial, -0.85, 0.3, 1.5);

    // Rear wing
    addMesh(new THREE.BoxGeometry(1.6, 0.065, 0.42), accentMaterial, 0, 1.04, -1.19);
    addMesh(new THREE.BoxGeometry(0.07, 0.32, 0.28), darkMaterial, 0.58, 0.88, -1.15);
    addMesh(new THREE.BoxGeometry(0.07, 0.32, 0.28), darkMaterial, -0.58, 0.88, -1.15);
    addMesh(new THREE.BoxGeometry(0.07, 0.2, 0.46), accentMaterial, 0.82, 1.0, -1.19);
    addMesh(new THREE.BoxGeometry(0.07, 0.2, 0.46), accentMaterial, -0.82, 1.0, -1.19);

    // Lights
    addMesh(new THREE.BoxGeometry(0.22, 0.08, 0.09), headlightMaterial, 0.38, 0.5, 1.45);
    addMesh(new THREE.BoxGeometry(0.22, 0.08, 0.09), headlightMaterial, -0.38, 0.5, 1.45);
    addMesh(new THREE.BoxGeometry(0.36, 0.07, 0.05), tailMaterial, 0, 0.62, -1.31);

    // Number decals on both doors
    const numberTexture = createNumberTexture(car, anisotropy);
    const numberMaterial = new THREE.MeshBasicMaterial({
      map: numberTexture,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const decalGeometry = new THREE.PlaneGeometry(0.56, 0.56);
    const decalRight = new THREE.Mesh(decalGeometry, numberMaterial);
    decalRight.position.set(0.745, 0.53, -0.08);
    decalRight.rotation.y = Math.PI / 2;
    this.body.add(decalRight);
    const decalLeft = new THREE.Mesh(decalGeometry, numberMaterial);
    decalLeft.position.set(-0.745, 0.53, -0.08);
    decalLeft.rotation.y = -Math.PI / 2;
    this.body.add(decalLeft);

    // Wheels
    const wheelPositions: Array<[number, number]> = [
      [0.8, 0.84],
      [-0.8, 0.84],
      [0.8, -0.84],
      [-0.8, -0.84],
    ];
    for (const [x, z] of wheelPositions) {
      const wheel = makeWheel(tireMaterial, rimMaterial);
      wheel.position.set(x, 0.34, z);
      this.body.add(wheel);
      this.wheels.push(wheel);
    }

    // Boost flames and glow
    const glowTexture = createGlowTexture(car.colorHex, anisotropy);
    for (const x of [-0.3, 0.3]) {
      const material = new THREE.MeshBasicMaterial({
        color: x < 0 ? 0xffbf5a : 0x6ec7ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.62, 8), material);
      flame.rotation.x = -Math.PI / 2;
      flame.position.set(x, 0.43, -1.62);
      flame.visible = false;
      this.body.add(flame);
      this.flames.push(flame);
      this.flameMaterials.push(material);
    }
    this.flameGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glowTexture,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.flameGlow.scale.set(1.7, 1.7, 1);
    this.flameGlow.position.set(0, 0.55, -1.55);
    this.body.add(this.flameGlow);

    const underglowMaterial = new THREE.MeshBasicMaterial({
      map: createUnderglowTexture(car.colorHex, anisotropy),
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.underglow = new THREE.Mesh(new THREE.PlaneGeometry(2.9, 3.6), underglowMaterial);
    this.underglow.rotation.x = -Math.PI / 2;
    this.underglow.position.y = 0.045;
    this.root.add(this.underglow);

    const shadowMaterial = new THREE.MeshBasicMaterial({
      map: makeSoftShadowTexture(anisotropy),
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 3.0), shadowMaterial);
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.035;
    this.root.add(this.shadow);
  }

  update(dt: number, frame: CarFrame): void {
    this.time += dt;
    this.root.position.set(frame.x, 0.055, frame.z);
    this.root.rotation.y = frame.heading;

    const targetRoll = THREE.MathUtils.clamp(-frame.turn * 2.4, -0.13, 0.13);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 5.5);
    const speedBob = Math.min(1, Math.abs(frame.speed) / 28);
    this.bob = Math.sin(this.time * 18 + this.car.number.charCodeAt(0)) * 0.008 * speedBob;
    this.body.rotation.z = this.roll;
    this.body.position.y = this.bob;

    this.wheels.forEach((wheel, index) => {
      wheel.rotation.x += (frame.speed * dt) / 0.33;
      if (index < 2) {
        wheel.rotation.y = this.roll * 0.8;
      }
    });

    const boosting = frame.turbo > 0;
    this.bodyMaterial.emissiveIntensity = 0.06 + (frame.energy / 100) * 0.12 + (boosting ? 0.32 : 0);

    this.flames.forEach((flame, index) => {
      flame.visible = boosting;
      if (!boosting) return;
      const flicker = 0.7 + Math.sin(this.time * 42 + index * 2.1) * 0.22 + Math.random() * 0.12;
      flame.scale.set(0.8 + flicker * 0.35, 1, 0.7 + flicker * 0.6);
      this.flameMaterials[index].opacity = 0.7 + flicker * 0.25;
    });

    const glowMaterial = this.flameGlow.material as THREE.SpriteMaterial;
    glowMaterial.opacity += ((boosting ? 0.8 : 0) - glowMaterial.opacity) * Math.min(1, dt * 10);
    this.flameGlow.scale.setScalar(boosting ? 1.8 + Math.sin(this.time * 30) * 0.25 : 1.2);

    const underglowMaterial = this.underglow.material as THREE.MeshBasicMaterial;
    underglowMaterial.opacity = 0.42 + (frame.energy / 100) * 0.26 + (boosting ? 0.25 : 0);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = frame.finished ? 0.3 : 0.48;
  }
}

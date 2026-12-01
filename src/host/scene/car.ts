import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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

type Transform = {
  x?: number;
  y?: number;
  z?: number;
  rx?: number;
  ry?: number;
  rz?: number;
};

function colored(
  geometry: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
  transform: Transform = {},
): THREE.BufferGeometry {
  const { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 } = transform;
  if (rx) geometry.rotateX(rx);
  if (ry) geometry.rotateY(ry);
  if (rz) geometry.rotateZ(rz);
  if (x || y || z) geometry.translate(x, y, z);
  const count = geometry.attributes.position.count;
  const colors = new Float32Array(count * 3);
  const c = new THREE.Color(color);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function merge(geometries: THREE.BufferGeometry[]): THREE.BufferGeometry {
  // ExtrudeGeometry is non-indexed while primitives are indexed. Normalise
  // before merging so one draw call can contain both.
  const normalized = geometries.map((geometry) => {
    if (!geometry.index) return geometry;
    const expanded = geometry.toNonIndexed();
    geometry.dispose();
    return expanded;
  });
  const result = mergeGeometries(normalized, false);
  if (!result) throw new Error('Failed to merge car geometry');
  normalized.forEach((geometry) => geometry.dispose());
  result.computeBoundingSphere();
  return result;
}

function extrudeProfile(
  points: Array<[number, number]>,
  depth: number,
  bevel: number,
): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  points.forEach(([x, y], index) => {
    if (index === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  });
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    steps: 1,
    curveSegments: 2,
  });
  geometry.translate(0, 0, -depth / 2);
  geometry.rotateY(-Math.PI / 2);
  return geometry;
}

/**
 * One geometry for all 24 wheels. Each wheel is an instance; the scene updates
 * instance matrices for spin/steer, so all wheels cost a single draw call.
 */
export function createWheelGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tire = new THREE.CylinderGeometry(0.33, 0.33, 0.28, 14);
  tire.rotateZ(Math.PI / 2);
  parts.push(colored(tire, 0x07080a));
  const hub = new THREE.CylinderGeometry(0.17, 0.17, 0.3, 12);
  hub.rotateZ(Math.PI / 2);
  parts.push(colored(hub, 0xdce6f2));
  const spokeA = new THREE.BoxGeometry(0.03, 0.29, 0.045);
  parts.push(colored(spokeA, 0xbfc8d5, { x: 0.15 }));
  const spokeB = new THREE.BoxGeometry(0.03, 0.045, 0.29);
  parts.push(colored(spokeB, 0xbfc8d5, { x: 0.15 }));
  return merge(parts);
}

export function createWheelMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.54,
    metalness: 0.42,
  });
}

export class CarVisual {
  readonly root = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly flames: THREE.Mesh;
  private readonly flameMaterial: THREE.MeshBasicMaterial;
  private readonly flameGlow: THREE.Sprite;
  private readonly underglow: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly bodyMaterial: THREE.MeshStandardMaterial;
  private roll = 0;
  private pitch = 0;
  private bob = 0;
  private time = 0;
  private lastSpeed = 0;

  constructor(readonly car: CarConfig, anisotropy = 1) {
    this.root.name = `car-${car.id}`;
    this.root.add(this.body);

    const dark = 0x0b0e14;
    const glass = 0x091321;
    const accent = car.colorSoft;
    const bodyParts: THREE.BufferGeometry[] = [];

    const part = (
      geometry: THREE.BufferGeometry,
      color: THREE.ColorRepresentation,
      transform: Transform = {},
    ): void => {
      bodyParts.push(colored(geometry, color, transform));
    };

    // A closed-wheel touring silhouette built from one extruded side profile.
    // This reads much more like a race car than stacked boxes while remaining
    // a single draw call.
    const lowerProfile: Array<[number, number]> = [
      [-1.24, 0.26],
      [1.24, 0.26],
      [1.33, 0.4],
      [1.24, 0.53],
      [0.78, 0.61],
      [0.42, 0.68],
      [0.02, 0.72],
      [-0.88, 0.72],
      [-1.2, 0.62],
      [-1.3, 0.44],
    ];
    part(extrudeProfile(lowerProfile, 1.56, 0.035), car.color, {});
    const cabinProfile: Array<[number, number]> = [
      [0.36, 0.72],
      [0.12, 1.04],
      [-0.5, 1.04],
      [-0.78, 0.72],
    ];
    part(extrudeProfile(cabinProfile, 1.18, 0.025), glass, {});
    part(new THREE.BoxGeometry(0.76, 0.05, 0.68), car.color, { y: 1.055, z: -0.2 });

    // Chassis edge, splitter and side skirts.
    part(new THREE.BoxGeometry(1.58, 0.1, 2.2), dark, { y: 0.205, z: -0.02 });
    part(new THREE.BoxGeometry(1.54, 0.05, 0.3), dark, { y: 0.225, z: 1.34 });
    part(new THREE.BoxGeometry(0.07, 0.1, 1.85), dark, { x: 0.77, y: 0.29, z: -0.03 });
    part(new THREE.BoxGeometry(0.07, 0.1, 1.85), dark, { x: -0.77, y: 0.29, z: -0.03 });

    // Fender flares tie the wheels into the body.
    for (const x of [0.76, -0.76]) {
      for (const z of [0.83, -0.83]) {
        part(new THREE.BoxGeometry(0.25, 0.16, 0.86), car.color, { x, y: 0.58, z });
      }
    }

    // Mirrors and a hood vent.
    part(new THREE.BoxGeometry(0.12, 0.06, 0.08), dark, { x: 0.67, y: 0.8, z: 0.58 });
    part(new THREE.BoxGeometry(0.12, 0.06, 0.08), dark, { x: -0.67, y: 0.8, z: 0.58 });
    part(new THREE.BoxGeometry(0.42, 0.025, 0.36), dark, { y: 0.735, z: 0.43 });

    // Livery stripe.
    part(new THREE.BoxGeometry(0.022, 0.078, 1.3), accent, { x: 0.79, y: 0.55, z: 0.05 });
    part(new THREE.BoxGeometry(0.022, 0.078, 1.3), accent, { x: -0.79, y: 0.55, z: 0.05 });

    // Modest rear lip and exhausts.
    part(new THREE.BoxGeometry(1.2, 0.045, 0.24), car.color, { y: 0.88, z: -1.2 });
    part(new THREE.BoxGeometry(0.07, 0.2, 0.18), dark, { x: 0.52, y: 0.76, z: -1.13 });
    part(new THREE.BoxGeometry(0.07, 0.2, 0.18), dark, { x: -0.52, y: 0.76, z: -1.13 });
    part(new THREE.BoxGeometry(1.16, 0.08, 0.2), dark, { y: 0.35, z: -1.3 });
    part(new THREE.BoxGeometry(0.16, 0.1, 0.16), dark, { x: 0.28, y: 0.36, z: -1.34 });
    part(new THREE.BoxGeometry(0.16, 0.1, 0.16), dark, { x: -0.28, y: 0.36, z: -1.34 });
    part(new THREE.BoxGeometry(0.55, 0.2, 0.06), dark, { y: 0.4, z: 1.3 });

    // Lamps are unlit so they read like real lights at night, but only cost one
    // extra draw call together with the tail lamp.
    const lightParts: THREE.BufferGeometry[] = [
      colored(new THREE.BoxGeometry(0.24, 0.08, 0.08), 0xfff2cf, { x: 0.39, y: 0.53, z: 1.3 }),
      colored(new THREE.BoxGeometry(0.24, 0.08, 0.08), 0xfff2cf, { x: -0.39, y: 0.53, z: 1.3 }),
      colored(new THREE.BoxGeometry(0.4, 0.07, 0.05), 0xff2735, { y: 0.56, z: -1.32 }),
    ];

    this.bodyMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: 0xffffff,
      roughness: 0.62,
      metalness: 0.16,
      emissive: new THREE.Color(car.color),
      emissiveIntensity: 0.04,
    });
    const bodyMesh = new THREE.Mesh(merge(bodyParts), this.bodyMaterial);
    bodyMesh.castShadow = true;
    this.body.add(bodyMesh);

    const lightsMesh = new THREE.Mesh(
      merge(lightParts),
      new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
    );
    this.body.add(lightsMesh);

    // Door and roof decals share one texture and one draw call. The roof number
    // helps top/side broadcast cameras identify each car.
    const numberTexture = createNumberTexture(car, anisotropy);
    const left = new THREE.PlaneGeometry(0.46, 0.46);
    left.rotateY(-Math.PI / 2);
    left.translate(-0.793, 0.58, -0.04);
    const right = new THREE.PlaneGeometry(0.46, 0.46);
    right.rotateY(Math.PI / 2);
    right.translate(0.793, 0.58, -0.04);
    const roof = new THREE.PlaneGeometry(0.42, 0.42);
    roof.rotateX(-Math.PI / 2);
    roof.translate(0, 1.083, -0.2);
    const decals = new THREE.Mesh(
      merge([left, right, roof]),
      new THREE.MeshBasicMaterial({
        map: numberTexture,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.body.add(decals);

    // Twin exhaust flame geometry is merged into one draw call.
    const flameParts: THREE.BufferGeometry[] = [];
    for (const x of [-0.3, 0.3]) {
      const cone = new THREE.ConeGeometry(0.14, 0.62, 8);
      cone.rotateX(-Math.PI / 2);
      cone.translate(x, 0.43, -1.62);
      flameParts.push(cone);
    }
    this.flameMaterial = new THREE.MeshBasicMaterial({
      color: 0xffa64d,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.flames = new THREE.Mesh(merge(flameParts), this.flameMaterial);
    this.flames.visible = false;
    this.body.add(this.flames);

    this.flameGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: createGlowTexture(car.colorHex, anisotropy),
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.flameGlow.scale.set(1.5, 1.5, 1);
    this.flameGlow.position.set(0, 0.55, -1.55);
    this.flameGlow.visible = false;
    this.body.add(this.flameGlow);

    this.underglow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.9, 3.6),
      new THREE.MeshBasicMaterial({
        map: createUnderglowTexture(car.colorHex, anisotropy),
        transparent: true,
        opacity: 0.35,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    this.underglow.rotation.x = -Math.PI / 2;
    this.underglow.position.y = 0.045;
    this.root.add(this.underglow);

    this.shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.3, 3.0),
      new THREE.MeshBasicMaterial({
        map: makeSoftShadowTexture(anisotropy),
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.position.y = 0.035;
    this.root.add(this.shadow);
  }

  update(dt: number, frame: CarFrame): void {
    this.time += dt;
    this.root.position.set(frame.x, 0.055, frame.z);
    this.root.rotation.y = frame.heading;

    const targetRoll = THREE.MathUtils.clamp(-frame.turn * 2.5, -0.14, 0.14);
    this.roll += (targetRoll - this.roll) * Math.min(1, dt * 5.5);
    const acceleration = (frame.speed - this.lastSpeed) / Math.max(0.016, dt);
    this.lastSpeed = frame.speed;
    const targetPitch = THREE.MathUtils.clamp(-acceleration * 0.003, -0.045, 0.045);
    this.pitch += (targetPitch - this.pitch) * Math.min(1, dt * 5);
    const speedBob = Math.min(1, Math.abs(frame.speed) / 28);
    this.bob = Math.sin(this.time * 18 + this.car.number.charCodeAt(0)) * 0.009 * speedBob;
    this.body.rotation.z = this.roll;
    this.body.rotation.x = this.pitch;
    this.body.position.y = this.bob;

    const boosting = frame.turbo > 0;
    this.bodyMaterial.emissiveIntensity = 0.05 + (frame.energy / 100) * 0.1 + (boosting ? 0.28 : 0);
    this.flames.visible = boosting;
    this.flameGlow.visible = boosting;
    if (boosting) {
      const flicker = 0.75 + Math.sin(this.time * 44) * 0.2 + Math.random() * 0.1;
      this.flames.scale.set(0.8 + flicker * 0.3, 1, 0.8 + flicker * 0.5);
      this.flameMaterial.opacity = 0.65 + flicker * 0.3;
      (this.flameGlow.material as THREE.SpriteMaterial).opacity = 0.62 + flicker * 0.18;
      this.flameGlow.scale.setScalar(1.55 + Math.sin(this.time * 30) * 0.2);
    }

    const underglowMaterial = this.underglow.material as THREE.MeshBasicMaterial;
    underglowMaterial.opacity = 0.26 + (frame.energy / 100) * 0.18 + (boosting ? 0.16 : 0);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = frame.finished ? 0.3 : 0.48;
  }
}

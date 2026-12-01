import * as THREE from 'three';

export interface ParticleOptions {
  count: number;
  texture: THREE.Texture;
  color: number;
  size: number;
  opacity: number;
  blending?: THREE.Blending;
}

/**
 * A small GPU-friendly particle pool. All particles share one Points draw call,
 * so tire smoke and turbo sparks stay cheap on integrated GPUs.
 */
export class ParticleField {
  readonly points: THREE.Points;
  private readonly positions: Float32Array;
  private readonly velocities: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly geometry: THREE.BufferGeometry;
  private cursor = 0;
  private alive = 0;

  constructor(
    scene: THREE.Scene,
    private readonly options: ParticleOptions,
  ) {
    this.positions = new Float32Array(options.count * 3);
    this.velocities = new Float32Array(options.count * 3);
    this.life = new Float32Array(options.count);
    this.maxLife = new Float32Array(options.count);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    for (let i = 0; i < options.count; i += 1) {
      this.positions[i * 3 + 1] = -1000;
    }
    this.geometry.attributes.position.needsUpdate = true;

    this.points = new THREE.Points(
      this.geometry,
      new THREE.PointsMaterial({
        map: options.texture,
        color: options.color,
        size: options.size,
        transparent: true,
        opacity: options.opacity,
        depthWrite: false,
        sizeAttenuation: true,
        blending: options.blending ?? THREE.NormalBlending,
        alphaTest: 0.01,
      }),
    );
    this.points.frustumCulled = false;
    this.points.visible = false;
    scene.add(this.points);
  }

  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number): void {
    const index = this.cursor;
    this.cursor = (this.cursor + 1) % this.options.count;
    this.positions[index * 3] = x;
    this.positions[index * 3 + 1] = y;
    this.positions[index * 3 + 2] = z;
    this.velocities[index * 3] = vx;
    this.velocities[index * 3 + 1] = vy;
    this.velocities[index * 3 + 2] = vz;
    this.life[index] = life;
    this.maxLife[index] = life;
    this.alive = Math.min(this.options.count, this.alive + 1);
    this.points.visible = true;
  }

  update(dt: number): void {
    if (!this.points.visible) return;
    let alive = 0;
    for (let i = 0; i < this.options.count; i += 1) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.positions[i * 3 + 1] = -1000;
        continue;
      }
      alive += 1;
      this.positions[i * 3] += this.velocities[i * 3] * dt;
      this.positions[i * 3 + 1] += this.velocities[i * 3 + 1] * dt;
      this.positions[i * 3 + 2] += this.velocities[i * 3 + 2] * dt;
      this.velocities[i * 3 + 1] += 0.5 * dt;
      this.velocities[i * 3] *= 0.985;
      this.velocities[i * 3 + 2] *= 0.985;
    }
    this.alive = alive;
    this.points.visible = alive > 0;
    this.geometry.attributes.position.needsUpdate = true;
  }

  clear(): void {
    for (let i = 0; i < this.options.count; i += 1) {
      this.life[i] = 0;
      this.positions[i * 3 + 1] = -1000;
    }
    this.alive = 0;
    this.points.visible = false;
    this.geometry.attributes.position.needsUpdate = true;
  }
}

import * as THREE from 'three';
import { CARS } from '../../shared/cars';
import type { CarId } from '../../shared/cars';
import type { RoomState } from '../../shared/protocol';
import {
  LANE_OFFSETS,
  TRACK_LENGTH,
  TRACK_WIDTH,
  centerlineSamples,
  sampleAtDistance,
  type TrackSample,
} from '../../shared/track';
import {
  createAdWallTexture,
  createAsphaltTexture,
  createBannerTexture,
  createCheckerTexture,
  createCurbTexture,
  createSignTexture,
  mulberry32,
} from './textures';

const HALF_WIDTH = TRACK_WIDTH / 2;
const CENTERLINE = centerlineSamples(1000);

interface RibbonOptions {
  innerOffset: number;
  outerOffset: number;
  y: number;
  uvRepeat: number;
}

function ribbonGeometry({ innerOffset, outerOffset, y, uvRepeat }: RibbonOptions): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const count = CENTERLINE.length;

  for (let i = 0; i <= count; i += 1) {
    const s = CENTERLINE[i % count];
    const v = (i / count) * uvRepeat;
    positions.push(s.x + s.nx * innerOffset, y, s.z + s.nz * innerOffset);
    positions.push(s.x + s.nx * outerOffset, y, s.z + s.nz * outerOffset);
    normals.push(0, 1, 0, 0, 1, 0);
    uvs.push(0, v, 1, v);
  }

  for (let i = 0; i < count; i += 1) {
    const a = i * 2;
    const b = a + 1;
    const c = (i + 1) * 2;
    const d = c + 1;
    indices.push(a, c, b, b, c, d);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

function dashedLineGeometry(offset: number, width: number, dash = 3.4, gap = 3.4): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let cursor = 0;
  let vertexIndex = 0;

  while (cursor < TRACK_LENGTH) {
    const start = sampleAtDistance(cursor);
    const end = sampleAtDistance(Math.min(cursor + dash, TRACK_LENGTH));
    positions.push(
      start.x + start.nx * (offset - width / 2), 0.072, start.z + start.nz * (offset - width / 2),
      start.x + start.nx * (offset + width / 2), 0.072, start.z + start.nz * (offset + width / 2),
      end.x + end.nx * (offset - width / 2), 0.072, end.z + end.nz * (offset - width / 2),
      end.x + end.nx * (offset + width / 2), 0.072, end.z + end.nz * (offset + width / 2),
    );
    for (let i = 0; i < 4; i += 1) {
      normals.push(0, 1, 0);
      uvs.push(0, 0);
    }
    indices.push(vertexIndex, vertexIndex + 2, vertexIndex + 1, vertexIndex + 1, vertexIndex + 2, vertexIndex + 3);
    vertexIndex += 4;
    cursor += dash + gap;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();
  return geometry;
}

function addSky(scene: THREE.Scene): void {
  const skyGeometry = new THREE.SphereGeometry(360, 32, 16);
  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x02040a) },
      horizonColor: { value: new THREE.Color(0x122039) },
      bottomColor: { value: new THREE.Color(0x04070d) },
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPosition.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition).y;
        vec3 col = mix(bottomColor, topColor, smoothstep(-0.18, 0.55, h));
        col = mix(col, horizonColor, pow(max(0.0, 1.0 - abs(h - 0.015) * 3.6), 4.0));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  scene.add(new THREE.Mesh(skyGeometry, skyMaterial));

  const rand = mulberry32(91);
  const starPositions: number[] = [];
  for (let i = 0; i < 1000; i += 1) {
    const radius = 190 + rand() * 140;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(0.45 + rand() * 0.55);
    const x = radius * Math.sin(phi) * Math.cos(theta);
    const y = radius * Math.cos(phi) + 20;
    const z = radius * Math.sin(phi) * Math.sin(theta);
    starPositions.push(x, y, z);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
  const stars = new THREE.Points(
    starGeometry,
    new THREE.PointsMaterial({
      color: 0xbfceff,
      size: 0.75,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.75,
      depthWrite: false,
    }),
  );
  scene.add(stars);
}

function addLights(scene: THREE.Scene): THREE.DirectionalLight {
  // Two light sources only: this keeps the physically based shader cheap on
  // integrated GPUs. Stadium character comes from emissive signs and fog.
  const hemisphere = new THREE.HemisphereLight(0xc6d5ff, 0x263322, 2.15);
  scene.add(hemisphere);

  const key = new THREE.DirectionalLight(0xfff4df, 3.25);
  key.position.set(58, 95, 42);
  key.castShadow = false;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.near = 10;
  key.shadow.camera.far = 240;
  key.shadow.camera.left = -110;
  key.shadow.camera.right = 110;
  key.shadow.camera.top = 110;
  key.shadow.camera.bottom = -110;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.03;
  key.target.position.set(8, 0, 12);
  scene.add(key);
  scene.add(key.target);
  return key;
}

function addGround(scene: THREE.Scene): void {
  const groundMaterial = new THREE.MeshStandardMaterial({
    color: 0x07110d,
    roughness: 1,
    metalness: 0,
  });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(500, 500), groundMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.04;
  ground.receiveShadow = true;
  scene.add(ground);

  const outerGround = new THREE.Mesh(
    new THREE.RingGeometry(90, 220, 64),
    new THREE.MeshStandardMaterial({ color: 0x050c09, roughness: 1 }),
  );
  outerGround.rotation.x = -Math.PI / 2;
  outerGround.position.set(10, -0.035, -8);
  scene.add(outerGround);
}

function addTrack(scene: THREE.Scene, anisotropy: number): void {
  const asphalt = createAsphaltTexture(anisotropy);
  const roadMaterial = new THREE.MeshStandardMaterial({
    map: asphalt,
    color: 0xffffff,
    roughness: 0.92,
    metalness: 0.03,
    emissive: new THREE.Color(0x252b33),
    emissiveMap: asphalt,
    emissiveIntensity: 0.26,
    side: THREE.DoubleSide,
  });
  const road = new THREE.Mesh(
    ribbonGeometry({
      innerOffset: -HALF_WIDTH,
      outerOffset: HALF_WIDTH,
      y: 0.035,
      uvRepeat: TRACK_LENGTH / 8,
    }),
    roadMaterial,
  );
  road.receiveShadow = true;
  scene.add(road);

  const lineMaterial = new THREE.MeshBasicMaterial({
    color: 0xdbe6ff,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  for (const separator of [-5.36, -2.68, 0, 2.68, 5.36]) {
    const line = new THREE.Mesh(dashedLineGeometry(separator, 0.08), lineMaterial);
    scene.add(line);
  }

  const edgeMaterial = new THREE.MeshBasicMaterial({
    color: 0xf6f7ff,
    transparent: true,
    opacity: 0.9,
    side: THREE.DoubleSide,
  });
  for (const edge of [HALF_WIDTH - 0.06, -HALF_WIDTH + 0.06]) {
    const line = new THREE.Mesh(
      ribbonGeometry({ innerOffset: edge - 0.075, outerOffset: edge + 0.075, y: 0.075, uvRepeat: 1 }),
      edgeMaterial,
    );
    scene.add(line);
  }

  const curbTexture = createCurbTexture(anisotropy);
  const curbMaterial = new THREE.MeshStandardMaterial({
    map: curbTexture,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
  for (const [a, b] of [
    [HALF_WIDTH, HALF_WIDTH + 0.92],
    [-HALF_WIDTH - 0.92, -HALF_WIDTH],
  ]) {
    const curb = new THREE.Mesh(
      ribbonGeometry({ innerOffset: a, outerOffset: b, y: 0.06, uvRepeat: TRACK_LENGTH / 2.6 }),
      curbMaterial,
    );
    curb.receiveShadow = true;
    scene.add(curb);
  }

  // Low advertising wall around the circuit. One repeated texture and one draw
  // call make the venue read as a floodlit stadium instead of an empty void.
  const adTexture = createAdWallTexture(anisotropy);
  const wallMaterial = new THREE.MeshBasicMaterial({
    map: adTexture,
    color: 0xc3c9d2,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  const wallCount = CENTERLINE.length;
  for (const side of [-1, 1] as const) {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= wallCount; i += 1) {
      const s = CENTERLINE[i % wallCount];
      const offset = side * (HALF_WIDTH + 2.95);
      const u = (i / wallCount) * 26;
      positions.push(s.x + s.nx * offset, 0.05, s.z + s.nz * offset);
      positions.push(s.x + s.nx * offset, 1.18, s.z + s.nz * offset);
      uvs.push(u, 1, u, 0);
    }
    for (let i = 0; i < wallCount; i += 1) {
      const a = i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const wall = new THREE.Mesh(geometry, wallMaterial);
    scene.add(wall);
  }

  const start = sampleAtDistance(0);
  const checkerTexture = createCheckerTexture(anisotropy);
  const checkerMaterial = new THREE.MeshBasicMaterial({ map: checkerTexture, side: THREE.DoubleSide });
  const startLine = new THREE.Mesh(new THREE.PlaneGeometry(2.4, TRACK_WIDTH - 1.2), checkerMaterial);
  startLine.rotation.x = -Math.PI / 2;
  startLine.position.set(start.x, 0.081, start.z);
  scene.add(startLine);

  // Start gantry.
  const gantry = new THREE.Group();
  const postMaterial = new THREE.MeshStandardMaterial({ color: 0x161c28, metalness: 0.55, roughness: 0.42 });
  const beamGeometry = new THREE.BoxGeometry(0.85, 0.85, 24);
  const beam = new THREE.Mesh(beamGeometry, postMaterial);
  beam.position.set(start.x, 6.7, start.z);
  beam.castShadow = true;
  gantry.add(beam);
  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.85, 7.1, 0.85), postMaterial);
    post.position.set(start.x, 3.55, start.z + side * 11.5);
    post.castShadow = true;
    gantry.add(post);
  }

  const bannerTexture = createBannerTexture(anisotropy);
  const bannerMaterial = new THREE.MeshBasicMaterial({ map: bannerTexture });
  for (const [x, rotation] of [
    [-0.53, -Math.PI / 2],
    [0.53, Math.PI / 2],
  ] as Array<[number, number]>) {
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(22, 3.1), bannerMaterial);
    banner.position.set(start.x + x, 6.15, start.z);
    banner.rotation.y = rotation;
    gantry.add(banner);
  }

  scene.add(gantry);
}

function addBarriers(scene: THREE.Scene): void {
  const spacing = 3.3;
  const count = Math.ceil(TRACK_LENGTH / spacing) * 2;
  const geometry = new THREE.BoxGeometry(0.3, 0.62, 2.55);
  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    metalness: 0.15,
    roughness: 0.7,
  });
  const barriers = new THREE.InstancedMesh(geometry, material, count);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3(1, 1, 1);
  const color = new THREE.Color();
  const rand = mulberry32(17);
  let index = 0;

  for (const side of [-1, 1]) {
    for (let d = 0; d < TRACK_LENGTH; d += spacing) {
      if (index >= count) break;
      const s = sampleAtDistance(d);
      const offset = side * (HALF_WIDTH + 2.25);
      matrix.compose(
        new THREE.Vector3(s.x + s.nx * offset, 0.31, s.z + s.nz * offset),
        quaternion.setFromEuler(new THREE.Euler(0, s.heading, 0)),
        scale,
      );
      barriers.setMatrixAt(index, matrix);
      const isAccent = Math.abs(d - TRACK_LENGTH / 2) < 34;
      if (isAccent) {
        color.setHex(rand() > 0.5 ? 0xf4f6fb : 0x263140);
      } else {
        color.setHex(rand() > 0.12 ? 0x192231 : 0x2b3548);
      }
      barriers.setColorAt(index, color);
      index += 1;
    }
  }
  barriers.count = index;
  if (barriers.instanceColor) barriers.instanceColor.needsUpdate = true;
  scene.add(barriers);
}

function addSigns(scene: THREE.Scene, anisotropy: number): void {
  const signs: Array<{ text: string; sub: string; color: string; offset: number; side: 1 | -1 }> = [
    { text: 'TURBO', sub: 'ENERGY PARTNER', color: '#f4f6fb', offset: TRACK_LENGTH * 0.08, side: 1 },
    { text: 'PIT', sub: 'LANE', color: '#ffd166', offset: TRACK_LENGTH * 0.21, side: 1 },
    { text: 'LIVE', sub: 'RACE CONTROL', color: '#f4f6fb', offset: TRACK_LENGTH * 0.74, side: -1 },
    { text: 'MGP', sub: 'MOTORSPORT', color: '#ff5a4e', offset: TRACK_LENGTH * 0.88, side: 1 },
  ];

  for (const sign of signs) {
    const s = sampleAtDistance(sign.offset);
    const offset = sign.side * (HALF_WIDTH + 4.6);
    const position = new THREE.Vector3(s.x + s.nx * offset, 2.2, s.z + s.nz * offset);
    const inwardNormal = new THREE.Vector3(-s.nx * sign.side, 0, -s.nz * sign.side);
    const rotation = Math.atan2(inwardNormal.x, inwardNormal.z);
    const texture = createSignTexture(sign.text, sign.sub, sign.color, anisotropy);
    const material = new THREE.MeshBasicMaterial({ map: texture, side: THREE.DoubleSide });
    const board = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 3.25), material);
    board.position.copy(position);
    board.rotation.y = rotation;
    scene.add(board);

    for (const legOffset of [-2.3, 2.3]) {
      const leg = new THREE.Mesh(
        new THREE.BoxGeometry(0.13, 1.1, 0.13),
        new THREE.MeshStandardMaterial({ color: 0x141a24, roughness: 0.6 }),
      );
      const along = new THREE.Vector3(s.tx, 0, s.tz).multiplyScalar(legOffset);
      leg.position.set(position.x + along.x, 0.55, position.z + along.z);
      scene.add(leg);
    }
  }
}

interface CrowdVisual {
  mesh: THREE.InstancedMesh;
  base: THREE.Matrix4[];
  phases: number[];
}

function addGrandstand(scene: THREE.Scene, anisotropy: number): CrowdVisual {
  const stand = new THREE.Group();
  const rows = 5;
  const rowDepth = 3.2;
  const rowRise = 1.15;
  const width = 98;
  const centerX = 14;
  const startZ = 47.5;
  const stepMaterial = new THREE.MeshStandardMaterial({ color: 0x111924, roughness: 0.82 });
  const railMaterial = new THREE.MeshStandardMaterial({ color: 0x2a3547, metalness: 0.4, roughness: 0.4 });

  const crowdGeometry = new THREE.BoxGeometry(0.34, 0.6, 0.34);
  const crowdMaterial = new THREE.MeshStandardMaterial({ roughness: 0.85, color: 0xffffff });
  const crowdPalette = [0xf4f6fb, 0xe3e8f1, 0xff5a4e, 0x4f8cff, 0xffd166, 0x7d8aa6, 0x202a3a, 0xc72c36];
  const crowdMatrices: THREE.Matrix4[] = [];
  const crowdColors: THREE.Color[] = [];
  const crowdPhases: number[] = [];
  const rand = mulberry32(123);

  for (let row = 0; row < rows; row += 1) {
    const z = startZ + row * rowDepth;
    const y = 0.5 + row * rowRise;
    const step = new THREE.Mesh(new THREE.BoxGeometry(width, rowRise, rowDepth), stepMaterial);
    step.position.set(centerX, y, z);
    step.receiveShadow = true;
    stand.add(step);

    const seatCount = Math.floor((width - 4) / 1.15);
    for (let seat = 0; seat < seatCount; seat += 1) {
      if (rand() < 0.17) continue;
      const x = centerX - width / 2 + 2 + seat * 1.15;
      const matrix = new THREE.Matrix4();
      const s = 0.8 + rand() * 0.5;
      matrix.compose(
        new THREE.Vector3(x, y + rowRise / 2 + 0.20, z - 0.55 + rand() * 0.25),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rand() * 0.5 - 0.25, 0)),
        new THREE.Vector3(1, s, 1),
      );
      crowdMatrices.push(matrix);
      crowdColors.push(new THREE.Color(crowdPalette[Math.floor(rand() * crowdPalette.length)]));
      crowdPhases.push(rand() * Math.PI * 2);
    }
  }

  const crowd = new THREE.InstancedMesh(crowdGeometry, crowdMaterial, crowdMatrices.length);
  crowdMatrices.forEach((matrix, index) => {
    crowd.setMatrixAt(index, matrix);
    crowd.setColorAt(index, crowdColors[index]);
  });
  if (crowd.instanceColor) crowd.instanceColor.needsUpdate = true;
  stand.add(crowd);

  const rail = new THREE.Mesh(new THREE.BoxGeometry(width + 2, 0.12, 0.16), railMaterial);
  rail.position.set(centerX, 1.15, startZ - 1.7);
  stand.add(rail);
  for (let i = 0; i <= 10; i += 1) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.2, 0.09), railMaterial);
    post.position.set(centerX - width / 2 + i * (width / 10), 1.35, startZ - 1.7);
    stand.add(post);
  }

  const backWall = new THREE.Mesh(new THREE.BoxGeometry(width + 4, 1.2, 0.5), stepMaterial);
  backWall.position.set(centerX, 0.6, startZ + rows * rowDepth + 1.4);
  stand.add(backWall);

  scene.add(stand);
  return {
    mesh: crowd,
    base: crowdMatrices.map((matrix) => matrix.clone()),
    phases: crowdPhases,
  };
}

function addFloodlights(scene: THREE.Scene): void {
  const positions: Array<[number, number]> = [
    [-54, -70],
    [92, -62],
    [92, 64],
    [-54, 64],
  ];
  const poleMaterial = new THREE.MeshStandardMaterial({ color: 0x1a2230, metalness: 0.55, roughness: 0.5 });
  const panelMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff6dd,
    emissive: 0xffe7b0,
    emissiveIntensity: 4,
  });
  for (const [x, z] of positions) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.55, 30, 10), poleMaterial);
    pole.position.y = 15;
    group.add(pole);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.35, 0.35), poleMaterial);
    bar.position.y = 29.6;
    group.add(bar);
    for (let i = 0; i < 4; i += 1) {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.9, 0.25), panelMaterial);
      panel.position.set(-2.6 + i * 1.75, 30.2, 0.2);
      group.add(panel);
    }
    scene.add(group);
  }
}

function addFlags(scene: THREE.Scene): THREE.Mesh[] {
  const flags: THREE.Mesh[] = [];
  const distances = [0.12, 0.27, 0.45, 0.62, 0.79, 0.93];
  distances.forEach((fraction, index) => {
    const s = sampleAtDistance(fraction * TRACK_LENGTH);
    const offset = HALF_WIDTH + 7.5;
    const group = new THREE.Group();
    group.position.set(s.x + s.nx * offset, 0, s.z + s.nz * offset);
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, 8, 6),
      new THREE.MeshStandardMaterial({ color: 0x9ba6b8, metalness: 0.6, roughness: 0.4 }),
    );
    pole.position.y = 4;
    group.add(pole);
    const car = CARS[index % CARS.length];
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(2.6, 1.45),
      new THREE.MeshStandardMaterial({
        color: car.color,
        emissive: car.color,
        emissiveIntensity: 0.22,
        side: THREE.DoubleSide,
        roughness: 0.7,
      }),
    );
    flag.position.set(1.32, 6.85, 0);
    flag.userData.phase = index * 0.9;
    group.add(flag);
    flags.push(flag);
    scene.add(group);
  });
  return flags;
}

function addTrees(scene: THREE.Scene): void {
  const positions: Array<[number, number, number]> = [
    [-55, -30, 1.2],
    [-62, 8, 1.5],
    [78, -40, 1.3],
    [84, 5, 1.1],
    [-40, 50, 1.2],
    [75, 48, 1.4],
    [-18, 18, 0.9],
    [43, 10, 1.0],
    [-26, -8, 1.1],
  ];
  const trunkMaterial = new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 1 });
  const leafMaterials = [
    new THREE.MeshStandardMaterial({ color: 0x1c4b34, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x246444, roughness: 1 }),
    new THREE.MeshStandardMaterial({ color: 0x173b2a, roughness: 1 }),
  ];
  const rand = mulberry32(55);
  for (const [x, z, scale] of positions) {
    const tree = new THREE.Group();
    tree.position.set(x, 0, z);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 2.6, 6), trunkMaterial);
    trunk.position.y = 1.3;
    tree.add(trunk);
    for (let level = 0; level < 3; level += 1) {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(1.5 - level * 0.34, 2.4, 7),
        leafMaterials[Math.floor(rand() * leafMaterials.length)],
      );
      cone.position.y = 2.7 + level * 1.15;
      cone.rotation.y = rand() * Math.PI;
      tree.add(cone);
    }
    tree.scale.setScalar(scale);
    scene.add(tree);
  }
}

function addPitGarages(scene: THREE.Scene): void {
  const group = new THREE.Group();
  const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x121a26, roughness: 0.72, metalness: 0.22 });
  const roofMaterial = new THREE.MeshStandardMaterial({ color: 0x1b2635, roughness: 0.55, metalness: 0.28 });
  const startX = -28;
  CARS.forEach((car, index) => {
    const garage = new THREE.Group();
    const x = startX + index * 11.5;
    const body = new THREE.Mesh(new THREE.BoxGeometry(9.6, 3.5, 4.2), wallMaterial);
    body.position.set(x, 1.75, 20.6);
    body.castShadow = true;
    body.receiveShadow = true;
    garage.add(body);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(10, 0.28, 4.6), roofMaterial);
    roof.position.set(x, 3.58, 20.6);
    garage.add(roof);
    const stripe = new THREE.Mesh(
      new THREE.BoxGeometry(9.2, 0.45, 0.1),
      new THREE.MeshStandardMaterial({
        color: car.color,
        emissive: car.color,
        emissiveIntensity: 0.35,
      }),
    );
    stripe.position.set(x, 3.05, 22.72);
    garage.add(stripe);
    for (let lamp = 0; lamp < 3; lamp += 1) {
      const light = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.16, 0.12),
        new THREE.MeshStandardMaterial({ color: 0xfff4db, emissive: 0xfff4db, emissiveIntensity: 2.2 }),
      );
      light.position.set(x - 2.5 + lamp * 2.5, 2.55, 22.73);
      garage.add(light);
    }
    group.add(garage);
  });
  scene.add(group);
}

const JUMBO_WIDTH = 1024;
const JUMBO_HEIGHT = 512;
const JUMBO_PIXEL_SCALE = 0.5;

class Jumbotron {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly texture: THREE.CanvasTexture;

  constructor(anisotropy: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = Math.round(JUMBO_WIDTH * JUMBO_PIXEL_SCALE);
    this.canvas.height = Math.round(JUMBO_HEIGHT * JUMBO_PIXEL_SCALE);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D not available');
    this.ctx = ctx;
    this.ctx.scale(JUMBO_PIXEL_SCALE, JUMBO_PIXEL_SCALE);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = anisotropy;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.generateMipmaps = false;
    this.drawDefault();
  }

  createMesh(): THREE.Group {
    const group = new THREE.Group();
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(21.8, 12.8, 0.7),
      new THREE.MeshStandardMaterial({ color: 0x0b111b, metalness: 0.4, roughness: 0.5 }),
    );
    group.add(frame);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(20.2, 10.8),
      new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false }),
    );
    screen.position.z = 0.38;
    group.add(screen);
    const supportMaterial = new THREE.MeshStandardMaterial({ color: 0x161e2a, roughness: 0.6 });
    for (const x of [-6.8, 6.8]) {
      const support = new THREE.Mesh(new THREE.BoxGeometry(0.55, 5.8, 0.55), supportMaterial);
      support.position.set(x, -8.8, -0.2);
      group.add(support);
    }
    group.position.set(18, 10.3, -7);
    return group;
  }

  private drawBase(): void {
    const ctx = this.ctx;
    const gradient = ctx.createLinearGradient(0, 0, JUMBO_WIDTH, JUMBO_HEIGHT);
    gradient.addColorStop(0, '#050a13');
    gradient.addColorStop(0.55, '#0a1322');
    gradient.addColorStop(1, '#07101d');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, JUMBO_WIDTH, JUMBO_HEIGHT);
    ctx.strokeStyle = 'rgba(255,209,102,0.16)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 16; i += 1) {
      ctx.beginPath();
      ctx.moveTo(i * 70, 0);
      ctx.lineTo(i * 70, JUMBO_HEIGHT);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,209,102,0.95)';
    ctx.fillRect(0, 0, JUMBO_WIDTH, 8);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, 76, JUMBO_WIDTH, 1);
    ctx.fillRect(0, JUMBO_HEIGHT - 62, JUMBO_WIDTH, 1);
  }

  private drawHeader(roomCode: string): void {
    const ctx = this.ctx;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#f4f6fb';
    ctx.font = '900 42px Orbitron, Inter, sans-serif';
    ctx.fillText('MINI GP LIVE', 44, 42);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#ff5a4e';
    ctx.font = '700 28px Orbitron, Inter, sans-serif';
    ctx.fillText('LIVE', JUMBO_WIDTH - 42, 42);
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,209,102,0.8)';
    ctx.font = '700 22px Orbitron, Inter, sans-serif';
    ctx.fillText(`ROOM ${roomCode}`, JUMBO_WIDTH / 2, 42);
  }

  private drawDefault(): void {
    this.drawBase();
    this.drawHeader('----');
    this.ctx.textAlign = 'center';
    this.ctx.fillStyle = '#f4f6fb';
    this.ctx.font = '900 88px Orbitron, Inter, sans-serif';
    this.ctx.fillText('SIAP UNTUK BALAPAN?', JUMBO_WIDTH / 2, 250);
    this.ctx.fillStyle = '#ffd166';
    this.ctx.font = '700 34px Orbitron, Inter, sans-serif';
    this.ctx.fillText('SCAN QR DI LAYAR UTAMA', JUMBO_WIDTH / 2, 330);
    this.texture.needsUpdate = true;
  }

  update(state: RoomState, countdownMs: number): void {
    const ctx = this.ctx;
    this.drawBase();
    this.drawHeader(state.roomCode);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (state.phase === 'lobby') {
      ctx.fillStyle = '#f4f6fb';
      ctx.font = '900 62px Orbitron, Inter, sans-serif';
      ctx.fillText('SIAP UNTUK BALAPAN?', JUMBO_WIDTH / 2, 216);
      ctx.fillStyle = '#ffd166';
      ctx.font = '700 72px Orbitron, Inter, sans-serif';
      ctx.fillText(state.roomCode, JUMBO_WIDTH / 2, 314);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '600 27px Inter, sans-serif';
      ctx.fillText('SCAN QR · PILIH MOBIL · TAP BOOST', JUMBO_WIDTH / 2, 392);
    } else if (state.phase === 'countdown') {
      const seconds = Math.max(0, Math.ceil(countdownMs / 1000));
      ctx.fillStyle = seconds <= 1 ? '#ffd166' : '#f4f6fb';
      ctx.font = '900 210px Orbitron, Inter, sans-serif';
      ctx.fillText(seconds > 0 ? String(seconds) : 'GO!', JUMBO_WIDTH / 2, 270);
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.font = '600 28px Inter, sans-serif';
      ctx.fillText('BERSIAP…', JUMBO_WIDTH / 2, 412);
    } else if (state.phase === 'racing' || state.phase === 'finished') {
      const sorted = [...state.cars].sort((a, b) => a.rank - b.rank);
      const leader = sorted[0];
      const lap = Math.min(state.laps, Math.floor((leader?.progress ?? 0) / (state.raceDistance / state.laps)) + 1);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(255,255,255,0.56)';
      ctx.font = '700 25px Orbitron, Inter, sans-serif';
      ctx.fillText(state.phase === 'finished' ? 'RACE FINISHED' : `LAP ${lap} / ${state.laps}`, 44, 120);
      ctx.textAlign = 'center';
      if (state.phase === 'finished' && state.winnerCarId) {
        const winner = CARS.find((car) => car.id === state.winnerCarId);
        if (winner) {
          ctx.fillStyle = winner.colorHex;
          ctx.font = '900 185px Orbitron, Inter, sans-serif';
          ctx.fillText(winner.number, JUMBO_WIDTH / 2, 268);
          ctx.fillStyle = '#f4f6fb';
          ctx.font = '900 58px Orbitron, Inter, sans-serif';
          ctx.fillText(`${winner.name.toUpperCase()} MENANG`, JUMBO_WIDTH / 2, 380);
        }
      } else {
        sorted.slice(0, 3).forEach((car, index) => {
          const config = CARS.find((item) => item.id === car.id);
          if (!config) return;
          const y = 206 + index * 92;
          ctx.fillStyle = index === 0 ? 'rgba(255,209,102,0.12)' : 'rgba(255,255,255,0.05)';
          ctx.beginPath();
          ctx.roundRect(120, y - 42, 784, 72, 14);
          ctx.fill();
          ctx.textAlign = 'left';
          ctx.fillStyle = config.colorHex;
          ctx.font = '900 36px Orbitron, Inter, sans-serif';
          ctx.fillText(`${index + 1}`, 150, y - 6);
          ctx.fillStyle = '#f4f6fb';
          ctx.font = '700 32px Inter, sans-serif';
          ctx.fillText(`${config.name}`, 210, y - 6);
          ctx.textAlign = 'right';
          ctx.fillStyle = 'rgba(255,255,255,0.54)';
          ctx.font = '600 21px Inter, sans-serif';
          ctx.fillText(`${car.supporters} pendukung`, 880, y - 6);
        });
      }
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.font = '600 22px Inter, sans-serif';
      ctx.fillText('TAP · BOOST · WIN', JUMBO_WIDTH / 2, JUMBO_HEIGHT - 30);
    }
    this.texture.needsUpdate = true;
  }
}

interface StartLight {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
}

export class TrackEnvironment {
  readonly jumbotron: Jumbotron;
  private readonly startLights: StartLight[] = [];
  private readonly keyLight: THREE.DirectionalLight;
  private readonly flags: THREE.Mesh[] = [];
  private readonly crowd: CrowdVisual;
  private readonly crowdMatrix = new THREE.Matrix4();
  private lastCrowdUpdate = 0;
  private lastJumboUpdate = 0;

  constructor(scene: THREE.Scene, anisotropy: number) {
    addSky(scene);
    this.keyLight = addLights(scene);
    addGround(scene);
    addTrack(scene, anisotropy);
    addBarriers(scene);
    addSigns(scene, anisotropy);
    this.crowd = addGrandstand(scene, anisotropy);
    addFloodlights(scene);
    this.flags = addFlags(scene);
    addTrees(scene);
    addPitGarages(scene);

    this.jumbotron = new Jumbotron(anisotropy);
    scene.add(this.jumbotron.createMesh());

    // Countdown lights on the front of the start gantry.
    const start = sampleAtDistance(0);
    for (let i = 0; i < 3; i += 1) {
      const material = new THREE.MeshStandardMaterial({
        color: 0x31100f,
        emissive: 0xff2b24,
        emissiveIntensity: 0.08,
        roughness: 0.35,
      });
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.4, 16, 12), material);
      mesh.position.set(start.x - 0.55, 5.15, start.z - 2.7 + i * 2.7);
      scene.add(mesh);
      this.startLights.push({ mesh, material });
    }

    // Subtle start line floor glow.
    const glowMaterial = new THREE.MeshBasicMaterial({
      color: 0xffe2a8,
      transparent: true,
      opacity: 0.09,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(3.6, TRACK_WIDTH + 2), glowMaterial);
    glow.rotation.x = -Math.PI / 2;
    glow.position.set(start.x, 0.078, start.z);
    scene.add(glow);
  }

  setShadows(enabled: boolean, mapSize = 1024): void {
    if (this.keyLight.castShadow === enabled && (!enabled || this.keyLight.shadow.mapSize.x === mapSize)) {
      return;
    }
    this.keyLight.castShadow = enabled;
    if (enabled) {
      if (this.keyLight.shadow.mapSize.x !== mapSize) {
        this.keyLight.shadow.mapSize.set(mapSize, mapSize);
        this.keyLight.shadow.map?.dispose();
        this.keyLight.shadow.map = null;
      }
      this.keyLight.shadow.needsUpdate = true;
    }
  }

  update(state: RoomState, countdownMs: number, now: number): void {
    const phase = state.phase;
    const secondsLeft = countdownMs / 1000;
    for (let i = 0; i < this.startLights.length; i += 1) {
      const light = this.startLights[i];
      if (phase === 'racing' || phase === 'finished') {
        light.material.color.setHex(0x123a1a);
        light.material.emissive.setHex(0x2cff6d);
        light.material.emissiveIntensity = 2.2;
      } else if (phase === 'countdown') {
        const on = secondsLeft <= 3 - i && secondsLeft > 0.15;
        light.material.color.setHex(on ? 0x4a0a07 : 0x2a0c0a);
        light.material.emissive.setHex(0xff2b24);
        light.material.emissiveIntensity = on ? 3.2 : 0.12;
      } else {
        light.material.color.setHex(0x31100f);
        light.material.emissive.setHex(0xff2b24);
        light.material.emissiveIntensity = 0.08;
      }
    }

    for (let i = 0; i < this.flags.length; i += 1) {
      const flag = this.flags[i];
      const phase = (flag.userData.phase as number) || 0;
      flag.rotation.y = Math.sin(now * 0.0011 + phase) * 0.2;
      flag.rotation.z = Math.sin(now * 0.0017 + phase) * 0.06;
    }

    // A subtle crowd wave at 16 Hz. 400 matrix copies at this rate is much
    // cheaper than a per-frame CPU animation and keeps the stadium alive.
    if (now - this.lastCrowdUpdate > 62) {
      this.lastCrowdUpdate = now;
      for (let i = 0; i < this.crowd.base.length; i += 1) {
        this.crowdMatrix.copy(this.crowd.base[i]);
        this.crowdMatrix.elements[13] += Math.sin(now * 0.0022 + this.crowd.phases[i]) * 0.045;
        this.crowd.mesh.setMatrixAt(i, this.crowdMatrix);
      }
      this.crowd.mesh.instanceMatrix.needsUpdate = true;
    }

    if (now - this.lastJumboUpdate > 1000) {
      this.lastJumboUpdate = now;
      this.jumbotron.update(state, countdownMs);
    }
  }
}

export { LANE_OFFSETS, sampleAtDistance };

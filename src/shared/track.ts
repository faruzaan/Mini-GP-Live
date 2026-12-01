export interface TrackPoint {
  x: number;
  z: number;
}

export interface TrackSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
  heading: number;
  speedFactor: number;
  distance: number;
}

export const TRACK_WIDTH = 18.6;
export const LANE_OFFSETS = [-6.7, -4.02, -1.34, 1.34, 4.02, 6.7] as const;
export const LANE_COUNT = LANE_OFFSETS.length;

/**
 * A closed, stadium-style circuit. Start/finish is at the long front straight.
 * Coordinates are in world units (roughly metres). X is east, Z is south.
 */
export const TRACK_CONTROL_POINTS: TrackPoint[] = [
  { x: 0, z: 34 },
  { x: 30, z: 34 },
  { x: 55, z: 31 },
  { x: 70, z: 20 },
  { x: 77, z: 4 },
  { x: 74, z: -14 },
  { x: 62, z: -30 },
  { x: 43, z: -37 },
  { x: 31, z: -50 },
  { x: 13, z: -57 },
  { x: -8, z: -55 },
  { x: -27, z: -45 },
  { x: -39, z: -27 },
  { x: -42, z: -6 },
  { x: -37, z: 16 },
  { x: -24, z: 30 },
  { x: -10, z: 34 },
];

const RAW_SAMPLES = 3600;
const SAMPLE_COUNT = 1600;

function catmullRom(p0: number, p1: number, p2: number, p3: number, u: number): number {
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * u +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * u3)
  );
}

function pointOnCurve(t: number): TrackPoint {
  const n = TRACK_CONTROL_POINTS.length;
  const scaled = (((t % 1) + 1) % 1) * n;
  const i = Math.floor(scaled);
  const u = scaled - i;
  const p0 = TRACK_CONTROL_POINTS[(i - 1 + n) % n];
  const p1 = TRACK_CONTROL_POINTS[i % n];
  const p2 = TRACK_CONTROL_POINTS[(i + 1) % n];
  const p3 = TRACK_CONTROL_POINTS[(i + 2) % n];
  return {
    x: catmullRom(p0.x, p1.x, p2.x, p3.x, u),
    z: catmullRom(p0.z, p1.z, p2.z, p3.z, u),
  };
}

function distanceBetween(a: TrackPoint, b: TrackPoint): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  return Math.hypot(dx, dz);
}

const rawPoints: TrackPoint[] = [];
const rawCumulative: number[] = [];
for (let i = 0; i < RAW_SAMPLES; i += 1) {
  rawPoints.push(pointOnCurve(i / RAW_SAMPLES));
}
let rawTotal = 0;
for (let i = 0; i < RAW_SAMPLES; i += 1) {
  rawCumulative.push(rawTotal);
  rawTotal += distanceBetween(rawPoints[i], rawPoints[(i + 1) % RAW_SAMPLES]);
}

export const TRACK_LENGTH = rawTotal;

function rawPointAtDistance(distance: number): TrackPoint {
  const d = ((distance % rawTotal) + rawTotal) % rawTotal;
  let lo = 0;
  let hi = RAW_SAMPLES - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (rawCumulative[mid] <= d) lo = mid;
    else hi = mid - 1;
  }
  const segmentStart = rawCumulative[lo];
  const segmentEnd = lo === RAW_SAMPLES - 1 ? rawTotal : rawCumulative[lo + 1];
  const u = (d - segmentStart) / Math.max(0.0001, segmentEnd - segmentStart);
  const a = rawPoints[lo];
  const b = rawPoints[(lo + 1) % RAW_SAMPLES];
  return { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
}

const samples: TrackSample[] = [];
for (let i = 0; i < SAMPLE_COUNT; i += 1) {
  const distance = (i / SAMPLE_COUNT) * rawTotal;
  const p = rawPointAtDistance(distance);
  samples.push({ ...p, tx: 0, tz: 1, nx: -1, nz: 0, heading: 0, speedFactor: 1, distance });
}

for (let i = 0; i < SAMPLE_COUNT; i += 1) {
  const prev = samples[(i - 1 + SAMPLE_COUNT) % SAMPLE_COUNT];
  const next = samples[(i + 1) % SAMPLE_COUNT];
  const dx = next.x - prev.x;
  const dz = next.z - prev.z;
  const len = Math.hypot(dx, dz) || 1;
  const tx = dx / len;
  const tz = dz / len;
  const s = samples[i];
  s.tx = tx;
  s.tz = tz;
  s.nx = -tz;
  s.nz = tx;
  s.heading = Math.atan2(tx, tz);
}

// Compute a smooth corner-speed factor from tangent change over a short window.
const curvature: number[] = [];
for (let i = 0; i < SAMPLE_COUNT; i += 1) {
  const a = samples[(i - 12 + SAMPLE_COUNT) % SAMPLE_COUNT];
  const b = samples[(i + 12) % SAMPLE_COUNT];
  const dot = Math.max(-1, Math.min(1, a.tx * b.tx + a.tz * b.tz));
  curvature.push(Math.acos(dot));
}
for (let i = 0; i < SAMPLE_COUNT; i += 1) {
  let sum = 0;
  for (let k = -3; k <= 3; k += 1) {
    sum += curvature[(i + k + SAMPLE_COUNT) % SAMPLE_COUNT];
  }
  const angle = sum / 7;
  samples[i].speedFactor = Math.max(0.81, Math.min(1, 1 - angle * 2.1));
}

export function sampleAtDistance(distance: number): TrackSample {
  const d = ((distance % rawTotal) + rawTotal) % rawTotal;
  const exact = (d / rawTotal) * SAMPLE_COUNT;
  const i = Math.floor(exact);
  const u = exact - i;
  const a = samples[i % SAMPLE_COUNT];
  const b = samples[(i + 1) % SAMPLE_COUNT];
  const tx = a.tx + (b.tx - a.tx) * u;
  const tz = a.tz + (b.tz - a.tz) * u;
  const len = Math.hypot(tx, tz) || 1;
  const ntx = tx / len;
  const ntz = tz / len;
  return {
    x: a.x + (b.x - a.x) * u,
    z: a.z + (b.z - a.z) * u,
    tx: ntx,
    tz: ntz,
    nx: -ntz,
    nz: ntx,
    heading: Math.atan2(ntx, ntz),
    speedFactor: a.speedFactor + (b.speedFactor - a.speedFactor) * u,
    distance: d,
  };
}

export function centerlineSamples(count = 600): TrackSample[] {
  const result: TrackSample[] = [];
  for (let i = 0; i < count; i += 1) {
    result.push(sampleAtDistance((i / count) * rawTotal));
  }
  return result;
}

export function positionFor(progress: number, laneOffset: number): TrackSample {
  const s = sampleAtDistance(progress);
  return {
    ...s,
    x: s.x + s.nx * laneOffset,
    z: s.z + s.nz * laneOffset,
  };
}

export const START_LINE_DISTANCE = 0;

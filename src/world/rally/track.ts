/**
 * Gravel Point Rally Park: an island off the Palmcrest shore, joined to the
 * city by a causeway. Pure data and geometry here (no three.js), so it can be
 * tested and shared by the renderer, the physics hooks and the race logic.
 */

/** The island (world rectangle). */
export const ISLAND = { x0: 820, x1: 1380, z0: -650, z1: -220 };
export const ISLAND_C = { x: (ISLAND.x0 + ISLAND.x1) / 2, z: (ISLAND.z0 + ISLAND.z1) / 2 };
/** The causeway from the Palmcrest shore to the island's west gate. */
export const CAUSEWAY = { x0: 590, x1: ISLAND.x0 + 2, z: -250, w: 14 };
/** Paddock (gravel apron by the start line, where the race desk is). */
export const PADDOCK = { x: 935, z: -246, w: 130, d: 34 };
export const TRACK_W = 13;

export interface TrackPoint {
  x: number;
  z: number;
  /** Unit tangent. */
  tx: number;
  tz: number;
  /** Distance from the start line. */
  s: number;
  /** Signed curvature (1/m, + turning left). */
  k: number;
}

export interface Track {
  pts: TrackPoint[];
  len: number;
  /** Sample indices of the sector gates (the first is the start line). */
  sectors: number[];
}

/** Control points, local to the island centre (x east, z south), driven in order. */
const CTRL: [number, number][] = [
  [-170, 140],
  [-40, 150],
  [90, 145],
  [170, 125],
  [225, 80],
  [235, 15],
  [195, -20],
  [115, -5],
  [55, 35],
  [-25, 30],
  [-80, -15],
  [-60, -85],
  [20, -105],
  [115, -85],
  [190, -115],
  [230, -160],
  [170, -185],
  [20, -180],
  [-120, -170],
  [-215, -130],
  [-245, -45],
  [-225, 45],
  [-240, 100],
];

const STEP = 2;

function catmull(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

let cached: Track | null = null;

/** The racing line's centre, sampled every ~2 m round the closed loop. */
export function track(): Track {
  if (cached) return cached;
  const n = CTRL.length;
  const raw: { x: number; z: number }[] = [];
  for (let i = 0; i < n; i++) {
    const p0 = CTRL[(i - 1 + n) % n];
    const p1 = CTRL[i];
    const p2 = CTRL[(i + 1) % n];
    const p3 = CTRL[(i + 2) % n];
    const steps = 60;
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      raw.push({ x: ISLAND_C.x + catmull(p0[0], p1[0], p2[0], p3[0], t), z: ISLAND_C.z + catmull(p0[1], p1[1], p2[1], p3[1], t) });
    }
  }
  // Resample at even spacing.
  const pts: TrackPoint[] = [];
  let acc = 0;
  pts.push({ x: raw[0].x, z: raw[0].z, tx: 0, tz: 0, s: 0, k: 0 });
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    let along = STEP - acc;
    while (along <= d) {
      const t = along / d;
      pts.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, tx: 0, tz: 0, s: 0, k: 0 });
      along += STEP;
    }
    acc = d - (along - STEP);
  }
  // The last sample may sit on top of the first.
  while (pts.length > 2 && Math.hypot(pts[pts.length - 1].x - pts[0].x, pts[pts.length - 1].z - pts[0].z) < STEP * 0.5) pts.pop();
  const m = pts.length;
  for (let i = 0; i < m; i++) {
    const a = pts[(i - 1 + m) % m];
    const b = pts[(i + 1) % m];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    pts[i].tx = (b.x - a.x) / l;
    pts[i].tz = (b.z - a.z) / l;
  }
  for (let i = 0; i < m; i++) {
    const a = pts[(i - 1 + m) % m];
    const b = pts[(i + 1) % m];
    const cross = a.tx * b.tz - a.tz * b.tx;
    const ds = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    // Screen-space left is -x for +z travel: keep the sign convention "+ = left turn".
    pts[i].k = -Math.asin(Math.max(-1, Math.min(1, cross))) / ds;
  }
  let len = 0;
  for (let i = 0; i < m; i++) {
    pts[i].s = len;
    const b = pts[(i + 1) % m];
    len += Math.hypot(b.x - pts[i].x, b.z - pts[i].z);
  }
  const sectors: number[] = [];
  const nSec = 6;
  for (let k = 0; k < nSec; k++) sectors.push(Math.floor((m * k) / nSec));
  cached = { pts, len, sectors };
  return cached;
}

/** Nearest sample (searching around `hint` first when given). */
export function nearest(t: Track, x: number, z: number, hint = -1): { i: number; d: number; side: number } {
  const m = t.pts.length;
  let best = -1;
  let bd = Infinity;
  const look = (i: number): void => {
    const p = t.pts[(i + m) % m];
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bd) {
      bd = d;
      best = (i + m) % m;
    }
  };
  if (hint >= 0) for (let k = -30; k <= 30; k++) look(hint + k);
  if (hint < 0 || bd > 30 * 30) for (let i = 0; i < m; i++) look(i);
  const p = t.pts[best];
  // + side: to the driver's right.
  const side = -(x - p.x) * p.tz + (z - p.z) * p.tx;
  return { i: best, d: Math.sqrt(bd), side };
}

/** World position of a point `ahead` metres along the track from sample `i`, `off` metres to the driver's right. */
export function along(t: Track, i: number, ahead: number, off = 0): { x: number; z: number; yaw: number } {
  const m = t.pts.length;
  const j = (((i + Math.round(ahead / STEP)) % m) + m) % m;
  const p = t.pts[j];
  return { x: p.x - p.tz * off, z: p.z + p.tx * off, yaw: Math.atan2(p.tx, p.tz) };
}

/** Starting grid behind the line, two abreast: slot 0 is pole. */
export function gridSlots(t: Track, n: number): { x: number; z: number; yaw: number }[] {
  const out: { x: number; z: number; yaw: number }[] = [];
  for (let k = 0; k < n; k++) {
    const row = Math.floor(k / 2);
    const side = k % 2 ? 3.2 : -3.2;
    out.push(along(t, 0, -10 - row * 9 - (k % 2) * 3, side));
  }
  return out;
}

export const onIsland = (x: number, z: number, pad = 0): boolean => x >= ISLAND.x0 - pad && x <= ISLAND.x1 + pad && z >= ISLAND.z0 - pad && z <= ISLAND.z1 + pad;
export const onCauseway = (x: number, z: number): boolean => x >= CAUSEWAY.x0 && x <= CAUSEWAY.x1 && Math.abs(z - CAUSEWAY.z) <= CAUSEWAY.w / 2;

/** "1:04.37" */
export function lapTime(t: number): string {
  if (!isFinite(t) || t <= 0) return '–:––.––';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

/**
 * Local walking navigation for people who chase or patrol on foot (police
 * officers, prison guards, mission characters). A* over a small grid laid
 * around the start and goal, with anything solid as a wall, so they go round
 * buildings and in through doorways instead of pressing into a wall.
 */

export interface NavQuery {
  /** Solid thing within `pad` of the point. */
  buildingAt(x: number, z: number, pad?: number): unknown;
  walkable(x: number, z: number): boolean;
}

export interface NavPoint {
  x: number;
  z: number;
}

/** Cell size in metres: narrow enough for a 1 m doorway. */
export const NAV_CELL = 0.5;
/** People are about this wide (the clearance kept from walls). */
const PAD = 0.28;
const MAX_CELLS = 140;

const blocked = (q: NavQuery, x: number, z: number) => !!q.buildingAt(x, z, PAD) || !q.walkable(x, z);

/** A straight walk from a to b hits nothing solid. */
export function clearLine(q: NavQuery, a: NavPoint, b: NavPoint, step = 0.35): boolean {
  const d = Math.hypot(b.x - a.x, b.z - a.z);
  const n = Math.max(1, Math.ceil(d / step));
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    if (blocked(q, a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t)) return false;
  }
  return true;
}

/**
 * A walking path from `from` to `to` (excluding `from`), or null when there is
 * none inside the search window. `margin` widens the window around the two
 * points: room to go round a building.
 */
export function findPath(q: NavQuery, from: NavPoint, to: NavPoint, margin = 14): NavPoint[] | null {
  if (clearLine(q, from, to)) return [{ x: to.x, z: to.z }];
  const x0 = Math.min(from.x, to.x) - margin;
  const z0 = Math.min(from.z, to.z) - margin;
  const w = Math.min(MAX_CELLS, Math.ceil((Math.abs(to.x - from.x) + margin * 2) / NAV_CELL));
  const h = Math.min(MAX_CELLS, Math.ceil((Math.abs(to.z - from.z) + margin * 2) / NAV_CELL));
  const cell = (x: number, z: number) => [Math.floor((x - x0) / NAV_CELL), Math.floor((z - z0) / NAV_CELL)] as const;
  const centre = (i: number, j: number): NavPoint => ({ x: x0 + (i + 0.5) * NAV_CELL, z: z0 + (j + 0.5) * NAV_CELL });
  const [si, sj] = cell(from.x, from.z);
  let [gi, gj] = cell(to.x, to.z);
  if (si < 0 || sj < 0 || si >= w || sj >= h || gi < 0 || gj < 0 || gi >= w || gj >= h) return null;
  const N = w * h;
  // 0 unknown, 1 free, 2 solid.
  const state = new Uint8Array(N);
  const free = (i: number, j: number) => {
    const k = j * w + i;
    if (!state[k]) {
      const c = centre(i, j);
      state[k] = blocked(q, c.x, c.z) ? 2 : 1;
    }
    return state[k] === 1;
  };
  // The goal may sit right against a wall (a player hugging it): use the nearest open cell.
  if (!free(gi, gj)) {
    let best = -1;
    let bd = Infinity;
    for (let dj = -3; dj <= 3; dj++)
      for (let di = -3; di <= 3; di++) {
        const i = gi + di;
        const j = gj + dj;
        if (i < 0 || j < 0 || i >= w || j >= h || !free(i, j)) continue;
        const d = di * di + dj * dj;
        if (d < bd) {
          bd = d;
          best = j * w + i;
        }
      }
    if (best < 0) return null;
    gi = best % w;
    gj = Math.floor(best / w);
  }
  const g = new Float32Array(N).fill(Infinity);
  const came = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  // Binary heap of [f, index].
  const heap: number[] = [];
  const hf: number[] = [];
  const push = (k: number, f: number) => {
    heap.push(k);
    hf.push(f);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (hf[p] <= hf[i]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      [hf[p], hf[i]] = [hf[i], hf[p]];
      i = p;
    }
  };
  const pop = (): number => {
    const top = heap[0];
    const lk = heap.pop()!;
    const lf = hf.pop()!;
    if (heap.length) {
      heap[0] = lk;
      hf[0] = lf;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && hf[l] < hf[m]) m = l;
        if (r < heap.length && hf[r] < hf[m]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        [hf[m], hf[i]] = [hf[i], hf[m]];
        i = m;
      }
    }
    return top;
  };
  const hcost = (i: number, j: number) => {
    const dx = Math.abs(i - gi);
    const dz = Math.abs(j - gj);
    return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
  };
  const s = sj * w + si;
  const goal = gj * w + gi;
  g[s] = 0;
  state[s] = 1;
  push(s, hcost(si, sj));
  let found = false;
  let budget = 9000;
  while (heap.length && budget-- > 0) {
    const k = pop();
    if (closed[k]) continue;
    closed[k] = 1;
    if (k === goal) {
      found = true;
      break;
    }
    const i = k % w;
    const j = (k - i) / w;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di;
        const nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
        if (!free(ni, nj)) continue;
        // No cutting corners through a wall.
        if (di && dj && (!free(i + di, j) || !free(i, j + dj))) continue;
        const nk = nj * w + ni;
        if (closed[nk]) continue;
        const ng = g[k] + (di && dj ? 1.414 : 1);
        if (ng < g[nk]) {
          g[nk] = ng;
          came[nk] = k;
          push(nk, ng + hcost(ni, nj));
        }
      }
  }
  if (!found) return null;
  const cells: NavPoint[] = [];
  for (let k = goal; k !== s && k >= 0; k = came[k]) cells.push(centre(k % w, Math.floor(k / w)));
  cells.reverse();
  cells[cells.length - 1] = { x: to.x, z: to.z };
  // String-pull: keep only the corners.
  const out: NavPoint[] = [];
  let at: NavPoint = from;
  let i = 0;
  while (i < cells.length) {
    let j = cells.length - 1;
    while (j > i && !clearLine(q, at, cells[j])) j--;
    out.push(cells[j]);
    at = cells[j];
    i = j + 1;
  }
  return out;
}

/**
 * Follows a path for someone chasing a moving target: walks straight when the
 * way is clear, otherwise re-plans every so often and steps along the route.
 */
export class Pursuer {
  path: NavPoint[] = [];
  private t = 0;
  private goal: NavPoint = { x: 0, z: 0 };

  /** Where to head this frame to reach `to` from `at`. */
  steer(q: NavQuery, at: NavPoint, to: NavPoint, dt: number): NavPoint {
    this.t -= dt;
    const moved = Math.hypot(to.x - this.goal.x, to.z - this.goal.z) > 2;
    if (this.t <= 0 || (moved && this.t < 0.5)) {
      this.t = 0.7 + Math.random() * 0.3;
      this.goal = { x: to.x, z: to.z };
      this.path = clearLine(q, at, to) ? [] : (findPath(q, at, to) ?? []);
    }
    while (this.path.length && Math.hypot(this.path[0].x - at.x, this.path[0].z - at.z) < 0.45) this.path.shift();
    if (!this.path.length) return to;
    // Straight at the target once it is in plain sight again.
    if (this.path.length > 1 && clearLine(q, at, to)) {
      this.path = [];
      return to;
    }
    return this.path[0];
  }

  reset(): void {
    this.path = [];
    this.t = 0;
  }
}

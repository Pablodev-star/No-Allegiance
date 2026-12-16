import type { VehicleSpec } from './catalog';
import type { Handling } from './damage';

/**
 * Arcade-leaning vehicle dynamics in the ground plane.
 *
 * Frame: yaw ψ points the nose along (sin ψ, cos ψ); local +x (the driver's
 * side) is (cos ψ, −sin ψ). A positive yaw rate turns left. Forces come from a
 * per-axle tyre model (slip angle → lateral force through a soft saturation,
 * sharing a friction circle with drive and braking) with load transfer, so
 * cars understeer when pushed, oversteer under power or on the handbrake, and
 * the body visibly pitches, rolls and bounces on an exaggerated suspension.
 * Pure TypeScript; no three.js, so it is cheap and unit-testable.
 */

export const G = 9.81;

export interface Controls {
  /** 0..1 */
  throttle: number;
  /** 0..1 */
  brake: number;
  /** −1..1, positive steers left. */
  steer: number;
  handbrake: boolean;
}

export const NO_CONTROLS: Controls = { throttle: 0, brake: 0, steer: 0, handbrake: false };

export interface Wheel {
  x: number;
  z: number;
  r: number;
  steer: boolean;
  driven: boolean;
  rear: boolean;
  /** Visual spin angle and angular speed (rad/s). */
  spin: number;
  omega: number;
  /** 0..1, how hard the tyre is sliding (skid marks, smoke, squeal). */
  slip: number;
}

export interface Body {
  x: number;
  z: number;
  /** Height of the chassis reference above the world (ground or deck). */
  y: number;
  vy: number;
  yaw: number;
  vx: number;
  vz: number;
  /** Yaw rate (rad/s). */
  w: number;
  /** Front wheel angle (rad). */
  steer: number;
  /** 1 drive, −1 reverse. */
  gear: 1 | -1;
  /** Engine speed 0..1, for sound. */
  rpm: number;
  /** Smoothed local accelerations (m/s²): along the nose and to the left. */
  ax: number;
  ay: number;
  /** Chassis displacement from rest and its rates (m, rad). */
  heave: number;
  heaveV: number;
  pitch: number;
  pitchV: number;
  roll: number;
  rollV: number;
  wheels: Wheel[];
  /** 0..1, how much the car is sliding sideways (drift). */
  drift: number;
  /** Seconds in the air. */
  air: number;
  mass: number;
  inertia: number;
  /** Axle positions relative to the body origin. */
  readonly zf: number;
  readonly zr: number;
  /** Static share of the weight on the front axle. */
  readonly front: number;
  readonly hw: number;
  readonly hd: number;
  /** What shot-out tyres and windows do to the handling (set by the vehicle). */
  dmg?: Handling | null;
}

export interface Surface {
  /** Friction multiplier (1 dry asphalt, ~0.8 wet, ~0.65 sand). */
  grip: number;
  /** Extra rolling drag (m/s² at speed), for grass and sand. */
  drag: number;
}

export const ASPHALT: Surface = { grip: 1, drag: 0 };

export function makeBody(spec: VehicleSpec, x: number, z: number, yaw: number, wheels: { x: number; z: number; r: number; steer: boolean; driven: boolean; axle: number }[]): Body {
  const m = spec.perf.mass;
  const L = spec.length;
  const W = spec.width;
  const zf = spec.axles[0];
  const rearAxles = spec.axles.slice(1);
  const zr = rearAxles.length ? rearAxles.reduce((a, b) => a + b, 0) / rearAxles.length : -L / 3;
  const front = spec.engine === 'mid' ? 0.42 : spec.engine === 'rear' ? 0.4 : spec.cls === 'semi' ? 0.45 : 0.56;
  return {
    x,
    z,
    y: 0,
    vy: 0,
    yaw,
    vx: 0,
    vz: 0,
    w: 0,
    steer: 0,
    gear: 1,
    rpm: 0,
    ax: 0,
    ay: 0,
    heave: 0,
    heaveV: 0,
    pitch: 0,
    pitchV: 0,
    roll: 0,
    rollV: 0,
    wheels: wheels.map((w) => ({ x: w.x, z: w.z, r: w.r, steer: w.steer, driven: w.driven, rear: w.axle > 0, spin: 0, omega: 0, slip: 0 })),
    drift: 0,
    air: 0,
    mass: m,
    // A box's yaw inertia, a little lower than uniform (mass sits low and central).
    inertia: (m * (L * L + W * W)) / 14,
    zf,
    zr,
    front,
    hw: W / 2,
    hd: L / 2,
  };
}

export const speedOf = (b: Body): number => Math.hypot(b.vx, b.vz);
/** Signed speed along the nose (m/s). */
export const forwardSpeed = (b: Body): number => b.vx * Math.sin(b.yaw) + b.vz * Math.cos(b.yaw);

const clamp = (v: number, a: number, c: number) => (v < a ? a : v > c ? c : v);

/**
 * Advances the body by dt (split into small sub-steps). `assist` is 0 for AI
 * drivers (tidy, no drift help) and 1 for the player (counter-steer help so
 * slides are dramatic but catchable).
 */
export function stepBody(b: Body, spec: VehicleSpec, c: Controls, surf: Surface, dt: number, assist = 1): void {
  const n = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / n;
  for (let i = 0; i < n; i++) subStep(b, spec, c, surf, h, assist);
  stepSuspension(b, spec, dt);
}

function subStep(b: Body, spec: VehicleSpec, c: Controls, surf: Surface, h: number, assist: number): void {
  const p = spec.perf;
  const m = b.mass;
  const sn = Math.sin(b.yaw);
  const cs = Math.cos(b.yaw);
  // Local velocity: along the nose (vf) and to the left (vs).
  let vf = b.vx * sn + b.vz * cs;
  let vs = b.vx * cs - b.vz * sn;
  const speed = Math.hypot(vf, vs);
  const inAir = b.air > 0.05;

  // ------------------------------------------------------------- steering
  const fade = 1 - 0.62 * clamp((Math.abs(vf) - 6) / 34, 0, 1);
  let target = c.steer * p.steer * fade;
  // Counter-steer help when the tail steps out (player only).
  if (assist > 0 && b.drift > 0.15 && Math.abs(vf) > 4) {
    const slideAngle = Math.atan2(vs, Math.abs(vf));
    target = clamp(target + slideAngle * 0.45 * assist * b.drift, -p.steer, p.steer);
  }
  const rate = 3.2 + (Math.abs(target) < Math.abs(b.steer) ? 2 : 0);
  b.steer += clamp(target - b.steer, -rate * h, rate * h);

  const L = b.zf - b.zr;
  const mu = p.grip * surf.grip;
  // Lever arms from the centre of gravity, which sits where the static load
  // split puts it (a nose-heavy car has its CG towards the front axle, so the
  // front saturates first and it understeers instead of spinning).
  const cgZ = b.zr + b.front * L;
  const armF = b.zf - cgZ;
  const armR = b.zr - cgZ;
  // ------------------------------------------------------ load transfer
  const shift = (m * b.ax * p.cg) / Math.max(1.5, L);
  const Nf = Math.max(0.15 * m * G, m * G * b.front - shift);
  const Nr = Math.max(0.15 * m * G, m * G * (1 - b.front) + shift);

  // ----------------------------------------------------------- longitudinal
  const drive = p.drive;
  const reverseTop = 8;
  let Fdrive = 0;
  if (p.power > 0 && !inAir) {
    const dir = b.gear;
    const vAlong = vf * dir;
    const top = (dir > 0 ? p.top : reverseTop) * (b.dmg ? b.dmg.top : 1);
    const fall = Math.max(0, 1 - Math.pow(Math.max(0, vAlong) / top, 2.4));
    const P = p.power * 1000 * (dir > 0 ? 1 : 0.5);
    const tractionN = drive === 'awd' ? Nf + Nr : drive === 'fwd' ? Nf : Nr;
    Fdrive = dir * c.throttle * fall * Math.min(P / Math.max(4, Math.abs(vAlong)), mu * tractionN * 1.25);
  }
  // Brakes, split 65/35, front/rear.
  const brakeF = c.brake * p.brake * m;
  const sgn = vf > 0.05 ? 1 : vf < -0.05 ? -1 : 0;
  let Fxf = drive === 'fwd' ? Fdrive : drive === 'awd' ? Fdrive * 0.4 : 0;
  let Fxr = drive === 'rwd' ? Fdrive : drive === 'awd' ? Fdrive * 0.6 : 0;
  Fxf -= sgn * brakeF * 0.65;
  Fxr -= sgn * brakeF * 0.35;
  const hand = c.handbrake && !inAir;
  if (hand) Fxr = -sgn * mu * Nr * 0.85;
  // Rolling and air drag.
  const roll = (0.012 + surf.drag * 0.02 + (b.dmg ? b.dmg.drag : 0)) * m * G * sgn + 0.42 * vf * Math.abs(vf) * (m / 1400) * (45 / Math.max(30, p.top)) ** 2 * 0.6;
  // ------------------------------------------------------------- lateral
  const Ca = 7.5;
  const vlatF = vs + b.w * armF;
  const vlatR = vs + b.w * armR;
  const sd = Math.sin(b.steer);
  const cd = Math.cos(b.steer);
  const vlongW = vf * cd + vlatF * sd;
  const vlatW = -vf * sd + vlatF * cd;
  const denom = Math.max(2.5, Math.abs(vf));
  const aF = Math.atan2(vlatW, Math.max(2.5, Math.abs(vlongW)));
  const aR = Math.atan2(vlatR, denom);
  // Rear grip falls away with the handbrake and with power on a sliding tail.
  let rearMu = mu;
  // Stability margin: the rear holds a little more than the front, so ordinary
  // corners grip (and push wide when overdone). Once the handbrake has broken
  // the tail loose the margin fades, so a held slide can be steered on power.
  const stab = hand ? 1 : 1 + 0.32 * (1 - clamp((b.drift - 0.25) / 0.5, 0, 1));
  rearMu *= stab;
  if (hand) rearMu *= 0.42;
  if (b.drift > 0.2 && c.throttle > 0.3 && drive !== 'fwd') rearMu *= 0.86;
  const gF = b.dmg ? 1 - b.dmg.gripF : 1;
  const gR = b.dmg ? 1 - b.dmg.gripR : 1;
  rearMu *= gR;
  let Fyf = -mu * gF * Nf * Math.tanh(aF * Ca);
  let Fyr = -rearMu * Nr * Math.tanh(aR * Ca);
  // Friction circles: drive/brake first, the remainder goes sideways.
  const circle = (fx: number, fy: number, cap: number): [number, number] => {
    const fxC = clamp(fx, -cap, cap);
    const rem = Math.sqrt(Math.max(0, cap * cap - fxC * fxC));
    return [fxC, clamp(fy, -rem, rem)];
  };
  [Fxf, Fyf] = circle(Fxf, Fyf, mu * gF * Nf * 1.05);
  [Fxr, Fyr] = circle(Fxr, Fyr, rearMu * Nr * 1.05);
  if (inAir) {
    Fxf = Fxr = Fyf = Fyr = 0;
  }
  // Front forces into the body frame.
  const Ff = Fxf * cd - Fyf * sd;
  const Fs = Fxf * sd + Fyf * cd;
  const Ftot = Ff + Fxr - (inAir ? 0 : roll);
  const Stot = Fs + Fyr;
  let torque = armF * Fs + armR * Fyr;
  // Shot-out tyres drag the car towards the flat side; two on one side swing it hard.
  if (b.dmg && !inAir) {
    const k = clamp(Math.abs(vf) / 6, 0, 1) * Math.sign(vf || 1);
    torque += (b.dmg.pull * 0.05 + b.dmg.veer * 0.2) * m * G * L * k;
    if (b.dmg.veer) vs += b.dmg.veer * 3.2 * Math.abs(k) * h;
  }
  // Yaw damping keeps spins readable.
  torque -= b.w * b.inertia * (0.35 + (assist > 0 && !hand ? 0.5 * b.drift : 0));

  let af = Ftot / m;
  let as = Stot / m;
  // Brakes hold the car at a standstill instead of rocking it.
  if (sgn === 0 && c.brake > 0.1 && Math.abs(Fdrive) < brakeF) {
    af = -vf / h;
    as = -vs / h;
  }
  vf += af * h;
  vs += as * h;
  b.w += (torque / b.inertia) * h;
  // At walking pace the tyres can't slide: settle to the kinematic turn.
  const slowK = clamp(1 - speed / 3, 0, 1);
  if (slowK > 0 && !inAir) {
    const wk = (vf * Math.tan(b.steer)) / Math.max(1.5, L);
    b.w += (wk - b.w) * Math.min(1, slowK * 14 * h);
    vs *= Math.exp(-slowK * 10 * h);
  }
  // Back to world.
  b.vx = vf * sn + vs * cs;
  b.vz = vf * cs - vs * sn;
  b.x += b.vx * h;
  b.z += b.vz * h;
  b.yaw += b.w * h;
  // Accelerations for the suspension (smoothed).
  const k = Math.min(1, h * 9);
  b.ax += (af - b.ax) * k;
  b.ay += (as + vf * b.w - b.ay) * k;
  // Drift amount from the rear slip angle.
  const slide = Math.abs(vf) > 3 ? clamp((Math.abs(aR) - 0.12) / 0.35, 0, 1) : 0;
  b.drift += (slide - b.drift) * Math.min(1, h * 8);
  // Wheels: spin, wheelspin, locks and slip for skid marks.
  const locked = hand;
  const spinUp = c.throttle > 0.7 && Math.abs(vf) < 9 && p.power / m > 0.06;
  for (const wh of b.wheels) {
    const vl = vf - b.w * wh.x;
    let om = vl / wh.r;
    let slip = 0;
    const latV = wh.rear ? vlatR : vlatF * cd - vf * sd;
    slip = clamp((Math.abs(latV) - 2.2) / 5, 0, 1);
    if (wh.rear && locked && Math.abs(vf) > 2) {
      om = 0;
      slip = Math.max(slip, clamp(Math.abs(vf) / 10, 0.4, 1));
    } else if (c.brake > 0.85 && Math.abs(vf) > 6) {
      slip = Math.max(slip, 0.35);
    }
    if (wh.driven && spinUp && !inAir) {
      om = b.gear * (om * b.gear + 40);
      slip = Math.max(slip, clamp(1 - Math.abs(vf) / 9, 0, 1) * c.throttle);
    }
    if (inAir) {
      om = wh.omega * 0.995;
      slip = 0;
    }
    wh.omega = om;
    wh.spin += om * h;
    wh.slip = slip;
  }
  // Engine note: follows speed through a few virtual gears, revs with throttle.
  const top = Math.max(10, p.top);
  const ratio = Math.abs(vf) / top;
  const gear = Math.min(5, Math.floor(ratio * 6));
  const inGear = ratio * 6 - gear;
  const rpmT = p.power > 0 ? clamp(0.18 + 0.55 * inGear * (gear === 0 ? 1.4 : 1) + 0.25 * c.throttle + (spinUp ? 0.3 : 0), 0, 1) : 0;
  b.rpm += (rpmT - b.rpm) * Math.min(1, h * 6);
}

/** Spring-damper chassis motion driven by the accelerations (exaggerated). */
function stepSuspension(b: Body, spec: VehicleSpec, dt: number): void {
  const p = spec.perf;
  const w0 = 2 * Math.PI * p.spring;
  const z = p.damping;
  const soft = 1.4 / Math.max(0.6, p.spring);
  const pitchT = clamp(b.ax * 0.011 * soft, -0.16, 0.16);
  // Bikes lean into the turn (left side down turning left); cars roll out of it.
  const bike = spec.track === 0;
  const rollT = bike ? clamp(-Math.atan(b.ay / G) * 0.95, -0.75, 0.75) : clamp(b.ay * 0.013 * soft, -0.16, 0.16);
  const n = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    b.pitchV += (w0 * w0 * (pitchT - b.pitch) - 2 * z * w0 * b.pitchV) * h;
    b.rollV += (w0 * w0 * (rollT - b.roll) - 2 * z * w0 * b.rollV) * h;
    b.heaveV += (w0 * w0 * (0 - b.heave) - 2 * z * w0 * b.heaveV) * h;
    b.pitch += b.pitchV * h;
    b.roll += b.rollV * h;
    b.heave += b.heaveV * h;
  }
  b.pitch = clamp(b.pitch, -0.3, 0.3);
  b.roll = clamp(b.roll, bike ? -0.8 : -0.3, bike ? 0.8 : 0.3);
  b.heave = clamp(b.heave, -0.3, 0.4);
}

/** Kicks the suspension (bumps, landings, curbs, hits) at a local point. */
export function kick(b: Body, x: number, z: number, up: number): void {
  b.heaveV += up;
  b.pitchV += (up * z) / Math.max(1, b.hd) * 0.9;
  b.rollV += (up * x) / Math.max(0.6, b.hw) * 0.9;
}

/** Vertical: follow the ground, fall off ledges, land with a bounce. */
export function stepVertical(b: Body, ground: number, dt: number): number {
  let landed = 0;
  if (b.y > ground + 0.02) {
    b.vy -= G * dt;
    b.y += b.vy * dt;
    b.air += dt;
    if (b.y <= ground) {
      landed = -b.vy;
      b.y = ground;
      b.vy = 0;
      b.air = 0;
      b.heaveV -= Math.min(6, landed * 0.7);
    }
  } else {
    if (ground > b.y) b.heaveV -= Math.min(3, (ground - b.y) * 8);
    b.y = ground;
    b.vy = 0;
    b.air = 0;
  }
  return landed;
}

// ------------------------------------------------------------------ contacts

export interface Box {
  x: number;
  z: number;
  hw: number;
  hd: number;
  rot: number;
}

export interface Contact {
  /** Unit normal pointing from B into A (push A along it). */
  nx: number;
  nz: number;
  depth: number;
  /** Contact point in world space. */
  px: number;
  pz: number;
}

function corners(o: Box): [number, number][] {
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  const out: [number, number][] = [];
  for (const [u, v] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    const lu = u * o.hw;
    const lv = v * o.hd;
    out.push([o.x + lu * c + lv * s, o.z - lu * s + lv * c]);
  }
  return out;
}

function inside(o: Box, x: number, z: number, pad = 0): boolean {
  const c = Math.cos(o.rot);
  const s = Math.sin(o.rot);
  const dx = x - o.x;
  const dz = z - o.z;
  return Math.abs(dx * c - dz * s) <= o.hw + pad && Math.abs(dx * s + dz * c) <= o.hd + pad;
}

/** Separating-axis test between two oriented boxes. */
export function boxContact(a: Box, b: Box): Contact | null {
  const ca = corners(a);
  const cb = corners(b);
  const axes: [number, number][] = [
    [Math.cos(a.rot), -Math.sin(a.rot)],
    [Math.sin(a.rot), Math.cos(a.rot)],
    [Math.cos(b.rot), -Math.sin(b.rot)],
    [Math.sin(b.rot), Math.cos(b.rot)],
  ];
  let best = Infinity;
  let nx = 0;
  let nz = 0;
  for (const [ux, uz] of axes) {
    let amin = Infinity;
    let amax = -Infinity;
    let bmin = Infinity;
    let bmax = -Infinity;
    for (const [x, z] of ca) {
      const d = x * ux + z * uz;
      amin = Math.min(amin, d);
      amax = Math.max(amax, d);
    }
    for (const [x, z] of cb) {
      const d = x * ux + z * uz;
      bmin = Math.min(bmin, d);
      bmax = Math.max(bmax, d);
    }
    const o = Math.min(amax, bmax) - Math.max(amin, bmin);
    if (o <= 0) return null;
    if (o < best) {
      best = o;
      // Orient from B towards A.
      const dir = (a.x - b.x) * ux + (a.z - b.z) * uz >= 0 ? 1 : -1;
      nx = ux * dir;
      nz = uz * dir;
    }
  }
  // Contact point: corners of either box inside the other, averaged.
  let px = 0;
  let pz = 0;
  let k = 0;
  for (const [x, z] of ca)
    if (inside(b, x, z, 0.02)) {
      px += x;
      pz += z;
      k++;
    }
  for (const [x, z] of cb)
    if (inside(a, x, z, 0.02)) {
      px += x;
      pz += z;
      k++;
    }
  if (k === 0) {
    px = (a.x + b.x) / 2;
    pz = (a.z + b.z) / 2;
  } else {
    px /= k;
    pz /= k;
  }
  return { nx, nz, depth: best, px, pz };
}

export const bodyBox = (b: Body): Box => ({ x: b.x, z: b.z, hw: b.hw, hd: b.hd, rot: b.yaw });

export interface Impact {
  /** Closing speed along the normal (m/s). */
  normal: number;
  /** Sliding speed along the surface (m/s). */
  tangent: number;
  /** Contact point in body-local coordinates. */
  lx: number;
  lz: number;
  /** Normal in body-local coordinates (pointing into the body). */
  nlx: number;
  nlz: number;
}

function toLocalB(b: Body, x: number, z: number): [number, number] {
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  return [x * c - z * s, x * s + z * c];
}

/** Resolves a body against an immovable box; returns the impact if any. */
/** Closing speed (m/s, ≥ 0) if the body touches a static box, else null. Changes nothing. */
export function closingSpeed(b: Body, box: Box): number | null {
  const ct = boxContact(bodyBox(b), box);
  if (!ct) return null;
  const rx = ct.px - b.x;
  const rz = ct.pz - b.z;
  const vpx = b.vx + b.w * rz;
  const vpz = b.vz - b.w * rx;
  return Math.max(0, -(vpx * ct.nx + vpz * ct.nz));
}

export function collideStatic(b: Body, box: Box, restitution = 0.18, friction = 0.35): Impact | null {
  const ct = boxContact(bodyBox(b), box);
  if (!ct) return null;
  b.x += ct.nx * ct.depth;
  b.z += ct.nz * ct.depth;
  const rx = ct.px - b.x;
  const rz = ct.pz - b.z;
  // Velocity of the contact point: v + ω (r.z, −r.x).
  const vpx = b.vx + b.w * rz;
  const vpz = b.vz - b.w * rx;
  const vn = vpx * ct.nx + vpz * ct.nz;
  const tx = -ct.nz;
  const tz = ct.nx;
  const vt = vpx * tx + vpz * tz;
  if (vn < 0) {
    const rn = rz * ct.nx - rx * ct.nz;
    const j = (-(1 + restitution) * vn) / (1 / b.mass + (rn * rn) / b.inertia);
    b.vx += (j * ct.nx) / b.mass;
    b.vz += (j * ct.nz) / b.mass;
    b.w += (j * rn) / b.inertia;
    const rt = rz * tx - rx * tz;
    let jt = -vt / (1 / b.mass + (rt * rt) / b.inertia);
    jt = clamp(jt, -friction * j, friction * j);
    b.vx += (jt * tx) / b.mass;
    b.vz += (jt * tz) / b.mass;
    b.w += (jt * rt) / b.inertia;
  }
  const [lx, lz] = toLocalB(b, rx, rz);
  const [nlx, nlz] = toLocalB(b, ct.nx, ct.nz);
  return { normal: Math.max(0, -vn), tangent: Math.abs(vt), lx, lz, nlx, nlz };
}

/** Resolves two bodies against each other; returns the impact seen by each. */
export function collidePair(a: Body, b: Body, restitution = 0.22): [Impact, Impact] | null {
  const ct = boxContact(bodyBox(a), bodyBox(b));
  if (!ct) return null;
  const ia = 1 / a.mass;
  const ib = 1 / b.mass;
  const sa = ia / (ia + ib);
  a.x += ct.nx * ct.depth * sa;
  a.z += ct.nz * ct.depth * sa;
  b.x -= ct.nx * ct.depth * (1 - sa);
  b.z -= ct.nz * ct.depth * (1 - sa);
  const rax = ct.px - a.x;
  const raz = ct.pz - a.z;
  const rbx = ct.px - b.x;
  const rbz = ct.pz - b.z;
  const vax = a.vx + a.w * raz;
  const vaz = a.vz - a.w * rax;
  const vbx = b.vx + b.w * rbz;
  const vbz = b.vz - b.w * rbx;
  const rvx = vax - vbx;
  const rvz = vaz - vbz;
  const vn = rvx * ct.nx + rvz * ct.nz;
  const tx = -ct.nz;
  const tz = ct.nx;
  const vt = rvx * tx + rvz * tz;
  if (vn < 0) {
    const rna = raz * ct.nx - rax * ct.nz;
    const rnb = rbz * ct.nx - rbx * ct.nz;
    const j = (-(1 + restitution) * vn) / (ia + ib + (rna * rna) / a.inertia + (rnb * rnb) / b.inertia);
    a.vx += j * ct.nx * ia;
    a.vz += j * ct.nz * ia;
    a.w += (j * rna) / a.inertia;
    b.vx -= j * ct.nx * ib;
    b.vz -= j * ct.nz * ib;
    b.w -= (j * rnb) / b.inertia;
    const rta = raz * tx - rax * tz;
    const rtb = rbz * tx - rbx * tz;
    let jt = -vt / (ia + ib + (rta * rta) / a.inertia + (rtb * rtb) / b.inertia);
    jt = clamp(jt, -0.3 * j, 0.3 * j);
    a.vx += jt * tx * ia;
    a.vz += jt * tz * ia;
    a.w += (jt * rta) / a.inertia;
    b.vx -= jt * tx * ib;
    b.vz -= jt * tz * ib;
    b.w -= (jt * rtb) / b.inertia;
  }
  const [alx, alz] = toLocalB(a, rax, raz);
  const [anx, anz] = toLocalB(a, ct.nx, ct.nz);
  const [blx, blz] = toLocalB(b, rbx, rbz);
  const [bnx, bnz] = toLocalB(b, -ct.nx, -ct.nz);
  const n = Math.max(0, -vn);
  return [
    { normal: n, tangent: Math.abs(vt), lx: alx, lz: alz, nlx: anx, nlz: anz },
    { normal: n, tangent: Math.abs(vt), lx: blx, lz: blz, nlx: bnx, nlz: bnz },
  ];
}

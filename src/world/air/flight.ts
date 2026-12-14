import type { AircraftSpec } from './aircraft';

/**
 * Arcade flight. Fixed wings: throttle is a lever, A/D bank (and the bank
 * turns you), pull up to climb, push down to dive; below the stall speed the
 * nose drops and you sink. Helicopters: forward/back tilt, turn on the spot,
 * collective up and down. Landing needs the gear down, wings roughly level and
 * a sink rate a real pilot wouldn't be ashamed of.
 *
 * Local frame as for cars: forward is (sin yaw, cos yaw); yaw grows turning
 * left; a positive roll is banked left (left wing down).
 */

export interface FlightState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Airspeed along the nose (m/s); for helicopters the speed over the ground. */
  speed: number;
  /** Climb rate (m/s). */
  vy: number;
  /** Throttle lever 0..1 (fixed wing). */
  throttle: number;
  /** Engine/rotor speed 0..1 (spins up after start). */
  rpm: number;
  engineOn: boolean;
  /** Gear selector: down or up. */
  gearDown: boolean;
  /** 0 up .. 1 down, animated. */
  gearK: number;
  ground: boolean;
  /** Sitting on water (floats). */
  afloat: boolean;
  stalled: boolean;
  /** Health 0..100: belly landings, scrapes and gunfire. */
  health: number;
  crashed: boolean;
}

export interface FlightInput {
  /** Fixed wing: move the throttle lever (-1..1). Helicopter: forward/back tilt. */
  throttle: number;
  /** Bank (fixed wing) or turn (helicopter); +1 is left. */
  roll: number;
  /** Nose up (+) / down (-). */
  pitch: number;
  /** Helicopter collective (+ up). */
  lift: number;
  brake: boolean;
}

export interface FlightEnv {
  groundY(x: number, z: number): number;
  isWater(x: number, z: number): boolean;
  /** Top of anything solid near (x, z) within `r`, or null. */
  solidTop(x: number, z: number, r: number): number | null;
  /** Half the world size: the edge turns you back. */
  half: number;
}

export type FlightEvent = 'takeoff' | 'land' | 'splashdown' | 'belly' | 'crash' | 'stall' | 'gear' | 'edge';

export const G = 9.8;

export function newFlight(x: number, y: number, z: number, yaw: number): FlightState {
  return { x, y, z, yaw, pitch: 0, roll: 0, speed: 0, vy: 0, throttle: 0, rpm: 0, engineOn: false, gearDown: true, gearK: 1, ground: true, afloat: false, stalled: false, health: 100, crashed: false };
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const toward = (v: number, t: number, step: number) => (v < t ? Math.min(t, v + step) : Math.max(t, v - step));

/** 0 when stalled solid, 1 when the wings fly properly. */
export function liftFactor(spec: AircraftSpec, speed: number): number {
  const f = spec.flight;
  if (spec.vtol) return 1;
  return clamp((speed - f.stall * 0.72) / (f.stall * 0.32), 0, 1);
}

/** Advances one aircraft. Returns what happened this step. */
export function stepFlight(spec: AircraftSpec, s: FlightState, input: FlightInput, dt: number, env: FlightEnv): FlightEvent[] {
  const ev: FlightEvent[] = [];
  if (s.crashed) return ev;
  const f = spec.flight;
  // Engine spin-up and down.
  s.rpm = toward(s.rpm, s.engineOn ? 1 : 0, dt * (s.engineOn ? 0.45 : 0.25));
  // Gear travels in a few seconds (fixed gear just stays down).
  if (!spec.retract) s.gearDown = true;
  if (s.ground && !s.gearDown && !s.afloat) s.gearDown = true;
  const gk = s.gearK;
  s.gearK = toward(s.gearK, s.gearDown ? 1 : 0, dt / 3.2);
  if (gk !== s.gearK && (s.gearK === 0 || s.gearK === 1)) ev.push('gear');
  if (spec.vtol) stepHeli(spec, s, input, dt, env, ev);
  else stepPlane(spec, s, input, dt, env, ev);
  // The edge of the world: a firm hand turns you back towards the city.
  const lim = env.half - 40;
  if (!s.ground && (Math.abs(s.x) > lim || Math.abs(s.z) > lim)) {
    const back = Math.atan2(-s.x, -s.z);
    let d = back - s.yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    s.yaw += clamp(d, -1, 1) * dt * 1.2;
    s.roll = toward(s.roll, Math.sign(d) * f.bank * 0.7, dt * f.roll);
    if (Math.abs(s.x) > lim + 30 || Math.abs(s.z) > lim + 30) {
      s.x = clamp(s.x, -lim - 30, lim + 30);
      s.z = clamp(s.z, -lim - 30, lim + 30);
    }
    ev.push('edge');
  }
  return ev;
}

function stepPlane(spec: AircraftSpec, s: FlightState, input: FlightInput, dt: number, env: FlightEnv, ev: FlightEvent[]): void {
  const f = spec.flight;
  s.throttle = clamp(s.throttle + input.throttle * dt * 0.7, 0, 1);
  const power = s.throttle * s.rpm * f.thrust;
  const drag = f.thrust * (s.speed / f.max) ** 2;
  const gy = env.groundY(s.x, s.z);
  const wet = env.isWater(s.x, s.z);
  if (s.ground) {
    // Rolling: wheel brakes, rolling drag, nosewheel steering that fades into rudder.
    const brake = input.brake ? f.brake : 0;
    const roll = (wet ? 1.4 : 0.35) + brake;
    s.speed = Math.max(0, s.speed + (power - drag - roll * (s.speed > 0.05 ? 1 : 0)) * dt);
    const tiller = f.tiller * clamp(s.speed / 5, 0, 1) * (s.speed < 20 ? 1 : 20 / s.speed);
    s.yaw += input.roll * tiller * dt;
    s.roll = toward(s.roll, 0, dt * 2);
    // Rotate: pull back once fast enough.
    if (s.speed > f.rotate * 0.85 && input.pitch > 0.1) s.pitch = toward(s.pitch, 0.22 * input.pitch, dt * f.pitch * 0.5);
    else s.pitch = toward(s.pitch, 0, dt * 0.8);
    s.y = gy;
    s.vy = 0;
    s.stalled = false;
    if (wet && !spec.water) {
      s.crashed = true;
      ev.push('crash');
      return;
    }
    s.afloat = wet;
    if (s.speed >= f.rotate && s.pitch > 0.05) {
      s.ground = false;
      s.afloat = false;
      s.vy = s.speed * Math.sin(s.pitch) * 0.4;
      ev.push('takeoff');
    }
  } else {
    // Bank with A/D; the bank does the turning.
    s.roll = toward(s.roll, input.roll * f.bank, dt * f.roll);
    const lift = liftFactor(spec, s.speed);
    // Pitch: arcade auto-trim back to level when the stick is let go.
    const want = input.pitch * 0.5;
    s.pitch = toward(s.pitch, want, dt * f.pitch * (Math.abs(input.pitch) > 0.05 ? 1 : 0.6));
    const wasStalled = s.stalled;
    s.stalled = s.speed < f.stall;
    if (s.stalled) {
      // Nose drops and a wing wobbles: dive to get your speed back.
      s.pitch = toward(s.pitch, -0.45, dt * 0.9 * (1 - lift + 0.3));
      s.roll += Math.sin(s.x * 0.37 + s.z * 0.21) * dt * 0.6;
      if (!wasStalled) ev.push('stall');
    }
    s.yaw += (f.turn * Math.sin(s.roll)) / Math.sin(f.bank) * clamp(s.speed / Math.max(1, f.stall), 0.3, 1.15) * dt;
    const gearDrag = spec.retract ? s.gearK * f.thrust * 0.08 : 0;
    s.speed = Math.max(0, s.speed + (power - drag - gearDrag - G * Math.sin(s.pitch) * 0.6) * dt);
    s.speed = Math.min(s.speed, f.max * 1.3);
    const climb = clamp(s.speed * Math.sin(s.pitch), -f.max, f.climb * (0.6 + s.throttle * 0.6));
    const vyWant = climb * lift + (1 - lift) * -14;
    s.vy += (vyWant - s.vy) * Math.min(1, dt * 2.2);
    if (s.y > f.ceiling) s.vy = Math.min(s.vy, (f.ceiling - s.y) * 0.6);
    // Arcade flare: a shallow approach is eased onto the ground (or the water).
    const agl = s.y - gy;
    if (agl < 6 && s.pitch > -0.35 && !s.stalled) {
      s.vy = Math.max(s.vy, -5.5);
      if (agl < 3) s.pitch = toward(s.pitch, Math.max(s.pitch, 0.03), dt * 0.5);
    }
  }
  const hs = s.speed * Math.cos(s.pitch);
  s.x += Math.sin(s.yaw) * hs * dt;
  s.z += Math.cos(s.yaw) * hs * dt;
  if (!s.ground) {
    s.y += s.vy * dt;
    touchdown(spec, s, env, ev);
  } else blocked(spec, s, env, ev);
}

function stepHeli(spec: AircraftSpec, s: FlightState, input: FlightInput, dt: number, env: FlightEnv, ev: FlightEvent[]): void {
  const f = spec.flight;
  const spun = s.rpm > 0.9;
  const lift = spun ? input.lift : -1;
  if (s.ground) {
    s.speed = toward(s.speed, 0, dt * f.brake);
    s.yaw += input.roll * f.tiller * 0.4 * dt * (spun ? 1 : 0);
    s.pitch = toward(s.pitch, 0, dt);
    s.roll = toward(s.roll, 0, dt);
    s.y = env.groundY(s.x, s.z);
    s.vy = 0;
    if (lift > 0.1) {
      s.ground = false;
      s.vy = 1.5;
      s.gearDown = true;
      ev.push('takeoff');
    }
  } else {
    s.vy += (lift * f.climb - s.vy) * Math.min(1, dt * 1.8);
    // Hold a gentle hover sink when the rotor is winding down.
    if (!spun) s.vy = Math.min(s.vy, -4);
    // Ground cushion: the last few metres come down softly.
    const agl = s.y - env.groundY(s.x, s.z);
    if (spun && agl < 10) s.vy = Math.max(s.vy, -(1.5 + agl * 0.55));
    s.yaw += input.roll * f.turn * dt;
    const want = clamp(input.throttle, -0.4, 1) * f.max;
    s.speed += (want - s.speed) * Math.min(1, dt * 0.7);
    // The body tilts into the motion.
    s.pitch = toward(s.pitch, -(s.speed / f.max) * 0.32 + (want - s.speed) * -0.004, dt * f.pitch);
    s.roll = toward(s.roll, input.roll * f.bank * clamp(Math.abs(s.speed) / 15, 0.25, 1), dt * f.roll);
    if (s.y > f.ceiling) s.vy = Math.min(s.vy, (f.ceiling - s.y) * 0.6);
  }
  s.x += Math.sin(s.yaw) * s.speed * dt;
  s.z += Math.cos(s.yaw) * s.speed * dt;
  if (!s.ground) {
    s.y += s.vy * dt;
    touchdown(spec, s, env, ev);
  } else blocked(spec, s, env, ev);
}

/** Meeting the ground (or the sea) from the air. */
function touchdown(spec: AircraftSpec, s: FlightState, env: FlightEnv, ev: FlightEvent[]): void {
  const r = Math.max(1.2, spec.span * 0.3);
  const top = env.solidTop(s.x, s.z, r);
  if (top !== null && s.y < top - 0.3) {
    s.crashed = true;
    ev.push('crash');
    return;
  }
  const gy = env.groundY(s.x, s.z);
  if (s.y > gy) return;
  s.y = gy;
  const wet = env.isWater(s.x, s.z);
  const gentle = s.vy > (spec.vtol ? -6 : -8) && Math.abs(s.roll) < 0.6 && s.pitch > -0.38;
  if (wet) {
    if (spec.water && gentle && (!spec.retract || spec.water === 'float' || s.gearK < 0.5 || spec.water === 'amphib')) {
      s.ground = true;
      s.afloat = true;
      s.vy = 0;
      s.pitch = 0;
      s.roll = 0;
      s.speed *= 0.8;
      ev.push('splashdown');
      return;
    }
    s.crashed = true;
    ev.push('crash');
    return;
  }
  if (gentle && s.gearK > 0.85) {
    s.ground = true;
    s.vy = 0;
    s.roll = 0;
    if (!spec.vtol) s.pitch = Math.max(0, s.pitch);
    ev.push('land');
    return;
  }
  if (gentle && s.vy > -5) {
    // Wheels up: a long, loud, expensive slide.
    s.ground = true;
    s.vy = 0;
    s.roll = 0;
    s.pitch = 0;
    s.speed *= 0.55;
    s.health = Math.max(0, s.health - 45);
    ev.push('belly');
    if (s.health <= 0) {
      s.crashed = true;
      ev.push('crash');
    }
    return;
  }
  s.crashed = true;
  ev.push('crash');
}

/** Taxiing into a hangar wall. */
function blocked(spec: AircraftSpec, s: FlightState, env: FlightEnv, ev: FlightEvent[]): void {
  const r = Math.max(1, spec.span * 0.22);
  const top = env.solidTop(s.x + Math.sin(s.yaw) * spec.length * 0.4, s.z + Math.cos(s.yaw) * spec.length * 0.4, r);
  if (top === null || top < 1) return;
  if (s.speed > 14) {
    s.crashed = true;
    ev.push('crash');
    return;
  }
  // Slow: a crunch and a stop.
  s.health = Math.max(0, s.health - s.speed * 2);
  s.x -= Math.sin(s.yaw) * s.speed * 0.05;
  s.z -= Math.cos(s.yaw) * s.speed * 0.05;
  s.speed = 0;
}

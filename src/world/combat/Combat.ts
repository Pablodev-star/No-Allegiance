import * as THREE from 'three';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';
import type { CharacterModel, CharAction } from '@/render/CharacterModel';
import { weaponMesh, muzzleLength } from '@/render/WeaponModels';
import { FX_LAYER } from '@/render/PixelRenderer';
import { WEAPONS, WEAPON_LIST, type WeaponDef } from '@/data/weapons';
import type { Actor } from '@/world/people/Population';
import type { Vehicle } from '@/world/vehicles/Vehicle';
import type { CrimeKind } from '@/world/crime/Wanted';
import { clamp } from '@/core/math';

export interface CombatHost {
  readonly pos: THREE.Vector3;
  heading: number;
  readonly model: CharacterModel;
  /** Can the player attack right now (on foot, not in a menu or cutscene). */
  canAct(): boolean;
  crime(kind: CrimeKind, x: number, z: number, victim?: Actor): void;
  hurtPlayer(n: number, cause: string): void;
  shake(k: number): void;
  /** Knock down props and fences in a blast. */
  blast(x: number, z: number, r: number): void;
}

interface Bomb {
  mesh: THREE.Object3D;
  def: WeaponDef;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  fuse: number;
  byPlayer: boolean;
  spark: number;
}

interface Tracer {
  line: THREE.Line;
  t: number;
}

const FIST_MOVES: { act: CharAction; dmg: number; push: number; sound: 'slap' | 'punch' }[] = [
  { act: 'slap', dmg: 6, push: 0.8, sound: 'slap' },
  { act: 'punch', dmg: 11, push: 1.4, sound: 'punch' },
  { act: 'kick', dmg: 15, push: 2.6, sound: 'punch' },
];

/**
 * The player's fists, guns and explosives, plus the shared ballistics the
 * police use. Aim is deliberately generous for the player (aim assist on
 * whoever is nearest the cursor) and close to honest for NPCs.
 */
export class Combat {
  readonly group = new THREE.Group();
  weapon: WeaponDef = WEAPONS.fists;
  /** Facing forced by aiming (null = free). */
  aimYaw: number | null = null;
  /** Seconds left of the aim pose. */
  private aimT = 0;
  private cd = 0;
  reloadT = 0;
  private bombs: Bomb[] = [];
  private tracers: Tracer[] = [];
  private aimPoint = new THREE.Vector3();
  private lastMouse = { x: -1, y: -1, t: 0 };
  private emptyWarn = 0;
  private tracerMat = new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
  private flash = new THREE.PointLight(0xffc870, 0, 9, 1.6);
  private flashT = 0;
  private pendingHits: { t: number; fn: () => void }[] = [];

  constructor(
    private app: App,
    private session: GameSession,
    private host: CombatHost,
  ) {
    this.group.add(this.flash);
    app.scene.add(this.group);
    this.equip(session.data.equipped, true);
  }

  // -------------------------------------------------------------- weapons

  /** Weapons the player owns (fists always). */
  owned(): WeaponDef[] {
    return WEAPON_LIST.filter((w) => w.id === 'fists' || this.session.hasItem(w.item));
  }

  /** Rounds in the magazine and in the pocket for the current gun. */
  ammoOf(w: WeaponDef = this.weapon): { clip: number; spare: number } {
    if (!w.ammo) return { clip: 0, spare: 0 };
    const spare = this.count(w.ammo);
    if (w.kind !== 'gun') return { clip: spare, spare: 0 };
    return { clip: this.session.data.clips[w.id] ?? 0, spare };
  }

  private count(item: string): number {
    return this.session.data.inventory.find((s) => s.id === item)?.qty ?? 0;
  }

  equip(id: string, silent = false): void {
    const w = WEAPONS[id] && (id === 'fists' || this.session.hasItem(WEAPONS[id].item)) ? WEAPONS[id] : WEAPONS.fists;
    this.weapon = w;
    this.session.data.equipped = w.id;
    this.host.model.hold(weaponMesh(w.id));
    this.reloadT = 0;
    this.aimT = 0;
    if (!silent) this.app.audio.play(w.kind === 'gun' ? 'reload' : 'swing', { volume: 0.5 });
  }

  get armed(): boolean {
    return this.weapon.kind !== 'melee';
  }

  /** Weapon visibly in hand (scares people). */
  get showingGun(): boolean {
    return this.weapon.kind === 'gun' || this.weapon.kind === 'thrown' || this.weapon.kind === 'placed';
  }

  // -------------------------------------------------------------- update

  update(dt: number): void {
    const app = this.app;
    this.cd -= dt;
    this.emptyWarn -= dt;
    this.updateAim();
    const act = this.host.canAct();
    // Reload.
    if (this.reloadT > 0) {
      this.reloadT -= dt;
      if (this.reloadT <= 0) this.finishReload();
    }
    if (act) {
      const w = this.weapon;
      const pressed = app.input.pressed('attack');
      const held = app.input.isDown('attack');
      if (pressed || (held && w.auto)) {
        if (this.cd <= 0) this.attack();
      }
    }
    // Pose: aiming guns for a moment after each shot.
    this.aimT = Math.max(0, this.aimT - dt);
    const w = this.weapon;
    const model = this.host.model;
    if (w.kind === 'gun' && this.aimT > 0 && act) {
      model.pose = w.twoHanded ? 'aim2' : 'aim';
      this.aimYaw = Math.atan2(this.aimPoint.x - this.host.pos.x, this.aimPoint.z - this.host.pos.z);
    } else {
      if (model.pose === 'aim' || model.pose === 'aim2') model.pose = 'none';
      this.aimYaw = null;
    }
    this.updateBombs(dt);
    this.updateFx(dt);
    for (let i = this.pendingHits.length - 1; i >= 0; i--) {
      const p = this.pendingHits[i];
      p.t -= dt;
      if (p.t <= 0) {
        this.pendingHits.splice(i, 1);
        p.fn();
      }
    }
  }

  /** Cursor on the ground (or straight ahead with a gamepad). */
  private updateAim(): void {
    const app = this.app;
    const m = app.input.mouse;
    const pos = this.host.pos;
    if (m.x !== this.lastMouse.x || m.y !== this.lastMouse.y) {
      this.lastMouse.x = m.x;
      this.lastMouse.y = m.y;
      this.lastMouse.t = performance.now();
    }
    const pad = app.input.device !== 'keyboard';
    if (!pad) app.rig.screenToGround(m.x, m.y, app.renderer.cssWidth, app.renderer.cssHeight, pos.y + 1, this.aimPoint);
    if (pad || Math.hypot(this.aimPoint.x - pos.x, this.aimPoint.z - pos.z) < 0.4) {
      this.aimPoint.set(pos.x + Math.sin(this.host.heading) * 12, pos.y + 1, pos.z + Math.cos(this.host.heading) * 12);
    }
  }

  private attack(): void {
    const w = this.weapon;
    if (w.kind === 'melee') this.melee(w);
    else if (w.kind === 'gun') this.fire(w);
    else this.throwBomb(w);
  }

  // --------------------------------------------------------------- melee

  private melee(w: WeaponDef): void {
    const app = this.app;
    const pos = this.host.pos;
    this.cd = w.rate;
    // Whoever is closest within (or just beyond) reach.
    let target: Actor | null = null;
    let bd = w.range * 1.8;
    for (const a of app.world.population.people()) {
      const d = Math.hypot(a.pos.x - pos.x, a.pos.z - pos.z);
      if (d < bd) {
        bd = d;
        target = a;
      }
    }
    const fist = FIST_MOVES[Math.floor(Math.random() * FIST_MOVES.length)];
    const act: CharAction = w.id === 'fists' ? fist.act : w.id === 'bat' ? 'swing' : 'stab';
    this.host.model.play(act);
    app.audio.play('swing', { volume: 0.5, pitch: 0.9 + Math.random() * 0.3 });
    if (!target) return;
    const t = target;
    this.host.heading = Math.atan2(t.pos.x - pos.x, t.pos.z - pos.z);
    // Close the gap with a step if they're just out of reach.
    if (bd > w.range) {
      const k = (bd - w.range * 0.8) / bd;
      const r = app.cityQuery.resolve(pos.x + (t.pos.x - pos.x) * k, pos.z + (t.pos.z - pos.z) * k, 0.45, pos.x, pos.z);
      pos.x = r.x;
      pos.z = r.z;
    }
    const dmg = (w.id === 'fists' ? fist.dmg : w.damage) * (0.85 + Math.random() * 0.3);
    const push = w.id === 'fists' ? fist.push : w.id === 'bat' ? 2.4 : 0.8;
    this.pendingHits.push({
      t: act === 'kick' ? 0.2 : 0.14,
      fn: () => {
        if (t.mood === 'dead') return;
        if (Math.hypot(t.pos.x - pos.x, t.pos.z - pos.z) > w.range + 0.7) return;
        app.audio.play(w.id === 'fists' ? fist.sound : w.id === 'knife' ? 'slap' : 'punch', { volume: 0.8 });
        this.host.shake(0.15);
        this.hitActor(t, dmg, pos, push);
      },
    });
  }

  /** The player hurt someone: damage, crime, and the people around react. */
  private hitActor(a: Actor, dmg: number, from: { x: number; z: number }, push: number): void {
    const pop = this.app.world.population;
    const killed = pop.hitPerson(a, dmg, from, 'player', push);
    const cop = a.role === 'cop';
    this.host.crime(killed ? (cop ? 'killCop' : 'kill') : cop ? 'assaultCop' : 'assault', a.pos.x, a.pos.z, a);
    pop.alarm(a.pos.x, a.pos.z, killed ? 30 : 14, killed || this.armed, a);
  }

  // ---------------------------------------------------------------- guns

  private fire(w: WeaponDef): void {
    const app = this.app;
    const s = this.session;
    if (this.reloadT > 0) return;
    const clip = s.data.clips[w.id] ?? 0;
    if (clip <= 0) {
      if (this.count(w.ammo!) > 0) this.startReload();
      else if (this.emptyWarn <= 0) {
        this.emptyWarn = 1.5;
        app.audio.play('empty');
        app.notify.toast({ kind: 'warning', title: 'Out of ammo', body: `No ${WEAPONS[w.id].name} rounds left.`, icon: 'ammo', silent: true, duration: 2 });
      } else app.audio.play('empty', { volume: 0.5 });
      this.cd = 0.25;
      return;
    }
    s.data.clips[w.id] = clip - 1;
    this.cd = w.rate;
    this.aimT = 1.4;
    const pos = this.host.pos;
    const yaw = Math.atan2(this.aimPoint.x - pos.x, this.aimPoint.z - pos.z);
    this.host.heading = yaw;
    this.aimYaw = yaw;
    this.host.model.pose = w.twoHanded ? 'aim2' : 'aim';
    this.host.model.play('shoot');
    const muzzle = this.muzzle(yaw, w);
    const snd = w.id === 'shotgun' ? 'shotgun' : w.id === 'sniper' ? 'sniper' : w.id === 'rifle' || w.id === 'smg' ? 'rifle' : 'gunshot';
    app.audio.play(snd, { volume: 0.9, pitch: 0.95 + Math.random() * 0.1 });
    this.host.shake(w.id === 'sniper' || w.id === 'shotgun' ? 0.35 : 0.12);
    this.muzzleFlash(muzzle);
    const target = this.assistTarget(w, pos, yaw);
    const pellets = w.pellets ?? 1;
    for (let i = 0; i < pellets; i++) this.shot(w, muzzle, yaw, target, true);
    this.host.crime('shots', pos.x, pos.z);
    app.world.population.alarm(pos.x, pos.z, w.noise * 0.6, true);
    if ((s.data.clips[w.id] ?? 0) <= 0 && this.count(w.ammo!) > 0) this.pendingHits.push({ t: w.rate + 0.1, fn: () => this.startReload() });
  }

  private muzzle(yaw: number, w: WeaponDef): THREE.Vector3 {
    const pos = this.host.pos;
    const reach = 0.55 + muzzleLength(w.id);
    const side = -0.22;
    return new THREE.Vector3(pos.x + Math.sin(yaw) * reach + Math.cos(yaw) * side, pos.y + 1.35, pos.z + Math.cos(yaw) * reach - Math.sin(yaw) * side);
  }

  /** Aim assist: whoever is nearest the line to the cursor (people first, then cars). */
  private assistTarget(w: WeaponDef, pos: THREE.Vector3, yaw: number): Actor | Vehicle | null {
    const app = this.app;
    const dx = Math.sin(yaw);
    const dz = Math.cos(yaw);
    const aimD = Math.hypot(this.aimPoint.x - pos.x, this.aimPoint.z - pos.z);
    let best: Actor | Vehicle | null = null;
    let bs = Infinity;
    const consider = (x: number, z: number, r: number, o: Actor | Vehicle, bias: number) => {
      const ox = x - pos.x;
      const oz = z - pos.z;
      const along = ox * dx + oz * dz;
      if (along < 0.5 || along > w.range * 1.15) return;
      const perp = Math.abs(ox * dz - oz * dx) - r;
      if (perp > 1.4 + along * 0.1) return;
      const score = Math.max(0, perp) * 2 + Math.abs(along - aimD) * 0.15 + bias;
      if (score < bs && app.world.population.canSee(pos.x, pos.z, x, z)) {
        bs = score;
        best = o;
      }
    };
    for (const a of app.world.population.people()) consider(a.pos.x, a.pos.z, 0.3, a, 0);
    for (const v of app.world.vehicles.near(pos.x, pos.z, w.range)) if (v.condition !== 'exploded' && !v.isTrailer) consider(v.body.x, v.body.z, v.body.hw, v, 1.5);
    return best;
  }

  /**
   * One bullet from `from` along `yaw`. With `target` it bends towards it (aim
   * assist) and usually hits; otherwise it flies on to a wall or the range.
   */
  shot(w: WeaponDef, from: THREE.Vector3, yaw: number, target: Actor | Vehicle | null, byPlayer: boolean, playerTarget = false): void {
    const app = this.app;
    const spread = (Math.random() - 0.5) * 2 * w.spread * (byPlayer ? 0.5 : 1.4);
    let dir = yaw + spread;
    let tx = 0;
    let tz = 0;
    let ty = from.y;
    let hit = false;
    if (playerTarget) {
      const p = this.host.pos;
      const d = Math.hypot(p.x - from.x, p.z - from.z);
      // NPC marksmanship: honest, but they do hit sometimes.
      const chance = clamp(0.55 - d / (w.range * 1.6), 0.08, 0.55) * (w.pellets ? 0.5 : 1);
      tx = p.x + (Math.random() - 0.5) * 0.6;
      tz = p.z + (Math.random() - 0.5) * 0.6;
      ty = p.y + 1.1;
      if (Math.random() < chance && app.world.population.canSee(from.x, from.z, p.x, p.z)) {
        hit = true;
        this.host.hurtPlayer(w.damage * (0.35 + Math.random() * 0.3), 'shot');
      } else {
        dir = Math.atan2(tx - from.x, tz - from.z) + (Math.random() - 0.5) * 0.25;
        tx = from.x + Math.sin(dir) * w.range;
        tz = from.z + Math.cos(dir) * w.range;
      }
    } else if (target) {
      const isActor = (target as Actor).model !== undefined;
      const x = isActor ? (target as Actor).pos.x : (target as Vehicle).body.x;
      const z = isActor ? (target as Actor).pos.z : (target as Vehicle).body.z;
      const d = Math.hypot(x - from.x, z - from.z);
      const chance = byPlayer ? clamp(0.97 - (d / w.range) * 0.3, 0.55, 0.97) : clamp(0.6 - d / (w.range * 1.5), 0.1, 0.6);
      if (Math.random() < chance) {
        hit = true;
        tx = x + (Math.random() - 0.5) * 0.3;
        tz = z + (Math.random() - 0.5) * 0.3;
        ty = isActor ? (target as Actor).pos.y + 1.1 + (Math.random() - 0.5) * 0.4 : (target as Vehicle).body.y + 0.9;
        const fall = d > w.range ? 0.6 : 1;
        if (isActor) {
          const a = target as Actor;
          if (byPlayer) this.hitActor(a, w.damage * fall, from, w.id === 'shotgun' ? 1.5 : w.id === 'sniper' ? 3 : 0.9);
          else app.world.population.hitPerson(a, w.damage * fall * 0.7, from, 'police', 0.8);
        } else this.hitVehicle(target as Vehicle, w.damage * fall, tx, ty, tz);
      }
    }
    if (!hit && !playerTarget) {
      tx = from.x + Math.sin(dir) * w.range;
      tz = from.z + Math.cos(dir) * w.range;
    }
    // Stop at the first wall.
    if (!hit) {
      const L = Math.hypot(tx - from.x, tz - from.z);
      const ux = (tx - from.x) / L;
      const uz = (tz - from.z) / L;
      for (let s = 1.5; s < L; s += 1.2) {
        const x = from.x + ux * s;
        const z = from.z + uz * s;
        const c = app.cityQuery.buildingAt(x, z, 0);
        if (c && c.h > 1.2) {
          tx = x;
          tz = z;
          app.world.vehicles.fx.burst('spark', x, from.y, z, 3, 2.5, 1);
          app.world.vehicles.fx.burst('dust', x, from.y, z, 2, 1, 0.5, 0.5);
          if (Math.random() < 0.3) app.audio.play('ricochet', { volume: 0.25, pitch: 0.8 + Math.random() * 0.5 });
          break;
        }
      }
    }
    this.tracer(from, new THREE.Vector3(tx, ty, tz));
  }

  private hitVehicle(v: Vehicle, dmg: number, x: number, y: number, z: number): void {
    const app = this.app;
    const b = v.body;
    const dx = x - b.x;
    const dz = z - b.z;
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    const lx = dx * c - dz * s;
    const lz = dx * s + dz * c;
    const d = Math.hypot(lx, lz) || 1;
    const res = v.hit({ normal: 2.4 + dmg / 5, tangent: 0, lx, lz, nlx: -lx / d, nlz: -lz / d }, app.world.minutes);
    app.world.vehicles.fx.burst('spark', x, y, z, 5, 3, 1.5);
    app.audio.play('ricochet', { volume: 0.35, pitch: 1.4 });
    if (res.outcome === 'exploded') app.world.vehicles.explode(v);
    // People inside get out of there.
    if (v.occupant === 'ai' && Math.random() < 0.4) v.controls.throttle = 1;
  }

  // ----------------------------------------------------------- reloading

  private startReload(): void {
    const w = this.weapon;
    if (w.kind !== 'gun' || this.reloadT > 0) return;
    const have = this.count(w.ammo!);
    if (have <= 0 || (this.session.data.clips[w.id] ?? 0) >= w.clip!) return;
    this.reloadT = w.reload!;
    this.app.audio.play('reload', { volume: 0.7 });
  }

  private finishReload(): void {
    const w = this.weapon;
    if (w.kind !== 'gun') return;
    const s = this.session;
    const cur = s.data.clips[w.id] ?? 0;
    const take = Math.min(w.clip! - cur, this.count(w.ammo!));
    if (take <= 0) return;
    s.removeItem(w.ammo!, take);
    s.data.clips[w.id] = cur + take;
  }

  /** Manual reload (bound to the interact key when nothing is near). */
  reload(): void {
    this.startReload();
  }

  // ----------------------------------------------------------- explosives

  private throwBomb(w: WeaponDef): void {
    const app = this.app;
    const s = this.session;
    if (!s.hasItem(w.ammo!)) {
      this.equip('fists');
      return;
    }
    s.removeItem(w.ammo!, 1);
    this.cd = w.rate;
    const pos = this.host.pos;
    const mesh = weaponMesh(w.id)!;
    this.group.add(mesh);
    if (w.kind === 'placed') {
      this.host.model.play('grab');
      const at = new THREE.Vector3(pos.x + Math.sin(this.host.heading) * 0.7, pos.y + 0.1, pos.z + Math.cos(this.host.heading) * 0.7);
      mesh.position.copy(at);
      this.bombs.push({ mesh, def: w, pos: at, vel: new THREE.Vector3(), fuse: w.fuse!, byPlayer: true, spark: 0 });
      app.notify.toast({ kind: 'warning', title: 'Charge set', body: `${w.fuse} seconds. Move!`, icon: 'bomb', silent: true, duration: 2 });
    } else {
      const yaw = Math.atan2(this.aimPoint.x - pos.x, this.aimPoint.z - pos.z);
      this.host.heading = yaw;
      this.host.model.play('throw');
      const D = clamp(Math.hypot(this.aimPoint.x - pos.x, this.aimPoint.z - pos.z), 3, w.range);
      const T = 0.45 + D / 20;
      const g = 18;
      const y0 = pos.y + 1.7;
      const vy = (pos.y - y0 + 0.5 * g * T * T) / T;
      const at = new THREE.Vector3(pos.x + Math.sin(yaw) * 0.5, y0, pos.z + Math.cos(yaw) * 0.5);
      mesh.position.copy(at);
      mesh.visible = false;
      const bomb: Bomb = { mesh, def: w, pos: at, vel: new THREE.Vector3((Math.sin(yaw) * D) / T, vy, (Math.cos(yaw) * D) / T), fuse: w.fuse!, byPlayer: true, spark: 0 };
      // Leaves the hand mid-swing.
      this.pendingHits.push({ t: 0.25, fn: () => ((mesh.visible = true), this.bombs.push(bomb)) });
    }
    app.audio.play('fuse', { volume: 0.5 });
    if (!s.hasItem(w.ammo!)) this.pendingHits.push({ t: 0.5, fn: () => this.equip('fists', true) });
  }

  private updateBombs(dt: number): void {
    const q = this.app.cityQuery;
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i];
      b.fuse -= dt;
      const ground = q.groundY(b.pos.x, b.pos.z) + 0.08;
      if (b.pos.y > ground + 0.01 || b.vel.lengthSq() > 0.01) {
        b.vel.y -= 18 * dt;
        const px = b.pos.x;
        const pz = b.pos.z;
        b.pos.addScaledVector(b.vel, dt);
        const r = q.resolve(b.pos.x, b.pos.z, 0.15, px, pz);
        if (r.x !== b.pos.x || r.z !== b.pos.z) {
          b.vel.x *= -0.35;
          b.vel.z *= -0.35;
          b.pos.x = r.x;
          b.pos.z = r.z;
        }
        if (b.pos.y < ground) {
          b.pos.y = ground;
          b.vel.y = Math.abs(b.vel.y) > 2 ? -b.vel.y * 0.3 : 0;
          b.vel.x *= 0.6;
          b.vel.z *= 0.6;
        }
        b.mesh.rotation.x += dt * b.vel.length() * 2;
      }
      b.mesh.position.copy(b.pos);
      b.spark -= dt;
      if (b.spark <= 0) {
        b.spark = 0.06;
        this.app.world.vehicles.fx.emit('spark', b.pos.x, b.pos.y + 0.25, b.pos.z, (Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2, 0.6);
        if (b.def.kind === 'placed' && Math.floor(b.fuse * 2) !== Math.floor((b.fuse + dt) * 2)) this.app.audio.play('tick', { volume: 0.8 });
      }
      if (b.fuse <= 0) {
        this.group.remove(b.mesh);
        this.bombs.splice(i, 1);
        this.explode(b.pos.x, b.pos.y, b.pos.z, b.def.damage, b.def.blast!, b.byPlayer);
      }
    }
  }

  /** A blast: people, cars, props and the player all take it. */
  explode(x: number, y: number, z: number, damage: number, radius: number, byPlayer: boolean): void {
    const app = this.app;
    const fx = app.world.vehicles.fx;
    const k = radius / 8;
    fx.emit('flash', x, y + 1, z, 0, 0, 0, 1.3 * k);
    fx.burst('fire', x, y + 0.6, z, Math.round(30 * k), 6 * k, 3, 1.5 * k);
    fx.burst('darkSmoke', x, y + 1, z, Math.round(16 * k), 3 * k, 2, 1.8 * k);
    fx.burst('debris', x, y + 0.6, z, Math.round(20 * k), 8 * k, 7);
    fx.burst('dust', x, y + 0.2, z, Math.round(14 * k), 6 * k, 1, 1.5);
    const pd = Math.hypot(this.host.pos.x - x, this.host.pos.z - z);
    app.audio.play('explosion', { volume: clamp(1.2 - pd / 140, 0.15, 1) });
    this.host.shake(clamp(1.4 - pd / 40, 0, 1));
    this.flash.position.set(x, y + 2, z);
    this.flash.intensity = 120 * k;
    this.flash.distance = radius * 4;
    this.flashT = 0.25;
    const pop = app.world.population;
    let killed = 0;
    let hurt = 0;
    for (const a of [...pop.people()]) {
      const d = Math.hypot(a.pos.x - x, a.pos.z - z);
      if (d > radius) continue;
      const f = Math.pow(1 - d / radius, 1.1);
      const cop = a.role === 'cop';
      if (pop.hitPerson(a, damage * f, { x, z }, 'blast', 9 * f)) {
        killed++;
        if (byPlayer) this.host.crime(cop ? 'killCop' : 'kill', a.pos.x, a.pos.z, a);
      } else {
        hurt++;
        if (byPlayer && cop) this.host.crime('assaultCop', a.pos.x, a.pos.z, a);
      }
    }
    for (const v of app.world.vehicles.near(x, z, radius * 1.4)) {
      const dx = v.body.x - x;
      const dz = v.body.z - z;
      const d = Math.max(1, Math.hypot(dx, dz));
      const f = Math.max(0, 1 - d / (radius * 1.4));
      if (f <= 0) continue;
      v.body.vx += (dx / d) * f * 10 * (1500 / v.body.mass);
      v.body.vz += (dz / d) * f * 10 * (1500 / v.body.mass);
      v.body.heaveV += f * 4;
      const res = v.hit({ normal: f * (damage / 6), tangent: 0, lx: 0, lz: 0, nlx: -dx / d, nlz: -dz / d }, app.world.minutes);
      if (res.outcome === 'exploded' || (f > 0.6 && v.health <= 0)) setTimeout(() => app.world.vehicles.explode(v), 150 + Math.random() * 300);
    }
    if (pd < radius) this.host.hurtPlayer(damage * 0.6 * Math.pow(1 - pd / radius, 1.1), 'explosion');
    this.host.blast(x, z, radius * 0.8);
    if (byPlayer) this.host.crime('explosion', x, z);
    pop.alarm(x, z, 80, true);
    void killed;
    void hurt;
  }

  // ------------------------------------------------------------------ fx

  private muzzleFlash(p: THREE.Vector3): void {
    this.app.world.vehicles.fx.emit('flash', p.x, p.y, p.z, 0, 0, 0, 0.35);
    this.flash.position.copy(p);
    this.flash.intensity = 18;
    this.flash.distance = 9;
    this.flashT = 0.06;
  }

  private tracer(a: THREE.Vector3, b: THREE.Vector3): void {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const line = new THREE.Line(g, this.tracerMat.clone());
    line.layers.set(FX_LAYER);
    this.group.add(line);
    this.tracers.push({ line, t: 0.07 });
  }

  private updateFx(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.t -= dt;
      (t.line.material as THREE.LineBasicMaterial).opacity = Math.max(0, t.t / 0.07) * 0.9;
      if (t.t <= 0) {
        this.group.remove(t.line);
        t.line.geometry.dispose();
        (t.line.material as THREE.Material).dispose();
        this.tracers.splice(i, 1);
      }
    }
    this.flashT -= dt;
    if (this.flashT <= 0) this.flash.intensity = 0;
  }

  /** NPC gunfire at the player (police). */
  npcFire(w: WeaponDef, from: THREE.Vector3, yaw: number): void {
    this.app.audio.play(w.id === 'shotgun' ? 'shotgun' : 'gunshot', { volume: clamp(1 - Math.hypot(from.x - this.host.pos.x, from.z - this.host.pos.z) / 90, 0.1, 0.8) });
    this.app.world.vehicles.fx.emit('flash', from.x, from.y, from.z, 0, 0, 0, 0.3);
    for (let i = 0; i < (w.pellets ?? 1); i++) this.shot(w, from, yaw, null, false, true);
  }

  dispose(): void {
    this.app.scene.remove(this.group);
    for (const t of this.tracers) t.line.geometry.dispose();
    this.host.model.hold(null);
  }
}

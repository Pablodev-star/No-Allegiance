import * as THREE from 'three';
import type { App } from '@/App';
import type { Structure } from '@/world/map/types';
import type { Collider } from '@/world/CityData';
import type { Actor, Resident } from '@/world/people/Population';
import { buildInterior, ROOM_CUT_Y, type InteriorLayout } from '@/render/InteriorModel';
import { clearRoomCut, setRoomCut } from '@/render/Cutaway';
import { isOpenAt, shopProfile, type ShopProfile } from './shops';
import { angleLerp } from '@/core/math';
import { buildBank } from '@/render/interior/BankModel';
import { WEAPONS } from '@/data/weapons';
import { weaponMesh } from '@/render/WeaponModels';
import { randomAppearance, type Appearance } from '@/data/appearance';
import type { CrimeKind } from '@/world/crime/Wanted';

/** Bank guards: dark uniform, cap, a pistol on the hip. */
const GUARD_LOOK = (): Appearance => ({
  ...randomAppearance(Math.random),
  top: 5,
  topColor: 1,
  bottom: 5,
  bottomColor: 1,
  shoes: 1,
  shoesColor: 1,
  hat: 1,
  glasses: 0,
  chain: false,
});

/** Interiors open up within this distance of the player and close beyond the next. */
const OPEN_R = 42;
const CLOSE_R = 60;
const MAX_CUSTOMERS = 4;

/**
 * The building box and the walls added for each shop live in the shared
 * CityQuery, which outlasts a game session: keep them per structure so a new
 * session reuses them instead of adding (and confusing) another set.
 */
const RUNTIME = new WeakMap<Structure, { box: Collider | null; parts: Collider[]; door: Collider | null }>();

export interface Shop {
  si: number;
  s: Structure;
  prof: ShopProfile;
  /** Solid box of the building, switched off while the interior is live. */
  box: Collider | null;
  /** Walls, door and furniture; built once, switched on and off. */
  parts: Collider[] | null;
  door: Collider | null;
}

interface Live {
  shop: Shop;
  layout: InteriorLayout;
  clerk: Actor | null;
  clerkOut: boolean;
  customers: Actor[];
  regulars: Resident[];
  open: boolean;
  think: number;
  spotOf: Map<Actor, number>;
  /** Bank guards on duty. */
  guards: Actor[];
  /** Seconds the guards stay on alert (0 = calm). */
  alarm: number;
  /** Seconds the open shop has had nobody at the till. */
  empty: number;
  /** The clerk is a stand-in, not one of the crew. */
  standIn: boolean;
}

export interface InteriorHost {
  pos: THREE.Vector3;
  inCar(): boolean;
  /** A gun is out (clerks put their hands up). */
  armed(): boolean;
  /** Seen by the police right now (going in then doesn't hide you). */
  watched(): boolean;
  /** A guard shoots at the player. */
  fire(from: THREE.Vector3, yaw: number, weapon: string): void;
  /** Someone calls the police. */
  crime(kind: CrimeKind, x: number, z: number): void;
}

/**
 * Walk-in shops, bars and restaurants. The buildings stay where they are: near
 * the player their solid box is swapped for walls with a door gap, the inside
 * is furnished, the clerk on shift stands at the till and regulars drop in
 * when their routine says so. Step inside and the shell is cut away.
 */
export class Interiors {
  readonly shops: Shop[] = [];
  private live = new Map<Shop, Live>();
  private scanT = 0;
  /** The shop the player is standing in. */
  current: Shop | null = null;
  /** Went in unseen: the police lose track faster. */
  hidden = false;
  private fading = false;
  private tmp = new Set<Collider>();
  /** Shop events for the game (closing time, entering). */
  /** Shops whose clerk was killed: no replacement until this game minute. */
  private vacant = new Map<number, number>();
  events: { closed?: (shop: Shop) => void; entered?: (shop: Shop, open: boolean) => void } = {};

  constructor(
    private app: App,
    private host: InteriorHost,
  ) {
    app.city.structures.forEach((s, si) => {
      const prof = shopProfile(s);
      if (prof && s.enterable && !s.y) this.shops.push({ si, s, prof, box: null, parts: null, door: null });
    });
  }

  // ------------------------------------------------------------ geometry

  toWorld(s: Structure, lx: number, lz: number): { x: number; z: number } {
    const c = Math.cos(s.rot);
    const n = Math.sin(s.rot);
    return { x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c };
  }

  toLocal(s: Structure, x: number, z: number): { x: number; z: number } {
    const c = Math.cos(s.rot);
    const n = Math.sin(s.rot);
    const dx = x - s.x;
    const dz = z - s.z;
    return { x: dx * c - dz * n, z: dx * n + dz * c };
  }

  private inside(shop: Shop, x: number, z: number, pad = 0.05): boolean {
    const l = this.toLocal(shop.s, x, z);
    return Math.abs(l.x) < shop.s.w / 2 - pad && Math.abs(l.z) < shop.s.d / 2 - pad;
  }

  /** Where you end up when you leave (just outside the door). */
  doorOutside(shop: Shop, layout?: InteriorLayout): { x: number; z: number } {
    const dx = layout?.doorX ?? (shop.s.kind === 'strip' ? (shop.s.w * 0.72) / 2 - 1 : 0);
    return this.toWorld(shop.s, dx, shop.s.d / 2 + 1.1);
  }

  private colliders(shop: Shop, layout: InteriorLayout): void {
    const q = this.app.cityQuery;
    const s = shop.s;
    const known = RUNTIME.get(s);
    if (known) {
      shop.box = known.box;
      shop.parts = known.parts;
      shop.door = known.door;
      return;
    }
    if (!shop.box) {
      this.tmp.clear();
      // The original solid box: same footprint as the building, centred on it.
      for (const c of q.allNear(s.x - 1, s.z - 1, s.x + 1, s.z + 1, this.tmp)) if (c.structure === s && c.x === s.x && c.z === s.z && c.hw === s.w / 2) shop.box = c;
    }
    if (!shop.parts) {
      shop.parts = [];
      const hw = s.w / 2;
      const hd = s.d / 2;
      const h = s.h;
      const add = (lx: number, lz: number, w: number, d: number, hh: number, wall: boolean): Collider => {
        const p = this.toWorld(s, lx, lz);
        const c: Collider = { x: p.x, z: p.z, hw: w / 2, hd: d / 2, rot: s.rot, h: hh, structure: wall ? s : undefined, off: true };
        q.addCollider(c);
        shop.parts!.push(c);
        return c;
      };
      const t = 0.3;
      add(0, -hd + t / 2, s.w, t, h, true);
      add(-hw + t / 2, 0, t, s.d, h, true);
      add(hw - t / 2, 0, t, s.d, h, true);
      const gap = 1.4;
      const dx = layout.doorX;
      const lw = dx - gap / 2 + hw;
      const rw = hw - (dx + gap / 2);
      if (lw > 0.05) add(-hw + lw / 2, hd - t / 2, lw, t, h, true);
      if (rw > 0.05) add(dx + gap / 2 + rw / 2, hd - t / 2, rw, t, h, true);
      // Above the door: keeps the building whole for line of sight.
      shop.door = add(dx, hd - t / 2, gap, t, h, true);
      for (const b of layout.solids) add(b.x, b.z, b.hw * 2, b.hd * 2, b.h, false);
      RUNTIME.set(s, { box: shop.box, parts: shop.parts, door: shop.door });
    }
  }

  private setLive(shop: Shop, on: boolean): void {
    if (shop.box) shop.box.off = on;
    for (const c of shop.parts ?? []) c.off = !on;
  }

  // -------------------------------------------------------------- update

  update(dt: number, minutes: number): void {
    const p = this.host.pos;
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 0.5;
      for (const shop of this.shops) {
        const d = Math.hypot(shop.s.x - p.x, shop.s.z - p.z) - Math.max(shop.s.w, shop.s.d) / 2;
        const live = this.live.get(shop);
        if (!live && d < OPEN_R) this.open(shop);
        else if (live && d > CLOSE_R && this.current !== shop) this.close(live);
      }
    }
    // Which one are we in?
    let cur: Shop | null = null;
    if (!this.host.inCar()) for (const l of this.live.values()) if (this.inside(l.shop, p.x, p.z)) cur = l.shop;
    if (cur !== this.current) {
      this.current = cur;
      if (cur) {
        const s = cur.s;
        setRoomCut(s.x, s.z, s.rot, s.w / 2, s.d / 2, ROOM_CUT_Y, s.h - 0.45);
        this.hidden = !this.host.watched();
        this.events.entered?.(cur, this.live.get(cur)!.open);
      } else {
        clearRoomCut();
        this.hidden = false;
      }
    }
    for (const l of this.live.values()) this.tick(l, dt, minutes);
    // Inside: the walls you look towards stand full height (hide the neighbours).
    const inside = this.current && this.live.get(this.current);
    for (const l of this.live.values()) {
      if (l !== inside) {
        l.layout.raise(0, 0);
        continue;
      }
      this.app.rig.camera.getWorldDirection(this.fwd);
      const c = Math.cos(l.shop.s.rot);
      const n = Math.sin(l.shop.s.rot);
      const h = Math.hypot(this.fwd.x, this.fwd.z) || 1;
      l.layout.raise((this.fwd.x * c - this.fwd.z * n) / h, (this.fwd.x * n + this.fwd.z * c) / h);
    }
  }

  private fwd = new THREE.Vector3();

  private open(shop: Shop): void {
    const layout = shop.prof.category === 'bank' ? buildBank(shop.s) : buildInterior(shop.s, shop.prof.category);
    layout.group.position.set(shop.s.x, 0, shop.s.z);
    layout.group.rotation.y = shop.s.rot;
    this.app.scene.add(layout.group);
    this.colliders(shop, layout);
    this.setLive(shop, true);
    const pop = this.app.world.population;
    const regulars = pop.residents.filter((r) => r.leisure.si === shop.si || r.shop.si === shop.si);
    const l: Live = { shop, layout, clerk: null, clerkOut: false, customers: [], regulars, open: true, think: 0, spotOf: new Map(), guards: [], alarm: 0, empty: 0, standIn: false };
    this.live.set(shop, l);
    this.applyOpen(l, isOpenAt(shop.prof, this.app.world.minutes));
  }

  private close(l: Live): void {
    const pop = this.app.world.population;
    if (l.clerk) pop.remove(l.clerk);
    for (const c of l.customers) pop.remove(c);
    for (const g of l.guards) pop.remove(g);
    this.app.scene.remove(l.layout.group);
    l.layout.dispose();
    this.setLive(l.shop, false);
    this.live.delete(l.shop);
  }

  private applyOpen(l: Live, open: boolean): void {
    l.open = open;
    l.layout.setOpen(open);
    // Lights off: everything goes dim and blue.
    l.layout.mat.color.setRGB(open ? 1 : 0.3, open ? 1 : 0.32, open ? 1 : 0.42);
    if (l.shop.door) l.shop.door.off = open;
  }

  private tick(l: Live, dt: number, minutes: number): void {
    const open = isOpenAt(l.shop.prof, minutes);
    if (open !== l.open) this.applyOpen(l, open);
    // Closing time with the player still inside: shown the door.
    if (!open && this.current === l.shop && !this.fading) this.showOut(l);
    l.layout.update?.(performance.now() / 1000);
    if (l.alarm > 0) l.alarm = Math.max(0, l.alarm - dt);
    l.think -= dt;
    if (l.think <= 0) {
      l.think = 1;
      this.staff(l, minutes);
      this.visitors(l, minutes);
      this.security(l);
    }
  }

  /** Quick fade to black, then outside on the pavement. */
  private showOut(l: Live): void {
    this.fading = true;
    const fade = this.app.layers.fade;
    fade.classList.add('is-on');
    setTimeout(() => {
      const out = this.doorOutside(l.shop, l.layout);
      this.host.pos.set(out.x, 0, out.z);
      this.app.rig.target.set(out.x, 1, out.z);
      this.events.closed?.(l.shop);
      setTimeout(() => {
        fade.classList.remove('is-on');
        this.fading = false;
      }, 250);
    }, 380);
  }

  // ---------------------------------------------------------------- people

  private atHere(r: Resident, minutes: number, kinds: string[], si: number): boolean {
    const st = this.app.world.population.stateAt(r, minutes);
    return st.kind === 'at' && st.stop.place.si === si && kinds.includes(st.stop.place.kind);
  }

  /**
   * The clerk whose shift it is stands at the till; off shift they walk out.
   * If the crew can't make it (someone hurt them, or they're still out in the
   * street), a stand-in takes the till after a moment: an open shop always
   * has someone to buy from, or to hold up.
   */
  private staff(l: Live, minutes: number): void {
    const pop = this.app.world.population;
    // Killed on the job: nobody takes over the till for the rest of the day.
    if (l.clerk && l.clerk.mood === 'dead') this.vacant.set(l.shop.si, minutes + 1440);
    if (l.clerk && (pop.actorOf(l.clerk.r) !== l.clerk || !l.clerk.ctl)) {
      l.clerk = null;
      l.clerkOut = false;
    }
    if (l.clerk) {
      l.empty = 0;
      if (!l.clerkOut && !l.standIn && !this.atHere(l.clerk.r, minutes, ['work'], l.shop.si)) l.clerkOut = true;
      if (!l.clerkOut && l.standIn && !l.open) l.clerkOut = true;
      return;
    }
    if (!l.open || (this.vacant.get(l.shop.si) ?? 0) > minutes) return;
    const c = l.layout.clerk;
    const at = this.toWorld(l.shop.s, c.x, c.z);
    const crew = pop.crews.get(l.shop.si) ?? [];
    for (const r of crew) {
      if (!this.atHere(r, minutes, ['work'], l.shop.si) || pop.actorOf(r)) continue;
      const a = pop.spawnResident(r, at.x, at.z, l.shop.s.rot + c.face);
      if (!a) continue;
      this.hire(l, a, false);
      return;
    }
    // Nobody from the crew: a stand-in after a couple of checks (not in
    // front of the player, who is usually outside when this happens).
    l.empty += 1;
    if (l.empty < 2 && this.current === l.shop) return;
    const a = pop.spawnPerson(at.x, at.z, 'clerk', randomAppearance(), l.shop.s.seed * 7 + Math.floor(minutes));
    a.heading = a.idleFace = l.shop.s.rot + c.face;
    this.hire(l, a, true);
  }

  private hire(l: Live, a: Actor, standIn: boolean): void {
    const pop = this.app.world.population;
    const c = l.layout.clerk;
    l.clerk = a;
    l.clerkOut = false;
    l.standIn = standIn;
    l.empty = 0;
    let hp = a.hp;
    a.ctl = (act, dt) => {
      // Hurt: no longer a clerk, just someone being attacked.
      if (act.hp < hp) {
        this.walkOff(act, null);
        pop.provoke(act, this.host.pos);
        return;
      }
      hp = act.hp;
      if (l.clerkOut) {
        this.leave(act, l, dt);
        return;
      }
      const p = this.host.pos;
      const d = Math.hypot(p.x - act.pos.x, p.z - act.pos.z);
      const face = d < 6 ? Math.atan2(p.x - act.pos.x, p.z - act.pos.z) : l.shop.s.rot + c.face;
      act.heading = angleLerp(act.heading, face, Math.min(1, dt * 5));
      act.speed = 0;
      act.model.pose = d < 9 && this.host.armed() && this.current === l.shop ? 'hands' : 'none';
    };
  }

  // ---------------------------------------------------------------- guards

  /** Bank guards: on their posts while the bank is open, armed and quick to draw. */
  private security(l: Live): void {
    const posts = l.layout.guards;
    if (!posts) return;
    const pop = this.app.world.population;
    l.guards = l.guards.filter((g) => pop.actorOf(g.r) === g && g.mood !== 'dead');
    // A gun out in the lobby: the guards draw and someone hits the alarm.
    if (this.current === l.shop && this.host.armed() && l.alarm <= 0 && l.guards.some((g) => this.sees(g))) this.raiseAlarm(l);
    if (!l.open && l.alarm <= 0) return;
    for (let i = l.guards.length; i < posts.length; i++) {
      if (l.alarm > 0) break;
      const post = posts[i];
      const at = this.toWorld(l.shop.s, post.x, post.z);
      const g = pop.spawnPerson(at.x, at.z, 'clerk', GUARD_LOOK(), l.shop.s.seed * 13 + i);
      g.heading = g.idleFace = l.shop.s.rot + post.face;
      g.weapon = 'pistol';
      g.model.hold(weaponMesh(g.weapon));
      g.maxHp = g.hp = 130;
      g.brave = 1;
      g.atkCd = 0.8 + Math.random();
      let hp = g.hp;
      g.ctl = (act, dt) => {
        if (act.hp < hp) this.raiseAlarm(l);
        hp = act.hp;
        this.guardStep(act, l, post, dt);
      };
      l.guards.push(g);
    }
  }

  private sees(g: Actor): boolean {
    const p = this.host.pos;
    return Math.hypot(p.x - g.pos.x, p.z - g.pos.z) < 26 && this.app.world.population.canSee(g.pos.x, g.pos.z, p.x, p.z);
  }

  /** The silent alarm: the police are on their way, the guards open fire. */
  raiseAlarm(l: Live, report = true): void {
    if (l.alarm <= 0 && report) {
      const p = this.host.pos;
      this.host.crime('robbery', p.x, p.z);
      this.app.audio.play('radio', { volume: 0.5 });
    }
    l.alarm = 90;
  }

  private guardStep(a: Actor, l: Live, post: { x: number; z: number; face: number }, dt: number): void {
    const pop = this.app.world.population;
    const p = this.host.pos;
    const pd = Math.hypot(p.x - a.pos.x, p.z - a.pos.z);
    a.atkCd -= dt;
    if (l.alarm > 0 && !this.host.inCar()) {
      const sees = pd < 26 && pop.canSee(a.pos.x, a.pos.z, p.x, p.z);
      const w = WEAPONS[a.weapon ?? 'pistol'];
      if (sees) {
        // Keep the bead on the player and shoot.
        a.speed = 0;
        a.model.pose = w.twoHanded ? 'aim2' : 'aim';
        a.heading = angleLerp(a.heading, Math.atan2(p.x - a.pos.x, p.z - a.pos.z), Math.min(1, dt * 8));
        if (a.atkCd <= 0) {
          a.atkCd = w.rate * 3 + 1.3 + Math.random() * 1.2;
          const from = new THREE.Vector3(a.pos.x + Math.sin(a.heading) * 0.8, a.pos.y + 1.35, a.pos.z + Math.cos(a.heading) * 0.8);
          a.model.play('shoot');
          this.host.fire(from, a.heading, a.weapon ?? 'pistol');
        }
        return;
      }
      // Lost sight: move in, but never far from the bank.
      a.model.pose = 'none';
      const home = this.toWorld(l.shop.s, 0, l.shop.s.d / 2 + 1);
      const tx = Math.hypot(p.x - home.x, p.z - home.z) < 30 ? p.x : home.x;
      const tz = Math.hypot(p.x - home.x, p.z - home.z) < 30 ? p.z : home.z;
      const dx = tx - a.pos.x;
      const dz = tz - a.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 1.5) {
        a.speed = Math.min(4.6, a.speed + dt * 6);
        pop.move(a, dx / d, dz / d, Math.min(d - 1, a.speed * dt));
      } else a.speed = 0;
      return;
    }
    // Calm: back to the post, watching the room.
    a.model.pose = 'none';
    const at = this.toWorld(l.shop.s, post.x, post.z);
    const dx = at.x - a.pos.x;
    const dz = at.z - a.pos.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.3) {
      a.speed = 1.4;
      pop.move(a, dx / d, dz / d, Math.min(d, a.speed * dt));
      return;
    }
    a.speed = 0;
    const face = pd < 7 && this.current === l.shop ? Math.atan2(p.x - a.pos.x, p.z - a.pos.z) : l.shop.s.rot + post.face;
    a.heading = angleLerp(a.heading, face, Math.min(1, dt * 4));
  }

  /** The bank (or any shop) the player is in has its alarm raised. */
  alarm(shop: Shop, report = true): void {
    const l = this.live.get(shop);
    if (l) this.raiseAlarm(l, report);
  }

  /** The clerk pulls a gun from under the counter and shoots back. */
  fightBack(shop: Shop): void {
    const l = this.live.get(shop);
    const c = l?.clerk;
    if (!l || !c || !c.ctl) return;
    c.weapon = Math.random() < 0.5 ? 'shotgun' : 'pistol';
    c.model.hold(weaponMesh(c.weapon));
    c.brave = 1;
    c.atkCd = 0.6;
    l.clerk = null;
    l.guards.push(c);
    const post = l.layout.clerk;
    c.ctl = (act, dt) => this.guardStep(act, l, post, dt);
    this.raiseAlarm(l, false);
  }

  /** Cameras watch the player: crimes here are always reported. */
  watchedByCameras(): boolean {
    const l = this.current && this.live.get(this.current);
    return !!l && !!l.layout.cams?.length;
  }

  /** Regulars whose routine has them here come in, browse and leave. */
  private visitors(l: Live, minutes: number): void {
    const pop = this.app.world.population;
    l.customers = l.customers.filter((a) => pop.actorOf(a.r) === a && a.ctl);
    if (!l.open) return;
    for (const r of l.regulars) {
      if (l.customers.length >= MAX_CUSTOMERS) break;
      if (pop.actorOf(r) || !this.atHere(r, minutes, ['leisure', 'shop'], l.shop.si)) continue;
      const taken = new Set(l.customers.map((c) => l.spotOf.get(c)));
      const n = l.layout.spots.length;
      let k = r.id % n;
      for (let i = 0; i < n && taken.has(k); i++) k = (k + 1) % n;
      if (taken.has(k)) break;
      const spot = l.layout.spots[k];
      const at = this.toWorld(l.shop.s, spot.x, spot.z);
      const a = pop.spawnResident(r, at.x, at.z, l.shop.s.rot + spot.face);
      if (!a) continue;
      a.role = 'resident';
      let hp = a.hp;
      let out = false;
      a.ctl = (act, dt) => {
        if (act.hp < hp) {
          this.walkOff(act, null);
          pop.provoke(act, this.host.pos);
          return;
        }
        hp = act.hp;
        if (!out && Math.random() < dt * 0.2) out = !this.atHere(r, this.app.world.minutes, ['leisure', 'shop'], l.shop.si);
        if (out) this.leave(act, l, dt);
        else act.heading = angleLerp(act.heading, l.shop.s.rot + spot.face, Math.min(1, dt * 3));
      };
      l.customers.push(a);
      l.spotOf.set(a, k);
    }
  }

  /** Walk to the door, out onto the pavement, then back to their routine. */
  private leave(a: Actor, l: Live, dt: number): void {
    const s = l.shop.s;
    const loc = this.toLocal(s, a.pos.x, a.pos.z);
    const dx = l.layout.doorX;
    // Line up with the door first, then straight out.
    const tgt = Math.abs(loc.x - dx) > 0.4 && loc.z < s.d / 2 - 1.2 ? this.toWorld(s, dx, s.d / 2 - 1.2) : this.toWorld(s, dx, s.d / 2 + 1.4);
    const ex = tgt.x - a.pos.x;
    const ez = tgt.z - a.pos.z;
    const d = Math.hypot(ex, ez);
    a.speed = 1.3;
    a.model.pose = 'none';
    if (d > 0.25) this.app.world.population.move(a, ex / d, ez / d, Math.min(d, a.speed * dt));
    if (!this.inside(l.shop, a.pos.x, a.pos.z, -0.6)) this.walkOff(a, l);
  }

  private walkOff(a: Actor, l: Live | null): void {
    a.ctl = null;
    a.role = 'resident';
    a.model.pose = 'none';
    a.path = [];
    a.then = 'idle';
    a.stop = null;
    if (l) {
      if (l.clerk === a) l.clerk = null;
      l.customers = l.customers.filter((c) => c !== a);
    }
  }

  /** The clerk at the player's current shop, if they're there to serve. */
  clerkOf(shop: Shop): Actor | null {
    const l = this.live.get(shop);
    return l && l.open && l.clerk && !l.clerkOut && l.clerk.ctl ? l.clerk : null;
  }

  /** Serving spot in front of the till (world). */
  tillOf(shop: Shop): THREE.Vector3 | null {
    const l = this.live.get(shop);
    if (!l) return null;
    const t = this.toWorld(shop.s, l.layout.till.x, l.layout.till.z);
    return new THREE.Vector3(t.x, 0, t.z);
  }

  liveShops(): Shop[] {
    return [...this.live.keys()];
  }

  isOpen(shop: Shop): boolean {
    return isOpenAt(shop.prof, this.app.world.minutes);
  }

  reset(): void {
    for (const l of [...this.live.values()]) this.close(l);
    this.current = null;
    this.hidden = false;
    clearRoomCut();
  }

  dispose(): void {
    this.reset();
  }
}

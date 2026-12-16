import * as THREE from 'three';
import type { App } from '@/App';
import type { GameSession } from '@/world/GameSession';
import type { Interactable } from '@/world/Sandbox';
import type { PlayerVehicle } from '@/world/PlayerVehicle';
import type { Structure } from '@/world/CityData';
import type { Vehicle } from '@/world/vehicles/Vehicle';
import { vehicleName, type VehicleSpec } from '@/world/vehicles/catalog';
import { CharacterModel } from '@/render/CharacterModel';
import { randomAppearance } from '@/data/appearance';
import { VehicleView } from '@/render/vehicles/VehicleView';
import { ShopScreen, type ShopEntry } from '@/ui/screens/ShopScreen';
import { formatMoney } from '@/core/math';
import { SLOTS, SLOT_NAMES, applyTune, fits, paintPrice, partOf, partPrice, partsFor, repairPrice, stockOf, tunable, tuneStats, type Tune, type TuneSlot } from '@/data/tuning';

/** Workshops are open from 7:00 to 20:00. */
export const WORKSHOP_OPEN = 7;
export const WORKSHOP_CLOSE = 20;
export const isWorkshopOpen = (minutes: number): boolean => {
  const h = (minutes / 60) % 24;
  return h >= WORKSHOP_OPEN && h < WORKSHOP_CLOSE;
};

/** How far from the bays a vehicle can be and still count as "brought in". */
const BRING_R = 24;
const SHOW_R = 90;

interface Shop {
  s: Structure;
  /** Where the mechanic stands (just outside the office). */
  x: number;
  z: number;
  model: CharacterModel | null;
}

/**
 * Workshops around the map. A mechanic stands outside; talk to them with a
 * car or bike of yours parked nearby and the garage opens: repair, respray,
 * engine, exhaust, wheels and brakes, with the result shown on a turntable
 * and as numbers.
 */
export class Garage {
  shops: Shop[] = [];
  private group = new THREE.Group();
  private readonly talkIt: Interactable;
  current: Shop | null = null;

  constructor(
    private app: App,
    private session: GameSession,
    private drive: PlayerVehicle,
    private host: { lock(open: boolean): void },
  ) {
    app.scene.add(this.group);
    for (const s of app.city.structures) {
      if (s.kind !== 'workshop') continue;
      const c = Math.cos(s.rot);
      const n = Math.sin(s.rot);
      const lx = s.w / 2 - 4.2;
      const lz = s.d / 2 + 1.5;
      this.shops.push({ s, x: s.x + lx * c + lz * n, z: s.z - lx * n + lz * c, model: null });
    }
    this.talkIt = {
      id: 'garage:talk',
      position: new THREE.Vector3(),
      radius: 3.4,
      verb: 'Talk',
      label: 'Mechanic',
      enabled: () => this.drive.phase === 'foot' && !!this.current,
      onInteract: () => this.talk(),
    };
  }

  get count(): number {
    return this.shops.length;
  }

  interactables(): Interactable[] {
    if (!this.current) return [];
    const open = isWorkshopOpen(this.app.world.minutes);
    this.talkIt.position.set(this.current.x, 0, this.current.z);
    this.talkIt.label = open ? 'Mechanic' : 'Mechanic · closed';
    this.talkIt.verb = open ? 'Talk' : 'Closed';
    return [this.talkIt];
  }

  update(dt: number, focus: THREE.Vector3): void {
    const open = isWorkshopOpen(this.app.world.minutes);
    this.current = null;
    let best = 4.5;
    for (const sh of this.shops) {
      const d = Math.hypot(sh.x - focus.x, sh.z - focus.z);
      const show = open && d < SHOW_R;
      if (show && !sh.model) {
        const a = randomAppearance();
        const m = new CharacterModel(a);
        m.root.position.set(sh.x, this.app.cityQuery.groundY(sh.x, sh.z), sh.z);
        m.root.rotation.y = sh.s.rot + Math.PI * 0.85;
        this.group.add(m.root);
        sh.model = m;
      } else if (!show && sh.model && (d > SHOW_R + 20 || !open)) {
        this.group.remove(sh.model.root);
        sh.model.dispose();
        sh.model = null;
      }
      sh.model?.update(dt, 0);
      if (d < best) {
        best = d;
        this.current = sh;
      }
    }
  }

  /** The player's vehicle parked closest to this workshop, if one can be worked on. */
  private carNear(sh: Shop): Vehicle | null {
    let best: Vehicle | null = null;
    let bd = BRING_R;
    for (const v of this.drive.sys.vehicles) {
      if (!v.playerOwned || !v.view || !tunable(stockOf(v.spec)) || (v.condition !== 'ok' && v.condition !== 'wrecked')) continue;
      const d = Math.hypot(v.body.x - sh.s.x, v.body.z - sh.s.z);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best;
  }

  talk(): void {
    const sh = this.current;
    if (!sh) return;
    if (!isWorkshopOpen(this.app.world.minutes)) {
      this.app.notify.toast({ kind: 'info', title: 'Closed', body: `The workshop opens at ${WORKSHOP_OPEN}:00.`, icon: 'car' });
      return;
    }
    const car = this.carNear(sh);
    if (!car) {
      this.app.notify.toast({ kind: 'info', title: 'Bring it in', body: 'Park a car or bike of yours near the bays, then talk to the mechanic.', icon: 'car' });
      return;
    }
    this.open(sh, car);
  }

  private open(sh: Shop, car: Vehicle): void {
    const s = this.session;
    const stock = stockOf(car.spec);
    const name = vehicleName(stock);
    const tune: Tune = { ...car.tune };
    const spec = (t: Tune): VehicleSpec => applyTune(stock, t);
    const view = (sp: VehicleSpec, paint: { primary: number; secondary: number }, hood = false) => () => {
      const v = new VehicleView(sp, paint);
      v.setPose(0, 0, 0, 0, 0, 0, 0);
      if (hood) v.openLid('hood', true);
      v.update(hood ? 3 : 0, 0);
      return { obj: v.root, dispose: () => v.dispose(), fit: v.body };
    };
    const condition = () => ({ label: 'Condition', value: Math.max(0.02, car.health / 100), text: `${Math.round(car.health)}%` });
    const entries: ShopEntry[] = [];
    let screen: ShopScreen | null = null;

    // ----- Repair
    const fix: ShopEntry = {
      key: 'repair',
      name: 'Full repair',
      sub: 'Body, engine and glass',
      group: 'Repair',
      price: repairPrice(stock, car.health),
      icon: 'wrench',
      blurb: 'Panel beating, new glass, a fresh engine rebuild: back to showroom condition. The price depends on how bad it is.',
      stats: [condition(), ...tuneStats(car.spec).slice(0, 3)],
      tag: `${Math.round(car.health)}%`,
      preview: view(car.spec, car.paint),
    };
    const parts = car.flatCount > 0 || Object.values(car.damage.windows).some(Boolean);
    if (parts && fix.price === 0) fix.price = 25;
    if (fix.price === 0 && car.condition === 'ok') fix.blocked = 'Like new';
    entries.push(fix);

    // ----- Paint
    const colours = stock.palette.map((p, i) => ({ primary: p, secondary: stock.secondary ? stock.secondary[i % stock.secondary.length] : p }));
    const paintEntries: ShopEntry[] = [];
    colours.forEach((c, i) => {
      const e: ShopEntry = {
        key: `paint:${i}`,
        name: `Respray ${i + 1}`,
        sub: `#${c.primary.toString(16).padStart(6, '0')}${c.secondary !== c.primary ? ` / #${c.secondary.toString(16).padStart(6, '0')}` : ''}`,
        group: 'Paint',
        price: paintPrice(stock),
        icon: 'paint',
        blurb: 'A full respray in the shop colours. Pay once, drive away shiny.',
        stats: tuneStats(car.spec).slice(0, 2),
        tag: i === 0 ? 'Factory' : undefined,
        preview: view(car.spec, c),
      };
      if (car.paint.primary === c.primary && car.paint.secondary === c.secondary) e.blocked = 'Current';
      paintEntries.push(e);
      entries.push(e);
    });

    // ----- Parts
    const partEntries = new Map<string, ShopEntry>();
    for (const slot of SLOTS) {
      for (const p of partsFor(slot)) {
        const err = fits(stock, p);
        const t2: Tune = { ...tune, [slot]: p.id === 'stock' ? undefined : p.id };
        const sp = spec(t2);
        const price = partPrice(stock, p);
        const e: ShopEntry = {
          key: `${slot}:${p.id}`,
          name: p.name,
          sub: SLOT_NAMES[slot],
          group: SLOT_NAMES[slot],
          price,
          icon: slot === 'rims' ? 'wheel' : slot === 'engine' ? 'engine' : slot === 'brakes' ? 'wrench' : 'wrench',
          blurb: `${p.blurb}${p.pops ? (p.pops === 2 ? ' Pops and flames on lift-off.' : ' Pops on lift-off.') : ''}`,
          stats: tuneStats(sp),
          tag: p.id === 'stock' ? 'Stock' : undefined,
          preview: view(sp, car.paint, slot === 'engine'),
        };
        if (err) e.blocked = err;
        else if ((tune[slot] ?? 'stock') === p.id) e.blocked = 'Installed';
        partEntries.set(e.key, e);
        entries.push(e);
      }
    }

    const refreshParts = (slot: TuneSlot) => {
      for (const p of partsFor(slot)) {
        const e = partEntries.get(`${slot}:${p.id}`)!;
        if (fits(stock, p)) continue;
        const now = (tune[slot] ?? 'stock') === p.id;
        screen?.setState(e, now ? 'Installed' : undefined, partPrice(stock, p));
        const t2: Tune = { ...tune, [slot]: p.id === 'stock' ? undefined : p.id };
        e.stats = tuneStats(spec(t2));
        e.preview = view(spec(t2), car.paint, slot === 'engine');
      }
      // Other slots' previews should show the new parts as well.
      for (const o of SLOTS) {
        if (o === slot) continue;
        for (const p of partsFor(o)) {
          const e = partEntries.get(`${o}:${p.id}`)!;
          const t2: Tune = { ...tune, [o]: p.id === 'stock' ? undefined : p.id };
          e.stats = tuneStats(spec(t2));
          e.preview = view(spec(t2), car.paint, o === 'engine');
        }
      }
      fix.preview = view(car.spec, car.paint);
      for (const pe of paintEntries) pe.preview = view(car.spec, colours[paintEntries.indexOf(pe)]);
    };

    screen = new ShopScreen({
      title: 'Workshop',
      kind: name,
      icon: 'car',
      speaker: 'Mechanic',
      greeting: car.health < 60 ? `That ${name.split(' ').slice(1).join(' ') || 'ride'} has seen better days. Let's fix her up.` : `Nice ${name.split(' ').slice(1).join(' ') || 'ride'}. Fix it, paint it, or make it faster?`,
      entries,
      quiet: true,
      money: () => s.data.money,
      buy: (e) => {
        if (car.condition !== 'ok' && car.condition !== 'wrecked') return 'There is nothing left of it.';
        if (s.data.money < e.price) return 'Not enough cash';
        if (e.key === 'repair') {
          s.addMoney(-e.price);
          car.health = 100;
          car.repairAll();
          if (car.condition === 'wrecked') car.setCondition('ok');
          car.lastHit = -Infinity;
          this.drive.sys.rebuildView(car);
          screen?.setState(e, 'Like new', 0);
          e.stats = [condition(), ...tuneStats(car.spec).slice(0, 3)];
          e.tag = '100%';
          e.preview = view(car.spec, car.paint);
          screen?.reselect();
          screen?.talk('Good as new. Mind the lamp posts this time.');
        } else if (e.key.startsWith('paint:')) {
          const c = colours[Number(e.key.slice(6))];
          s.addMoney(-e.price);
          car.paint = { ...c };
          this.drive.sys.rebuildView(car);
          for (const pe of paintEntries) screen?.setState(pe, pe === e ? 'Current' : undefined, paintPrice(stock));
          fix.preview = view(car.spec, car.paint);
          for (const [k, pe] of partEntries) {
            const [slot, id] = k.split(':') as [TuneSlot, string];
            const t2: Tune = { ...tune, [slot]: id === 'stock' ? undefined : id };
            pe.preview = view(spec(t2), car.paint, slot === 'engine');
          }
          screen?.talk('That colour suits her.');
        } else {
          const [slot, id] = e.key.split(':') as [TuneSlot, string];
          s.addMoney(-e.price);
          if (id === 'stock') delete tune[slot];
          else tune[slot] = id;
          car.retune(tune);
          this.drive.sys.rebuildView(car);
          this.drive.sys.resetEngineVoice(car);
          refreshParts(slot);
          screen?.reselect();
          const p = partOf(slot, id);
          screen?.talk(p.pops ? 'Listen to that. Back off the throttle and she crackles.' : slot === 'engine' ? 'She pulls harder now. Take her for a spin.' : 'Fitted. You will feel the difference.');
        }
        this.app.audio.play('engineStart', { volume: 0.5 });
        this.app.notify.toast({ kind: 'money', title: `-${formatMoney(e.price)}`, body: `${e.name} · ${name}`, icon: 'car', silent: true });
        return null;
      },
      onClose: () => this.host.lock(false),
    });
    this.host.lock(true);
    s.data.stats.conversations++;
    this.app.screens.push(screen);
    this.current = sh;
  }

  dispose(): void {
    for (const sh of this.shops) {
      if (sh.model) {
        this.group.remove(sh.model.root);
        sh.model.dispose();
        sh.model = null;
      }
    }
    this.app.scene.remove(this.group);
  }
}

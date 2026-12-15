import { describe, expect, it } from 'vitest';
import { generateCity, CityQuery } from '@/world/CityData';
import { RoadNet } from '@/world/roads/RoadNet';
import { CHAPTERS, MISSIONS, MAIN_ORDER, missionById, type StepDef } from '@/data/missions';
import { DIALOGUES, SPEAKERS } from '@/data/dialogues';
import { ITEMS } from '@/data/items';
import { WEAPONS } from '@/data/weapons';
import { VEHICLE_BY_ID } from '@/world/vehicles/catalog';
import { AIRCRAFT_BY_ID } from '@/world/air/aircraft';
import { PLACE_NAMES, placeSpot } from '@/world/missions/places';
import { StealthArea } from '@/world/missions/Stealth';
import { PrisonLevel, VaultLevel, type LevelHost } from '@/world/missions/levels';
import { rankOf } from '@/world/missions/MissionRunner';
import { onCauseway, onIsland } from '@/world/rally/track';
import { BUSINESSES, businessById, collectIncome, dailyIncome, payDay } from '@/data/businesses';

// jsdom has no 2D canvas: character faces and markers draw into a stub.
HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement) {
  const store: Record<string | symbol, unknown> = { canvas: this };
  return new Proxy(store, {
    get: (t, k) => (k in t ? t[k] : () => ({ width: 8, data: new Uint8ClampedArray(4 * Math.max(1, this.width * this.height)) })),
    set: (t, k, v) => ((t[k] = v), true),
  });
} as unknown as typeof HTMLCanvasElement.prototype.getContext;

const city = generateCity();
const query = new CityQuery(city);
const roads = new RoadNet(city);

const places = (st: StepDef): string[] => {
  const out: unknown[] = [];
  const d = st as unknown as Record<string, unknown>;
  for (const k of ['at', 'near', 'land', 'to', 'bank', 'escape']) out.push(d[k]);
  if (Array.isArray(d.route)) out.push(...d.route);
  return out.filter((x): x is string => typeof x === 'string');
};

describe('story data', () => {
  it('runs through every chapter in order', () => {
    const main = MAIN_ORDER.map((id) => missionById(id)!);
    for (let i = 1; i < main.length; i++) expect(main[i].chapter).toBeGreaterThanOrEqual(main[i - 1].chapter);
    for (const ch of CHAPTERS) expect(main.some((m) => m.chapter === ch.n)).toBe(true);
    // Each main mission needs the one before it.
    for (let i = 1; i < main.length; i++) expect(main[i].after).toContain(main[i - 1].id);
  });

  it('only refers to things that exist', () => {
    for (const m of MISSIONS) {
      expect(SPEAKERS[m.giver], m.id).toBeDefined();
      if (m.start !== 'phone') expect(PLACE_NAMES).toContain(m.start);
      for (const c of m.cast ?? []) {
        expect(SPEAKERS[c.id]).toBeDefined();
        if (typeof c.at === 'string') expect(PLACE_NAMES).toContain(c.at);
      }
      const tags = new Set<string>();
      for (const st of m.steps) {
        for (const p of places(st)) expect(PLACE_NAMES, `${m.id}:${st.kind}`).toContain(p);
        if (st.kind === 'talk' || st.kind === 'call') expect(DIALOGUES[st.dialogue], st.dialogue).toBeDefined();
        if (st.kind === 'talk' || st.kind === 'npc') expect(SPEAKERS[st.npc]).toBeDefined();
        if (st.kind === 'car' || st.kind === 'chase') {
          expect(VEHICLE_BY_ID[st.car], st.car).toBeDefined();
          tags.add(st.tag);
        }
        if (st.kind === 'race') for (const c of st.rivalCars ?? []) expect(VEHICLE_BY_ID[c]).toBeDefined();
        if (st.kind === 'fly') expect(AIRCRAFT_BY_ID[st.craft]).toBeDefined();
        if (st.kind === 'give') {
          if (st.item) expect(ITEMS[st.item]).toBeDefined();
          if (st.weapon) expect(WEAPONS[st.weapon]).toBeDefined();
        }
        if (st.kind === 'collect' && st.item) expect(ITEMS[st.item]).toBeDefined();
        // Vehicles are spawned before a step uses their tag.
        if (st.kind === 'enter') expect(tags.has(st.tag), `${m.id} enter ${st.tag}`).toBe(true);
        if (st.keep) expect(tags.has(st.keep), `${m.id} keep ${st.keep}`).toBe(true);
        if (st.kind === 'goto' && st.tag) expect(tags.has(st.tag)).toBe(true);
      }
    }
  });

  it('has dialogue lines that lead somewhere', () => {
    for (const d of Object.values(DIALOGUES)) {
      expect(d.lines[d.start], d.id).toBeDefined();
      for (const l of Object.values(d.lines)) {
        expect(SPEAKERS[l.speaker], `${d.id}:${l.speaker}`).toBeDefined();
        for (const n of [l.next, ...(l.choices ?? []).map((c) => c.next)]) if (n) expect(d.lines[n], `${d.id} → ${n}`).toBeDefined();
      }
    }
  });

  it('finds every named place on the map, on solid ground where people stand', () => {
    for (const n of PLACE_NAMES) {
      const p = placeSpot(city, n);
      expect(Number.isFinite(p.x) && Number.isFinite(p.z), n).toBe(true);
      // Gravel Point sits on its own island east of the city.
      const inCity = Math.abs(p.x) < 896 && Math.abs(p.z) < 896;
      expect(inCity || onIsland(p.x, p.z) || onCauseway(p.x, p.z), n).toBe(true);
    }
    for (const n of ['dez', 'truckStop', 'coldStorage', 'kiki', 'lighthouse', 'hideout', 'club', 'bankBack', 'ortegaYard', 'pizza', 'cutter']) {
      const p = placeSpot(city, n);
      let ok = false;
      for (let r = 0; r < 12 && !ok; r += 1.5) for (let a = 0; a < 6.3 && !ok; a += 0.5) ok = query.walkable(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r) && !query.buildingAt(p.x + Math.cos(a) * r, p.z + Math.sin(a) * r, 1);
      expect(ok, n).toBe(true);
    }
  });

  it('lays race gates on roads that connect', () => {
    for (const m of MISSIONS) {
      for (const st of m.steps) {
        if (st.kind !== 'race') continue;
        const gates = st.route.map((r) => {
          const p = placeSpot(city, r);
          const n = roads.nearestLane(p.x, p.z, 80);
          expect(n, `${m.id} ${String(r)}`).not.toBeNull();
          return n!;
        });
        for (let i = 1; i < gates.length; i++) {
          const a = placeSpot(city, st.route[i - 1]);
          const b = placeSpot(city, st.route[i]);
          expect(roads.routeDrive(a.x, a.z, b.x, b.z, 0, 0, -1), `${m.id} gate ${i}`).not.toBeNull();
        }
      }
    }
  });

  it('ranks up with respect', () => {
    expect(rankOf(0).rank).toBe(0);
    expect(rankOf(25).name).toBe('Errand Runner');
    const total = MISSIONS.reduce((n, m) => n + m.respect, 0);
    expect(rankOf(total).rank).toBeGreaterThanOrEqual(5);
  });
});

describe('stealth', () => {
  it('blocks movement and sight with walls but not with low counters', () => {
    const a = new StealthArea(0, 0);
    a.wall(0, 5, 10, 5, 0x888888);
    a.block(0, 9, 10, 9.6, 1.0, 0x888888);
    const r = a.resolve(5, 5.1, 0.4);
    expect(Math.abs(r.z - 5)).toBeGreaterThan(0.5);
    expect(a.blocked(5, 2, 5, 8)).toBe(true);
    expect(a.blocked(5, 7, 5, 12)).toBe(false);
    a.dispose();
  });

  it('a guard notices someone standing in the flashlight, not someone behind them', () => {
    const a = new StealthArea(0, 0);
    a.floor(-20, -20, 20, 20, 0x777777);
    a.guard([{ x: 0, z: 0, look: 0 }], { range: 9 });
    a.finish();
    let caught = false;
    for (let i = 0; i < 120 && !caught; i++) caught = a.update(1 / 30, { x: 0, z: -4, loud: 0, hidden: false }, 1);
    expect(caught).toBe(false);
    for (let i = 0; i < 120 && !caught; i++) caught = a.update(1 / 30, { x: 0.3, z: 4, loud: 0, hidden: false }, 1);
    expect(caught).toBe(true);
    a.reset();
    caught = false;
    for (let i = 0; i < 120 && !caught; i++) caught = a.update(1 / 30, { x: 0.3, z: 4, loud: 0, hidden: true }, 1);
    expect(caught).toBe(false);
    a.dispose();
  });

  const host = (): LevelHost & { items: Set<string> } => {
    const items = new Set<string>();
    let hidden = false;
    return {
      items,
      toast: () => {},
      sound: () => {},
      pickLock: (_t, _n, _a, done) => done(),
      give: (i) => items.add(i),
      has: (i) => items.has(i),
      hideIn: (_x, _z, h) => (hidden = h),
      hidden: () => hidden,
      returnBelongings: () => {},
      money: () => {},
    };
  };

  it('builds the prison and walks through its escape', () => {
    const h = host();
    const lv = new PrisonLevel(h, -474, 760, null);
    expect(lv.objective().text).toMatch(/cell door/i);
    const byId = (id: string) => lv.interactables().find((x) => x.id === id)!;
    byId('p:cell').onInteract();
    expect(lv.area.doors.get('cell')!.open).toBe(true);
    byId('p:block').onInteract();
    expect(lv.area.doors.get('block')!.open).toBe(false);
    h.items.add('blockKey');
    byId('p:block').onInteract();
    expect(lv.area.doors.get('block')!.open).toBe(true);
    byId('p:card').onInteract();
    byId('p:bay').onInteract();
    expect(lv.area.doors.get('bay')!.open).toBe(true);
    byId('p:cart').onInteract();
    expect(lv.update(0.1, { x: 0, z: 0, loud: 0, hidden: false })).toBe('done');
    // The cell is inside the walls, and the spawn is free to stand in.
    const s = lv.spawn;
    const r = lv.resolve(s.x, s.z, 0.4);
    expect(Math.hypot(r.x - s.x, r.z - s.z)).toBeLessThan(0.05);
    lv.dispose();
  });

  it('builds the bank vault with its loot', () => {
    const h = host();
    const lv = new VaultLevel(h, -170, 806);
    const its = lv.interactables();
    its.find((x) => x.id === 'v:card')!.onInteract();
    its.find((x) => x.id === 'v:door')!.onInteract();
    its.find((x) => x.id === 'v:vault')!.onInteract();
    for (const x of its.filter((i) => i.id.startsWith('v:cart'))) x.onInteract();
    its.find((x) => x.id === 'v:box')!.onInteract();
    expect(h.items.has('ledger')).toBe(true);
    expect(lv.haul).toBeGreaterThan(5000);
    lv.update(0.1, { x: 0, z: 0, loud: 0, hidden: false });
    its.find((x) => x.id === 'v:exit')!.onInteract();
    expect(lv.update(0.1, { x: 0, z: 0, loud: 0, hidden: false })).toBe('done');
    lv.dispose();
  });

  it('puts the pocket levels out at sea, away from the city', () => {
    for (const [x, z] of [
      [-450, 780],
      [-150, 820],
    ])
      for (let dx = -40; dx <= 40; dx += 10) for (let dz = -40; dz <= 40; dz += 10) expect(query.walkable(x + dx, z + dz)).toBe(false);
  });
});

describe('businesses', () => {
  it('are unlocked by real missions and stand on known places', () => {
    for (const b of BUSINESSES) {
      expect(missionById(b.after), b.id).toBeTruthy();
      if (typeof b.place === 'string') expect(PLACE_NAMES, b.id).toContain(b.place);
      expect(b.price).toBeGreaterThan(b.income * 8);
    }
    expect(new Set(BUSINESSES.map((b) => b.id)).size).toBe(BUSINESSES.length);
  });

  it('pay every morning, at most three missed days at once', () => {
    const owned: Record<string, number> = { diner: payDay(8 * 60) };
    // Same day: nothing.
    expect(collectIncome(owned, 20 * 60)).toBe(0);
    // Next morning at 06:00.
    expect(collectIncome(owned, 24 * 60 + 6 * 60)).toBe(businessById('diner')!.income);
    expect(collectIncome(owned, 24 * 60 + 9 * 60)).toBe(0);
    // A week later only three days are paid.
    expect(collectIncome(owned, 8 * 1440 + 7 * 60)).toBe(3 * businessById('diner')!.income);
    expect(dailyIncome({ diner: 0, pizza: 0 })).toBe(businessById('diner')!.income + businessById('pizza')!.income);
  });
});

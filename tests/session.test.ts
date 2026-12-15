import { describe, expect, it } from 'vitest';
import { GameSession } from '@/world/GameSession';
import { defaultAppearance } from '@/data/appearance';
import { MISSIONS } from '@/data/missions';

const spawn = { x: 10, z: 20 };

describe('GameSession', () => {
  it('starts a new game before the story', () => {
    const s = GameSession.create(defaultAppearance(), spawn);
    expect(s.data.position).toEqual(spawn);
    expect(s.mission).toBeNull();
    expect(s.data.missions.completed).toEqual([]);
    expect(s.missionTitle).toBe('Prologue');
    expect(s.unreadMessages).toBeGreaterThan(0);
  });

  it('names the chapter reached and drops missions from older stories', () => {
    const s = GameSession.fromJSON({ missions: { active: 'p2', objective: 3, completed: ['prologue', 'p1', 'p2', 'c1a', 'p1'] } }, spawn);
    expect(s.data.missions.active).toBeNull();
    expect(s.data.missions.completed).toEqual(['p1', 'p2', 'c1a']);
    expect(s.missionTitle).toContain('Chapter One');
    expect(MISSIONS.find((m) => m.id === 'c1a')?.chapter).toBe(1);
  });

  it('handles money and inventory', () => {
    const s = GameSession.create(defaultAppearance(), spawn);
    const deltas: number[] = [];
    s.events.on('money', (m) => deltas.push(m.delta));
    s.addMoney(100);
    s.addMoney(-10_000);
    expect(s.data.money).toBe(0);
    expect(deltas).toEqual([100, -10_000]);
    expect(s.addItem('not-an-item')).toBe(false);
    expect(s.addItem('bandage', 2)).toBe(true);
    expect(s.hasItem('bandage')).toBe(true);
    expect(s.removeItem('bandage', 99)).toBe(false);
  });

  it('round-trips through JSON', () => {
    const s = GameSession.create(defaultAppearance(), spawn);
    s.addMoney(55);
    s.setWaypoint({ x: 1, z: 2 });
    const back = GameSession.fromJSON(JSON.parse(JSON.stringify(s.toJSON())), spawn);
    expect(back.data).toEqual(s.data);
  });

  it('keeps a boarding pass, scanned or not, across a load', () => {
    const s = GameSession.create(defaultAppearance(), spawn);
    s.data.ticket = { no: 'SA 209', from: 'intl', to: 'aurelia', dep: 1100, gate: 2, scanned: true };
    const back = GameSession.fromJSON(JSON.parse(JSON.stringify(s.toJSON())), spawn);
    expect(back.data.ticket).toEqual(s.data.ticket);
    s.data.ticket = { no: 'SA 210', from: 'intl', to: 'aurelia', dep: 1220, gate: 2 };
    const again = GameSession.fromJSON(JSON.parse(JSON.stringify(s.toJSON())), spawn);
    expect(again.data.ticket?.scanned).toBeUndefined();
  });

  it('remembers taken cars and emptied tills across a load', () => {
    const s = GameSession.create(defaultAppearance(), spawn);
    s.data.taken = { 12: 300, 40: 900 };
    s.data.robbed = { 7: 5000 };
    const back = GameSession.fromJSON(JSON.parse(JSON.stringify({ ...s.toJSON(), taken: { ...s.data.taken, bad: 'x', 3: 'y' } })), spawn);
    expect(back.data.taken).toEqual({ 12: 300, 40: 900 });
    expect(back.data.robbed).toEqual({ 7: 5000 });
  });

  it('sanitizes broken or hostile save data', () => {
    const s = GameSession.fromJSON(
      {
        money: -50,
        health: 9999,
        position: { x: NaN, z: 3 },
        weather: 'meteor',
        inventory: [{ id: 'nope', qty: 3 }, { id: 'bandage', qty: 2.7 }],
        photos: Array(20).fill('data:'),
        missions: { active: 42, objective: 'x' },
      },
      spawn,
    );
    expect(s.data.money).toBe(0);
    expect(s.data.health).toBe(100);
    expect(s.data.position).toEqual(spawn);
    expect(s.data.weather).toBe('clear');
    // Old saves get the starting pistol once (Phase 4 migration).
    expect(s.data.inventory).toEqual([{ id: 'bandage', qty: 2 }, { id: 'pistol', qty: 1 }, { id: 'ammoPistol', qty: 18 }]);
    expect(s.data.flags.p4kit).toBe(true);
    expect(s.data.photos.length).toBe(8);
    expect(s.data.missions.active).toBeNull();
    expect(s.data.missions.objective).toBe(0);
    expect(GameSession.fromJSON(null, spawn).data.appearance).toEqual(defaultAppearance());
  });

  it('keeps saved vehicles sane', () => {
    const raw = GameSession.create(defaultAppearance(), spawn).toJSON() as unknown as Record<string, unknown>;
    raw.vehicles = [
      { spec: 'merit', paint: { primary: 1, secondary: 2 }, x: 5, z: 6, yaw: 1, fuel: -3, health: 250, condition: 'burning', driving: true },
      { spec: 'ryu', x: Number.NaN, z: 0 },
      null,
      { spec: 'spritz', x: 1, z: 2, condition: 'teleported' },
      ...Array.from({ length: 6 }, () => ({ spec: 'cab', x: 0, z: 0 })),
    ];
    const v = GameSession.fromJSON(JSON.parse(JSON.stringify(raw)), spawn).data.vehicles;
    expect(v.length).toBe(4);
    expect(v[0]).toMatchObject({ spec: 'merit', fuel: 0, health: 100, condition: 'wrecked', driving: true });
    expect(v[1].spec).toBe('spritz');
    expect(v[1].condition).toBe('ok');
    expect(GameSession.fromJSON(null, spawn).data.vehicles).toEqual([]);
  });
});

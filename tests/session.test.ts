import { describe, expect, it } from 'vitest';
import { GameSession } from '@/world/GameSession';
import { defaultAppearance } from '@/data/appearance';
import { MISSIONS } from '@/data/missions';

const spawn = { x: 10, z: 20 };

describe('GameSession', () => {
  it('starts a new game at the prologue', () => {
    const s = GameSession.create(defaultAppearance(), spawn);
    expect(s.data.position).toEqual(spawn);
    expect(s.mission?.id).toBe('prologue');
    expect(s.objective?.id).toBe(MISSIONS[0].objectives[0].id);
    expect(s.unreadMessages).toBeGreaterThan(0);
  });

  it('advances objectives in order and completes the mission', () => {
    const s = GameSession.create(defaultAppearance(), spawn);
    const ids = s.mission!.objectives.map((o) => o.id);
    expect(s.completeObjective(ids[1])).toBeNull(); // out of order
    for (let i = 0; i < ids.length - 1; i++) expect(s.completeObjective(ids[i])).toBe('advanced');
    expect(s.completeObjective(ids[ids.length - 1])).toBe('completed');
    expect(s.mission).toBeNull();
    expect(s.data.missions.completed).toContain('prologue');
    expect(s.missionTitle).toBe('Prologue complete');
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
    expect(s.data.inventory).toEqual([{ id: 'bandage', qty: 2 }]);
    expect(s.data.photos.length).toBe(8);
    expect(s.data.missions.active).toBe('prologue');
    expect(s.data.missions.objective).toBe(0);
    expect(GameSession.fromJSON(null, spawn).data.appearance).toEqual(defaultAppearance());
  });
});

import { beforeEach, describe, expect, it } from 'vitest';
import { Storage } from '@/core/Storage';
import { SaveSystem } from '@/world/SaveSystem';
import { SettingsStore, defaultSettings } from '@/core/Settings';
import { GameSession } from '@/world/GameSession';
import { defaultAppearance } from '@/data/appearance';

const meta = { characterName: 'Rafa Vance', location: 'Neon Mile', mission: 'Prologue', playTime: 12, money: 64, clock: 970, thumbnail: '' };

beforeEach(() => {
  localStorage.clear();
  Storage._reset();
});

describe('Storage', () => {
  it('namespaces keys and survives corrupt JSON', () => {
    Storage.set('a', { b: 1 });
    expect(localStorage.getItem('no-allegiance:a')).toBe('{"b":1}');
    localStorage.setItem('no-allegiance:bad', '{nope');
    expect(Storage.get('bad', 'fallback')).toBe('fallback');
  });
});

describe('SaveSystem', () => {
  it('saves, lists, loads and deletes slots', () => {
    const saves = new SaveSystem();
    expect(saves.hasAny).toBe(false);
    const s = GameSession.create(defaultAppearance(), { x: 0, z: 0 });
    expect(saves.save('slot2', s.toJSON(), meta)).not.toBeNull();
    expect(saves.list()[2]?.characterName).toBe('Rafa Vance');
    expect(saves.latest()?.slot).toBe('slot2');

    // A fresh instance reads the persisted index.
    const again = new SaveSystem();
    expect(again.load('slot2')?.data.id).toBe(s.data.id);
    again.delete('slot2');
    expect(again.hasAny).toBe(false);
    expect(new SaveSystem().load('slot2')).toBeNull();
  });

  it('drops index entries whose file is missing', () => {
    const saves = new SaveSystem();
    saves.save('auto', GameSession.create(defaultAppearance(), { x: 0, z: 0 }).toJSON(), meta);
    localStorage.removeItem('no-allegiance:save:auto');
    Storage._reset();
    expect(new SaveSystem().meta('auto')).toBeNull();
  });
});

describe('SettingsStore', () => {
  it('starts from defaults', () => {
    expect(new SettingsStore().all).toEqual(defaultSettings());
  });

  it('merges stored values but ignores unknown or mistyped ones', () => {
    Storage.set('settings', { audio: { master: 0.3, music: 'loud', bogus: 1 }, graphics: { showFps: true }, hacks: true });
    const s = new SettingsStore();
    expect(s.audio.master).toBe(0.3);
    expect(s.audio.music).toBe(defaultSettings().audio.music);
    expect((s.audio as unknown as Record<string, unknown>).bogus).toBeUndefined();
    expect(s.graphics.showFps).toBe(true);
    expect((s.all as unknown as Record<string, unknown>).hacks).toBeUndefined();
  });

  it('persists changes and resets categories', () => {
    const s = new SettingsStore();
    const seen: string[] = [];
    s.events.on('changed', (e) => seen.push(`${e.category}.${e.key}`));
    s.set('gameplay', 'units', 'imperial');
    s.setBinding('interact', 1, 'KeyF');
    s.flush();
    expect(seen).toEqual(['gameplay.units', 'controls.bindings']);
    const t = new SettingsStore();
    expect(t.gameplay.units).toBe('imperial');
    expect(t.controls.bindings.interact).toEqual(['KeyE', 'KeyF']);
    t.reset('controls');
    expect(t.controls.bindings.interact).toEqual(['KeyE', null]);
    expect(t.gameplay.units).toBe('imperial');
  });
});

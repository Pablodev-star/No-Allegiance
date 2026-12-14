import { describe, expect, it } from 'vitest';
import { DIALOGUES, SPEAKERS, fillTokens } from '@/data/dialogues';
import { ITEMS, STARTING_INVENTORY } from '@/data/items';
import { MISSIONS } from '@/data/missions';
import { TUTORIALS } from '@/data/tutorials';
import { DEFAULT_BINDINGS, GAME_ACTIONS, REQUIRED_ACTIONS, keyLabel } from '@/core/actions';
import { defaultAppearance } from '@/data/appearance';

describe('dialogue data', () => {
  for (const def of Object.values(DIALOGUES)) {
    it(`"${def.id}" is a well-formed graph`, () => {
      expect(def.lines[def.start]).toBeDefined();
      for (const line of Object.values(def.lines)) {
        expect(SPEAKERS[line.speaker] ?? line.speaker === 'player').toBeTruthy();
        const targets = [line.next, ...(line.choices ?? []).map((c) => c.next)];
        for (const t of targets) if (t) expect(def.lines[t], `${def.id} → ${t}`).toBeDefined();
      }
    });
  }

  it('fills name tokens', () => {
    const a = { ...defaultAppearance(), firstName: 'Rafa', lastName: 'Vance' };
    expect(fillTokens('Hi {first}, or {name}?', a)).toBe('Hi Rafa, or Rafa Vance?');
  });
});

describe('game data', () => {
  it('has unique mission ids and missions that can be reached', () => {
    const ids = MISSIONS.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of MISSIONS) {
      expect(m.steps.length).toBeGreaterThan(0);
      for (const a of m.after ?? []) expect(ids).toContain(a);
    }
  });

  it('starts with known items', () => {
    for (const s of STARTING_INVENTORY) expect(ITEMS[s.id]).toBeDefined();
  });

  it('has unique tutorial ids', () => {
    const ids = TUTORIALS.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('controls', () => {
  it('binds every action and never reuses a key', () => {
    const used = new Map<string, string>();
    for (const a of GAME_ACTIONS) {
      const b = DEFAULT_BINDINGS[a];
      expect(b, a).toBeDefined();
      for (const code of b) {
        if (!code) continue;
        expect(used.get(code), `${code} used by ${used.get(code)} and ${a}`).toBeUndefined();
        used.set(code, a);
      }
    }
    for (const a of REQUIRED_ACTIONS) expect(DEFAULT_BINDINGS[a][0]).toBeTruthy();
  });

  it('labels keys for humans', () => {
    expect(keyLabel('KeyW')).toBe('W');
    expect(keyLabel('Digit5')).toBe('5');
    expect(keyLabel('Numpad3')).toBe('Num 3');
    expect(keyLabel(null)).toBe('—');
  });
});

import { Storage } from '@/core/Storage';
import type { SessionData } from './GameSession';

export const SLOTS = ['auto', 'slot1', 'slot2', 'slot3', 'slot4', 'slot5'] as const;
export type SlotId = (typeof SLOTS)[number];

export interface SaveMeta {
  slot: SlotId;
  characterName: string;
  location: string;
  mission: string;
  playTime: number;
  savedAt: number;
  money: number;
  clock: number;
  thumbnail: string;
  version: number;
}

interface SaveFile {
  meta: SaveMeta;
  data: SessionData;
}

const INDEX_KEY = 'saves:index';
const fileKey = (slot: SlotId) => `save:${slot}`;

/** Slot-based persistence on top of localStorage, with a lightweight index for fast menus. */
export class SaveSystem {
  private index: Partial<Record<SlotId, SaveMeta>>;

  constructor() {
    this.index = Storage.get<Partial<Record<SlotId, SaveMeta>>>(INDEX_KEY, {});
    // Drop index entries whose file vanished.
    for (const s of SLOTS) if (this.index[s] && !Storage.get(fileKey(s), null)) delete this.index[s];
  }

  list(): (SaveMeta | null)[] {
    return SLOTS.map((s) => this.index[s] ?? null);
  }

  meta(slot: SlotId): SaveMeta | null {
    return this.index[slot] ?? null;
  }

  latest(): SaveMeta | null {
    let best: SaveMeta | null = null;
    for (const m of Object.values(this.index)) if (m && (!best || m.savedAt > best.savedAt)) best = m;
    return best;
  }

  get hasAny(): boolean {
    return this.latest() !== null;
  }

  save(slot: SlotId, data: SessionData, meta: Omit<SaveMeta, 'slot' | 'savedAt' | 'version'>): SaveMeta | null {
    const full: SaveMeta = { ...meta, slot, savedAt: Date.now(), version: data.version };
    let ok = Storage.set(fileKey(slot), { meta: full, data } satisfies SaveFile);
    if (!ok && full.thumbnail) {
      // Quota pressure: retry without the thumbnail.
      full.thumbnail = '';
      ok = Storage.set(fileKey(slot), { meta: full, data } satisfies SaveFile);
    }
    if (!ok) return null;
    this.index[slot] = full;
    Storage.set(INDEX_KEY, this.index);
    return full;
  }

  load(slot: SlotId): { meta: SaveMeta; data: SessionData } | null {
    const f = Storage.get<SaveFile | null>(fileKey(slot), null);
    if (!f || !f.data || !f.meta) return null;
    return f;
  }

  delete(slot: SlotId): void {
    Storage.remove(fileKey(slot));
    delete this.index[slot];
    Storage.set(INDEX_KEY, this.index);
  }
}

export const slotLabel = (s: SlotId): string => (s === 'auto' ? 'Autosave' : `Slot ${s.slice(4)}`);

/**
 * Namespaced, failure-tolerant wrapper around localStorage. Private browsing
 * or full quotas must never crash the game, so every call is guarded and an
 * in-memory fallback keeps the session working.
 */
const PREFIX = 'no-allegiance:';
const memory = new Map<string, string>();

function backend(): Storage | null {
  try {
    const s = globalThis.localStorage;
    const probe = PREFIX + '__probe';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

let cached: Storage | null | undefined;
const store = (): Storage | null => (cached === undefined ? (cached = backend()) : cached);

export const Storage = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = store()?.getItem(PREFIX + key) ?? memory.get(PREFIX + key) ?? null;
      return raw == null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown): boolean {
    const raw = JSON.stringify(value);
    memory.set(PREFIX + key, raw);
    try {
      store()?.setItem(PREFIX + key, raw);
      return true;
    } catch {
      return false;
    }
  },
  remove(key: string): void {
    memory.delete(PREFIX + key);
    try {
      store()?.removeItem(PREFIX + key);
    } catch {
      /* ignore */
    }
  },
  /** Test helper: forget the cached backend (e.g. after jsdom resets). */
  _reset(): void {
    cached = undefined;
    memory.clear();
  },
};

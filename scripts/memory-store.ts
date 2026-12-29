import type { RoomStore } from '../netlify/lib/room-core.ts';
/** Stands in for Netlify Blobs on your own computer. */
export function memoryStore(): RoomStore {
  const m = new Map<string, string>();
  return {
    get: async (k) => (m.has(k) ? JSON.parse(m.get(k)) : null),
    set: async (k, v, onlyIfNew) => { if (onlyIfNew && m.has(k)) return false; m.set(k, JSON.stringify(v)); return true; },
    del: async (k) => { m.delete(k); },
    list: async (p) => [...m.keys()].filter((k) => k.startsWith(p)),
  };
}

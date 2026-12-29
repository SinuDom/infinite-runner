import { getStore } from '@netlify/blobs';
import type { Config, Context } from '@netlify/functions';
import { handleRoom, type RoomStore } from '../lib/room-core.ts';

export default async (req: Request, context: Context) => {
  // Previews keep their own rooms, away from the live site.
  const live = context.deploy?.context === 'production';
  const s = getStore({ name: live ? 'rooms' : 'rooms-preview', consistency: 'strong' });
  const store: RoomStore = {
    get: (k) => s.get(k, { type: 'json', consistency: 'strong' }),
    set: async (k, v, onlyIfNew) => (onlyIfNew ? (await s.setJSON(k, v, { onlyIfNew: true })).modified : (await s.setJSON(k, v), true)),
    del: (k) => s.delete(k),
    list: async (prefix) => (await s.list({ prefix })).blobs.map((b) => b.key),
  };
  try { return await handleRoom(req, store); } catch (e) {
    console.error('room', e);
    return Response.json({ error: 'offline' }, { status: 500, headers: { 'cache-control': 'no-store' } });
  }
};

export const config: Config = { path: '/api/room', rateLimit: { action: 'rate_limit', aggregateBy: ['ip', 'domain'], windowSize: 60, windowLimit: 240 } };

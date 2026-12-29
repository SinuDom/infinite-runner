/** Talks to the room function. Only used until two browsers know each other. */
import { CONFIG } from '../config.ts';
export class RoomError extends Error { constructor(public code: string) { super(code); } }
async function call(body: any): Promise<any> {
  let r: Response; try { r = await fetch(CONFIG.roomApi, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' }); } catch { throw new RoomError('offline'); }
  let j: any = null; try { j = await r.json(); } catch { /* not json */ }
  if (!r.ok) throw new RoomError(j?.error ?? 'offline'); return j;
}
export const room = {
  create: (v: string): Promise<{ code: string; key: string }> => call({ a: 'create', v }),
  open: (code: string, key: string, open: boolean) => call({ a: 'open', code, key, open }),
  poll: (code: string, key: string): Promise<{ joins: { id: string; offer: string }[] }> => call({ a: 'poll', code, key }),
  answer: (code: string, key: string, id: string, answer: string) => call({ a: 'answer', code, key, id, answer }),
  join: (code: string, id: string, offer: string, v: string) => call({ a: 'join', code, id, offer, v }),
  wait: (code: string, id: string): Promise<{ answer?: string }> => call({ a: 'wait', code, id }),
  close: (code: string, key: string) => call({ a: 'close', code, key }),
};

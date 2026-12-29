/**
 * Introduces two browsers to each other, then forgets them.
 *
 * Entries: `room/CODE` (made by the host), `join/CODE/ID` (one per joiner, so joiners never overwrite each other)
 * and `answer/CODE/ID`. Everything expires after ten minutes and is removed after use.
 */
export interface RoomStore {
  get(key: string): Promise<any | null>;
  set(key: string, value: any, onlyIfNew?: boolean): Promise<boolean>;
  del(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}
/** No letters that look or sound alike on a call: no I, L, O, B, D, V or U. */
export const LETTERS = 'ACEFGHJKMNPQRSTWXYZ';
export const TTL = 10 * 60 * 1000;
const MAX_BODY = 24_000, MAX_SDP = 16_000, MAX_JOINS = 8;
const CODE = new RegExp(`^[${LETTERS}]{5}$`), ID = /^[a-z0-9]{12,32}$/, KEY = /^[a-f0-9]{32}$/, VER = /^[\w.-]{1,40}$/;

const hex = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, '0')).join('');
const newCode = () => { let s = ''; while (s.length < 5) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < 247) s += LETTERS[b % LETTERS.length]; } return s; };
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });
const no = (error: string, status: number) => reply({ error }, status);
/** Only data-channel descriptions are passed on. */
const sdpOk = (s: unknown): s is string => typeof s === 'string' && s.length > 40 && s.length <= MAX_SDP && s.startsWith('v=0') && s.includes('m=application') && !/m=(audio|video)/.test(s) && !/[^\x09\x0a\x0d\x20-\x7e]/.test(s);

export async function handleRoom(req: Request, store: RoomStore, now = Date.now()): Promise<Response> {
  if (req.method !== 'POST') return no('method', 405);
  if (Number(req.headers.get('content-length') ?? 0) > MAX_BODY) return no('size', 413);
  const text = await req.text();
  if (text.length > MAX_BODY) return no('size', 413);
  let b: any; try { b = JSON.parse(text); } catch { return no('format', 400); }
  if (!b || typeof b !== 'object' || typeof b.a !== 'string') return no('format', 400);

  if (b.a === 'create') {
    if (!VER.test(b.v ?? '')) return no('format', 400);
    await sweep(store, now);
    for (let i = 0; i < 8; i++) {
      const code = newCode(), key = hex(16);
      if (await store.set(`room/${code}`, { key, v: b.v, open: true, t: now }, true)) return reply({ code, key });
    }
    return no('busy', 503);
  }

  if (!CODE.test(b.code ?? '')) return no('format', 400);
  const code: string = b.code, found = await store.get(`room/${code}`);
  const room = found && now - found.t < TTL ? found : null;

  if (b.a === 'join') {
    if (!ID.test(b.id ?? '') || !VER.test(b.v ?? '') || !sdpOk(b.offer)) return no('format', 400);
    if (!room) return no('missing', 404);
    if (!room.open) return no('closed', 409);
    if (room.v !== b.v) return no('version', 409);
    if ((await store.list(`join/${code}/`)).length >= MAX_JOINS) return no('busy', 429);
    await store.set(`join/${code}/${b.id}`, { offer: b.offer, t: now });
    return reply({ ok: true });
  }
  if (b.a === 'wait') {
    if (!ID.test(b.id ?? '')) return no('format', 400);
    const a = await store.get(`answer/${code}/${b.id}`);
    if (!a) return room ? reply({}) : no('missing', 404);
    await store.del(`answer/${code}/${b.id}`);
    return reply({ answer: a.answer });
  }

  // Everything below belongs to the host.
  if (!KEY.test(b.key ?? '')) return no('format', 400);
  if (!room) return no('missing', 404);
  if (room.key !== b.key) return no('key', 403);
  if (b.a === 'poll') {
    // A room that is still being watched stays alive.
    if (now - room.t > TTL / 3) await store.set(`room/${code}`, { ...room, t: now });
    const joins: { id: string; offer: string }[] = [];
    for (const k of await store.list(`join/${code}/`)) {
      const j = await store.get(k);
      await store.del(k);
      if (j && now - j.t < TTL) joins.push({ id: k.split('/')[2], offer: j.offer });
    }
    return reply({ joins });
  }
  if (b.a === 'answer') {
    if (!ID.test(b.id ?? '') || !sdpOk(b.answer)) return no('format', 400);
    await store.set(`answer/${code}/${b.id}`, { answer: b.answer, t: now });
    return reply({ ok: true });
  }
  if (b.a === 'open') { await store.set(`room/${code}`, { ...room, open: b.open === true, t: now }); return reply({ ok: true }); }
  if (b.a === 'close') { await clear(store, code); return reply({ ok: true }); }
  return no('format', 400);
}

async function clear(store: RoomStore, code: string) {
  const keys = [`room/${code}`, ...await store.list(`join/${code}/`), ...await store.list(`answer/${code}/`)];
  await Promise.all(keys.map((k) => store.del(k)));
}
/** Now and then, when a room is made, throw away what others left behind. */
async function sweep(store: RoomStore, now: number) {
  if (Math.random() > 0.2) return;
  try {
    const keys = (await Promise.all(['room/', 'join/', 'answer/'].map((p) => store.list(p)))).flat().slice(0, 40);
    await Promise.all(keys.map(async (k) => { const v = await store.get(k); if (v && now - v.t > TTL) await store.del(k); }));
  } catch { /* cleaning up is never worth a failed room */ }
}

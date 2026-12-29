/** One place for values an operator may want to change. */
export const CONFIG = {
  /** Free public STUN address. It only tells a browser its own public address. Empty string: no STUN, local networks only. */
  stun: 'stun:stun.l.google.com:19302',
  /** Where the room function answers. */
  roomApi: '/api/room',
  connectSeconds: 15,
  pollSeconds: 2,
  reopenSeconds: 120,
};
declare const __BUILD__: string;
export const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev';

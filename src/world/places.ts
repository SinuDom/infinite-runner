/** Where the giant shows itself, and where the bell has to be carried by hand. Route metres. */
import { sampleAt } from './route.ts';

/** The ledge road runs over its chest. */
export const CHEST = { a: 496, b: 640, x: 26, z: -396, r: 92 };
/** Fingertips planted across the road, the arm reaches out of the hill ahead on the right. */
export const HAND = { s: 398, lat: [-2.95, -1.0, 0.95, 2.9] };
/** The cave from its mouth to the snow. */
export const EAR = { a: 686, b: 905, s: 688 };
/** The stairs climb the nose, with an eye on either side. */
export const EYES = { a: 1161, b: 1262, s: 1232, lat: 22 };

export interface Place { s0: number; s1: number; a: number; b: number; amp: number; k: number; half: number; duck: number[]; kind: 'bog' | 'crack' | 'stairs' }
/** s0 and s1: where the cart waits and where it is loaded again. a to b: boards. amp, k: how they wind. duck: low trunks. */
export const PLACES: Place[] = [
  { s0: 232, s1: 262, a: 235, b: 254.5, amp: 1.0, k: 0.40, half: 0.62, duck: [246], kind: 'bog' },
  { s0: 730, s1: 757, a: 733, b: 750, amp: 1.05, k: 0.52, half: 0.55, duck: [738.5, 745.5], kind: 'crack' },
  { s0: 1162, s1: 1192.5, a: 1165, b: 1185.5, amp: 0.95, k: 0.46, half: 0.52, duck: [], kind: 'stairs' },
];
/** Middle of the boards at a route metre. */
export const boardLat = (p: Place, s: number) => { const q = Math.max(0, Math.min(p.b - p.a, s - p.a)), e = Math.min(1, q / 3, (p.b - p.a - q) / 3); return p.amp * Math.sin(q * p.k) * Math.max(0, e); };
/** A place beside the route. Positive lat is to the right. */
export function spot(s: number, lat: number) { const p = sampleAt(s); return { x: p.x - p.tz * lat, y: p.y, z: p.z + p.tx * lat, yaw: Math.atan2(-p.tx, -p.tz), tx: p.tx, tz: p.tz, slope: p.slope }; }

/** Shared constants of the baked world grid and the hand-placed shapes that cut into it. */
export const GRID = { x0: -170, z0: -960, nx: 381, nz: 1041 };          // 1 m cells
export const FAR = { x0: -4200, z0: -5200, n: 351, cell: 24 };          // coarse surroundings
export const ROOF = { x0: -78, z0: -552, nx: 112, nz: 76, cell: 1.5 };  // cave ceiling
export const H_MIN = -40, H_RANGE = 420;                                // 16-bit height packing

export const CAMPS = [
  { name: 'Old Orchard', e: -20, h: 11, n: 175, r: 8.5, zone: 0 },
  { name: "Woodcutter's Shelter", e: -40, h: 26, n: 345, r: 8.5, zone: 1 },
  { name: 'Cliff Shrine', e: 80, h: 80, n: 440, r: 8, zone: 2 },
  { name: 'The Last Fire', e: 0, h: 114, n: 710, r: 8.5, zone: 4 },
];
export const RAMP_SHOULDER = { e: 31.3, h: 18.5, n: 289.6, r: 3.2 };
export const LAKE = { e: 51, h: 106, n: 647, r: 23 };

/** Streams: [east, bed height, north, half width at the bottom, half width at the top]. */
export const STREAM: number[][] = [
  [-175, 0.0, 86, 5, 12], [-60, 0.5, 97, 4, 8], [-20, 0.8, 103, 3.4, 5.8], [10, 0.95, 101, 3.2, 5.6],
  [45, 1.2, 98, 3.4, 6], [95, 1.8, 108, 4, 9], [215, 2.8, 122, 5, 12],
];
export const STREAM_DEPTH = 0.62;
export const CANYON: number[][] = [
  [23, 15, 403, 5, 9], [22, 14, 388, 5.5, 10.6], [14, 12.6, 362, 5, 10], [-8, 11.2, 325, 4.2, 7.8],
  [-24, 9.2, 300, 4.2, 9], [-62, 4.5, 272, 5, 12], [-110, -1.5, 240, 6, 15], [-175, -8, 212, 7, 20],
];
export const CANYON_DEPTH = 1.0;
export const CHASM: number[][] = [[-15.5, 57, 459, 7.2, 8.4], [-2.5, 57, 506, 7.2, 8.4]];
export const CAVE_WATER = 64;
export const POOLS = [ // small pools in the pillar hall
  { e: 41, n: 457.4, r: 3.0 }, { e: 27, n: 482.6, r: 3.0 },
];

export const TOWER = { e: 0, h: 152, n: 880, hook: 10 };
export const LIFTS = [
  { id: 1, e: -45, n: 369.2, bottom: 27, top: 41, inN: 376.6, wind: 0 },
  { id: 2, e: 88, n: 417.2, bottom: 62, top: 80, inN: 425, wind: 1 },
];

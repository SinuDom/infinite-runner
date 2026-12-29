import { newSim } from '../tests/world.ts';
import { readFileSync } from 'node:fs'; import { gunzipSync } from 'node:zlib';
import { Terrain } from '../src/world/terrain.ts'; import { buildProps } from '../src/world/props.ts';
void newSim;
const t = new Terrain(new Uint8Array(gunzipSync(readFileSync('public/world.bin'))));
const p = buildProps(t) as any;
console.log(Object.keys(p).map((k) => k + ':' + (p[k]?.length ?? '-')).join(' '));

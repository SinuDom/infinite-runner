import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { Terrain } from '../src/world/terrain.ts';
import { buildProps } from '../src/world/props.ts';
import { initPhysics } from '../src/sim/phys.ts';
import { Sim } from '../src/sim/sim.ts';

export async function newSim(players: number, practice = false) {
  await initPhysics();
  const t = new Terrain(gunzipSync(readFileSync(new URL('../public/world.bin', import.meta.url))));
  const sim = new Sim(t, buildProps(t), practice);
  for (let i = 0; i < players; i++) sim.join('Bot' + i, i);
  sim.S.level = 0;
  return sim;
}
